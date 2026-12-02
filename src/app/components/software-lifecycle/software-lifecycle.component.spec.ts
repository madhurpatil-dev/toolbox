import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, RouterModule } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import {
  LifecycleResult,
  ProductSummary,
  ReleaseCycle,
  SoftwareLifecycleService,
} from '../../services/software-lifecycle.service';
import { SoftwareLifecycleComponent } from './software-lifecycle.component';

const sourceUrl = 'https://endoflife.date/products';
const lastChecked = '2026-03-19T10:00:00.000Z';

function result<T>(value: T): LifecycleResult<T> {
  return {
    value,
    sourceLabel: 'endoflife.date API v1',
    sourceUrl,
    lastChecked,
    stale: false,
  };
}

function product(
  name: string,
  category = 'lang',
  tags: string[] = [],
  aliases: string[] = [],
): ProductSummary {
  return { name, label: name.toUpperCase(), category, tags, aliases };
}

function release(overrides: Partial<ReleaseCycle> = {}): ReleaseCycle {
  return {
    name: '1',
    label: '1',
    codename: null,
    releaseDate: null,
    isLts: null,
    ltsFrom: null,
    isEol: null,
    isEoas: null,
    isEoes: null,
    isMaintained: null,
    latest: null,
    support: null,
    supportFrom: null,
    eoasFrom: null,
    eol: null,
    eolFrom: null,
    eoesFrom: null,
    ...overrides,
  };
}

describe('SoftwareLifecycleComponent', () => {
  let fixture: ComponentFixture<SoftwareLifecycleComponent>;

  beforeEach(async () => {
    const products = [
      product('oracle-jdk', 'lang', ['java-distribution', 'lang'], ['oracle-java']),
      product('postgresql', 'database', ['database', 'sql']),
      ...Array.from({ length: 60 }, (_, index) => product(`runtime-${index}`)),
    ];
    const service = {
      getProducts: vi.fn(() => of(result(products))),
      getOfficialAdapters: vi.fn(() => of(result([]))),
      getProduct: vi.fn((name: string) => of(result({
        ...product(name),
        links: { html: null, releasePolicy: null },
        releases: [release({
          name: '22',
          label: '22',
          releaseDate: '2025-01-01',
          isMaintained: true,
          eolFrom: '2027-01-01',
        })],
      }))),
      getOfficialAdapter: vi.fn(),
      getRecentChanges: vi.fn(() => []),
      recordProductSnapshot: vi.fn(() => null),
      getWatchlistState: vi.fn(() => ({ items: [], available: true })),
      getProductLifecycleSummaries: vi.fn(() => []),
    } as unknown as SoftwareLifecycleService;

    await TestBed.configureTestingModule({
      declarations: [SoftwareLifecycleComponent],
      imports: [CommonModule, RouterModule.forRoot([])],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({})),
            queryParamMap: of(convertToParamMap({})),
            snapshot: {
              paramMap: convertToParamMap({}),
              queryParamMap: convertToParamMap({}),
            },
          },
        },
        { provide: SoftwareLifecycleService, useValue: service },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SoftwareLifecycleComponent);
    fixture.detectChanges();
  });

  it('filters the dynamic catalog by product aliases, category, and API tags', () => {
    const component = fixture.componentInstance;
    component.searchTerm = 'oracle-java';
    expect(component.filteredProducts.map((item) => item.name)).toEqual(['oracle-jdk']);

    component.searchTerm = '';
    component.selectedCategory = 'database';
    expect(component.filteredProducts.map((item) => item.name)).toEqual(['postgresql']);

    component.selectedCategory = 'all';
    component.selectedTag = 'sql';
    expect(component.filteredProducts.map((item) => item.name)).toEqual(['postgresql']);
  });

  it('paginates large product lists instead of rendering the whole catalog at once', () => {
    const component = fixture.componentInstance;
    expect(component.totalPages).toBe(2);
    expect(component.groupedProducts.reduce((total, group) => total + group.products.length, 0)).toBe(60);

    component.changePage(1);
    expect(component.page).toBe(2);
    expect(component.groupedProducts.reduce((total, group) => total + group.products.length, 0)).toBe(2);
  });

  it('classifies past, near, supported, and unknown EOL data without assuming dates exist', () => {
    const component = fixture.componentInstance;
    const soon = new Date(Date.now() + 30 * 86400000).toISOString();

    expect(component.eolStatus(release({ eolFrom: '2020-01-01' }))).toBe('past');
    expect(component.eolStatus(release({ eolFrom: soon }))).toBe('soon');
    expect(component.eolStatus(release({ isEol: false, eolFrom: '2099-01-01' }))).toBe('supported');
    expect(component.eolStatus(release({ eol: true }))).toBe('past');
    expect(component.eolStatus(release({ eol: false }))).toBe('supported');
    expect(component.eolStatus(release({ eol: null }))).toBe('unknown');
  });

  it('filters releases by the selected upcoming EOL window', () => {
    const component = fixture.componentInstance;
    const nearDate = new Date(Date.now() + 20 * 86400000).toISOString();
    const laterDate = new Date(Date.now() + 60 * 86400000).toISOString();
    component.product = {
      ...product('runtime'),
      links: { html: null, releasePolicy: null },
      releases: [
        release({ name: 'near', label: 'Near', eolFrom: nearDate }),
        release({ name: 'later', label: 'Later', eolFrom: laterDate }),
        release({ name: 'unknown', label: 'Unknown' }),
      ],
    };
    component.eolView = 'upcoming';
    component.eolWindowDays = 30;

    expect(component.filteredReleases.map((item) => item.name)).toEqual(['near']);
    component.eolWindowDays = 90;
    expect(component.filteredReleases.map((item) => item.name)).toEqual(['near', 'later']);
  });

  it('compares no more than three release cycles and exports the filtered cycles as CSV', () => {
    const component = fixture.componentInstance;
    component.product = {
      ...product('runtime'),
      links: { html: null, releasePolicy: null },
      releases: ['1', '2', '3', '4'].map((name) => release({
        name,
        label: `Version ${name}`,
        isLts: name === '1',
      })),
    };

    component.toggleComparedRelease('1');
    component.toggleComparedRelease('2');
    expect(component.comparisonRows[0].values).toEqual(['Yes', 'No']);
    component.toggleComparedRelease('3');
    component.toggleComparedRelease('4');

    expect(component.selectedComparisonCycles).toEqual(['1', '2', '3']);
    expect(component.shareMessage).toContain('up to 3');
    expect(component.releaseCsv()).toContain('"Version 4"');
  });

  it('builds timeline segments from published milestone dates only', () => {
    const component = fixture.componentInstance;
    const cycle = release({
      name: '2025',
      label: '2025',
      releaseDate: '2025-01-01',
      supportFrom: '2026-01-01',
      eolFrom: '2027-01-01',
      eoesFrom: '2028-01-01',
    });
    component.product = {
      ...product('runtime'),
      links: { html: null, releasePolicy: null },
      releases: [cycle],
    };

    expect(component.timelineSegments(cycle).map((segment) => segment.kind))
      .toEqual(['active', 'security', 'extended']);
    expect(component.timelineMarkers(cycle).map((marker) => marker.kind))
      .toEqual(['release', 'active', 'security', 'extended']);
    expect(component.timelinePosition(cycle.releaseDate)).toBe(0);

    const releaseOnly = release({ name: '2024', releaseDate: '2024-01-01' });
    component.product = {
      ...product('runtime'),
      links: { html: null, releasePolicy: null },
      releases: [releaseOnly],
    };
    expect(component.timelineSegments(releaseOnly)).toEqual([]);
    expect(component.timelineMarkers(releaseOnly).map((marker) => marker.kind)).toEqual(['release']);
  });

  it('creates a share URL that preserves the current catalog filters', async () => {
    const component = fixture.componentInstance;
    component.searchTerm = 'PostgreSQL';
    component.selectedCategory = 'database';
    component.selectedTag = 'sql';

    await component.copyShareLink();

    const shareUrl = new URL(component.shareUrlValue);
    expect(shareUrl.searchParams.get('q')).toBe('PostgreSQL');
    expect(shareUrl.searchParams.get('category')).toBe('database');
    expect(shareUrl.searchParams.get('tag')).toBe('sql');
  });

  it('sorts and filters catalog products using known local lifecycle summaries', () => {
    const component = fixture.componentInstance;
    component.productLifecycleSummaries = new Map([
      ['oracle-jdk', {
        productName: 'oracle-jdk',
        latestCycle: '25',
        latestReleaseDate: '2025-01-01',
        hasLts: true,
        isMaintained: true,
        latestEolStatus: 'supported',
        nextEolDate: '2029-01-01',
        lastUpdated: lastChecked,
      }],
      ['postgresql', {
        productName: 'postgresql',
        latestCycle: '17',
        latestReleaseDate: '2025-06-01',
        hasLts: false,
        isMaintained: false,
        latestEolStatus: 'soon',
        nextEolDate: '2027-01-01',
        lastUpdated: lastChecked,
      }],
    ]);

    component.catalogSort = 'latest';
    expect(component.filteredProducts.slice(0, 2).map((item) => item.name))
      .toEqual(['postgresql', 'oracle-jdk']);

    component.catalogSupportFilter = 'maintained';
    expect(component.filteredProducts.map((item) => item.name)).toEqual(['oracle-jdk']);
  });

  it('calculates field coverage and offers only lifecycle-grounded upgrade candidates', () => {
    const component = fixture.componentInstance;
    component.product = {
      ...product('runtime'),
      links: { html: null, releasePolicy: null },
      releases: [
        release({ name: '1', label: 'Version 1', eolFrom: '2020-01-01', isMaintained: false }),
        release({
          name: '2',
          label: 'Version 2',
          releaseDate: '2025-01-01',
          isLts: true,
          isMaintained: true,
          latest: { name: '2.1', date: null, link: null },
          supportFrom: '2028-01-01',
          eolFrom: '2030-01-01',
          eoesFrom: '2032-01-01',
        }),
      ],
    };

    expect(component.upgradePlan?.target).toBe('Version 2');
    expect(component.dataCoverage.percentage).toBeGreaterThan(0);
    expect(component.dataCoverage.label).toContain('coverage');
  });

  it('creates RFC-style calendar entries for future lifecycle milestones', () => {
    const component = fixture.componentInstance;
    component.product = {
      ...product('runtime'),
      links: { html: null, releasePolicy: null },
      releases: [release({
        name: '2',
        label: 'Version, 2',
        eolFrom: '2099-01-01',
      })],
    };
    component.detailSourceLabel = 'Example Source';
    component.detailSourceUrl = sourceUrl;

    const calendar = component.lifecycleCalendarIcs();

    expect(calendar).toContain('BEGIN:VCALENDAR');
    expect(calendar).toContain('DTSTART;VALUE=DATE:20990101');
    expect(calendar).toContain('SUMMARY:RUNTIME Version\\, 2: End of life');
    expect(calendar).toContain('END:VCALENDAR');
  });

  it('builds a stack risk entry from fresh watched-product lifecycle data', () => {
    const component = fixture.componentInstance;
    component.watchlist = [{
      productName: 'nodejs',
      productLabel: 'Node.js',
      addedAt: lastChecked,
    }];

    component.loadStackRisk();

    expect(component.stackRiskLoading).toBe(false);
    expect(component.stackRiskItems).toHaveLength(1);
    expect(component.stackRiskItems[0]).toMatchObject({
      productName: 'nodejs',
      latestCycle: '22',
      latestEolStatus: 'soon',
      upgradeTarget: '22',
    });
  });
});

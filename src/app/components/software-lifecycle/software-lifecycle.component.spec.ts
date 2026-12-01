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
});

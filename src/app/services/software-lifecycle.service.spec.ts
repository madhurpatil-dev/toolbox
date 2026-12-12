import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ProductDetails, ProductSummary, SoftwareLifecycleService } from './software-lifecycle.service';

const sourceUrl = 'https://endoflife.date/products';
const lastChecked = '2026-03-19T10:00:00.000Z';

function productDetails(latestBuild: string): ProductDetails {
  return {
    name: 'nodejs',
    label: 'Node.js',
    category: 'lang',
    tags: ['language'],
    aliases: [],
    links: { html: null, releasePolicy: null },
    releases: [{
      name: '24',
      label: '24',
      codename: null,
      releaseDate: '2025-05-06',
      isLts: true,
      ltsFrom: null,
      isEol: false,
      isEoas: null,
      isEoes: null,
      isMaintained: null,
      latest: { name: latestBuild, date: null, link: null },
      support: null,
      supportFrom: null,
      eoasFrom: '2026-10-20',
      eol: null,
      eolFrom: '2028-04-30',
      eoesFrom: null,
    }],
  };
}

describe('SoftwareLifecycleService', () => {
  let service: SoftwareLifecycleService;
  let httpTestingController: HttpTestingController;

  beforeEach(() => {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith('dailyworkbench-software-lifecycle-v1:')) {
        localStorage.removeItem(key);
      }
    }

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SoftwareLifecycleService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTestingController.verify();
  });

  it('loads the complete API catalog through the Netlify function and validates products', async () => {
    const resultPromise = firstValueFrom(service.getProducts());
    const request = httpTestingController.expectOne((candidate) => (
      candidate.url === '/.netlify/functions/software-lifecycle'
      && candidate.params.get('action') === 'products'
    ));
    request.flush({
      data: {
        result: [{
          name: 'java',
          label: 'Java',
          category: 'lang',
          tags: ['language'],
          aliases: ['OpenJDK'],
        }],
      },
      sourceLabel: 'endoflife.date API v1',
      sourceUrl,
      lastChecked,
      stale: false,
    });

    const result = await resultPromise;
    expect(result.value).toEqual<ProductSummary[]>([{
      name: 'java',
      label: 'Java',
      category: 'lang',
      tags: ['language'],
      aliases: ['OpenJDK'],
    }]);
    expect(result.sourceLabel).toBe('endoflife.date API v1');
    expect(result.stale).toBe(false);
  });

  it('returns validated cached data as stale after a subsequent network failure', async () => {
    const freshPromise = firstValueFrom(service.getProducts());
    httpTestingController.expectOne((request) => request.params.get('action') === 'products').flush({
      data: { result: [{ name: 'java', category: 'lang' }] },
      sourceLabel: 'endoflife.date API v1',
      sourceUrl,
      lastChecked,
      stale: false,
    });
    const fresh = await freshPromise;

    const fallbackPromise = firstValueFrom(service.getProducts());
    httpTestingController.expectOne((request) => request.params.get('action') === 'products').flush(
      { message: 'Upstream unavailable' },
      { status: 502, statusText: 'Bad Gateway' },
    );
    const fallback = await fallbackPromise;

    expect(fresh.stale).toBe(false);
    expect(fallback.stale).toBe(true);
    expect(fallback.value).toEqual(fresh.value);
  });

  it('rejects invalid API payloads instead of treating them as successful empty data', async () => {
    const resultPromise = firstValueFrom(service.getProducts()).catch((error: unknown) => error);
    httpTestingController.expectOne((request) => request.params.get('action') === 'products').flush({
      data: { result: [{ label: 'Missing required product name' }] },
      sourceLabel: 'endoflife.date API v1',
      sourceUrl,
      lastChecked,
      stale: false,
    });

    const error = await resultPromise;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('invalid name');
  });

  it('preserves HTTP status details when a product is not found', async () => {
    const resultPromise = firstValueFrom(service.getProduct('missing-product'))
      .catch((error: unknown) => error);
    httpTestingController.expectOne(
      (request) => request.params.get('action') === 'product',
    ).flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });

    const error = await resultPromise;
    expect(error).toMatchObject({ status: 404 });
  });

  it('preserves boolean, date, and missing lifecycle fields from release cycles', async () => {
    const resultPromise = firstValueFrom(service.getProduct('oracle-jdk'));
    httpTestingController.expectOne(
      (request) => request.params.get('action') === 'product'
        && request.params.get('product') === 'oracle-jdk',
    ).flush({
      data: {
        result: {
          name: 'oracle-jdk',
          label: 'Oracle JDK',
          category: 'lang',
          releases: [
            {
              name: '27',
              isLts: false,
              isEol: true,
              eolFrom: '2026-03-31',
              latest: {
                name: '27.0.0',
                date: '2025-01-01',
                link: 'https://example.com/release-notes/27',
              },
            },
            { name: '25', isLts: true, isEol: false, eolFrom: null, eoesFrom: '2033-09-30' },
            { name: '24', eol: null },
          ],
        },
      },
      sourceLabel: 'endoflife.date API v1',
      sourceUrl: 'https://endoflife.date/oracle-jdk',
      lastChecked,
      stale: false,
    });

    const result = await resultPromise;
    expect(result.value.releases[0]).toMatchObject({
      name: '27',
      isLts: false,
      isEol: true,
      eolFrom: '2026-03-31',
    });
    expect(result.value.releases[1].eoesFrom).toBe('2033-09-30');
    expect(result.value.releases[2].isEol).toBeNull();
    expect(result.value.releases[2].eol).toBeNull();
    expect(result.value.releases[0].latest?.link).toBe('https://example.com/release-notes/27');
  });

  it('records fresh product changes locally and ignores stale snapshots', () => {
    expect(service.recordProductSnapshot(productDetails('24.0.0'), false)).toBeNull();
    expect(service.recordProductSnapshot(productDetails('24.0.9'), true)).toBeNull();

    const change = service.recordProductSnapshot(productDetails('24.0.1'), false);

    expect(change?.changes).toContain('24: latest build changed from 24.0.0 to 24.0.1');
    expect(service.getRecentChanges()).toEqual([change]);
  });

  it('does not report newly tracked maintenance fields as product changes', () => {
    service.recordProductSnapshot(productDetails('24.0.0'), false);
    const key = 'dailyworkbench-software-lifecycle-v1:history:nodejs';
    const snapshot = JSON.parse(localStorage.getItem(key)!) as {
      releases: Array<{ fields: Record<string, unknown> }>;
    };
    delete snapshot.releases[0].fields['isMaintained'];
    localStorage.setItem(key, JSON.stringify(snapshot));
    const updated = productDetails('24.0.1');
    updated.releases[0].isMaintained = true;

    const change = service.recordProductSnapshot(updated, false);

    expect(change?.changes).toEqual(['24: latest build changed from 24.0.0 to 24.0.1']);
  });

  it('hides maintenance-field backfill noise from recent changes', () => {
    localStorage.setItem('dailyworkbench-software-lifecycle-v1:recent-changes', JSON.stringify([{
      productName: 'nodejs',
      productLabel: 'Node.js',
      changedAt: new Date().toISOString(),
      changes: [
        '24: maintenance status changed from not reported to yes',
        '22: maintenance status changed from not reported to no',
      ],
    }]));

    expect(service.getRecentChanges()).toEqual([]);
  });

  it('stores and removes watched products in browser-local storage', () => {
    const item: ProductSummary = {
      name: 'nodejs',
      label: 'Node.js',
      category: 'lang',
      tags: [],
      aliases: [],
    };

    expect(service.toggleWatchlist(item).status).toBe('added');
    expect(service.getWatchlistState().items.map((entry) => entry.productName)).toEqual(['nodejs']);
    expect(service.toggleWatchlist(item).status).toBe('removed');
    expect(service.getWatchlistState().items).toEqual([]);
  });

  it('caps the browser-local watchlist at twelve products', () => {
    const products = Array.from({ length: 13 }, (_, index): ProductSummary => ({
      name: `runtime-${index}`,
      label: `Runtime ${index}`,
      category: 'lang',
      tags: [],
      aliases: [],
    }));

    products.slice(0, 12).forEach((item) => {
      expect(service.toggleWatchlist(item).status).toBe('added');
    });
    expect(service.toggleWatchlist(products[12]).status).toBe('limit');
    expect(service.getWatchlistState().items).toHaveLength(12);
  });

  it('exposes local lifecycle summaries for catalog sorting and filtering', () => {
    const details = productDetails('24.0.1');
    details.releases[0].isMaintained = true;
    service.recordProductSnapshot(details, false);

    expect(service.getProductLifecycleSummaries()).toEqual([expect.objectContaining({
      productName: 'nodejs',
      latestCycle: '24',
      hasLts: true,
      isMaintained: true,
      latestEolStatus: 'supported',
      nextEolDate: '2028-04-30',
    })]);
  });

  it('ignores catalog summaries from expired local snapshots', () => {
    service.recordProductSnapshot(productDetails('24.0.1'), false);
    const key = 'dailyworkbench-software-lifecycle-v1:history:nodejs';
    const snapshot = JSON.parse(localStorage.getItem(key)!) as { savedAt: number };
    snapshot.savedAt = Date.now() - 31 * 24 * 60 * 60 * 1000;
    localStorage.setItem(key, JSON.stringify(snapshot));

    expect(service.getProductLifecycleSummaries()).toEqual([]);
  });
});

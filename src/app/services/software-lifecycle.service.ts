import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Inject, Injectable } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { catchError, map, tap, timeout } from 'rxjs/operators';

const FUNCTION_ENDPOINT = '/.netlify/functions/software-lifecycle';
const CACHE_PREFIX = 'everydaystack-software-lifecycle-v1:';
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type LifecycleValue = string | boolean | null;

export interface LifecycleResult<T> {
  value: T;
  sourceLabel: string;
  sourceUrl: string;
  lastChecked: string;
  stale: boolean;
}

export interface ProductSummary {
  name: string;
  label: string;
  category: string;
  tags: string[];
  aliases: string[];
}

export interface OfficialAdapterSummary extends ProductSummary {
  sourceLabel: string;
  sourceUrl: string;
  latestVersion: string | null;
  lastChecked: string | null;
  stale: boolean;
}

export interface LatestBuild {
  name: string;
  date: string | null;
  link: string | null;
}

export interface ReleaseCycle {
  name: string;
  label: string;
  codename: string | null;
  releaseDate: string | null;
  isLts: boolean | null;
  ltsFrom: LifecycleValue;
  isEol: boolean | null;
  isEoas: boolean | null;
  isEoes: boolean | null;
  isMaintained: boolean | null;
  latest: LatestBuild | null;
  support: LifecycleValue;
  supportFrom: LifecycleValue;
  eoasFrom: LifecycleValue;
  eol: LifecycleValue;
  eolFrom: LifecycleValue;
  eoesFrom: LifecycleValue;
}

export interface ProductDetails extends ProductSummary {
  releases: ReleaseCycle[];
  links: {
    html: string | null;
    releasePolicy: string | null;
  };
}

interface CacheEntry {
  savedAt: number;
  response: unknown;
}

type Parser<T> = (value: unknown) => T;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readName(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return readString(value);
}

function readStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    .map((item) => item.trim());
}

function readLifecycleValue(value: unknown): LifecycleValue {
  return typeof value === 'string' || typeof value === 'boolean' ? value : null;
}

function readHttpsUrl(value: unknown): string | null {
  const candidate = readString(value);
  if (!candidate) return null;

  try {
    return new URL(candidate).protocol === 'https:' ? candidate : null;
  } catch {
    return null;
  }
}

function parseProductSummary(value: unknown): ProductSummary {
  if (!isRecord(value)) throw new Error('The software catalog contains an invalid product.');
  const name = readString(value['name']);
  if (!name || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(name)) {
    throw new Error('The software catalog contains a product with an invalid name.');
  }

  return {
    name,
    label: readString(value['label']) ?? name,
    category: readString(value['category']) ?? 'other',
    tags: readStringList(value['tags']),
    aliases: readStringList(value['aliases']),
  };
}

function parseProductList(value: unknown): ProductSummary[] {
  if (!isRecord(value) || !Array.isArray(value['result'])) {
    throw new Error('The software catalog response has an invalid shape.');
  }
  return value['result'].map(parseProductSummary);
}

function parseLatestBuild(value: unknown): LatestBuild | null {
  if (typeof value === 'string') {
    return { name: value, date: null, link: null };
  }
  if (!isRecord(value)) return null;
  const name = readName(value['name']);
  if (!name) return null;
  return {
    name,
    date: readString(value['date']),
    link: readHttpsUrl(value['link']),
  };
}

function parseReleaseCycle(value: unknown): ReleaseCycle {
  if (!isRecord(value)) throw new Error('The product response contains an invalid release cycle.');
  const name = readName(value['name']) ?? readName(value['cycle']);
  if (!name) throw new Error('The product response contains a release without a version.');

  return {
    name,
    label: readString(value['label']) ?? name,
    codename: readString(value['codename']),
    releaseDate: readString(value['releaseDate']),
    isLts: typeof value['isLts'] === 'boolean' ? value['isLts'] : null,
    ltsFrom: readLifecycleValue(value['ltsFrom']),
    isEol: typeof value['isEol'] === 'boolean' ? value['isEol'] : null,
    isEoas: typeof value['isEoas'] === 'boolean' ? value['isEoas'] : null,
    isEoes: typeof value['isEoes'] === 'boolean' ? value['isEoes'] : null,
    isMaintained: typeof value['isMaintained'] === 'boolean' ? value['isMaintained'] : null,
    latest: parseLatestBuild(value['latest']),
    support: readLifecycleValue(value['support']),
    supportFrom: readLifecycleValue(value['supportFrom']),
    eoasFrom: readLifecycleValue(value['eoasFrom']),
    eol: readLifecycleValue(value['eol']),
    eolFrom: readLifecycleValue(value['eolFrom']),
    eoesFrom: readLifecycleValue(value['eoesFrom']),
  };
}

function parseProductDetails(value: unknown): ProductDetails {
  if (!isRecord(value) || !isRecord(value['result'])) {
    throw new Error('The product details response has an invalid shape.');
  }
  const product = value['result'];
  const summary = parseProductSummary(product);
  if (!Array.isArray(product['releases'])) {
    throw new Error(`The product response for ${summary.label} has no release list.`);
  }
  const links = isRecord(product['links']) ? product['links'] : {};

  return {
    ...summary,
    releases: product['releases'].map(parseReleaseCycle),
    links: {
      html: readHttpsUrl(links['html']),
      releasePolicy: readHttpsUrl(links['releasePolicy']),
    },
  };
}

function parseLatestRelease(value: unknown): ReleaseCycle {
  if (!isRecord(value)) throw new Error('The latest release response has an invalid shape.');
  return parseReleaseCycle(value['result']);
}

function parseAdapters(value: unknown): OfficialAdapterSummary[] {
  if (!Array.isArray(value)) throw new Error('The official-source adapter list is invalid.');
  return value.map((item) => {
    if (!isRecord(item)) throw new Error('The official-source adapter list contains an invalid item.');
    const summary = parseProductSummary(item);
    const sourceLabel = readString(item['sourceLabel']);
    const sourceUrl = readHttpsUrl(item['sourceUrl']);
    if (!sourceLabel || !sourceUrl) {
      throw new Error(`The official source for ${summary.label} is invalid.`);
    }

    return {
      ...summary,
      sourceLabel,
      sourceUrl,
      latestVersion: readString(item['latestVersion']),
      lastChecked: readString(item['lastChecked']),
      stale: item['stale'] === true,
    };
  });
}

function parseApiEnvelope<T>(value: unknown, parser: Parser<T>): LifecycleResult<T> {
  if (!isRecord(value)) throw new Error('The software lifecycle function returned an invalid response.');
  const sourceLabel = readString(value['sourceLabel']);
  const sourceUrl = readHttpsUrl(value['sourceUrl']);
  const lastChecked = readString(value['lastChecked']);
  if (!sourceLabel || !sourceUrl || !lastChecked || !Number.isFinite(Date.parse(lastChecked))) {
    throw new Error('The software lifecycle response is missing valid source metadata.');
  }

  return {
    value: parser(value['data']),
    sourceLabel,
    sourceUrl,
    lastChecked,
    stale: value['stale'] === true,
  };
}

@Injectable({ providedIn: 'root' })
export class SoftwareLifecycleService {
  private readonly memoryCache = new Map<string, CacheEntry>();

  constructor(
    private readonly http: HttpClient,
    @Inject(DOCUMENT) private readonly document: Document,
  ) {}

  getProducts(): Observable<LifecycleResult<ProductSummary[]>> {
    return this.request('products', undefined, 'products', parseProductList);
  }

  getProduct(product: string): Observable<LifecycleResult<ProductDetails>> {
    return this.request('product', product, `product:${product}`, parseProductDetails);
  }

  getLatestRelease(product: string): Observable<LifecycleResult<ReleaseCycle>> {
    return this.request('latest', product, `latest:${product}`, parseLatestRelease);
  }

  getOfficialAdapters(): Observable<LifecycleResult<OfficialAdapterSummary[]>> {
    return this.request('adapters', undefined, 'adapters', parseAdapters);
  }

  getOfficialAdapter(product: string): Observable<LifecycleResult<ProductDetails>> {
    return this.request('adapter', product, `adapter:${product}`, parseProductDetails);
  }

  private request<T>(
    action: string,
    product: string | undefined,
    cacheKey: string,
    parser: Parser<T>,
  ): Observable<LifecycleResult<T>> {
    let params = new HttpParams().set('action', action);
    if (product) params = params.set('product', product);

    return this.http.get<unknown>(FUNCTION_ENDPOINT, { params }).pipe(
      timeout({ first: 20000 }),
      map((response) => ({ response, result: parseApiEnvelope(response, parser) })),
      tap(({ response }) => {
        const entry = { savedAt: Date.now(), response };
        this.memoryCache.set(cacheKey, entry);
        this.writeStorage(cacheKey, entry);
      }),
      map(({ result }) => result),
      catchError((error: unknown) => {
        const cached = this.readCachedResponse(cacheKey, parser);
        if (cached) return of(cached);
        return throwError(() => error);
      }),
    );
  }

  private readCachedResponse<T>(cacheKey: string, parser: Parser<T>): LifecycleResult<T> | null {
    const cached = this.memoryCache.get(cacheKey) ?? this.readStorage(cacheKey);
    if (!cached || Date.now() - cached.savedAt > MAX_CACHE_AGE_MS) return null;

    try {
      return { ...parseApiEnvelope(cached.response, parser), stale: true };
    } catch {
      return null;
    }
  }

  private readStorage(cacheKey: string): CacheEntry | undefined {
    try {
      const storage = this.document.defaultView?.localStorage;
      const serialized = storage?.getItem(`${CACHE_PREFIX}${cacheKey}`);
      if (!serialized) return undefined;

      const entry: unknown = JSON.parse(serialized);
      if (!isRecord(entry) || typeof entry['savedAt'] !== 'number'
        || !Number.isFinite(entry['savedAt'])
        || Date.now() - entry['savedAt'] > MAX_CACHE_AGE_MS
        || !('response' in entry)) {
        storage?.removeItem(`${CACHE_PREFIX}${cacheKey}`);
        return undefined;
      }

      return { savedAt: entry['savedAt'], response: entry['response'] };
    } catch {
      return undefined;
    }
  }

  private writeStorage(cacheKey: string, entry: CacheEntry): void {
    try {
      this.document.defaultView?.localStorage.setItem(
        `${CACHE_PREFIX}${cacheKey}`,
        JSON.stringify(entry),
      );
    } catch {
      // The in-memory cache still supports this session if browser storage is unavailable.
    }
  }
}

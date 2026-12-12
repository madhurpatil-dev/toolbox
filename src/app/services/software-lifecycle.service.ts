import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Inject, Injectable } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { catchError, map, tap, timeout } from 'rxjs/operators';

const FUNCTION_ENDPOINT = '/.netlify/functions/software-lifecycle';
const CACHE_PREFIX = 'dailyworkbench-software-lifecycle-v1:';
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

export interface ProductChangeEvent {
  productName: string;
  productLabel: string;
  changedAt: string;
  changes: string[];
}

export interface WatchlistItem {
  productName: string;
  productLabel: string;
  addedAt: string;
}

export interface WatchlistState {
  items: WatchlistItem[];
  available: boolean;
}

export interface WatchlistToggleResult extends WatchlistState {
  status: 'added' | 'removed' | 'limit' | 'unavailable';
}

export interface ProductLifecycleSummary {
  productName: string;
  latestCycle: string | null;
  latestReleaseDate: string | null;
  hasLts: boolean | null;
  isMaintained: boolean | null;
  latestEolStatus: 'past' | 'soon' | 'supported' | 'unknown';
  nextEolDate: string | null;
  lastUpdated: string;
}

interface CacheEntry {
  savedAt: number;
  response: unknown;
}

interface ReleaseHistorySnapshot {
  name: string;
  label: string;
  fields: Record<string, LifecycleValue>;
  untrackedFields?: string[];
}

interface ProductHistorySnapshot {
  savedAt: number;
  releases: ReleaseHistorySnapshot[];
}

type Parser<T> = (value: unknown) => T;

const HISTORY_STORAGE_KEY = `${CACHE_PREFIX}recent-changes`;
const HISTORY_SNAPSHOT_PREFIX = `${CACHE_PREFIX}history:`;
const WATCHLIST_STORAGE_KEY = `${CACHE_PREFIX}watchlist`;
const HISTORY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 30;
export const MAX_WATCHLIST_ITEMS = 12;
const HISTORY_FIELDS = [
  { key: 'releaseDate', label: 'release date' },
  { key: 'isLts', label: 'LTS status' },
  { key: 'isMaintained', label: 'maintenance status' },
  { key: 'latestBuild', label: 'latest build' },
  { key: 'activeSupport', label: 'active support date' },
  { key: 'securityEol', label: 'security support / EOL date' },
  { key: 'extendedSupport', label: 'extended support date' },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseHistorySnapshot(value: unknown): ProductHistorySnapshot | null {
  if (!isRecord(value) || typeof value['savedAt'] !== 'number'
    || !Number.isFinite(value['savedAt']) || !Array.isArray(value['releases'])) {
    return null;
  }

  const releases: ReleaseHistorySnapshot[] = [];
  for (const item of value['releases']) {
    if (!isRecord(item) || typeof item['name'] !== 'string'
      || typeof item['label'] !== 'string' || !isRecord(item['fields'])) {
      return null;
    }

    const fields: Record<string, LifecycleValue> = {};
    const untrackedFields: string[] = [];
    for (const { key } of HISTORY_FIELDS) {
      const hasField = Object.prototype.hasOwnProperty.call(item['fields'], key);
      const field = hasField ? item['fields'][key] : null;
      if (field !== null && typeof field !== 'string' && typeof field !== 'boolean') return null;
      fields[key] = field;
      if (!hasField) untrackedFields.push(key);
    }
    releases.push({ name: item['name'], label: item['label'], fields, untrackedFields });
  }

  return { savedAt: value['savedAt'], releases };
}

function parseChangeEvents(value: unknown): ProductChangeEvent[] {
  if (!Array.isArray(value)) return [];
  const events: ProductChangeEvent[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item['productName'] !== 'string'
      || typeof item['productLabel'] !== 'string' || typeof item['changedAt'] !== 'string'
      || !Number.isFinite(Date.parse(item['changedAt'])) || !Array.isArray(item['changes'])) {
      continue;
    }

    const changes = item['changes'].filter((change): change is string => typeof change === 'string');
    if (changes.length !== item['changes'].length) continue;
    events.push({
      productName: item['productName'],
      productLabel: item['productLabel'],
      changedAt: item['changedAt'],
      changes,
    });
  }
  return events;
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

  recordProductSnapshot(product: ProductDetails, stale: boolean): ProductChangeEvent | null {
    if (stale) return null;

    try {
      const storage = this.document.defaultView?.localStorage;
      if (!storage) return null;

      const now = Date.now();
      const snapshotKey = `${HISTORY_SNAPSHOT_PREFIX}${product.name}`;
      const previous = parseHistorySnapshot(this.readJson(storage.getItem(snapshotKey)));
      const snapshot = this.createHistorySnapshot(product, now);
      storage.setItem(snapshotKey, JSON.stringify(snapshot));
      if (!previous || now - previous.savedAt > HISTORY_MAX_AGE_MS) return null;

      const changes = this.diffProductSnapshot(previous, snapshot);
      if (!changes.length) return null;

      const event: ProductChangeEvent = {
        productName: product.name,
        productLabel: product.label,
        changedAt: new Date(now).toISOString(),
        changes,
      };
      const recent = this.readRecentChangesFrom(storage)
        .filter((item) => now - Date.parse(item.changedAt) <= HISTORY_MAX_AGE_MS
          && !this.isMaintenanceSchemaBackfill(item));
      storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([event, ...recent].slice(0, HISTORY_LIMIT)));
      return event;
    } catch {
      return null;
    }
  }

  getRecentChanges(): ProductChangeEvent[] {
    try {
      const storage = this.document.defaultView?.localStorage;
      if (!storage) return [];
      const now = Date.now();
      const changes = this.readRecentChangesFrom(storage)
        .filter((item) => now - Date.parse(item.changedAt) <= HISTORY_MAX_AGE_MS
          && !this.isMaintenanceSchemaBackfill(item));
      return changes.slice(0, HISTORY_LIMIT);
    } catch {
      return [];
    }
  }

  getWatchlistState(): WatchlistState {
    try {
      const storage = this.document.defaultView?.localStorage;
      if (!storage) return { items: [], available: false };
      const serialized = storage.getItem(WATCHLIST_STORAGE_KEY);
      const parsed = serialized ? this.parseWatchlist(JSON.parse(serialized) as unknown) : [];
      return parsed ? { items: parsed, available: true } : { items: [], available: false };
    } catch {
      return { items: [], available: false };
    }
  }

  toggleWatchlist(product: ProductSummary): WatchlistToggleResult {
    try {
      const storage = this.document.defaultView?.localStorage;
      if (!storage) return { items: [], available: false, status: 'unavailable' };
      const serialized = storage.getItem(WATCHLIST_STORAGE_KEY);
      const current = serialized ? this.parseWatchlist(JSON.parse(serialized) as unknown) : [];
      if (!current) return { items: [], available: false, status: 'unavailable' };

      const existing = current.some((item) => item.productName === product.name);
      if (!existing && current.length >= MAX_WATCHLIST_ITEMS) {
        return { items: current, available: true, status: 'limit' };
      }

      const items = existing
        ? current.filter((item) => item.productName !== product.name)
        : [{
            productName: product.name,
            productLabel: product.label,
            addedAt: new Date().toISOString(),
          }, ...current];
      storage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(items));
      return { items, available: true, status: existing ? 'removed' : 'added' };
    } catch {
      return { items: [], available: false, status: 'unavailable' };
    }
  }

  getProductLifecycleSummaries(): ProductLifecycleSummary[] {
    try {
      const storage = this.document.defaultView?.localStorage;
      if (!storage) return [];
      const summaries: ProductLifecycleSummary[] = [];

      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (!key?.startsWith(HISTORY_SNAPSHOT_PREFIX)) continue;
        const productName = key.slice(HISTORY_SNAPSHOT_PREFIX.length);
        if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(productName)) continue;
        const snapshot = parseHistorySnapshot(this.readJson(storage.getItem(key)));
        if (!snapshot || Date.now() - snapshot.savedAt > HISTORY_MAX_AGE_MS
          || snapshot.savedAt > Date.now()) {
          continue;
        }

        const latest = snapshot.releases.reduce<ReleaseHistorySnapshot | null>((current, release) => {
          if (!current) return release;
          const currentDate = this.historyDate(current.fields['releaseDate']);
          const releaseDate = this.historyDate(release.fields['releaseDate']);
          if (currentDate !== null && releaseDate !== null) {
            return releaseDate > currentDate ? release : current;
          }
          return release.name.localeCompare(current.name, undefined, { numeric: true }) > 0
            ? release
            : current;
        }, null);
        const latestReleaseDate = latest?.fields['releaseDate'] ?? null;
        const maintenance = latest?.fields['isMaintained'] ?? null;
        const latestEol = latest?.fields['securityEol'] ?? null;
        const ltsValues = snapshot.releases.map((release) => release.fields['isLts']);
        const hasLts = ltsValues.includes(true)
          ? true
          : ltsValues.length > 0 && ltsValues.every((value) => value === false) ? false : null;
        const nextEolDate = snapshot.releases
          .map((release) => release.fields['securityEol'])
          .filter((value): value is string => typeof value === 'string'
            && Number.isFinite(Date.parse(value)) && Date.parse(value) >= Date.now())
          .sort((left, right) => Date.parse(left) - Date.parse(right))[0] ?? null;

        summaries.push({
          productName,
          latestCycle: latest?.label ?? null,
          latestReleaseDate: typeof latestReleaseDate === 'string' ? latestReleaseDate : null,
          hasLts,
          isMaintained: typeof maintenance === 'boolean' ? maintenance : null,
          latestEolStatus: this.historyEolStatus(latestEol),
          nextEolDate,
          lastUpdated: new Date(snapshot.savedAt).toISOString(),
        });
      }
      return summaries;
    } catch {
      return [];
    }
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

  private createHistorySnapshot(product: ProductDetails, savedAt: number): ProductHistorySnapshot {
    return {
      savedAt,
      releases: product.releases.map((release) => ({
        name: release.name,
        label: release.label,
        fields: {
          releaseDate: release.releaseDate,
          isLts: release.isLts,
          isMaintained: release.isMaintained,
          latestBuild: release.latest?.name ?? null,
          activeSupport: this.firstValue([release.eoasFrom, release.supportFrom, release.support]),
          securityEol: this.firstValue([release.eolFrom, release.eol, release.isEol]),
          extendedSupport: this.firstValue([release.eoesFrom, release.isEoes]),
        },
      })),
    };
  }

  private diffProductSnapshot(
    previous: ProductHistorySnapshot,
    current: ProductHistorySnapshot,
  ): string[] {
    const previousReleases = new Map(previous.releases.map((release) => [release.name, release]));
    const currentReleases = new Map(current.releases.map((release) => [release.name, release]));
    const changes: string[] = [];

    for (const release of current.releases) {
      const oldRelease = previousReleases.get(release.name);
      if (!oldRelease) {
        changes.push(`${release.label}: release cycle added`);
        continue;
      }

      for (const { key, label } of HISTORY_FIELDS) {
        if (oldRelease.untrackedFields?.includes(key)) continue;
        const oldValue = oldRelease.fields[key] ?? null;
        const newValue = release.fields[key] ?? null;
        if (oldValue !== newValue) {
          changes.push(
            `${release.label}: ${label} changed from ${this.historyValue(oldValue)} to ${this.historyValue(newValue)}`,
          );
        }
      }
    }

    for (const release of previous.releases) {
      if (!currentReleases.has(release.name)) {
        changes.push(`${release.label}: release cycle removed`);
      }
    }

    return changes.slice(0, 20);
  }

  private firstValue(values: LifecycleValue[]): LifecycleValue {
    return values.find((value) => value !== null) ?? null;
  }

  private historyValue(value: LifecycleValue): string {
    if (value === null) return 'not reported';
    if (typeof value === 'boolean') return value ? 'yes' : 'no';
    return value;
  }

  private readJson(value: string | null): unknown {
    if (!value) return null;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }

  private readRecentChangesFrom(storage: Storage): ProductChangeEvent[] {
    return parseChangeEvents(this.readJson(storage.getItem(HISTORY_STORAGE_KEY)));
  }

  private parseWatchlist(value: unknown): WatchlistItem[] | null {
    if (!Array.isArray(value)) return null;
    const items: WatchlistItem[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      if (!isRecord(item) || typeof item['productName'] !== 'string'
        || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(item['productName'])
        || typeof item['productLabel'] !== 'string'
        || typeof item['addedAt'] !== 'string' || !Number.isFinite(Date.parse(item['addedAt']))) {
        return null;
      }
      if (seen.has(item['productName'])) continue;
      seen.add(item['productName']);
      items.push({
        productName: item['productName'],
        productLabel: item['productLabel'],
        addedAt: item['addedAt'],
      });
    }
    return items.slice(0, MAX_WATCHLIST_ITEMS);
  }

  private historyDate(value: LifecycleValue | undefined): number | null {
    if (typeof value !== 'string') return null;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  private historyEolStatus(value: LifecycleValue): ProductLifecycleSummary['latestEolStatus'] {
    if (value === true) return 'past';
    const timestamp = this.historyDate(value);
    if (timestamp === null) return value === false ? 'supported' : 'unknown';
    const daysRemaining = (timestamp - Date.now()) / 86400000;
    if (daysRemaining < 0) return 'past';
    return daysRemaining <= 180 ? 'soon' : 'supported';
  }

  private isMaintenanceSchemaBackfill(event: ProductChangeEvent): boolean {
    // Hide one-time history noise from snapshots created before maintenance status was tracked.
    return event.changes.length > 1 && event.changes.every((change) => (
      /^.+: maintenance status changed from not reported to (yes|no)$/.test(change)
    ));
  }
}

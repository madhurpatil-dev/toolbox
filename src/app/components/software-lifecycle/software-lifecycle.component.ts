import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  Inject,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  LifecycleResult,
  MAX_WATCHLIST_ITEMS,
  OfficialAdapterSummary,
  ProductLifecycleSummary,
  ProductChangeEvent,
  ProductDetails,
  ProductSummary,
  ReleaseCycle,
  SoftwareLifecycleService,
  WatchlistItem,
} from '../../services/software-lifecycle.service';
import {
  ANGULAR_COMPATIBILITY,
  ANGULAR_COMPATIBILITY_SOURCE,
  ANGULAR_COMPATIBILITY_VERIFIED_AT,
} from './compatibility-matrix';
import { from, Observable, of, throwError } from 'rxjs';
import { catchError, map, mergeMap, toArray } from 'rxjs/operators';

interface ProductGroup {
  category: string;
  label: string;
  products: ProductSummary[];
}

interface ComparisonRow {
  label: string;
  values: string[];
}

interface TimelineSegment {
  kind: 'active' | 'security' | 'extended';
  left: number;
  width: number;
}

interface TimelineMarker {
  kind: 'release' | 'active' | 'security' | 'extended';
  date: string;
  position: number;
}

interface TimelineBounds {
  start: number;
  end: number;
}

interface StackRiskItem {
  productName: string;
  productLabel: string;
  latestCycle: string | null;
  latestEolStatus: EolStatus;
  nextEolDate: string | null;
  upgradeTarget: string | null;
  stale: boolean;
  error: string;
}

interface DataCoverage {
  known: number;
  total: number;
  percentage: number;
  label: string;
}

interface CalendarEvent {
  uid: string;
  summary: string;
  date: string;
  description: string;
}

type EolStatus = 'past' | 'soon' | 'supported' | 'unknown';
type CatalogSort = 'category' | 'name' | 'latest' | 'lts' | 'eol';
type CatalogSupportFilter = 'all' | 'maintained' | 'unmaintained' | 'unknown';

const CATEGORY_LABELS: Record<string, string> = {
  lang: 'Languages',
  database: 'Databases',
  framework: 'Frameworks',
  os: 'Operating systems',
};

const PAGE_SIZE = 60;
const DEFAULT_EOL_WINDOW_DAYS = 180;
const MAX_COMPARED_RELEASES = 3;

@Component({
  selector: 'app-software-lifecycle',
  templateUrl: './software-lifecycle.component.html',
  styleUrls: ['./software-lifecycle.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class SoftwareLifecycleComponent {
  products: ProductSummary[] = [];
  adapters: OfficialAdapterSummary[] = [];
  product: ProductDetails | null = null;
  latestRelease: ReleaseCycle | null = null;
  lastChecked = '';
  catalogLastChecked = '';
  catalogError = '';
  adapterError = '';
  detailError = '';
  latestWarning = '';
  searchTerm = '';
  selectedCategory = 'all';
  selectedTag = 'all';
  eolWindowDays = DEFAULT_EOL_WINDOW_DAYS;
  eolView: 'all' | 'upcoming' = 'all';
  catalogSort: CatalogSort = 'category';
  catalogSupportFilter: CatalogSupportFilter = 'all';
  productLifecycleSummaries = new Map<string, ProductLifecycleSummary>();
  selectedComparisonCycles: string[] = [];
  recentChanges: ProductChangeEvent[] = [];
  watchlist: WatchlistItem[] = [];
  watchlistAvailable = true;
  productChange: ProductChangeEvent | null = null;
  shareMessage = '';
  shareUrlValue = '';
  exportMessage = '';
  calendarMessage = '';
  watchlistMessage = '';
  notificationMessage = '';
  stackRiskItems: StackRiskItem[] = [];
  stackRiskLoading = false;
  stackRiskError = '';
  detailSourceLabel = '';
  detailSourceUrl = '';
  page = 1;
  readonly pageSize = PAGE_SIZE;
  readonly eolWindows = [30, 90, 180, 365];
  readonly maxWatchlistItems = MAX_WATCHLIST_ITEMS;
  readonly compatibilityRows = ANGULAR_COMPATIBILITY;
  readonly compatibilitySource = ANGULAR_COMPATIBILITY_SOURCE;
  readonly compatibilityVerifiedAt = ANGULAR_COMPATIBILITY_VERIFIED_AT;
  isCatalogLoading = false;
  isAdaptersLoading = false;
  isDetailLoading = false;
  isLatestLoading = false;
  isCatalogStale = false;
  isDetailStale = false;
  detailIsAdapter = false;
  private requestId = 0;
  private stackRiskRequestId = 0;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly service: SoftwareLifecycleService,
    private readonly cdr: ChangeDetectorRef,
    private readonly router: Router,
    @Inject(DOCUMENT) private readonly document: Document,
    private readonly destroyRef: DestroyRef,
  ) {
    this.refreshLocalState();
    this.route.paramMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const product = params.get('product');
        if (product === null) {
          this.loadCatalog();
        } else {
          this.loadProduct(product);
        }
      });
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        if (this.route.snapshot.paramMap.get('product') === null) {
          this.searchTerm = params.get('q') ?? '';
          this.selectedCategory = params.get('category') ?? 'all';
          this.selectedTag = params.get('tag') ?? 'all';
          this.catalogSort = this.parseCatalogSort(params.get('sort'));
          this.catalogSupportFilter = this.parseCatalogSupportFilter(params.get('support'));
          this.page = 1;
          this.cdr.markForCheck();
        }
      });
  }

  get isDetailPage(): boolean {
    return this.product !== null || this.isDetailLoading || Boolean(this.detailError);
  }

  get categories(): string[] {
    return [...new Set([
      ...this.products.map((product) => product.category),
      ...this.adapters.map((adapter) => adapter.category),
    ])].sort((left, right) => this.categoryLabel(left).localeCompare(this.categoryLabel(right)));
  }

  get tags(): string[] {
    return [...new Set([
      ...this.products.flatMap((product) => product.tags),
      ...this.adapters.flatMap((adapter) => adapter.tags),
    ])].sort((left, right) => left.localeCompare(right));
  }

  get filteredProducts(): ProductSummary[] {
    return this.products
      .filter((product) => this.matchesFilters(product))
      .sort((left, right) => this.compareProducts(left, right));
  }

  get filteredAdapters(): OfficialAdapterSummary[] {
    const apiProducts = new Set(this.products.map((product) => product.name));
    return this.adapters
      .filter((adapter) => !apiProducts.has(adapter.name) && this.matchesFilters(adapter))
      .sort((left, right) => left.label.localeCompare(right.label));
  }

  get notificationPermission(): NotificationPermission | 'unsupported' {
    return this.document.defaultView?.Notification?.permission ?? 'unsupported';
  }

  get dataCoverage(): DataCoverage {
    const releases = this.product?.releases ?? [];
    if (!releases.length) return { known: 0, total: 0, percentage: 0, label: 'No release data' };

    const total = releases.length * 7;
    const known = releases.reduce((count, release) => count + [
      release.releaseDate !== null,
      release.isLts !== null,
      release.isMaintained !== null,
      release.latest !== null,
      this.firstValue([release.eoasFrom, release.supportFrom, release.support]) !== null,
      this.firstValue([release.eolFrom, release.eol, release.isEol]) !== null,
      this.firstValue([release.eoesFrom, release.isEoes]) !== null,
    ].filter(Boolean).length, 0);
    const percentage = Math.round((known / total) * 100);
    const label = percentage >= 70
      ? 'Broader field coverage'
      : percentage >= 35 ? 'Partial field coverage' : 'Limited field coverage';
    return { known, total, percentage, label };
  }

  get upgradePlan(): { latest: string; target: string | null; note: string } | null {
    if (!this.product?.releases.length) return null;
    const latest = this.newestRelease(this.product.releases);
    if (!latest) return null;

    const target = this.newestRelease(this.product.releases.filter((release) => (
      this.eolStatus(release) !== 'past' && release.isMaintained !== false
    )));
    if (this.eolStatus(latest) === 'past' || latest.isMaintained === false) {
      return {
        latest: latest.label,
        target: target && target.name !== latest.name ? target.label : null,
        note: target && target.name !== latest.name
          ? 'Review this newer in-support cycle as an upgrade candidate; verify compatibility and vendor guidance before upgrading.'
          : 'No in-support upgrade target is reported. Check the official release policy before planning an upgrade.',
      };
    }

    return {
      latest: latest.label,
      target: latest.label,
      note: 'The latest listed cycle is not marked past end-of-life. Confirm compatibility and support details with the official source.',
    };
  }

  get hasFutureCalendarEvents(): boolean {
    return this.product ? this.calendarEvents(this.product).length > 0 : false;
  }

  get groupedProducts(): ProductGroup[] {
    const start = (this.page - 1) * PAGE_SIZE;
    const pageProducts = this.filteredProducts.slice(start, start + PAGE_SIZE);
    const groups = new Map<string, ProductSummary[]>();
    for (const product of pageProducts) {
      const group = groups.get(product.category) ?? [];
      group.push(product);
      groups.set(product.category, group);
    }

    return [...groups.entries()].map(([category, products]) => ({
      category,
      label: this.categoryLabel(category),
      products,
    }));
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredProducts.length / PAGE_SIZE));
  }

  get firstVisibleProduct(): number {
    return this.filteredProducts.length ? (this.page - 1) * PAGE_SIZE + 1 : 0;
  }

  get lastVisibleProduct(): number {
    return Math.min(this.page * PAGE_SIZE, this.filteredProducts.length);
  }

  get filteredReleases(): ReleaseCycle[] {
    const releases = this.product?.releases ?? [];
    if (this.eolView !== 'upcoming') return releases;

    return releases
      .filter((release) => {
        const eolDate = this.eolTimestamp(release);
        if (eolDate === null) return false;
        const remainingDays = (eolDate - Date.now()) / 86400000;
        return remainingDays >= 0 && remainingDays <= this.eolWindowDays;
      })
      .sort((left, right) => (this.eolTimestamp(left) ?? 0) - (this.eolTimestamp(right) ?? 0));
  }

  get comparedReleases(): ReleaseCycle[] {
    const releases = this.product?.releases ?? [];
    return this.selectedComparisonCycles
      .map((name) => releases.find((release) => release.name === name))
      .filter((release): release is ReleaseCycle => release !== undefined);
  }

  get comparisonRows(): ComparisonRow[] {
    const releases = this.comparedReleases;
    return [
      { label: 'LTS', values: releases.map((release) => this.booleanValue(release.isLts)) },
      { label: 'Latest patch / build', values: releases.map((release) => release.latest?.name ?? 'Not reported') },
      { label: 'Release date', values: releases.map((release) => this.formatDate(release.releaseDate)) },
      { label: 'Active support through', values: releases.map((release) => this.supportDate(release)) },
      { label: 'Security support / EOL', values: releases.map((release) => this.eolDate(release)) },
      { label: 'Extended support', values: releases.map((release) => this.extendedSupportDate(release)) },
      { label: 'Status', values: releases.map((release) => this.eolStatusLabel(this.eolStatus(release))) },
    ];
  }

  get timelineReleases(): ReleaseCycle[] {
    return (this.product?.releases ?? [])
      .filter((release) => this.timelineDates(release).length > 0)
      .sort((left, right) => (
        Date.parse(right.releaseDate ?? '') - Date.parse(left.releaseDate ?? '')
      ))
      .slice(0, 12);
  }

  get timelineBounds(): TimelineBounds | null {
    const dates = (this.product?.releases ?? []).flatMap((release) => this.timelineDates(release));
    const timestamps = dates.map((date) => Date.parse(date)).filter(Number.isFinite);
    if (!timestamps.length) return null;

    const start = Math.min(...timestamps);
    const end = Math.max(Date.now(), ...timestamps);
    return { start, end: end > start ? end : start + 86400000 };
  }

  isWatchlisted(productName: string): boolean {
    return this.watchlist.some((item) => item.productName === productName);
  }

  lifecycleSummary(productName: string): ProductLifecycleSummary | null {
    return this.productLifecycleSummaries.get(productName) ?? null;
  }

  onSearchChange(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.searchTerm = event.target.value;
      this.page = 1;
      this.shareMessage = '';
    }
  }

  onCatalogSortChange(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    this.catalogSort = this.parseCatalogSort(event.target.value);
    this.page = 1;
    this.shareMessage = '';
  }

  onCatalogSupportFilterChange(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    this.catalogSupportFilter = this.parseCatalogSupportFilter(event.target.value);
    this.page = 1;
    this.shareMessage = '';
  }

  onFiltersChange(): void {
    this.page = 1;
    this.shareMessage = '';
  }

  onCategoryChange(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.selectedCategory = event.target.value;
      this.onFiltersChange();
    }
  }

  onTagChange(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.selectedTag = event.target.value;
      this.onFiltersChange();
    }
  }

  changePage(direction: -1 | 1): void {
    this.page = Math.min(this.totalPages, Math.max(1, this.page + direction));
  }

  onEolViewChange(event: Event): void {
    if (event.target instanceof HTMLSelectElement) {
      this.eolView = event.target.value === 'upcoming' ? 'upcoming' : 'all';
      this.shareMessage = '';
    }
  }

  onEolWindowChange(event: Event): void {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const days = Number(event.target.value);
    if (this.eolWindows.includes(days)) {
      this.eolWindowDays = days;
      this.shareMessage = '';
    }
  }

  toggleComparedRelease(name: string): void {
    this.shareMessage = '';
    if (this.selectedComparisonCycles.includes(name)) {
      this.selectedComparisonCycles = this.selectedComparisonCycles.filter((item) => item !== name);
      return;
    }
    if (this.selectedComparisonCycles.length >= MAX_COMPARED_RELEASES) {
      this.shareMessage = `Compare up to ${MAX_COMPARED_RELEASES} release cycles at once.`;
      return;
    }
    this.selectedComparisonCycles = [...this.selectedComparisonCycles, name];
  }

  clearComparedReleases(): void {
    this.selectedComparisonCycles = [];
  }

  timelineSegments(release: ReleaseCycle): TimelineSegment[] {
    const activeEnd = this.firstString([release.eoasFrom, release.supportFrom, release.support]);
    const securityEnd = this.firstString([release.eolFrom, release.eol]);
    const extendedEnd = this.firstString([release.eoesFrom]);
    const phases: Array<{
      kind: TimelineSegment['kind'];
      start: string | null;
      end: string | null;
    }> = [
      { kind: 'active', start: release.releaseDate, end: activeEnd },
      { kind: 'security', start: activeEnd, end: securityEnd },
      { kind: 'extended', start: securityEnd, end: extendedEnd },
    ];

    return phases.flatMap((phase) => {
      const start = phase.start ? Date.parse(phase.start) : Number.NaN;
      const end = phase.end ? Date.parse(phase.end) : Number.NaN;
      const bounds = this.timelineBounds;
      if (!bounds || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
      return [{
        kind: phase.kind,
        left: Math.max(0, ((start - bounds.start) / (bounds.end - bounds.start)) * 100),
        width: Math.min(100, ((end - start) / (bounds.end - bounds.start)) * 100),
      }];
    });
  }

  timelineMarkers(release: ReleaseCycle): TimelineMarker[] {
    const activeEnd = this.firstString([release.eoasFrom, release.supportFrom, release.support]);
    const securityEnd = this.firstString([release.eolFrom, release.eol]);
    const milestones: Array<{ kind: TimelineMarker['kind']; date: string | null }> = [
      { kind: 'release', date: release.releaseDate },
      { kind: 'active', date: activeEnd },
      { kind: 'security', date: securityEnd },
      { kind: 'extended', date: this.firstString([release.eoesFrom]) },
    ];

    return milestones.flatMap(({ kind, date }) => {
      if (!date || !Number.isFinite(Date.parse(date))) return [];
      return [{ kind, date, position: this.timelinePosition(date) }];
    });
  }

  timelinePosition(value: string | null): number {
    const bounds = this.timelineBounds;
    const timestamp = value ? Date.parse(value) : Number.NaN;
    if (!bounds || !Number.isFinite(timestamp)) return 0;
    return Math.max(0, Math.min(100, ((timestamp - bounds.start) / (bounds.end - bounds.start)) * 100));
  }

  timelineDescription(release: ReleaseCycle): string {
    const milestones = this.timelineDates(release).map((date) => this.formatDate(date));
    return `${release.label} lifecycle dates: ${milestones.join(', ')}`;
  }

  toggleWatchlist(product: ProductSummary): void {
    const result = this.service.toggleWatchlist(product);
    this.watchlist = result.items;
    this.watchlistAvailable = result.available;
    this.stackRiskRequestId += 1;
    this.stackRiskItems = [];
    this.stackRiskLoading = false;
    this.stackRiskError = '';
    this.watchlistMessage = result.status === 'added'
      ? `${product.label} added to your watchlist.`
      : result.status === 'removed'
        ? `${product.label} removed from your watchlist.`
        : result.status === 'limit'
          ? `Your watchlist is limited to ${this.maxWatchlistItems} products.`
          : 'Watchlist storage is unavailable. Check your browser storage settings.';
    this.cdr.markForCheck();
  }

  removeWatchlistItem(item: WatchlistItem): void {
    this.toggleWatchlist({
      name: item.productName,
      label: item.productLabel,
      category: 'other',
      tags: [],
      aliases: [],
    });
  }

  async enableBrowserAlerts(): Promise<void> {
    const NotificationApi = this.document.defaultView?.Notification;
    if (!NotificationApi) {
      this.notificationMessage = 'This browser does not support desktop notifications.';
      return;
    }

    try {
      const permission = await NotificationApi.requestPermission();
      this.notificationMessage = permission === 'granted'
        ? 'Browser alerts are enabled. Changes are checked when you open a watched product.'
        : permission === 'denied'
          ? 'Notifications are blocked by the browser. Change site permissions to enable them.'
          : 'Notification permission was not granted.';
    } catch (error: unknown) {
      this.notificationMessage = `Could not request notification permission. ${this.errorMessage(error, '')}`.trim();
    }
    this.cdr.markForCheck();
  }

  loadStackRisk(): void {
    if (!this.watchlist.length) {
      this.stackRiskRequestId += 1;
      this.stackRiskItems = [];
      this.stackRiskError = '';
      this.stackRiskLoading = false;
      return;
    }

    const requestId = ++this.stackRiskRequestId;
    this.stackRiskLoading = true;
    this.stackRiskError = '';
    from(this.watchlist)
      .pipe(
        mergeMap((item) => this.loadWatchedProduct(item)
          .pipe(
            map((result) => this.createStackRiskItem(item, result)),
            catchError((error: unknown) => of({
              productName: item.productName,
              productLabel: item.productLabel,
              latestCycle: null,
              latestEolStatus: 'unknown' as const,
              nextEolDate: null,
              upgradeTarget: null,
              stale: false,
              error: this.errorMessage(error, 'Lifecycle data could not be loaded.'),
            })),
          ), 3),
        toArray(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (items) => {
          if (requestId !== this.stackRiskRequestId) return;
          this.stackRiskItems = items;
          this.stackRiskLoading = false;
          this.cdr.markForCheck();
        },
        error: (error: unknown) => {
          if (requestId !== this.stackRiskRequestId) return;
          this.stackRiskError = this.errorMessage(error, 'The stack risk view could not be refreshed.');
          this.stackRiskLoading = false;
          this.cdr.markForCheck();
        },
      });
  }

  async copyShareLink(): Promise<void> {
    this.shareMessage = '';
    this.shareUrlValue = this.createShareUrl();
    if (!this.shareUrlValue) {
      this.shareMessage = 'A share link is unavailable in this environment.';
      return;
    }

    const clipboard = this.document.defaultView?.navigator.clipboard;
    if (!clipboard) {
      this.shareMessage = 'Clipboard access is unavailable. Copy the link below.';
      this.cdr.markForCheck();
      return;
    }

    try {
      await clipboard.writeText(this.shareUrlValue);
      this.shareMessage = 'Share link copied.';
    } catch (error: unknown) {
      this.shareMessage = `Could not copy the link. Copy it below. ${this.errorMessage(error, '')}`.trim();
    }
    this.cdr.markForCheck();
  }

  releaseCsv(): string {
    const headers = [
      'product',
      'product_slug',
      'cycle',
      'version',
      'lts',
      'latest_build',
      'release_date',
      'active_support_through',
      'security_support_or_eol',
      'extended_support',
      'status',
    ];
    const rows = this.filteredReleases.map((release) => [
      this.product?.label ?? '',
      this.product?.name ?? '',
      release.name,
      release.label,
      this.booleanValue(release.isLts),
      release.latest?.name ?? '',
      release.releaseDate ?? '',
      this.exportValue(this.firstValue([release.eoasFrom, release.supportFrom, release.support])),
      this.exportValue(this.firstValue([release.eolFrom, release.eol, release.isEol])),
      this.exportValue(this.firstValue([release.eoesFrom, release.isEoes])),
      this.eolStatusLabel(this.eolStatus(release)),
    ]);
    return [headers, ...rows]
      .map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
  }

  releaseJson(): string {
    if (!this.product) throw new Error('No product is loaded for export.');
    const { name, label, category, tags, aliases, links } = this.product;
    const productMetadata = { name, label, category, tags, aliases, links };
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      product: productMetadata,
      source: {
        label: this.detailSourceLabel,
        url: this.detailSourceUrl,
        lastChecked: this.lastChecked,
        stale: this.isDetailStale,
      },
      filter: { eolView: this.eolView, eolWindowDays: this.eolWindowDays },
      releases: this.filteredReleases,
    }, null, 2);
  }

  downloadReleaseData(format: 'csv' | 'json'): void {
    if (!this.product) {
      this.exportMessage = 'Release data cannot be exported in this environment.';
      return;
    }

    try {
      const content = format === 'csv' ? this.releaseCsv() : this.releaseJson();
      const mimeType = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
      this.downloadBlob(content, mimeType, `${this.product.name}-releases.${format}`);
      this.exportMessage = `${format.toUpperCase()} release data downloaded.`;
    } catch (error: unknown) {
      this.exportMessage = `Could not export release data. ${this.errorMessage(error, '')}`.trim();
    }
    this.cdr.markForCheck();
  }

  downloadCalendar(): void {
    if (!this.product) {
      this.calendarMessage = 'Lifecycle dates cannot be exported in this environment.';
      return;
    }

    const events = this.calendarEvents(this.product);
    if (!events.length) {
      this.calendarMessage = 'No future support deadlines are available to export.';
      return;
    }

    try {
      const content = this.lifecycleCalendarIcs();
      this.downloadBlob(content, 'text/calendar;charset=utf-8', `${this.product.name}-lifecycle.ics`);
      this.calendarMessage = `${events.length} lifecycle deadline${events.length === 1 ? '' : 's'} exported.`;
    } catch (error: unknown) {
      this.calendarMessage = `Could not export calendar events. ${this.errorMessage(error, '')}`.trim();
    }
    this.cdr.markForCheck();
  }

  lifecycleCalendarIcs(): string {
    if (!this.product) throw new Error('No product is loaded for calendar export.');
    const events = this.calendarEvents(this.product);
    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Software Lifecycle Explorer//Lifecycle Calendar//EN',
      'CALSCALE:GREGORIAN',
      ...events.flatMap((event) => {
        const date = new Date(event.date);
        const start = this.icsDate(date);
        const end = this.icsDate(new Date(date.getTime() + 86400000));
        return [
          'BEGIN:VEVENT',
          `UID:${event.uid}`,
          `DTSTAMP:${this.icsTimestamp(new Date())}`,
          `DTSTART;VALUE=DATE:${start}`,
          `DTEND;VALUE=DATE:${end}`,
          `SUMMARY:${this.icsEscape(event.summary)}`,
          `DESCRIPTION:${this.icsEscape(event.description)}`,
          'END:VEVENT',
        ];
      }),
      'END:VCALENDAR',
      '',
    ].join('\r\n');
  }

  categoryLabel(category: string): string {
    return CATEGORY_LABELS[category]
      ?? category.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  latestLtsRelease(): ReleaseCycle | null {
    const releases = this.product?.releases.filter((release) => release.isLts === true) ?? [];
    if (!releases.length) return null;

    return releases.reduce((latest, release) => (
      this.isReleaseNewer(release, latest) ? release : latest
    ));
  }

  formatDate(value: string | null): string {
    if (!value) return 'Not published';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return value;
    return new Intl.DateTimeFormat(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  formatLifecycleValue(value: string | boolean | null): string {
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (!value) return 'Not published';
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? this.formatDate(value) : value;
  }

  supportDate(release: ReleaseCycle): string {
    const value = [release.eoasFrom, release.supportFrom, release.support]
      .find((candidate) => candidate !== null);
    return this.formatLifecycleValue(value ?? null);
  }

  eolDate(release: ReleaseCycle): string {
    const dateValue = [release.eolFrom, release.eol]
      .find((candidate) => typeof candidate === 'string');
    if (typeof dateValue === 'string') return this.formatLifecycleValue(dateValue);
    if (release.isEol === true || release.eol === true) return 'Past EOL';
    if (release.isEol === false || release.eol === false) return 'Not EOL';
    return 'Not published';
  }

  extendedSupportDate(release: ReleaseCycle): string {
    if (typeof release.eoesFrom === 'string') return this.formatLifecycleValue(release.eoesFrom);
    if (release.isEoes === true) return 'Available';
    if (release.isEoes === false) return 'Not available';
    return 'Not published';
  }

  eolStatus(release: ReleaseCycle): EolStatus {
    if (release.isEol === true || release.eol === true) return 'past';
    const endOfLife = this.eolTimestamp(release);
    if (endOfLife === null) {
      return release.isEol === false || release.eol === false ? 'supported' : 'unknown';
    }

    const remainingDays = (endOfLife - Date.now()) / 86400000;
    if (remainingDays < 0) return 'past';
    if (remainingDays <= this.eolWindowDays) return 'soon';
    return 'supported';
  }

  eolStatusLabel(status: EolStatus): string {
    switch (status) {
      case 'past': return 'Past EOL';
      case 'soon': return 'EOL soon';
      case 'supported': return 'Supported';
      case 'unknown': return 'Unknown';
    }
  }

  formatChangeDate(value: string): string {
    return this.formatDate(value);
  }

  formatTimestamp(value: number): string {
    return this.formatDate(new Date(value).toISOString());
  }

  private createShareUrl(): string {
    const queryParams: Record<string, string | null> = this.isDetailPage
      ? {
          compare: this.selectedComparisonCycles.length
            ? this.selectedComparisonCycles.join(',')
            : null,
          eol: this.eolView === 'upcoming' ? 'upcoming' : null,
          days: this.eolView === 'upcoming' ? String(this.eolWindowDays) : null,
        }
      : {
          q: this.searchTerm.trim() || null,
          category: this.selectedCategory === 'all' ? null : this.selectedCategory,
          tag: this.selectedTag === 'all' ? null : this.selectedTag,
          sort: this.catalogSort === 'category' ? null : this.catalogSort,
          support: this.catalogSupportFilter === 'all' ? null : this.catalogSupportFilter,
        };
    const tree = this.router.createUrlTree([], {
      relativeTo: this.route,
      queryParams,
    });
    const path = this.router.serializeUrl(tree);
    const origin = this.document.defaultView?.location.origin;
    return origin ? new URL(path, origin).toString() : '';
  }

  private applyDetailQueryParams(): void {
    const params = this.route.snapshot.queryParamMap;
    this.selectedComparisonCycles = (params.get('compare') ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter((name, index, names) => Boolean(name) && names.indexOf(name) === index)
      .slice(0, MAX_COMPARED_RELEASES);
    this.eolView = params.get('eol') === 'upcoming' ? 'upcoming' : 'all';
    const days = Number(params.get('days'));
    this.eolWindowDays = this.eolWindows.includes(days) ? days : DEFAULT_EOL_WINDOW_DAYS;
  }

  private timelineDates(release: ReleaseCycle): string[] {
    return [
      release.releaseDate,
      ...[release.eoasFrom, release.supportFrom, release.support, release.eolFrom, release.eol, release.eoesFrom]
        .filter((value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))),
    ].filter((value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)));
  }

  private eolTimestamp(release: ReleaseCycle): number | null {
    const value = this.firstString([release.eolFrom, release.eol]);
    if (!value) return null;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  private firstString(values: Array<string | boolean | null>): string | null {
    return values.find((value): value is string => typeof value === 'string') ?? null;
  }

  private firstValue(values: Array<string | boolean | null>): string | boolean | null {
    return values.find((value) => value !== null) ?? null;
  }

  private booleanValue(value: boolean | null): string {
    return value === null ? 'Unknown' : value ? 'Yes' : 'No';
  }

  private exportValue(value: string | boolean | null): string {
    return value === null ? '' : String(value);
  }

  retryCatalog(): void {
    this.loadCatalog();
  }

  retryProduct(): void {
    const product = this.route.snapshot.paramMap.get('product');
    if (product) this.loadProduct(product);
  }

  private matchesFilters(product: ProductSummary): boolean {
    const query = this.searchTerm.trim().toLocaleLowerCase();
    const matchesSearch = !query || [
      product.label,
      product.name,
      product.category,
      ...product.aliases,
      ...product.tags,
    ].some((value) => value.toLocaleLowerCase().includes(query));
    const matchesCategory = this.selectedCategory === 'all' || product.category === this.selectedCategory;
    const matchesTag = this.selectedTag === 'all' || product.tags.includes(this.selectedTag);
    const maintenance = this.productLifecycleSummaries.get(product.name)?.isMaintained ?? null;
    const matchesSupport = this.catalogSupportFilter === 'all'
      || (this.catalogSupportFilter === 'maintained' && maintenance === true)
      || (this.catalogSupportFilter === 'unmaintained' && maintenance === false)
      || (this.catalogSupportFilter === 'unknown' && maintenance === null);
    return matchesSearch && matchesCategory && matchesTag && matchesSupport;
  }

  private compareProducts(left: ProductSummary, right: ProductSummary): number {
    const leftData = this.productLifecycleSummaries.get(left.name);
    const rightData = this.productLifecycleSummaries.get(right.name);
    const nameOrder = left.label.localeCompare(right.label);

    switch (this.catalogSort) {
      case 'name':
        return nameOrder;
      case 'latest':
        return this.compareDates(leftData?.latestReleaseDate, rightData?.latestReleaseDate, true) || nameOrder;
      case 'lts':
        return this.compareKnownBooleans(leftData?.hasLts, rightData?.hasLts) || nameOrder;
      case 'eol':
        return this.compareDates(leftData?.nextEolDate, rightData?.nextEolDate) || nameOrder;
      case 'category':
        return this.categoryLabel(left.category).localeCompare(this.categoryLabel(right.category))
          || nameOrder;
    }
  }

  private compareDates(
    left: string | null | undefined,
    right: string | null | undefined,
    descending = false,
  ): number {
    const leftDate = left ? Date.parse(left) : Number.NaN;
    const rightDate = right ? Date.parse(right) : Number.NaN;
    if (!Number.isFinite(leftDate)) return Number.isFinite(rightDate) ? 1 : 0;
    if (!Number.isFinite(rightDate)) return -1;
    return descending ? rightDate - leftDate : leftDate - rightDate;
  }

  private compareKnownBooleans(left: boolean | null | undefined, right: boolean | null | undefined): number {
    const rank = (value: boolean | null | undefined): number => value === true ? 0 : value === false ? 1 : 2;
    return rank(left) - rank(right);
  }

  private parseCatalogSort(value: string | null): CatalogSort {
    return value === 'name' || value === 'latest' || value === 'lts' || value === 'eol'
      ? value
      : 'category';
  }

  private parseCatalogSupportFilter(value: string | null): CatalogSupportFilter {
    return value === 'maintained' || value === 'unmaintained' || value === 'unknown'
      ? value
      : 'all';
  }

  private refreshLocalState(): void {
    const watchlistState = this.service.getWatchlistState();
    this.watchlist = watchlistState.items;
    this.watchlistAvailable = watchlistState.available;
    this.recentChanges = this.service.getRecentChanges();
    this.productLifecycleSummaries = new Map(
      this.service.getProductLifecycleSummaries().map((summary) => [summary.productName, summary]),
    );
    if (!watchlistState.available) {
      this.watchlistMessage = 'Watchlist storage is unavailable. Check your browser storage settings.';
    }
  }

  private loadWatchedProduct(item: WatchlistItem): Observable<LifecycleResult<ProductDetails>> {
    return this.service.getProduct(item.productName).pipe(
      catchError((error: unknown) => this.isNotFound(error)
        ? this.service.getOfficialAdapter(item.productName)
        : throwError(() => error)),
    );
  }

  private createStackRiskItem(
    item: WatchlistItem,
    result: LifecycleResult<ProductDetails>,
  ): StackRiskItem {
    const latest = this.newestRelease(result.value.releases);
    const target = this.newestRelease(result.value.releases.filter((release) => (
      this.eolStatus(release) !== 'past' && release.isMaintained !== false
    )));
    const nextEolTimestamp = result.value.releases
      .map((release) => this.eolTimestamp(release))
      .filter((timestamp): timestamp is number => timestamp !== null && timestamp >= Date.now())
      .sort((left, right) => left - right)[0];

    return {
      productName: item.productName,
      productLabel: result.value.label,
      latestCycle: latest?.label ?? null,
      latestEolStatus: latest ? this.eolStatus(latest) : 'unknown',
      nextEolDate: nextEolTimestamp ? new Date(nextEolTimestamp).toISOString() : null,
      upgradeTarget: target?.label ?? null,
      stale: result.stale,
      error: '',
    };
  }

  private notifyWatchedProductChange(event: ProductChangeEvent | null): void {
    if (!event || !this.isWatchlisted(event.productName)) return;
    const NotificationApi = this.document.defaultView?.Notification;
    if (!NotificationApi || NotificationApi.permission !== 'granted') return;

    try {
      new NotificationApi(`${event.productLabel} lifecycle changed`, {
        body: event.changes.slice(0, 3).join('\n'),
        tag: `lifecycle-${event.productName}`,
      });
    } catch (error: unknown) {
      this.notificationMessage = `Could not show a browser alert. ${this.errorMessage(error, '')}`.trim();
    }
  }

  private calendarEvents(product: ProductDetails): CalendarEvent[] {
    const events: CalendarEvent[] = [];
    for (const release of product.releases) {
      const milestones = [
        { name: 'Active support ends', value: this.firstString([release.eoasFrom, release.supportFrom, release.support]) },
        { name: 'End of life', value: this.firstString([release.eolFrom, release.eol]) },
        { name: 'Extended support ends', value: this.firstString([release.eoesFrom]) },
      ];
      for (const milestone of milestones) {
        if (!milestone.value) continue;
        const timestamp = Date.parse(milestone.value);
        if (!Number.isFinite(timestamp) || timestamp < Date.now()) continue;
        const uid = [product.name, release.name, milestone.name.toLowerCase(), String(timestamp)]
          .map(encodeURIComponent)
          .join('-');
        events.push({
          uid: `${uid}@software-lifecycle-explorer`,
          summary: `${product.label} ${release.label}: ${milestone.name}`,
          date: new Date(timestamp).toISOString(),
          description: `Lifecycle date from ${this.detailSourceLabel || 'the reported product source'}. Source: ${this.detailSourceUrl || 'not provided'}`,
        });
      }
    }
    return events;
  }

  private downloadBlob(content: string, mimeType: string, filename: string): void {
    const view = this.document.defaultView;
    if (!view) throw new Error('Downloads are unavailable in this environment.');

    const anchor = this.document.createElement('a');
    const objectUrl = view.URL.createObjectURL(new Blob([content], { type: mimeType }));
    try {
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.hidden = true;
      this.document.body.append(anchor);
      anchor.click();
    } finally {
      anchor.remove();
      view.setTimeout(() => view.URL.revokeObjectURL(objectUrl), 0);
    }
  }

  private icsDate(date: Date): string {
    return date.toISOString().slice(0, 10).replace(/-/g, '');
  }

  private icsTimestamp(date: Date): string {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  private icsEscape(value: string): string {
    return value.replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  private loadCatalog(): void {
    const requestId = ++this.requestId;
    this.product = null;
    this.detailError = '';
    this.catalogError = '';
    this.adapterError = '';
    this.isDetailLoading = false;
    this.isLatestLoading = false;
    this.isCatalogLoading = true;
    this.isAdaptersLoading = true;
    this.isCatalogStale = false;
    this.searchTerm = '';
    this.selectedCategory = 'all';
    this.selectedTag = 'all';
    this.catalogSort = 'category';
    this.catalogSupportFilter = 'all';
    this.refreshLocalState();
    this.recentChanges = this.service.getRecentChanges();
    this.shareMessage = '';
    this.shareUrlValue = '';
    this.page = 1;

    this.service.getProducts().subscribe({
      next: (result) => {
        if (requestId !== this.requestId) return;
        this.products = result.value;
        this.isCatalogStale ||= result.stale;
        this.catalogLastChecked = result.lastChecked;
        this.isCatalogLoading = false;
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        if (requestId !== this.requestId) return;
        this.products = [];
        this.catalogError = this.errorMessage(error, 'The software catalog could not be loaded.');
        this.isCatalogLoading = false;
        this.cdr.markForCheck();
      },
    });

    this.service.getOfficialAdapters().subscribe({
      next: (result) => {
        if (requestId !== this.requestId) return;
        this.adapters = result.value;
        this.isCatalogStale ||= result.stale;
        this.isAdaptersLoading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        if (requestId !== this.requestId) return;
        this.adapterError = 'Additional products could not be checked.';
        this.adapters = [];
        this.isAdaptersLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  private loadProduct(productName: string): void {
    const requestId = ++this.requestId;
    this.product = null;
    this.latestRelease = null;
    this.detailError = '';
    this.latestWarning = '';
    this.isDetailLoading = true;
    this.isLatestLoading = false;
    this.isDetailStale = false;
    this.detailIsAdapter = false;
    this.productChange = null;
    this.shareMessage = '';
    this.shareUrlValue = '';
    this.exportMessage = '';
    this.detailSourceLabel = '';
    this.detailSourceUrl = '';
    this.applyDetailQueryParams();

    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(productName)) {
      this.detailError = 'This product link is invalid.';
      this.isDetailLoading = false;
      this.cdr.markForCheck();
      return;
    }

    this.loadApiProduct(productName, requestId);
  }

  private loadApiProduct(productName: string, requestId: number): void {
    this.service.getProduct(productName).subscribe({
      next: (result) => {
        if (requestId !== this.requestId) return;
        this.setProductResult(result, requestId);
      },
      error: (error: unknown) => {
        if (requestId !== this.requestId) return;
        if (this.isNotFound(error)) {
          this.findOfficialAdapter(productName, requestId);
          return;
        }
        this.detailError = this.errorMessage(error, 'Product lifecycle data could not be loaded.');
        this.isDetailLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  private findOfficialAdapter(productName: string, requestId: number): void {
    this.service.getOfficialAdapters().subscribe({
      next: (result) => {
        if (requestId !== this.requestId) return;
        const adapter = result.value.find((item) => item.name === productName);
        if (adapter) {
          this.loadAdapterProduct(adapter, requestId);
          return;
        }
        this.detailError = 'This product is not in the catalog.';
        this.isDetailLoading = false;
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        if (requestId !== this.requestId) return;
        this.detailError = this.errorMessage(
          error,
          'This product is not in the catalog, and additional product data could not be checked.',
        );
        this.isDetailLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  private loadAdapterProduct(adapter: OfficialAdapterSummary, requestId: number): void {
    this.service.getOfficialAdapter(adapter.name).subscribe({
      next: (result) => {
        if (requestId !== this.requestId) return;
        this.product = result.value;
        this.latestRelease = result.value.releases[0] ?? null;
        this.lastChecked = result.lastChecked;
        this.detailSourceLabel = result.sourceLabel;
        this.detailSourceUrl = result.sourceUrl;
        this.detailIsAdapter = true;
        this.isDetailStale = result.stale || adapter.stale;
        this.productChange = this.service.recordProductSnapshot(result.value, this.isDetailStale);
        this.refreshLocalState();
        this.notifyWatchedProductChange(this.productChange);
        this.isDetailLoading = false;
        this.isLatestLoading = false;
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        if (requestId !== this.requestId) return;
        this.detailError = this.errorMessage(error, `Official release data for ${adapter.label} could not be loaded.`);
        this.isDetailLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  private setProductResult(result: LifecycleResult<ProductDetails>, requestId: number): void {
    this.product = result.value;
    this.lastChecked = result.lastChecked;
    this.detailSourceLabel = result.sourceLabel;
    this.detailSourceUrl = result.sourceUrl;
    this.detailIsAdapter = false;
    this.isDetailStale = result.stale;
    this.productChange = this.service.recordProductSnapshot(result.value, result.stale);
    this.refreshLocalState();
    this.notifyWatchedProductChange(this.productChange);
    this.isDetailLoading = false;
    this.isLatestLoading = true;
    this.cdr.markForCheck();

    this.service.getLatestRelease(result.value.name).subscribe({
      next: (latest) => {
        if (requestId !== this.requestId) return;
        this.latestRelease = latest.value;
        this.isDetailStale ||= latest.stale;
        this.isLatestLoading = false;
        this.cdr.markForCheck();
      },
      error: (error: unknown) => {
        if (requestId !== this.requestId) return;
        this.latestRelease = this.newestRelease(result.value.releases);
        this.latestWarning = this.latestRelease
          ? `The latest-release endpoint is unavailable; showing the newest cycle from the product data. ${this.errorMessage(error, '')}`
          : this.errorMessage(error, 'The latest release could not be loaded.');
        this.isLatestLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  private newestRelease(releases: ReleaseCycle[]): ReleaseCycle | null {
    if (!releases.length) return null;
    return releases.reduce((latest, release) => (
      this.isReleaseNewer(release, latest) ? release : latest
    ));
  }

  private isReleaseNewer(candidate: ReleaseCycle, current: ReleaseCycle): boolean {
    const candidateDate = candidate.releaseDate ? Date.parse(candidate.releaseDate) : Number.NaN;
    const currentDate = current.releaseDate ? Date.parse(current.releaseDate) : Number.NaN;
    if (Number.isFinite(candidateDate) && Number.isFinite(currentDate)) {
      return candidateDate > currentDate;
    }
    return candidate.name.localeCompare(current.name, undefined, { numeric: true }) > 0;
  }

  private isNotFound(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'status' in error
      && error.status === 404;
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'object' && error !== null && 'message' in error
      && typeof error.message === 'string' && error.message) {
      return error.message;
    }
    return fallback;
  }
}

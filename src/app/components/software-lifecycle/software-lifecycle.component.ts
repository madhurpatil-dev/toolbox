import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest } from 'rxjs';
import {
  LifecycleResult,
  OfficialAdapterSummary,
  ProductDetails,
  ProductSummary,
  ReleaseCycle,
  SoftwareLifecycleService,
} from '../../services/software-lifecycle.service';

interface ProductGroup {
  category: string;
  label: string;
  products: ProductSummary[];
}

type EolStatus = 'past' | 'soon' | 'supported' | 'unknown';

const CATEGORY_LABELS: Record<string, string> = {
  lang: 'Languages',
  database: 'Databases',
  framework: 'Frameworks',
  os: 'Operating systems',
};

const PAGE_SIZE = 60;
const EOL_WARNING_DAYS = 180;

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
  sourceLabel = '';
  sourceUrl = '';
  lastChecked = '';
  catalogSourceLabel = '';
  catalogSourceUrl = '';
  catalogLastChecked = '';
  catalogError = '';
  adapterError = '';
  detailError = '';
  latestWarning = '';
  searchTerm = '';
  selectedCategory = 'all';
  selectedTag = 'all';
  page = 1;
  readonly pageSize = PAGE_SIZE;
  isCatalogLoading = false;
  isAdaptersLoading = false;
  isDetailLoading = false;
  isLatestLoading = false;
  isCatalogStale = false;
  isDetailStale = false;
  detailIsAdapter = false;
  private requestId = 0;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly service: SoftwareLifecycleService,
    private readonly cdr: ChangeDetectorRef,
    destroyRef: DestroyRef,
  ) {
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe(([params, query]) => {
        const product = params.get('product');
        if (product === null) {
          this.loadCatalog();
        } else {
          this.loadProduct(product, query.get('source') === 'official');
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
      .sort((left, right) => (
        this.categoryLabel(left.category).localeCompare(this.categoryLabel(right.category))
        || left.label.localeCompare(right.label)
      ));
  }

  get filteredAdapters(): OfficialAdapterSummary[] {
    const apiProducts = new Set(this.products.map((product) => product.name));
    return this.adapters
      .filter((adapter) => !apiProducts.has(adapter.name) && this.matchesFilters(adapter))
      .sort((left, right) => left.label.localeCompare(right.label));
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

  onSearchChange(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.searchTerm = event.target.value;
      this.page = 1;
    }
  }

  onFiltersChange(): void {
    this.page = 1;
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
    const dateValue = [release.eolFrom, release.eol]
      .find((candidate) => typeof candidate === 'string');
    if (typeof dateValue !== 'string') {
      return release.isEol === false || release.eol === false ? 'supported' : 'unknown';
    }

    const endOfLife = Date.parse(dateValue);
    if (!Number.isFinite(endOfLife)) return 'unknown';
    const remainingDays = (endOfLife - Date.now()) / 86400000;
    if (remainingDays < 0) return 'past';
    if (remainingDays <= EOL_WARNING_DAYS) return 'soon';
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

  retryCatalog(): void {
    this.loadCatalog();
  }

  retryProduct(): void {
    const product = this.route.snapshot.paramMap.get('product');
    if (product) this.loadProduct(product, this.route.snapshot.queryParamMap.get('source') === 'official');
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
    return matchesSearch && matchesCategory && matchesTag;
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
    this.page = 1;

    this.service.getProducts().subscribe({
      next: (result) => {
        if (requestId !== this.requestId) return;
        this.products = result.value;
        this.isCatalogStale ||= result.stale;
        this.catalogSourceLabel = result.sourceLabel;
        this.catalogSourceUrl = result.sourceUrl;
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
        this.adapterError = 'Official-source additions could not be checked.';
        this.adapters = [];
        this.isAdaptersLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  private loadProduct(productName: string, useOfficialAdapter: boolean): void {
    const requestId = ++this.requestId;
    this.product = null;
    this.latestRelease = null;
    this.detailError = '';
    this.latestWarning = '';
    this.isDetailLoading = true;
    this.isLatestLoading = false;
    this.isDetailStale = false;
    this.detailIsAdapter = false;

    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(productName)) {
      this.detailError = 'This product link is invalid.';
      this.isDetailLoading = false;
      this.cdr.markForCheck();
      return;
    }

    if (useOfficialAdapter) {
      this.service.getOfficialAdapters().subscribe({
        next: (result) => {
          if (requestId !== this.requestId) return;
          const adapter = result.value.find((item) => item.name === productName);
          if (!adapter) {
            this.detailError = 'No verified official-source adapter exists for this product.';
            this.isDetailLoading = false;
            this.cdr.markForCheck();
            return;
          }
          this.loadAdapterProduct(adapter, requestId);
        },
        error: (error: unknown) => {
          if (requestId !== this.requestId) return;
          this.detailError = this.errorMessage(error, 'The official release source could not be loaded.');
          this.isDetailLoading = false;
          this.cdr.markForCheck();
        },
      });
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
          'This product is not in the catalog, and official sources could not be checked.',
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
        this.sourceLabel = result.sourceLabel;
        this.sourceUrl = result.value.links.html ?? result.sourceUrl;
        this.lastChecked = result.lastChecked;
        this.detailIsAdapter = true;
        this.isDetailStale = result.stale || adapter.stale;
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
    this.sourceLabel = result.sourceLabel;
    this.sourceUrl = result.value.links.html ?? result.sourceUrl;
    this.lastChecked = result.lastChecked;
    this.detailIsAdapter = false;
    this.isDetailStale = result.stale;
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

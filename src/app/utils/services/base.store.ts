import {
  HttpClient,
  HttpContext,
  HttpHeaders,
  HttpParams,
} from '@angular/common/http';
import { computed, Signal, signal, WritableSignal } from '@angular/core';
import { QueryParams } from 'src/app/models/query.model';
import { SseService } from './sse.service';
import { Observable, retry, Subscription } from 'rxjs';
import { UserContextService } from './userctx.service';
import { Logger, LoggerManager } from '../logging';

interface CacheEntry<T> {
  data: T[];
  lastFetch: number;
  hasMore: boolean;
}

/**
 * Base store for managing paginated queries with caching and SSE support
 */
export abstract class BaseQueryStore<T> {
  // initialize logger
  protected logger: Logger = LoggerManager.create('BaseQueryStore');
  // ============================================================================
  // STATE
  // ============================================================================
  protected data = signal<T[]>([]);
  protected loading = signal(false);
  protected error = signal<string | null>(null);

  readonly items = computed(() => this.data());
  readonly isLoading = computed(() => this.loading());
  readonly errorMsg = computed(() => this.error());

  // ============================================================================
  // QUERY PARAMETERS
  // ============================================================================
  protected query = signal<QueryParams>({
    page: 0,
    per_page: 20,
  });

  // ============================================================================
  // CACHE
  // ============================================================================
  protected cache = new Map<string, CacheEntry<T>>();
  protected TTL = 5 * 60 * 1000;

  // ============================================================================
  // CONSTRUCTOR
  // ============================================================================
  constructor(
    protected http: HttpClient,
    protected sseService: SseService,
    protected userCtx: UserContextService
  ) {}

  // ============================================================================
  // ABSTRACT METHODS
  // ============================================================================
  // protected abstract endpoint(userId: string, q: QueryParams): string;
  protected abstract sseEndpoint(userId: string): string;

  protected processData(data: any): T[] {
    return data as T[];
  }

  // ============================================================================
  // DATA LOADING
  // ============================================================================
  load(
    endpoint_url: string,
    http_options?: {
      headers?: HttpHeaders | Record<string, string | string[]>;
      context?: HttpContext;
      observe?: 'body';
      params?:
        | HttpParams
        | Record<
            string,
            string | number | boolean | ReadonlyArray<string | number | boolean>
          >;
      reportProgress?: boolean;
      responseType?: 'json';
      withCredentials?: boolean;
      credentials?: RequestCredentials;
      keepalive?: boolean;
      priority?: RequestPriority;
      cache?: RequestCache;
      mode?: RequestMode;
      redirect?: RequestRedirect;
      referrer?: string;
      integrity?: string;
      transferCache?:
        | {
            includeHeaders?: string[];
          }
        | boolean;
      timeout?: number;
      force?: boolean;
      page?: number;
      per_page?: number;
      data_property_name?: string;
    },
    signalData?: WritableSignal<T[]>,
    processDataFn?: CallableFunction
  ) {
    // Get user ID and current query
    const userId = this.userCtx.userId();
    // Use provided signal or default data signal
    signalData = signalData ?? this.data;
    // Generate cache key
    const cacheKey = this.makeCacheKey(
      userId || '',
      endpoint_url,
      new HttpParams({ fromObject: http_options?.params as any })
    );
    if (
      userId &&
      (!http_options ||
        http_options.withCredentials === undefined ||
        http_options.withCredentials === true)
    ) {
      // Determine if force reload is requested
      const force = http_options?.force ?? false;
      // Check cache if not disabled via force option
      if (!force && this.hasValidCache(cacheKey)) {
        const cached = this.cache.get(cacheKey)!;
        signalData.set(cached.data);
        this.logger.debug('Using cached data for key:', cacheKey);
        return;
      }

      // Add authentication headers (token is null when using cookie-based auth)
      const tokenValue = this.userCtx.token()?.token?.value;
      http_options = {
        ...http_options,
        withCredentials: true,
        headers: {
          ...(http_options?.headers ?? {}),
          ...(userId ? { 'X-User-ID': userId } : {}),
          ...(tokenValue ? { Authorization: `Bearer ${tokenValue}` } : {}),
        },
        page: http_options?.page ?? this.query().page,
        per_page: http_options?.per_page ?? this.query().per_page,
      };
    }

    // Set loading state
    this.loading.set(true);
    // Perform HTTP GET request
    this.http
      .get<any>(endpoint_url, http_options)
      .pipe(
        retry({
          count: 3,
          delay: (error, retryCount) => {
            this.logger.warn('Retrying request', { retryCount, error });
            return new Observable((observer) => {
              const t = setTimeout(() => {
                observer.next(undefined);
                observer.complete();
              }, 500 * retryCount);
              return () => clearTimeout(t);
            });
          },
        })
      )
      .subscribe({
        next: (res) => {
          const data_property = http_options?.data_property_name || 'items';
          const data_processor = processDataFn || this.processData.bind(this);
          const res_data = res[data_property] || res;
          const entry: CacheEntry<T> = {
            data:
              http_options?.page === 0
                ? data_processor(res_data)
                : [...signalData(), ...data_processor(res_data)],
            lastFetch: Date.now(),
            hasMore: !res.last,
          };

          this.cache.set(cacheKey, entry);
          signalData.set(entry.data);
          this.logger.debug('Data loaded and cache updated for key:', cacheKey);
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Load failed');
          this.loading.set(false);
        },
      });
  }

  // ============================================================================
  // QUERY MANAGEMENT
  // ============================================================================
  setPage(page: number) {
    this.query.update((q) => ({ ...q, page }));
  }

  setFilter(filter: string) {
    this.query.update((q) => ({ ...q, page: 0, filter }));
  }

  setSort(sort: string) {
    this.query.update((q) => ({ ...q, page: 0, sort }));
  }

  loadNext() {
    const userId = this.userCtx.userId();
    if (!userId) return;
    // if (!this.hasMore()) return;
    this.setPage(this.query().page + 1);
    // TODO: fix this
    // this.load(userId);
  }

  // ============================================================================
  // CACHE MANAGEMENT
  // ============================================================================
  protected makeCacheKey(
    userId: string,
    endpointUrl: string,
    params: HttpParams
  ) {
    const paramString = params
      .keys()
      .sort()
      .map((key) => `${key}=${params.getAll(key)?.join(',')}`)
      .join('&');
    return `${userId}|${endpointUrl}|${paramString}`;
  }

  protected hasValidCache(key: string) {
    const entry = this.cache.get(key);
    if (!entry) return false;
    return Date.now() - entry.lastFetch < this.TTL;
  }

  // TODO: fix this
  // hasMore() {
  //   const key = this.makeCacheKey('', '', this.query());
  //   return this.cache.get(key)?.hasMore ?? true;
  // }

  clearCache() {
    this.cache.clear();
  }

  // ============================================================================
  // DATA PATCHING (SSE)
  // ============================================================================
  protected abstract applyPatch(update: T);
  // {
  // this.data.update((list) => {
  //   const i = list.findIndex((e) => e.uuid === update.uuid);
  //   if (i >= 0) {
  //     list[i] = update;
  //     return [...list];
  //   }
  //   return [update, ...list];
  // });

  // // Update cache entries
  // this.cache.forEach((entry) => {
  //   const i = entry.data.findIndex((e) => e.uuid === update.uuid);
  //   if (i >= 0) {
  //     entry.data[i] = update;
  //   }
  // });
  // }

  // ============================================================================
  // SSE CONNECTION MANAGEMENT
  // ============================================================================
  protected sseSubscription?: Subscription;

  connectSSE(
    userId: string,
    key: string,
    maxRetries = 5,
    initialBackoffMs = 1000
  ) {
    // Disconnect previous subscription if any
    this.sseSubscription?.unsubscribe();

    // Start new SSE connection
    this.sseSubscription = this.sseService
      .connect<T>(this.sseEndpoint(userId), key, maxRetries, initialBackoffMs)
      .subscribe((update) => this.applyPatch(update));
  }

  disconnectSSE(userId: string) {
    this.sseSubscription?.unsubscribe();
    if (!userId) return;
    this.sseService.disconnect(`workflows-${userId}`);
  }

  // ============================================================================
  // CLEANUP
  // ============================================================================
  protected reset(userId?: string) {
    this.disconnectSSE(userId || this.userCtx.userId() || '');
    this.data.set([]);
    this.clearCache();
  }
}

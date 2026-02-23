interface CacheEntry<T> {
  data: T[];
  lastFetch: number;
  hasMore: boolean;
}

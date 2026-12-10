// cspell:ignore lifemonitor
import { computed, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import {
  catchError,
  distinctUntilChanged,
  filter,
  interval,
  of,
  retry,
  Subject,
  switchMap,
  take,
  takeUntil,
  tap,
  timeout,
  timer,
} from 'rxjs';
import { WorkflowApiService } from '../services/workflow-api.service';
import {
  LocalWorkflowROCrateDTO,
  RegistryWorkflowROCrateDTO,
  RemoteWorkflowROCrateDTO,
} from '../models/dto/register-workflow.dto';
import {
  CachedWorkflowVersion,
  FullWorkflowVersion,
  GlobalWorkflowStats,
  makeVersionKey,
  WorkflowIndex,
  WorkflowStatus,
  WorkflowVisibilityFilter,
} from '../services/workflow.model';
import { AuthService } from '../utils/services/auth.service';

const STATS_TTL = 60_000;
const STATS_REFRESH = 30_000;
const VERSION_TTL = 5 * 60_000; // 5 minutes cache for versions
const RETRY_MAX = 3;
const RETRY_DELAY = 1000;

interface WorkflowsState {
  userId: string | null;
  index: WorkflowIndex[];

  // Cache for versioned workflows: key = "uuid::version"
  versions: Record<string, CachedWorkflowVersion>;

  // Track which versions are currently loading
  loadingVersions: Record<string, boolean>;

  // Global stats - single object for all workflows
  globalStats: GlobalWorkflowStats | null;
  globalStatsLoading: boolean;
  globalStatsFetchedAt: number;

  // User subscribed workflows stats
  userSubscribedStats: GlobalWorkflowStats | null;
  userSubscribedStatsLoading: boolean;
  userSubscribedStatsFetchedAt: number;

  // Filtered workflow UUIDs for pagination (one per workflow, not per version)
  filteredWorkflowIds: string[];

  // Track which version is currently selected for each workflow
  selectedVersions: Record<string, string>;

  nameFilter: string;
  statusFilter?: WorkflowStatus;
  visibilityFilter?: WorkflowVisibilityFilter;

  page: number;
  pageSize: number;

  loading: boolean;

  // Error tracking
  error: string | null;
  errorCode: number | null;

  // Prefetch configuration
  prefetchEnabled: boolean;
  prefetchPages: number; // Number of pages to prefetch ahead

  // Edit mode tracking
  editingWorkflows: Record<string, boolean>; // Track which workflows are in edit mode
  savingWorkflows: Record<string, boolean>; // Track which workflows are being saved

  // Sorting
  sortField: 'name' | 'created' | 'modified';
  sortOrder: 'asc' | 'desc';

  // Browse mode
  browseModeEnabled: boolean;

  // Track reloads for notification
  workflowsReloaded: number;
}

export const WorkflowsStore = signalStore(
  withState<WorkflowsState>({
    userId: null,
    index: [],
    versions: {},
    loadingVersions: {},
    globalStats: null,
    globalStatsLoading: false,
    globalStatsFetchedAt: 0,
    userSubscribedStats: null,
    userSubscribedStatsLoading: false,
    userSubscribedStatsFetchedAt: 0,
    filteredWorkflowIds: [],
    selectedVersions: {},
    nameFilter: '',
    statusFilter: undefined,
    visibilityFilter: 'all',
    page: 0,
    pageSize: 10,
    loading: false,
    prefetchEnabled: true,
    prefetchPages: 1,
    editingWorkflows: {},
    savingWorkflows: {},
    sortField: 'modified',
    sortOrder: 'desc',
    browseModeEnabled: false,
    workflowsReloaded: 0,
    error: null,
    errorCode: null,
  }),

  withMethods((store, api = inject(WorkflowApiService)) => {
    // Private helper methods
    const apiWithRetry = <T>(fn: () => import('rxjs').Observable<T>) => {
      return fn().pipe(
        retry({
          count: RETRY_MAX,
          delay: () => timer(RETRY_DELAY),
        })
      );
    };

    const isStatsExpired = () => {
      const fetchedAt = store.globalStatsFetchedAt();
      if (!fetchedAt) return true;
      return Date.now() - fetchedAt > STATS_TTL;
    };

    const isVersionExpired = (cached?: CachedWorkflowVersion) => {
      if (!cached) return true;
      return Date.now() - cached.fetchedAt > VERSION_TTL;
    };

    const getCurrentPageWorkflows = (): string[] => {
      const filteredIds = store.filteredWorkflowIds();
      const page = store.page();
      const pageSize = store.pageSize();
      const start = page * pageSize;
      const end = start + pageSize;
      return filteredIds.slice(start, end);
    };

    const getNextPageWorkflows = (): string[] => {
      const filteredIds = store.filteredWorkflowIds();
      const page = store.page();
      const pageSize = store.pageSize();
      const start = (page + 1) * pageSize;
      const end = start + pageSize;
      return filteredIds.slice(start, end);
    };

    const getPrefetchPageWorkflows = (offset: number): string[] => {
      const filteredIds = store.filteredWorkflowIds();
      const page = store.page();
      const pageSize = store.pageSize();
      const start = (page + offset) * pageSize;
      const end = start + pageSize;
      return filteredIds.slice(start, end);
    };

    // Helper to get the latest or first available version for a workflow
    const getDefaultVersion = (workflow: WorkflowIndex): string => {
      if (workflow.versions && workflow.versions.length > 0) {
        // Use latest_version property if available
        if (workflow.latest_version) {
          // Check if versions are strings or objects
          const versionStrs = workflow.versions.map((v: any) =>
            typeof v === 'string' ? v : v.version
          );
          if (versionStrs.includes(workflow.latest_version)) {
            return workflow.latest_version;
          }
        }
        // Fallback to first version - extract string from object if needed
        const firstVersion = workflow.versions[0];
        return typeof firstVersion === 'string'
          ? firstVersion
          : (firstVersion as any).version;
      }
      return 'latest';
    };

    return {
      // Auth-related methods
      setUser(userId: string | null) {
        const currentUserId = store.userId();

        // Only reload if user actually changed
        if (userId !== currentUserId) {
          if (userId) {
            // User logged in - reload to get private workflows
            patchState(store, { userId, page: 0 });
            this.loadUserWorkflows(userId);
          } else {
            // User logged out - enable browse mode to show all public workflows
            patchState(store, {
              userId,
              page: 0,
              browseModeEnabled: true, // Enable browse mode to show all public workflows
            });
            this.clearWorkflows(true); // preserveCache = true
            // Reload as anonymous to get public workflows only
            this.loadUserWorkflows(null);
          }
        }
      },

      loadUserWorkflows(userId: string | null, noCache: boolean = false) {
        patchState(store, { loading: true, error: null, errorCode: null });

        apiWithRetry(() => api.getIndex(noCache))
          .pipe(
            take(1),
            timeout(30000), // 30 second timeout
            catchError((err) => {
              console.error('Failed to load workflows:', err);
              const errorCode = err.status || 500;
              const errorMessage =
                err.status === 401
                  ? 'Session expired. Please login again.'
                  : 'Failed to load workflows. Please try again.';

              patchState(store, {
                loading: false,
                error: errorMessage,
                errorCode: errorCode,
              });
              return of([]);
            })
          )
          .subscribe({
            next: (index) => {
              // Initialize selected versions with default (latest/first) version for each workflow
              const selectedVersions: Record<string, string> = {};
              index.forEach((workflow) => {
                selectedVersions[workflow.uuid] = getDefaultVersion(workflow);
              });

              patchState(store, {
                index,
                filteredWorkflowIds: index.map((w) => w.uuid),
                selectedVersions,
                loading: false,
                workflowsReloaded: store.workflowsReloaded() + 1,
              });

              // Apply any active filters
              this.applyClientFilter(true);

              // Load global stats after loading index
              this.loadGlobalStats();

              // Load user subscribed stats if user is logged in
              if (userId) {
                this.loadUserSubscribedStats();
              }
            },
            error: (err) => {
              console.error('Failed to load workflows:', err);
              const errorCode = err.status || 500;
              const errorMessage =
                err.status === 401
                  ? 'Session expired. Please login again.'
                  : 'Failed to load workflows. Please try again.';

              patchState(store, {
                loading: false,
                error: errorMessage,
                errorCode: errorCode,
              });
            },
          });
      },

      // Clear error state
      clearError() {
        patchState(store, { error: null, errorCode: null });
      },

      clearWorkflows(preserveCache: boolean = true) {
        if (preserveCache) {
          // Preserve version cache but clear workflow list
          // This allows faster reload when logging back in
          patchState(store, {
            index: [],
            // Keep versions and loadingVersions for cache
            globalStats: null,
            globalStatsLoading: false,
            globalStatsFetchedAt: 0,
            filteredWorkflowIds: [],
            selectedVersions: {},
            page: 0,
            loading: false,
          });
        } else {
          // Full clear including cache
          patchState(store, {
            index: [],
            versions: {},
            loadingVersions: {},
            globalStats: null,
            globalStatsLoading: false,
            globalStatsFetchedAt: 0,
            filteredWorkflowIds: [],
            selectedVersions: {},
            page: 0,
            loading: false,
          });
        }
      },

      // Reload workflows for current user (useful after login/logout or after registration)
      reloadWorkflows() {
        const userId = store.userId();
        // Increment workflowsReloaded signal to notify listeners
        patchState(store, { workflowsReloaded: store.workflowsReloaded() + 1 });
        if (userId) {
          this.loadUserWorkflows(userId);
        } else {
          // Load as anonymous (public workflows only)
          this.loadUserWorkflows(null);
        }
      },

      // Global stats methods
      loadGlobalStats(force: boolean = false) {
        if (store.globalStatsLoading()) return;
        if (!force && !isStatsExpired() && store.globalStats()) return;

        patchState(store, { globalStatsLoading: true });

        apiWithRetry(() => api.getGlobalStats())
          .pipe(take(1))
          .subscribe({
            next: (stats) => {
              patchState(store, {
                globalStats: stats,
                globalStatsLoading: false,
                globalStatsFetchedAt: Date.now(),
              });
            },
            error: (err) => {
              console.error('Failed to load global stats:', err);
              patchState(store, { globalStatsLoading: false });
            },
          });
      },

      refreshGlobalStats() {
        this.loadGlobalStats(true);
      },

      // User subscribed stats methods
      loadUserSubscribedStats(force: boolean = false) {
        const userId = store.userId();
        if (!userId) return; // Only load if user is logged in

        if (store.userSubscribedStatsLoading()) return;

        const fetchedAt = store.userSubscribedStatsFetchedAt();
        const isExpired = !fetchedAt || Date.now() - fetchedAt > STATS_TTL;
        if (!force && !isExpired && store.userSubscribedStats()) return;

        patchState(store, { userSubscribedStatsLoading: true });

        apiWithRetry(() => api.getUserSubscribedWorkflows())
          .pipe(take(1))
          .subscribe({
            next: (result) => {
              patchState(store, {
                userSubscribedStats: result.stats,
                userSubscribedStatsLoading: false,
                userSubscribedStatsFetchedAt: Date.now(),
              });
            },
            error: (err) => {
              console.error('Failed to load user subscribed stats:', err);
              patchState(store, { userSubscribedStatsLoading: false });
            },
          });
      },

      refreshUserSubscribedStats() {
        this.loadUserSubscribedStats(true);
      },

      // Version loading with cache
      loadVersion(uuid: string, version: string, force: boolean = false) {
        const key = makeVersionKey(uuid, version);
        const cached = store.versions()[key];
        const loading = store.loadingVersions()[key];

        // Don't reload if already loading
        if (loading) return;

        // Don't reload if cached and not expired (unless forced)
        if (!force && cached && !isVersionExpired(cached)) return;

        // Mark as loading
        patchState(store, {
          loadingVersions: { ...store.loadingVersions(), [key]: true },
        });

        apiWithRetry(() => api.getVersion(uuid, version))
          .pipe(take(1))
          .subscribe({
            next: (details) => {
              // Assign the workflow
              details.workflow = store.index().find((w) => w.uuid === uuid);
              patchState(store, {
                versions: {
                  ...store.versions(),
                  [key]: {
                    data: details,
                    fetchedAt: Date.now(),
                    loading: false,
                  },
                },
                loadingVersions: {
                  ...store.loadingVersions(),
                  [key]: false,
                },
              });
            },
            error: (err) => {
              console.error(`Failed to load version ${key}:`, err);
              patchState(store, {
                loadingVersions: {
                  ...store.loadingVersions(),
                  [key]: false,
                },
              });
            },
          });
      },

      // Select a specific version for a workflow
      // If index is empty, loads it first
      selectVersion(uuid: string, version: string) {
        const index = store.index();

        // If index is empty, we need to load workflows first
        if (index.length === 0) {
          // Subscribe to index changes and select version when index is loaded
          const checkIndex = () => {
            const currentIndex = store.index();
            if (currentIndex.length > 0) {
              // Index loaded, now proceed with version selection
              this.doSelectVersion(uuid, version);
              return true;
            }
            return false;
          };

          // Try immediately in case index loaded between check
          if (!checkIndex()) {
            // Start loading workflows
            this.reloadWorkflows();
            // Set up a one-time check after a delay
            setTimeout(() => {
              if (!checkIndex()) {
                // If still not loaded, try one more time
                setTimeout(checkIndex, 500);
              }
            }, 100);
          }
        } else {
          // Index exists, proceed normally
          this.doSelectVersion(uuid, version);
        }
      },

      // Internal method to actually select the version
      doSelectVersion(uuid: string, version: string) {
        const currentSelected = store.selectedVersions()[uuid];
        if (currentSelected !== version) {
          patchState(store, {
            selectedVersions: {
              ...store.selectedVersions(),
              [uuid]: version,
            },
          });
          // Load the version if not cached
          this.loadVersion(uuid, version);
        }
      },

      // Get a specific workflow version (from cache or load it)
      getWorkflowVersion(uuid: string, version: string) {
        const key = makeVersionKey(uuid, version);
        const cached = store.versions()[key];

        if (!cached || this.isVersionExpired(cached)) {
          // Load if not cached or expired
          this.loadVersion(uuid, version);
        }

        return cached?.data;
      },

      // Check if a version is expired
      isVersionExpired(cached: CachedWorkflowVersion): boolean {
        if (!cached?.fetchedAt) return true;
        return Date.now() - cached.fetchedAt > VERSION_TTL;
      },

      // Load versions for current page workflows
      loadCurrentPageVersions() {
        const workflowIds = getCurrentPageWorkflows();
        const selectedVersions = store.selectedVersions();

        workflowIds.forEach((uuid) => {
          const version = selectedVersions[uuid];
          if (version) {
            this.loadVersion(uuid, version);
          }
        });

        // Ensure stats are loaded
        this.loadGlobalStats();

        // Load user subscribed stats if user is logged in
        const userId = store.userId();
        if (userId) {
          this.loadUserSubscribedStats();
        }
      },

      // Prefetch next page versions
      prefetchNextPageVersions() {
        if (!store.prefetchEnabled()) return;

        const workflowIds = getPrefetchPageWorkflows(1);
        const selectedVersions = store.selectedVersions();

        workflowIds.forEach((uuid) => {
          const version = selectedVersions[uuid];
          if (version) {
            this.loadVersion(uuid, version);
          }
        });
      },

      // Filter methods
      applyFilters() {
        const statusFilter = store.statusFilter?.();

        if (statusFilter) {
          patchState(store, { loading: true });
          apiWithRetry(() => api.searchByStatus(statusFilter))
            .pipe(take(1))
            .subscribe({
              next: (versionIds) => {
                // Apply client-side filters on top of status results
                this.applyClientFilterFromVersions(versionIds, true);
              },
              error: (err) => {
                console.error('Failed to search by status:', err);
                patchState(store, { loading: false });
              },
            });
        } else {
          // Reset to all workflows and apply client-side filters
          this.applyClientFilter(true);
        }
      },

      applyClientFilter(resetPage: boolean = false) {
        const index = store.index();
        const nameFilter = store.nameFilter().toLowerCase();
        const visibilityFilter = store.visibilityFilter?.();
        const userId = store.userId();
        const currentPage = store.page();
        const pageSize = store.pageSize();
        const browseModeEnabled = store.browseModeEnabled();
        const sortField = store.sortField();
        const sortOrder = store.sortOrder();

        let filtered = index.filter((workflow) => {
          // Apply name filter
          const name = workflow.name || '';
          if (!name.toLowerCase().includes(nameFilter)) return false;

          // Apply visibility filter
          if (visibilityFilter && visibilityFilter !== 'all') {
            if (visibilityFilter === 'public') {
              return workflow.public === true;
            } else if (visibilityFilter === 'private') {
              return workflow.public === false;
            } else if (visibilityFilter === 'subscribed') {
              // Check if current user has a subscription
              if (!userId) return false;
              const subscriptions = workflow.subscriptions || [];
              return subscriptions.some((sub) => sub.user?.id === userId);
            }
          }

          return true;
        });

        // Apply browse mode filter
        // When browse mode is OFF and user is logged in, show only subscribed workflows
        if (!browseModeEnabled && userId) {
          filtered = filtered.filter((workflow) => {
            const subscriptions = workflow.subscriptions || [];
            return subscriptions.some((sub: any) => sub.user?.id === userId);
          });
        }

        // Apply sorting
        filtered = [...filtered].sort((a, b) => {
          let comparison = 0;
          switch (sortField) {
            case 'name':
              comparison = (a.name || '').localeCompare(b.name || '');
              break;
            case 'created':
              comparison =
                new Date(a.created || 0).getTime() -
                new Date(b.created || 0).getTime();
              break;
            case 'modified':
              comparison =
                new Date(a.modified || 0).getTime() -
                new Date(b.modified || 0).getTime();
              break;
          }
          return sortOrder === 'asc' ? comparison : -comparison;
        });

        // Calculate valid page number
        const totalFilteredPages = Math.ceil(filtered.length / pageSize);

        // If resetPage is true, always go to page 0
        // Otherwise, validate current page is still valid
        let finalPage: number;
        if (resetPage) {
          finalPage = 0;
        } else {
          finalPage =
            currentPage >= totalFilteredPages && totalFilteredPages > 0
              ? totalFilteredPages - 1
              : currentPage;
        }

        patchState(store, {
          filteredWorkflowIds: filtered.map((w) => w.uuid),
          loading: false,
          page: Math.max(0, finalPage),
        });
        this.loadCurrentPageVersions();
        this.prefetchNextPageVersions();
      },

      // Apply filter when we get version IDs from API
      applyClientFilterFromVersions(
        versionIds: Array<{ uuid: string; version: string }>,
        resetPage: boolean = false
      ) {
        const index = store.index();
        const nameFilter = store.nameFilter().toLowerCase();
        const visibilityFilter = store.visibilityFilter?.();
        const userId = store.userId();
        const currentPage = store.page();
        const pageSize = store.pageSize();

        // Get unique workflow UUIDs from version IDs
        const workflowUuids = [...new Set(versionIds.map((v) => v.uuid))];

        // Build a map of uuid -> workflow for quick lookup
        const workflowMap = new Map(index.map((i) => [i.uuid, i]));

        const filteredUuids = workflowUuids.filter((uuid) => {
          const workflow = workflowMap.get(uuid);
          if (!workflow) return false;

          // Apply name filter
          const name = workflow.name || '';
          if (!name.toLowerCase().includes(nameFilter)) return false;

          // Apply visibility filter
          if (visibilityFilter && visibilityFilter !== 'all') {
            if (visibilityFilter === 'public') {
              return workflow.public === true;
            } else if (visibilityFilter === 'private') {
              return workflow.public === false;
            } else if (visibilityFilter === 'subscribed') {
              if (!userId) return false;
              const subscriptions = workflow.subscriptions || [];
              return subscriptions.some((sub) => sub.user?.id === userId);
            }
          }

          return true;
        });

        // Calculate valid page number
        const totalFilteredPages = Math.ceil(filteredUuids.length / pageSize);
        let finalPage: number;
        if (resetPage) {
          finalPage = 0;
        } else {
          finalPage =
            currentPage >= totalFilteredPages && totalFilteredPages > 0
              ? totalFilteredPages - 1
              : currentPage;
        }

        patchState(store, {
          filteredWorkflowIds: filteredUuids,
          loading: false,
          page: Math.max(0, finalPage),
        });
        this.loadCurrentPageVersions();
        this.prefetchNextPageVersions();
      },

      setNameFilter(name: string) {
        patchState(store, { nameFilter: name, page: 0 });
        // Apply client-side filters only (no API call needed for name filter)
        this.applyClientFilter(true);
      },

      setStatusFilter(status?: WorkflowStatus) {
        patchState(store, { statusFilter: status, page: 0 });
        this.applyFilters(); // This may need API call for status
      },

      setVisibilityFilter(visibility?: WorkflowVisibilityFilter) {
        patchState(store, { visibilityFilter: visibility || 'all', page: 0 });
        // Apply client-side filters only (no API call needed for visibility filter)
        this.applyClientFilter(true);
      },

      // Pagination methods
      setPage(page: number) {
        patchState(store, { page });
        this.loadCurrentPageVersions();
        this.prefetchNextPageVersions();
      },

      setPageSize(pageSize: number) {
        const currentPageSize = store.pageSize();
        if (pageSize !== currentPageSize) {
          // Keep current page proportional to avoid jumping too far
          const currentPage = store.page();
          const currentTotalPages = Math.ceil(
            store.filteredWorkflowIds().length / currentPageSize
          );
          const progress = currentPage / Math.max(1, currentTotalPages - 1);

          patchState(store, { pageSize });

          // Recalculate current page to maintain approximate scroll position
          const newTotalPages = Math.ceil(
            store.filteredWorkflowIds().length / pageSize
          );
          const newPage = Math.round(progress * (newTotalPages - 1));
          this.setPage(Math.max(0, Math.min(newPage, newTotalPages - 1)));
        }
      },

      // Prefetch configuration methods
      setPrefetchEnabled(enabled: boolean) {
        patchState(store, { prefetchEnabled: enabled });
        if (enabled) {
          this.prefetchNextPageVersions();
        }
      },

      setPrefetchPages(pages: number) {
        const validPages = Math.max(0, Math.min(pages, 5)); // Max 5 pages
        patchState(store, { prefetchPages: validPages });
        if (store.prefetchEnabled()) {
          this.prefetchNextPageVersions();
        }
      },

      // Clear expired versions from cache
      clearExpiredVersions() {
        const versions = store.versions();
        const now = Date.now();
        const updatedVersions: Record<string, CachedWorkflowVersion> = {};

        Object.entries(versions).forEach(([key, cached]) => {
          if (now - cached.fetchedAt <= VERSION_TTL) {
            updatedVersions[key] = cached;
          }
        });

        patchState(store, { versions: updatedVersions });
      },

      // Edit mode methods
      startEditing(uuid: string) {
        patchState(store, {
          editingWorkflows: { ...store.editingWorkflows(), [uuid]: true },
        });
      },

      stopEditing(uuid: string) {
        const editingWorkflows = { ...store.editingWorkflows() };
        delete editingWorkflows[uuid];
        patchState(store, { editingWorkflows });
      },

      updateWorkflowField(
        uuid: string,
        field: 'name' | 'public' | 'subscriptions',
        value: any
      ) {
        const index = store.index();
        const workflowIndex = index.findIndex((w) => w.uuid === uuid);

        if (workflowIndex === -1) return;

        const updatedWorkflow = { ...index[workflowIndex] };

        if (field === 'name') {
          updatedWorkflow.name = value;
        } else if (field === 'public') {
          updatedWorkflow.public = value;
        } else if (field === 'subscriptions') {
          updatedWorkflow.subscriptions = value;
        }

        const newIndex = [...index];
        newIndex[workflowIndex] = updatedWorkflow;

        // Also update the cached version if it exists for immediate UI feedback
        const selectedVersion = store.selectedVersions()[uuid];
        if (selectedVersion) {
          const key = makeVersionKey(uuid, selectedVersion);
          const cached = store.versions()[key];
          if (cached) {
            const updatedData = { ...cached.data };

            // Update the specific field in cached data
            if (field === 'name') {
              updatedData.name = value;
            } else if (field === 'public') {
              updatedData.public = value;
            } else if (field === 'subscriptions') {
              updatedData.subscriptions = value;
            }

            const updatedCached = {
              ...cached,
              data: updatedData,
            };
            patchState(store, {
              index: newIndex,
              versions: { ...store.versions(), [key]: updatedCached },
            });
            return;
          }
        }

        patchState(store, { index: newIndex });
      },

      saveWorkflow(uuid: string) {
        const userId = store.userId();
        if (!userId) {
          console.error('Cannot save workflow: user not logged in');
          return;
        }

        const workflow = store.index().find((w) => w.uuid === uuid);
        if (!workflow) {
          console.error('Cannot save workflow: workflow not found');
          return;
        }

        // Mark as saving
        patchState(store, {
          savingWorkflows: { ...store.savingWorkflows(), [uuid]: true },
        });

        // Call API to save workflow
        api
          .updateWorkflow(uuid, {
            name: workflow.name,
            public: workflow.public,
            subscriptions: workflow.subscriptions,
          })
          .subscribe({
            next: (result) => {
              patchState(store, {
                savingWorkflows: {
                  ...store.savingWorkflows(),
                  [uuid]: false,
                },
              });
            },
            error: (err) => {
              console.error('Failed to save workflow:', uuid, err);
              patchState(store, {
                savingWorkflows: {
                  ...store.savingWorkflows(),
                  [uuid]: false,
                },
              });
            },
          });
      },

      // Sorting methods
      setSortCriterion(
        field: 'name' | 'created' | 'modified',
        order: 'asc' | 'desc'
      ) {
        patchState(store, { sortField: field, sortOrder: order });
        // Re-apply filters with new sort
        this.applyClientFilter(false);
      },

      // Delete workflow
      unregisterWorkflow(uuid: string) {
        patchState(store, { loading: true });
        apiWithRetry(() => api.deleteWorkflow(uuid))
          .pipe(take(1))
          .subscribe({
            next: () => {
              // Remove from index and filtered list
              const newIndex = store.index().filter((w) => w.uuid !== uuid);
              const newFilteredIds = store
                .filteredWorkflowIds()
                .filter((id) => id !== uuid);
              patchState(store, {
                index: newIndex,
                filteredWorkflowIds: newFilteredIds,
                loading: false,
              });
            },
            error: (err) => {
              console.error('Failed to delete workflow:', uuid, err);
              patchState(store, { loading: false });
            },
          });
      },

      // Delete workflow version
      unregisterWorkflowVersion(uuid: string, version: string) {
        patchState(store, { loading: true });
        apiWithRetry(() => api.deleteWorkflowVersion(uuid, version))
          .pipe(take(1))
          .subscribe({
            next: () => {
              // Remove from versions cache
              const key = makeVersionKey(uuid, version);
              const newVersions = { ...store.versions() };
              delete newVersions[key];
              const newLoadingVersions = { ...store.loadingVersions() };
              delete newLoadingVersions[key];

              // Update index to remove this version
              const newIndex = store.index().map((w) => {
                if (w.uuid === uuid) {
                  const newVersions = w.versions.filter(
                    (v: any) => v.version !== version
                  );
                  return { ...w, versions: newVersions };
                }
                return w;
              });

              patchState(store, {
                index: newIndex,
                versions: newVersions,
                loadingVersions: newLoadingVersions,
                loading: false,
              });
            },
            error: (err) => {
              console.error(
                'Failed to delete workflow version:',
                uuid,
                version,
                err
              );
              patchState(store, { loading: false });
            },
          });
      },

      // Subscribe to workflow
      subscribeToWorkflow(uuid: string) {
        const userId = store.userId();
        if (!userId) {
          console.error('Cannot subscribe: user not logged in');
          return;
        }

        patchState(store, { loading: true });
        apiWithRetry(() => api.subscribeToWorkflow(uuid))
          .pipe(take(1))
          .subscribe({
            next: (result) => {
              // Update the workflow in index to add subscription
              const newIndex = store.index().map((w) => {
                if (w.uuid === uuid) {
                  const subscriptions = [...(w.subscriptions || [])];
                  if (!subscriptions.some((s: any) => s.user?.id === userId)) {
                    subscriptions.push({ user: { id: userId } });
                  }
                  return { ...w, subscriptions };
                }
                return w;
              });
              patchState(store, {
                index: newIndex,
                loading: false,
              });
              // Re-apply filters
              this.applyClientFilter(false);

              // Reload workflows with no-cache after a short delay to ensure backend cache is updated
              // setTimeout(() => {
              //   const currentUserId = store.userId();
              //   if (currentUserId) {
              //     this.loadUserWorkflows(currentUserId, true);
              //   }
              // }, 500);
            },
            error: (err) => {
              console.error('Failed to subscribe to workflow:', uuid, err);
              patchState(store, { loading: false });
            },
          });
      },

      // Unsubscribe from workflow
      unsubscribeFromWorkflow(uuid: string) {
        const userId = store.userId();
        if (!userId) {
          console.error('Cannot unsubscribe: user not logged in');
          return;
        }

        patchState(store, { loading: true });
        apiWithRetry(() => api.unsubscribeFromWorkflow(uuid))
          .pipe(take(1))
          .subscribe({
            next: () => {
              // Update the workflow in index to remove subscription
              const newIndex = store.index().map((w) => {
                if (w.uuid === uuid) {
                  const subscriptions = (w.subscriptions || []).filter(
                    (s: any) => s.user?.id !== userId
                  );
                  return { ...w, subscriptions };
                }
                return w;
              });
              patchState(store, {
                index: newIndex,
                loading: false,
              });
              // Re-apply filters
              this.applyClientFilter(false);

              // Reload workflows with no-cache after a short delay to ensure backend cache is updated
              // TODO: We need to avoid the activation of the loading spinner. 
              // Loading state is currently shared for all operations, so the reload would cause a loading spinner. 
              // setTimeout(() => {
              //   const currentUserId = store.userId();
              //   if (currentUserId) {
              //     this.loadUserWorkflows(currentUserId, true);
              //   }
              // }, 500);
            },
            error: (err) => {
              console.error('Failed to unsubscribe from workflow:', uuid, err);
              patchState(store, { loading: false });
            },
          });
      },

      // Register a local RO-Crate workflow (SYNCHRONOUS)
      registerLocalWorkflowROCrate(workflow: LocalWorkflowROCrateDTO) {
        patchState(store, { loading: true });
        return apiWithRetry(() =>
          api.registerLocalWorkflowROCrate(workflow)
        ).pipe(
          take(1),
          tap({
            next: () => {
              // Synchronous registration - reload workflows immediately
              this.reloadWorkflows();
            },
            error: (err) => {
              console.error('Failed to register local workflow:', err);
              patchState(store, { loading: false });
            },
          })
        );
      },

      // Register a workflow from a registry
      registerRegistryWorkflowROCrate(workflow: RegistryWorkflowROCrateDTO) {
        patchState(store, { loading: true });
        return apiWithRetry(() =>
          api.registerRegistryWorkflowROCrate(workflow)
        ).pipe(
          take(1),
          tap({
            next: () => {
              // Reload workflows after successful registration
              this.reloadWorkflows();
            },
            error: (err) => {
              console.error('Failed to register registry workflow:', err);
              patchState(store, { loading: false });
            },
          })
        );
      },

      // Register a remote RO-Crate workflow
      registerRemoteWorkflowROCrate(workflow: RemoteWorkflowROCrateDTO) {
        patchState(store, { loading: true });
        return apiWithRetry(() =>
          api.registerRemoteWorkflowROCrate(workflow)
        ).pipe(
          take(1),
          tap({
            next: () => {
              // Reload workflows after successful registration
              this.reloadWorkflows();
            },
            error: (err) => {
              console.error('Failed to register remote workflow:', err);
              patchState(store, { loading: false });
            },
          })
        );
      },

      // Browse mode methods
      enableBrowseMode() {
        patchState(store, { browseModeEnabled: true });
        // Re-apply filters to show all workflows
        this.applyClientFilter(false);
      },

      disableBrowseMode() {
        patchState(store, { browseModeEnabled: false });
        // Re-apply filters to show only subscribed workflows
        this.applyClientFilter(false);
      },

      // Refresh workflows (browse mode)
      refresh() {
        const userId = store.userId();
        if (userId) {
          this.loadUserWorkflows(userId);
        } else {
          this.loadUserWorkflows(null);
        }
      },

      // Internal helpers exposed for testing
      _getCurrentPageWorkflows: getCurrentPageWorkflows,
      _isStatsExpired: isStatsExpired,
      _isVersionExpired: isVersionExpired,
    };
  }),

  withHooks((store, auth = inject(AuthService)) => {
    const stopRefresh$ = new Subject<void>();

    return {
      onInit() {
        // Initial load - check current auth status and load appropriate data
        const isInitiallyLogged = auth.isUserLogged();
        if (isInitiallyLogged) {
          const user = auth.getCurrentUser();
          if (user?.id) {
            store.setUser(user.id);
          }
        } else {
          // Load public workflows without auth
          store.loadUserWorkflows(null);
        }

        // Subscribe to auth changes
        auth
          .userLogged$()
          .pipe(distinctUntilChanged(), takeUntil(stopRefresh$))
          .subscribe((isLogged) => {
            if (isLogged) {
              const user = auth.getCurrentUser();
              if (user?.id) {
                store.setUser(user.id);
              }
            } else {
              store.setUser(null);
            }
          });

        // Start stats refresh when user is logged in
        toObservable(store.userId)
          .pipe(
            distinctUntilChanged(),
            switchMap((userId) => {
              stopRefresh$.next();

              if (!userId) return [];

              return interval(STATS_REFRESH).pipe(
                takeUntil(stopRefresh$),
                filter(() => store.userId() === userId)
              );
            })
          )
          .subscribe(() => {
            // Refresh global stats periodically
            if (store._isStatsExpired()) {
              store.refreshGlobalStats();
            }
          });
      },

      onDestroy() {
        stopRefresh$.next();
        stopRefresh$.complete();
      },
    };
  }),

  withComputed((store) => {
    // Pre-computed values for performance
    const currentPageWorkflows = computed((): string[] => {
      const filteredIds = store.filteredWorkflowIds();
      const page = store.page();
      const pageSize = store.pageSize();
      const start = page * pageSize;
      const end = start + pageSize;
      return filteredIds.slice(start, end);
    });

    const totalPages = computed(() => {
      const filteredIds = store.filteredWorkflowIds();
      const pageSize = store.pageSize();
      return Math.ceil(filteredIds.length / pageSize);
    });

    // Computed for prefetch pages
    const prefetchPageWorkflows = computed((): string[] => {
      if (!store.prefetchEnabled()) return [];

      const filteredIds = store.filteredWorkflowIds();
      const currentPage = store.page();
      const pageSize = store.pageSize();
      const prefetchPages = store.prefetchPages();

      const result: string[] = [];
      for (let i = 1; i <= prefetchPages; i++) {
        const start = (currentPage + i) * pageSize;
        const end = start + pageSize;
        result.push(...filteredIds.slice(start, end));
      }
      return result;
    });

    return {
      // Computed selectors
      currentPageWorkflows,
      totalPages,
      prefetchPageWorkflows,

      // View model with workflows (one per card)
      vm: computed((): FullWorkflowVersion[] => {
        const workflowIds = currentPageWorkflows();
        const versions = store.versions();
        const selectedVersions = store.selectedVersions();
        const loadingVersions = store.loadingVersions();
        const index = store.index();

        return workflowIds
          .map((uuid) => {
            const workflow = index.find((w) => w.uuid === uuid);
            if (!workflow) return null;

            const selectedVersion = selectedVersions[uuid];
            if (!selectedVersion) return null;

            const key = makeVersionKey(uuid, selectedVersion);
            const cached = versions[key];
            const isLoading = loadingVersions[key];

            // Helper functions for status display
            const getStatusText = (status: string | undefined): string => {
              switch (status) {
                case 'all_passing':
                  return 'All tests passing';
                case 'some_passing':
                  return 'Some tests passing';
                case 'all_failing':
                  return 'All tests failing';
                case 'not_available':
                case 'unknown':
                  return 'Status unknown';
                default:
                  return 'Loading...';
              }
            };

            const getStatusIcon = (status: string | undefined): string => {
              switch (status) {
                case 'all_passing':
                  return 'fas fa-check-circle';
                case 'some_passing':
                  return 'fas fa-exclamation-circle';
                case 'all_failing':
                  return 'fas fa-times-circle';
                case 'not_available':
                case 'unknown':
                  return 'fas fa-question-circle';
                default:
                  return 'fas fa-sync-alt';
              }
            };

            const getStatusClass = (status: string | undefined): string => {
              switch (status) {
                case 'all_passing':
                  return 'bg-test-passed';
                case 'some_passing':
                  return 'bg-test-error';
                case 'all_failing':
                  return 'bg-test-failed';
                case 'not_available':
                case 'unknown':
                  return 'bg-test-aborted';
                default:
                  return 'loading';
              }
            };

            if (!cached) {
              // Version not loaded yet, return workflow with loading state
              return ({
                uuid: workflow.uuid,
                name: workflow.name,
                version: { version: selectedVersion },
                description: '',
                created: '',
                modified: '',
                public: workflow.public || false,
                statsLoading: true,
                statusText: 'Loading...',
                statusIcon: 'fas fa-sync-alt',
                class: 'loading',
                status: { aggregate_test_status: 'unknown' },
                suites: { all: [] },
              } as unknown) as FullWorkflowVersion;
            }

            // Extract status from the status object (which now contains aggregate_test_status)
            const data: any = cached.data;
            const statusValue =
              data.aggregatedStatus ||
              (data.status && typeof data.status === 'object'
                ? data.status.aggregate_test_status
                : data.status) ||
              'unknown';

            // Ensure version is an object with version property
            const versionObj =
              typeof cached.data.version === 'string'
                ? { version: cached.data.version }
                : cached.data.version || { version: selectedVersion };

            return {
              ...cached.data,
              version: versionObj,
              statsLoading: isLoading || false,
              statusText: getStatusText(statusValue),
              statusIcon: getStatusIcon(statusValue),
              class: getStatusClass(statusValue),
              // Add template compatibility properties
              workflow: workflow,
              type: cached.data.type || 'unknown',
              typeIcon: cached.data.typeIcon ?? null,
              typeIconSize: cached.data.typeIconSize || 32,
              originLink: cached.data.originLink || '',
              submitter: cached.data.submitter || null,
              authors: cached.data.authors || [],
              registries: cached.data.registries || [],
              suites: cached.data.suites || { all: [] },
              asUrlParam:
                cached.data.asUrlParam || (() => `${uuid}:${selectedVersion}`),
              getRegistryLink: cached.data.getRegistryLink || (() => ''),
              getLatestBuilds: cached.data.getLatestBuilds || (() => []),
              editingMode: cached.data.editingMode || false,
              editSubscription: cached.data.editSubscription || false,
            } as FullWorkflowVersion;
          })
          .filter(Boolean) as FullWorkflowVersion[];
      }),

      // Loading state for current page
      isCurrentPageLoading: computed(() => {
        const workflowIds = currentPageWorkflows();
        const loadingVersions = store.loadingVersions();
        const selectedVersions = store.selectedVersions();

        return workflowIds.some((uuid) => {
          const version = selectedVersions[uuid];
          if (!version) return true;
          const key = makeVersionKey(uuid, version);
          return loadingVersions[key] || !store.versions()[key];
        });
      }),

      // Global stats summary - returns appropriate stats based on user state
      statsSummary: computed(() => {
        const userId = store.userId();
        const browseMode = store.browseModeEnabled();

        // If user is logged in and not in browse mode, use subscribed stats
        if (userId && !browseMode) {
          const subscribedStats = store.userSubscribedStats();
          const subscribedLoading = store.userSubscribedStatsLoading();

          if (!subscribedStats) {
            return {
              workflows: 0,
              public_workflows: 0,
              private_workflows: 0,
              test_instances: 0,
              test_suites: 0,
              workflow_versions: 0,
              workflows_by_status: {
                all_passing: 0,
                some_passing: 0,
                all_failing: 0,
                not_available: 0,
              },
              loading: subscribedLoading,
            };
          }

          return {
            ...subscribedStats,
            loading: subscribedLoading,
          };
        }

        // Otherwise use global stats
        const globalStats: GlobalWorkflowStats | null = store.globalStats();
        const loading = store.globalStatsLoading();

        if (!globalStats) {
          return {
            workflows: 0,
            public_workflows: 0,
            private_workflows: 0,
            test_instances: 0,
            test_suites: 0,
            workflow_versions: 0,
            workflows_by_status: {
              all_passing: 0,
              some_passing: 0,
              all_failing: 0,
              not_available: 0,
            },
            loading,
          };
        }

        return {
          ...globalStats,
          loading,
        };
      }),

      // Pagination helpers
      hasNextPage: computed(() => {
        const page = store.page();
        const total = totalPages();
        return page < total - 1;
      }),

      hasPreviousPage: computed(() => {
        const page = store.page();
        return page > 0;
      }),

      // Check if stats need refresh
      needsStatsRefresh: computed(() => {
        const fetchedAt = store.globalStatsFetchedAt();
        if (!fetchedAt) return true;
        return Date.now() - fetchedAt > STATS_TTL;
      }),

      // Cache info
      cacheInfo: computed(() => {
        const versions = store.versions();
        const totalCached = Object.keys(versions).length;
        const expiredCount = Object.values(versions).filter(
          (v) => Date.now() - v.fetchedAt > VERSION_TTL
        ).length;

        return {
          totalCached,
          expiredCount,
          validCount: totalCached - expiredCount,
        };
      }),

      // Prefetch configuration info
      prefetchConfig: computed(() => ({
        enabled: store.prefetchEnabled(),
        pages: store.prefetchPages(),
        prefetchedWorkflows: prefetchPageWorkflows().length,
      })),

      // Visibility counts - count WORKFLOWS (not versions)
      visibilityCounts: computed(() => {
        const index = store.index();
        const userId = store.userId();

        let publicCount = 0;
        let privateCount = 0;
        let subscribedCount = 0;

        index.forEach((workflow) => {
          // Count WORKFLOWS (1 per workflow), not versions
          if (workflow.public === true) {
            publicCount += 1;
          } else if (workflow.public === false) {
            privateCount += 1;
          }

          if (userId) {
            const subscriptions = workflow.subscriptions || [];
            const isSubscribed = subscriptions.some(
              (sub) => sub.user?.id === userId
            );
            if (isSubscribed) {
              subscribedCount += 1;
            }
          }
        });

        return {
          total: index.length, // Number of workflows, not versions
          public: publicCount,
          private: privateCount,
          subscribed: subscribedCount,
        };
      }),

      // Workflow lists by ownership/subscription
      ownedWorkflows: computed(() => {
        const index = store.index();
        const userId = store.userId();
        if (!userId) return [];

        // Filter by private workflows (owned by current user)
        return index.filter((w) => w.public === false);
      }),

      subscribedWorkflows: computed(() => {
        const index = store.index();
        const userId = store.userId();
        if (!userId) return [];

        return index.filter((w) => {
          const subscriptions = w.subscriptions || [];
          return subscriptions.some((sub: any) => sub.user?.id === userId);
        });
      }),

      publicWorkflows: computed(() => {
        const index = store.index();
        return index.filter((w) => w.public === true);
      }),

      // Subscriptable workflows (public workflows not already subscribed)
      candidateWorkflows: computed(() => {
        const index = store.index();
        const userId = store.userId();

        return index.filter((w) => {
          // Must be public to be subscriptable
          if (!w.public) return false;

          // If no user, all public workflows are candidates
          if (!userId) return true;

          // Exclude already subscribed workflows
          const subscriptions = w.subscriptions || [];
          const isSubscribed = subscriptions.some(
            (sub: any) => sub.user?.id === userId
          );
          return !isSubscribed;
        });
      }),
    };
  })
);

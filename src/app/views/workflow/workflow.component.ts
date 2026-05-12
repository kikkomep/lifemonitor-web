/*
Copyright (c) 2020-2024 CRS4

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

import {
  ChangeDetectorRef,
  Component,
  Inject,
  OnInit,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  DOCUMENT,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { Location, ViewportScroller } from '@angular/common';
import {
  AggregatedStatusStatsItem,
  AggregatedTestStatusMap,
  StatusStatsItem,
} from 'src/app/models/stats.model';
import { TestBuild } from 'src/app/models/testBuild.models';
import { WorkflowVersion } from 'src/app/models/_workflow.model';
import { Logger, LoggerManager } from 'src/app/utils/logging';
import { WorkflowsStore } from 'src/app/store/workflow.store';
import { BaseDataViewComponent } from 'src/app/components/base-data-view/base-data-view.component';
import { makeVersionKey } from 'src/app/services/workflow.model';
import { InputDialogService } from 'src/app/utils/services/input-dialog.service';

@Component({
  selector: 'app-workflow',
  templateUrl: './workflow.component.html',
  styleUrls: ['./workflow.component.scss'],
  standalone: false,
})
export class WorkflowComponent
  extends BaseDataViewComponent
  implements OnInit, OnDestroy {
  // Inject the new store
  readonly store = inject(WorkflowsStore);

  // Signals for component state
  readonly workflowUuid = signal<string | null>(null);
  readonly workflowVersion = signal<string | null>(null);
  readonly loadingError = signal<string | null>(null);
  readonly showLoadingMessage = signal<boolean>(false);

  // Error state from store
  readonly storeError = computed(() => this.store.error());
  readonly storeErrorCode = computed(() => this.store.errorCode());

  private loadingStartTime: number | null = null;
  private readonly LOADING_TIMEOUT = 30000; // 30 seconds timeout
  private readonly LOADING_MESSAGE_DELAY = 4000; // 4 seconds before showing message

  // Computed workflow data - raw from store
  private readonly workflowRaw = computed(() => {
    const uuid = this.workflowUuid();
    const version = this.workflowVersion();
    if (!uuid || !version) return null;

    const key = makeVersionKey(uuid, version);
    const cached = this.store.versions()[key];
    return cached?.data || null;
  });

  // Helper to extract status string from various formats
  private extractStatusString(status: any): string {
    if (!status) return 'unknown';
    if (typeof status === 'string') return status;
    if (typeof status === 'object') {
      // Try to extract from common object formats
      return status.aggregate_test_status || status.status || 'unknown';
    }
    return 'unknown';
  }

  // Computed workflow data - mapped for template compatibility
  readonly workflow = computed(() => {
    const w = this.workflowRaw();
    if (!w) return null;

    const status = this.extractStatusString(
      w.status || w.aggregate_test_status
    );
    const statusLower = status.toLowerCase();

    // Determine color based on status
    let color = w.color;
    if (!color) {
      if (statusLower === 'passed' || statusLower === 'all_passing') {
        color = 'var(--test-passed)';
      } else if (statusLower === 'failed' || statusLower === 'all_failing') {
        color = 'var(--test-failed)';
      } else if (statusLower === 'error' || statusLower === 'some_passing') {
        color = 'var(--test-error)';
      } else if (statusLower === 'waiting') {
        color = 'var(--test-waiting)';
      } else if (statusLower === 'running') {
        color = 'var(--test-running)';
      } else if (statusLower === 'aborted') {
        color = 'var(--test-aborted)';
      } else {
        color = 'gray';
      }
    }

    // Determine icon based on status
    let statusIcon = w.statusIcon;
    if (!statusIcon) {
      if (statusLower === 'passed') {
        statusIcon = 'fas fa-check-circle';
      } else if (statusLower === 'failed') {
        statusIcon = 'fas fa-minus-circle';
      } else if (statusLower === 'error') {
        statusIcon = 'fas fa-exclamation-circle';
      } else if (statusLower === 'waiting') {
        statusIcon = 'fas fa-pause-circle';
      } else if (statusLower === 'aborted') {
        statusIcon = 'fas fa-ban';
      } else if (statusLower === 'running') {
        statusIcon = 'fas fa-sync';
      } else {
        statusIcon = 'fas fa-question-circle';
      }
    }

    // Map properties from snake_case to camelCase
    const mapped = {
      ...w,
      // Map name with URL decoding
      name: this.decodeEncodedString(w.name || ''),
      // Map origin link from ro_crate if not present
      originLink:
        w.originLink ||
        w.ro_crate?.links?.origin ||
        w._rocrate?.links?.origin ||
        '',
      // Map authors
      authors: w.authors || [],
      // Map registries
      registries: w.registries || [],
      // Map registry links (external URLs to registries)
      registryLinks: w.registryLinks || {},
      // Map submitter
      submitter: w.submitter || null,
      // Map type icon
      typeIcon: w.typeIcon || w.type_icon || null,
      // Map status
      status: status,
      // Map color
      color: color,
      // Map status icon
      statusIcon: statusIcon,
      // Map public flag
      public: w.public !== undefined ? w.public : true,
    };

    this.logger.debug('Mapped workflow data:', {
      name: mapped.name,
      hasOriginLink: !!mapped.originLink,
      hasAuthors: !!(mapped.authors && mapped.authors.length > 0),
      hasRegistries: !!(mapped.registries && mapped.registries.length > 0),
      hasSubmitter: !!mapped.submitter,
    });

    return mapped;
  });

  // Helper to decode URL-encoded strings
  private decodeEncodedString(str: string): string {
    if (!str) return str;
    try {
      if (str.includes('%')) {
        return decodeURIComponent(str);
      }
      return str;
    } catch (e) {
      return str;
    }
  }

  // Helper to get version string for child components
  readonly currentVersionString = computed(() => {
    const version = this.workflowVersion();
    return version || '';
  });

  // Computed suites - return suites from workflow with property mapping
  // New store uses: instances_stats instead of instances
  // New store has: latestBuilds (no getLatestBuilds method needed)
  readonly suites = computed(() => {
    const w = this.workflowRaw();
    if (!w) return null;

    // Get suites data - try suites_stats first
    const suitesData = w.suites_stats;

    if (!suitesData) {
      this.logger.warn('No suites_stats found in workflow', w);
      return [];
    }

    // Get the suite list
    let suiteList;
    const currentFilter = this.statusFilter();
    if (currentFilter && suitesData[currentFilter]) {
      suiteList = suitesData[currentFilter];
    } else if (suitesData.all) {
      suiteList = suitesData.all;
    } else {
      this.logger.warn(
        'No suite list found for filter',
        this.statusFilter(),
        suitesData
      );
      return [];
    }

    if (!Array.isArray(suiteList)) {
      this.logger.warn('Suite list is not an array', suiteList);
      return [];
    }

    // Map property names for backward compatibility
    // instances_stats -> instances
    // latest_builds -> latestBuilds
    const mappedSuites = suiteList.map((suite) => {
      // Log raw build data structure
      if (suite.latest_builds && suite.latest_builds.length > 0) {
        this.logger.debug(`Raw build data for suite ${suite.uuid}:`, {
          firstBuild: suite.latest_builds[0],
          firstBuildKeys: Object.keys(suite.latest_builds[0]),
          allBuildsSample: suite.latest_builds.slice(0, 3),
        });
      }

      // Map builds to have required properties for StatusStatsItem
      const mappedBuilds = (suite.latest_builds || []).map((build: any) => {
        const mappedBuild = {
          ...build,
          // Ensure required properties exist with fallbacks
          uuid: build.uuid || build.id || build.build_id || 'unknown',
          name: build.name || build.build_id || build.id || 'Build',
          status:
            build.status ||
            build.aggregate_test_status ||
            build.state ||
            'unknown',
          duration: build.duration || build.elapsed_time || build.run_time || 0,
          timestamp:
            build.timestamp || build.created || build.start_time || Date.now(),
          // Ensure htmlLink exists for opening in new tab (derived from links.origin)
          links: build.links || [],
          // Add htmlLink using TestBuild.getHtmlLink
          get htmlLink() {
            return TestBuild.getHtmlLink(this);
          },
          // Add computed properties
          getStatus: function () {
            return this.status;
          },
          get color() {
            const status = this.status || 'unknown';
            if (status === 'passed' || status === 'all_passing')
              return 'var(--test-passed)';
            if (status === 'failed' || status === 'all_failing')
              return 'var(--test-failed)';
            if (status === 'error' || status === 'some_passing')
              return 'var(--test-error)';
            if (status === 'waiting') return 'var(--test-waiting)';
            if (status === 'running') return 'var(--test-running)';
            if (status === 'aborted') return 'var(--test-aborted)';
            return 'gray';
          },
          get statusIcon() {
            const status = this.status || 'unknown';
            if (status === 'passed') return 'fas fa-check-circle';
            if (status === 'failed') return 'fas fa-minus-circle';
            if (status === 'error') return 'fas fa-exclamation-circle';
            if (status === 'waiting') return 'fas fa-pause-circle';
            if (status === 'aborted') return 'fas fa-ban';
            if (status === 'running') return 'fas fa-sync';
            return 'fas fa-question-circle';
          },
          get statusText() {
            return (this.status || 'unknown').replace(/_/g, ' ');
          },
        };

        return mappedBuild;
      });

      // Get aggregated status for styling
      const aggregatedStatus =
        suite.aggregate_test_status || suite.status || 'unknown';

      // Determine color based on status
      let suiteColor = 'gray';
      let suiteClass = 'text-gray';
      if (aggregatedStatus === 'all_passing') {
        suiteColor = 'var(--test-passed)';
        suiteClass = 'text-primary';
      } else if (aggregatedStatus === 'some_passing') {
        suiteColor = 'var(--test-error)';
        suiteClass = 'text-warning';
      } else if (aggregatedStatus === 'all_failing') {
        suiteColor = 'var(--test-failed)';
        suiteClass = 'text-danger';
      }

      // Determine status icon
      let suiteStatusIcon = 'fas fa-question-circle';
      if (aggregatedStatus === 'all_passing') {
        suiteStatusIcon = 'fas fa-check-circle';
      } else if (aggregatedStatus === 'some_passing') {
        suiteStatusIcon = 'fas fa-exclamation-circle';
      } else if (aggregatedStatus === 'all_failing') {
        suiteStatusIcon = 'fas fa-minus-circle';
      }

      const mapped = {
        ...suite,
        // Map instances_stats to instances for old components
        instances: suite.instances_stats || suite.instances,
        // Map instances_stats to stats_instances for grid view pie chart
        stats_instances: suite.instances_stats || suite.instances,
        // Map latest_builds to latestBuilds with mapped builds
        latestBuilds: mappedBuilds,
        // Add getLatestBuilds method that returns latestBuilds
        getLatestBuilds: () => mappedBuilds,
        // Add asUrlParam method - must return base64 encoded JSON object
        asUrlParam: () => {
          // Get version from workflow or suite (handle both string and object formats)
          const workflowVersion =
            typeof w.version === 'object' && w.version
              ? (w.version as any).version
              : w.version;
          const suiteVersion =
            typeof suite.version === 'object' && suite.version
              ? (suite.version as any).version
              : suite.version;
          const version = suiteVersion || workflowVersion || '1.0';

          const urlData = {
            suite: suite.uuid,
            workflow: suite.workflow?.uuid || suite.workflow_uuid || w.uuid,
            version: version,
          };
          // Properly encode Unicode characters for base64
          const jsonStr = JSON.stringify(urlData);
          const bytes = new TextEncoder().encode(jsonStr);
          const base64 = btoa(String.fromCharCode(...bytes));
          return base64;
        },
        // Add engineIcon mapping
        engineIcon:
          suite.engine_icon ||
          suite.engineIcon ||
          (suite.engineType === 'planemo'
            ? '/assets/img/logo/engines/planemo.png'
            : null) ||
          null,
        // Add status properties for icon display
        status: aggregatedStatus,
        statusIcon: suiteStatusIcon,
        statusText: (aggregatedStatus || 'unknown').replace(/_/g, ' '),
        color: suiteColor,
        class: suiteClass,
        // Initialize showCopyMenu for copy functionality
        showCopyMenu: false,
      };

      this.logger.debug(`Mapped suite ${suite.uuid}:`, {
        hasLatest_builds: !!suite.latest_builds,
        latest_buildsCount: suite.latest_builds?.length || 0,
        hasLatestBuilds: !!mapped.latestBuilds,
        latestBuildsCount: mapped.latestBuilds?.length || 0,
        firstMappedBuild: mappedBuilds[0] || null,
      });

      return mapped;
    });

    this.logger.debug(`Suites computed: ${mappedSuites.length} suites mapped`);
    return mappedSuites;
  });

  // Loading state
  readonly isLoading = computed(() => {
    const uuid = this.workflowUuid();
    const version = this.workflowVersion();
    if (!uuid || !version) return false;

    const key = makeVersionKey(uuid, version);
    return this.store.loadingVersions()[key] || false;
  });

  // Loading progress status for progress bar
  readonly loadingWorkflowStatus = computed(() => {
    const workflowLoaded = !!this.workflow();
    const suitesLoaded = !!this.suites();
    const isLoading = this.isLoading();

    let completionPercentage = 0;
    if (isLoading) {
      // While loading, show progress based on what's loaded
      if (suitesLoaded) {
        completionPercentage = 100;
      } else if (workflowLoaded) {
        completionPercentage = 50;
      } else {
        completionPercentage = 25;
      }
    } else {
      // Not loading - either 0% or 100% based on data availability
      completionPercentage = suitesLoaded ? 100 : workflowLoaded ? 50 : 0;
    }

    return {
      completionPercentage,
      loaded: suitesLoaded ? 2 : workflowLoaded ? 1 : 0,
      total: 2,
    };
  });

  // Helper computed for template compatibility
  readonly workflowWithSuites = computed(() => {
    const w = this.workflow();
    const wRaw = this.workflowRaw();
    const s = this.suites();
    if (!w || !wRaw) return null;

    const suitesData = s || (wRaw as any).suites_stats;

    // Check if suitesData is already an AggregatedStatusStatsCollection with pre-calculated stats
    let all_passing, some_passing, all_failing, unknown;

    if (suitesData && Array.isArray(suitesData.all)) {
      // It's an AggregatedStatusStatsCollection, use existing properties
      all_passing = suitesData.all_passing || [];
      some_passing = suitesData.some_passing || [];
      all_failing = suitesData.all_failing || [];
      unknown = suitesData.unknown || suitesData.not_available || [];
    } else if (Array.isArray(suitesData)) {
      // It's a plain array, calculate stats
      all_passing = suitesData.filter(
        (suite: any) => suite.status === 'all_passing'
      );
      some_passing = suitesData.filter(
        (suite: any) => suite.status === 'some_passing'
      );
      all_failing = suitesData.filter(
        (suite: any) => suite.status === 'all_failing'
      );
      unknown = suitesData.filter(
        (suite: any) =>
          suite.status === 'unknown' || suite.status === 'not_available'
      );
    }

    // Add getStatsLength method to suites for template compatibility
    const suitesWithMethod = suitesData
      ? {
          all: suitesData.all || suitesData,
          all_passing,
          some_passing,
          all_failing,
          unknown,
          getStatsLength: (items: any[], filter: string) => {
            if (!items) return 0;
            if (!filter || filter === '______ALL_____') return items.length;
            return items.filter(
              (item) =>
                item.name?.toLowerCase().includes(filter.toLowerCase()) ||
                item.uuid?.toLowerCase().includes(filter.toLowerCase())
            ).length;
          },
        }
      : suitesData;

    return {
      ...w,
      suites: suitesWithMethod,
      version: { version: w.version },
    };
  });

  public selectedTestBuild: StatusStatsItem;
  public statusFilter = signal<string | null>(null);
  private _suiteNameFilter: string = '';
  public suiteSortingOrder: string = 'desc';

  private paramSubscription: Subscription;
  private queryParamsSubscription: Subscription;

  // initialize logger
  private logger: Logger = LoggerManager.create('WorkflowComponent');

  constructor(
    private cdr: ChangeDetectorRef,
    private route: ActivatedRoute,
    private router: Router,
    private location: Location,
    protected readonly viewport: ViewportScroller,
    @Inject(DOCUMENT) protected readonly document: Document,
    private inputDialog: InputDialogService
  ) {
    super(viewport, document);

    // Effect to react to workflow changes
    effect(() => {
      const w = this.workflow();
      if (w) {
        this.logger.debug('Workflow loaded from store', w);
        this.cdr.detectChanges();
      }
    });

    // Effect to react to loading state
    effect(() => {
      const loading = this.isLoading();
      this.logger.debug('Workflow loading state:', loading);
    });

    // Effect to select version when index becomes available
    effect(() => {
      const index = this.store.index();
      const uuid = this.workflowUuid();
      const version = this.workflowVersion();

      if (index.length > 0 && uuid && version) {
        this.logger.debug('Index loaded, selecting version...');
        this.store.selectVersion(uuid, version);
      }
    });

    // Effect to log when suites are loaded
    effect(() => {
      const s = this.suites();
      const w = this.workflow();
      const wRaw = this.workflowRaw();
      this.logger.debug('Workflow and suites state:', {
        workflowLoaded: !!w,
        suitesLoaded: !!s,
        suitesCount: s?.length || 0,
        hasSuitesStats: !!(wRaw as any)?.suites_stats,
      });
    });

    // Effect to detect loading timeout and show loading message
    effect(() => {
      const isLoading = this.isLoading();
      const hasError = this.loadingError();
      const hasStoreError = this.storeError();

      if (isLoading && !hasError && !hasStoreError && !this.loadingStartTime) {
        this.loadingStartTime = Date.now();
        this.showLoadingMessage.set(false);

        // Show loading message after 4 seconds
        setTimeout(() => {
          const stillLoading = this.isLoading();
          const noError = !this.loadingError() && !this.storeError();
          if (stillLoading && noError) {
            this.showLoadingMessage.set(true);
          }
        }, this.LOADING_MESSAGE_DELAY);

        // Check for timeout after 30 seconds
        setTimeout(() => {
          const workflowLoaded = this.workflow();
          const stillLoading = this.isLoading();

          if (!workflowLoaded && stillLoading) {
            this.loadingError.set(
              'Loading timeout. Please check your connection or login again.'
            );
            this.logger.error('Workflow loading timeout after 30 seconds');
          }
        }, this.LOADING_TIMEOUT);
      } else if (!isLoading && this.loadingStartTime) {
        this.loadingStartTime = null;
        this.showLoadingMessage.set(false);
      }
    });

    // Effect to show error dialog when store has an error
    effect(() => {
      const error = this.store.error();
      const errorCode = this.store.errorCode();

      if (error) {
        this.logger.error('Store error detected:', error, 'Code:', errorCode);

        const isAuthError = errorCode === 401;
        const confirmText = isAuthError ? 'Login' : 'Back to Dashboard';
        const cancelText = isAuthError ? 'Back to Dashboard' : 'Close';

        const errorTitle = isAuthError
          ? 'Session Expired'
          : 'Error Loading Workflow';
        const errorDescription = isAuthError
          ? 'Your session has expired or you are not logged in. Please login again to access this workflow.'
          : error;

        this.inputDialog.show({
          question: errorTitle,
          description: errorDescription,
          confirmText: confirmText,
          cancelText: cancelText,
          iconClass: isAuthError
            ? 'fas fa-user-clock'
            : 'fas fa-exclamation-triangle',
          enableCancel: true,
          onConfirm: () => {
            if (isAuthError) {
              this.router.navigateByUrl('/logout?callback=&next=/login');
            } else {
              this.router.navigate(['/dashboard']);
            }
            this.store.clearError();
          },
          onCancel: () => {
            if (isAuthError) {
              this.router.navigate(['/dashboard']);
            }
            this.store.clearError();
          },
        });
      }
    });
  }

  ngOnInit() {
    this.logger.debug('Created component Workflow');

    // Subscribe to route params to get uuid and version
    this.paramSubscription = this.route.params.subscribe((params) => {
      let uuid = params['uuid'];
      let version = params['version'];

      this.logger.debug('Route params (raw):', { uuid, version });

      // If uuid contains ':' (e.g., "abc123:latest"), split it
      if (uuid && uuid.includes(':')) {
        const parts = uuid.split(':');
        uuid = parts[0];
        version = parts[1] || version || 'latest';
        this.logger.debug('Parsed uuid with separator:', { uuid, version });
      }

      if (uuid) {
        // If version is not provided, fallback to 'latest'
        if (!version) {
          version = 'latest';
          this.logger.debug('Version not provided, using fallback:', version);
        }

        this.workflowUuid.set(uuid);
        this.workflowVersion.set(version);

        // Check if index is loaded
        const index = this.store.index();
        if (index.length === 0) {
          this.logger.debug('Index empty, loading workflows first...');
          // Load workflows and wait for them to complete
          this.store.reloadWorkflows();
        } else {
          // Index already loaded, select version immediately
          this.store.selectVersion(uuid, version);
        }
      }
    });

    // Subscribe to query params for status filter
    this.queryParamsSubscription = this.route.queryParams.subscribe(
      (params) => {
        this.logger.debug('Query params: ', params);
        if ('status' in params) {
          // Parse and normalize status filter
          let status: string = params['status'].toLowerCase();
          this.logger.debug('Status: ', status);
          for (let s in AggregatedTestStatusMap) {
            if (s === status || AggregatedTestStatusMap[s].includes(status)) {
              this.statusFilter.set(s);
            }
          }
        }
      }
    );
  }

  public set suiteNameFilter(value: string) {
    this._suiteNameFilter = value ? value.replace('SEARCH_KEY###', '') : '';
  }

  public get suiteNameFilter(): string {
    return this._suiteNameFilter;
  }

  public filterByStatus(status: string) {
    const w = this.workflow();
    if (!w) return;

    try {
      status = status == 'any' ? 'all' : status;
      if (status != this.statusFilter()) {
        this.statusFilter.set(status);
        this.suiteNameFilter = '';
      } else {
        this.statusFilter.set(null);
        // remove status param from query
        const queryParams = { ...this.route.snapshot.queryParams };
        delete queryParams.status;
        this.router.navigate([], { queryParams: queryParams });
      }
    } catch (e) {
      this.logger.debug(e);
    }
  }

  public selectTestBuild(testBuild: TestBuild) {
    this.logger.debug('Test Build selected', testBuild);
    if (testBuild.htmlLink) {
      window.open(testBuild.htmlLink as string, '_blank');
    }
  }

  ngOnDestroy() {
    // prevent memory leak when component destroyed
    if (this.paramSubscription) {
      this.paramSubscription.unsubscribe();
    }
    if (this.queryParamsSubscription) {
      this.queryParamsSubscription.unsubscribe();
    }
  }
}

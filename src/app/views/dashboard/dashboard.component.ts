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

import { Location, ViewportScroller } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  computed,
  effect,
  HostListener,
  signal,
  inject,
  NgZone,
  OnChanges,
  OnInit,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { Observable, Subject, Subscription } from 'rxjs';
import { BaseDataViewComponent } from 'src/app/components/base-data-view/base-data-view.component';
import { MouseClickHandler } from 'src/app/models/common.models';
import { TestBuild } from 'src/app/models/testBuild.models';
import { Workflow, WorkflowVersion } from 'src/app/models/_workflow.model';
import { FullWorkflowVersion } from 'src/app/services/workflow.model';
import { Logger, LoggerManager } from 'src/app/utils/logging';
import { AppService } from 'src/app/utils/services/app.service';
import { AppConfigService } from 'src/app/utils/services/config.service';
import { InputDialogService } from 'src/app/utils/services/input-dialog.service';
import { WorkflowUploaderService } from 'src/app/utils/services/workflow-uploader.service';
import { WorkflowsStore } from 'src/app/store/workflow.store';
import { environment } from 'src/environments/environment';

declare var $: any;

const minWidthForListLayout: number = 768;

@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
  standalone: false,
})
export class DashboardComponent
  extends BaseDataViewComponent
  implements OnInit, OnChanges, AfterViewInit {
  // initialize logger
  private logger: Logger = LoggerManager.create('DashboardComponent');

  // reference to the current subscriptions
  private internalParamsSubscription: Subscription;
  private queryParamsSubscription: Subscription;

  //
  private openUploader: boolean = false;

  readonly store = inject(WorkflowsStore);
  // private elementRef = inject(ElementRef);

  // Cache for selected workflow versions to prevent unnecessary re-rendering
  private workflowVersionCache = new Map<string, any>();

  @ViewChild('workflowsDataView')
  dataView: any;

  constructor(
    private location: Location,
    private cdref: ChangeDetectorRef,
    private appService: AppService,
    private toastService: ToastrService,
    private router: Router,
    private route: ActivatedRoute,
    private inputDialog: InputDialogService,
    private uploaderService: WorkflowUploaderService,
    protected ngZone: NgZone,
    protected readonly viewport: ViewportScroller,
    protected config: AppConfigService
  ) {
    super(viewport, document);
    this.logger.debug('DashboardComponent constructor called');

    // Subscribe to store changes and initialize dashboard
    this.initDashboard();

    // Effect to listen for workflows reload and refresh the view
    effect(() => {
      const reloadCount = this.store.workflowsReloaded();
      if (reloadCount > 0) {
        this.logger.debug(
          `Workflows reloaded (count: ${reloadCount}) - refreshing dashboard`
        );
        // Trigger change detection and refresh the view
        this.cdref.detectChanges();
      }
    });
  }

  ngOnInit() {
    this.logger.debug('Dashboard Created!!');
    // reset filters
    this._workflowNameFilter = '';
    // Initialize page size based on viewport
    this.initializePageSize();
    // Listen for window resize to adjust page size if needed
    window.addEventListener('resize', this.handleWindowResize.bind(this));
    // Reload page when the swipe-down event is detected
    document.addEventListener('swiped-down', (e: any) => {
      // this.refreshDashboard();
    });
    // Delete every existing toast on init
    this.toastService.clear();
  }

  // Handle window resize
  private handleWindowResize(): void {
    // Only auto-adjust if user hasn't manually changed page size
    if (this.currentPageSize === this.store.pageSize()) {
      const optimalSize = this.calculateOptimalPageSize();
      if (optimalSize !== this.currentPageSize) {
        this.logger.debug(
          `Auto-adjusting page size to ${optimalSize} due to window resize`
        );
        this.onPageSizeChange(optimalSize);
      }
    }
  }

  // Subscribe to store changes and initialize dashboard
  initDashboard(): void {
    this.logger.debug('Initializing dashboard...');
  }

  // Helper to append loading class to workflow
  appendLoadingWorkflowVersionClass(wf: WorkflowVersion): string {
    // return this.isLoadingWorkflowVersion(wf)() ? 'overlay dark' : '';
    return '';
  }

  // Track initial load
  private _initialLoadComplete: boolean = false;

  // Hide data view when loading
  _hideDataViewWhenLoading: boolean = false;
  hideDataViewWhenLoading(): boolean {
    // Hide on initial load to show spinner, then show data view once loading completes (even if empty)
    if (!this._initialLoadComplete) {
      if (
        this.allWorkflows()?.length > 0 ||
        this.paginatedWorkflows()?.length > 0 ||
        (!this.isLoading() && !this.isLoadingPaginatedWorkflows())
      ) {
        this._initialLoadComplete = true;
        return false;
      }
      // Still on initial load, hide data view
      return true;
    }
    // After initial load, only hide if explicitly requested
    return this._hideDataViewWhenLoading;
  }

  // Refresh the dashboard data
  refreshDashboard(): void {
    this.logger.debug('Refreshing dashboard...', this.dataView);
    this.store.refresh();
  }

  // Refresh a specific workflow version
  refreshWorkflow(wf: WorkflowVersion): void {
    this.logger.debug('Refreshing workflow version: ', wf);
    this.store.loadVersion(wf.workflow.uuid, wf.version, true);
  }

  /*******************************************************/
  /* Loading State Handlers */
  /*******************************************************/
  // Check if user is logged in
  readonly isUserLogged = computed(() => this.store.userId() !== null);

  // Check if in production mode
  readonly isProduction = computed(() => environment.production);

  // Check if any loading is in progress
  readonly isLoading = computed(
    () => this.store.loading() || this.store.isCurrentPageLoading()
  );

  // Check if workflows stats are loading
  readonly isLoadingWorkflowStats = this.store.globalStatsLoading;

  // Check if workflows are loading
  readonly isLoadingWorkflow = this.store.loading;

  // Check if workflows are loading
  readonly isLoadingWorkflows = this.store.loading;

  // Check if a specific workflow version is loading
  // Accepts either a WorkflowVersion object or uuid/version strings
  readonly isLoadingWorkflowVersion = (
    wf: WorkflowVersion | FullWorkflowVersion | string,
    version?: string
  ) =>
    computed(() => {
      let uuid: string;
      let ver: string;

      if (typeof wf === 'string') {
        // Called with uuid and version strings
        uuid = wf;
        ver = version || 'latest';
      } else {
        // Check for legacy WorkflowVersion model with workflow property
        const wfAny = wf as any;
        if (wfAny.workflow && wfAny.workflow.uuid) {
          uuid = wfAny.workflow.uuid;
          ver =
            typeof wfAny.version === 'string'
              ? wfAny.version
              : wfAny.version?.version || 'latest';
        } else if (wfAny.uuid) {
          // FullWorkflowVersion or WorkflowVersionDetails (new model)
          uuid = wfAny.uuid;
          ver =
            typeof wfAny.version === 'string'
              ? wfAny.version
              : version || 'latest';
        } else {
          return false;
        }
      }

      const key = `${uuid}::${ver}`;
      return this.store.loadingVersions()[key] || false;
    });

  // Check if user-subscribed workflows stats are loading
  readonly isLoadingUserSubscribedWorkflowsStats = this.store
    .globalStatsLoading;

  readonly loadingWorkflowVersionMap = this.store.loadingVersions;

  // Selector to get user-subscribed workflows stats
  readonly userSubscribedStats = computed(() => {
    const stats = this.store.statsSummary();
    return {
      all_passing: stats.workflows_by_status.all_passing,
      some_passing: stats.workflows_by_status.some_passing,
      all_failing: stats.workflows_by_status.all_failing,
      unknown: stats.workflows_by_status.not_available,
    };
  });

  /*******************************************************/
  /* Workflows Selectors */
  /*******************************************************/
  readonly allWorkflows = this.store.index;
  readonly ownedWorkflows = this.store.ownedWorkflows;
  readonly subscribedWorkflows = this.store.subscribedWorkflows;
  readonly publicWorkflows = this.store.publicWorkflows;
  readonly candidateWorkflows = this.store.candidateWorkflows;
  readonly workflowsStats = computed(() => {
    const stats = this.store.statsSummary();
    return {
      all_passing: stats.workflows_by_status.all_passing,
      some_passing: stats.workflows_by_status.some_passing,
      all_failing: stats.workflows_by_status.all_failing,
      unknown: stats.workflows_by_status.not_available,
    };
  });

  // Selettore principale per le statistiche da visualizzare
  readonly workflowsByStatus = computed(() => {
    // Lo store gestisce già la logica di quale stats restituire
    // in base a browseMode e userId tramite statsSummary
    return this.workflowsStats();
  });
  readonly selectedWorkflowVersion = (uuid: string, version?: any | string) => {
    const selectedVersions = this.store.selectedVersions();
    const versions = this.store.versions();
    const index = this.store.index();

    // this.logger.debug('Selecting workflow version for:', { uuid, version });

    // Extract version string from object if needed
    let versionStr: string;
    if (typeof version === 'string') {
      versionStr = version;
    } else if (version && typeof version === 'object') {
      versionStr = version.version || version.toString();
    } else {
      versionStr = selectedVersions[uuid] || 'latest';
    }

    const selectedVersion = versionStr;
    const key = `${uuid}::${selectedVersion}`;

    this.logger.debug('Selected version key:', key);

    // Try to get from cache first
    const cached = versions[key];
    if (cached) {
      this.logger.debug('Found cached version:', cached);
      const data: any = cached.data;
      // Ensure all required properties for template compatibility
      try {
        // Extract status from the status object (which now contains aggregate_test_status)
        const statusValue =
          data.aggregatedStatus ||
          (data.status && typeof data.status === 'object'
            ? data.status.aggregate_test_status
            : data.status) ||
          'unknown';
        this.logger.debug('Extracted status value:', statusValue);

        // Get the workflow from index to have updated subscriptions
        const workflowFromIndex = index.find((w) => w.uuid === uuid);
        const wf_data = {
          ...data,
          workflow: data.workflow || workflowFromIndex,
          // Always use subscriptions from index to ensure they're up-to-date
          subscriptions:
            workflowFromIndex?.subscriptions || data.subscriptions || [],
          type: data.type || 'unknown',
          typeIcon: data.typeIcon ?? null,
          typeIconSize: data.typeIconSize || 32,
          statusText: data.statusText || '',
          statusIcon: data.statusIcon || '',
          class: data.class || '',
          originLink: data.originLink || '',
          submitter: data.submitter || null,
          authors: data.authors || [],
          registries: data.registries || [],
          suites_stats: data.suites_stats || { all: [] },
          latestBuilds: data.latestBuilds || [],
          asUrlParam: data.asUrlParam || (() => `${uuid}:${selectedVersion}`),
          getRegistryLink: data.getRegistryLink || (() => ''),
          getLatestBuilds: data.getLatestBuilds || (() => []),
          editingMode: data.editingMode || false,
          editSubscription: data.editSubscription || false,
          created: data.created || data.meta?.created || null,
          modified: data.modified || data.meta?.modified || null,
        };
        this.logger.debug('Constructed workflow version data:', wf_data);
        return wf_data;
      } catch (error) {
        this.logger.error('Error constructing workflow version:', error);
        return null;
      }
    }

    this.logger.debug('No cached version found for key:', key, versions);

    // Fallback to index data
    const workflow: any = index.find((w) => w.uuid === uuid);
    this.logger.debug('Workflow from index:', workflow);
    if (workflow) {
      return {
        uuid: workflow.uuid,
        name: workflow.name,
        version: { version: selectedVersion },
        public: workflow.public || false,
        subscriptions: workflow.subscriptions || [],
        created: workflow.created || workflow.meta?.created || null,
        modified: workflow.modified || workflow.meta?.modified || null,
        asUrlParam: () => `${workflow.uuid}:${selectedVersion}`,
        getLatestBuilds: () => [],
        editingMode: false,
        editSubscription: false,
      } as any;
    }

    // Return a placeholder object instead of null to prevent template errors
    return {
      uuid: uuid,
      name: 'Loading...',
      version: { version: selectedVersion },
      public: false,
      subscriptions: [],
      workflow: { uuid, name: 'Loading...', versions: [] },
      type: 'unknown',
      typeIcon: null,
      typeIconSize: 32,
      statusText: 'Loading...',
      statusIcon: 'fas fa-sync-alt',
      class: 'loading',
      originLink: '',
      submitter: null,
      authors: [],
      registries: [],
      created: '',
      modified: '',
      suites: { all: [] },
      asUrlParam: () => `${uuid}:${selectedVersion}`,
      getRegistryLink: () => '',
      getLatestBuilds: () => [],
      editingMode: false,
      editSubscription: false,
    } as any;
  };

  // Helper methods for status mapping
  readonly workflowsByStatusX = () => {
    return !this.isUserLogged() ? 'workflowsStats' : 'userSubscribedStats';
  };

  /*******************************************************/
  /* Pagination Handling */
  /*******************************************************/

  readonly isInitializing = computed(
    () => this.store.loading() && this.store.index().length === 0
  );

  // Pagination parameters
  readonly itemsPerPage = this.store.pageSize;
  readonly itemsPerPageOptions: number[] = [5, 10, 20, 50, 100];
  readonly currentPage = this.store.page;
  readonly totalPages = this.store.totalPages;

  // Page size selector
  readonly pageSizeOptions = this.itemsPerPageOptions;
  currentPageSize = this.store.pageSize();

  // Calculate optimal page size based on viewport
  private calculateOptimalPageSize(): number {
    const height = window.innerHeight;
    const width = window.innerWidth;

    // Estimate workflow card/item height (approx 200px for list view, 300px for grid)
    const estimatedItemHeight = width < 768 ? 250 : 200; // Mobile vs desktop
    const headerHeight = 200; // Header + filters + padding
    const availableHeight = height - headerHeight;

    // Calculate how many items fit, with some buffer
    const itemsThatFit = Math.floor(availableHeight / estimatedItemHeight);

    // Round to nearest option, default to 10 if calculation is off
    const options = this.itemsPerPageOptions;
    const optimal = options.reduce((prev, curr) =>
      Math.abs(curr - itemsThatFit) < Math.abs(prev - itemsThatFit)
        ? curr
        : prev
    );

    this.logger.debug(
      `Calculated optimal page size: ${optimal} (viewport: ${width}x${height}, items fit: ${itemsThatFit})`
    );
    return optimal;
  }

  // Initialize page size based on screen
  initializePageSize(): void {
    const optimalSize = this.calculateOptimalPageSize();
    const currentSize = this.store.pageSize();

    // Always update currentPageSize to ensure selector is initialized correctly
    this.currentPageSize = optimalSize;

    if (optimalSize !== currentSize) {
      this.logger.debug(`Setting initial page size to ${optimalSize}`);
      this.store.setPageSize(optimalSize);
    }
  }

  // Handle page size change from user
  onPageSizeChange(newSize: number): void {
    this.logger.debug(`User changed page size to: ${newSize}`);
    this.currentPageSize = newSize;
    this.store.setPageSize(newSize);
  }

  // Loading state for paginated workflows
  readonly isLoadingPaginatedWorkflows = this.store.isCurrentPageLoading;
  readonly isLoadedWorkflowsPage = computed(
    () => !this.store.isCurrentPageLoading() && this.store.vm().length > 0
  );
  readonly loadingWorkflowsStatus = computed(() => {
    const currentPage = this.store.page();
    const pageSize = this.store.pageSize();
    const totalItems = this.totalPaginatedWorkflows();
    const currentItems = this.store.vm().length;

    // Calculate expected items for current page
    const totalPages = this.store.totalPages();
    const isLastPage = currentPage >= totalPages - 1;
    const expectedItems = isLastPage
      ? totalItems - currentPage * pageSize
      : pageSize;

    const completionPercentage =
      expectedItems > 0 ? (currentItems / expectedItems) * 100 : 0;

    return {
      completionPercentage: Math.min(completionPercentage, 100),
      loaded: currentItems,
      total: expectedItems,
    };
  });

  // Paginated workflows selector
  readonly paginatedWorkflows = this.store.vm;
  readonly totalPaginatedWorkflows = computed(
    () => this.store.filteredWorkflowIds().length
  );

  // Event handlers for pagination controls
  nextPage(event: any) {
    const currentPage = this.store.page();
    const totalPages = this.store.totalPages();
    if (currentPage < totalPages - 1) {
      this.store.setPage(currentPage + 1);
    }
  }

  previousPage(event: any) {
    const currentPage = this.store.page();
    if (currentPage > 0) {
      this.store.setPage(currentPage - 1);
    }
  }

  goToPage(event: any) {
    // Calculate page number and size
    const page = (event.first ?? 0) / (event.rows ?? 10);
    const size = event.rows ?? 10;
    this.logger.debug(`Loading data: page=${page}, size=${size}`);
    if (page < 0 || page >= this.totalPages()) {
      this.logger.debug(`Requested page ${page} is out of bounds`);
    } else {
      this.store.setPage(page);
    }
    if (size !== this.store.pageSize()) {
      this.store.setPageSize(size);
    }
  }

  // Store the full workflow list used for pagination
  workflowsForPagination: Workflow[] = [];

  // Subject for paginated workflows updates
  private subjectPaginatedWorkflows: Subject<WorkflowVersion[]> = new Subject<
    WorkflowVersion[]
  >();
  paginatedWorkflows$: Observable<
    WorkflowVersion[]
  > = this.subjectPaginatedWorkflows.asObservable();

  /********************************************************/
  /* SortChange Event Handler */
  /********************************************************/
  public workflowSortingOrder: string = 'desc';

  // Sort configuration
  sortField: string = 'modified';
  sortOrder: number = 1;
  sortKey: string = 'modified';
  sortCriterion: { field: string; order: number } = {
    field: 'modified',
    order: 1,
  };
  sortOptions = [
    {
      label: 'name',
      value: { field: 'name', order: 1 },
      iconClass: 'fas fa-sort-amount-up-alt',
      description: 'Name (A-Z)',
    },
    {
      label: 'name',
      value: { field: 'name', order: -1 },
      iconClass: 'fas fa-sort-amount-down-alt',
      description: 'Name (Z-A)',
    },
    {
      label: 'creation time',
      value: { field: 'created', order: 1 },
      iconClass: 'fas fa-sort-amount-up-alt',
      description: 'Creation (oldest first)',
    },
    {
      label: 'creation time',
      value: { field: 'created', order: -1 },
      iconClass: 'fas fa-sort-amount-down-alt',
      description: 'Creation (newest first)',
    },
    {
      label: 'modification time',
      value: { field: 'modified', order: 1 },
      iconClass: 'fas fa-sort-amount-up-alt',
      description: 'Modified (oldest first)',
    },
    {
      label: 'modification time',
      value: { field: 'modified', order: -1 },
      iconClass: 'fas fa-sort-amount-down-alt',
      description: 'Modified (newest first)',
    },
  ];

  onSortChangeEvent(event: any) {
    return this.onSortChange(event.value);
  }

  onSortChange(criterion: { field: string; order: number }) {
    this.sortCriterion = criterion;
    this.sortField = criterion.field;
    this.sortOrder = criterion.order;
    this.logger.debug('Update sort criterion', criterion);
    this.store.setSortCriterion(
      this.sortField as 'name' | 'created' | 'modified',
      this.sortOrder === 1 ? 'asc' : 'desc'
    );
  }

  getCriterionDescription() {
    const criterion = this.sortOptions.find(
      (c) => c.value === this.sortCriterion
    );
    return criterion?.description;
  }

  /********************************************************/
  /* Filtering and Searching */
  /********************************************************/
  // Status filter
  public statusFilter: string | null;
  // Workflow name filter
  public _workflowNameFilter: string = '';

  public get workflowNameFilter(): string {
    return this._workflowNameFilter;
  }

  public set workflowNameFilter(value: string) {
    this._workflowNameFilter = value ? value.replace('SEARCH_KEY###', '') : '';
    this.logger.debug(
      'Workflow name filter updated: ',
      this._workflowNameFilter,
      value
    );
    this.editModeEnabled.set(false);

    if (
      this._workflowNameFilter &&
      this._workflowNameFilter.indexOf('ALL') >= 0
    ) {
      this.store.setNameFilter('');
    } else {
      this.store.setNameFilter(this._workflowNameFilter);
    }
  }

  public isFilteringEnabled(): boolean {
    return (
      this.workflowNameFilter &&
      this.workflowNameFilter.length > 0 &&
      this.workflowNameFilter !== 'SEARCH_KEY###' &&
      this.workflowNameFilter !== '______ALL_____'
    );
  }

  public filterByStatus(status: string, asToggle: boolean = true) {
    try {
      status = status == 'any' ? 'all' : status;
      if (status != this.statusFilter || !asToggle) {
        this.statusFilter = status;
        this.store.setStatusFilter(status as any);
      } else {
        this.statusFilter = null;
        this.store.setStatusFilter(undefined);
        // TODO: Do we need to remove the status query param from the URL?
        const queryParams = { ...this.route.snapshot.queryParams };
        delete queryParams.status;
        this.router.navigate([], { queryParams: queryParams });
      }
    } catch (e) {
      this.logger.debug(e);
    }
  }

  /********************************************************/
  /* Browse Mode Handling */
  /********************************************************/

  isBrowseModeEnabled = computed(() => this.store.browseModeEnabled());

  public get browseButtonEnabled(): boolean {
    return this.store.browseModeEnabled();
  }

  public set browseButtonEnabled(enable: boolean) {
    if (enable) {
      this.store.enableBrowseMode();
    } else {
      this._workflowNameFilter = '';
      this.store.setNameFilter('');
      this.store.disableBrowseMode();
    }
  }

  /*******************************************************
   * Edit Mode Handling
   *******************************************************/
  public editModeEnabled = signal<boolean>(false);

  public editModeToggle() {
    const currentValue = this.editModeEnabled();
    this.editModeEnabled.set(!currentValue);
    this.logger.debug('Edit mode enabled: ' + this.editModeEnabled());
  }

  public isEditingWorkflow(w: WorkflowVersion): boolean {
    // Guard clause: check if workflow exists
    if (!w || !w.workflow || !w.workflow.uuid) {
      return false;
    }
    // A workflow is in editing mode if:
    // 1. Global edit mode is enabled AND workflow is editable, OR
    // 2. This specific workflow is marked as editing in the store
    const isInStore = this.isWorkflowInEditingMode(w.workflow.uuid);
    const editModeEnabled = this.editModeEnabled();
    const isEditable = this.isEditable(w);
    return isInStore || (editModeEnabled && isEditable);
  }

  public isEditable(w: WorkflowVersion): boolean {
    // Guard clause: check if workflow exists
    if (!w || !w.workflow) {
      return false;
    }
    // A workflow is editable ONLY if the current user is the submitter
    const userId = this.store.userId();
    if (!userId) return false;

    // Check if user is the submitter of this workflow
    // Note: submitter is in the workflow version, not in the base workflow
    const submitterId = (w as any).submitter?.id;
    const isSubmitter = submitterId === userId;

    // Only the submitter can edit name and visibility
    return isSubmitter;
  }

  public canSubscribe(w: WorkflowVersion): boolean {
    // Guard clause: check if workflow exists
    if (!w || !w.workflow) {
      return false;
    }
    // Subscribe/unsubscribe available for all workflows if user is logged in
    return this.isUserLogged();
  }

  /*******************************************************
   * Search Mode Handling
   *******************************************************/
  isSearchModeEnabled = computed(() => this.store.nameFilter().length > 0);

  /*******************************************************/
  /* Workflow Edit Mode Handlers */
  /*******************************************************/
  private clickHandler: MouseClickHandler = new MouseClickHandler();

  // Check if a specific workflow is in editing mode using the store
  public isWorkflowInEditingMode(uuid: string): boolean {
    return this.store.editingWorkflows()[uuid] || false;
  }

  public enableWorkflowEditMode(w: WorkflowVersion) {
    this.clickHandler.doubleClick(() => {
      if (this.isUserLogged() && this.isEditable(w)) {
        this.store.startEditing(w.workflow.uuid);
      }
    });
  }

  public disableWorkflowEditMode(w: WorkflowVersion) {
    if (this.isUserLogged()) {
      this.store.stopEditing(w.workflow.uuid);
    }
  }

  /*******************************************************/
  /* Workflow/Workflow Version Handlers */
  /*******************************************************/

  // Check if there are workflows to show
  public notEmptyWorkflowsList(): boolean {
    return this.store.filteredWorkflowIds().length > 0;
  }

  // Check if there are no workflows to show
  public isEmptyWorkflowsList(): boolean {
    return this.store.filteredWorkflowIds().length === 0;
  }

  // Open the workflow version uploader dialog
  public openWorkflowVersionUploader(workflow: Workflow) {
    this.uploaderService.show({
      iconImage: '/assets/icons/branch-add-eosc-green.png',
      title: 'Register new version of <br><b>"' + workflow.name + '"</b>',
      workflowUUID: workflow.uuid,
      workflowName: workflow.name,
    });
  }

  public updateSelectedVersion(workflow_version: WorkflowVersion) {
    this.logger.debug('Updated workflow version', workflow_version);
  }

  public deleteWorkflowVersion(w: WorkflowVersion) {
    this.logger.debug('Deleting workflow version....', w);
    this.inputDialog.show({
      iconImage: '/assets/icons/branch-delete-eosc-green.png',
      iconImageSize: '160',
      description:
        'Delete version <b>"' +
        w.version['version'] +
        '"</b><br/> of workflow <b>' +
        w.name +
        '</b>?',
      onConfirm: () => {
        this.store.unregisterWorkflowVersion(
          w.workflow.uuid,
          w.version['version']
        );
        this.toastService.success(
          '',
          `${w.name} (ver. ${w.version['version']}) deleted`,
          { timeOut: 5000 }
        );
      },
    });
  }

  public deleteWorkflow(w: Workflow) {
    this.logger.debug('Deleting workflow ....', w);
    this.inputDialog.show({
      iconClass: 'fas fa-trash-alt',
      description: 'Delete workflow <b>' + w.name + '</b>?',
      onConfirm: () => {
        this.store.unregisterWorkflow(w.uuid);
        this.toastService.success('', `${w.name} (${w.uuid}) deleted`, {
          timeOut: 5000,
        });
      },
    });
  }

  public subscribeWorkflow(w: WorkflowVersion) {
    this.logger.debug('Subscribing to workflow: ', w);
    this.store.subscribeToWorkflow(w.workflow.uuid);
  }

  public unsubscribeWorkflow(w: WorkflowVersion) {
    this.logger.debug('Unsubscribing from workflow: ', w);
    this.store.unsubscribeFromWorkflow(w.workflow.uuid);
  }

  // Store original workflow names for restore functionality
  private originalWorkflowNames: Map<string, string> = new Map();

  public storeOriginalName(w: WorkflowVersion) {
    this.originalWorkflowNames.set(w.workflow.uuid, w.name);
  }

  public getOriginalName(uuid: string): string | undefined {
    return this.originalWorkflowNames.get(uuid);
  }

  public updateWorkflowName(w: WorkflowVersion, newName?: string) {
    this.logger.debug('Updating workflow name', w, newName);
    // Use the passed newName if available, otherwise use w.name
    const nameToUpdate = newName !== undefined ? newName : w.name;
    this.store.updateWorkflowField(w.workflow.uuid, 'name', nameToUpdate);
    this.store.saveWorkflow(w.workflow.uuid);
    this.toastService.success(
      `Workflow ${w.uuid} (ver. ${w.version['version']}) updated!`,
      '',
      {
        timeOut: 2500,
      }
    );
    this.store.stopEditing(w.workflow.uuid);
    // Clear the stored original name after successful update
    this.originalWorkflowNames.delete(w.workflow.uuid);
  }

  public restoreWorkflowName(w: WorkflowVersion) {
    const originalName = this.originalWorkflowNames.get(w.workflow.uuid);
    if (originalName) {
      w.name = originalName;
    }
    this.store.stopEditing(w.workflow.uuid);
    this.originalWorkflowNames.delete(w.workflow.uuid);
  }

  public onWorkflowNameBlur(w: WorkflowVersion, newName?: string) {
    const originalName = this.originalWorkflowNames.get(w.workflow.uuid);
    const nameToCheck = newName !== undefined ? newName : w.name;
    // Auto-save when user clicks outside the input (if name changed)
    if (originalName && nameToCheck !== originalName) {
      this.updateWorkflowName(w, nameToCheck);
    } else {
      this.store.stopEditing(w.workflow.uuid);
      this.originalWorkflowNames.delete(w.workflow.uuid);
    }
  }

  public changeVisibility(w: WorkflowVersion) {
    this.inputDialog.show({
      iconClass: !w.public
        ? 'fas fa-lg fa-globe-americas'
        : 'fas fa-lg fa-user-lock',
      description:
        'Change visibility to <b>' +
        (!w.public ? 'public' : 'private') +
        '</b>?',
      confirmText: 'Confirm',
      onConfirm: () => {
        const newVisibility = !w.public;
        this.store.updateWorkflowField(
          w.workflow.uuid,
          'public',
          newVisibility
        );
        this.store.saveWorkflow(w.workflow.uuid);
        // Removed Bootstrap tooltip calls - using PrimeNG pTooltip instead
        this.toastService.success('Workflow visibility updated!', '', {
          timeOut: 2500,
        });
      },
    });
  }

  public selectWorkflowVersion(version: any) {
    this.logger.debug('Selected workflow version:', version);
    alert('Selected workflow version: ' + JSON.stringify(version));
  }

  /*******************************************************/
  /* Utility Methods */
  /*******************************************************/
  public getWorkflowVisibilityTitle(w: WorkflowVersion) {
    return (
      "<span class='text-xs'><i class='fas fa-question-circle mx-1'></i>" +
      (w.public ? 'public' : 'private') +
      ' workflow</span>'
    );
  }

  public showWorkflowDetails(w: WorkflowVersion) {
    this.clickHandler.click(() => {
      this.router.navigate([
        '/workflow',
        { uuid: w.uuid, version: w.version['version'] },
      ]);
    });
  }

  public getStatsLength(): number {
    // Use the store's filtered count instead of manual filtering
    return this.store.filteredWorkflowIds().length;
  }

  /*******************************************************/
  /* Navigation Helpers */
  /*******************************************************/
  public goToFirstPage() {
    $('.p-paginator-first').click();
  }

  public openWorkflowUploader() {
    this.uploaderService.show({
      title: 'Register Workflow',
      iconClass: 'fas fa-cogs',
      iconClassSize: 'fa-7x',
      iconImage: null,
    });
  }

  public selectTestBuild(testBuild: TestBuild) {
    this.logger.debug('Test Build selected', testBuild);
    // Calculate htmlLink using TestBuild.getHtmlLink since builds from dashboard are plain objects
    const htmlLink = TestBuild.getHtmlLink(testBuild);
    if (htmlLink) {
      window.open(htmlLink as string, '_blank');
    }
  }

  /*********************************************************/
  /* Tooltip Settings */
  /*********************************************************/
  tooltipShowDelay = 1500;

  /********************************************************/
  /* Layout Handling */
  /*********************************************************/

  private enableAutoLayoutSwitch: boolean = false;
  get currentLayout(): string {
    return this.dataView?.layout;
  }

  private updateLayout(): void {
    if (this.enableAutoLayoutSwitch) {
      if (this.dataView) {
        this.dataView.layout = this.isSmallScreen ? 'grid' : 'list';
        this.cdref.detectChanges();
      }
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    // $('[data-toggle="tooltip"]', function () {
    //   $(this).tooltip('hide');
    // });
  }

  public onChangeLayout(event: any) {
    // this.editModeEnabled = false;
    // this.workflows?.forEach((w) => {
    //   w['editMode'] = false;
    //   w['editSubscription'] = false;
    // });
  }

  /********************************************************/
  /* Window Resize Event Handler */
  /********************************************************/
  get isSmallScreen(): boolean {
    return window.matchMedia('(max-width: 576px)').matches;
  }

  get windowWidth(): number {
    return window.innerWidth;
  }

  ngAfterViewChecked() {
    // alert("After view checked")
    this.checkWindowSize();
  }

  ngAfterViewInit(): void {
    // $('[data-toggle="tooltip"]', function () {
    //   $(this).tooltip('hide');
    // });

    const mediaQuery = window.matchMedia('(max-width: 576px)');
    mediaQuery.addEventListener('change', (e) => {
      this.updateLayout();
    });

    this.updateLayout();
  }

  @HostListener('window:resize', ['$event'])
  onResize(event) {
    if (this.enableAutoLayoutSwitch) {
      this.logger.debug('Resize', event.target.innerWidth);
      if (event.target.innerWidth < minWidthForListLayout) {
        this.dataView.layout = 'grid';
        this.cdref.detectChanges();
      }
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const clickedBadge = target.closest('.item-detail');

    if (!clickedBadge) {
      // Clicked outside any badge, close all expanded
      this.closeAllBadges();
    }
  }

  private checkWindowSize() {
    if (this.enableAutoLayoutSwitch) {
      if (this.dataView && window.innerWidth < minWidthForListLayout) {
        this.dataView.layout = 'grid';
      }
    }
  }

  public get layout(): string {
    return this.dataView?.layout ?? 'list';
  }

  ngOnDestroy() {
    // prevent memory leak when component destroyed
    if (this.internalParamsSubscription)
      this.internalParamsSubscription.unsubscribe();
    if (this.queryParamsSubscription)
      this.queryParamsSubscription.unsubscribe();

    // Clean up window resize listener
    window.removeEventListener('resize', this.handleWindowResize.bind(this));

    this.logger.debug('Destroying dashboard component');
  }

  /**
   * TrackBy function for p-dataView to optimize rendering performance.
   * Prevents unnecessary re-rendering of items that haven't changed.
   */
  trackByWorkflowId(index: number, item: any): string {
    // Create a unique key based on workflow UUID and version
    const uuid = item?.uuid || item?.workflow?.uuid || index;
    const version = item?.version || item?.version?.version || 'latest';
    const name = item?.name || '';
    const isEditing = item?.editingMode ? '1' : '0';
    // Include name and editing state to trigger re-render when these change
    return `${uuid}::${version}::${name}::${isEditing}`;
  }

  // Track expanded badges
  private expandedBadges = new Set<string>();

  /**
   * Toggle badge expansion to show full content and copy to clipboard
   */
  toggleBadgeExpansion(
    event: MouseEvent,
    badgeId: string,
    content?: string
  ): void {
    event.stopPropagation();

    const badge = event.currentTarget as HTMLElement;

    // Extract content to copy if not provided
    let contentToCopy = content;
    if (!contentToCopy) {
      // Try to get content from the badge's cut-text or badge-content element
      const contentElement =
        badge.querySelector('.cut-text') ||
        badge.querySelector('.badge-content');
      if (contentElement) {
        // Get text content without HTML tags
        contentToCopy = contentElement.textContent?.trim() || '';
      }
    }

    // Copy to clipboard
    if (contentToCopy) {
      navigator.clipboard
        .writeText(contentToCopy)
        .then(() => {
          // Extract badge type from badgeId (e.g., "uuid-123" -> "UUID")
          const badgeType = badgeId
            .split('-')
            .slice(0, -1)
            .join('-')
            .toUpperCase();
          this.toastService.success(
            `Copied to clipboard: ${contentToCopy}`,
            '',
            {
              timeOut: 2000,
              positionClass: 'toast-bottom-right',
            }
          );
        })
        .catch((err) => {
          this.logger.error('Failed to copy to clipboard:', err);
        });
    }

    if (this.expandedBadges.has(badgeId)) {
      this.expandedBadges.delete(badgeId);
      badge.classList.remove('expanded');
    } else {
      // Close any other expanded badges
      this.expandedBadges.forEach((id) => {
        const otherBadge = document.querySelector(
          `[data-badge-id="${id}"]`
        ) as HTMLElement;
        if (otherBadge) {
          otherBadge.classList.remove('expanded');
        }
      });
      this.expandedBadges.clear();

      // Expand this badge
      this.expandedBadges.add(badgeId);
      badge.classList.add('expanded');
    }
  }

  /**
   * Close all expanded badges when clicking outside
   */
  closeAllBadges(): void {
    this.expandedBadges.forEach((id) => {
      const badge = document.querySelector(
        `[data-badge-id="${id}"]`
      ) as HTMLElement;
      if (badge) {
        badge.classList.remove('expanded');
      }
    });
    this.expandedBadges.clear();
  }

  /**
   * Decode URL-encoded string
   */
  decodeEncodedString(str: string): string {
    if (!str) return str;
    try {
      return decodeURIComponent(str);
    } catch (e) {
      // If decoding fails, return original string
      return str;
    }
  }

  /**
   * Get authors as comma-separated string
   */
  getAuthorsString(authors: any[]): string {
    return authors.map((a) => this.decodeEncodedString(a.name)).join(', ');
  }

  /**
   * Truncate URL to max 60 characters for display
   * Shows first 30 chars + ... + last 20 chars
   */
  truncateUrl(url: string, maxLength: number = 60): string {
    if (!url || url.length <= maxLength) {
      return url;
    }
    const start = url.substring(0, 30);
    const end = url.substring(url.length - 20);
    return `${start}...${end}`;
  }
}

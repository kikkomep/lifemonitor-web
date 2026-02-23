import { HttpClient } from '@angular/common/http';
import {
  computed,
  effect,
  Injectable,
  signal,
  WritableSignal,
} from '@angular/core';
import { QueryParams } from 'src/app/models/query.model';
import {
  AggregatedStatusStatsCollection,
  InstanceStats,
  Status,
} from 'src/app/models/stats.model';
import { Suite } from 'src/app/models/suite.models';
import { TestBuild } from 'src/app/models/testBuild.models';
import { TestInstance } from 'src/app/models/testInstance.models';
import {
  Workflow,
  WorkflowRegistrationStatus,
  WorkflowsLoadingStatus,
  WorkflowSubscription,
  WorkflowVersion,
} from 'src/app/models/_workflow.model';
import { Logger, LoggerManager } from '../logging';
import { BaseQueryStore } from './base.store';
import { AppConfigService } from './config.service';
import { SseService } from './sse.service';
import { UserContextService } from './userctx.service';
import { ApiService } from './api.service';
import {
  LocalWorkflowROCrateDTO,
  RegistryWorkflowROCrateDTO,
  RemoteWorkflowROCrateDTO,
} from 'src/app/models/dto/register-workflow.dto';
import { Job } from 'src/app/models/job.model';
import { AuthService } from './auth.service';
import { response } from 'express';

@Injectable({
  providedIn: 'root',
})
export class WorkflowStore extends BaseQueryStore<Workflow> {
  // initialize logger
  protected logger: Logger = LoggerManager.create('WorkflowStore');

  // SSE connection parameters
  private ssdKey = 'workflow-sse';
  private maxRetries = 10;
  private initialBackoffMs = 1000;

  // Additional signals
  private reloading = signal<boolean>(false);
  private loadedWorkflows = signal<boolean>(false);
  private loadingWorkflows = signal<Map<string, boolean>>(new Map());

  private _createdWorkflowVersion = signal<WorkflowVersion | null>(null);
  private _updatedWorkflowVersion = signal<WorkflowVersion | null>(null);
  private _deletedWorkflowVersion = signal<WorkflowVersion | null>(null);

  // Signal to track loading state of individual workflows and versions
  private loadedWorkflowsVersions: WritableSignal<
    Map<string, boolean>
  > = signal(new Map());

  // Signal to track the status of workflow registrations
  public workflowRegistrationStatus = signal<
    Map<string, WorkflowRegistrationStatus>
  >(new Map());

  // Signal to notify components that workflows have been reloaded
  private _workflowsReloaded = signal<number>(0);
  readonly workflowsReloaded = computed(() => this._workflowsReloaded());

  /***********************************************************************/
  /* Selectors for Registration Status */
  /***********************************************************************/

  readonly isRegisteringWorkflow = (uuid: string, version: string) => {
    const key = this.makeWorkflowKey(uuid, version);
    return computed(() => {
      const status = this.workflowRegistrationStatus().get(key);
      return status
        ? status.status !== WorkflowRegistrationStatus.COMPLETED
        : false;
    });
  };

  /***********************************************************************/
  /* Loading State Selectors */
  /***********************************************************************/
  // Selector to check if the store is reloading
  readonly isReloading = () => this.reloading();

  // Selector to check if all workflows are loaded (not versions, only the list of workflows)
  readonly areWorkflowsLoaded = () => this.loadedWorkflows();

  readonly reloadedWorkflows = computed(() => {
    const reloaded: Workflow[] = [];
    this.allWorkflows().forEach((wf) => {
      const versions = wf.versions || [];
      const allVersionsLoaded = versions.every((v) =>
        this.isLoadedWorkflowVersion(wf.uuid, v.version['version'])()
      );
      if (allVersionsLoaded) {
        reloaded.push(wf);
      }
    });
    return reloaded;
  });

  // Selector to check if any workflow is loading
  readonly isLoadingWorkflows = computed(() => this.isLoading());

  readonly loadingWorkflowsStatus = computed(() => {
    // const totalWorkflows = this.getWorkflowsPage();
    // this.logger.debug('Calculating loading workflows status:', {
    //   totalWorkflows,
    // });
    const workflowsPage = this.getWorkflowsPage(this._currentPage());

    const workflowLoadingStatus = new WorkflowsLoadingStatus(
      workflowsPage.length
    );
    workflowsPage.forEach((wf) => {
      workflowLoadingStatus.setLoaded({ uuid: wf.uuid, version: wf.version });
    });
    // this.workflows
    return workflowLoadingStatus;
  });

  // Selector to check if a specific workflow is loading
  readonly isLoadingWorkflow = (uuid: string) => {
    return computed(
      () =>
        this.isLoading() ||
        !this.data().some((w) => w.uuid === uuid) ||
        this.loadingWorkflows().get(this.makeWorkflowKey(uuid))
    );
  };

  public loadingWorkflowsMap = computed(() => {
    return this.loadingWorkflows();
  });

  public loadedWorkflowsVersionsMap = computed(() => {
    return this.loadedWorkflowsVersions();
  });

  // Helper to check if a specific workflow version is loading
  readonly _isLoadingWorkflowVersion = (uuid: string, version: string) => {
    return (
      // this.isLoading() ||
      !this.data().some((w) => w.uuid === uuid) ||
      this.loadingWorkflows().get(this.makeWorkflowKey(uuid, version))
    );
  };

  // Check if a specific workflow version is loading
  readonly isLoadingWorkflowVersion = (
    versionOrUuid: WorkflowVersion | string,
    version?: string
  ) => {
    return computed(() => {
      if (typeof versionOrUuid === 'string') {
        // Called with uuid and version parameters
        return this._isLoadingWorkflowVersion(versionOrUuid, version!);
      } else {
        // Called with WorkflowVersion object
        return this._isLoadingWorkflowVersion(
          versionOrUuid.uuid,
          versionOrUuid.version
        );
      }
    });
  };

  // Selector to check if a specific workflow version is loaded
  readonly isLoadedWorkflowVersion = (uuid: string, version: string) => {
    return computed(() => {
      const key = this.makeWorkflowKey(uuid, version);
      return this.loadedWorkflowsVersions().get(key) === true;
    });
  };

  /***********************************************************************/
  /* Workflows State Selectors */
  /***********************************************************************/
  // Selector to get all workflows
  readonly allWorkflows = computed(() => this.data());
  // Selector to get private workflows (owned by the current user)
  readonly privateWorkflows = computed(() =>
    this.data().filter((w) => !w.public)
  );
  // Selector to get public workflows
  readonly publicWorkflows = computed(() =>
    this.data().filter((w) => w.public)
  );
  // Selector to get subscribed workflows (by the current user)
  readonly subscribed = computed(() =>
    this.data().filter((w) =>
      w.subscriptions?.some((s) => s.user.id === this.userCtx.userId())
    )
  );
  // Selector to get unsubscribed workflows (by the current user)
  readonly subscriptableWorkflows = computed(() =>
    this.data().filter(
      (w) => !w.subscriptions?.some((s) => s.user.id === this.userCtx.userId())
    )
  );

  // Selector to get the selected workflow version by UUID and version
  readonly selectedWorkflowVersion = (uuid: string, version: string) => {
    return computed(() => {
      const workflow = this.data().find((w) => w.uuid === uuid);
      if (!workflow) return null;
      return workflow.currentVersion;
    });
  };

  // Selectors for created, updated, and deleted workflows
  readonly isWorkflowVersionCreated = computed(() => {
    return this._createdWorkflowVersion() !== null;
  });

  readonly createdWorkflowVersion = computed(() => {
    return this._createdWorkflowVersion();
  });

  readonly isWorkflowVersionUpdated = computed(() => {
    return this._updatedWorkflowVersion() !== null;
  });

  readonly updatedWorkflowVersion = computed(() => {
    return this._updatedWorkflowVersion();
  });

  readonly isWorkflowVersionDeleted = computed(() => {
    return this._deletedWorkflowVersion() !== null;
  });

  readonly deletedWorkflowVersion = computed(() => {
    return this._deletedWorkflowVersion();
  });

  /*************************************************************************/
  /* Workflows Pagination */
  /*************************************************************************/
  // Pagination parameters

  readonly itemsPerPageOptions: number[] = [5, 10, 20, 50, 100];
  private _itemsPerPage = signal<number>(10);
  private _currentPage = signal(-1);
  private _previousPage: number = -1;
  private _previousPaginatedWorkflows: WorkflowVersion[] = undefined;

  // Signal to store the current filter string
  private _workflowStringFilter = signal<string>('');

  // Signal to store the current workflow status filter
  private _workflowStatusFilter = signal<string>('');

  // Signal to track if pagination has been initialized
  private paginationInitialized = signal(false);

  // Reference to the list workflows for pagination
  private _workflowsForPagination = signal<
    {
      uuid: string;
      version: string;
    }[]
  >([]);
  private _preFilteredWorkflowsForPagination = signal<
    { uuid: string; version: string }[]
  >([]);

  readonly isPaginationInitialized = computed(() => {
    return this.paginationInitialized() === true;
  });

  readonly paginatedWorkflows = computed(() => {
    if (this._workflowsForPagination().length === 0) return [];
    // Determine which page to use
    // If the current page is not loaded, fallback to previous page
    // If on the first page, return empty array
    // if (this.isLoading() || this.isLoadingWorkflows()) {
    //   this.logger.debug(
    //     `Workflows are still loading, returning previous paginated workflows.`
    //   );
    //   return this._previousPaginatedWorkflows || [];
    // }
    let usePage = this._currentPage();
    if (!this.isLoadedPage$()) {
      if (this._currentPage() <= 0) {
        return [];
      } else {
        this.logger.debug(
          `Paginated workflows for page ${this._currentPage()} are not fully loaded yet.`
        );
        if (!this.isLoadedPage(this._previousPage)()) {
          return [];
        }
        usePage = this._previousPage;
        this.logger.debug(
          `Falling back to previous page ${usePage} for paginated workflows.`
        );
      }
    }
    const paginated = this.getWorkflowsPage(usePage);
    const workflows = this.data(); // Track the data array
    const newPage = paginated.map((wf) => {
      const workflow = workflows.find((w) => w.uuid === wf.uuid);
      if (workflow) {
        return workflow.currentVersion as WorkflowVersion;
      } else {
        this.logger.debug(
          `Workflow with UUID ${wf.uuid} not found in store for pagination`
        );
        return null;
      }
    });
    // Cache the previous paginated workflows
    this._previousPaginatedWorkflows = newPage;
    // Return the new page
    return newPage;
  });

  // Computed signal for current page number (read-only for components)
  readonly currentPage = computed(() => this._currentPage());

  // Computed signal for items per page (read-only for components)
  readonly itemsPerPage = computed(() => this._itemsPerPage());

  // Computed signal for total pages
  readonly totalPages = computed(() =>
    Math.ceil(this._workflowsForPagination().length / this._itemsPerPage())
  );

  // Computed signal for total workflows for pagination
  readonly totalWorkflowsForPagination = computed(() => {
    return this._workflowsForPagination().length;
  });

  // Computed signal to check if current page is loading
  readonly isLoadingPage$ = computed(() => {
    const workflowsPage = this.getWorkflowsPage(this._currentPage());

    if (!workflowsPage.length) return false;
    if (this.isLoading()) return true;
    if (workflowsPage.length === 0) return false;
    return workflowsPage.some((wf) => {
      return this.isLoadingWorkflowVersion(wf.uuid, wf.version)();
    });
  });

  // Computed signal to check if a specific page is loaded
  readonly isLoadedPage = (page?: number) => {
    return computed(() => {
      const workflowsPage = this.getWorkflowsPage(page || this._currentPage());
      if (workflowsPage.length === 0) return false;
      return workflowsPage.every((wf) => {
        return this.isLoadedWorkflowVersion(wf.uuid, wf.version)();
      });
    });
  };

  // Computed signal to check if current page is loaded
  readonly isLoadedPage$ = computed((): boolean => {
    const workflowsPage = this.getWorkflowsPage(this._currentPage());
    this.logger.error(
      'Checking if page is loaded, workflowsPage:',
      workflowsPage
    );
    if (workflowsPage.length === 0) return true;
    return workflowsPage.every((wf) => {
      return this.isLoadedWorkflowVersion(wf.uuid, wf.version)() === true;
    });
  });

  // Helper method to filter workflows for pagination based on the current filter
  private filterWorkflowsForPagination() {
    const filter = this._workflowStringFilter().toLowerCase();
    if (!filter) {
      // No filter, reset to prefilled workflows
      this._workflowsForPagination.set(
        this._preFilteredWorkflowsForPagination()
      );
      this.goToPage(0);
    } else {
      const filteredWorkflowsForPagination = this._preFilteredWorkflowsForPagination().filter(
        (wf) => {
          const workflow = this.data().find((w) => w.uuid === wf.uuid);
          if (!workflow) return false;
          const name = workflow.name || workflow.currentVersion?.name || '';
          const description =
            workflow.description || workflow.currentVersion?.description || '';
          return (
            name.toLowerCase().includes(filter) ||
            description.toLowerCase().includes(filter)
          );
        }
      );
      // Update workflows for pagination based on filter
      this._workflowsForPagination.set(filteredWorkflowsForPagination);
      this.goToPage(0);
    }
  }

  private filterWorkflowsByStatusForPagination() {
    const statusFilter = this._workflowStatusFilter();
    this.logger.debug('Filtering workflows by status:', statusFilter);
    if (!statusFilter) {
      // No status filter, reset to pre-filtered workflows
      this._workflowsForPagination.set(
        this._preFilteredWorkflowsForPagination()
      );
      this.logger.debug(
        'No status filter applied, resetting workflows for pagination.'
      );
      this.goToPage(0);
    } else {
      const endpoint = this.userCtx.userId()
        ? `${this.config.apiBaseUrl}/users/current/workflows`
        : `${this.config.apiBaseUrl}/workflows`;
      this.http
        .get<any>(endpoint, {
          params: {
            status: true,
            subscriptions: true,
            filter_by_status:
              statusFilter === 'unknown' ? 'not_available' : statusFilter,
          },
        })
        .subscribe((data) => {
          // Extract workflow UUIDs from the response
          // and update workflows for pagination
          this._workflowsForPagination.set(
            data['items'].map((wf) => ({
              uuid: wf.uuid,
              version: 'latest',
            }))
          );
          this.goToPage(0);
        });
    }
  }

  // Helper method to get workflows for a specific page
  private getWorkflowsPage(page: number): { uuid: string; version: string }[] {
    const itemsPerPage = this._itemsPerPage();
    const start = page * itemsPerPage;
    const end = start + itemsPerPage;
    this.logger.debug(
      `Getting workflows for page ${page}: start=${start}, end=${end}`
    );
    return this._workflowsForPagination().slice(start, end);
  }

  public set workflowFilter(value: string) {
    this.logger.debug('Setting workflow filter to:', value);
    this._workflowStringFilter.set(value);
    this.filterWorkflowsForPagination();
  }

  public setWorkflowFilter(value: string) {
    this.workflowFilter = value;
  }

  public set workflowStatusFilter(value: string) {
    this.logger.debug('Setting workflow status filter to:', value);
    this._workflowStatusFilter.set(value);
    this.filterWorkflowsByStatusForPagination();
  }

  public setWorkflowStatusFilter(value: string) {
    this.workflowStatusFilter = value;
  }

  // Getter/setter for items per page
  get defaultItemsPerPage(): number {
    return this._itemsPerPage();
  }

  set defaultItemsPerPage(value: number) {
    this._itemsPerPage.set(value);
    this.setCurrentPage(0);
  }

  // Setter for workflows for pagination
  public setWorkflowsForPagination(
    workflows: { uuid: string; version: string }[]
  ) {
    this._workflowsForPagination.set([...workflows]);
    this._preFilteredWorkflowsForPagination.set([...workflows]);
    this.paginationInitialized.set(true);
    // this.setCurrentPage(0);
  }

  // Method to set the current page
  protected setCurrentPage(page: number) {
    const totalPages = this.totalPages();
    this.logger.debug(
      `Setting current page to ${page}, total pages: ${totalPages}`
    );
    if (page < 0 || page > totalPages) {
      this.logger.debug(
        `Requested page ${page} is out of bounds (0 - ${totalPages - 1})`
      );
      return;
    }
    // Update the previous page only if the page is changing
    if (this._currentPage() !== page) {
      this._previousPage = this._currentPage();
    }
    // Set the current page
    this._currentPage.set(page);
    this.logger.debug(`Current page set to ${page}`);
  }

  protected loadCurrentPage() {
    const page = this._currentPage();
    this.logger.debug(`Loading workflows for current page: ${page}`);
    const paginated = this.getWorkflowsPage(page);
    // Trigger loading for workflows on current page
    paginated.forEach((wf) => {
      this.loadWorkflowVersion(wf.uuid, wf.version);
    });
  }

  public nextPage() {
    const nextPage = this._currentPage() + 1;
    if (nextPage < this.totalPages()) {
      this.setCurrentPage(nextPage);
      this.loadCurrentPage();
    }
  }

  public previousPage() {
    const prevPage = this._currentPage() - 1;
    if (prevPage >= 0) {
      this.setCurrentPage(prevPage);
      this.loadCurrentPage();
    }
  }

  public goToPage(page: number) {
    this.logger.warn('Go to page called with page:', page);
    this.setCurrentPage(page);
    this.loadCurrentPage();
  }
  /***********************************************************************/
  /* Workflow Statistics Selectors */
  /***********************************************************************/
  // Selector to get total number of workflows
  public readonly totalWorkflows = computed(() => this.data().length);
  // Selector to get number of private workflows
  readonly totalPrivateWorkflows = computed(
    () => this.privateWorkflows().length
  );
  // Selector to get number of public workflows
  readonly totalPublicWorkflows = computed(() => this.publicWorkflows().length);
  // Selector to get number of subscribed workflows
  readonly totalSubscribedWorkflows = computed(() => this.subscribed().length);
  // Selector to get number of unsubscribed workflows
  readonly totalSubscriptableWorkflows = computed(
    () => this.subscriptableWorkflows().length
  );
  // Selector to get the AggregatedStatusStats for all workflows
  readonly aggregatedStatusStats = computed(() => {
    let aggStats = new AggregatedStatusStatsCollection();

    return aggStats;
  });

  /***********************************************************************/
  /* Endpoints ==> TODO: Move to the ApiService 
  /***********************************************************************/
  protected workflowsEndpoint(userId: string, q?: QueryParams): string {
    userId = userId || this.userCtx.userId() || 'anonymous';
    this.logger.debug(
      'Generating endpoint for userId:',
      userId,
      'with query:',
      q
    );
    // The API endpoint to get workflows with versions and subscriptions
    // either fot the anonymous user or for the logged-in user.
    // In the latter case, both owned and subscribed workflows are returned.
    return `${this.config.apiBaseUrl}/workflows?versions=true&subscriptions=true`;
  }

  protected sseEndpoint(userId: string): string {
    throw new Error('Method not implemented.');
  }

  /***********************************************************************/
  /* Helpers */
  /***********************************************************************/

  protected makeWorkflowKey(uuid: string, version?: string): string {
    return version ? `${uuid}::${version}` : uuid;
  }

  /***********************************************************************/
  /* Constructor */
  /***********************************************************************/

  constructor(
    protected http: HttpClient,
    protected authService: AuthService,
    protected sseService: SseService,
    protected userCtx: UserContextService,
    protected config: AppConfigService,
    protected apiService: ApiService
  ) {
    super(http, sseService, userCtx);
    this.logger.debug('WorkflowStore initializing...');
    effect(() => {
      const userId = this.userCtx.userId();
      const user = this.userCtx.user();
      this.logger.debug('User ID changed in WorkflowStore effect:', userId);
      this.logger.debug('User data changed in WorkflowStore effect:', user);
      // alert("Changed user in WorkflowStore");
      // this.reset(userId);
      // this.load(this.workflowsEndpoint(userId));
      // this.loadWorkflows(userId);

      // If the userContext is not initialized yet, do not load workflows
      if (!this.userCtx.isInitialized()) {
        this.logger.debug(
          'UserContext is not initialized yet, skipping workflow load.'
        );
        this.logger.debug('The current user:', this.userCtx.user());
        return;
      } else {
        this.logger.debug(
          'UserContext is initialized, proceeding to load workflows.'
        );
        this.logger.debug('The current user:', this.userCtx.user());
        // Reload workflows for the new user
        this.loadWorkflows(userId, true);
      }
    });

    /**********************************************************************/
    /* Load versions for private workflows after a delay 
    /* TODO: Remove this hack: just for testing private workflow loading */
    /***********************************************************************/
    // setTimeout(() => {
    //   this.logger.debug('Loading versions for private workflows after delay...');
    //   this.setWorkflowsForPagination(
    //     this.allWorkflows().map((wf) => ({
    //       uuid: wf.uuid,
    //       version: wf.latest_version,
    //     }))
    //   );
    // }, 3000);
    /**********************************************************************/

    // return;
    // setTimeout(() => {
    //   const data = this.data();
    //   const privateWorkflows = data.filter((wf) => !wf.public);
    //   this.logger.debug(
    //     'Private workflows in store after 5 seconds:',
    //     privateWorkflows
    //   );

    //   // return
    //   this.data.set(privateWorkflows); // Trigger recomputation
    //   privateWorkflows.forEach((wf) => {
    //     setTimeout(() => {
    //       this.logger.debug('Loading versions for private workflow:', wf.uuid);
    //       this.loadWorkflowVersion(
    //         wf.uuid,
    //         wf.versions[0]?.version['version'] || 'latest'
    //       );
    //     }, 2000 * privateWorkflows.indexOf(wf));
    //   });

    //   this.logger.debug(
    //     "Check private workflows' versions after 5 seconds:",
    //     privateWorkflows
    //   );
    // }, 5000);
    /**********************************************************************/
  }

  /***********************************************************************/
  /* Read Actions */
  /***********************************************************************/

  // Load workflows
  public loadWorkflows(userId?: string | null, forceReload: boolean = false) {
    this.logger.debug('loadWorkflows called with userId:', userId);
    // const wasReloading = this.reloading();
    // if(forceReload && !wasReloading) {
    // }
    // this.reloading.set(true);
    if (forceReload) {
      this.logger.debug('Forcing reload of workflows for user:', userId);
      this.loadedWorkflows.set(false);
    }
    this.logger.debug('Loading workflows for user:', this.userCtx.userId());
    this.load(this.workflowsEndpoint(userId || this.userCtx.userId()), {
      force: true,
    });
    this.loadedWorkflows.set(true);
    this.logger.debug('Workflows loaded for user:', userId);

    // if(forceReload && !wasReloading) {
    // }
    // this.reloading.set(false);
  }

  // Load a list of workflow versions specified by their UUIDs and versions
  public loadWorkflowVersions(
    versions: { uuid: string; version: string }[],
    forceReload: boolean = false
  ) {
    versions.forEach((wv) => {
      this.loadWorkflowVersion(wv.uuid, wv.version);
    });
  }

  // Loader for a specific workflow version
  public loadWorkflowVersion(uuid: string, version: string) {
    // Find the workflow in the store
    const workflow = this.data().find((w) => w.uuid === uuid);
    if (!workflow) return;
    this.logger.debug(
      `Loading workflow version ${version} for workflow ${uuid}`
    );
    // Mark as loading
    this.loadingWorkflows.update((map) => {
      const newMap = new Map(map);
      newMap.set(this.makeWorkflowKey(uuid), true);
      newMap.set(this.makeWorkflowKey(uuid, version), true);
      if (workflow.latest_version === version) {
        newMap.set(this.makeWorkflowKey(uuid, 'latest'), true);
      }
      return newMap;
    });
    // Mark as not loaded only if not already present
    this.loadedWorkflowsVersions.update((map) => {
      const newMap = new Map(map);
      if (!newMap.has(this.makeWorkflowKey(uuid, version))) {
        newMap.set(this.makeWorkflowKey(uuid, version), false);
      }
      if (
        workflow.latest_version === version &&
        !newMap.has(this.makeWorkflowKey(uuid, 'latest'))
      ) {
        newMap.set(this.makeWorkflowKey(uuid, 'latest'), false);
      }
      return newMap;
    });
    // Fetch the workflow version from the API
    this.http
      .get<WorkflowVersion>(
        `${this.config.apiBaseUrl}/workflows/${uuid}/versions/${version}`,
        {
          params: {
            subscriptions: 'true',
            ro_crate: 'true',
            suites: 'true',
            instances: 'true',
            builds: 'true',
            builds_limit: '10',
            status: 'true',
          },
        }
      )
      .subscribe((data) => {
        // Process and add the version to the workflow
        this.processWorkflowVersion(workflow, data);
        this.logger.debug(
          `Loaded version ${version} for workflow ${uuid}`,
          data
        );
        // Mark as not loading
        this.loadingWorkflows.update((map) => {
          const newMap = new Map(map);
          newMap.set(this.makeWorkflowKey(uuid), false);
          newMap.set(this.makeWorkflowKey(uuid, version), false);
          if (workflow.latest_version === version) {
            newMap.set(this.makeWorkflowKey(uuid, 'latest'), false);
          }
          this.logger.debug('Map after loading:', newMap);
          return newMap;
        });

        // Mark as loaded
        this.loadedWorkflowsVersions.update((map) => {
          const newMap = new Map(map);
          newMap.set(this.makeWorkflowKey(uuid, version), true);
          if (workflow.latest_version === version) {
            newMap.set(this.makeWorkflowKey(uuid, 'latest'), true);
          }
          return newMap;
        });
      });
  }

  /************************************************************************/
  /* Write Actions */
  /************************************************************************/
  public resetWorkflowsLoadingStatus(includeVersions: boolean = false) {
    this.loadingWorkflows.set(new Map());
    if (includeVersions) {
      this.loadedWorkflowsVersions.set(new Map());
    }
  }

  public resetWorkflowsVersionLoadingStatus() {
    this.loadedWorkflowsVersions.set(new Map());
  }

  private handleRegistrationJobUpdate(
    workflow: { uuid: string; version: string },
    job: any
  ) {
    this.logger.debug('Registration event:', job);
    const workflowKey = this.makeWorkflowKey(workflow.uuid, workflow.version);
    this.logger.debug('Workflow key for registration:', workflowKey);
    const currentStatus = this.workflowRegistrationStatus().get(workflowKey);
    this.logger.debug('Current registration status:', currentStatus);
    if (
      currentStatus &&
      currentStatus.status === WorkflowRegistrationStatus.COMPLETED
    ) {
      this.logger.debug(
        'Workflow already fully registered, skipping re-registration'
      );
      return;
    }

    const registrationStatus = WorkflowRegistrationStatus.fromJobUpdateMessage(
      job as Job
    );
    this.logger.debug(
      'Derived registration status from job:',
      registrationStatus
    );

    // Update the registration status in the store
    this.workflowRegistrationStatus.update((map) => {
      this.logger.debug('Updating workflow registration status map:', map);
      const newMap = new Map(map);
      newMap.set(workflowKey, registrationStatus);
      return newMap;
    });

    if (registrationStatus.status !== WorkflowRegistrationStatus.COMPLETED) {
      this.logger.debug(
        'Workflow registration not yet completed, waiting for next update...'
      );
      return;
    }
    if (registrationStatus.status === WorkflowRegistrationStatus.COMPLETED) {
      this.logger.debug('Workflow registration completed successfully.');
      this.resetWorkflowsLoadingStatus(true);
      this.loadWorkflows(this.userCtx.userId(), true);
    } else if (
      registrationStatus.status === WorkflowRegistrationStatus.FAILED
    ) {
      this.logger.debug(
        `Workflow registration failed: ${
          registrationStatus.status || 'Unknown error'
        }`
      );
    }
  }

  // Update a workflow in the store
  public registerLocalWorkflowROCrate(workflow: LocalWorkflowROCrateDTO) {
    this.logger.debug(
      'Registering RO-Crate workflow in WorkflowStore:',
      workflow
    );

    const subscription = this.apiService
      .registerLocalWorkflowROCrate(workflow)
      .subscribe((job) => {
        this.handleRegistrationJobUpdate(
          { uuid: workflow.uuid, version: workflow.version },
          job
        );
      });

    if (subscription) {
      this.logger.debug(
        'Subscribed to registration job updates for workflow:',
        workflow.uuid
      );
      // subscription.unsubscribe();
    }
  }

  public registerRemoteWorkflowROCrate(workflow: RemoteWorkflowROCrateDTO) {
    this.logger.debug(
      'Registering remote RO-Crate workflow in WorkflowStore:',
      workflow
    );
  }

  public registerRegistryWorkflowROCrate(workflow: RegistryWorkflowROCrateDTO) {
    this.logger.debug(
      'Registering registry RO-Crate workflow in WorkflowStore:',
      workflow
    );
    this.apiService
      .registerRegistryWorkflowROCrate(
        workflow.workflow,
        workflow.version,
        workflow.name,
        workflow.public
      )
      .subscribe((job: any) => {
        this.handleRegistrationJobUpdate(
          { uuid: job.data?.uuid, version: workflow.version },
          job
        );
      });
  }

  public unregisterWorkflow(uuid: string) {
    this.logger.debug('Unregistering workflow in WorkflowStore:', uuid);
    const workflow = this.data().find((w) => w.uuid === uuid);
    if (!workflow) {
      this.logger.debug(
        'Workflow to unregister not found in store, skipping:',
        uuid
      );
      return;
    }
    this.apiService.deleteWorkflow(uuid).subscribe((response) => {
      this.logger.debug('Unregister workflow response:', response);
      // TODO: create an appropriate signal for deleted workflow (not version)
      this._deletedWorkflowVersion.set(workflow.currentVersion);
      // Reload workflows after unregistration
      this.resetWorkflowsLoadingStatus(true);
      this.loadWorkflows(this.userCtx.userId(), true);
    });
  }

  public unregisterWorkflowVersion(uuid: string, version: string) {
    this.logger.debug(
      'Unregistering workflow version in WorkflowStore:',
      uuid,
      version
    );
    const workflowVersion = this.data()
      .find((w) => w.uuid === uuid)
      ?.versions.find((v) => v.version === version);
    if (!workflowVersion) {
      this.logger.debug(
        'Workflow version to unregister not found in store, skipping:',
        uuid,
        version
      );
      return;
    }

    this.apiService
      .deleteWorkflowVersion(uuid, version)
      .subscribe((response) => {
        this.logger.debug('Unregister workflow version response:', response);
        this._deletedWorkflowVersion.set(workflowVersion);
        // Reload workflows after unregistration
        this.resetWorkflowsLoadingStatus(true);
        this.loadWorkflows(this.userCtx.userId(), true);
      });
  }

  public registerSubscription(uuid: string, version: string) {
    this.logger.debug(
      'Registering subscription for workflow in WorkflowStore:',
      uuid,
      version
    );
    this.apiService
      .subscribeWorkflow(uuid)
      .subscribe((subscription: WorkflowSubscription) => {
        this.logger.debug('Subscribe workflow version response:', subscription);
        // Find the workfow version in the store
        const workflow = this.data().find((w) => w.uuid === uuid);
        if (!workflow) {
          this.logger.debug(
            'Workflow to subscribe not found in store, skipping:',
            uuid,
            version
          );
          return;
        }
        const workflowVersion = workflow.versions.find(
          (v) => v.version === version
        );
        if (!workflowVersion) {
          this.logger.debug(
            'Workflow version to subscribe not found in store, skipping:',
            uuid,
            version
          );
          return;
        }
        // Add the subscription to the workflow version
        if (!workflowVersion.subscriptions) {
          workflowVersion.subscriptions = [];
        }
        workflowVersion.subscriptions.push(subscription);
        this.logger.debug(
          'Subscription added to workflow version in store:',
          workflowVersion
        );

        // Update the workflow in the store
        this.data.set([...this.data()]); // Trigger recomputation

        // Mark the workflow version as not loaded to trigger reload if needed
        this.loadedWorkflowsVersions.update((map) => {
          const newMap = new Map(map);
          newMap.set(this.makeWorkflowKey(uuid, version), false);
          return newMap;
        });
        this.loadWorkflowVersion(uuid, version);
        this.loadCurrentPage();
      });
  }

  public unregisterSubscription(uuid: string, version: string) {
    this.logger.debug(
      'Unregistering subscription for workflow in WorkflowStore:',
      uuid,
      version
    );
    this.apiService.unsubscribeWorkflowVersion(uuid).subscribe((response) => {
      this.logger.debug('Unsubscribe workflow version response:', response);
      // Find the workflow version in the store
      const workflow = this.data().find((w) => w.uuid === uuid);
      if (!workflow) {
        this.logger.debug(
          'Workflow to unsubscribe not found in store, skipping:',
          uuid,
          version
        );
        return;
      }
      const workflowVersion = workflow.versions.find(
        (v) => v.version === version
      );
      if (!workflowVersion) {
        this.logger.debug(
          'Workflow version to unsubscribe not found in store, skipping:',
          uuid,
          version
        );
        return;
      }
      // Remove the subscription from the workflow version
      const userId = this.userCtx.userId();
      if (!userId) {
        this.logger.debug(
          'No user ID found in context, cannot unsubscribe from workflow version: ',
          uuid,
          version
        );
        return;
      }
      workflowVersion.subscriptions =
        workflowVersion.subscriptions?.filter(
          (s: WorkflowSubscription) => s.user.id !== userId
        ) || [];
      this.logger.debug(
        'Subscription removed from workflow version in store:',
        workflowVersion
      );

      // Update the workflow in the store
      this.data.set([...this.data()]); // Trigger recomputation
    });
  }

  /************************************************************************/
  /* SSE Patch Handlers */
  /***********************************************************************/
  // Handler to apply a patch to a workflow
  protected applyPatch(update: Workflow) {
    this.logger.debug('Applying patch to workflow in WorkflowStore:', update);
    const data = this.data();
    const index = data.findIndex((w) => w.uuid === update.uuid);
    if (index !== -1) {
      data[index] = update;
      this.data.set([...data]); // Trigger recomputation
      this.logger.debug('Workflow updated in store:', update);
    } else {
      this.logger.debug(
        'Workflow to update not found in store, skipping patch:',
        update
      );
    }
  }

  /***********************************************************************/
  /* Helpers to map loaded data to model instances 
    (e.g., Workflow, WorkflowVersion, Suite, TestInstance, TestBuild) */
  /***********************************************************************/

  // Concrete implementation of data processing
  // Processes raw data into Workflow instances through `processWorkflow`
  protected processData(data: any): Workflow[] {
    this.logger.debug('Processing data in WorkflowStore:', data);
    let workflows = data.map((item: any) => this.processWorkflow(item));
    // Note: uncomment the following line to limit to 1 workflow for testing
    // workflows = workflows.filter(
    //   (wf, index) => wf.uuid === '3375ebb0-3312-013b-33f8-005056ab5db4'
    // );

    // Notify that workflows have been reloaded
    this._workflowsReloaded.update((count) => count + 1);

    this.setWorkflowsForPagination(
      workflows.map((wf) => ({
        uuid: wf.uuid,
        version: wf.latest_version,
        created: wf.created,
        modified: wf.modified,
      }))
    );

    this.setCurrentPage(0);
    this.logger.debug('Processed workflows:', workflows);
    // Sort workflows by update time descending by default
    workflows = this.sortWorkflows(workflows, 'modified', false);
    // NOTE: Uncomment the following line to limit to 1 workflow for testing
    // return workflows.slice(0, 1);
    return workflows;
  }

  // Process a single workflow item
  protected processWorkflow(data: any): Workflow {
    this.logger.debug('Processing single workflow in WorkflowStore:', data);
    // Create Workflow instance
    let workflow = new Workflow(data);
    // Process versions
    const versions = data['versions'] || [];
    versions.forEach((v: object) => {
      this.logger.debug('Found version to process:', v);
      // this.processWorkflowVersion(workflow, v);
    });
    this.logger.debug('Processed workflow:', workflow);
    return workflow;
  }

  // Process a single workflow version item
  protected processWorkflowVersion(
    workflow: Workflow,
    data: any
  ): WorkflowVersion {
    this.logger.debug(
      'Processing workflow version in WorkflowStore:',
      workflow,
      data
    );
    // Check if version already exists in workflow
    let wv: WorkflowVersion | undefined = workflow.versions.find(
      (v) => v.version === data.version || v.version === data.version['version']
    );
    if (!wv) {
      wv = new WorkflowVersion(data);
      this.logger.debug('Created new workflow version:', wv);
    } else {
      this.logger.debug(
        'Workflow version already exists, updating:',
        wv.version
      );
    }

    // Process suites if present
    if (data['suites']) {
      this.logger.debug(
        'The workflow version has suites to process:',
        data['suites']
      );

      // Process suites
      wv.suites = new AggregatedStatusStatsCollection();
      if (Array.isArray(data['suites'])) {
        data['suites'].forEach((s: object) => {
          const suite = new Suite(wv, s);
          suite.status = new Status({
            aggregate_test_status: s['aggregate_test_status'],
          });
          suite.latestBuilds = s['latest_builds'];
          wv.suites.add(suite);

          // Process suites instances
          suite.instances = new InstanceStats();
          s['instances'].forEach((instanceData: object) => {
            let instance = new TestInstance(suite, instanceData);
            instance.status = new Status({
              aggregate_test_status: instanceData['aggregate_test_status'],
            });

            // Process instance builds
            instance.latestBuilds = [];
            if (Array.isArray(s['latest_builds'])) {
              instanceData['builds'].forEach((buildData: object) => {
                let build = new TestBuild(instance, buildData);
                instance.latestBuilds.push(build);
              });
            }
            suite.instances.add(instance);
          });

          // Update latest builds for the suite
          wv.updateLatestBuilds();
        });
      }
    }

    // Add or update the version in the workflow
    workflow.addVersion(wv);
    // Set the loaded version as current version
    workflow.currentVersion = wv;
    // Update the list of workflow versions
    wv.subscriptions = workflow.getRawData()['subscriptions'];
    // Log the processed workflow version
    this.logger.debug('Processed workflow version:', wv);
    // Return the processed workflow version
    return wv;
  }

  public reset(userId?: string): void {
    super.reset(userId);
    // Reset additional signals
    this.loadingWorkflows.set(new Map());
    this.loadedWorkflowsVersions.set(new Map());
    this.workflowRegistrationStatus.set(new Map());
    this._workflowsForPagination.set([]);
    this._preFilteredWorkflowsForPagination.set([]);
    this._currentPage.set(-1);
    this.paginationInitialized.set(false);
  }

  /***********************************************************************/
  /* Helpers to sort workflows *
  /***********************************************************************/

  private sortWorkflows(
    workflows: Workflow[],
    field: 'name' | 'created' | 'modified',
    ascending: boolean = false
  ): Workflow[] {
    return [...workflows].sort((a, b) => {
      if (field === 'name') {
        return ascending
          ? a.name.localeCompare(b.name)
          : b.name.localeCompare(a.name);
      } else {
        const dateA =
          typeof a[field] === 'number'
            ? a[field]
            : new Date(a[field]).getTime();
        const dateB =
          typeof b[field] === 'number'
            ? b[field]
            : new Date(b[field]).getTime();
        return ascending ? dateA - dateB : dateB - dateA;
      }
    });
  }

  public sortWorkflowsBy(
    field: 'name' | 'created' | 'modified',
    ascending: boolean = false
  ) {
    const sortedWorkflows = this.sortWorkflows(this.data(), field, ascending);
    this.data.set(sortedWorkflows);
    // Resort workflows for pagination
    // following the same criterion
    const sortedForPagination = sortedWorkflows
      .filter((wf) =>
        this._workflowsForPagination().some((w) => w.uuid === wf.uuid)
      )
      .map((wf) => ({
        uuid: wf.uuid,
        version: wf.latest_version,
      }));
    this.setWorkflowsForPagination(sortedForPagination);
    this.logger.debug(
      `Workflows sorted by ${field} in ${
        ascending ? 'ascending' : 'descending'
      } order.`
    );
  }
}

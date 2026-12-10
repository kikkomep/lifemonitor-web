import { HttpClient } from '@angular/common/http';
import { computed, effect, Injectable, signal } from '@angular/core';
import { QueryParams } from 'src/app/models/query.model';
import { AggregatedStatusStats } from 'src/app/models/stats.model';
import { Logger, LoggerManager } from '../logging';
import { BaseQueryStore } from './base.store';
import { AppConfigService } from './config.service';
import { SseService } from './sse.service';
import { UserContextService } from './userctx.service';

@Injectable({
  providedIn: 'root',
})
export class WorkflowStatsStore extends BaseQueryStore<AggregatedStatusStats> {
  // initialize logger
  protected logger: Logger = LoggerManager.create('WorkflowStatsStore');

  // SSE connection parameters
  private ssdKey = 'workflows-stats-sse';
  private maxRetries = 10;
  private initialBackoffMs = 1000;

  // Additional signal for user-subscribed workflows stats
  private userSubscribedWorkflowsStatsData = signal<AggregatedStatusStats[]>(
    []
  );

  // Additional loading state for user-subscribed workflows
  private loadingUserSubscribedWorkflows = signal<boolean>(false);

  /***********************************************************************/
  /* Loading State Selectors */
  /***********************************************************************/
  // Selector to check if workflows stats are loading
  readonly isLoadingWorkflowsStats = computed(() => this.isLoading());

  // Selector to check if user-subscribed workflows stats are loading
  readonly isLoadingUserSubscribedWorkflowsStats = computed(() =>
    this.loadingUserSubscribedWorkflows()
  );

  /***********************************************************************/
  /* Workflows Statistics Selectors */
  /***********************************************************************/
  // Selector to get all workflows stats
  // Note: statistics are related to workflows scoped to the user context
  //       i.e., workflows that can b retrieved through the `/workflows` endpoint
  readonly workflowsStats = computed(() => this.data()?.[0] ?? null);

  // Selector to get user-subscribed workflows stats
  readonly userSubscribedWorkflowsStats = computed(
    () => this.userSubscribedWorkflowsStatsData()?.[0] ?? null
  );

  /***********************************************************************/
  /* Endpoints */
  /***********************************************************************/

  protected workflowsStatsEndpoint(q?: QueryParams): string {
    // return `${this.config.apiBaseUrl}/workflows/stats`;
    return `${this.config.apiBaseUrl}/workflows?stats=true`;
  }

  private userSubscribedWorkflowsStatsEndpoint(q?: QueryParams): string {
    return `${this.config.apiBaseUrl}/users/current/workflows?stats=true&subscriptions=true`;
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
    protected sseService: SseService,
    protected userCtx: UserContextService,
    protected config: AppConfigService
  ) {
    super(http, sseService, userCtx);
    this.logger.debug('WorkflowStore initialized');
    effect(() => {
      const userId = this.userCtx.userId();
      const user = this.userCtx.user();
      this.logger.debug('User ID changed in WorkflowStore effect:', userId);
      this.logger.debug('User data changed in WorkflowStore effect:', user);
      this.reset(userId);
      // Load general workflows stats
      this.logger.debug('Loading workflows stats...');
      this.loadWorkflowsStats();
      // Load user-subscribed workflows stats if user is logged in
      if (this.userCtx.isUserLogged()) {
        this.logger.debug('Loading user-subscribed workflows stats...');
        this.loadUserSubscribedWorkflowsStats();
        // this.connectSSE(
        //   userId,
        //   this.ssdKey,
        //   this.maxRetries,
        //   this.initialBackoffMs
        // );
      }
    });

    /**********************************************************************/
  }

  public loadWorkflowsStats() {
    this.logger.debug('Loading workflows stats...');
    this.load(this.workflowsStatsEndpoint(), {
      data_property_name: 'statistics',
    });
  }

  public loadUserSubscribedWorkflowsStats() {
    const userId = this.userCtx.userId();
    if (!userId) {
      this.logger.debug(
        'No user ID found in UserContextService, cannot load user-subscribed workflows stats.'
      );
      return;
    }
    this.loadingUserSubscribedWorkflows.set(true);
    this.load(
      this.userSubscribedWorkflowsStatsEndpoint(),
      { data_property_name: 'statistics' },
      this.userSubscribedWorkflowsStatsData,
      this.processUserSubscribedWorkflowsData.bind(this)
    );
  }

  /************************************************************************/
  /* SSE Patch Handlers */
  /***********************************************************************/
  // Handler to apply a patch to a workflow
  protected applyPatch(update: AggregatedStatusStats) {
    this.logger.debug('Applying patch to workflow in WorkflowStore:', update);
    // const data = this.data();
    // const index = data.findIndex((w) => w.uuid === update.uuid);
    // if (index !== -1) {
    //   data[index] = update;
    //   this.data.set([...data]); // Trigger recomputation
    //   this.logger.debug('Workflow updated in store:', update);
    // } else {
    //   this.logger.debug(
    //     'Workflow to update not found in store, skipping patch:',
    //     update
    //   );
    // }
  }

  /***********************************************************************/
  /* Helpers to map loaded data to model instances 
    (e.g., AggregatedStatusStats) */
  /***********************************************************************/

  // Concrete implementation of data processing
  protected processData(data: any): AggregatedStatusStats[] {
    this.logger.debug('Processing data in WorkflowsStatsStore:', data);
    return [new AggregatedStatusStats(data['workflows_by_status'])];
  }

  // Concrete implementation of data processing for user-subscribed workflows
  protected processUserSubscribedWorkflowsData(
    data: any
  ): AggregatedStatusStats[] {
    this.logger.debug(
      'Processing user-subscribed workflows data in WorkflowsStatsStore:',
      data
    );
    // Mark loading as false
    this.loadingUserSubscribedWorkflows.set(false);
    return [new AggregatedStatusStats(data['workflows_by_status'])];
  }

  /************************************************************************/
  /* Reset Store State */
  /***********************************************************************/
  reset(userId: string) {
    this.disconnectSSE(userId);
    this.data.set([]);
  }
}

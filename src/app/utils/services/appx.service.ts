import { computed, effect, Injectable, signal } from '@angular/core';
import { WorkflowStore } from './workflows.store';
import { UserContextService } from './userctx.service';
import { WorkflowStatsStore } from './workflows-stats.store';
import { Logger, LoggerManager } from '../logging';
import { AuthService } from './auth.service';
import { AppConfigService } from './config.service';
import { WorkflowVersion } from 'src/app/models/_workflow.model';
import { Observable } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class AppxService {
  // initialize logger
  private logger: Logger = LoggerManager.create('AppxService');

  /************************************************************/
  /*                     STATE MANAGEMENT                     */
  /************************************************************/
  private ready = signal(false);
  private initialized = signal<boolean>(false);
  private wasLoading = signal<boolean>(false);
  private browseModeEnabled = signal<boolean>(false);
  // private searchModeEnabled = signal<boolean>(false);
  private editModeEnabled = signal<boolean>(false);

  /************************************************************/
  /*                     APPLICATION STATE                    */
  /************************************************************/
  public static readonly INITIALIZING = 'initializing';
  public static readonly READY = 'ready';
  public static readonly ERROR = 'error';

  /************************************************************/
  /*                      STATE SELECTORS                     */
  /************************************************************/
  state = signal<string>(AppxService.INITIALIZING);
  isReady = () => this.ready();
  isInitialized = () => this.initialized();
  isBrowseModeEnabled = () => this.browseModeEnabled();
  isEditModeEnabled = () => this.editModeEnabled();
  isSearchModeEnabled = computed(() => true);

  isLoading = computed(
    () =>
      this.wasLoading() ||
      this.workflowsStore.isLoading() ||
      // this.workflowsStore.isLoadingWorkflowVersions() ||
      this.workflowsStatsStore.isLoading()
  );

  readonly isUserLogged = computed(() => this.userCtx.isUserLogged());

  constructor(
    private configService: AppConfigService,
    private authService: AuthService,
    private userCtx: UserContextService,
    private workflowsStore: WorkflowStore,
    private workflowsStatsStore: WorkflowStatsStore
  ) {
    return
    this.logger.debug('Initializing application...');
    this.initialized.set(false);
    this.state.set(AppxService.INITIALIZING); // Redundant but explicit
    this.wasLoading.set(this.workflowsStore.isLoading());

    // this.configService.onLoad.subscribe((loaded) => {
    //   if (loaded) {
    //     this.logger.debug('AppConfigService loaded, checking auth status...');
    //     this.authService.checkIsUserLogged().then((logged) => {
    //       if (logged) {
    //         this.logger.debug('User is logged in.', this.authService.getCurrentUser());
    //       } else {
    //         this.logger.debug('User is not logged in.', this.authService.getCurrentUser());
    //       }
    //     });
    //   }
    // });

    // Subscribe to store changes and initialize pagination
    let lastUserId: string | null = null;
    let lastBrowseMode = this.browseModeEnabled();

    effect(() => {
      const loggedIn = this.isUserLogged();
      const userId = this.userCtx.userId() ?? null;

      this.logger.error('Effect triggered:');
      this.logger.debug(' - Logged In: ' + loggedIn);
      this.logger.debug(' - User ID: ' + userId);
      this.logger.debug(' - Last User ID: ' + lastUserId);
      this.logger.debug(
        ' - Browse Mode Enabled: ' + this.browseModeEnabled()
      );
      this.logger.debug(' - Last Browse Mode: ' + lastBrowseMode);
      this.logger.debug(' - Is Initialized: ' + this.initialized());
      this.logger.debug(' - Was Loading: ' + this.wasLoading());
      this.logger.debug(
        ' - Workflows Loaded: ' +
          this.workflowsStore.areWorkflowsLoaded()
      );
      this.logger.debug(
        ' - Workflows Loading: ' +
          this.workflowsStore.isLoadingWorkflows()
      );

      this.logger.debug('Checking conditions for pagination update...');
      this.logger.debug('Current page loaded state: ' + this.workflowsStore.isLoadedPage$());
      this.logger.debug('Current page number: ' + this.workflowsStore.currentPage());

      // Reload workflows when user changes login state
      if (
        (loggedIn && userId !== lastUserId) ||
        (!loggedIn && lastUserId !== null)
      ) {
        this.logger.debug('Auth state changed, reloading workflows.');
        lastUserId = loggedIn ? userId : null;
        this.initialized.set(false);
        this.wasLoading.set(false);
        this.workflowsStore.reset();
        this.workflowsStore.loadWorkflows(userId);
        return;
      }

      // Repaginate when browse mode toggles
      if (this.initialized() && lastBrowseMode !== this.browseModeEnabled()) {
        lastBrowseMode = this.browseModeEnabled();
        this.logger.debug('Browse mode changed, repaginating.');
        const workflowsForPagination = this.browseModeEnabled()
          ? this.workflowsStore.allWorkflows()
          : this.workflowsStore.subscribed();

        this.workflowsStore.setWorkflowsForPagination(
          workflowsForPagination.map((wf) => ({
            uuid: wf.uuid,
            version: wf.latest_version as string,
          }))
        );
        this.workflowsStore.goToPage(0);
        return;
      }

      
      // Initial check if workflows are loaded
      // if (!this.workflowsStore.areWorkflowsLoaded()) {
      //   this.logger.debug('Workflows are not loaded yet, skipping effect.');
      //   this.initialized.set(false);
      //   this.wasLoading.set(false);
      //   this.workflowsStore.reset();
      //   this.workflowsStore.loadWorkflows(userId);
      //   return;
      // }

      // Loading state check
      if (this.workflowsStore.isLoadingWorkflows() && !this.initialized()) {
        this.logger.debug(
          'Workflows are still loading, waiting to initialize.'
        );
        this.wasLoading.set(true);
        this.initialized.set(false);
        return;
      }

      // Handle re-initialization if workflows reload
      // if (this.workflowsStore.areWorkflowsLoaded() && this.initialized()) {
      //   if (this.workflowsStore.isLoadingWorkflows()) {
      //     this.logger.debug(
      //       'Workflows are reloading, resetting initialization.'
      //     );
      //     this.wasLoading.set(true);
      //     this.initialized.set(false);
      //     return;
      //   }
      //   this.logger.debug(
      //     'Workflows are loaded and application is initialized.'
      //   );
      //   return;
      // }

      // Final check to initialize if not done yet
      if (this.workflowsStore.areWorkflowsLoaded() && !this.initialized()) {
        if (this.workflowsStore.isLoadingWorkflows()) {
          this.logger.debug(
            'Workflows are still loading, waiting to initialize.'
          );
          this.wasLoading.set(true);
          this.initialized.set(false);
        } else {
          this.logger.debug(
            'Application not initialized yet, proceeding with initialization.'
          );
          this.initialized.set(true);
          this.logger.warn(
            'Application initialization started: ready to set pagination.'
          );

          let workflowsForPagination = [];
          this.logger.debug('Computing workflows for pagination...');
          this.logger.debug('User ID: ' + this.authService.isUserLogged());
          this.logger.debug('Browse Mode Enabled: ' + this.browseModeEnabled());
          if (!this.userCtx.isUserLogged() || this.browseModeEnabled()) {
            workflowsForPagination = this.workflowsStore.allWorkflows();
            this.logger.debug('Using all workflows for pagination');
          } else {
            workflowsForPagination = this.workflowsStore.subscribed();
            this.logger.debug('Using subscribed workflows for pagination, total count: ' + workflowsForPagination.length);
          }

          this.logger.debug("Total workflows for pagination: " + this.workflowsStore.allWorkflows() .length);
          this.logger.debug("Total subscribed workflows: " + this.workflowsStore.subscribed() .length);

          this.workflowsStore.setWorkflowsForPagination(
            workflowsForPagination.map((wf) => ({
              uuid: wf.uuid,
              version: wf.latest_version as string,
            }))
          );

          this.logger.debug('workflows for pagination, total count: ' + workflowsForPagination.length);
          this.workflowsStore.goToPage(0);
          this.logger.debug('Application initialization completed.');
        }
      }

      return;

      // if( this.workflowsStore.isReloading()) {
      //   this.logger.debug('Workflows are reloading, skipping effect.');
      //   this.initialized.set(false);
      //   this.wasLoading.set(false);
      //   return;
      // }

      // if (this.initialized()) {
      //   this.logger.debug('Application already initialized, skipping effect.');
      //   return;
      // }

      this.logger.debug('Is initialized: ' + this.initialized());
      this.logger.debug('Current wasLoading: ' + this.wasLoading());
      if (this.workflowsStore.isLoadingWorkflows()) {
        this.wasLoading.set(true);
        this.logger.debug('Workflows finished loading');
      }

      if (this.workflowsStore.workflowRegistrationStatus().size > 0) {
        this.logger.debug(
          'There are workflow registrations in progress: ',
          this.workflowsStore.workflowRegistrationStatus()
        );
      }

      if (this.wasLoading() && !this.workflowsStore.isLoadingWorkflows()) {
        if (!this.initialized()) {
          this.logger.debug('Initializing pagination after workflows loading');
          // Set initialized to true
          this.initialized.set(true);
          // Compute workflows for pagination
          let workflowsForPagination = [];
          if (!this.userCtx.userId() || this.browseModeEnabled()) {
            workflowsForPagination = this.workflowsStore.allWorkflows();
            this.logger.debug('Using all workflows for pagination');
          } else {
            workflowsForPagination = this.workflowsStore.subscribed();
            this.logger.debug('Using subscribed workflows for pagination');
          }
          this.logger.debug(
            'Workflows data changed, total count: ' +
              workflowsForPagination.length
          );

          this.workflowsStore.setWorkflowsForPagination(
            workflowsForPagination.map((wf) => ({
              uuid: wf.uuid,
              version: wf.latest_version as string,
            }))
          );
          this.workflowsStore.goToPage(0);
        }
      }
      // Log current page loaded state
      if (this.workflowsStore.isLoadedPage$()) {
        this.logger.debug('Current page loaded');
      }
    });
  }

  refresh(): void {
    this.logger.debug('Refreshing application data...');
    this.initialized.set(false);
    this.wasLoading.set(false);
    this.workflowsStore.reset();
    this.workflowsStore.loadWorkflows();
  }

  public subscribeWorkflowVersion(w: WorkflowVersion) {
    return this.workflowsStore.registerSubscription(
      w.uuid,
      w.version as string
    );
    // return this..subscribeWorkflow(w).pipe(
    //   tap((wd: WorkflowVersion) => {
    //     this.logger.debug('Added subscription to workflow: ', wd);
    //   })
    // );
  }

  public unsubscribeWorkflowVersion(w: WorkflowVersion) {
    return this.workflowsStore.unregisterSubscription(
      w.uuid,
      w.version as string
    );
    // return this.api.unsubscribeWorkflow(w).pipe(
    //   tap((wd: WorkflowVersion) => {
    //     this.logger.debug('Removed subscription to workflow: ', wd);
    //   })
    // );
  }

  /********************************************************/
  /* Browse Mode Handling */
  /********************************************************/

  public enableBrowseMode(): void {
    this.logger.debug(`Enabling browse mode...`);
    this.browseModeEnabled.set(true);
    // Reset pagination
    this.workflowsStore.setWorkflowsForPagination(
      this.workflowsStore.allWorkflows().map((wf) => ({
        uuid: wf.uuid,
        version: wf.latest_version as string,
      }))
    );
    this.workflowsStore.goToPage(0);
  }

  public disableBrowseMode(): void {
    this.logger.debug(`Disabling browse mode...`);
    this.browseModeEnabled.set(false);
    // Reset pagination
    this.workflowsStore.setWorkflowsForPagination(
      this.workflowsStore.subscribed().map((wf) => ({
        uuid: wf.uuid,
        version: wf.latest_version as string,
      }))
    );
    this.workflowsStore.goToPage(0);
  }

  public enableEditMode(enable: boolean): void {
    this.logger.debug(`${enable ? 'Enabling' : 'Disabling'} edit mode...`);
    this.editModeEnabled.set(enable);
  }
}

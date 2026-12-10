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

import { ViewportScroller } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  Inject,
  Input,
  OnInit,
  SimpleChanges,
  DOCUMENT,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { BaseDataViewComponent } from 'src/app/components/base-data-view/base-data-view.component';
import { StatusStatsItem, TestStatus } from 'src/app/models/stats.model';
import { Suite } from 'src/app/models/suite.models';
import { TestBuild } from 'src/app/models/testBuild.models';
import { WorkflowVersion } from 'src/app/models/_workflow.model';
import { Logger, LoggerManager } from 'src/app/utils/logging';
import { WorkflowsStore } from 'src/app/store/workflow.store';
import { makeVersionKey } from 'src/app/services/workflow.model';

@Component({
  selector: 'test-suite',
  templateUrl: './suite.component.html',
  styleUrls: ['./suite.component.scss'],
  standalone: false,
})
export class SuiteComponent extends BaseDataViewComponent implements OnInit {
  @Input() suite: Suite;

  public statusFilter = signal<string | null>(null);
  private _instanceNameFilter: string = '';
  public instanceSortingOrder: string = 'desc';

  private _instances: StatusStatsItem[] = [];

  private paramSubscription: Subscription;
  private queryParamsSubscription: Subscription;

  // Store decoded URL data for debugging
  decodedUrlData: any = null;

  // New store-based approach
  readonly store = inject(WorkflowsStore);

  // URL parameters
  readonly workflowUuid = signal<string | null>(null);
  readonly workflowVersion = signal<string | null>(null);
  readonly suiteUuid = signal<string | null>(null);

  // Computed workflow data
  readonly workflowData = computed(() => {
    const uuid = this.workflowUuid();
    const version = this.workflowVersion();
    if (!uuid || !version) return null;

    const key = makeVersionKey(uuid, version);
    const cached = this.store.versions()[key];
    this.logger.debug('workflowData computed - key:', key, 'cached:', cached);
    return cached?.data || null;
  });

  // Computed suite data
  readonly suiteData = computed(() => {
    const workflow = this.workflowData();
    const suiteUuid = this.suiteUuid();
    this.logger.debug(
      'suiteData computed - workflow:',
      workflow,
      'suiteUuid:',
      suiteUuid
    );
    if (!workflow || !suiteUuid) return null;

    const suites = (workflow as any).suites_stats || (workflow as any).suites;
    this.logger.debug(
      'suiteData - suites:',
      suites,
      'type:',
      typeof suites,
      'isArray:',
      Array.isArray(suites)
    );
    if (!suites) return null;

    // Handle both array and object with 'all' property
    let suiteList = Array.isArray(suites) ? suites : suites.all;
    this.logger.debug(
      'suiteData - suiteList:',
      suiteList,
      'isArray:',
      Array.isArray(suiteList)
    );

    if (!Array.isArray(suiteList)) return null;

    const found = suiteList.find((s: any) => s.uuid === suiteUuid) || null;
    this.logger.debug('suiteData - found suite:', found);
    if (found) {
      this.logger.debug('suiteData - suite keys:', Object.keys(found));
      this.logger.debug(
        'suiteData - has instances_stats:',
        !!found.instances_stats
      );
      this.logger.debug('suiteData - has instances:', !!found.instances);
      this.logger.debug(
        'suiteData - has latest_builds:',
        !!found.latest_builds
      );
      this.logger.debug('suiteData - has latestBuilds:', !!found.latestBuilds);
    }
    return found;
  });

  // Computed instances with mapped builds
  readonly instancesData = computed(() => {
    const suite = this.suiteData();
    if (!suite) return [];

    const instances = suite.instances_stats || suite.instances;
    if (!instances) return [];

    let instanceList;
    const currentFilter = this.statusFilter();
    if (currentFilter && instances[currentFilter]) {
      instanceList = instances[currentFilter];
    } else {
      instanceList = instances.all || [];
    }

    // Map instances to add required methods and properties
    return instanceList.map((instance: any) => {
      const latestBuilds =
        instance.latest_builds || instance.latestBuilds || [];

      // Get platform icon with fallback to service-based icon or generic
      let platformIcon = instance.platformIcon || instance.platform_icon;
      if (!platformIcon && instance.service?.type) {
        platformIcon = `/assets/img/logo/testingServices/${instance.service.type}.png`;
      }
      if (!platformIcon) {
        platformIcon = '/assets/img/logo/testingServices/generic.png';
      }

      // Get external link (url for accessing the instance)
      const externalLink =
        instance.externalLink ||
        instance.external_link ||
        instance.url ||
        instance.service?.url ||
        '#';

      // Map builds to ensure they have links and htmlLink for opening in new tab
      const mappedLatestBuilds = latestBuilds.map((build: any) => ({
        ...build,
        links: build.links || [],
        // Add htmlLink using TestBuild.getHtmlLink
        get htmlLink() {
          return TestBuild.getHtmlLink(this);
        },
      }));

      // Determine status-based styling (same logic as StatusStatsItem)
      const status =
        instance.aggregate_test_status || instance.status || 'unknown';
      let statusClass = 'text-gray align-middle';
      let statusIcon = 'fas fa-question-circle';
      let statusText = status.replace(/_/g, ' ');

      if (['all_passing', 'passed'].includes(status)) {
        statusClass = 'text-test-passed align-middle';
        statusIcon = 'fas fa-check-circle';
      } else if (['some_passing', 'error'].includes(status)) {
        statusClass = 'text-test-error align-middle';
        statusIcon = 'fas fa-exclamation-circle';
      } else if (['all_failing', 'failed'].includes(status)) {
        statusClass = 'text-test-failed align-middle';
        statusIcon = 'fas fa-minus-circle';
      } else if (status === 'waiting') {
        statusClass = 'text-test-waiting align-middle';
        statusIcon = 'fas fa-pause-circle';
      } else if (status === 'aborted') {
        statusClass = 'text-test-aborted align-middle';
        statusIcon = 'fas fa-ban';
      } else if (status === 'running') {
        statusClass = 'text-test-running align-middle';
        statusIcon = 'fas fa-sync';
      }

      return {
        ...instance,
        latestBuilds: mappedLatestBuilds,
        getLatestBuilds: () => mappedLatestBuilds,
        // Add service property with fallback
        service: instance.service || { type: 'unknown', url: '#' },
        // Add platformIcon property with fallback
        platformIcon: platformIcon,
        // Add externalLink property
        externalLink: externalLink,
        // Initialize showCopyMenu for copy functionality
        showCopyMenu: false,
        // Add status properties for icon display
        class: statusClass,
        statusIcon: statusIcon,
        statusText: statusText,
      };
    });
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
  readonly loadingSuiteStatus = computed(() => {
    const workflowLoaded = !!this.workflowData();
    const suiteLoaded = !!this.suiteData();
    const instancesLoaded = this.instancesData().length > 0;
    const isLoading = this.isLoading();

    let completionPercentage = 0;
    if (isLoading) {
      // While loading, show progress based on what's loaded
      if (instancesLoaded) {
        completionPercentage = 100;
      } else if (suiteLoaded) {
        completionPercentage = 75;
      } else if (workflowLoaded) {
        completionPercentage = 50;
      } else {
        completionPercentage = 25;
      }
    } else {
      // Not loading - either 0% or 100% based on data availability
      completionPercentage = instancesLoaded
        ? 100
        : suiteLoaded
        ? 75
        : workflowLoaded
        ? 50
        : 0;
    }

    return {
      completionPercentage,
      loaded: instancesLoaded ? 3 : suiteLoaded ? 2 : workflowLoaded ? 1 : 0,
      total: 3,
    };
  });

  // initialize logger
  private logger: Logger = LoggerManager.create('SuiteComponent');

  constructor(
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef,
    private router: Router,
    protected readonly viewport: ViewportScroller,
    @Inject(DOCUMENT) protected readonly document: Document
  ) {
    super(viewport, document);

    // Effect to sync computed data with component properties
    effect(() => {
      this.logger.debug('EFFECT TRIGGERED - checking data...');
      const suite = this.suiteData();
      const workflow = this.workflowData();

      this.logger.debug(
        'EFFECT - suite:',
        suite ? 'FOUND' : 'NULL',
        'workflow:',
        workflow ? 'FOUND' : 'NULL'
      );

      if (suite && workflow) {
        this.logger.debug('EFFECT - Setting suite and workflow data');
        this.suite = suite as Suite;
        this.suite.workflow = (workflow as unknown) as WorkflowVersion;
        this._instances = this.instancesData() as StatusStatsItem[];
        this.logger.debug('EFFECT - Data set, triggering change detection');
        this.cdr.detectChanges();
      } else {
        this.logger.debug(
          'EFFECT - Waiting for data... suite:',
          suite,
          'workflow:',
          workflow
        );
      }
    });
  }

  ngOnInit() {
    this.logger.debug('Created component Suite');

    this.paramSubscription = this.route.params.subscribe((params) => {
      this.logger.debug('Params:', params);

      // Decode URL parameter
      let urlData: any;
      try {
        // Properly decode base64 with Unicode support
        const binaryStr = atob(params['s']);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        const jsonStr = new TextDecoder().decode(bytes);
        urlData = JSON.parse(jsonStr);
      } catch (e) {
        this.logger.error('Failed to decode URL:', e);
        return;
      }

      this.logger.debug('UrlData', urlData);

      // Store for debugging
      this.decodedUrlData = urlData;

      // Set URL parameters
      this.workflowUuid.set(urlData['workflow']);
      this.workflowVersion.set(urlData['version']);
      this.suiteUuid.set(urlData['suite']);

      // Load workflow using new store
      if (urlData['workflow'] && urlData['version']) {
        this.store.selectVersion(urlData['workflow'], urlData['version']);
      }

      this.queryParamsSubscription = this.route.queryParams.subscribe(
        (params) => {
          this.logger.debug('Query params: ', params);
          if ('status' in params) {
            // Parse and normalize status filter
            let status: string = params['status'].toLowerCase();
            this.logger.debug('Status: ', status);
            if (TestStatus.includes(status)) {
              this.statusFilter.set(status);
            }
          }
        }
      );
    });
  }

  public filterByStatus(status: string) {
    if (!this.suite) return;
    try {
      status = status == 'any' ? 'all' : status;
      if (status != this.statusFilter()) {
        this._instances = this.suite.instances[status];
        this.statusFilter.set(status);
        this.instanceNameFilter = '';
      } else {
        this._instances = this.suite.instances['all'];
        this.statusFilter.set(null);
        // remove status params from query if defined
        const queryParams = { ...this.route.snapshot.queryParams };
        delete queryParams.status;
        this.router.navigate([], { queryParams: queryParams });
      }
    } catch (e) {
      this.logger.debug(e);
    }
  }

  // Helper method to get instances count for a specific status
  public getInstancesCount(status: string): number {
    const suite = this.suiteData();
    if (!suite) return 0;

    const instances = suite.instances_stats || suite.instances;
    if (!instances) return 0;

    if (instances[status]) {
      return Array.isArray(instances[status]) ? instances[status].length : 0;
    }
    return 0;
  }

  // Helper for template debugging
  public getObjectKeys(obj: any): string[] {
    return obj ? Object.keys(obj) : [];
  }

  public get instanceNameFilter(): string {
    return this._instanceNameFilter;
  }

  public set instanceNameFilter(value: string) {
    this._instanceNameFilter = value ? value.replace('SEARCH_KEY###', '') : '';
  }

  public get instances(): StatusStatsItem[] {
    return this._instances;
  }

  // Getter for template compatibility - uses signals directly
  public get suiteFromSignal(): any {
    return this.suiteData();
  }

  ngOnChanges(changes: SimpleChanges): void {
    this.logger.debug('Change detected');
    this.cdr.detectChanges();
  }

  ngOnDestroy() {
    // prevent memory leak when component destroyed
    if (this.paramSubscription) this.paramSubscription.unsubscribe();
    if (this.queryParamsSubscription)
      this.queryParamsSubscription.unsubscribe();
  }
}

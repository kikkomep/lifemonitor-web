import { suite } from 'node:test';
import {
  WorkflowIndex,
  WorkflowVersionDetails,
} from '../services/workflow.model';
import { ROCrate } from './rocrate.model';
import {
  AggregatedStatusStatsCollection,
  InstanceStats,
  Status,
} from './stats.model';
import { Suite } from './suite.models';
import { TestBuild } from './testBuild.models';
import { TestInstance } from './testInstance.models';

export class WorkflowVersion implements WorkflowVersionDetails {
  uuid!: string;
  version!: string | { version: string };
  name!: string;
  description!: string;
  created!: string;
  modified!: string;
  public!: boolean;
  status?: any;
  submitter?: { id: string; username: string } | null;

  // test_suites?: any[];

  // Reference to the related workflow instance
  private _workflow!: WorkflowIndex;
  suites_stats: AggregatedStatusStatsCollection = new AggregatedStatusStatsCollection();
  latestBuilds: TestBuild[];

  constructor(data: WorkflowVersionDetails) {
    const roCrateMetadata = data.ro_crate?.metadata || {};
    const roCrate = new ROCrate(roCrateMetadata);
    const statusValue = this.getStatusValue(data);

    const versionKey =
      typeof data.version === 'object' ? data.version?.version : data.version;
    const versionData = data.versions?.find(
      (v: any) => v.version === versionKey
    );

    Object.assign(this, {
      ...data,

      // Determine the submitter from the provided data or fallback to version data if available
      submitter: data.submitter || versionData?.submitter || null,

      // Expose the full list of authors from the version data if available, otherwise fallback to an empty array
      authors:
        typeof data.version === 'object' && (data.version as any)?.authors
          ? (data.version as any).authors
          : [],

      // Expose the full ro_crate metadata and a ROCrate instance for easier access to workflow type and other details
      rocrateMetadata: roCrateMetadata || {},
      roCrate: roCrate,

      // Define the workflow type based on the provided data or fallback to roCrate's workflowType or 'unknown'
      type: data.type || roCrate.workflowType || 'unknown',

      typeIcon:
        data.typeIcon ??
        this.getIconType(data.type || roCrate.workflowType || 'unknown'),
      typeIconSize:
        data.typeIconSize ||
        this.getTypeIconSize(
          data.type || roCrate.workflowType || 'unknown',
          data.typeIcon ??
            this.getIconType(data.type || roCrate.workflowType || 'unknown')
        ),
      statusText: data.statusText || this.getStatusText(statusValue),
      statusIcon: data.statusIcon || this.getStatusIcon(statusValue),
      class: data.class || this.getStatusClass(statusValue),

      aggregatedStatus:
        data.status && typeof data.status === 'object'
          ? data.status.aggregate_test_status || 'unknown'
          : data.status || 'unknown',
      statusValue: statusValue,

      originLink: data.ro_crate?.links?.origin || '',
      registryLinks: data.ro_crate?.links?.registries || [],

      suites: data.suites,
      // test_instances: data.test_instances,
    });

    // Process suites and their instances statistics
    this.processTestSuites(this, Array.isArray(data.suites) ? data.suites : []);

    // Initialize the list of latest builds for the workflow version
    this.latestBuilds = this.updateLatestBuilds(this.suites_stats);
  }

  public get workflow(): WorkflowIndex {
    return this._workflow;
  }

  public set workflow(wf: WorkflowIndex) {
    this._workflow = wf;

    if (!this.submitter) {
      const versionKey =
        typeof this.version === 'object' ? this.version?.version : this.version;
      const versionData: any = wf.versions?.find(
        (v: any) => v.version === versionKey
      );

      this.submitter = versionData ? versionData.submitter || null : null;
    }
  }

  // Helper method to compute status value
  private getStatusValue(data: any): string {
    return data.status && typeof data.status === 'object'
      ? data.status.aggregate_test_status || 'unknown'
      : data.status || 'unknown';
  }

  // Helper methods for status mapping
  private getStatusText(status: string | object | undefined): string {
    const statusValue = this.extractStatusValue(status);
    switch (statusValue) {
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
  }

  private getStatusIcon(status: string | object | undefined): string {
    const statusValue = this.extractStatusValue(status);
    switch (statusValue) {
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
  }

  private getStatusClass(status: string | object | undefined): string {
    const statusValue = this.extractStatusValue(status);
    switch (statusValue) {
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
  }

  private extractStatusValue(status: string | object | undefined): string {
    if (!status) return 'unknown';
    if (typeof status === 'string') return status;
    if (typeof status === 'object' && status !== null) {
      return (status as any).aggregate_test_status || 'unknown';
    }
    return 'unknown';
  }

  public getIconType(type: string): string {
    if (type === 'galaxy') return 'assets/img/logo/wf/GalaxyLogo.png';
    else if (type === 'snakemake')
      return 'assets/img/logo/wf/SnakeMakeLogo.png';
    else if (type === 'cwl') return 'assets/img/logo/wf/CwlLogo.png';
    else if (type === 'nextflow') return 'assets/img/logo/wf/NextFlowLogo.png';
    else if (type === 'jupyter') return 'assets/img/logo/wf/JupyterLogo.png';
    else if (type === 'knime') return 'assets/img/logo/wf/KnimeLogo.png';
    else if (type === 'shell script') return 'assets/img/logo/wf/ShellLogo.png';
    return 'assets/img/logo/wf/GenericWorkflowLogo.png';
  }

  public getTypeIconSize(type: string, iconType?: string): number {
    if (type === 'galaxy') return 50;
    if (type === 'nextflow') return 40;
    else if (type === 'cwl') return 55;
    else if (
      (iconType ?? this.getIconType(type)).endsWith('GenericWorkflowLogo.png')
    )
      return 48;
    return 45;
  }

  public updateLatestBuilds(
    suites_stats: AggregatedStatusStatsCollection
  ): TestBuild[] {
    if (!suites_stats) return [];
    let latestBuilds: TestBuild[] = [];
    suites_stats.all.forEach((item) => {
      const suite = item as Suite;
      try {
        (suite as any).instances_stats.all.forEach((inst: any) => {
          inst.builds.forEach((b: any) => {
            latestBuilds.push(new TestBuild(inst, b));
          });
        });
      } catch (e) {
        // Unable to load last builds for suite
      }
    });

    latestBuilds = latestBuilds.sort((a, b) =>
      a.timestamp < b.timestamp || a.suite_uuid > b.suite_uuid ? 1 : -1
    );
    return latestBuilds;
  }

  private processTestSuites(wv: WorkflowVersion, suites: any[]): void {
    // Process suites
    wv.suites_stats = new AggregatedStatusStatsCollection();
    if (Array.isArray(suites)) {
      suites.forEach((s: any) => {
        const suite = new Suite(wv, s);
        suite.status = new Status({
          aggregate_test_status: s['aggregate_test_status'],
        });
        // suites.status
        (suite as any).latestBuilds = suite.getLatestBuilds
          ? suite.getLatestBuilds()
          : [];
        // (wv as any).suites?.add(suite);
        wv.suites_stats.add(suite);

        // Process suites instances
        const instances = [];
        (suite as any).instances_stats = new InstanceStats();
        s['instances']?.forEach((instanceData: any) => {
          const instance = new TestInstance(suite, instanceData);

          // Process instance builds
          instance.latestBuilds = [];
          if (Array.isArray(instanceData['builds'])) {
            instanceData['builds']?.forEach((buildData: any) => {
              // const build: any = { instance, ...buildData };
              const build = new TestBuild(instance, buildData);
              instance.latestBuilds.push(build);
            });
          }

          const lastBuild =
            instance.latestBuilds.length > 0 ? instance.latestBuilds[0] : null;
          instance.status = lastBuild ? lastBuild.status : 'unknown';

          (suite as any).instances_stats.add(instance);
        });

        // Process suite latest builds
        // suite.latestBuilds = suite.getLatestBuilds ? suite.getLatestBuilds() : [];
        // (wv as any).updateLatestBuilds?.();
      });
    }
  }
}

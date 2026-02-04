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
import { Logger, LoggerManager } from '../utils/logging';
import { Model } from './base.models';
import { RoCrate } from './common.models';
import { RegistryWorkflow } from './registry.models';
import {
  AggregatedStatusStatsCollection,
  AggregatedStatusStatsItem,
  Status,
} from './stats.model';
import { Suite } from './suite.models';
import { TestBuild } from './testBuild.models';
import { User } from './user.modes';

// {
//   "created": "2026-01-28 00:32:44.429799",
//   "events": [
//     "ALL"
//   ],
//   "modified": "2026-01-28 00:32:44.429805",
//   "resource": {
//     "type": "workflow",
//     "uuid": "e854cff8-be3f-4c2a-a900-0390dd2d1fa9"
//   },
//   "user": {
//     "id": 1,
//     "username": "admin"
//   }
// }

export class WorkflowSubscription extends Model {
  created: number;
  modified: number;
  user: User;
  resource: { uuid: string; type: string };
  events: string[];
}

export class Workflow extends Model {
  uuid: string;
  name: string;
  public: boolean;
  latest_version: string;
  description: string;
  subscriptions: WorkflowSubscription[];
  _version_descriptors: WorkflowVersionDescriptor[] = [];
  _current_version: WorkflowVersion = null;
  _versions: { [name: string]: WorkflowVersion } = {};
  // __versions: { [name: string]: WorkflowVersion };
  created: any;
  modified: any;

  constructor(rawData?: any, skip?: string[]) {
    super();
    let versions: [] = rawData?.versions ?? [];
    // if ('versions' in rawData) delete rawData['versions'];
    // always skip versions property during update
    skip = skip || [];
    if (skip.indexOf('versions') === -1) skip.push('versions');
    this.update(rawData, skip);
    this.setNameFromProperty(rawData, 'name');
    this.updateDescriptors(versions, false);
  }

  public pickVersion(skip: string[] = null): WorkflowVersionDescriptor {
    this.logger.debug('Skip', skip);
    for (let v of this.versionDescriptors) {
      if (!skip || skip.length === 0) return v;
      else if (skip.indexOf(v.version) === -1) return v;
    }
    return null;
  }

  public findIndex(v: WorkflowVersion): number {
    return this.versions.findIndex(
      (obj) =>
        obj.uuid === v.uuid && obj.version['version'] === v.version['version']
    );
  }

  public set currentVersion(v: WorkflowVersion) {
    this._current_version = v;
    this.logger.debug('Updated current workflow version', v, this);
  }

  public get currentVersion(): WorkflowVersion {
    return this._current_version;
  }

  // private get _versions(): { [name: string]: WorkflowVersion } {
  //   if (!this.__versions) this.__versions = {};
  //   return this.__versions;
  // }

  public getVersion(version: string): WorkflowVersion {
    try {
      return this._versions[version];
    } catch (e) {
      return null;
    }
  }

  public addVersion(
    v: WorkflowVersion,
    setAsCurrent: boolean = false,
    setAsLatest?: boolean
  ) {
    if (v) {
      if (typeof v.version !== 'string') {
        this.logger.error('Invalid version format: ', v.version);
        throw new Error('Invalid version format');
      }
      this._versions[v.version] = v;
      v.workflow = this;
      if (setAsCurrent) this.currentVersion = v;
      if (!this.getVersionDescriptor(v.version)) {
        let data = { ...v.getRawData() };
        delete data['links'];
        delete data['name'];
        this.logger.debug('Data VERSION: ', v.version, data, this);
        this.addVersionDescriptor(data);
      }
    }
  }

  public removeVersion(
    version: WorkflowVersion | string,
    removeDescriptor: boolean = true
  ) {
    const v: WorkflowVersion =
      version instanceof WorkflowVersion ? version : this.getVersion(version);
    if (v && v.workflow == this) {
      delete this._versions[v.version['version']];
      v.workflow = null;
      if (removeDescriptor && this._version_descriptors) {
        let index = this._version_descriptors.findIndex(
          (d: WorkflowVersionDescriptor) => d.version === v.version['version']
        );
        if (this.currentVersion === v) {
          this.currentVersion = null;
        }
        if (index > -1) {
          this._version_descriptors.splice(index, 1);
        }
      }
    }
  }

  public set versions(versions: WorkflowVersion[]) {
    for (let v of versions) {
      this._versions[v.version] = v;
    }
  }

  public get versions(): WorkflowVersion[] {
    return Object.values(this._versions);
  }

  public updateDescriptors(versions: [], replaceExisting: boolean = false) {
    this._version_descriptors = replaceExisting
      ? []
      : this._version_descriptors || [];
    if (versions) {
      versions.forEach((v: any) => {
        // this.logger.error('Processing version descriptor: ', v);
        // v['version'] = v['version'] || v['version']['version'];
        // this.addVersion(new WorkflowVersion(v), false);
        // this._versions[v['version']['version']] = new WorkflowVersion(
        //   v,
        //   null,x
        //   null
        // );

        v['uuid'] = this._rawData['uuid'];
        v['name'] = this._rawData.version?.version;
        this._version_descriptors.push(new WorkflowVersionDescriptor(v));
      });
    }
  }

  public getVersionDescriptor(version: string): WorkflowVersionDescriptor {
    return this._version_descriptors.find((v) => v.version === version);
  }

  public addVersionDescriptor(version: object) {
    let vd = new WorkflowVersionDescriptor(version);
    if (vd.isLatest) {
      this._version_descriptors.forEach((v) => {
        v.isLatest = false;
      });
    }
    this._version_descriptors.push(vd);
  }

  public get versionDescriptors(): WorkflowVersionDescriptor[] {
    return this._version_descriptors;
  }
}

export class WorkflowVersion extends AggregatedStatusStatsItem {
  public: boolean;
  description?: string;
  _workflow: Workflow;
  // version: {
  //   version: string;
  //   authors: any[];
  //   submitter: object;
  //   ro_crate: {
  //     links: {
  //       download: string;
  //       metadata: string;
  //     };
  //     metadata: object;
  //   };
  //   links: {
  //     origin: string;
  //     based_on: string;
  //     registries: { [key: string]: string };
  //   };
  //   [key: string]: any;
  // };
  status: Status;
  _previous_versions: WorkflowVersionDescriptor[];
  registries: RegistryWorkflow[];
  _type: string;
  _rocrate: RoCrate;
  _suites: AggregatedStatusStatsCollection;
  private _latestBuilds: TestBuild[];
  editingMode: boolean = false;
  registry: any;
  registryLink: any;
  editSubscription: boolean = false;

  constructor(
    data: Object,
    status?: Object,
    suites?: AggregatedStatusStatsCollection
  ) {
    super(data);
    // Initialize suites collection
    // this.initSuitesCollection();

    // if (status) {
    //   this.status = new Status(status);
    // }
    // if (suites) {
    //   this._suites = suites;
    // }
    this.setName(data);
  }

  public set workflow(w: Workflow) {
    this._workflow = w;
  }

  public get workflow(): Workflow {
    return this._workflow;
  }

  public update(rawData: Object) {
    if (rawData) {
      const toSkip = ['suites', 'workflow'];
      if (typeof rawData['version'] !== 'string') {
        toSkip.push('version');
      }
      super.update(rawData, toSkip);
      this.setName(rawData);
    }
  }

  public setName(data: Object) {
    let rocIdentifier = this.rocIdentifier;
    this.setNameFromProperty(
      data,
      'name',
      rocIdentifier ? rocIdentifier : data['uuid']
    );
  }

  public get version(): string {
    return this._rawData.version?.version;
  }

  public get rocIdentifier(): string {
    let crate: RoCrate = this.roCrateMetadata;
    if (crate) {
      let mainEntity: object = crate.mainEntity;
      if (mainEntity) {
        return mainEntity['@id'];
      }
    }
    return null;
  }

  public get authors(): any[] {
    return this.rawData?.version?.authors || [];
  }

  public set authors(authors: any[]) {
    if (this.version) {
      this._rawData['authors'] = authors;
    }
  }

  public get type(): string {
    if (!this._type || this._type === undefined) {
      if (this._rawData && 'type' in this._rawData) {
        this._type = this._rawData['type'] as string;
      } else {
        let crate: RoCrate = this.roCrateMetadata;
        if (crate) {
          let mainEntity: object = crate.mainEntity;
          if (mainEntity) {
            let programminLanguage = crate.findGraphEntity(
              mainEntity['programmingLanguage']['@id']
            );
            if (programminLanguage) {
              this._type = this.normalizeWorkflowTypeName(
                ('' + programminLanguage['name']).toLowerCase()
              );
              return this._type;
            }
          }
        } else if (this.version) {
          this._type = 'unknown';
        }
      }
    }
    return this._type;
  }

  // protected get rawData(): any {
  //   return this._rawData;
  // }

  public get previousVersions(): WorkflowVersionDescriptor[] {
    return this._previous_versions;
  }

  public set previousVersions(versions: WorkflowVersionDescriptor[]) {
    if (!versions) return;
    this._previous_versions = [];
    for (let v of versions) {
      this._previous_versions.push(new WorkflowVersionDescriptor(v));
    }
  }

  private normalizeWorkflowTypeName(type: string): string {
    if (type === 'common workflow language') return 'cwl';
    if (type === 'unrecognized workflow type') return 'unknown';
    return type;
  }

  public get roCrateMetadata(): RoCrate {
    if (!this._rocrate) {
      // Try to extract RO-Crate metadata from raw data
      const roCrateRawData =
        this._rawData.version?.ro_crate?.metadata ||
        this._rawData.ro_crate?.metadata;
      if (!roCrateRawData) {
        this.logger.warn(
          'RO-Crate metadata not found in workflow version',
          this
        );
        return null;
      }

      // initialize RoCrate instance
      this._rocrate = new RoCrate(roCrateRawData);
    }
    // return RO-Crate instance
    return this._rocrate;
  }

  public get suites(): AggregatedStatusStatsCollection {
    return this._suites;
  }

  public set suites(suites: AggregatedStatusStatsCollection) {
    this._suites = suites;
    this.updateLatestBuilds();
    this.notifyChanges();
  }

  private initSuitesCollection() {
    this.logger.info(
      'Initializing suites collection for workflow version',
      this
    );
    if ('suites' in this._rawData) {
      const suites = new AggregatedStatusStatsCollection([]);
      for (let suiteData of this._rawData['suites'] as any[]) {
        let suite = new Suite(this, suiteData);
        suites.add(suite);
      }
      this.suites = suites;
    }
  }

  public get created(): number {
    return this._rawData.meta?.created;
  }

  public get modified(): number {
    return this._rawData.meta?.modified;
  }

  public set modified(m: number) {
    if (!this._rawData.meta) this._rawData.meta = {};
    this._rawData.meta['modified'] = m;
  }

  public asUrlParam() {
    return this.uuid;
  }

  public get typeIcon(): string {
    if (this.type === 'galaxy') return 'assets/img/logo/wf/GalaxyLogo.png';
    else if (this.type === 'snakemake')
      return 'assets/img/logo/wf/SnakeMakeLogo.png';
    else if (this.type === 'cwl') return 'assets/img/logo/wf/CwlLogo.png';
    else if (this.type === 'nextflow')
      return 'assets/img/logo/wf/NextFlowLogo.png';
    else if (this.type === 'jupyter')
      return 'assets/img/logo/wf/JupyterLogo.png';
    else if (this.type === 'knime') return 'assets/img/logo/wf/KnimeLogo.png';
    else if (this.type === 'shell script')
      return 'assets/img/logo/wf/ShellLogo.png';
    return 'assets/img/logo/wf/GenericWorkflowLogo.png';
  }

  public get typeIconSize(): number {
    if (this.type === 'galaxy') return 50;
    if (this.type === 'nextflow') return 40;
    else if (this.type === 'cwl') return 55;
    else if (this.typeIcon.endsWith('GenericWorkflowLogo.png')) return 48;
    return 45;
  }

  public get submitter(): object {
    return this.version ? this._rawData.version?.submitter : null;
  }

  public get githubOrigin(): boolean {
    return this.originLink && this.originLink.startsWith('https://github');
  }

  public get basedOnLink(): string {
    return this._rawData.version?.links?.based_on;
  }

  public get originLink(): string {
    return this._rawData.version?.links?.origin;
  }

  public getRegistryLink(registry: string) {
    try {
      return this._rawData.version?.links?.registries[registry];
    } catch (Exception) {
      return null;
    }
  }

  public get metadataLink(): string {
    return this._rawData.version?.ro_crate?.links?.metadata;
  }

  public getDownloadLink(apiBaseUrl: string = null): string {
    try {
      this.logger.info('Api base URL: ', apiBaseUrl);
      const originalLink = this._rawData.version?.ro_crate?.links?.download;
      this.logger.info('Original download link: ', originalLink);
      if (!apiBaseUrl) return originalLink;
      // parse the url to extract the path
      // const path = new URL(originalLink).pathname;
      const path = originalLink.replace(/^https?:\/\/[^\/]+/, '');
      this.logger.info('Relative path of RO-Crate: ', path);
      // build the download link using the api base url
      const downloadLink = apiBaseUrl + '/' + path;
      this.logger.info('Download link: ', downloadLink);
      return downloadLink;
    } catch (error) {
      this.logger.error('Error while getting download link: ', error);
      return null;
    }
  }

  get testInstances() {
    let instances = [];
    for (let s of this.suites.all) {
      for (let i of s['instances']['all']) instances.push(i);
    }
    return instances;
  }

  getStats() {
    return [];
  }

  public get latestTestBuilds(): TestBuild[] {
    return this.getLatestBuilds();
  }

  public getLatestBuilds(): TestBuild[] {
    return this._latestBuilds;
  }

  public updateLatestBuilds() {
    if (!this.suites) return null;
    let latestBuilds: TestBuild[] = [];
    for (let item of this.suites.all) {
      let suite: Suite = item as Suite;
      try {
        for (let inst of suite.instances.all) {
          for (let b of inst.latestBuilds) {
            latestBuilds.push(b);
          }
        }
      } catch (e) {
        this.logger.debug('Unable to load last builds');
        this._latestBuilds = [];
      }
    }

    this._latestBuilds = latestBuilds.sort((a, b) =>
      a.timestamp < b.timestamp || a.suite_uuid > b.suite_uuid ? 1 : -1
    );
  }
}

export class WorkflowVersionDescriptor extends Model {
  submitter: Object;

  uuid: string;
  version: string;

  public update(rawData: Object, skip: string[] = []) {
    super.update(rawData, ['submitter'].concat(skip || []));
  }

  // public get name(): string {
  //   return this._rawData['version'];
  // }

  // public set name(value: string) {
  //   this._rawData['version'] = value;
  // }

  // public get uuid(): string {
  //   return this._rawData['uuid'];
  // }

  // public set uuid(value: string) {
  //   this._rawData['uuid'] = value;
  // }

  // public get version(): string {
  //   return this._rawData['version'];
  // }

  public get isLatest(): boolean {
    return this._rawData['is_latest'];
  }

  public set isLatest(value: boolean) {
    this._rawData['is_latest'] = value;
  }

  public get links(): Object {
    return 'ro_crate' in this._rawData
      ? this._rawData['ro_crate']['links']
      : [];
  }
}

export class WorkflowsLoadingStatusOld {
  private _workflows: Array<{ uuid: string }>;
  private _loaded: { [key: string]: boolean } = {};

  constructor(workflows: Array<Workflow>) {
    this._workflows = workflows;
  }

  public get workflows(): Array<{ uuid: string }> {
    return this._workflows;
  }

  public setLoaded(uuid: string) {
    this._loaded[uuid] = true;
  }

  public get loaded(): Array<{ uuid: string }> {
    return this._workflows.filter((w) => w.uuid in this._loaded);
  }

  public get completionPercentage(): number {
    return Math.floor(
      (Object.keys(this._loaded).length / this._workflows.length) * 100
    );
  }
}

export class WorkflowsLoadingStatus {
  private _totalWorkflows: number;
  // private _workflows: Array<{ uuid: string }>;
  private _loaded: { [key: string]: boolean } = {};
  private logger: Logger = LoggerManager.create('WorkflowsLoadingStatus');

  constructor(totalWorkflows: number) {
    this._totalWorkflows = totalWorkflows;
  }

  public set totalWorkflows(value: number) {
    this._totalWorkflows = value;
  }

  public get totalWorkflows(): number {
    return this._totalWorkflows;
  }

  // public get workflows(): Array<{ uuid: string }> {
  //   return this._workflows;
  // }

  public setLoaded(workflow: { uuid: string; version?: string }) {
    this.logger.debug('Workflow loaded: ', workflow.uuid);
    this._loaded[workflow.uuid] = true;
  }

  public get loaded(): Array<{ uuid: string; version?: string }> {
    return Object.keys(this._loaded).map((k) => ({ uuid: k }));
  }

  public get completionPercentage(): number {
    return Math.floor(
      (Object.keys(this._loaded).length / this._totalWorkflows) * 100
    );
  }
}

export class WorkflowRegistrationStatus {
  // Define status constants
  static readonly PENDING = 'pending';
  static readonly INITIALIZING = 'initializing';
  static readonly REGISTERING = 'registering';
  static readonly CONFIGURING = 'configuring';
  static readonly VALIDATING = 'validating';
  static readonly FINALIZING = 'finalizing';
  static readonly COMPLETED = 'completed';
  static readonly FAILED = 'failed';

  // Define possible statuses
  status:
    | 'error'
    | 'failed'
    | 'pending'
    | 'initializing'
    | 'registering'
    | 'configuring'
    | 'validating'
    | 'finalizing'
    | 'completed';

  // Optional detailed message
  detail?: string;

  // Job identifier
  job_id: string;
  progress?: number;

  // Timestamps
  created: number;
  modified: number;

  // Data related to the workflow being registered
  workflow: {
    uuid: string;
    version: string;
    name: string;
    public: boolean;
    rocrate?: string;
    authorization?: any;
  };
  static fromJobUpdateMessage(message: any): WorkflowRegistrationStatus {
    // Example of jobUpdate event messages:
    //   {
    //     "created": 1769072359.007655,
    //     "data": {
    //         "authorization": null,
    //         "identifier": "123e4567-e89b-12d3-a456-426614174000",
    //         "name": "myWorkflow",
    //         "public": false,
    //         "rocrate": "UEsDBBQAAAAIABCgNVwZItcI1gAAAEUBAAAMAAAAQ0hBTkdFTE…tZGF0YS9tcHJvLnBkYlBLBQYAAAAACgAKALQCAACliAQAAAA="
    //     },
    //     "job_id": "8709bdbb-9e94-45c4-88cc-0cbc91364b3e",
    //     "listening_rooms": ["1"],
    //     "modified": 1769072359.007681,
    //     "status": "pending",
    //     "type": "workflow_registration"

    let status = new WorkflowRegistrationStatus();
    status.status = WorkflowRegistrationStatus.PENDING;
    if (message.status) {
      switch (message.status) {
        case 'waiting':
          status.status = WorkflowRegistrationStatus.PENDING;
          break;
        case 'initializing':
          status.status = WorkflowRegistrationStatus.INITIALIZING;
          break;
        case 'processing':
          status.status = WorkflowRegistrationStatus.REGISTERING;
          break;
        case 'configuring':
          status.status = WorkflowRegistrationStatus.CONFIGURING;
          break;
        case 'validating':
          status.status = WorkflowRegistrationStatus.VALIDATING;
          break;
        case 'finalizing':
          status.status = WorkflowRegistrationStatus.FINALIZING;
          break;
        case 'completed':
          status.status = WorkflowRegistrationStatus.COMPLETED;
          break;
        default:
          status.status = WorkflowRegistrationStatus.PENDING;
      }
    }
    status.detail = message.detail || null;
    status.job_id = message.job_id;
    status.created = message.created;
    status.modified = message.modified;
    status.workflow = message.data;
    return status;
  }
}

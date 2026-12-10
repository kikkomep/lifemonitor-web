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
  AfterViewChecked,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  effect,
  inject,
  untracked,
} from '@angular/core';

import {
  Workflow,
  WorkflowVersion,
  WorkflowVersionDescriptor,
} from 'src/app/models/_workflow.model';
import { WorkflowIndex } from 'src/app/services/workflow.model';
import { Logger, LoggerManager } from 'src/app/utils/logging';
import { WorkflowsStore } from 'src/app/store/workflow.store';

@Component({
  selector: 'workflow-version-selector',
  templateUrl: './workflow-version-selector.component.html',
  styleUrls: ['./workflow-version-selector.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class WorkflowVersionSelectorComponent
  implements OnInit, OnChanges, OnDestroy, AfterViewChecked {
  private _workflow: Workflow;
  private _versions_map: { [name: string]: WorkflowVersionDescriptor };

  private _workflow_version: WorkflowVersionDescriptor;

  versions: WorkflowVersionDescriptor[];

  _selectedVersion: WorkflowVersionDescriptor;

  @Input() selectorClass: string = '';
  @Input() selectorWidth: string = 'fit-content';
  @Input() labelInLine: boolean = false;
  @Input() showLabel: boolean = true;
  @Output() workflow_version = new EventEmitter<WorkflowVersion>();
  @Output() loadingWorkflowVersion = new EventEmitter<Workflow>();

  private reloading: boolean = false;

  // initialize logger
  private logger: Logger = LoggerManager.create(
    'WorkflowVersionSelectorComponent'
  );

  readonly store = inject(WorkflowsStore);
  private _workflowUuid: string | null = null;

  constructor(private cdRef: ChangeDetectorRef) {
    // Listen for changes to selected version from the store
    effect(() => {
      const selectedVersions = this.store.selectedVersions();
      const uuid = untracked(() => this._workflowUuid);
      if (uuid && selectedVersions[uuid]) {
        const selectedVersion = this.versions?.find(
          (v) => v.version === selectedVersions[uuid]
        );
        if (selectedVersion && selectedVersion !== this._selectedVersion) {
          this._selectedVersion = selectedVersion;
          this.cdRef.detectChanges();
        }
      }
    });
  }

  ngOnInit(): void {}

  ngOnChanges(changes: SimpleChanges): void {
    this.logger.debug('Change detected');
  }

  ngOnDestroy(): void {
    // Cleanup if needed
  }

  ngAfterViewChecked(): void {}

  private sortVersions(
    a: WorkflowVersionDescriptor,
    b: WorkflowVersionDescriptor
  ): number {
    try {
      const dateA = parseInt(a.version);
      const dateB = parseInt(b.version);
      if (dateA && dateB) {
        return dateA - dateB;
      }
    } catch (e) {
      // Ignore errors
    }

    // Try to parse as semver
    const semverRegex = /^(\d+)(\.(\d+)(\.(\d+)))(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
    const matchA = a.version.match(semverRegex);
    const matchB = b.version.match(semverRegex);

    // If both are valid semver, compare numerically
    if (matchA && matchB) {
      const [, majorA, , minorA, , patchA] = matchA.map(
        (x) => parseInt(x) || 0
      );
      const [, majorB, , minorB, , patchB] = matchB.map(
        (x) => parseInt(x) || 0
      );

      if (majorA !== majorB) return majorA - majorB;
      if (minorA !== minorB) return minorA - minorB;
      if (patchA !== patchB) return patchA - patchB;
      return 0;
    }

    // Fallback to string comparison
    return a.version > b.version ? 1 : -1;
  }

  @Input()
  set workflow(w: Workflow | WorkflowIndex) {
    this.logger.debug('Setting workflow version: ', w);

    // Guard clause: ensure workflow is defined
    if (!w) {
      this.logger.warn('Received undefined workflow, skipping initialization');
      return;
    }

    this._workflow = w as Workflow;
    this._workflowUuid = w.uuid;
    this._versions_map = {};

    // Handle both legacy Workflow model (with versionDescriptors) and new WorkflowIndex model (with versions array)
    let versionDescriptors: WorkflowVersionDescriptor[] = [];

    if ('versionDescriptors' in w && w.versionDescriptors) {
      // Legacy Workflow model
      versionDescriptors = w.versionDescriptors;
    } else if ('versions' in w && Array.isArray(w.versions)) {
      // New WorkflowIndex model - create descriptors from version strings
      const versions = w.versions as any[];
      versionDescriptors = versions.map((v: any) => {
        const versionStr = typeof v === 'string' ? v : v.version || v;
        // Only mark as latest if it matches the workflow's latest_version property
        const wfIndex = w as WorkflowIndex;
        const isLatest = wfIndex.latest_version
          ? versionStr === wfIndex.latest_version
          : false;
        return new WorkflowVersionDescriptor({
          uuid: w.uuid,
          version: versionStr,
          isLatest: isLatest,
          name: versionStr,
        });
      });
    }

    this.versions = versionDescriptors.sort((a, b) => this.sortVersions(b, a));

    this.versions.forEach(
      (v: WorkflowVersionDescriptor) => (this._versions_map[v.version] = v)
    );

    // Always get selected version from store
    const selectedVersions = this.store.selectedVersions();
    const currentVersionStr =
      selectedVersions[w.uuid] || this.versions[0]?.version || null;

    if (currentVersionStr) {
      this._selectedVersion = this.versions.find(
        (v) => v.version === currentVersionStr
      );
    }

    this.logger.debug('Version map:', this._versions_map);
    this.cdRef.detectChanges();
  }

  get workflow(): Workflow {
    return this._workflow;
  }

  public get selectedVersion(): WorkflowVersionDescriptor {
    return this._selectedVersion;
  }

  public set selectedVersion(v: WorkflowVersionDescriptor) {
    this.logger.warn('Setting selected version:', v);
    this._selectedVersion = v;

    // Trigger loading of the selected workflow version using the new store
    this.store.selectVersion(this.workflow.uuid, v.version);
    this.store.loadVersion(this.workflow.uuid, v.version);

    // Try to get the version from workflow if available (legacy model)
    let version: WorkflowVersion | null = null;
    if (this.workflow instanceof Workflow) {
      version = this.workflow.getVersion(this._selectedVersion.version);
    }

    // Emit the version change
    if (version) {
      this.workflow_version.emit(version);
    }

    this.cdRef.detectChanges();
  }

  public isLoading(): boolean {
    return false;
    // return (
    //   this.appService.isLoadingWorkflow(this.workflow.uuid) && !this.reloading
    // );
  }
}

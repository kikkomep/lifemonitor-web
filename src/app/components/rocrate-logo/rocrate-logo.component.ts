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

import { Component, Input, OnInit, computed, inject } from '@angular/core';
import { WorkflowVersion } from 'src/app/models/_workflow.model';
import { Logger, LoggerManager } from 'src/app/utils/logging';
import { AppService } from 'src/app/utils/services/app.service';
import { AppConfigService } from 'src/app/utils/services/config.service';
import { WorkflowsStore } from 'src/app/store/workflow.store';
import { makeVersionKey } from 'src/app/services/workflow.model';

declare var $: any;

@Component({
  selector: 'rocrate-logo',
  templateUrl: './rocrate-logo.component.html',
  styleUrls: ['./rocrate-logo.component.scss'],
  standalone: false,
})
export class RocrateLogoComponent implements OnInit {
  // Support both old and new approach
  @Input() workflow: WorkflowVersion;
  @Input() uuid: string;
  @Input() version: string;

  private _availableForDownload: boolean = false;

  // Inject the new store
  readonly store = inject(WorkflowsStore);

  // initialize logger
  private logger: Logger = LoggerManager.create('RocrateLogoComponent');

  // Computed workflow data
  readonly workflowData = computed(() => {
    // If old workflow input is provided, use it
    if (this.workflow) {
      return this.workflow;
    }

    // Otherwise use the new store
    if (!this.uuid || !this.version) return null;

    const key = makeVersionKey(this.uuid, this.version);
    const cached = this.store.versions()[key];
    return cached?.data || null;
  });

  constructor(
    private appConfig: AppConfigService,
    private appService: AppService
  ) {}

  ngOnInit(): void {
    this._availableForDownload = false;

    const wf = this.workflowData();
    if (wf) {
      // For old workflow model - check if it has the required method
      if (wf.getDownloadLink && this.appService.checkROCrateAvailability) {
        this.appService
          .checkROCrateAvailability(wf as WorkflowVersion)
          .subscribe((active: boolean) => {
            this._availableForDownload = active;
          });
      } else {
        // For new store data - assume available
        this._availableForDownload = true;
      }
    }
  }

  public get roCrateDownloadUrl(): string {
    const wf = this.workflowData();
    if (!wf) return '';

    // For old workflow model
    if (wf.getDownloadLink) {
      return wf.getDownloadLink(this.appConfig.apiBaseUrl);
    }

    // For new store data - construct URL manually
    const version =
      typeof wf.version === 'string' ? wf.version : wf.version?.version;
    return `${this.appConfig.apiBaseUrl}/workflows/${wf.uuid}/version/${version}/ro-crate`;
  }

  public get availableForDownload(): boolean {
    return this._availableForDownload;
  }

  public downloadROCrate() {
    const wf = this.workflowData();
    if (!wf) return false;

    this.logger.debug('Downloading RO-Crate of workflow ', wf);

    // For old workflow model
    if (this.workflow && this.appService.downloadROCrate) {
      this.appService.downloadROCrate(this.workflow);
      return true;
    }

    // For new store data - open download URL
    const url = this.roCrateDownloadUrl;
    if (url) {
      window.open(url, '_blank');
      return true;
    }

    return false;
  }
}

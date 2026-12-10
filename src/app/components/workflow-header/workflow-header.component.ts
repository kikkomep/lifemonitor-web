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
import { ToastrService } from 'ngx-toastr';
import { WorkflowsStore } from 'src/app/store/workflow.store';
import { Suite } from 'src/app/models/suite.models';
import { WorkflowVersion } from 'src/app/models/_workflow.model';
import { AppService } from 'src/app/utils/services/app.service';
import { AppConfigService } from 'src/app/utils/services/config.service';
import { makeVersionKey } from 'src/app/services/workflow.model';
import { Logger, LoggerManager } from 'src/app/utils/logging';

@Component({
  selector: 'workflow-header',
  templateUrl: './workflow-header.component.html',
  styleUrls: ['./workflow-header.component.scss'],
  standalone: false,
})
export class WorkflowHeaderComponent implements OnInit {
  // New inputs for the new store-based approach
  @Input() uuid: string;
  @Input() version: string;
  @Input() suite: Suite;

  // Keep old input for backward compatibility during transition
  @Input() workflow: WorkflowVersion;

  // Inject the new store
  readonly store = inject(WorkflowsStore);

  // Initialize logger
  private logger: Logger = LoggerManager.create('WorkflowHeaderComponent');

  // Computed workflow data from new store
  readonly workflowData = computed(() => {
    // If old workflow input is provided, use it (backward compatibility)
    if (this.workflow) {
      return this.workflow;
    }

    // Otherwise use the new store
    if (!this.uuid || !this.version) return null;

    const key = makeVersionKey(this.uuid, this.version);
    const cached = this.store.versions()[key];
    const data = cached?.data || null;

    if (data) {
      this.logger.debug('Workflow data loaded:', {
        name: data.name,
        hasOriginLink: !!data.originLink,
        originLink: data.originLink,
        hasAuthors: !!(data.authors && data.authors.length > 0),
        authorsCount: data.authors?.length || 0,
        hasRegistries: !!(data.registries && data.registries.length > 0),
        registriesCount: data.registries?.length || 0,
        ro_crate: data.ro_crate,
        allKeys: Object.keys(data),
      });
    }

    return data;
  });

  // Helper method to decode URL-encoded strings (copied from dashboard)
  private decodeEncodedString(str: string): string {
    if (!str) return str;
    try {
      // Try to decode if it looks like URL encoded
      if (str.includes('%')) {
        return decodeURIComponent(str);
      }
      return str;
    } catch (e) {
      return str;
    }
  }

  // Computed properties for template
  readonly workflowName = computed(() => {
    const name = this.workflowData()?.name || '';
    return this.decodeEncodedString(name);
  });
  readonly workflowUuid = computed(
    () => this.workflowData()?.uuid || this.uuid
  );
  readonly workflowVersion = computed(() => {
    const v = this.workflowData()?.version;
    return typeof v === 'string' ? v : v?.version || this.version;
  });
  readonly workflowType = computed(() => this.workflowData()?.type || '');
  readonly workflowStatus = computed(() => {
    const data = this.workflowData();
    const status = data?.status;

    // Check if there are no suites
    const suitesStats = (data as any)?.suites_stats;
    const hasNoSuites =
      !suitesStats ||
      (!suitesStats.all_passing?.length &&
        !suitesStats.some_passing?.length &&
        !suitesStats.all_failing?.length);

    if (hasNoSuites) {
      return 'not_available';
    }

    if (typeof status === 'string') return status;
    if (status && typeof status === 'object') {
      return (
        status['aggregate_test_status'] || status['status'] || 'not_available'
      );
    }
    return 'not_available';
  });
  readonly workflowColor = computed(() => this.workflowData()?.color || 'gray');
  readonly workflowStatusIcon = computed(
    () => this.workflowData()?.statusIcon || ''
  );
  readonly workflowOriginLink = computed(() => {
    const data = this.workflowData();
    if (!data) return '';

    // Try direct property first
    if (data.originLink) {
      return data.originLink;
    }

    // Try ro_crate structure (handle both snake_case names)
    const roCrate = (data as any)._rocrate || (data as any).ro_crate;
    if (roCrate?.links?.origin) {
      return roCrate.links.origin;
    }

    return '';
  });
  readonly workflowSubmitter = computed(() => {
    const submitter = this.workflowData()?.submitter;
    if (!submitter) return null;
    // Handle both old and new format
    return {
      username:
        (submitter as any).username || (submitter as any).name || 'Unknown',
    };
  });
  readonly workflowAuthors = computed(() => this.workflowData()?.authors || []);
  readonly workflowRegistries = computed(
    () => this.workflowData()?.registries || []
  );
  readonly firstRegistry = computed(() => {
    const registries = this.workflowRegistries();
    return registries && registries.length > 0 ? registries[0] : null;
  });
  readonly workflowIsPublic = computed(
    () => this.workflowData()?.public || false
  );
  readonly workflowCreated = computed(() => this.workflowData()?.created || '');
  readonly workflowModified = computed(
    () => this.workflowData()?.modified || ''
  );
  readonly workflowTypeIcon = computed(
    () => this.workflowData()?.typeIcon || null
  );
  readonly workflowBasedOnLink = computed(
    () => (this.workflowData() as any)?.basedOnLink || ''
  );
  readonly workflowGithubOrigin = computed(
    () => (this.workflowData() as any)?.githubOrigin || false
  );
  readonly isLoading = computed(() => {
    if (!this.uuid || !this.version) return false;
    const key = makeVersionKey(this.uuid, this.version);
    return this.store.loadingVersions()[key] || false;
  });

  // Helper method for registry links
  getRegistryLink(identifier: string): string {
    const wf = this.workflowData();
    if (!wf) return '';

    // Try registryLinks object first (from mapped workflow)
    const registryLinks = (wf as any).registryLinks;
    if (registryLinks && registryLinks[identifier]) {
      return registryLinks[identifier];
    }

    // Try old method
    if ((wf as any).getRegistryLink) {
      return (wf as any).getRegistryLink(identifier);
    }

    // Find registry in registries array and use its URL
    const registries = (wf as any).registries || [];
    const registry = registries.find(
      (r: any) => r.identifier === identifier || r.id === identifier
    );
    if (registry && (registry.url || registry.external_link || registry.link)) {
      return registry.url || registry.external_link || registry.link;
    }

    // Fallback (should not happen)
    return '';
  }

  constructor(
    private appConfig: AppConfigService,
    private appService: AppService,
    private toastService: ToastrService
  ) {}

  ngOnInit(): void {
    // If using new store approach, ensure workflow is loaded
    if (!this.workflow && this.uuid && this.version) {
      this.store.selectVersion(this.uuid, this.version);
    }
  }

  public get roCrateDownloadUrl(): string {
    const wf = this.workflowData();
    if (!wf) return '';
    // For old workflow model
    if (wf.getDownloadLink) {
      return wf.getDownloadLink(this.appConfig.apiBaseUrl);
    }
    // For new store data
    return `${this.appConfig.apiBaseUrl}/workflows/${wf.uuid}/version/${wf.version}/ro-crate`;
  }

  public checkDownloadAvailability(): boolean {
    const wf = this.workflowData();
    if (!wf) return false;
    // For old workflow model
    if (this.appService.checkROCrateAvailability) {
      return true; // Simplified for now
    }
    return true;
  }

  public downloadROCrate() {
    const wf = this.workflowData();
    if (!wf) return false;

    // For old workflow model
    if (this.workflow && this.appService.downloadROCrate) {
      this.appService.downloadROCrate(this.workflow);
      return true;
    }

    // For new store data - open download link
    const url = this.roCrateDownloadUrl;
    if (url) {
      window.open(url, '_blank');
      return true;
    }
    return false;
  }

  // Copy text to clipboard
  public copyToClipboard(text: string, label: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        this.logger.info(`${label} copied to clipboard: ${text}`);
        this.toastService.success(`${label} copied to clipboard!`, '', {
          timeOut: 2000,
        });
      })
      .catch((err) => {
        this.logger.error('Failed to copy:', err);
        this.toastService.error('Failed to copy', '', { timeOut: 2000 });
      });
  }
}

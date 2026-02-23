// workflow-api.service.ts
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, Observable, tap } from 'rxjs';
import {
  WorkflowIndex,
  WorkflowVersionDetails,
  WorkflowStatus,
  GlobalWorkflowStats,
  WorkflowVersionId,
} from './workflow.model';
import { ROCrate } from '../models/rocrate.model';
import { WorkflowVersion } from '../models/workflow.model';
import {
  LocalWorkflowROCrateDTO,
  RegistryWorkflowROCrateDTO,
  RemoteWorkflowROCrateDTO,
} from '../models/dto/register-workflow.dto';

@Injectable({ providedIn: 'root' })
export class WorkflowApiService {
  private http = inject(HttpClient);

  // Get index of all workflows with their versions
  getIndex(noCache: boolean = false): Observable<WorkflowIndex[]> {
    const options = noCache
      ? { headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } }
      : {};
    return this.http
      .get<WorkflowIndex[]>(
        '/api/workflows?versions=true&subscriptions=true',
        options
      )
      .pipe(
        map((workflows) => workflows['items'] || workflows) // Adjust if wrapped
      );
  }

  // Search by status - returns list of versioned workflow IDs
  searchByStatus(status?: WorkflowStatus): Observable<WorkflowVersionId[]> {
    const mappedStatus = status === 'unknown' ? 'not_available' : status;

    return this.http
      .get<WorkflowVersionId[]>('/api/workflows', {
        params: { filter_by_status: mappedStatus ?? '' },
      })
      .pipe(
        map((workflows) => {
          return (
            workflows['items'].map((item: any) => ({
              uuid: item.uuid,
              version: item.latest_version,
            })) || workflows
          );
        })
      );
  }

  // Get details of a specific version
  getVersion(
    uuid: string,
    version: string
  ): Observable<WorkflowVersionDetails> {
    return this.http
      .get<WorkflowVersionDetails>(
        `/api/workflows/${uuid}/versions/${version}?status=true&versions=true&builds=true&instances=true&subscriptions=true&ro_crate=true`
      )
      .pipe(
        map((details: any) => {
          if (!details.uuid || !details.version) {
            throw new Error('Invalid workflow version data received from API');
          }
          return new WorkflowVersion(details);
        })
      );
  }

  // Get all stats at once (global stats)
  getGlobalStats(): Observable<GlobalWorkflowStats> {
    return this.http.get<GlobalWorkflowStats>('/api/workflows?stats=true').pipe(
      map((stats: any) => {
        const statistics: any = stats.statistics;
        if (!statistics) {
          throw new Error('Invalid stats format received from API');
        }
        return {
          updated_at: statistics.updated_at || '',
          workflows: statistics.workflows || 0,
          workflow_versions: statistics.workflow_versions || 0,
          test_suites: statistics.test_suites || 0,
          test_instances: statistics.test_instances || 0,
          public_workflows: statistics.public_workflows || 0,
          private_workflows: statistics.private_workflows || 0,
          items: statistics.items || {},
          workflows_by_status: {
            all_passing: statistics.workflows_by_status.all_passing || 0,
            some_passing: statistics.workflows_by_status.some_passing || 0,
            all_failing: statistics.workflows_by_status.all_failing || 0,
            not_available: statistics.workflows_by_status.not_available || 0,
          },
        };
      }) // Adjust if wrapped
    );
  }

  // Get user's subscribed workflows with stats
  getUserSubscribedWorkflows(): Observable<{
    workflows: WorkflowIndex[];
    stats: GlobalWorkflowStats;
  }> {
    return this.http
      .get<any>(
        '/api/users/current/workflows?subscriptions=true&subscriptions_only=true&stats=true'
      )
      .pipe(
        map((response: any) => {
          const workflows = response.items || [];
          const statistics = response.statistics;

          // Extract stats if available
          const stats: GlobalWorkflowStats = statistics
            ? {
                updated_at: statistics.updated_at || '',
                workflows: statistics.workflows || 0,
                workflow_versions: statistics.workflow_versions || 0,
                test_suites: statistics.test_suites || 0,
                test_instances: statistics.test_instances || 0,
                public_workflows: statistics.public_workflows || 0,
                private_workflows: statistics.private_workflows || 0,
                workflows_by_status: {
                  all_passing: statistics.workflows_by_status?.all_passing || 0,
                  some_passing:
                    statistics.workflows_by_status?.some_passing || 0,
                  all_failing: statistics.workflows_by_status?.all_failing || 0,
                  not_available:
                    statistics.workflows_by_status?.not_available || 0,
                },
              }
            : {
                updated_at: '',
                workflows: workflows.length,
                workflow_versions: 0,
                test_suites: 0,
                test_instances: 0,
                public_workflows: 0,
                private_workflows: 0,
                workflows_by_status: {
                  all_passing: 0,
                  some_passing: 0,
                  all_failing: 0,
                  not_available: workflows.length,
                },
              };

          return { workflows, stats };
        })
      );
  }

  // Update workflow metadata (name, visibility, subscriptions)
  updateWorkflow(
    uuid: string,
    data: { name?: string; public?: boolean; subscriptions?: any[] }
  ): Observable<any> {
    return this.http.put(`/api/workflows/${uuid}`, data);
  }

  // Delete workflow
  deleteWorkflow(uuid: string): Observable<any> {
    return this.http.delete(`/api/workflows/${uuid}`);
  }

  // Delete workflow version
  deleteWorkflowVersion(uuid: string, version: string): Observable<any> {
    return this.http.delete(`/api/workflows/${uuid}/versions/${version}`);
  }

  // Subscribe to workflow
  subscribeToWorkflow(uuid: string): Observable<any> {
    return this.http.post(`/api/workflows/${uuid}/subscribe`, {});
  }

  // Unsubscribe from workflow
  unsubscribeFromWorkflow(uuid: string): Observable<any> {
    return this.http.post(`/api/workflows/${uuid}/unsubscribe`, {});
  }

  // Register a local RO-Crate workflow (SYNCHRONOUS - no async job)
  registerLocalWorkflowROCrate(
    workflow: LocalWorkflowROCrateDTO
  ): Observable<any> {
    const data = {
      uuid: workflow.uuid,
      name: workflow.name || '',
      version: workflow.version,
      public: workflow.public,
      rocrate: workflow.rocrate,
      // Note: async: true removed - using synchronous registration
    };

    return this.http.post('/api/users/current/workflows', data);
  }

  // Register a workflow from a registry
  registerRegistryWorkflowROCrate(
    workflow: RegistryWorkflowROCrateDTO
  ): Observable<any> {
    return this.http.post(
      `/api/registries/${workflow.workflow.registry.uuid}/workflows`,
      {
        // registry_id: workflow.workflow.registry.uuid,
        identifier: workflow.workflow.identifier,
        version: workflow.version,
        name: workflow.name,
        public: workflow.public,
      }
    );
  }

  // Register a remote RO-Crate workflow
  registerRemoteWorkflowROCrate(
    workflow: RemoteWorkflowROCrateDTO
  ): Observable<any> {
    return this.http.post('/api/users/current/workflows', {
      uuid: workflow.uuid,
      name: workflow.name,
      version: workflow.version,
      public: workflow.public,
      roc_link: workflow.url,
      authorization: workflow.authorization,
    });
  }

  // Helper method to convert base64 to blob
  private base64ToBlob(base64: string): Blob {
    const byteCharacters = atob(base64);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    return new Blob([byteArray], { type: 'application/zip' });
  }
}

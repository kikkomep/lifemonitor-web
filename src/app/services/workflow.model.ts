// workflow.model.ts
// Modelli per Workflow e WorkflowVersion basati sui modelli esistenti

export type WorkflowStatus =
  | 'all_passing'
  | 'some_passing'
  | 'all_failing'
  | 'unknown';

// Legacy status per workflow singolo (usato in WorkflowVersionStats)
export type WorkflowVersionStatus = 'passed' | 'failing' | 'unknown';

// Workflow base con UUID
export interface WorkflowIndex {
  uuid: string;
  name: string;
  versions: string[]; // Lista delle versioni disponibili
  latest_version?: string; // The version marked as latest
  public?: boolean; // Whether the workflow is public
  subscriptions?: WorkflowSubscription[]; // User subscriptions to this workflow
  created?: string; // Creation date for sorting
  modified?: string; // Last modification date for sorting
}

// Subscription info
export interface WorkflowSubscription {
  user: {
    id: string;
    username?: string;
  };
  created?: string;
}

// Visibility filter type
export type WorkflowVisibilityFilter =
  | 'all'
  | 'public'
  | 'private'
  | 'subscribed';

// Identificativo univoco di una versione
export interface WorkflowVersionId {
  uuid: string;
  version: string;
}

// Status object structure from API
export interface WorkflowStatusObject {
  aggregate_test_status: string;
  // Other status properties can be added here
}

// Dettagli di una specifica versione
export interface WorkflowVersionDetails {
  [x: string]: any;
  uuid: string;
  version: string | { version: string }; // Can be string or object with version property
  name: string;
  description?: string;
  created: string;
  modified: string;
  public: boolean;
  subscriptions?: WorkflowSubscription[];
  status?: WorkflowVersionStatus | WorkflowStatusObject; // Can be string or object with aggregate_test_status
  test_suites?: number;
  test_instances?: number;
  latest_build?: {
    id: string;
    status: string;
  created: string | number;
  modified: string | number;
  };
  ro_crate?: {
    metadata: object;
    links?: {
      origin?: string;
      registries?: any[];
    };
  };
  // Computed property to extract aggregated status
  aggregatedStatus?: string;
  // Extended properties for template compatibility
  workflow?: WorkflowIndex;
  type?: string;
  typeIcon?: string | null;
  typeIconSize?: number;
  statusText?: string;
  statusIcon?: string;
  class?: string;
  originLink?: string;
  submitter?: any;
  authors?: any[];
  registries?: any[];
  suites?: { all: any[] };
  registry?: any;
  registryLink?: any;
  editingMode?: boolean;
  editSubscription?: boolean;
  // Methods (as optional function properties for compatibility)
  asUrlParam?: () => string;
  getRegistryLink?: (identifier: string) => string;
  getLatestBuilds?: () => any[];
}

export interface WorkflowVersionStats {
  uuid: string;
  version: string;
  status: WorkflowVersionStatus; // Stato della singola versione
  successRate: number;
  lastCheck: string;
}

// Versione cached con TTL
export interface CachedWorkflowVersion {
  data: WorkflowVersionDetails;
  fetchedAt: number;
  loading: boolean;
}

// Global stats - single object containing all workflows stats
export interface GlobalWorkflowStats {
  // items: Record<string, WorkflowVersionStats>; // key: "uuid::version"
  public_workflows: number;
  private_workflows: number;
  test_instances: number;
  test_suites: number;
  workflow_versions: number;
  workflows: number;
  workflows_by_status: {
    all_passing: number;
    some_passing: number;
    all_failing: number;
    not_available: number;
  };
  updated_at: string;
}

export interface FullWorkflowVersion extends WorkflowVersionDetails {
  // stats?: WorkflowVersionStats;
  statsLoading?: boolean;
}

// Helper per creare chiavi
export const makeVersionKey = (uuid: string, version: string): string =>
  `${uuid}::${version}`;

export const parseVersionKey = (key: string): WorkflowVersionId => {
  const parts = key.split('::');
  return { uuid: parts[0], version: parts[1] || 'latest' };
};

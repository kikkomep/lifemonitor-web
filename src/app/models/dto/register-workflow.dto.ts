import { RegistryWorkflow } from '../registry.models';
import { v4 as uuidv4 } from 'uuid';

export class BaseWorkflowDTO {
  name?: string;
  version: string;
  public: boolean = false;
}

export class RegistryWorkflowROCrateDTO extends BaseWorkflowDTO {
  // TODO: check if can use the workflow identifier directly
  workflow: RegistryWorkflow;
  // Optional: if not provided, the latest version
  // of the workflow in the registry will be used
  version: string = null;
}

export class LocalWorkflowROCrateDTO extends BaseWorkflowDTO {
  uuid: string = uuidv4();
  rocrate: string;
}

export class RemoteWorkflowROCrateDTO extends BaseWorkflowDTO {
uuid: string = uuidv4();
  url: string;
  authorization?: string;
}

export const RELATIONAL_WORKFLOW_WRITES_AVAILABLE = false;
export const WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE =
  "This action is unavailable until the configured cloud service provides relational workflow tables and role-enforcing policies.";

export function rejectUnbackedWorkflowWrite(): never {
  throw new Error(WORKFLOW_PERSISTENCE_BLOCKED_MESSAGE);
}

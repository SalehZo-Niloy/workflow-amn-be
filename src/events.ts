import { EventEmitter } from 'events';

class WorkflowEventEmitter extends EventEmitter {}
export const workflowEvents = new WorkflowEventEmitter();

export const EVENTS = {
  CASE_TRANSITIONED: 'case.transitioned'
};

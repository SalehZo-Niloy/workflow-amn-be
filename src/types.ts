export type StateType = 'Draft' | 'Submitted' | 'Initial Review' | 'Underwriting' | 'Credit Check' | 'Compliance' | 'Committee' | 'Approved' | 'Rejected' | 'Rework';

export interface WorkflowState {
  name: string;
  type: 'start' | 'intermediate' | 'end';
  allowedTransitions: string[];
  sla?: {
    durationMinutes: number;
    action?: string; // 'notify', 'auto-transition'
    slaTransition?: string;
  };
  fieldVisibility?: {
    [role: string]: {
      visible: string[];
      readonly: string[];
    };
  };
}

export interface WorkflowTransition {
  name: string;
  from: string;
  to: string;
  requiredRole?: string[];
  conditions?: {
    field: string;
    operator: 'eq' | 'neq' | 'gt' | 'lt' | 'contains';
    value: any;
  }[];
  validators?: {
    type: 'required' | 'regex' | 'custom';
    field: string;
    rule?: string;
  }[];
  postFunctions?: string[]; // e.g., 'sendEmail', 'updateSLA'
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  version: number;
  status: 'draft' | 'published' | 'archived';
  states: WorkflowState[];
  transitions: WorkflowTransition[];
}

export interface Task {
  id: string;
  caseId: string;
  name: string;
  assignedTo?: string; // User ID
  assignedGroup?: string; // Group ID
  status: 'Open' | 'Completed';
  createdAt: string;
  dueAt?: string;
}

export interface SLAHistoryEntry {
  state: string;
  enteredAt: string;
  exitedAt: string;
  durationMinutes: number;
  slaDurationMinutes: number;
  met: boolean;
}

export interface Case {
  id: string;
  workflowId: string;
  workflowVersion: number; // Workflow version this case is pinned to
  version: number; // Optimistic locking
  currentState: string;
  data: any; // The loan application data
  history: {
    timestamp: string;
    from: string;
    to: string;
    performedBy: string;
    comment?: string;
  }[];
  slaHistory?: SLAHistoryEntry[];
  tasks: Task[];
  createdAt: string;
  updatedAt: string;
  applicantName: string;
  amount: number;
}

import { Store } from './store';
import { Case, WorkflowDefinition, WorkflowTransition } from './types';
import { v4 as uuidv4 } from 'uuid';
import { workflowEvents, EVENTS } from './events';

export class WorkflowEngine {
  constructor(private store: Store) {}

  getAvailableTransitions(caseId: string): WorkflowTransition[] {
    const c = this.store.getCase(caseId);
    if (!c) throw new Error('Case not found');

    const workflow = this.store.getWorkflow(c.workflowId, c.workflowVersion);
    if (!workflow) throw new Error('Workflow not found');

    const currentState = workflow.states.find(s => s.name === c.currentState);
    if (!currentState) throw new Error('Invalid current state');

    return workflow.transitions.filter(t => 
      t.from === c.currentState && 
      currentState.allowedTransitions.includes(t.name)
    );
  }

  executeTransition(caseId: string, transitionName: string, data: any, user: string, role: string, commandId?: string): Case {
    // 1. Idempotency Check
    if (commandId) {
      const existingResult = this.store.getCommandResult(commandId);
      if (existingResult) {
        console.log(`Command ${commandId} already processed. Returning cached result.`);
        return existingResult;
      }
    }

    const c = this.store.getCase(caseId);
    if (!c) throw new Error('Case not found');

    const workflow = this.store.getWorkflow(c.workflowId, c.workflowVersion);
    if (!workflow) throw new Error('Workflow not found');

    // 2. Evaluate Guards (Role, State, Conditions)
    const { nextState, transition } = this.evaluateGuards(workflow, c.currentState, transitionName, data, role);
    
    // 3. Validation
    this.validate(transition, data);

    // Optimistic Locking Check
    if (data.version && data.version !== c.version) {
      throw new Error('Case has been modified by another user. Please refresh.');
    }

    // 4. Update State
    const oldStateName = c.currentState;
    const oldStateDef = workflow.states.find(s => s.name === oldStateName);

    // --- SLA History Logic ---
    if (oldStateDef && oldStateDef.sla) {
        // Find when we entered this state
        let entryTime = new Date(c.createdAt);
        const lastEntry = [...c.history].reverse().find(h => h.to === oldStateName);
        if (lastEntry) {
            entryTime = new Date(lastEntry.timestamp);
        }
        
        const now = new Date();
        const durationMinutes = Math.floor((now.getTime() - entryTime.getTime()) / 60000);
        
        if (!c.slaHistory) c.slaHistory = [];
        c.slaHistory.push({
            state: oldStateName,
            enteredAt: entryTime.toISOString(),
            exitedAt: now.toISOString(),
            durationMinutes,
            slaDurationMinutes: oldStateDef.sla.durationMinutes,
            met: durationMinutes <= oldStateDef.sla.durationMinutes
        });
    }
    // -------------------------

    c.currentState = nextState;
    
    if (data.payload) {
      c.data = { ...c.data, ...data.payload };
    }

    c.history.push({
      timestamp: new Date().toISOString(),
      from: oldStateName,
      to: nextState,
      performedBy: user,
      comment: data.comment
    });

    // 5. Post-Functions
    this.executePostFunctions(transition, c, nextState);

    const savedCase = this.store.saveCase(c);

    // 6. Save Command Result
    if (commandId) {
      this.store.saveCommandResult(commandId, savedCase);
    }

    // 7. Emit Event
    workflowEvents.emit(EVENTS.CASE_TRANSITIONED, {
      caseId: savedCase.id,
      from: oldStateName,
      to: nextState,
      transition: transitionName,
      user
    });

    return savedCase;
  }

  evaluateGuards(workflow: WorkflowDefinition, currentStateName: string, transitionName: string, data: any, role: string): { nextState: string, transition: WorkflowTransition } {
    const transition = workflow.transitions.find(t => 
      t.from === currentStateName && t.name === transitionName
    );

    if (!transition) throw new Error(`Transition ${transitionName} not allowed from ${currentStateName}`);

    // Role Guard
    if (role !== 'system' && transition.requiredRole && !transition.requiredRole.includes(role)) {
      throw new Error(`User role ${role} not authorized for this transition`);
    }

    // Condition Guard
    if (transition.conditions) {
      for (const cond of transition.conditions) {
        const value = data.payload ? data.payload[cond.field] : undefined;
        let passed = false;
        if (cond.operator === 'eq') passed = value === cond.value;
        else if (cond.operator === 'neq') passed = value !== cond.value;
        else if (cond.operator === 'gt') passed = value > cond.value;
        else if (cond.operator === 'lt') passed = value < cond.value;
        else if (cond.operator === 'contains') passed = Array.isArray(value) && value.includes(cond.value);
        
        if (!passed) {
           throw new Error(`Guard failed: ${cond.field} ${cond.operator} ${cond.value}`);
        }
      }
    }

    return { nextState: transition.to, transition };
  }

  validate(transition: WorkflowTransition, data: any) {
    if (transition.validators) {
      for (const v of transition.validators) {
        const value = data.payload ? data.payload[v.field] : undefined;
        if (v.type === 'required' && (value === undefined || value === null || value === '')) {
          throw new Error(`Validation failed: Field ${v.field} is required`);
        }
        // Add more validators here (regex, custom, etc.)
      }
    }
  }

  executePostFunctions(transition: WorkflowTransition, c: Case, nextState: string) {
    // Close current tasks
    c.tasks.forEach(t => {
      if (t.status === 'Open') {
        t.status = 'Completed';
      }
    });

    // Create new tasks (Mock logic moved here)
    if (nextState === 'Underwriting') {
      c.tasks.push({
        id: uuidv4(),
        caseId: c.id,
        name: 'Perform Underwriting',
        assignedGroup: 'Underwriting',
        status: 'Open',
        createdAt: new Date().toISOString()
      });
    } else if (nextState === 'Compliance') {
      c.tasks.push({
        id: uuidv4(),
        caseId: c.id,
        name: 'Compliance Check',
        assignedGroup: 'Compliance',
        status: 'Open',
        createdAt: new Date().toISOString()
      });
    }

    // Execute configured post-functions
    if (transition.postFunctions) {
      transition.postFunctions.forEach(fn => {
        console.log(`Executing Post-Function: ${fn} for Case ${c.id}`);
        // Implement actual logic map here
      });
    }
  }

  // Helper for simulation (reuses evaluateGuards)
  simulateTransition(workflow: WorkflowDefinition, currentState: string, transitionName: string, data: any, role: string) {
    return this.evaluateGuards(workflow, currentState, transitionName, data, role);
  }

  checkSLA(caseId: string): { overdue: boolean, minutesOverdue: number, actionTaken?: string, deadline?: string } {
    const c = this.store.getCase(caseId);
    if (!c) throw new Error('Case not found');
    
    const workflow = this.store.getWorkflow(c.workflowId, c.workflowVersion);
    if (!workflow) throw new Error('Workflow not found');

    const state = workflow.states.find(s => s.name === c.currentState);
    if (!state || !state.sla) return { overdue: false, minutesOverdue: 0 };

    let entryTime = new Date(c.createdAt);
    const lastEntry = [...c.history].reverse().find(h => h.to === c.currentState);
    if (lastEntry) {
        entryTime = new Date(lastEntry.timestamp);
    }

    const now = new Date();
    const diffMs = now.getTime() - entryTime.getTime();
    const diffMinutes = Math.floor(diffMs / 60000);
    
    // Calculate Deadline
    const deadline = new Date(entryTime.getTime() + state.sla.durationMinutes * 60000).toISOString();

    if (diffMinutes > state.sla.durationMinutes) {
        let actionTaken: string | undefined = undefined;

        if (state.sla.action === 'auto-transition' && state.sla.slaTransition) {
             try {
                 console.log(`SLA Breach: Auto-transitioning Case ${caseId} via ${state.sla.slaTransition}`);
                 this.executeTransition(caseId, state.sla.slaTransition, { comment: 'SLA Auto-Escalation' }, 'system', 'system');
                 actionTaken = `Auto-Transitioned via ${state.sla.slaTransition}`;
             } catch (e: any) {
                 console.error(`SLA Auto-Transition Failed: ${e.message}`);
                 actionTaken = `Failed to Auto-Transition: ${e.message}`;
             }
        } else if (state.sla.action === 'notify') {
             actionTaken = 'Notification Sent (Mock)';
        }

        return { 
            overdue: true, 
            minutesOverdue: diffMinutes - state.sla.durationMinutes,
            actionTaken,
            deadline
        };
    }

    return { overdue: false, minutesOverdue: 0, deadline };
  }

  filterCaseData(c: Case, role: string): Case {
    const workflow = this.store.getWorkflow(c.workflowId, c.workflowVersion);
    if (!workflow) return c;

    const state = workflow.states.find(s => s.name === c.currentState);
    if (!state || !state.fieldVisibility) return c;

    const visibility = state.fieldVisibility[role];
    if (!visibility) return c;

    const filtered = JSON.parse(JSON.stringify(c));
    
    if (visibility.visible && visibility.visible.length > 0) {
        const newData: any = {};
        visibility.visible.forEach(field => {
            if (c.data[field] !== undefined) {
                newData[field] = c.data[field];
            }
        });
        filtered.data = newData;
    }
    
    return filtered;
  }
}

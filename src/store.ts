import { Case, WorkflowDefinition } from './types';
import sampleWorkflow from './data/workflow-def.json';

// In-memory storage
export class Store {
  private cases: Map<string, Case> = new Map();
  // Map<workflowId, WorkflowDefinition[]>
  private workflows: Map<string, WorkflowDefinition[]> = new Map();
  private processedCommands: Map<string, { result: any, timestamp: string }> = new Map();

  constructor() {
    // Seed workflow
    const seedWf = { 
        ...sampleWorkflow, 
        version: 1, 
        status: 'published' 
    } as unknown as WorkflowDefinition;
    
    this.workflows.set(seedWf.id, [seedWf]);
    
    // Seed some cases
    this.seedCases();
  }

  private seedCases() {
    const case1: Case = {
      id: 'CASE-001',
      workflowId: 'retail-loan-origination',
      workflowVersion: 1,
      version: 1,
      currentState: 'Draft',
      applicantName: 'John Doe',
      amount: 50000,
      data: {
        applicant: { firstName: 'John', lastName: 'Doe', email: 'john@example.com' },
        loan: { amount: 50000, term: 24 }
      },
      history: [],
      tasks: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    
    const case2: Case = {
      id: 'CASE-002',
      workflowId: 'retail-loan-origination',
      workflowVersion: 1,
      version: 1,
      currentState: 'Submitted',
      applicantName: 'Jane Smith',
      amount: 120000,
      data: {
        applicant: { firstName: 'Jane', lastName: 'Smith', email: 'jane@example.com' },
        loan: { amount: 120000, term: 60 }
      },
      history: [],
      tasks: [{
        id: 'TASK-1',
        caseId: 'CASE-002',
        name: 'Initial Review',
        assignedGroup: 'Ops',
        status: 'Open',
        createdAt: new Date().toISOString()
      }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.cases.set(case1.id, case1);
    this.cases.set(case2.id, case2);
  }

  getCase(id: string): Case | undefined {
    return this.cases.get(id);
  }

  getAllCases(): Case[] {
    return Array.from(this.cases.values());
  }

  saveCase(c: Case): Case {
    c.updatedAt = new Date().toISOString();
    c.version += 1;
    this.cases.set(c.id, c);
    return c;
  }

  /**
   * Get a specific version of a workflow, or the active version if not specified.
   * "Active" means the latest published version, or the latest draft if no published version exists.
   */
  getWorkflow(id: string, version?: number): WorkflowDefinition | undefined {
    const versions = this.workflows.get(id);
    if (!versions || versions.length === 0) return undefined;

    if (version) {
      return versions.find(v => v.version === version);
    }

    // Default: Return latest published version
    const published = versions
        .filter(v => v.status === 'published')
        .sort((a, b) => b.version - a.version);
    
    if (published.length > 0) return published[0];

    // Fallback: Return latest version (likely draft)
    return versions.sort((a, b) => b.version - a.version)[0];
  }

  /**
   * Get the latest draft for editing.
   */
  getLatestDraft(id: string): WorkflowDefinition | undefined {
      const versions = this.workflows.get(id);
      if (!versions) return undefined;
      return versions.find(v => v.status === 'draft');
  }

  /**
   * Get all versions of a workflow
   */
  getWorkflowVersions(id: string): WorkflowDefinition[] {
      return this.workflows.get(id) || [];
  }

  saveWorkflow(w: WorkflowDefinition): WorkflowDefinition {
    const versions = this.workflows.get(w.id) || [];
    
    // Check if we are updating an existing version
    const existingIndex = versions.findIndex(v => v.version === w.version);
    
    if (existingIndex >= 0) {
        // We can only update if it is in 'draft' status
        if (versions[existingIndex].status === 'published' || versions[existingIndex].status === 'archived') {
            throw new Error(`Cannot update ${versions[existingIndex].status} workflow version ${w.version}. Create a new draft.`);
        }
        versions[existingIndex] = w;
    } else {
        // New version being saved directly? Usually should use createDraft.
        // But for initial creation or force save:
        versions.push(w);
    }
    
    this.workflows.set(w.id, versions);
    return w;
  }

  createDraft(id: string): WorkflowDefinition {
      const versions = this.workflows.get(id);
      if (!versions || versions.length === 0) throw new Error('Workflow not found');

      // Check if draft already exists
      const existingDraft = versions.find(v => v.status === 'draft');
      if (existingDraft) return existingDraft;

      // Get latest version to base draft on
      const latest = versions.sort((a, b) => b.version - a.version)[0];
      
      const newDraft: WorkflowDefinition = {
          ...latest,
          version: latest.version + 1,
          status: 'draft',
          // Deep copy arrays to avoid reference issues
          states: JSON.parse(JSON.stringify(latest.states)),
          transitions: JSON.parse(JSON.stringify(latest.transitions))
      };

      versions.push(newDraft);
      this.workflows.set(id, versions);
      return newDraft;
  }

  publishWorkflow(id: string, version: number): WorkflowDefinition {
      const versions = this.workflows.get(id);
      if (!versions) throw new Error('Workflow not found');

      const target = versions.find(v => v.version === version);
      if (!target) throw new Error('Version not found');

      if (target.status === 'published') return target;

      target.status = 'published';
      
      // Optional: Archive older published versions? 
      // For now, keep them as 'published' (history).

      return target;
  }

  getAllWorkflows(): WorkflowDefinition[] {
    // Return the "Active" version for each workflow
    const result: WorkflowDefinition[] = [];
    for (const id of this.workflows.keys()) {
        const wf = this.getWorkflow(id);
        if (wf) result.push(wf);
    }
    return result;
  }

  getCommandResult(commandId: string): any | undefined {
    return this.processedCommands.get(commandId)?.result;
  }

  saveCommandResult(commandId: string, result: any) {
    this.processedCommands.set(commandId, { result, timestamp: new Date().toISOString() });
  }
}

export const store = new Store();

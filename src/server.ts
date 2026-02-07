import express from 'express';
import cors from 'cors';
import bodyParser from 'body-parser';
import { store } from './store';
import { WorkflowEngine } from './workflow-engine';
import { Case } from './types';

const app = express();
const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3002;

const engine = new WorkflowEngine(store);

app.use(cors());
app.use(bodyParser.json());

app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);
    next();
});

app.get('/api/cases', (req, res) => {
  const cases = store.getAllCases();
  res.json(cases);
});

app.get('/api/cases/:id', (req, res) => {
  const c = store.getCase(req.params.id);
  if (!c) {
    return res.status(404).json({ error: 'Case not found' });
  }
  
  const role = req.query.role as string;
  if (role) {
      const filtered = engine.filterCaseData(c, role);
      res.json(filtered);
  } else {
      res.json(c);
  }
});

app.post('/api/cases', (req, res) => {
    try {
        const { workflowId, data, applicantName, amount } = req.body;
        // Get latest PUBLISHED version
        const workflow = store.getWorkflow(workflowId); 
        if (!workflow) throw new Error('Workflow not found');

        const newCase: Case = {
            id: `CASE-${Date.now()}`,
            workflowId,
            workflowVersion: workflow.version,
            version: 1,
            currentState: workflow.states.find((s: any) => s.type === 'start')?.name || 'Draft',
            applicantName,
            amount,
            data: data || {},
            history: [],
            tasks: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        store.saveCase(newCase);
        res.json(newCase);
    } catch (e: any) {
        res.status(400).json({ error: e.message });
    }
});

app.post('/api/cases/:id/check-sla', (req, res) => {
    try {
        const result = engine.checkSLA(req.params.id);
        res.json(result);
    } catch (e: any) {
        res.status(400).json({ error: e.message });
    }
});

app.get('/api/cases/:id/available-transitions', (req, res) => {
  try {
    const transitions = engine.getAvailableTransitions(req.params.id);
    res.json(transitions);
  } catch (e: any) {
    res.status(404).json({ error: e.message });
  }
});

app.post('/api/cases/:id/transitions', (req, res) => {
  try {
    const { transitionName, data, user, role } = req.body;
    const commandId = req.headers['x-command-id'] as string; // Read idempotency key

    // Default mock user/role if not provided
    const actor = user || 'admin';
    const actorRole = role || 'Ops'; // Mock role for now

    const updatedCase = engine.executeTransition(req.params.id, transitionName, data, actor, actorRole, commandId);
    res.json(updatedCase);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/workflows', (req, res) => {
  res.json(store.getAllWorkflows());
});

app.get('/api/workflows/:id/versions', (req, res) => {
  res.json(store.getWorkflowVersions(req.params.id));
});

app.get('/api/workflows/:id', (req, res) => {
  const version = req.query.version ? parseInt(req.query.version as string) : undefined;
  const workflow = store.getWorkflow(req.params.id, version);
  if (!workflow) return res.status(404).json({ error: 'Workflow not found' });
  res.json(workflow);
});

app.post('/api/workflows/:id/draft', (req, res) => {
  try {
    const draft = store.createDraft(req.params.id);
    res.json(draft);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/workflows/:id/publish', (req, res) => {
  try {
    const { version } = req.body;
    if (!version) return res.status(400).json({ error: 'Version required' });
    const published = store.publishWorkflow(req.params.id, version);
    res.json(published);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/workflows/:id', (req, res) => {
  const workflow = req.body;
  if (workflow.id !== req.params.id) {
    return res.status(400).json({ error: 'ID mismatch' });
  }
  try {
      const updated = store.saveWorkflow(workflow);
      res.json(updated);
  } catch (e: any) {
      res.status(400).json({ error: e.message });
  }
});

app.post('/api/workflows/:id/simulate', (req, res) => {
  try {
    const { currentState, transitionName, data, role, version } = req.body;
    // If version is specified, use it. Otherwise try to find a Draft, else Active.
    let workflow = version 
        ? store.getWorkflow(req.params.id, version)
        : store.getLatestDraft(req.params.id) || store.getWorkflow(req.params.id);

    if (!workflow) return res.status(404).json({ error: 'Workflow not found' });

    const result = engine.simulateTransition(workflow, currentState, transitionName, data, role || 'Ops');
    res.json({ success: true, nextState: result.nextState });
  } catch (e: any) {
    res.json({ success: false, error: e.message });
  }
});

if (process.env.NODE_ENV !== 'production') {
  app.listen(port, () => {
    console.log(`Workflow Engine Backend running on port ${port}`);
  });
}

export default app;

import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shape, shapeWorkflow, shapeWorkflowStep } from '../lib/shape.js';
import { defineTool } from '../registry.js';

const TRIGGER_TYPES = ['contact.created', 'contact.subscribed', 'manual'] as const;
const STEP_TYPES = ['send_email', 'wait', 'condition'] as const;

defineTool({
	name: 'list_workflows',
	category: 'workflows',
	description: `List all workflows (event-triggered automation pipelines) defined for this team.
When to use: discover existing automations before creating a new one, or audit what's currently active.
Returns: { items: [workflow, ...] } — each workflow has publicId, name, triggerType, status (draft/active/paused).
Example: {}`,
	input: {},
	handler: async (_args, { poststack }) => {
		const result = await poststack.workflows.list();
		const items = result.map(shapeWorkflow);
		return respond({
			summary: `Found ${items.length} workflow(s).`,
			data: { items },
		});
	},
});

defineTool({
	name: 'get_workflow',
	category: 'workflows',
	description: `Get full details of a workflow including its ordered steps.
When to use: inspect step config (template ids, wait durations, conditions) before activating or modifying.
Returns: shaped workflow with steps[] in execution order.
Example: { id: "wf_abc123" }`,
	input: {
		id: z.string().describe('Workflow publicId (e.g. "wf_abc123")'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.workflows.get(id);
		const wf = shapeWorkflow(result);
		const stepCount = Array.isArray((wf as { steps?: unknown }).steps)
			? ((wf as { steps: unknown[] }).steps.length as number)
			: 0;
		const status = typeof wf['status'] === 'string' ? wf['status'] : 'unknown';
		return respond({
			summary: `Workflow ${id}: status=${status}, ${stepCount} step(s).`,
			data: wf,
		});
	},
});

defineTool({
	name: 'create_workflow',
	category: 'workflows',
	description: `Create a new workflow shell (no steps yet, status=draft).
When to use: start a new automation. Add steps with add_workflow_step, then activate_workflow to start firing.
Returns: { workflow } — the created workflow row with publicId you'll use for subsequent step calls.
Example: { name: "New-user onboarding", trigger_type: "contact.created" }`,
	input: {
		name: z.string().min(1).max(200).describe('Human-readable workflow name'),
		trigger_type: z
			.enum(TRIGGER_TYPES)
			.describe(
				'What event fires this workflow. "manual" requires explicit trigger_workflow calls.',
			),
		trigger_config: z
			.record(z.string(), z.unknown())
			.optional()
			.describe(
				'Optional trigger filter — e.g. only fire for contacts in a specific segment.',
			),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.workflows.create(compact(params));
		const wf = shapeWorkflow(result);
		const publicId = typeof wf['publicId'] === 'string' ? wf['publicId'] : '?';
		return respond({
			summary: `Created workflow ${publicId} (draft). Add steps with add_workflow_step, then call activate_workflow.`,
			data: wf,
		});
	},
});

defineTool({
	name: 'update_workflow',
	category: 'workflows',
	description: `Update a workflow's name, trigger type, or trigger config.
When to use: rename, switch trigger, or refine trigger filters. To change steps use add/update/remove_workflow_step.
Returns: shaped workflow with new state.
Example: { id: "wf_abc123", name: "Renamed onboarding" }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		name: z.string().min(1).max(200).optional().describe('New name'),
		trigger_type: z.enum(TRIGGER_TYPES).optional().describe('New trigger type'),
		trigger_config: z
			.record(z.string(), z.unknown())
			.nullable()
			.optional()
			.describe('New trigger filter, or null to clear'),
	},
	handler: async ({ id, ...input }, { api }) => {
		// The SDK has no `update` method (only delete/activate/pause/trigger);
		// PATCH the route directly. Same auth via ApiClient, same shape back.
		const result = await api.patch<unknown>(
			`/workflows/${encodeURIComponent(id)}`,
			compact(input),
		);
		return respond({
			summary: `Updated workflow ${id}.`,
			data: shapeWorkflow(result),
		});
	},
});

defineTool({
	name: 'delete_workflow',
	category: 'workflows',
	description: `Permanently delete a workflow and its steps. In-flight runs are NOT cancelled — they finish on the live engine.
When to use: retiring an automation. Prefer pause_workflow to stop new runs while keeping the definition.
Returns: { success: boolean }.
Example: { id: "wf_abc123" }`,
	input: {
		id: z.string().describe('Workflow publicId to delete'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.workflows.delete(id);
		return respond({
			summary: result.success
				? `Deleted workflow ${id}.`
				: `Could not delete workflow ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'add_workflow_step',
	category: 'workflows',
	description: `Append (or insert) a step to a workflow.
When to use: building out the pipeline after create_workflow. Steps run in ascending position order.
- send_email: config = { template_id: "tpl_..." } — sends the template to the triggering contact.
- wait: config = { duration_minutes: <int> } — delay before the next step.
- condition: config = { property: "<name>", op: "eq"|"neq"|"contains", value: "..." } — skips the next step if false.
Returns: the created step with its integer step id.
Example: { id: "wf_abc123", step_type: "send_email", config: { template_id: "tpl_welcome" }, position: 0 }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		step_type: z.enum(STEP_TYPES).describe('Step kind'),
		config: z
			.record(z.string(), z.unknown())
			.describe('Step-type-specific config (see step type docs above)'),
		position: z
			.number()
			.int()
			.min(0)
			.describe('0-based position in the step list; existing steps at this index shift down'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const result = await poststack.workflows.addStep(id, {
			step_type: input.step_type,
			config: input.config,
			position: input.position,
		});
		const step = shapeWorkflowStep(result);
		return respond({
			summary: `Added ${input.step_type} step to ${id} at position ${input.position}.`,
			data: step,
		});
	},
});

defineTool({
	name: 'update_workflow_step',
	category: 'workflows',
	description: `Update a step's config. Cannot change step_type or position — delete and re-add for that.
When to use: tweak template_id, wait duration, or condition without rebuilding the workflow.
Returns: the updated step.
Example: { id: "wf_abc123", step_id: 17, config: { duration_minutes: 60 } }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		step_id: z.number().int().positive().describe('Step integer id (from add_workflow_step)'),
		config: z.record(z.string(), z.unknown()).describe('New config (replaces existing)'),
	},
	handler: async ({ id, step_id, config }, { poststack }) => {
		const result = await poststack.workflows.updateStep(id, step_id, { config });
		return respond({
			summary: `Updated step ${step_id} on workflow ${id}.`,
			data: shapeWorkflowStep(result),
		});
	},
});

defineTool({
	name: 'remove_workflow_step',
	category: 'workflows',
	description: `Remove a step from a workflow. Remaining steps keep their positions (gaps are allowed).
When to use: pruning the pipeline. Confirm with the user first — in-flight runs that were about to hit this step will skip it.
Returns: { success: boolean }.
Example: { id: "wf_abc123", step_id: 17 }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		step_id: z.number().int().positive().describe('Step integer id'),
	},
	handler: async ({ id, step_id }, { poststack }) => {
		const result = await poststack.workflows.removeStep(id, step_id);
		return respond({
			summary: result.success
				? `Removed step ${step_id} from workflow ${id}.`
				: `Could not remove step ${step_id} from workflow ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'activate_workflow',
	category: 'workflows',
	description: `Move a workflow from draft/paused to active so new trigger events start runs.
When to use: after steps are configured and you've verified the pipeline with a manual trigger.
Returns: the workflow with status="active".
Example: { id: "wf_abc123" }`,
	input: {
		id: z.string().describe('Workflow publicId'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.workflows.activate(id);
		return respond({
			summary: `Activated workflow ${id}.`,
			data: shapeWorkflow(result),
		});
	},
});

defineTool({
	name: 'pause_workflow',
	category: 'workflows',
	description: `Pause an active workflow so new trigger events DO NOT start runs. In-flight runs continue to completion.
When to use: temporarily stopping an automation without deleting it.
Returns: the workflow with status="paused".
Example: { id: "wf_abc123" }`,
	input: {
		id: z.string().describe('Workflow publicId'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.workflows.pause(id);
		return respond({
			summary: `Paused workflow ${id}.`,
			data: shapeWorkflow(result),
		});
	},
});

defineTool({
	name: 'trigger_workflow',
	category: 'workflows',
	description: `Manually fire a workflow for a specific contact. Works for any trigger_type, but most useful for "manual" workflows.
When to use: verifying a new pipeline end-to-end, or running an ad-hoc onboarding for a single contact.
Returns: { success: boolean } — the run is queued; check the contact's activity timeline for outcomes.
Example: { id: "wf_abc123", contact_id: 42 }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		contact_id: z
			.number()
			.int()
			.positive()
			.describe('Integer contact id (NOT publicId). Use list_contacts to look it up.'),
	},
	handler: async ({ id, contact_id }, { poststack }) => {
		const result = await poststack.workflows.trigger(id, { contact_id });
		return respond({
			summary: result.success
				? `Triggered workflow ${id} for contact ${contact_id}.`
				: `Could not trigger workflow ${id} for contact ${contact_id}.`,
			data: shape(result),
		});
	},
});

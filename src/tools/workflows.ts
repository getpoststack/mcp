import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shape, shapeWorkflow } from '../lib/shape.js';
import { defineTool } from '../registry.js';

const TRIGGER_TYPES = ['contact.created', 'contact.subscribed', 'manual'] as const;
// `trigger` is created with the workflow; it is not an addable node type.
const NODE_TYPES = ['send_email', 'wait', 'condition', 'webhook'] as const;
const EDGE_BRANCHES = ['match', 'no_match'] as const;

function generateNodeId(): string {
	// Global Web Crypto (runtime-agnostic), matching the SDK rather than
	// coupling this otherwise-portable package to node:crypto.
	return `wfn_${crypto.randomUUID().replace(/-/g, '')}`;
}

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
	description: `Get a workflow's metadata and its graph (nodes + edges).
When to use: inspect the automation's structure (node config, how nodes are wired) before activating or editing.
Returns: shaped workflow plus nodes[] (each with public_id, type, config) and edges[]
  (from_public_id → to_public_id, with branch "match"/"no_match" out of condition nodes; null = unconditional).
Example: { id: "wf_abc123" }`,
	input: {
		id: z.string().describe('Workflow publicId (e.g. "wf_abc123")'),
	},
	handler: async ({ id }, { poststack }) => {
		const [meta, graph] = await Promise.all([
			poststack.workflows.get(id),
			poststack.workflows.getGraph(id),
		]);
		const wf = shapeWorkflow(meta);
		const status = typeof wf['status'] === 'string' ? wf['status'] : 'unknown';
		return respond({
			summary: `Workflow ${id}: status=${status}, ${graph.nodes.length} node(s), ${graph.edges.length} edge(s).`,
			data: { ...wf, nodes: graph.nodes, edges: graph.edges },
		});
	},
});

defineTool({
	name: 'create_workflow',
	category: 'workflows',
	description: `Create a new workflow (status=draft). Starts with a single trigger node and no other nodes.
When to use: start a new automation. Add nodes with add_workflow_node, wire branches with connect_workflow_nodes, then activate_workflow.
Returns: { workflow } — the created workflow row with publicId you'll use for subsequent graph calls.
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
			summary: `Created workflow ${publicId} (draft) with a trigger node. Add nodes with add_workflow_node, then call activate_workflow.`,
			data: wf,
		});
	},
});

defineTool({
	name: 'update_workflow',
	category: 'workflows',
	description: `Update a workflow's name, trigger type, or trigger config.
When to use: rename, switch trigger, or refine trigger filters. To edit the graph, use add_workflow_node, update_workflow_node, remove_workflow_node, and connect_workflow_nodes.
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
	handler: async ({ id, ...input }, { poststack }) => {
		const result = await poststack.workflows.update(id, compact(input));
		return respond({
			summary: `Updated workflow ${id}.`,
			data: shapeWorkflow(result),
		});
	},
});

defineTool({
	name: 'delete_workflow',
	category: 'workflows',
	description: `Permanently delete a workflow, its graph (nodes + edges) and its run history. Only a draft or paused workflow can be deleted — an active one fails with 422 (pause_workflow first). Runs still in progress are deleted with it and take no further steps.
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
	name: 'add_workflow_node',
	category: 'workflows',
	description: `Add a node to a workflow's graph and (by default) wire it after an existing node.
When to use: building out the automation after create_workflow.
Node configs:
- send_email: { templateId: "tpl_..." } — sends the template to the contact.
- wait: { duration: <int>, unit: "hours"|"days" } — relative delay. Or wait until a time:
    { mode: "until", untilTime: "HH:MM" } (next occurrence, UTC) or { mode: "until", untilDate: "2026-01-02T09:00:00Z" }.
- condition: { field: "<name>", comparator: "equals"|"not_equals"|"contains"|"not_contains"|"is_set"|"is_not_set", value: "..." }.
    field is a top-level contact field (email/firstName/lastName/unsubscribed) or a property name.
    Branching is by EDGES, not config: wire the "match" and/or "no_match" outgoing edges with connect_workflow_nodes.
    A branch with no edge ends the run.
- webhook: { url: "https://..." } — POSTs contact + workflow JSON to an external URL (SSRF-guarded).
By default the new node is wired with an unconditional edge from \`after_node\` (or, if omitted, from the
sole open node — the trigger on a fresh workflow). Omit \`after_node\` for branches and wire edges yourself.
Returns: { public_id } — the new node id to reference in connect_workflow_nodes.
Example: { id: "wf_abc123", type: "send_email", config: { templateId: "tpl_welcome" } }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		type: z.enum(NODE_TYPES).describe('Node kind'),
		config: z
			.record(z.string(), z.unknown())
			.describe('Node-type-specific config (see docs above)'),
		after_node: z
			.string()
			.optional()
			.describe(
				'Existing node public_id to wire an unconditional edge from. Omit to attach from the sole open node, or to leave the node unwired (then use connect_workflow_nodes).',
			),
	},
	handler: async ({ id, type, config, after_node }, { poststack }) => {
		const graph = await poststack.workflows.getGraph(id);
		const publicId = generateNodeId();
		const maxY = graph.nodes.reduce((m, n) => Math.max(m, n.canvas_y), 0);
		const node = { public_id: publicId, type, config, canvas_x: 250, canvas_y: maxY + 120 };

		// Resolve the attach point: explicit, else the sole node with no out-edge.
		let from: string | null = after_node ?? null;
		if (from === null) {
			const open = graph.nodes.filter(
				(n) =>
					n.type !== 'condition' &&
					!graph.edges.some((e) => e.from_public_id === n.public_id),
			);
			if (open.length === 1) from = open[0]!.public_id;
			else if (open.length > 1) {
				return respond({
					summary: `Ambiguous attach point (${open.length} open nodes). Pass after_node explicitly.`,
					data: { open_nodes: open.map((n) => n.public_id) },
				});
			}
		}

		const edges = [...graph.edges];
		if (from !== null)
			edges.push({ from_public_id: from, to_public_id: publicId, branch: null });
		await poststack.workflows.putGraph(id, { nodes: [...graph.nodes, node], edges });
		return respond({
			summary: `Added ${type} node ${publicId} to ${id}${from ? ` after ${from}` : ' (unwired)'}.`,
			data: { public_id: publicId },
		});
	},
});

defineTool({
	name: 'connect_workflow_nodes',
	category: 'workflows',
	description: `Add an edge between two nodes.
When to use: wiring condition branches, merging arms back together, or any explicit connection add_workflow_node didn't make.
- Unconditional edge (non-condition source): omit branch.
- Condition source: set branch to "match" (predicate true) or "no_match" (predicate false).
A node may have at most one unconditional out-edge; a condition at most one "match" and one "no_match".
Returns: { success: true }.
Example: { id: "wf_abc123", from: "wfn_cond", to: "wfn_email", branch: "match" }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		from: z.string().describe('Source node public_id'),
		to: z.string().describe('Target node public_id'),
		branch: z
			.enum(EDGE_BRANCHES)
			.optional()
			.describe('Condition branch ("match"/"no_match"); omit for an unconditional edge'),
	},
	handler: async ({ id, from, to, branch }, { poststack }) => {
		const graph = await poststack.workflows.getGraph(id);
		const edges = [
			...graph.edges,
			{ from_public_id: from, to_public_id: to, branch: branch ?? null },
		];
		await poststack.workflows.putGraph(id, { nodes: graph.nodes, edges });
		return respond({
			summary: `Connected ${from} → ${to}${branch ? ` (${branch})` : ''} in ${id}.`,
			data: { success: true },
		});
	},
});

defineTool({
	name: 'update_workflow_node',
	category: 'workflows',
	description: `Replace a node's config. Cannot change its type or edges (use connect_workflow_nodes / remove_workflow_node).
When to use: tweak a template id, wait duration, or condition predicate without rebuilding the graph.
Returns: { success: true }.
Example: { id: "wf_abc123", node_id: "wfn_x", config: { duration: 1, unit: "hours" } }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		node_id: z.string().describe('Node public_id'),
		config: z.record(z.string(), z.unknown()).describe('New config (replaces existing)'),
	},
	handler: async ({ id, node_id, config }, { poststack }) => {
		const graph = await poststack.workflows.getGraph(id);
		if (!graph.nodes.some((n) => n.public_id === node_id)) {
			return respond({
				summary: `Node ${node_id} not found in ${id}.`,
				data: { success: false },
			});
		}
		const nodes = graph.nodes.map((n) => (n.public_id === node_id ? { ...n, config } : n));
		await poststack.workflows.putGraph(id, { nodes, edges: graph.edges });
		return respond({
			summary: `Updated node ${node_id} on workflow ${id}.`,
			data: { success: true },
		});
	},
});

defineTool({
	name: 'remove_workflow_node',
	category: 'workflows',
	description: `Remove a node and every edge touching it. Confirm with the user first.
When to use: pruning a node from the automation. The trigger node cannot be removed; removing a node can disconnect downstream nodes — re-wire as needed.
Returns: { success: boolean }.
Example: { id: "wf_abc123", node_id: "wfn_x" }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		node_id: z.string().describe('Node public_id to remove'),
	},
	handler: async ({ id, node_id }, { poststack }) => {
		const graph = await poststack.workflows.getGraph(id);
		const target = graph.nodes.find((n) => n.public_id === node_id);
		if (!target) {
			return respond({
				summary: `Node ${node_id} not found in ${id}.`,
				data: { success: false },
			});
		}
		if (target.type === 'trigger') {
			return respond({
				summary: `The trigger node cannot be removed.`,
				data: { success: false },
			});
		}
		const nodes = graph.nodes.filter((n) => n.public_id !== node_id);
		const edges = graph.edges.filter(
			(e) => e.from_public_id !== node_id && e.to_public_id !== node_id,
		);
		await poststack.workflows.putGraph(id, { nodes, edges });
		return respond({
			summary: `Removed node ${node_id} from workflow ${id}.`,
			data: { success: true },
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
	description: `Start a run of a workflow for one contact. Only works on an ACTIVE workflow whose trigger_type is "manual" — any other trigger type, or a draft/paused workflow, fails with 422 (use post_workflow_event for "custom" workflows).
When to use: verifying a new manual pipeline end-to-end, or running an ad-hoc onboarding for a single contact.
Returns: { run } — the workflow run that was started (id, status, currentNodeId, …); check the contact's activity timeline for outcomes.
Example: { id: "wf_abc123", contact_id: "con_abc123" }`,
	input: {
		id: z.string().describe('Workflow publicId'),
		contact_id: z
			.string()
			.describe('Contact publicId (e.g. "con_..."). Use list_contacts to look it up.'),
	},
	handler: async ({ id, contact_id }, { poststack }) => {
		// The API answers 201 { run } on success and throws (422/404) otherwise,
		// so reaching this line means the run started.
		const result: unknown = await poststack.workflows.trigger(id, { contact_id });
		return respond({
			summary: `Started workflow ${id} for contact ${contact_id}.`,
			data: shape(result),
		});
	},
});

defineTool({
	name: 'post_workflow_event',
	category: 'workflows',
	description: `Post an application-defined event, enrolling a contact into every ACTIVE workflow whose trigger is "custom" with a matching event name.
When to use: the user wants an automation driven by something their own app knows — an order placed, a trial expiring, a feature first used — rather than by contact.created / contact.subscribed. One call fans out to every workflow listening for that event; you do NOT need to know which.
The event name is matched EXACTLY and is case-sensitive. Identify the contact by contact_id (a "con_..." publicId) or by email.
ALWAYS report the returned \`matched\` count back to the user. Zero means the event was accepted and enrolled nobody — almost always a typo in the event name, or no active workflow configured for it. Do not describe a zero-match call as working.
Returns: { event, matched }.
Example: { event: "order.placed", email: "buyer@acme.io" }`,
	input: {
		event: z.string().describe('Your event name, e.g. "order.placed" (case-sensitive)'),
		contact_id: z.string().optional().describe('Contact publicId ("con_...")'),
		email: z
			.string()
			.optional()
			.describe('Contact email — use when you do not have the publicId'),
	},
	handler: async ({ event, contact_id, email }, { poststack }) => {
		const result = await poststack.workflows.postEvent(compact({ event, contact_id, email }));
		return respond({
			summary:
				result.matched > 0
					? `Event "${result.event}" enrolled the contact into ${result.matched} workflow(s).`
					: `Event "${result.event}" was accepted but matched NO active workflow — check the event name (it is case-sensitive) and that a workflow with a "custom" trigger for it is active.`,
			data: result,
		});
	},
});

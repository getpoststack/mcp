import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapeBroadcast, shapePaginated } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_broadcast',
	category: 'broadcasts',
	description: `Create a draft broadcast targeted at a segment, optionally scoped to a subscription topic.
When to use: agent has assembled a campaign body + segment id and wants to stage it for review or scheduled send. Created in "draft" status — call send_broadcast to dispatch. Pass topic_id (from list_subscription_topics) so contacts who opted out of that topic are skipped.
Returns: shaped broadcast (publicId, subject, status=draft, segmentPublicId, topicPublicId; recipient counts populate on send).
Example: { segment_id: "seg_abc", topic_id: "top_news", from: "Acme <hi@acme.io>", subject: "April update", html }`,
	input: {
		segment_id: z.string().describe('Segment ID (seg_…) to send to'),
		topic_id: z
			.string()
			.optional()
			.describe(
				'Subscription topic ID (top_…). Contacts who opted out of this topic are skipped.',
			),
		from: z.string().describe('Sender email address'),
		subject: z.string().describe('Email subject line'),
		html: z.string().optional().describe('HTML body content'),
		text: z.string().optional().describe('Plain text body content'),
		reply_to: z.string().optional().describe('Reply-to address'),
		name: z.string().optional().describe('Internal broadcast name'),
		scheduled_at: z.string().optional().describe('ISO 8601 datetime to schedule sending'),
	},
	handler: async (params, { poststack }) => {
		const broadcast = await poststack.broadcasts.create(compact(params));
		return respond({
			summary: `Created broadcast "${broadcast.subject}" (id ${broadcast.publicId}).`,
			data: shapeBroadcast(broadcast),
		});
	},
});

defineTool({
	name: 'list_broadcasts',
	category: 'broadcasts',
	description: `List broadcasts.
When to use: find recent campaigns, audit which broadcasts were sent, or pick one to inspect with get_broadcast.
Returns: { items[], meta } — paginated shaped broadcasts with status and counts.
Example: { per_page: 20 }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.broadcasts.list(compact(params));
		const shaped = shapePaginated(result, shapeBroadcast);
		return respond({
			summary: `Found ${shaped.items.length} broadcasts on this page.`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'get_broadcast',
	category: 'broadcasts',
	description: `Get a broadcast's details and aggregate delivery stats.
When to use: report on send results (delivered/opened/clicked/bounced) for a specific broadcast.
Returns: shaped broadcast (subject, status, recipient counts).
Example: { id: "bc_abc" }`,
	input: {
		id: z.string().describe('Broadcast ID'),
	},
	handler: async ({ id }, { poststack }) => {
		const b = await poststack.broadcasts.get(id);
		return respond({
			summary: `Broadcast "${b.subject}" (${b.status}) — ${b.deliveredCount}/${b.totalRecipients} delivered, ${b.openedCount} opens, ${b.clickedCount} clicks.`,
			data: shapeBroadcast(b),
		});
	},
});

defineTool({
	name: 'update_broadcast',
	category: 'broadcasts',
	description: `Edit a draft broadcast in place. Only draft broadcasts can be updated.
When to use: tweak subject/body/segment/topic before sending or before the scheduled time.
Returns: shaped broadcast reflecting the new state.
Example: { id: "bc_abc", subject: "April update (revised)" }
Example: { id: "bc_abc", topic_id: null } — detach the topic.`,
	input: {
		id: z.string().describe('Broadcast ID'),
		segment_id: z.string().optional().describe('Segment ID (seg_…)'),
		topic_id: z
			.string()
			.nullable()
			.optional()
			.describe('Subscription topic ID (top_…); null detaches the topic'),
		from: z.string().optional().describe('Sender email address'),
		subject: z.string().optional().describe('Email subject line'),
		html: z.string().optional().describe('HTML body content'),
		text: z.string().optional().describe('Plain text body content'),
		reply_to: z.string().optional().describe('Reply-to address'),
		name: z.string().optional().describe('Internal broadcast name'),
		scheduled_at: z.string().optional().describe('ISO 8601 datetime to schedule sending'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const broadcast = await poststack.broadcasts.update(id, compact(input));
		return respond({
			summary: `Updated broadcast ${id}.`,
			data: shapeBroadcast(broadcast),
		});
	},
});

defineTool({
	name: 'send_broadcast',
	category: 'broadcasts',
	description: `Dispatch a draft broadcast to its segment immediately.
When to use: after the user has reviewed the staged broadcast and approved sending. The broadcast must be in "draft" status.
Returns: { success: boolean }.
Example: { id: "bc_abc" }`,
	input: {
		id: z.string().describe('Broadcast ID to send'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.broadcasts.send(id);
		return respond({
			summary: result.success
				? `Broadcast ${id} dispatched.`
				: `Could not send broadcast ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'resend_broadcast',
	category: 'broadcasts',
	description: `Resend a sent broadcast to the subset that didn't open or didn't click — a fresh broadcast is created targeting an auto-built segment of those recipients.
When to use: lift engagement on an already-sent broadcast (e.g. a second touch to non-openers with a new subject line). The original broadcast must already be sent.
Returns: { broadcast: { id, subject, status }, segment: { id, name }, recipientCount }.
Example: { id: "bc_abc", target: "non_openers", subject: "Did you miss this?" }`,
	input: {
		id: z.string().describe('ID of the already-sent broadcast to resend'),
		target: z
			.enum(['non_openers', 'non_clickers'])
			.optional()
			.describe('Who to resend to (default: non_openers)'),
		subject: z.string().min(1).max(998).optional().describe('Override subject for the resend'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const result = await poststack.broadcasts.resend(id, compact(input));
		return respond({
			summary: `Resend of ${id} created broadcast ${result.broadcast.id} targeting ${result.recipientCount} recipient(s) in segment "${result.segment.name}".`,
			data: result,
		});
	},
});

defineTool({
	name: 'cancel_broadcast',
	category: 'broadcasts',
	description: `Cancel a queued or sending broadcast.
When to use: stop a broadcast mid-flight. Already-delivered messages cannot be recalled.
Returns: { success: boolean }.
Example: { id: "bc_abc" }`,
	input: {
		id: z.string().describe('Broadcast ID to cancel'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.broadcasts.cancel(id);
		return respond({
			summary: result.success
				? `Cancelled broadcast ${id}.`
				: `Could not cancel broadcast ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'broadcast_performance',
	category: 'broadcasts',
	description: `Get broadcast performance — either for one broadcast (variant breakdown if A/B) or for a leaderboard ranked by a chosen metric.
When to use: agent wants to find the best-performing broadcast in a date range, or drill into one broadcast's stats. Pass broadcast_id for single mode, or { since, best_metric } for leaderboard mode.
Returns: single mode → { broadcast: { id, subject, status, sent_at, total_recipients, delivered, opened, clicked, bounced, open_rate, click_rate }, variants: [...]|null }. Leaderboard → { metric, since, broadcasts: [...] } sorted by metric desc.
Example: { broadcast_id: "bc_abc" } — single mode.
Example: { since: "2026-03-01T00:00:00Z", best_metric: "click_rate", limit: 5 } — leaderboard mode.`,
	input: {
		broadcast_id: z.string().optional().describe('Broadcast publicId — single-broadcast mode'),
		since: z
			.string()
			.optional()
			.describe('ISO 8601 cutoff for leaderboard mode (default: 30 days ago)'),
		best_metric: z
			.enum(['open_rate', 'click_rate', 'delivered'])
			.optional()
			.describe('Metric for ranking in leaderboard mode (default: click_rate)'),
		limit: z
			.number()
			.int()
			.positive()
			.max(100)
			.optional()
			.describe('Max broadcasts in leaderboard (default: 20)'),
	},
	handler: async ({ broadcast_id, since, best_metric, limit }, { api }) => {
		if (broadcast_id) {
			const result = (await api.get(
				`/broadcasts/${encodeURIComponent(broadcast_id)}/performance`,
			)) as {
				broadcast: {
					id: string;
					subject: string;
					status: string;
					total_recipients: number;
					delivered: number;
					opened: number;
					clicked: number;
					open_rate: number;
					click_rate: number;
				};
				variants: unknown;
			};
			const b = result.broadcast;
			const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
			return respond({
				summary: `"${b.subject}" (${b.status}): ${b.delivered}/${b.total_recipients} delivered, open ${pct(b.open_rate)}, click ${pct(b.click_rate)}.`,
				data: result,
			});
		}

		const params: Record<string, string> = {};
		if (since) params['since'] = since;
		if (best_metric) params['metric'] = best_metric;
		if (limit !== undefined) params['limit'] = String(limit);

		const sinceDefault = since ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
		if (!since) params['since'] = sinceDefault;

		const result = (await api.get('/broadcasts/performance', params)) as {
			metric: string;
			since: string | null;
			broadcasts: {
				id: string;
				subject: string;
				delivered: number;
				opened: number;
				clicked: number;
				open_rate: number;
				click_rate: number;
			}[];
		};

		const top = result.broadcasts[0];
		const summary = top
			? `Top by ${result.metric}: "${top.subject}" — ${top.delivered} delivered, ${(top.open_rate * 100).toFixed(1)}% open, ${(top.click_rate * 100).toFixed(1)}% click. ${result.broadcasts.length} broadcast(s) in window.`
			: `No broadcasts in window since ${result.since}.`;

		return respond({ summary, data: result });
	},
});

defineTool({
	name: 'find_non_clickers',
	category: 'broadcasts',
	description: `List contacts who received a broadcast but did NOT click any tracked link in it.
When to use: build a follow-up campaign to "people who saw it but didn't act". Pair with create_segment + send_broadcast (or send_email) to re-engage them.
Returns: { broadcast: { id, subject }, count, contacts: [{ id, email, first_name, last_name }] }.
Example: { broadcast_id: "bc_abc", limit: 500 }`,
	input: {
		broadcast_id: z.string().describe('Broadcast publicId'),
		limit: z
			.number()
			.int()
			.positive()
			.max(5000)
			.optional()
			.describe('Max contacts to return (default 500)'),
	},
	handler: async ({ broadcast_id, limit }, { api }) => {
		const params: Record<string, string> = {};
		if (limit !== undefined) params['limit'] = String(limit);

		const result = (await api.get(
			`/broadcasts/${encodeURIComponent(broadcast_id)}/non-clickers`,
			params,
		)) as {
			broadcast: { id: string; subject: string };
			count: number;
			contacts: { id: number; email: string }[];
		};

		return respond({
			summary: `Found ${result.count} non-clicker(s) for broadcast "${result.broadcast.subject}".`,
			data: result,
		});
	},
});

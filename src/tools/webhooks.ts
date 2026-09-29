import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapeWebhook } from '../lib/shape.js';
import { defineTool } from '../registry.js';

const WEBHOOK_EVENTS = [
	'email.sent',
	'email.delivered',
	'email.bounced',
	'email.complained',
	'email.opened',
	'email.clicked',
	'email.failed',
	'contact.created',
	'contact.updated',
	'contact.deleted',
	'contact.unsubscribed',
	'domain.created',
	'domain.updated',
	'domain.deleted',
	'domain.verified',
	'domain.failed',
] as const;

defineTool({
	name: 'create_webhook',
	category: 'webhooks',
	description: `Subscribe a URL to receive event notifications via signed POST requests.
When to use: agent is configuring an integration that needs to react to email/contact/domain events in real time.
Returns: shaped webhook with id, url, events[], active=true.
Example: { url: "https://hooks.acme.io/poststack", events: ["email.bounced", "email.complained"] }`,
	input: {
		url: z.string().describe('Webhook endpoint URL'),
		events: z.array(z.enum(WEBHOOK_EVENTS)).describe('Events to subscribe to'),
	},
	handler: async (params, { poststack }) => {
		const { webhook, signingSecret } = await poststack.webhooks.create(params);
		return respond({
			summary: `Created webhook ${webhook.id} subscribed to ${webhook.events.length} event(s). Store the signing secret — only shown once.`,
			data: { ...shapeWebhook(webhook), signingSecret },
		});
	},
});

defineTool({
	name: 'list_webhooks',
	category: 'webhooks',
	description: `List configured webhook endpoints.
When to use: audit which integrations are receiving events.
Returns: { webhooks: [...] } — every webhook on the team (not paginated).
Example: {}`,
	input: {},
	handler: async (_params, { poststack }) => {
		const result = await poststack.webhooks.list();
		const shapedWebhooks = result.webhooks.map(shapeWebhook);
		return respond({
			summary: `Found ${shapedWebhooks.length} webhook(s).`,
			data: { webhooks: shapedWebhooks },
		});
	},
});

defineTool({
	name: 'get_webhook',
	category: 'webhooks',
	description: `Get a webhook's details.
When to use: inspect the URL, event list, or active state for a specific webhook.
Returns: shaped webhook.
Example: { id: 17 }`,
	input: {
		id: z.number().describe('Webhook ID'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.webhooks.get(id);
		return respond({
			summary: `Webhook ${id}: ${result.active ? 'active' : 'disabled'} → ${result.url}`,
			data: shapeWebhook(result),
		});
	},
});

defineTool({
	name: 'update_webhook',
	category: 'webhooks',
	description: `Edit a webhook's URL, event list, or enabled state.
When to use: rotate to a new endpoint, expand/narrow events, or temporarily disable.
Returns: shaped webhook with new state.
Example: { id: 17, enabled: false }`,
	input: {
		id: z.number().describe('Webhook ID'),
		url: z.string().optional().describe('New webhook URL'),
		events: z.array(z.enum(WEBHOOK_EVENTS)).optional().describe('Events to subscribe to'),
		enabled: z.boolean().optional().describe('Enable or disable the webhook'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const result = await poststack.webhooks.update(id, compact(input));
		return respond({
			summary: `Updated webhook ${id}.`,
			data: shapeWebhook(result),
		});
	},
});

defineTool({
	name: 'delete_webhook',
	category: 'webhooks',
	description: `Permanently delete a webhook endpoint.
When to use: the integration is being removed. Confirm with the user — events will no longer be delivered.
Returns: { success: boolean }.
Example: { id: 17 }`,
	input: {
		id: z.number().describe('Webhook ID to delete'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.webhooks.delete(id);
		return respond({
			summary: result.success ? `Deleted webhook ${id}.` : `Could not delete webhook ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'test_webhook',
	category: 'webhooks',
	description: `Send a test event to a webhook's URL to verify it's reachable and the signature verifies.
When to use: after creating or editing a webhook, confirm the endpoint accepts deliveries.
Returns: { success: boolean }.
Example: { id: 17 }`,
	input: {
		id: z.number().describe('Webhook ID to test'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.webhooks.test(id);
		return respond({
			summary: result.success
				? `Test event sent to webhook ${id}.`
				: `Test to webhook ${id} failed.`,
			data: result,
		});
	},
});

defineTool({
	name: 'get_webhook_deliveries',
	category: 'webhooks',
	description: `List recent delivery attempts for a webhook (status, response code, timestamps).
When to use: debug why an integration isn't receiving events — inspect failures before replaying.
Returns: { deliveries: [...], pagination: { page, perPage, total, totalPages } } — newest first.
Example: { id: 17, per_page: 50 }`,
	input: {
		id: z.number().describe('Webhook ID'),
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
	},
	handler: async ({ id, ...params }, { poststack }) => {
		const result = await poststack.webhooks.getDeliveries(id, compact(params));
		return respond({
			summary: `Found ${result.deliveries.length} delivery attempt(s) for webhook ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'replay_webhook_delivery',
	category: 'webhooks',
	description: `Re-deliver a single past webhook delivery (e.g. one that failed because the endpoint was down).
When to use: after fixing the endpoint, replay the missed deliveries found via get_webhook_deliveries.
Returns: { success: boolean }.
Example: { id: 17, delivery_id: 9001 }`,
	input: {
		id: z.number().describe('Webhook ID'),
		delivery_id: z.number().describe('Delivery ID to replay'),
	},
	handler: async ({ id, delivery_id }, { poststack }) => {
		const result = await poststack.webhooks.replay(id, delivery_id);
		return respond({
			summary: result.success
				? `Replayed delivery ${delivery_id} for webhook ${id}.`
				: `Could not replay delivery ${delivery_id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'batch_replay_webhook_deliveries',
	category: 'webhooks',
	description: `Re-deliver EVERY failed delivery for a webhook, oldest first.
When to use: the endpoint was down or broken for a period and the user wants the missed events back. This is the bulk version of replay_webhook_delivery — prefer it over looping, which would re-deliver out of order.
Successful deliveries are never re-sent, so this cannot duplicate events the user already processed. Capped at 1,000 per call; if the result's \`remaining\` is above zero, call again — do NOT report the backlog as cleared.
Returns: { replayed, remaining }.
Example: { id: 17, within_minutes: 120 }`,
	input: {
		id: z.number().describe('Webhook ID'),
		within_minutes: z
			.number()
			.optional()
			.describe('Only deliveries from the last N minutes (max 43200 = 30 days)'),
		event_type: z.string().optional().describe('Only this event type, e.g. "email.bounced"'),
		limit: z.number().optional().describe('Max to replay this call (clamped to 1000)'),
	},
	handler: async ({ id, within_minutes, event_type, limit }, { poststack }) => {
		const result = await poststack.webhooks.batchReplay(
			id,
			compact({ withinMinutes: within_minutes, eventType: event_type, limit }),
		);
		return respond({
			summary:
				result.remaining > 0
					? `Replayed ${result.replayed} failed deliveries for webhook ${id}. ${result.remaining} still queued behind the per-call cap — run this again to continue.`
					: `Replayed ${result.replayed} failed deliveries for webhook ${id}. Nothing left to replay.`,
			data: result,
		});
	},
});

defineTool({
	name: 'rotate_webhook_secret',
	category: 'webhooks',
	description: `Rotate a webhook's signing secret, keeping the old one valid for a grace window. The new secret is returned ONCE here.
When to use: on a scheduled rotation, or when the signing secret may be compromised.
Grace window: events dispatched after this call are signed with the new secret, and for graceHours (24 by default, max 168) they carry a second signature from the OLD one — so the consumer can deploy the new secret without dropping events in between. Pass graceHours: 0 for an immediate cutover, the right call when the secret actually leaked, since a grace window by definition keeps a compromised secret working for its duration.
Returns: shaped webhook plus the new signingSecret (shown once). previousSecretExpiresAt is when the old secret stops verifying; it is omitted when the cutover was immediate.
Example: { id: 17, graceHours: 0 }`,
	input: {
		id: z.number().describe('Webhook ID'),
		graceHours: z
			.number()
			.int()
			.min(0)
			.max(168)
			.optional()
			.describe(
				'How long the old secret stays valid, in hours. Omit for the 24h default; 0 cuts over immediately.',
			),
	},
	handler: async ({ id, ...options }, { poststack }) => {
		const { webhook, signingSecret } = await poststack.webhooks.rotateSecret(
			id,
			compact(options),
		);
		const { previousSecretExpiresAt } = webhook;
		return respond({
			summary: previousSecretExpiresAt
				? `Rotated signing secret for webhook ${id} — old secret valid until ${previousSecretExpiresAt}. Store the new one, only shown once.`
				: `Rotated signing secret for webhook ${id} — old secret is dead now. Store the new one, only shown once.`,
			data: { ...shapeWebhook(webhook), signingSecret },
		});
	},
});

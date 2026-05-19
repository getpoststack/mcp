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
Returns: { webhooks: [...] } — array of shaped webhooks.
Example: { per_page: 50 }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.webhooks.list(compact(params));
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

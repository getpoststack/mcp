import { z } from 'zod';

import { respond } from '../lib/respond.js';
import { shape, shapeSubscriptionTopic } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_subscription_topic',
	category: 'subscription-topics',
	description: `Create a subscription topic (named opt-in/opt-out preference like "Product Updates").
When to use: agent is setting up granular preferences so contacts can subscribe per topic instead of all-or-nothing.
Returns: shaped topic.
Example: { name: "Product Updates", description: "Monthly product news" }`,
	input: {
		name: z.string().describe('Topic name (e.g. "Product Updates")'),
		description: z.string().optional().describe('Topic description'),
	},
	handler: async (params, { api }) => {
		const result = await api.post<unknown>('/subscription-topics', params);
		const shaped = shapeSubscriptionTopic(result);
		const name = typeof shaped['name'] === 'string' ? shaped['name'] : 'topic';
		return respond({
			summary: `Created subscription topic "${name}".`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'list_subscription_topics',
	category: 'subscription-topics',
	description: `List all subscription topics defined for this account.
When to use: pick a topic_id for a broadcast, or audit which preferences exist.
Returns: { items: [topic, ...] } shaped.
Example: {}`,
	input: {},
	handler: async (_args, { api }) => {
		const result = await api.get<unknown>('/subscription-topics');
		const shaped = shape(result);
		const items = Array.isArray(shaped) ? shaped : [];
		return respond({
			summary: `Found ${items.length} subscription topic(s).`,
			data: { items: shaped },
		});
	},
});

defineTool({
	name: 'delete_subscription_topic',
	category: 'subscription-topics',
	description: `Permanently delete a subscription topic. Subscriptions are removed.
When to use: a topic is being retired. Confirm with the user.
Returns: { success: boolean }.
Example: { id: 3 }`,
	input: {
		id: z.number().describe('Topic ID to delete'),
	},
	handler: async ({ id }, { api }) => {
		const result = await api.delete<unknown>(`/subscription-topics/${id}`);
		return respond({
			summary: `Deleted subscription topic ${id}.`,
			data: shape(result),
		});
	},
});

defineTool({
	name: 'get_contact_subscriptions',
	category: 'subscription-topics',
	description: `List the subscription topics a contact is currently opted in to.
When to use: check whether a contact is subscribed to a specific topic before sending.
Returns: { items: [{ topicId, subscribedAt }] }.
Example: { contact_id: "con_abc" }`,
	input: {
		contact_id: z.string().describe('Contact ID'),
	},
	handler: async ({ contact_id }, { api }) => {
		const result = await api.get<unknown>(
			`/subscription-topics/contacts/${encodeURIComponent(contact_id)}/subscriptions`,
		);
		const shaped = shape(result);
		const items = Array.isArray(shaped) ? shaped : [];
		return respond({
			summary: `Contact ${contact_id} is subscribed to ${items.length} topic(s).`,
			data: { items: shaped },
		});
	},
});

defineTool({
	name: 'subscribe_contact_to_topic',
	category: 'subscription-topics',
	description: `Opt a contact in to a subscription topic.
When to use: explicit user consent ("subscribe me to product updates").
Returns: shaped subscription record.
Example: { contact_id: "con_abc", topic_id: 3 }`,
	input: {
		contact_id: z.string().describe('Contact ID'),
		topic_id: z.number().describe('Topic ID to subscribe to'),
	},
	handler: async ({ contact_id, topic_id }, { api }) => {
		const result = await api.post<unknown>(
			`/subscription-topics/contacts/${encodeURIComponent(contact_id)}/subscriptions`,
			{ topic_id },
		);
		return respond({
			summary: `Subscribed contact ${contact_id} to topic ${topic_id}.`,
			data: shape(result),
		});
	},
});

defineTool({
	name: 'unsubscribe_contact_from_topic',
	category: 'subscription-topics',
	description: `Opt a contact out of a subscription topic.
When to use: explicit user opt-out for a single preference (the contact remains in other topics and the global list).
Returns: { success: boolean }.
Example: { contact_id: "con_abc", topic_id: 3 }`,
	input: {
		contact_id: z.string().describe('Contact ID'),
		topic_id: z.number().describe('Topic ID to unsubscribe from'),
	},
	handler: async ({ contact_id, topic_id }, { api }) => {
		const result = await api.delete<unknown>(
			`/subscription-topics/contacts/${encodeURIComponent(contact_id)}/subscriptions/${topic_id}`,
		);
		return respond({
			summary: `Unsubscribed contact ${contact_id} from topic ${topic_id}.`,
			data: shape(result),
		});
	},
});

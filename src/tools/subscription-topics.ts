import { z } from 'zod';

import { compact } from '../lib/compact.js';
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
	handler: async (params, { poststack }) => {
		const { topic } = await poststack.subscriptionTopics.create(compact(params));
		return respond({
			summary: `Created subscription topic "${topic.name}".`,
			data: shapeSubscriptionTopic(topic),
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
	handler: async (_args, { poststack }) => {
		const { topics } = await poststack.subscriptionTopics.list();
		const items = topics.map(shapeSubscriptionTopic);
		return respond({
			summary: `Found ${items.length} subscription topic(s).`,
			data: { items },
		});
	},
});

defineTool({
	name: 'delete_subscription_topic',
	category: 'subscription-topics',
	description: `Permanently delete a subscription topic. Subscriptions are removed.
When to use: a topic is being retired. Confirm with the user.
Returns: { success: boolean }.
Example: { id: "top_abc" }`,
	input: {
		id: z.string().describe('Topic publicId to delete, e.g. top_abc'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.subscriptionTopics.delete(id);
		return respond({
			summary: result.success
				? `Deleted subscription topic ${id}.`
				: `Could not delete subscription topic ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'get_contact_subscriptions',
	category: 'subscription-topics',
	description: `List a contact's explicit subscription-topic choices.
When to use: check whether a contact is subscribed to a specific topic before sending. Topics are opt-out: a topic with NO entry here means the contact IS subscribed; subscribed=false is an opt-out (topic-scoped broadcasts skip them).
Returns: { items: [{ topic_id (top_…), topic_name, subscribed, updated_at }] }.
Example: { contact_id: "con_abc" }`,
	input: {
		contact_id: z.string().describe('Contact publicId, e.g. con_abc'),
	},
	handler: async ({ contact_id }, { poststack }) => {
		const { subscriptions } =
			await poststack.subscriptionTopics.getContactSubscriptions(contact_id);
		const items = subscriptions.map((s) => ({
			topic_id: s.topic?.publicId ?? null,
			topic_name: s.topic?.name ?? null,
			subscribed: s.subscribed,
			updated_at: s.updatedAt,
		}));
		const optedOut = items.filter((i) => !i.subscribed).length;
		return respond({
			summary: `Contact ${contact_id} has ${items.length} explicit topic choice(s): ${items.length - optedOut} subscribed, ${optedOut} opted out. Topics not listed default to subscribed.`,
			data: { items },
		});
	},
});

defineTool({
	name: 'subscribe_contact_to_topic',
	category: 'subscription-topics',
	description: `Opt a contact in to a subscription topic.
When to use: explicit user consent ("subscribe me to product updates").
Returns: shaped subscription record.
Example: { contact_id: "con_abc", topic_id: "top_abc" }`,
	input: {
		contact_id: z.string().describe('Contact publicId, e.g. con_abc'),
		topic_id: z.string().describe('Topic publicId to subscribe to, e.g. top_abc'),
	},
	handler: async ({ contact_id, topic_id }, { poststack }) => {
		const result = await poststack.subscriptionTopics.subscribe(contact_id, topic_id);
		return respond({
			summary: `Subscribed contact ${contact_id} to topic ${topic_id}.`,
			data: shape(result.subscription),
		});
	},
});

defineTool({
	name: 'unsubscribe_contact_from_topic',
	category: 'subscription-topics',
	description: `Opt a contact out of a subscription topic.
When to use: explicit user opt-out for a single preference (the contact remains in other topics and the global list).
Returns: shaped subscription record (subscribed=false).
Example: { contact_id: "con_abc", topic_id: "top_abc" }`,
	input: {
		contact_id: z.string().describe('Contact publicId, e.g. con_abc'),
		topic_id: z.string().describe('Topic publicId to unsubscribe from, e.g. top_abc'),
	},
	handler: async ({ contact_id, topic_id }, { poststack }) => {
		// The API returns the upserted row, not { success } — the old check read
		// an absent field and reported every successful opt-out as a failure.
		const result = await poststack.subscriptionTopics.unsubscribe(contact_id, topic_id);
		return respond({
			summary: `Unsubscribed contact ${contact_id} from topic ${topic_id}.`,
			data: shape(result.subscription),
		});
	},
});

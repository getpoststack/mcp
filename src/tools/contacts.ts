import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapeContact, shapePaginated } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_contact',
	category: 'contacts',
	description: `Create a new contact (person who can receive emails / broadcasts).
When to use: ingest a new signup, programmatic enrollment, or one-off addition. For bulk imports prefer the API import endpoint.
Returns: shaped contact (id, email, names, properties, createdAt).
Example: { email: "ada@lovelace.io", first_name: "Ada", properties: { plan: "pro" } }`,
	input: {
		email: z.string().describe('Contact email address'),
		first_name: z.string().optional().describe('First name'),
		last_name: z.string().optional().describe('Last name'),
		unsubscribed: z.boolean().optional().describe('Whether the contact is unsubscribed'),
		properties: z.record(z.unknown()).optional().describe('Custom properties'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.contacts.create(compact(params));
		return respond({
			summary: `Created contact ${result.email} (id ${result.id}).`,
			data: shapeContact(result),
		});
	},
});

defineTool({
	name: 'list_contacts',
	category: 'contacts',
	description: `List contacts with optional search and segment filtering.
When to use: browse the contact book, find candidates by email/name fragment, or list members of a segment.
Returns: { items[], meta } — paginated shaped contacts.
Example: { search: "@acme.io", segment_id: "seg_xyz" }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
		search: z.string().optional().describe('Search by email or name'),
		segment_id: z.string().optional().describe('Filter by segment ID'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.contacts.list(compact(params));
		const shaped = shapePaginated(result, shapeContact);
		return respond({
			summary: `Found ${shaped.items.length} contacts on this page.`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'get_contact',
	category: 'contacts',
	description: `Get full details of a contact by id.
When to use: inspect a specific contact's properties, subscription state, or last activity.
Returns: shaped contact with email, names, properties, unsubscribed flag, createdAt.
Example: { id: "con_abc123" }`,
	input: {
		id: z.string().describe('Contact ID'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.contacts.get(id);
		return respond({
			summary: `Contact ${result.email}${result.unsubscribed ? ' (unsubscribed)' : ''}.`,
			data: shapeContact(result),
		});
	},
});

defineTool({
	name: 'update_contact',
	category: 'contacts',
	description: `Update an existing contact's name, properties, or subscription state.
When to use: keep the contact record in sync with your app (name change, plan upgrade, opt-out).
Returns: shaped contact reflecting the new state.
Example: { id: "con_abc123", properties: { plan: "scale" } }`,
	input: {
		id: z.string().describe('Contact ID'),
		first_name: z.string().optional().describe('First name'),
		last_name: z.string().optional().describe('Last name'),
		unsubscribed: z.boolean().optional().describe('Whether the contact is unsubscribed'),
		properties: z.record(z.unknown()).optional().describe('Custom properties'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const result = await poststack.contacts.update(id, compact(input));
		return respond({
			summary: `Updated contact ${result.email}.`,
			data: shapeContact(result),
		});
	},
});

defineTool({
	name: 'delete_contact',
	category: 'contacts',
	description: `Permanently delete a contact (irreversible — use unsubscribe_contact for opt-outs).
When to use: GDPR erasure or removing a test contact. For unsubscribes, prefer unsubscribe_contact which preserves history.
Returns: { success: boolean }.
Example: { id: "con_abc123" }`,
	input: {
		id: z.string().describe('Contact ID to delete'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.contacts.delete(id);
		return respond({
			summary: result.success ? `Deleted contact ${id}.` : `Could not delete contact ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'unsubscribe_contact',
	category: 'contacts',
	description: `Mark a contact as unsubscribed from all email (preserves the contact record).
When to use: handle an unsubscribe request received outside PostStack (e.g. CS ticket, app preference).
Returns: { success: boolean }.
Example: { id: "con_abc123" }`,
	input: {
		id: z.string().describe('Contact ID to unsubscribe'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.contacts.unsubscribe(id);
		return respond({
			summary: `Unsubscribed contact ${result.email}.`,
			data: shapeContact(result),
		});
	},
});

defineTool({
	name: 'get_contact_by_email',
	category: 'contacts',
	description: `Look up a contact by their email address.
When to use: agent has an email address (e.g. from a webhook, signup, or user message) and wants the full contact record without paginating list_contacts. Returns 404 if no contact exists with that email — use create_contact to add one.
Returns: shaped contact (id, email, names, properties, unsubscribed, createdAt).
Example: { email: "ada@lovelace.io" }`,
	input: {
		email: z.string().email().describe('Email address to look up (case-insensitive)'),
	},
	handler: async ({ email }, { poststack }) => {
		const contact = await poststack.contacts.getByEmail(email);
		return respond({
			summary: `Contact ${contact.email}${contact.unsubscribed ? ' (unsubscribed)' : ''} — id ${contact.id}.`,
			data: shapeContact(contact),
		});
	},
});

defineTool({
	name: 'get_contact_activity',
	category: 'contacts',
	description: `Get a contact's recent email-event timeline grouped by event type (sent / delivered / opened / clicked / bounced / complained / failed).
When to use: investigate a specific contact's engagement history before sending — e.g. did they bounce on the last campaign, are they frequently opening, when did they last click. Pass email OR id; email triggers a lookup, id is direct.
Returns: { contact_id, email, total, events: { sent, delivered, opened, clicked, bounced, complained, failed, other } } where each is an array of { event_id, event_type, created_at, email_id, subject, from, geo_country, ua_client, is_prefetch, metadata }.
Example: { email: "ada@lovelace.io", limit: 20 }`,
	input: {
		email: z.string().email().optional().describe('Contact email (alternative to id)'),
		id: z
			.number()
			.int()
			.positive()
			.optional()
			.describe('Numeric contact id (alternative to email)'),
		limit: z
			.number()
			.int()
			.positive()
			.max(500)
			.optional()
			.describe('Max events to return (default 50)'),
		since: z.string().optional().describe('ISO 8601 cutoff — only events after this timestamp'),
	},
	handler: async ({ email, id, limit, since }, { api, poststack }) => {
		let contactId = id;
		if (!contactId) {
			if (!email) {
				throw new Error('Either email or id is required');
			}
			const contact = await poststack.contacts.getByEmail(email);
			contactId = Number(contact.id);
		}

		const params = new URLSearchParams();
		if (limit !== undefined) params.set('limit', String(limit));
		if (since !== undefined) params.set('since', since);
		const qs = params.toString();
		const path = qs
			? `/contacts/${contactId}/activity?${qs}`
			: `/contacts/${contactId}/activity`;

		const result = (await api.get(path)) as {
			contact_id: string;
			email: string;
			total: number;
			events: Record<string, unknown[]>;
		};

		const counts = Object.entries(result.events)
			.filter(([, arr]) => arr.length > 0)
			.map(([k, arr]) => `${arr.length} ${k}`)
			.join(', ');

		return respond({
			summary: `Activity for ${result.email}: ${result.total} event(s) — ${counts || 'none'}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'get_engagement_summary',
	category: 'contacts',
	description: `Get a single contact's engagement summary: segment + lifetime counts + open / click rates + last open / click + top tags.
When to use: agent wants to qualify a contact before sending — e.g. "is Ada a frequent opener?", "should we exclude her from a re-engagement push?". Distinct from get_contact_activity which returns the raw timeline.
Returns: { segment, last_engaged_at, engagement_calculated_at, lifetime_sent, lifetime_delivered, lifetime_opened, lifetime_clicked, open_rate, click_rate, last_open, last_click, top_tags: [{ tag, count }] }.
Example: { email: "ada@lovelace.io" }`,
	input: {
		email: z.string().email().optional().describe('Contact email (alternative to id)'),
		id: z
			.number()
			.int()
			.positive()
			.optional()
			.describe('Numeric contact id (alternative to email)'),
	},
	handler: async ({ email, id }, { api, poststack }) => {
		let contactId = id;
		if (!contactId) {
			if (!email) throw new Error('Either email or id is required');
			const contact = await poststack.contacts.getByEmail(email);
			contactId = Number(contact.id);
		}

		const result = (await api.get(`/contacts/${contactId}/engagement`)) as {
			segment: string;
			lifetime_sent: number;
			lifetime_delivered: number;
			lifetime_opened: number;
			lifetime_clicked: number;
			open_rate: number;
			click_rate: number;
			last_open: string | null;
			last_click: string | null;
			top_tags: { tag: string; count: number }[];
		};

		const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
		return respond({
			summary: `Engagement: ${result.segment} — ${result.lifetime_delivered} delivered, open ${pct(result.open_rate)}, click ${pct(result.click_rate)}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'search_contacts',
	category: 'contacts',
	description: `Search contacts with filters (segment, engagement, unsubscribed) and a fuzzy query across email/first_name/last_name. Adds a match_reason on each row indicating which field matched the query.
When to use: agent needs to find a candidate set — e.g. "active contacts at @acme.io", "all dormant contacts", "people called Sarah". Use list_contacts for plain pagination without query, or use this when you need filtering or per-row match annotation.
Returns: { items: [shaped contact + match_reason], meta: { page, perPage, total, totalPages } }.
Example: { query: "ada", filters: { engagement_segment: "active" }, limit: 25 }`,
	input: {
		query: z
			.string()
			.optional()
			.describe('Substring to match against email, first_name, last_name'),
		filters: z
			.object({
				segment_id: z.string().optional(),
				engagement_segment: z.enum(['active', 'at_risk', 'dormant']).optional(),
				unsubscribed: z.boolean().optional(),
			})
			.optional()
			.describe('Optional filters'),
		limit: z.number().int().positive().max(100).optional().describe('Max results (default 50)'),
		page: z.number().int().positive().optional().describe('Page number (default 1)'),
	},
	handler: async ({ query, filters, limit, page }, { api }) => {
		const params: Record<string, string> = {
			page: String(page ?? 1),
			per_page: String(limit ?? 50),
		};
		if (query) params['search'] = query;
		if (filters?.segment_id) params['segment_id'] = filters.segment_id;
		if (filters?.engagement_segment) {
			params['engagement_segment'] = filters.engagement_segment;
		}
		if (filters?.unsubscribed !== undefined) {
			params['unsubscribed'] = String(filters.unsubscribed);
		}

		const result = (await api.get('/contacts', params)) as {
			data: {
				id: number;
				email: string;
				firstName: string | null;
				lastName: string | null;
				teamId?: number;
			}[];
			meta: { page: number; perPage: number; total: number; totalPages: number };
		};

		const annotated = result.data.map((c) => {
			const reasons: string[] = [];
			if (query) {
				const q = query.toLowerCase();
				if (c.email.toLowerCase().includes(q)) reasons.push('email');
				if (c.firstName?.toLowerCase().includes(q)) reasons.push('first_name');
				if (c.lastName?.toLowerCase().includes(q)) reasons.push('last_name');
			}
			const { teamId: _drop, ...shaped } = c;
			return { ...shaped, match_reason: reasons.length ? reasons : ['filter'] };
		});

		return respond({
			summary: `Found ${result.meta.total} match(es)${query ? ` for "${query}"` : ''}; returning page ${result.meta.page}/${result.meta.totalPages}.`,
			data: { items: annotated, meta: result.meta },
		});
	},
});

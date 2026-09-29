import { z } from 'zod';

import { respond } from '../lib/respond.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'get_contact_activity',
	category: 'contacts',
	description: `Get a contact's recent email-event timeline grouped by event type (sent / delivered / opened / clicked / bounced / complained / failed).
When to use: investigate a specific contact's engagement history before sending — e.g. did they bounce on the last campaign, are they frequently opening, when did they last click. Pass email OR id; email triggers a lookup, id is direct.
Returns: { contact_id, email, total, events: { sent, delivered, opened, clicked, bounced, complained, failed, other } } where each is an array of { event_id, event_type, created_at, email_id, subject, from, geo_country, ua_client, is_prefetch, metadata }.
Example: { email: "ada@lovelace.io", limit: 20 }`,
	input: {
		email: z.email().optional().describe('Contact email (alternative to id)'),
		id: z.string().optional().describe('Contact publicId, e.g. con_… (alternative to email)'),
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
			contactId = contact.publicId;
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
		email: z.email().optional().describe('Contact email (alternative to id)'),
		id: z.string().optional().describe('Contact publicId, e.g. con_… (alternative to email)'),
	},
	handler: async ({ email, id }, { api, poststack }) => {
		let contactId = id;
		if (!contactId) {
			if (!email) throw new Error('Either email or id is required');
			const contact = await poststack.contacts.getByEmail(email);
			contactId = contact.publicId;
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
				id: string;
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

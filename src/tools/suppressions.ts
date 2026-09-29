import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapePaginated, shapeSuppression } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'list_suppressions',
	category: 'suppressions',
	description: `List suppressed email addresses (will not receive any emails).
When to use: audit which addresses are blocked, or paginate to find a specific entry.
Returns: { items[], meta } — paginated suppressions with reason and createdAt.
Example: { per_page: 100 }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.suppressions.list(compact(params));
		const shaped = shapePaginated(result, shapeSuppression);
		return respond({
			summary: `Found ${shaped.items.length} suppressions on this page.`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'add_suppression',
	category: 'suppressions',
	description: `Block an email address from receiving any future sends.
When to use: a recipient asked to be removed (manual), or you're importing prior bounces/complaints.
Returns: shaped suppression record.
Example: { email: "bouncy@aol.com", reason: "hard_bounce" }`,
	input: {
		email: z.string().describe('Email address to suppress'),
		reason: z
			.enum(['hard_bounce', 'complaint', 'manual', 'unsubscribe'])
			.optional()
			.describe('Reason for suppression (defaults to "manual")'),
	},
	handler: async (params, { poststack }) => {
		// The API requires a reason; default to "manual" so the documented
		// optional-input ergonomics hold instead of 400-ing.
		const result = await poststack.suppressions.add({
			email: params.email,
			reason: params.reason ?? 'manual',
		});
		return respond({
			summary: result.success
				? `Suppressed ${params.email}.`
				: `Could not suppress ${params.email}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'remove_suppression',
	category: 'suppressions',
	description: `Remove an address from the suppression list (sends will resume).
When to use: a previously-suppressed user has explicitly opted back in, or a bounce was a misconfiguration.
Returns: { success: boolean }.
Example: { email: "fixed@aol.com" }`,
	input: {
		email: z.string().describe('Email address to unsuppress'),
	},
	handler: async ({ email }, { poststack }) => {
		const result = await poststack.suppressions.remove(email);
		return respond({
			summary: result.success
				? `Removed ${email} from suppression list.`
				: `Could not remove ${email}.`,
			data: result,
		});
	},
});

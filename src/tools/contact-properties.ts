import { z } from 'zod';

import { respond } from '../lib/respond.js';
import { shape, shapeContactProperty } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_contact_property',
	category: 'contact-properties',
	description: `Define a custom contact property (typed schema for the contact.properties field).
When to use: agent is extending the contact data model — e.g. add a "plan" or "company" field that other tools can filter on.
Returns: shaped property definition.
Example: { name: "plan", label: "Subscription Plan", type: "select", options: ["free","pro","scale"] }`,
	input: {
		name: z.string().describe('Property key name (e.g. "plan")'),
		label: z.string().describe('Display label (e.g. "Subscription Plan")'),
		type: z
			.enum(['text', 'number', 'boolean', 'date', 'select'])
			.optional()
			.describe('Property type (defaults to "text")'),
		options: z.array(z.string()).optional().describe('Options for select-type properties'),
		required: z.boolean().optional().describe('Whether this property is required'),
	},
	handler: async (params, { api }) => {
		const result = await api.post<unknown>('/contact-properties', params);
		const shaped = shapeContactProperty(result);
		const name = typeof shaped['label'] === 'string' ? shaped['label'] : 'property';
		return respond({
			summary: `Created contact property "${name}".`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'list_contact_properties',
	category: 'contact-properties',
	description: `List all custom contact properties defined for this account.
When to use: discover which custom fields are available before creating/updating contacts.
Returns: { items: [property, ...] }.
Example: {}`,
	input: {},
	handler: async (_args, { api }) => {
		const result = await api.get<unknown>('/contact-properties');
		const shaped = shape(result);
		const items = Array.isArray(shaped) ? shaped : [];
		return respond({
			summary: `Found ${items.length} contact property definition(s).`,
			data: { items: shaped },
		});
	},
});

defineTool({
	name: 'update_contact_property',
	category: 'contact-properties',
	description: `Edit a custom contact property's label, options or required flag.
When to use: rename a label, expand the option list for a select, or toggle the required flag. Cannot change the type after creation.
Returns: shaped property.
Example: { id: 5, options: ["free","pro","scale","enterprise"] }`,
	input: {
		id: z.number().describe('Property ID'),
		label: z.string().optional().describe('New display label'),
		options: z.array(z.string()).optional().describe('Updated options for select type'),
		required: z.boolean().optional().describe('Whether this property is required'),
	},
	handler: async ({ id, ...input }, { api }) => {
		const result = await api.patch<unknown>(`/contact-properties/${id}`, input);
		return respond({
			summary: `Updated contact property ${id}.`,
			data: shapeContactProperty(result),
		});
	},
});

defineTool({
	name: 'delete_contact_property',
	category: 'contact-properties',
	description: `Remove a custom contact property definition. Values already stored on contacts are left in place (they stay in each contact's properties; only the definition — its label, type and options — is deleted).
When to use: a property is unused and being retired. To clear the stored values too, update_contact each affected contact.
Returns: { success: boolean }.
Example: { id: 5 }`,
	input: {
		id: z.number().describe('Property ID to delete'),
	},
	handler: async ({ id }, { api }) => {
		const result = await api.delete<unknown>(`/contact-properties/${id}`);
		return respond({
			summary: `Deleted contact property ${id}.`,
			data: shape(result),
		});
	},
});

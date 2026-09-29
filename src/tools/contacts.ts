import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapeContact, shapePaginated } from '../lib/shape.js';
import { defineTool } from '../registry.js';

import './contacts-engagement.js';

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
		properties: z.record(z.string(), z.unknown()).optional().describe('Custom properties'),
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
		properties: z.record(z.string(), z.unknown()).optional().describe('Custom properties'),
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
		email: z.email().describe('Email address to look up (case-insensitive)'),
	},
	handler: async ({ email }, { poststack }) => {
		const contact = await poststack.contacts.getByEmail(email);
		return respond({
			summary: `Contact ${contact.email}${contact.unsubscribed ? ' (unsubscribed)' : ''} — id ${contact.id}.`,
			data: shapeContact(contact),
		});
	},
});

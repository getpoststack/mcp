import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapeSegment } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_segment',
	category: 'segments',
	description: `Create a static contact segment (manually-managed list).
When to use: agent needs a named bucket of contacts to send a broadcast to. Add members via add_contacts_to_segment.
Returns: shaped segment with id and contactCount=0.
Example: { name: "Spring 2026 launch" }`,
	input: {
		name: z.string().describe('Segment name'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.segments.create(params);
		return respond({
			summary: `Created segment "${result.name}" (id ${result.id}).`,
			data: shapeSegment(result),
		});
	},
});

defineTool({
	name: 'list_segments',
	category: 'segments',
	description: `List contact segments.
When to use: pick a segment id for create_broadcast or list_contacts(segment_id=…).
Returns: { segments: [...] } — array of shaped segments with contactCount.
Example: { per_page: 50 }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.segments.list(compact(params));
		const shapedSegments = result.segments.map(shapeSegment);
		return respond({
			summary: `Found ${shapedSegments.length} segment(s).`,
			data: { segments: shapedSegments },
		});
	},
});

defineTool({
	name: 'get_segment',
	category: 'segments',
	description: `Get a segment's details and member count.
When to use: confirm a segment's contactCount before broadcasting (to estimate volume).
Returns: shaped segment (name, contactCount, createdAt).
Example: { id: "seg_abc" }`,
	input: {
		id: z.string().describe('Segment ID'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.segments.get(id);
		return respond({
			summary: `Segment "${result.name}": ${result.contactCount} contacts.`,
			data: shapeSegment(result),
		});
	},
});

defineTool({
	name: 'update_segment',
	category: 'segments',
	description: `Rename an existing segment.
When to use: clean up segment names. Membership is unaffected.
Returns: shaped segment with new name.
Example: { id: "seg_abc", name: "Spring 2026 launch (final)" }`,
	input: {
		id: z.string().describe('Segment ID'),
		name: z.string().describe('New segment name'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const result = await poststack.segments.update(id, input);
		return respond({
			summary: `Renamed segment ${id} → "${result.name}".`,
			data: shapeSegment(result),
		});
	},
});

defineTool({
	name: 'delete_segment',
	category: 'segments',
	description: `Delete a segment definition. Contacts in it are NOT deleted.
When to use: remove an obsolete segment. Confirm with the user.
Returns: { success: boolean }.
Example: { id: "seg_abc" }`,
	input: {
		id: z.string().describe('Segment ID to delete'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.segments.delete(id);
		return respond({
			summary: result.success ? `Deleted segment ${id}.` : `Could not delete segment ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'add_contacts_to_segment',
	category: 'segments',
	description: `Add one or more contacts to a segment.
When to use: enroll specific contacts in an existing segment (e.g. agent built a list and wants to materialise it).
Returns: { added: number } or similar success indicator.
Example: { id: "seg_abc", contact_ids: ["con_1", "con_2"] }`,
	input: {
		id: z.string().describe('Segment ID'),
		contact_ids: z.array(z.string()).describe('Contact IDs to add'),
	},
	handler: async ({ id, contact_ids }, { poststack }) => {
		const result = await poststack.segments.addContacts(id, { contact_ids });
		return respond({
			summary: `Added ${contact_ids.length} contact(s) to segment ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'remove_contact_from_segment',
	category: 'segments',
	description: `Remove a single contact from a segment.
When to use: targeted removal (e.g. opt-out, manual exclusion). Does not delete the contact.
Returns: { success: boolean }.
Example: { id: "seg_abc", contact_id: "con_1" }`,
	input: {
		id: z.string().describe('Segment ID'),
		contact_id: z.string().describe('Contact ID to remove'),
	},
	handler: async ({ id, contact_id }, { poststack }) => {
		const result = await poststack.segments.removeContact(id, contact_id);
		return respond({
			summary: `Removed contact ${contact_id} from segment ${id}.`,
			data: result,
		});
	},
});

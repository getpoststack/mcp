import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shape, shapeSignupForm } from '../lib/shape.js';
import { defineTool } from '../registry.js';

const FIELD_TYPES = ['email', 'text', 'select'] as const;

const formFieldSchema = z.object({
	name: z.string().min(1).max(50).describe('Field key (used in submissions)'),
	type: z.enum(FIELD_TYPES).describe('Field input type'),
	label: z.string().min(1).max(100).describe('Display label'),
	required: z.boolean().describe('Whether the user must fill it in'),
	placeholder: z.string().max(200).optional().describe('Optional placeholder text'),
	options: z
		.array(z.string())
		.optional()
		.describe('Options for select-type fields; ignored otherwise'),
});

defineTool({
	name: 'list_signup_forms',
	category: 'signup-forms',
	description: `List embeddable signup forms.
When to use: discover existing forms before creating a duplicate. Each form gets a publicId you can use in the embed snippet.
Returns: { items[], meta } — paginated forms with name, active flag, submission count.
Example: { per_page: 50 }`,
	input: {
		page: z.number().optional().describe('Page number (default 1)'),
		per_page: z.number().optional().describe('Results per page (default 20)'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.signupForms.list(compact(params));
		const items = (result.data ?? []).map(shapeSignupForm);
		const summary = `Found ${items.length} signup form(s).`;
		const data: { items: typeof items; meta?: unknown } = { items };
		if (result.meta !== undefined) data.meta = result.meta;
		return respond({
			summary,
			data,
		});
	},
});

defineTool({
	name: 'get_signup_form',
	category: 'signup-forms',
	description: `Get full details of a signup form including its fields, target segment, and submission count.
When to use: inspecting fields before embedding, or checking how many submissions a form has received.
Returns: shaped form with fields[], segmentId, topicId, submissionCount.
Example: { id: "sf_xyz789" }`,
	input: {
		id: z.string().describe('Signup form publicId (e.g. "sf_xyz789")'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.signupForms.get(id);
		const form = shapeSignupForm(result);
		const fieldCount = Array.isArray((form as { fields?: unknown }).fields)
			? ((form as { fields: unknown[] }).fields.length as number)
			: 0;
		const submissions =
			typeof form['submissionCount'] === 'number' ? form['submissionCount'] : 0;
		return respond({
			summary: `Form ${id}: ${fieldCount} field(s), ${submissions} submission(s).`,
			data: form,
		});
	},
});

defineTool({
	name: 'create_signup_form',
	category: 'signup-forms',
	description: `Create an embeddable signup form. Submissions create a contact and optionally add them to a segment / subscription topic.
When to use: building a new lead-capture form for a landing page.
Returns: shaped form with publicId — use it in the embed code.
Example: { name: "Newsletter signup", segment_id: "seg_newsletter", fields: [{ name: "email", type: "email", label: "Email", required: true }] }`,
	input: {
		name: z.string().min(1).max(100).describe('Internal form name (not shown to submitters)'),
		segment_id: z
			.string()
			.min(1)
			.optional()
			.describe('Segment publicId (seg_*) — submitters are added to this segment'),
		topic_id: z
			.string()
			.min(1)
			.optional()
			.describe('Subscription topic publicId (top_*) — submitters are opted into this topic'),
		fields: z
			.array(formFieldSchema)
			.min(1)
			.max(10)
			.describe(
				'Form fields, 1–10. Should include at least one email field. A field whose name matches a contact property key is saved to that property on submit (type-checked); other extra fields are ignored.',
			),
		success_message: z
			.string()
			.max(500)
			.optional()
			.describe('Shown after successful submission (overrides default)'),
		redirect_url: z.string().url().optional().describe('Redirect URL after submission'),
	},
	handler: async (params, { poststack }) => {
		// The SDK input type currently declares `segment_id` / `topic_id` as
		// `number`, but the API schema and form-controller resolve them from
		// publicIds (`seg_*` / `top_*`). The SDK type is the bug; the runtime
		// is correct. Cast through unknown so we send what the server actually
		// expects without papering over the type drift inside this module.
		const result = await poststack.signupForms.create(
			compact(params) as unknown as Parameters<typeof poststack.signupForms.create>[0],
		);
		const form = shapeSignupForm(result);
		const publicId = typeof form['publicId'] === 'string' ? form['publicId'] : '?';
		return respond({
			summary: `Created signup form ${publicId}.`,
			data: form,
		});
	},
});

defineTool({
	name: 'update_signup_form',
	category: 'signup-forms',
	description: `Update a signup form's fields, target segment/topic, messaging, or active state.
When to use: tweak the form without re-embedding. Set active=false to stop accepting new submissions while keeping the form.
Returns: shaped form with new state.
Example: { id: "sf_xyz789", active: false }`,
	input: {
		id: z.string().describe('Signup form publicId'),
		name: z.string().min(1).max(100).optional().describe('New internal name'),
		segment_id: z
			.string()
			.min(1)
			.nullable()
			.optional()
			.describe('New segment publicId, or null to detach'),
		topic_id: z
			.string()
			.min(1)
			.nullable()
			.optional()
			.describe('New topic publicId, or null to detach'),
		fields: z
			.array(formFieldSchema)
			.min(1)
			.max(10)
			.optional()
			.describe('Replacement field list — submitted = full replacement, not patch'),
		success_message: z.string().max(500).optional().describe('New success message'),
		redirect_url: z.string().url().nullable().optional().describe('New redirect URL or null'),
		active: z.boolean().optional().describe('Whether the form is accepting submissions'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		// Same SDK-type-vs-runtime mismatch as create_signup_form (see note above).
		const result = await poststack.signupForms.update(
			id,
			compact(input) as unknown as Parameters<typeof poststack.signupForms.update>[1],
		);
		return respond({
			summary: `Updated signup form ${id}.`,
			data: shapeSignupForm(result),
		});
	},
});

defineTool({
	name: 'delete_signup_form',
	category: 'signup-forms',
	description: `Permanently delete a signup form. Embedded copies on existing pages will fail with 404.
When to use: retiring a form. Prefer update_signup_form with active=false if you might want to revive it.
Returns: { success: boolean }.
Example: { id: "sf_xyz789" }`,
	input: {
		id: z.string().describe('Signup form publicId to delete'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.signupForms.delete(id);
		return respond({
			summary: result.success
				? `Deleted signup form ${id}.`
				: `Could not delete signup form ${id}.`,
			data: shape(result),
		});
	},
});

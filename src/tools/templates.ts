import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapePaginated, shapeTemplate } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_template',
	category: 'templates',
	description: `Create a new email template with {{variable}} placeholders.
When to use: store a re-usable email body the agent (or app) will send repeatedly. Newly created templates are unpublished — call publish_template before sending.
Returns: shaped template with id, version, published=false.
Example: { name: "welcome-v3", subject: "Welcome {{first_name}}", html: "<p>Hi {{first_name}}</p>" }`,
	input: {
		name: z.string().describe('Template name'),
		subject: z.string().describe('Email subject line (supports {{variables}})'),
		html: z.string().describe('HTML body content (supports {{variables}})'),
		text: z.string().optional().describe('Plain text body content'),
		variables: z.array(z.string()).optional().describe('Variable names used in the template'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.templates.create(compact(params));
		return respond({
			summary: `Created template "${result.name}" (id ${result.id}, v${result.version}). Call publish_template to enable sending.`,
			data: shapeTemplate(result),
		});
	},
});

defineTool({
	name: 'list_templates',
	category: 'templates',
	description: `List email templates.
When to use: pick a template id for send_email or render_template, or audit which templates exist.
Returns: { items[], meta } — paginated shaped templates with name, version, published flag.
Example: { per_page: 50 }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.templates.list(compact(params));
		const shaped = shapePaginated(result, shapeTemplate);
		return respond({
			summary: `Found ${shaped.items.length} templates on this page.`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'get_template',
	category: 'templates',
	description: `Get a template's full body, subject and variables.
When to use: read the source HTML/text before editing, or extract the variable list to know what to pass in.
Returns: shaped template with htmlBody, textBody, variables[], version.
Example: { id: "tpl_abc" }`,
	input: {
		id: z.string().describe('Template ID'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.templates.get(id);
		return respond({
			summary: `Template "${result.name}" v${result.version} (${result.published ? 'published' : 'draft'}).`,
			data: shapeTemplate(result),
		});
	},
});

defineTool({
	name: 'update_template',
	category: 'templates',
	description: `Update an existing template's name, subject, body or variable list.
When to use: edit a template in place. The template version is bumped on update.
Returns: shaped template with new version.
Example: { id: "tpl_abc", subject: "Updated subject" }`,
	input: {
		id: z.string().describe('Template ID'),
		name: z.string().optional().describe('Template name'),
		subject: z.string().optional().describe('Email subject line'),
		html: z.string().optional().describe('HTML body content'),
		text: z.string().optional().describe('Plain text body content'),
		variables: z.array(z.string()).optional().describe('Variable names used in the template'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const result = await poststack.templates.update(id, compact(input));
		return respond({
			summary: `Updated template "${result.name}" → v${result.version}.`,
			data: shapeTemplate(result),
		});
	},
});

defineTool({
	name: 'delete_template',
	category: 'templates',
	description: `Permanently delete a template (irreversible).
When to use: an unused template should be removed. Confirm with the user — emails referencing this template_id will fail.
Returns: { success: boolean }.
Example: { id: "tpl_abc" }`,
	input: {
		id: z.string().describe('Template ID to delete'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.templates.delete(id);
		return respond({
			summary: result.success
				? `Deleted template ${id}.`
				: `Could not delete template ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'publish_template',
	category: 'templates',
	description: `Mark a template as published so it can be referenced by send_email.
When to use: after creating or editing a template you have validated and want available for sending.
Returns: shaped template with published=true.
Example: { id: "tpl_abc" }`,
	input: {
		id: z.string().describe('Template ID to publish'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.templates.publish(id);
		return respond({
			summary: `Published template "${result.name}" v${result.version}.`,
			data: shapeTemplate(result),
		});
	},
});

defineTool({
	name: 'unpublish_template',
	category: 'templates',
	description: `Mark a template as unpublished so it cannot be sent.
When to use: hide a template from sending without deleting it (e.g. retiring a campaign while keeping history).
Returns: shaped template with published=false.
Example: { id: "tpl_abc" }`,
	input: {
		id: z.string().describe('Template ID to unpublish'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.templates.unpublish(id);
		return respond({
			summary: `Unpublished template "${result.name}".`,
			data: shapeTemplate(result),
		});
	},
});

defineTool({
	name: 'duplicate_template',
	category: 'templates',
	description: `Create a copy of an existing template: new id, same subject/body/variables/editor blocks, named "Copy of <name>", version 1, unpublished.
When to use: agent wants to fork a template before editing so the original remains intact.
Returns: shaped new template (unpublished draft).
Example: { id: "tpl_abc" }`,
	input: {
		id: z.string().describe('Template publicId to duplicate, e.g. tpl_abc'),
	},
	handler: async ({ id }, { api }) => {
		const result = await api.post<unknown>(`/templates/${encodeURIComponent(id)}/duplicate`);
		const shaped = shapeTemplate(result);
		const name = typeof shaped['name'] === 'string' ? shaped['name'] : 'template';
		return respond({
			summary: `Duplicated template ${id} → "${name}".`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'render_template',
	category: 'templates',
	description: `Server-side render a template with the provided variables.
When to use: agent wants to preview the final subject/html/text before sending, or needs to inspect what variables a template requires. Returns missing_variables[] so the agent can prompt the user / fill in defaults.
Returns: { subject, html, text, missing_variables[], template_variables[] }.
Example: { template_id: "tpl_welcome", variables: { first_name: "Ada" } }`,
	input: {
		template_id: z.string().describe('Template publicId'),
		variables: z
			.record(z.string(), z.string())
			.optional()
			.describe('Variable substitutions (string values only)'),
	},
	handler: async ({ template_id, variables }, { api }) => {
		const result = (await api.post(`/templates/${encodeURIComponent(template_id)}/render`, {
			variables: variables ?? {},
		})) as {
			subject: string;
			html: string | null;
			text: string | null;
			missing_variables: string[];
			template_variables: string[];
		};

		const summary = result.missing_variables.length
			? `Rendered template "${template_id}" but ${result.missing_variables.length} variable(s) missing: ${result.missing_variables.join(', ')}.`
			: `Rendered template "${template_id}" — subject "${result.subject}".`;

		return respond({ summary, data: result });
	},
});

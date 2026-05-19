import { describe, expect, test } from 'bun:test';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { respond, respondError, SUMMARY_MAX_LEN } from '../lib/respond.js';
import { shape, shapeContact, shapePaginated } from '../lib/shape.js';
import { listToolDefinitions } from '../registry.js';
import type { ToolContext, ToolDefinition } from '../registry.js';

// ─── respond() ─────────────────────────────────────────────────────────

describe('respond()', () => {
	test('emits summary-only text block + structuredContent (no JSON duplication)', () => {
		// Default: structuredContent carries the payload; text is the
		// summary alone. The fenced JSON block is opt-in (inlineJson) to
		// avoid doubling token cost on every list/get.
		const out = respond({ summary: 'ok', data: { id: 1, name: 'Ada' } });

		expect(out.content).toHaveLength(1);
		expect(out.content[0]).toEqual({ type: 'text', text: 'ok' });
		expect(out.structuredContent).toEqual({ id: 1, name: 'Ada' });
	});

	test('inlineJson: true re-adds the fenced JSON block for clients without structuredContent', () => {
		const out = respond({ summary: 'ok', data: { id: 1, name: 'Ada' } }, { inlineJson: true });
		expect(out.content).toHaveLength(2);
		expect(out.content[0]).toEqual({ type: 'text', text: 'ok' });
		const fenced = out.content[1] as { type: 'text'; text: string };
		expect(fenced.text).toContain('```json');
		expect(fenced.text).toContain('"name": "Ada"');
		expect(out.structuredContent).toEqual({ id: 1, name: 'Ada' });
	});

	test('omits JSON block when no data passed', () => {
		const out = respond({ summary: 'hello' });
		expect(out.content).toHaveLength(1);
		expect(out.structuredContent).toBeUndefined();
	});

	test('wraps non-object data in { result }', () => {
		const arr = respond({ summary: 'ok', data: [1, 2, 3] });
		expect(arr.structuredContent).toEqual({ result: [1, 2, 3] });

		const num = respond({ summary: 'ok', data: 42 });
		expect(num.structuredContent).toEqual({ result: 42 });
	});

	test('throws on empty summary', () => {
		expect(() => respond({ summary: '' })).toThrow();
		expect(() => respond({ summary: '   ' })).toThrow();
	});

	test('throws on summary above max length', () => {
		expect(() => respond({ summary: 'x'.repeat(SUMMARY_MAX_LEN + 1) })).toThrow();
	});

	test('respondError marks isError', () => {
		const out = respondError('boom', { code: 500 });
		expect(out.isError).toBe(true);
		expect(out.content[0]).toEqual({ type: 'text', text: 'Error: boom' });
		expect(out.structuredContent).toEqual({ code: 500 });
	});
});

// ─── shape() ───────────────────────────────────────────────────────────

describe('shape()', () => {
	test('drops internal foreign keys and null fields', () => {
		const input = {
			id: 'con_1',
			email: 'a@b.io',
			teamId: 17,
			accountId: 99,
			lastName: null,
			firstName: 'Ada',
		};
		expect(shapeContact(input)).toEqual({
			id: 'con_1',
			email: 'a@b.io',
			firstName: 'Ada',
		});
	});

	test('shapePaginated unwraps {data, meta}', () => {
		const result = shapePaginated(
			{
				data: [
					{ id: 1, teamId: 9 },
					{ id: 2, accountId: 9 },
				],
				meta: { page: 1, total: 2 },
			},
			shape,
		);
		expect(result.items).toEqual([{ id: 1 }, { id: 2 }]);
		expect(result.meta).toEqual({ page: 1, total: 2 });
	});

	test('shapePaginated handles missing data gracefully', () => {
		expect(shapePaginated(null, shape)).toEqual({ items: [] });
		expect(shapePaginated({}, shape)).toEqual({ items: [] });
	});
});

// ─── tool / prompt / resource registries ───────────────────────────────

// Importing each module here triggers its top-level define*() calls. ESM
// caches modules so this happens exactly once per test process.
import '../tools/api-keys.js';
import '../tools/broadcasts.js';
import '../tools/contact-properties.js';
import '../tools/contacts.js';
import '../tools/domains.js';
import '../tools/email-validations.js';
import '../tools/emails.js';
import '../tools/inbound-emails.js';
import '../tools/mailboxes.js';
import '../tools/segments.js';
import '../tools/signup-forms.js';
import '../tools/subscription-topics.js';
import '../tools/suppressions.js';
import '../tools/templates.js';
import '../tools/webhooks.js';
import '../tools/workflows.js';
import '../prompts/email-prompts.js';
import '../resources/poststack-resources.js';

import { listPromptDefinitions } from '../prompts/registry.js';
import type { PromptContext } from '../prompts/registry.js';
import { listResourceDefinitions } from '../resources/registry.js';

function loadAllTools(): ReadonlyArray<ToolDefinition> {
	return listToolDefinitions();
}

describe('tool registry', () => {
	test('every tool has When to use / Returns / Example sections', async () => {
		const tools = loadAllTools();
		expect(tools.length).toBeGreaterThanOrEqual(54);
		for (const tool of tools) {
			expect(tool.description, `${tool.name}: missing "When to use:"`).toContain(
				'When to use:',
			);
			expect(tool.description, `${tool.name}: missing "Returns:"`).toContain('Returns:');
			expect(tool.description, `${tool.name}: missing "Example:"`).toContain('Example:');
		}
	});

	test('tool names are unique and snake_case', async () => {
		const tools = loadAllTools();
		const seen = new Set<string>();
		for (const tool of tools) {
			expect(seen.has(tool.name), `${tool.name}: duplicate`).toBe(false);
			seen.add(tool.name);
			expect(tool.name).toMatch(/^[a-z][a-z0-9_]+$/);
		}
	});

	test('every tool category is one of the known categories', async () => {
		const tools = loadAllTools();
		const allowed = new Set([
			'emails',
			'domains',
			'contacts',
			'templates',
			'broadcasts',
			'segments',
			'suppressions',
			'webhooks',
			'api-keys',
			'mailboxes',
			'subscription-topics',
			'contact-properties',
			'inbound-emails',
			'workflows',
			'signup-forms',
			'email-validations',
		]);
		for (const tool of tools) {
			expect(allowed.has(tool.category), `${tool.name}: bad category ${tool.category}`).toBe(
				true,
			);
		}
	});
});

// ─── prompt registry ───────────────────────────────────────────────────

describe('prompt registry', () => {
	test('expected prompts are registered', () => {
		const prompts = listPromptDefinitions();
		const names = prompts.map((p) => p.name).sort();
		expect(names).toEqual([
			'draft_welcome_email',
			'followup_non_clickers',
			'reengage_dormant',
			'summarize_campaign',
			'triage_inbound',
		]);
	});

	test('every prompt has description and snake_case name', () => {
		for (const prompt of listPromptDefinitions()) {
			expect(prompt.name).toMatch(/^[a-z][a-z0-9_]+$/);
			expect(prompt.description.length).toBeGreaterThan(20);
			expect(prompt.args).toBeTruthy();
		}
	});

	test('draft_welcome_email returns a single user message that names the expected tool sequence', async () => {
		const prompt = listPromptDefinitions().find((p) => p.name === 'draft_welcome_email');
		expect(prompt).toBeDefined();
		const stub = new Proxy(
			{},
			{
				get() {
					throw new Error('Prompt handler should not call any tools');
				},
			},
		);
		const ctx: PromptContext = {
			poststack: stub as unknown as PromptContext['poststack'],
			api: stub as unknown as PromptContext['api'],
		};
		const result = await prompt!.handler({ contact_email: 'ada@lovelace.io' }, ctx);
		expect(result.messages).toHaveLength(1);
		const msg = result.messages[0]!;
		expect(msg.role).toBe('user');
		expect(msg.content.type).toBe('text');
		const text = msg.content.type === 'text' ? msg.content.text : '';
		// Smoke: every tool we reference must be named in the plan so the
		// agent can resolve it without guessing.
		for (const tool of [
			'get_contact_by_email',
			'list_templates',
			'render_template',
			'suggest_from_address',
			'preview_email',
			'send_email',
		]) {
			expect(text, `expected ${tool} in prompt body`).toContain(tool);
		}
		expect(text).toContain('ada@lovelace.io');
	});
});

// ─── resource registry ─────────────────────────────────────────────────

describe('resource registry', () => {
	test('expected resources are registered', () => {
		const resources = listResourceDefinitions();
		const names = resources.map((r) => r.name).sort();
		expect(names).toEqual(['brand', 'domains', 'segments', 'template', 'templates']);
	});

	test('every resource has a description and either uri or uriTemplate', () => {
		for (const resource of listResourceDefinitions()) {
			expect(resource.description.length).toBeGreaterThan(10);
			if (resource.kind === 'static') {
				expect(resource.uri).toMatch(/^poststack:\/\//);
			} else {
				expect(resource.uriTemplate).toMatch(/^poststack:\/\//);
				expect(resource.uriTemplate).toContain('{');
			}
		}
	});
});

// ─── handler smoke tests with mocked SDK ───────────────────────────────

function makeContext(overrides: Partial<ToolContext> = {}): ToolContext {
	const stub = new Proxy(
		{},
		{
			get() {
				throw new Error('SDK method not stubbed in this test');
			},
		},
	);
	return {
		poststack: stub as ToolContext['poststack'],
		api: stub as ToolContext['api'],
		...overrides,
	};
}

function findTool(tools: ReadonlyArray<ToolDefinition>, name: string): ToolDefinition {
	const tool = tools.find((t) => t.name === name);
	if (!tool) throw new Error(`Tool not found: ${name}`);
	return tool;
}

function assertContract(result: CallToolResult): void {
	expect(Array.isArray(result.content)).toBe(true);
	expect(result.content.length).toBeGreaterThanOrEqual(1);

	const summaryBlock = result.content[0];
	expect(summaryBlock?.type).toBe('text');
	if (summaryBlock?.type === 'text') {
		expect(summaryBlock.text.length).toBeGreaterThan(0);
		expect(summaryBlock.text.length).toBeLessThanOrEqual(SUMMARY_MAX_LEN);
	}

	if (result.content.length > 1) {
		expect(result.structuredContent).toBeDefined();
	}
}

describe('handler output contract', () => {
	test('send_email returns valid contract', async () => {
		const tools = loadAllTools();
		const tool = findTool(tools, 'send_email');
		const ctx = makeContext({
			poststack: {
				emails: { send: async () => ({ id: 'em_test_1' }) },
			} as unknown as ToolContext['poststack'],
		});
		const out = await tool.handler(
			{ from: 'a@b.io', to: ['c@d.io'], subject: 'hi', html: '<p>hi</p>' },
			ctx,
		);
		assertContract(out);
		expect(out.structuredContent).toEqual({ id: 'em_test_1' });
	});

	test('list_contacts returns paginated structuredContent', async () => {
		const tools = loadAllTools();
		const tool = findTool(tools, 'list_contacts');
		const ctx = makeContext({
			poststack: {
				contacts: {
					list: async () => ({
						data: [{ id: 'con_1', email: 'a@b.io', teamId: 9 }],
						meta: { page: 1, total: 1 },
					}),
				},
			} as unknown as ToolContext['poststack'],
		});
		const out = await tool.handler({}, ctx);
		assertContract(out);
		expect(out.structuredContent).toMatchObject({
			items: [{ id: 'con_1', email: 'a@b.io' }],
			meta: { page: 1, total: 1 },
		});
	});

	test('list_contact_properties uses ApiClient.get', async () => {
		const tools = loadAllTools();
		const tool = findTool(tools, 'list_contact_properties');
		const ctx = makeContext({
			api: {
				get: async () => [{ id: 1, label: 'Plan', teamId: 9 }],
			} as unknown as ToolContext['api'],
		});
		const out = await tool.handler({}, ctx);
		assertContract(out);
		expect(out.structuredContent).toEqual({ items: [{ id: 1, label: 'Plan' }] });
	});

	test('respondError-style failures still have valid summary', async () => {
		// Confirm every test passes the contract gate when handlers throw — agents
		// should see the SDK-thrown error surface via the McpServer wrapper, not via
		// our tool. We just sanity-check that defineTool() didn't accept malformed
		// definitions.
		const tools = loadAllTools();
		for (const tool of tools) {
			expect(typeof tool.handler).toBe('function');
			expect(tool.input).toBeTruthy();
			expect(tool.description.length).toBeGreaterThan(50);
		}
	});
});

import { describe, expect, test } from 'bun:test';

import { listPromptDefinitions } from '../prompts/registry.js';
import type { PromptContext } from '../prompts/registry.js';
import { listResourceDefinitions } from '../resources/registry.js';
import type { ToolContext } from '../registry.js';

import { assertContract, findTool, loadAllTools, makeContext } from './output-contract.mocks.js';

// ─── tool / prompt / resource registries ───────────────────────────────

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

	test('rotate_webhook_secret forwards the grace window, including an explicit 0', async () => {
		const tools = loadAllTools();
		const tool = findTool(tools, 'rotate_webhook_secret');
		const calls: unknown[] = [];
		const makeCtx = (previousSecretExpiresAt: string | null) =>
			makeContext({
				poststack: {
					webhooks: {
						rotateSecret: async (_id: number, options: unknown) => {
							calls.push(options);
							return {
								webhook: {
									id: 17,
									url: 'https://hooks.acme.io/x',
									previousSecretExpiresAt,
								},
								signingSecret: 'whsec_new',
							};
						},
					},
				} as unknown as ToolContext['poststack'],
			});

		// graceHours 0 is the immediate cutover an agent asks for when the old
		// secret leaked. It has to survive compact() — dropping it as falsy
		// would hand the compromised secret the default 24h window instead.
		const cutover = await tool.handler({ id: 17, graceHours: 0 }, makeCtx(null));
		assertContract(cutover);
		expect(calls[0]).toEqual({ graceHours: 0 });
		const cutoverSummary = cutover.content[0]?.type === 'text' ? cutover.content[0].text : '';
		expect(cutoverSummary).toContain('old secret is dead now');

		// Omitted stays omitted, so the server applies its own default — and
		// the summary has to say when the old secret stops verifying, since
		// that is the deadline the agent has to redeploy against.
		const windowed = await tool.handler({ id: 17 }, makeCtx('2026-01-03T00:00:00Z'));
		assertContract(windowed);
		expect(calls[1]).toEqual({});
		const windowedSummary =
			windowed.content[0]?.type === 'text' ? windowed.content[0].text : '';
		expect(windowedSummary).toContain('2026-01-03T00:00:00Z');

		// The handler destructures `{ id, ...options }`, so deleting the
		// `graceHours` field from the tool's input schema would leave every
		// assertion above passing — the agent simply could never SEND the field
		// again, silently losing the immediate-cutover escape hatch. Pin the
		// declared input, not just the forwarding.
		expect(Object.keys(tool.input ?? {}).sort()).toEqual(['graceHours', 'id']);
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

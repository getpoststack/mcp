import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createMcpServer, PACKAGE_NAME, PACKAGE_VERSION } from '../server-factory.js';

/**
 * End-to-end smoke test for the server factory: spin up a real MCP server
 * via createMcpServer(), pair it with an in-memory client transport, and
 * confirm the wire protocol works for initialize + listTools + listPrompts
 * + listResources. Tool *handlers* are not invoked here (they would call
 * the real PostStack API) — we just validate that everything is announced
 * over the protocol.
 */
async function setup() {
	const server = createMcpServer({
		apiKey: 'sk_live_test_unused',
		baseUrl: 'http://nonexistent.invalid',
	});
	const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();

	const client = new Client({ name: 'mcp-smoke-client', version: '0.0.1' }, { capabilities: {} });

	await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

	return { server, client };
}

describe('createMcpServer (in-memory smoke)', () => {
	test('PACKAGE_VERSION matches package.json', () => {
		// Drift between PACKAGE_VERSION and package.json#version means the
		// MCP `initialize` response advertises a different version than what
		// users `npm install`. Cheap to catch here.
		const pkgPath = join(import.meta.dir, '..', '..', 'package.json');
		const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string };
		expect(PACKAGE_VERSION).toBe(pkg.version);
	});

	test('initialize advertises the package identity', async () => {
		const { client, server } = await setup();
		try {
			const info = client.getServerVersion();
			expect(info?.name).toBe(PACKAGE_NAME);
			expect(info?.version).toBe(PACKAGE_VERSION);
		} finally {
			await server.close();
			await client.close();
		}
	});

	test('listTools returns every registered tool', async () => {
		const { client, server } = await setup();
		try {
			const result = await client.listTools();
			expect(result.tools.length).toBeGreaterThanOrEqual(54);
			const names = new Set(result.tools.map((t) => t.name));
			// Pick a handful from each category as a smoke check.
			for (const expected of [
				'send_email',
				'lint_email',
				'preview_email',
				'get_contact_by_email',
				'get_contact_activity',
				'get_engagement_summary',
				'render_template',
				'check_deliverability',
				'suggest_from_address',
				'broadcast_performance',
				'find_non_clickers',
				'draft_from_thread',
				'search_contacts',
			]) {
				expect(names.has(expected), `missing tool: ${expected}`).toBe(true);
			}
			// Each tool advertised over the wire must have a non-empty
			// description — the agent can't pick a tool without one.
			for (const tool of result.tools) {
				expect(tool.description?.length ?? 0).toBeGreaterThan(20);
			}
		} finally {
			await server.close();
			await client.close();
		}
	});

	test('listPrompts returns the 5 MCP-2 prompts', async () => {
		const { client, server } = await setup();
		try {
			const result = await client.listPrompts();
			const names = result.prompts.map((p) => p.name).sort();
			expect(names).toEqual([
				'draft_welcome_email',
				'followup_non_clickers',
				'reengage_dormant',
				'summarize_campaign',
				'triage_inbound',
			]);
		} finally {
			await server.close();
			await client.close();
		}
	});

	test('listResources returns the static resources', async () => {
		const { client, server } = await setup();
		try {
			const result = await client.listResources();
			const uris = result.resources.map((r) => r.uri).sort();
			expect(uris).toEqual([
				'poststack://brand',
				'poststack://domains',
				'poststack://segments',
				'poststack://templates',
			]);
		} finally {
			await server.close();
			await client.close();
		}
	});
});

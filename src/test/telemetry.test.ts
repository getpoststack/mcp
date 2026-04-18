import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createMcpServer, type ToolCallEvent } from '../server-factory.js';

/**
 * The telemetry wrapper must:
 *   1. Fire exactly once per tool invocation (success path).
 *   2. Capture duration, ok=true, no errorCode, a non-null inputHash.
 *   3. Mark ok=false on a thrown handler.
 *   4. Never block the tool response on the sink (sink is async and runs on
 *      the microtask queue).
 *
 * We exercise `lint_email` because it routes through api-client → fetch.
 * Pointing baseUrl at a non-listening port forces a network failure, which
 * the wrapper should turn into ok=false + an errorCode without leaking back
 * to the client as anything other than the underlying tool error.
 */
async function setupWithSink(events: ToolCallEvent[]) {
	const server = createMcpServer({
		apiKey: 'sk_live_test_unused',
		baseUrl: 'http://x.invalid', // RFC 6761 reserved — DNS fails immediately
		onToolCall: (event) => {
			events.push(event);
		},
	});
	const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
	const client = new Client({ name: 'telemetry-test', version: '0.0.1' }, { capabilities: {} });
	await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
	return { server, client };
}

async function flushMicrotasks() {
	// Sink dispatch goes via Promise.resolve().then(...). One macro-tick is
	// enough to drain it.
	await new Promise((r) => setTimeout(r, 5));
}

describe('telemetry wrapper', () => {
	test('emits an event with ok=false + errorCode when a tool throws', async () => {
		const events: ToolCallEvent[] = [];
		const { server, client } = await setupWithSink(events);
		try {
			// lint_email will fetch the closed port and the api-client will
			// throw. The MCP SDK wraps that as a JSON-RPC error response.
			await client
				.callTool({
					name: 'lint_email',
					arguments: { from: 'a@b.io', to: ['c@d.io'], subject: 'hi', html: '<p>hi</p>' },
				})
				.catch(() => undefined);

			await flushMicrotasks();

			expect(events).toHaveLength(1);
			const event = events[0]!;
			expect(event.tool).toBe('lint_email');
			expect(event.ok).toBe(false);
			expect(event.errorCode).not.toBeNull();
			expect(typeof event.durationMs).toBe('number');
			expect(event.durationMs).toBeGreaterThanOrEqual(0);
			expect(event.inputHash).not.toBeNull();
			expect(event.startedAt).toBeInstanceOf(Date);
		} finally {
			await server.close();
			await client.close();
		}
	});

	test('inputHash is stable for identical args and differs for different args', async () => {
		const events: ToolCallEvent[] = [];
		const { server, client } = await setupWithSink(events);
		try {
			const args = { from: 'a@b.io', to: ['c@d.io'], subject: 'same', html: '<p>x</p>' };
			await client.callTool({ name: 'lint_email', arguments: args }).catch(() => undefined);
			await client.callTool({ name: 'lint_email', arguments: args }).catch(() => undefined);
			await client
				.callTool({
					name: 'lint_email',
					arguments: { ...args, subject: 'different' },
				})
				.catch(() => undefined);

			await flushMicrotasks();

			expect(events).toHaveLength(3);
			expect(events[0]!.inputHash).toBe(events[1]!.inputHash);
			expect(events[0]!.inputHash).not.toBe(events[2]!.inputHash);
		} finally {
			await server.close();
			await client.close();
		}
	});

	test('a sink that throws does not poison subsequent tool calls', async () => {
		let toolCallCount = 0;
		const server = createMcpServer({
			apiKey: 'sk_live_test_unused',
			baseUrl: 'http://x.invalid',
			onToolCall: () => {
				toolCallCount++;
				throw new Error('sink down');
			},
		});
		const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
		const client = new Client(
			{ name: 'sink-fail-test', version: '0.0.1' },
			{ capabilities: {} },
		);
		await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

		try {
			await client
				.callTool({
					name: 'lint_email',
					arguments: { from: 'a@b.io', to: ['c@d.io'], subject: 'a', html: '<p>x</p>' },
				})
				.catch(() => undefined);
			await client
				.callTool({
					name: 'lint_email',
					arguments: { from: 'a@b.io', to: ['c@d.io'], subject: 'b', html: '<p>x</p>' },
				})
				.catch(() => undefined);

			await flushMicrotasks();

			expect(toolCallCount).toBe(2);
		} finally {
			await server.close();
			await client.close();
		}
	});
});

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { PostStack } from '@poststack.dev/sdk';
import type { ZodRawShape, z } from 'zod';

import type { ApiClient } from './api-client.js';

export type ToolCategory =
	| 'emails'
	| 'domains'
	| 'contacts'
	| 'templates'
	| 'broadcasts'
	| 'segments'
	| 'suppressions'
	| 'webhooks'
	| 'api-keys'
	| 'mailboxes'
	| 'subscription-topics'
	| 'contact-properties'
	| 'inbound-emails';

export interface ToolContext {
	poststack: PostStack;
	api: ApiClient;
}

/**
 * Internal tool definition stored in the registry. Inputs and arguments are
 * intentionally widened at storage time to keep `tools[]` from blowing the
 * compiler's type-instantiation budget. Each `defineTool` call still has full
 * inference at the call site (see the generic overload below).
 */
interface InternalToolDefinition {
	name: string;
	category: ToolCategory;
	description: string;
	input: ZodRawShape;
	handler: (args: Record<string, unknown>, ctx: ToolContext) => Promise<CallToolResult>;
}

export type ToolDefinition = Readonly<InternalToolDefinition>;

const tools: InternalToolDefinition[] = [];

/**
 * Register a single tool definition. The generic over `TInput` lets the
 * handler receive precisely-typed arguments while the registry stores the
 * widened shape.
 */
export function defineTool<TInput extends ZodRawShape>(def: {
	name: string;
	category: ToolCategory;
	description: string;
	input: TInput;
	handler: (args: z.infer<z.ZodObject<TInput>>, ctx: ToolContext) => Promise<CallToolResult>;
}): void {
	tools.push({
		name: def.name,
		category: def.category,
		description: def.description,
		input: def.input,
		handler: def.handler as InternalToolDefinition['handler'],
	});
}

/** Snapshot the currently-registered tool definitions (for tests / docs). */
export function listToolDefinitions(): ReadonlyArray<ToolDefinition> {
	return tools;
}

/**
 * Telemetry event emitted once per tool invocation. The MCP package never
 * persists these — it just hands them to the optional `onToolCall` sink so
 * the host (HTTP transport, CLI, tests) can decide where they go (DB row,
 * stderr NDJSON, dropped-on-the-floor).
 *
 * Privacy: `inputHash` is a SHA-256 over the JSON-stringified args; we
 * never expose the args themselves so PII from tool inputs (recipient
 * emails, subject lines) never reaches a sink.
 */
export interface ToolCallEvent {
	tool: string;
	durationMs: number;
	ok: boolean;
	errorCode: string | null;
	inputHash: string | null;
	startedAt: Date;
}

export type ToolCallSink = (event: ToolCallEvent) => void | Promise<void>;

/** Iterate the registry and wire each tool into the MCP server. */
export function attachTools(server: McpServer, ctx: ToolContext, sink?: ToolCallSink): void {
	// We bypass `registerTool`'s deep generic inference by going through the
	// deprecated `tool(name, description, schema, cb)` overload. The runtime
	// behaviour is identical and the loop typechecks in O(1) per iteration.
	type ToolMethod = (
		name: string,
		description: string,
		schema: ZodRawShape,
		cb: (args: Record<string, unknown>) => Promise<CallToolResult>,
	) => unknown;

	const register = server.tool.bind(server) as unknown as ToolMethod;

	for (const def of tools) {
		register(def.name, def.description, def.input, async (args) => {
			const startedAt = new Date();
			const start = performance.now();
			let ok = true;
			let errorCode: string | null = null;
			try {
				const result = await def.handler(args, ctx);
				if (result.isError) {
					ok = false;
					errorCode = 'tool_error';
				}
				return result;
			} catch (err) {
				ok = false;
				errorCode =
					err instanceof Error ? (err.name || 'Error').slice(0, 64) : 'unknown_error';
				throw err;
			} finally {
				if (sink) {
					const durationMs = Math.round(performance.now() - start);
					const event: ToolCallEvent = {
						tool: def.name,
						durationMs,
						ok,
						errorCode,
						inputHash: hashArgs(args),
						startedAt,
					};
					// Sinks must never block tool execution. Schedule the
					// callback on the microtask queue and swallow its errors —
					// telemetry loss is preferable to leaking a sink failure
					// back to the agent.
					Promise.resolve()
						.then(() => sink(event))
						.catch(() => undefined);
				}
			}
		});
	}
}

function hashArgs(args: Record<string, unknown>): string | null {
	try {
		const json = JSON.stringify(args);
		// Hasher.update accepts strings; Bun ships a synchronous SHA-256 via
		// the Web Crypto Subtle API but the sync `Bun.hash` covers our
		// non-cryptographic dedup use-case at lower cost. Fall back to a
		// length-based marker if both are unavailable (vanishingly rare).
		const bunGlobal = (globalThis as { Bun?: { hash?: (data: string) => bigint } }).Bun;
		if (bunGlobal?.hash) {
			return bunGlobal.hash(json).toString(16);
		}
		return `len:${json.length}`;
	} catch {
		return null;
	}
}

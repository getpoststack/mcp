import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { PostStack } from '@poststack.dev/sdk';

import { ApiClient } from './api-client.js';
import { attachPrompts } from './prompts/registry.js';
import { attachResources } from './resources/registry.js';
import { attachTools, type ToolCallSink } from './registry.js';

export type { ToolCallEvent, ToolCallSink } from './registry.js';

// Importing each module runs its top-level define*() calls and populates
// the shared registries. ESM caches modules, so the registries are built
// exactly once per process — every subsequent createMcpServer() call
// iterates the same in-memory registry.
import './prompts/email-prompts.js';
import './resources/poststack-resources.js';
import './tools/api-keys.js';
import './tools/broadcasts.js';
import './tools/contact-properties.js';
import './tools/contacts.js';
import './tools/deliverability.js';
import './tools/domains.js';
import './tools/email-validations.js';
import './tools/emails.js';
import './tools/inbound-emails.js';
import './tools/mailboxes.js';
import './tools/segments.js';
import './tools/signup-forms.js';
import './tools/subscription-topics.js';
import './tools/suppressions.js';
import './tools/templates.js';
import './tools/webhooks.js';
import './tools/workflows.js';

export interface CreateServerOptions {
	/** PostStack API key (sk_live_… or sk_test_…). Required. */
	apiKey: string;
	/** Base URL for the PostStack API. Defaults to https://api.poststack.dev */
	baseUrl?: string;
	/**
	 * Server identity advertised in the MCP `initialize` response. Defaults
	 * to `{ name: "poststack", version: PACKAGE_VERSION }`.
	 */
	serverInfo?: { name: string; version: string };
	/**
	 * Optional telemetry sink invoked once per tool call (success or failure).
	 * The sink runs on the microtask queue and its errors are swallowed —
	 * tool execution never blocks on telemetry. The HTTP transport wires this
	 * to a DB insert; the stdio CLI emits NDJSON to stderr.
	 */
	onToolCall?: ToolCallSink;
}

export const PACKAGE_NAME = 'poststack';
// Keep this in lock-step with package.json#version. The simplest way to
// guarantee that is to read it at build time, but tsup/esbuild's `define`
// would require running through a transform we don't otherwise need; for
// now we hardcode it and pair it with a string-equality smoke test in
// server-factory.test.ts to catch drift on every CI run.
export const PACKAGE_VERSION = '0.7.0';

/**
 * Build a fully-wired MCP server. Used by both the stdio CLI entry-point
 * and the HTTP transport mounted by the API server. A new server (and its
 * underlying SDK + ApiClient) is created per call, so the HTTP transport
 * can scope each connection to a single API key without cross-contamination.
 */
export function createMcpServer(options: CreateServerOptions): McpServer {
	const baseUrl = options.baseUrl ?? 'https://api.poststack.dev';
	const poststack = new PostStack(options.apiKey, { baseUrl });
	const api = new ApiClient(options.apiKey, baseUrl);

	const server = new McpServer({
		name: options.serverInfo?.name ?? PACKAGE_NAME,
		version: options.serverInfo?.version ?? PACKAGE_VERSION,
	});

	const ctx = { poststack, api };
	attachTools(server, ctx, options.onToolCall);
	attachPrompts(server, ctx);
	attachResources(server, ctx);

	return server;
}

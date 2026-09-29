import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { isPrintConfigTarget, PRINT_CONFIG_TARGETS, renderClientConfig } from './print-config.js';
import { createMcpServer, type ToolCallEvent } from './server-factory.js';

// ─── --print-config <client> ─────────────────────────────────────────
// Generate a client-specific JSON config snippet so the user can copy/paste
// into Claude Desktop / Cursor without hand-writing the env block. Runs
// before the API key check so users without a key set can still discover
// the right config shape.

const args = process.argv.slice(2);
const printIdx = args.indexOf('--print-config');
if (printIdx !== -1) {
	const target = args[printIdx + 1];
	if (!isPrintConfigTarget(target)) {
		console.error(
			`Usage: poststack-mcp --print-config <${PRINT_CONFIG_TARGETS.join('|')}>\n` +
				`(--print-config emits a config snippet to stdout; you still need to put your API key into it.)`,
		);
		process.exit(1);
	}
	const apiKeyPlaceholder = process.env['POSTSTACK_API_KEY'] ?? 'sk_live_your_api_key_here';
	process.stdout.write(renderClientConfig(target, apiKeyPlaceholder));
	process.exit(0);
}

const apiKey = process.env['POSTSTACK_API_KEY'];
if (!apiKey) {
	console.error('POSTSTACK_API_KEY environment variable is required');
	process.exit(1);
}

const baseUrl = process.env['POSTSTACK_BASE_URL'] ?? 'https://api.poststack.dev';

// stdio mode: NDJSON to stderr so the user can `2> mcp-trace.log` if they
// want a local trace, without ever colliding with the JSON-RPC body on
// stdout. Disabled when POSTSTACK_MCP_TRACE is unset to keep the default
// quiet for Claude Desktop / Cursor.
const traceEnabled = process.env['POSTSTACK_MCP_TRACE'] === '1';
const onToolCall = traceEnabled
	? (event: ToolCallEvent) => {
			process.stderr.write(
				JSON.stringify({
					ts: event.startedAt.toISOString(),
					tool: event.tool,
					ok: event.ok,
					duration_ms: event.durationMs,
					error_code: event.errorCode,
					transport: 'stdio',
				}) + '\n',
			);
		}
	: undefined;

const server = createMcpServer({
	apiKey,
	baseUrl,
	...(onToolCall ? { onToolCall } : {}),
});

const transport = new StdioServerTransport();
await server.connect(transport);

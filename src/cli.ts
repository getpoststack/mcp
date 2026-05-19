import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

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
	const validTargets = new Set(['claude-desktop', 'cursor', 'claude-code']);
	if (!target || !validTargets.has(target)) {
		console.error(
			`Usage: poststack-mcp --print-config <${[...validTargets].join('|')}>\n` +
				`(--print-config emits a config snippet to stdout; you still need to put your API key into it.)`,
		);
		process.exit(1);
	}
	const apiKeyPlaceholder = process.env['POSTSTACK_API_KEY'] ?? 'sk_live_your_api_key_here';

	if (target === 'claude-desktop' || target === 'cursor') {
		const config = {
			mcpServers: {
				poststack: {
					command: 'npx',
					args: ['-y', '@poststack.dev/mcp'],
					env: {
						POSTSTACK_API_KEY: apiKeyPlaceholder,
					},
				},
			},
		};
		// claude-desktop expects the full file shape; cursor wants only the
		// inner server map. Cheaper to special-case here than to maintain two
		// templates that diverge.
		const payload = target === 'cursor' ? config.mcpServers : config;
		process.stdout.write(JSON.stringify(payload, null, '\t') + '\n');
		process.exit(0);
	}

	if (target === 'claude-code') {
		// `claude mcp add` takes options BEFORE the `--` separator and the
		// command/args AFTER it. `-e KEY=VAL` is an option of `claude mcp add`,
		// not of the spawned command, so it must precede `--`. Re-verify
		// against `claude mcp add --help` before each release in case the
		// flag layout changes upstream.
		process.stdout.write(
			`claude mcp add poststack -e POSTSTACK_API_KEY=${apiKeyPlaceholder} -- npx -y @poststack.dev/mcp\n`,
		);
		process.exit(0);
	}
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

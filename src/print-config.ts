/**
 * `--print-config <client>` snippets. Kept out of cli.ts (which starts the
 * server as a side effect of being imported) so the output can be tested.
 */

export const PRINT_CONFIG_TARGETS = ['claude-desktop', 'cursor', 'claude-code'] as const;
export type PrintConfigTarget = (typeof PRINT_CONFIG_TARGETS)[number];

export function isPrintConfigTarget(value: string | undefined): value is PrintConfigTarget {
	return value !== undefined && (PRINT_CONFIG_TARGETS as readonly string[]).includes(value);
}

/** The text `--print-config <target>` writes to stdout (with trailing newline). */
export function renderClientConfig(target: PrintConfigTarget, apiKey: string): string {
	if (target === 'claude-code') {
		// `claude mcp add` takes options BEFORE the `--` separator and the
		// command/args AFTER it. `-e KEY=VAL` is an option of `claude mcp add`,
		// not of the spawned command, so it must precede `--`. Re-verify
		// against `claude mcp add --help` before each release in case the
		// flag layout changes upstream.
		return `claude mcp add poststack -e POSTSTACK_API_KEY=${apiKey} -- npx -y @poststack.dev/mcp\n`;
	}
	// Claude Desktop (claude_desktop_config.json) and Cursor (~/.cursor/mcp.json
	// or .cursor/mcp.json) both read the full `{ "mcpServers": { … } }` object.
	// Cursor used to get only the inner map, which is not a valid mcp.json.
	const config = {
		mcpServers: {
			poststack: {
				command: 'npx',
				args: ['-y', '@poststack.dev/mcp'],
				env: {
					POSTSTACK_API_KEY: apiKey,
				},
			},
		},
	};
	return JSON.stringify(config, null, '\t') + '\n';
}

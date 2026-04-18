import { defineConfig } from 'tsup';

export default defineConfig([
	// CLI entry — keeps the shebang so it can be installed as a bin.
	{
		entry: { 'poststack-mcp': 'src/cli.ts' },
		format: ['esm'],
		dts: false,
		clean: true,
		splitting: false,
		sourcemap: true,
		minify: false,
		banner: {
			js: '#!/usr/bin/env node',
		},
	},
	// Library entry — exports createMcpServer for in-process use (HTTP
	// transport in the API server, tests, future SDK consumers).
	{
		entry: { index: 'src/index.ts' },
		format: ['esm'],
		dts: true,
		clean: false,
		splitting: false,
		sourcemap: true,
		minify: false,
	},
]);

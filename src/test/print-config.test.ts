import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test } from 'bun:test';

import { listPromptDefinitions, listResourceDefinitions, listToolDefinitions } from '../index.js';
import { renderClientConfig } from '../print-config.js';

const CLI = join(import.meta.dir, '..', 'cli.ts');

function printConfig(target: string) {
	const env: Record<string, string> = { ...process.env, POSTSTACK_API_KEY: 'sk_test_abc' };
	return spawnSync(process.execPath, [CLI, '--print-config', target], { encoding: 'utf-8', env });
}

describe('--print-config', () => {
	for (const target of ['cursor', 'claude-desktop'] as const) {
		test(`${target} prints the full { mcpServers } object`, () => {
			const res = printConfig(target);
			expect(res.status).toBe(0);
			expect(JSON.parse(res.stdout)).toEqual({
				mcpServers: {
					poststack: {
						command: 'npx',
						args: ['-y', '@poststack.dev/mcp'],
						env: { POSTSTACK_API_KEY: 'sk_test_abc' },
					},
				},
			});
		});
	}

	test('claude-code prints the claude mcp add command', () => {
		expect(renderClientConfig('claude-code', 'sk_test_abc')).toBe(
			'claude mcp add poststack -e POSTSTACK_API_KEY=sk_test_abc -- npx -y @poststack.dev/mcp\n',
		);
	});

	test('an unknown target exits 1', () => {
		expect(printConfig('vscode').status).toBe(1);
	});
});

describe('manifest.json', () => {
	const manifest = JSON.parse(
		readFileSync(join(import.meta.dir, '..', '..', 'manifest.json'), 'utf-8'),
	) as {
		description: string;
		authentication: { description: string };
		data_use: { persistent_storage: string };
	};

	test('states the real tool, prompt and resource counts', () => {
		expect(manifest.description).toContain(`${listToolDefinitions().length} tools`);
		expect(manifest.description).toContain(`${listPromptDefinitions().length} guided prompts`);
		expect(manifest.description).toContain(`${listResourceDefinitions().length} resources`);
	});

	test('does not call the non-cryptographic argument hash SHA-256', () => {
		expect(manifest.data_use.persistent_storage).not.toContain('SHA-256');
		expect(manifest.data_use.persistent_storage).toContain('non-cryptographic');
	});

	test('links the dashboard API keys page that exists', () => {
		expect(manifest.authentication.description).toContain(
			'https://poststack.dev/dashboard/api-keys',
		);
	});
});

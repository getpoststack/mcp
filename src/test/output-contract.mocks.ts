import { expect } from 'bun:test';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

import { SUMMARY_MAX_LEN } from '../lib/respond.js';
import { listToolDefinitions } from '../registry.js';
import type { ToolContext, ToolDefinition } from '../registry.js';

// Importing each module here triggers its top-level define*() calls. ESM
// caches modules so this happens exactly once per test process.
import '../tools/api-keys.js';
import '../tools/broadcasts.js';
import '../tools/contact-properties.js';
import '../tools/contacts.js';
import '../tools/domains.js';
import '../tools/email-validations.js';
import '../tools/emails.js';
import '../tools/inbound-emails.js';
import '../tools/mailboxes.js';
import '../tools/segments.js';
import '../tools/signup-forms.js';
import '../tools/subscription-topics.js';
import '../tools/suppressions.js';
import '../tools/templates.js';
import '../tools/webhooks.js';
import '../tools/workflows.js';
import '../prompts/email-prompts.js';
import '../resources/poststack-resources.js';

export function loadAllTools(): ReadonlyArray<ToolDefinition> {
	return listToolDefinitions();
}

export function makeContext(overrides: Partial<ToolContext> = {}): ToolContext {
	const stub = new Proxy(
		{},
		{
			get() {
				throw new Error('SDK method not stubbed in this test');
			},
		},
	);
	return {
		poststack: stub as ToolContext['poststack'],
		api: stub as ToolContext['api'],
		...overrides,
	};
}

export function findTool(tools: ReadonlyArray<ToolDefinition>, name: string): ToolDefinition {
	const tool = tools.find((t) => t.name === name);
	if (!tool) throw new Error(`Tool not found: ${name}`);
	return tool;
}

export function assertContract(result: CallToolResult): void {
	expect(Array.isArray(result.content)).toBe(true);
	expect(result.content.length).toBeGreaterThanOrEqual(1);

	const summaryBlock = result.content[0];
	expect(summaryBlock?.type).toBe('text');
	if (summaryBlock?.type === 'text') {
		expect(summaryBlock.text.length).toBeGreaterThan(0);
		expect(summaryBlock.text.length).toBeLessThanOrEqual(SUMMARY_MAX_LEN);
	}

	if (result.content.length > 1) {
		expect(result.structuredContent).toBeDefined();
	}
}

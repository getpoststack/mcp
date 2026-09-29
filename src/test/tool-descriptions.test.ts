import { describe, expect, test } from 'bun:test';

import { listToolDefinitions } from '../index.js';
import type { ToolContext } from '../registry.js';

import { assertContract, findTool, loadAllTools, makeContext } from './output-contract.mocks.js';

/**
 * Descriptions an agent acts on. Each assertion pins a claim that used to
 * contradict the API (see the route handler named in each test).
 */
function description(name: string): string {
	const tool = listToolDefinitions().find((t) => t.name === name);
	if (!tool) throw new Error(`no tool ${name}`);
	return tool.description;
}

describe('tool descriptions match the API', () => {
	test('trigger_workflow: manual + active only, returns { run } (workflow-controller.lifecycle trigger)', () => {
		const d = description('trigger_workflow');
		expect(d).not.toContain('any trigger_type');
		expect(d).not.toContain('{ success');
		expect(d).toContain('"manual"');
		expect(d).toContain('{ run }');
	});

	test('duplicate_template: named "Copy of <name>" (template-mutations.helper)', () => {
		const d = description('duplicate_template');
		expect(d).toContain('"Copy of <name>"');
		expect(d).not.toContain('(copy)');
	});

	test('delete_contact_property: stored values are kept (ContactPropertyService.delete)', () => {
		const d = description('delete_contact_property');
		expect(d).toContain('left in place');
		expect(d).not.toContain('are dropped');
	});

	test('list_inbound_emails: every inbound on the team domains, real field names', () => {
		const d = description('list_inbound_emails');
		expect(d).not.toContain('received by mailboxes');
		expect(d).not.toContain('receivedAt');
		expect(d).toContain('fromAddress');
	});

	test('delete_workflow: runs are deleted, not finished (workflow_runs FK cascades)', () => {
		const d = description('delete_workflow');
		expect(d).not.toContain('finish on the live engine');
		expect(d).toContain('run history');
	});
});

describe('contact engagement tools looked up by email', () => {
	// `/contacts/{id}/activity` and `/engagement` resolve `con_…` publicIds
	// only; the tools used to pass the contact's numeric internal id (404).
	for (const [name, suffix] of [
		['get_contact_activity', 'activity'],
		['get_engagement_summary', 'engagement'],
	] as const) {
		test(`${name} addresses the contact by publicId`, async () => {
			const paths: string[] = [];
			const tool = findTool(loadAllTools(), name);
			const ctx = makeContext({
				poststack: {
					contacts: {
						getByEmail: async () => ({
							id: 42,
							publicId: 'con_abc',
							email: 'a@example.com',
						}),
					},
				} as unknown as ToolContext['poststack'],
				api: {
					get: async (path: string) => {
						paths.push(path);
						return { segment: 'active', events: [], counts: {} };
					},
				} as unknown as ToolContext['api'],
			});
			await tool.handler({ email: 'a@example.com' }, ctx);
			expect(paths[0]).toStartWith(`/contacts/con_abc/${suffix}`);
		});
	}
});

describe('get_webhook_deliveries reads the real envelope', () => {
	// GET /webhooks/{id}/deliveries answers { deliveries, pagination }; the
	// tool read `result.data.length` and threw a TypeError on every call.
	test('counts `deliveries`, not `data`', async () => {
		const tool = findTool(loadAllTools(), 'get_webhook_deliveries');
		const ctx = makeContext({
			poststack: {
				webhooks: {
					getDeliveries: async () => ({
						deliveries: [{ id: 1 }, { id: 2 }],
						pagination: { page: 1, perPage: 20, total: 2, totalPages: 1 },
					}),
				},
			} as unknown as ToolContext['poststack'],
		});
		const result = await tool.handler({ id: 17 }, ctx);
		assertContract(result);
		const first = result.content[0];
		expect(first?.type === 'text' ? first.text : '').toContain('Found 2 delivery attempt(s)');
	});
});

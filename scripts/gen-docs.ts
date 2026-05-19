#!/usr/bin/env bun
/**
 * Generates the tool / prompt / resource reference shipped in the README
 * (and consumed by the docs page). Reads the in-memory registry — single
 * source of truth — so the docs can never drift from the actual surface.
 *
 * Usage: `bun run scripts/gen-docs.ts > tmp.md` for a preview, or
 * `bun run scripts/gen-docs.ts --write` to rewrite the README in place
 * between the markers.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
	listPromptDefinitions,
	listResourceDefinitions,
	listToolDefinitions,
} from '../src/index.ts';

const TOOL_BLOCK_START = '<!-- TOOLS:START -->';
const TOOL_BLOCK_END = '<!-- TOOLS:END -->';

function firstLine(text: string): string {
	return text.split('\n')[0]?.trim() ?? '';
}

function renderTools(): string {
	const tools = listToolDefinitions();
	const byCategory = new Map<string, typeof tools>();
	for (const tool of tools) {
		const arr = (byCategory.get(tool.category) ?? []) as (typeof tools)[number][];
		arr.push(tool);
		byCategory.set(tool.category, arr as unknown as typeof tools);
	}

	const out: string[] = [];
	out.push(`### Tools (${tools.length})\n`);
	const categoriesInOrder = [
		'emails',
		'email-validations',
		'contacts',
		'templates',
		'broadcasts',
		'segments',
		'workflows',
		'signup-forms',
		'domains',
		'mailboxes',
		'inbound-emails',
		'webhooks',
		'subscription-topics',
		'contact-properties',
		'suppressions',
		'api-keys',
	] as const;
	for (const category of categoriesInOrder) {
		const list = byCategory.get(category);
		if (!list || list.length === 0) continue;
		out.push(`#### ${category}\n`);
		for (const tool of list) {
			out.push(`- \`${tool.name}\` — ${firstLine(tool.description)}`);
		}
		out.push('');
	}
	return out.join('\n');
}

function renderPrompts(): string {
	const prompts = listPromptDefinitions();
	const out: string[] = [];
	out.push(`### Prompts (${prompts.length})\n`);
	for (const p of prompts) {
		out.push(`- \`${p.name}\` — ${firstLine(p.description)}`);
	}
	return out.join('\n') + '\n';
}

function renderResources(): string {
	const resources = listResourceDefinitions();
	const out: string[] = [];
	out.push(`### Resources (${resources.length})\n`);
	for (const r of resources) {
		const uri = r.kind === 'static' ? r.uri : r.uriTemplate;
		out.push(`- \`${uri}\` — ${firstLine(r.description)}`);
	}
	return out.join('\n') + '\n';
}

function renderCatalogue(): string {
	return [renderTools(), renderPrompts(), renderResources()].join('\n');
}

function main(): void {
	const catalogue = renderCatalogue();
	const args = process.argv.slice(2);

	if (!args.includes('--write')) {
		process.stdout.write(catalogue);
		return;
	}

	const readmePath = join(import.meta.dir, '..', 'README.md');
	const readme = readFileSync(readmePath, 'utf8');
	const startIdx = readme.indexOf(TOOL_BLOCK_START);
	const endIdx = readme.indexOf(TOOL_BLOCK_END);
	if (startIdx === -1 || endIdx === -1) {
		console.error(
			`README is missing ${TOOL_BLOCK_START} / ${TOOL_BLOCK_END} markers; refusing to overwrite.`,
		);
		process.exit(1);
	}
	const before = readme.slice(0, startIdx + TOOL_BLOCK_START.length);
	const after = readme.slice(endIdx);
	const next = `${before}\n${catalogue}\n${after}`;
	writeFileSync(readmePath, next);
	process.stdout.write(`Updated ${readmePath}\n`);
}

main();

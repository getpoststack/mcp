import type { CallToolResult, ContentBlock } from '@modelcontextprotocol/sdk/types.js';

interface RespondInput {
	summary: string;
	data?: unknown;
}

export const SUMMARY_MAX_LEN = 500;

/**
 * Build an MCP tool response with a 1–3 line plain-text summary, a fenced
 * JSON block for human readability, and a structuredContent object that
 * agents can parse without re-tokenising the JSON text.
 */
export function respond({ summary, data }: RespondInput): CallToolResult {
	const trimmed = summary.trim();
	if (trimmed.length === 0) {
		throw new Error('respond(): summary must be non-empty');
	}
	if (trimmed.length > SUMMARY_MAX_LEN) {
		throw new Error(`respond(): summary too long (${trimmed.length} > ${SUMMARY_MAX_LEN})`);
	}

	const blocks: ContentBlock[] = [{ type: 'text', text: trimmed }];

	if (data !== undefined) {
		blocks.push({
			type: 'text',
			text: '```json\n' + JSON.stringify(data, null, 2) + '\n```',
		});
	}

	const result: CallToolResult = { content: blocks };
	if (data !== undefined) {
		result.structuredContent = toStructuredContent(data);
	}
	return result;
}

export function respondError(message: string, data?: unknown): CallToolResult {
	const blocks: ContentBlock[] = [{ type: 'text', text: `Error: ${message}` }];
	if (data !== undefined) {
		blocks.push({
			type: 'text',
			text: '```json\n' + JSON.stringify(data, null, 2) + '\n```',
		});
	}
	const result: CallToolResult = { content: blocks, isError: true };
	if (data !== undefined) {
		result.structuredContent = toStructuredContent(data);
	}
	return result;
}

function toStructuredContent(data: unknown): Record<string, unknown> {
	if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
		return data as Record<string, unknown>;
	}
	return { result: data };
}

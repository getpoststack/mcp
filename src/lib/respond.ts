import type { CallToolResult, ContentBlock } from '@modelcontextprotocol/sdk/types.js';

interface RespondInput {
	summary: string;
	data?: unknown;
}

export const SUMMARY_MAX_LEN = 500;

/**
 * Build an MCP tool response. The MCP spec (2025-06-18 schema) allows both
 * `content[]` text blocks and a `structuredContent` object on the same result;
 * agents that understand structuredContent parse it directly, agents that
 * don't fall back to the text blocks.
 *
 * Earlier versions of this helper emitted both: a plain-text summary AND a
 * fenced JSON block duplicating the structured payload, which doubled token
 * cost on every list/get call. We now emit just the summary text + the
 * structuredContent object, so agents pay for the JSON exactly once.
 *
 * If a caller explicitly wants the payload inlined as text (rare; mainly
 * for clients that ignore structuredContent), pass `inlineJson: true`.
 */
export function respond(
	{ summary, data }: RespondInput,
	options: { inlineJson?: boolean } = {},
): CallToolResult {
	const trimmed = summary.trim();
	if (trimmed.length === 0) {
		throw new Error('respond(): summary must be non-empty');
	}
	if (trimmed.length > SUMMARY_MAX_LEN) {
		throw new Error(`respond(): summary too long (${trimmed.length} > ${SUMMARY_MAX_LEN})`);
	}

	const blocks: ContentBlock[] = [{ type: 'text', text: trimmed }];

	if (data !== undefined && options.inlineJson) {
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

/**
 * Error variant. The summary becomes `Error: <message>`; structuredContent
 * carries the structured detail (status code, code, etc.) so the agent can
 * branch on it without parsing the text. Same de-duplication rationale as
 * respond() — JSON-as-text is opt-in via `inlineJson`.
 */
export function respondError(
	message: string,
	data?: unknown,
	options: { inlineJson?: boolean } = {},
): CallToolResult {
	const blocks: ContentBlock[] = [{ type: 'text', text: `Error: ${message}` }];
	if (data !== undefined && options.inlineJson) {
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

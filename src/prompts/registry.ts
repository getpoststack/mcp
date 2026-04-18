import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { GetPromptResult } from '@modelcontextprotocol/sdk/types.js';
import type { PostStack } from '@poststack.dev/sdk';
import type { ZodRawShape, z } from 'zod';

import type { ApiClient } from '../api-client.js';

export interface PromptContext {
	poststack: PostStack;
	api: ApiClient;
}

interface InternalPromptDefinition {
	name: string;
	description: string;
	args: ZodRawShape;
	handler: (
		args: Record<string, string | undefined>,
		ctx: PromptContext,
	) => Promise<GetPromptResult>;
}

export type PromptDefinition = Readonly<InternalPromptDefinition>;

const prompts: InternalPromptDefinition[] = [];

/**
 * Register a single prompt. The generic over `TArgs` lets the handler receive
 * precisely-typed args while the registry stores the widened shape — same
 * trick as `defineTool` to keep the compiler's instantiation budget under
 * control.
 */
export function definePrompt<TArgs extends ZodRawShape>(def: {
	name: string;
	description: string;
	args: TArgs;
	handler: (args: z.infer<z.ZodObject<TArgs>>, ctx: PromptContext) => Promise<GetPromptResult>;
}): void {
	prompts.push({
		name: def.name,
		description: def.description,
		args: def.args,
		handler: def.handler as InternalPromptDefinition['handler'],
	});
}

export function listPromptDefinitions(): ReadonlyArray<PromptDefinition> {
	return prompts;
}

/** Iterate the registry and wire each prompt into the MCP server. */
export function attachPrompts(server: McpServer, ctx: PromptContext): void {
	type PromptMethod = (
		name: string,
		description: string,
		argsSchema: ZodRawShape,
		cb: (args: Record<string, string | undefined>) => Promise<GetPromptResult>,
	) => unknown;

	const register = server.prompt.bind(server) as unknown as PromptMethod;

	for (const def of prompts) {
		register(def.name, def.description, def.args, (args) => def.handler(args, ctx));
	}
}

/**
 * Helper to build a single user-role text message — the most common shape
 * for these prompts (we're guiding the agent, not modeling assistant
 * responses).
 */
export function userMessage(text: string): GetPromptResult['messages'][number] {
	return { role: 'user', content: { type: 'text', text } };
}

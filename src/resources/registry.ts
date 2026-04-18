import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ReadResourceResult, Resource } from '@modelcontextprotocol/sdk/types.js';
import type { PostStack } from '@poststack.dev/sdk';

import type { ApiClient } from '../api-client.js';

interface ResourceContext {
	poststack: PostStack;
	api: ApiClient;
}

interface StaticResourceDef {
	kind: 'static';
	name: string;
	uri: string;
	description: string;
	mimeType?: string;
	read: (uri: URL, ctx: ResourceContext) => Promise<ReadResourceResult>;
}

interface TemplatedResourceDef {
	kind: 'template';
	name: string;
	uriTemplate: string;
	description: string;
	mimeType?: string;
	list?: (ctx: ResourceContext) => Promise<Resource[]>;
	read: (
		uri: URL,
		variables: Record<string, string>,
		ctx: ResourceContext,
	) => Promise<ReadResourceResult>;
}

type AnyResourceDef = StaticResourceDef | TemplatedResourceDef;

export type ResourceDefinition = Readonly<AnyResourceDef>;

const resources: AnyResourceDef[] = [];

export function defineResource(def: StaticResourceDef): void {
	resources.push(def);
}

export function defineTemplatedResource(def: TemplatedResourceDef): void {
	resources.push(def);
}

export function listResourceDefinitions(): ReadonlyArray<ResourceDefinition> {
	return resources;
}

export function attachResources(server: McpServer, ctx: ResourceContext): void {
	for (const def of resources) {
		if (def.kind === 'static') {
			server.resource(
				def.name,
				def.uri,
				{
					description: def.description,
					...(def.mimeType ? { mimeType: def.mimeType } : {}),
				},
				(uri) => def.read(uri, ctx),
			);
		} else {
			const list = def.list;
			const template = new ResourceTemplate(def.uriTemplate, {
				list: list ? async () => ({ resources: await list(ctx) }) : undefined,
			});
			server.resource(
				def.name,
				template,
				{
					description: def.description,
					...(def.mimeType ? { mimeType: def.mimeType } : {}),
				},
				(uri, variables) => def.read(uri, variables as Record<string, string>, ctx),
			);
		}
	}
}

/**
 * Pack a JSON value into the resource read-result envelope. The MCP spec
 * requires `text` for application/json resources — we serialise here so each
 * resource handler stays a one-liner.
 */
export function jsonResource(uri: URL, data: unknown): ReadResourceResult {
	return {
		contents: [
			{
				uri: uri.toString(),
				mimeType: 'application/json',
				text: JSON.stringify(data, null, 2),
			},
		],
	};
}

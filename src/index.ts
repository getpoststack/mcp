/**
 * Library entry point — re-exports the server factory + supporting types so
 * other packages (the API server's HTTP transport, tests, future SDK
 * consumers) can build a wired-up MCP server in-process. The CLI bin entry
 * lives at ./cli.ts.
 */
export { createMcpServer, PACKAGE_NAME, PACKAGE_VERSION } from './server-factory.js';
export type { CreateServerOptions, ToolCallEvent, ToolCallSink } from './server-factory.js';
export { listToolDefinitions } from './registry.js';
export type { ToolDefinition, ToolCategory } from './registry.js';
export { listPromptDefinitions } from './prompts/registry.js';
export type { PromptDefinition } from './prompts/registry.js';
export { listResourceDefinitions } from './resources/registry.js';
export type { ResourceDefinition } from './resources/registry.js';

import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapeApiKey } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_api_key',
	category: 'api-keys',
	description: `Generate a new PostStack API key. The full key is returned ONCE in this response and cannot be retrieved again.
When to use: agent needs to provision credentials for a new integration. Pick "sending_access" for send-only keys (recommended for app servers) or "full_access" for management.
Returns: shaped key including the secret string — display it once and tell the user to store it securely.
Example: { name: "Backend prod", permission: "sending_access" }`,
	input: {
		name: z.string().describe('Name for the API key'),
		permission: z
			.enum(['full_access', 'sending_access'])
			.describe('Permission level: full_access or sending_access (send-only)'),
		mode: z.enum(['live', 'test']).optional().describe('Key mode (defaults to "live")'),
		domain_id: z
			.string()
			.optional()
			.describe(
				'Restrict the key to one domain, by `dom_*` public id or numeric id. Omit for a key that may send from every domain on the team.',
			),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.apiKeys.create(compact(params));
		return respond({
			summary: `Created API key "${result.name}" (${result.permission}). Secret is shown once — store it securely.`,
			data: shapeApiKey(result),
		});
	},
});

defineTool({
	name: 'list_api_keys',
	category: 'api-keys',
	description: `List API keys (only the prefix is returned, never the full secret).
When to use: audit which keys exist, find a key id to revoke.
Not paginated — the API returns every key in one response.
Returns: { keys: [{ id, name, keyPrefix, permission, mode, ... }] }.
Example: {}`,
	input: {},
	handler: async (_params, { poststack }) => {
		const result = await poststack.apiKeys.list();
		const shapedKeys = result.keys.map(shapeApiKey);
		return respond({
			summary: `Found ${shapedKeys.length} API key(s).`,
			data: { keys: shapedKeys },
		});
	},
});

defineTool({
	name: 'get_api_key',
	category: 'api-keys',
	description: `Get an API key's metadata (the secret is never returned after creation).
When to use: confirm a key's permission, mode or last-used timestamp before revoking.
Returns: shaped key without secret.
Example: { id: 17 }`,
	input: {
		id: z.number().describe('API key ID'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.apiKeys.get(id);
		return respond({
			summary: `Key "${result.name}" (${result.permission}, ${result.mode}).`,
			data: shapeApiKey(result),
		});
	},
});

defineTool({
	name: 'revoke_api_key',
	category: 'api-keys',
	description: `Permanently revoke an API key — all subsequent requests using it will fail.
When to use: a key has leaked or is no longer needed. Confirm with the user — irreversible.
Returns: { success: boolean }.
Example: { id: 17 }`,
	input: {
		id: z.number().describe('API key ID to revoke'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.apiKeys.revoke(id);
		return respond({
			summary: result.success ? `Revoked API key ${id}.` : `Could not revoke key ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'rotate_api_key',
	category: 'api-keys',
	description: `Rotate an API key: issue a new secret and invalidate the old one. The new full key is returned ONCE in this response and cannot be retrieved again.
When to use: a key may be compromised, or you're on a scheduled rotation. The key id is unchanged; only the secret rotates — requests using the old secret fail immediately.
Returns: shaped key including the new secret string — display it once and tell the user to update their integration.
Example: { id: 17 }`,
	input: {
		id: z.number().describe('API key ID to rotate'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.apiKeys.rotate(id);
		return respond({
			summary: `Rotated API key ${id}. New secret is shown once — update your integration and store it securely.`,
			data: shapeApiKey(result),
		});
	},
});

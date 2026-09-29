/**
 * Per-resource shape pickers. Each function takes a raw API/SDK response and
 * returns the agent-friendly subset: drops internal foreign keys (teamId,
 * accountId, ...) and null-valued columns, leaves ISO-8601 timestamps as-is.
 *
 * Pickers must be permissive about input shape — different SDK methods may
 * return slightly different fields (e.g. list vs get) and the API may grow
 * fields over time. We never throw on missing fields.
 */

const INTERNAL_FIELDS = new Set([
	'teamId',
	'team_id',
	'accountId',
	'account_id',
	'userId',
	'user_id',
	'tenantId',
	'tenant_id',
]);

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function dropNullsAndInternals(obj: Obj): Obj {
	const out: Obj = {};
	for (const [key, value] of Object.entries(obj)) {
		if (INTERNAL_FIELDS.has(key)) continue;
		if (value === null || value === undefined) continue;
		out[key] = value;
	}
	return out;
}

/** Generic shape — drop internals, drop nulls, keep everything else. */
export function shape(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(shape);
	if (isObject(value)) return dropNullsAndInternals(value);
	return value;
}

/** Shape an array of resources using a shaper. */
function shapeAll<T>(arr: unknown, shaper: (item: unknown) => T): T[] {
	if (!Array.isArray(arr)) return [];
	return arr.map(shaper);
}

/** Pull data + meta out of a paginated SDK response, shaping the items. */
export function shapePaginated<T>(
	response: unknown,
	shaper: (item: unknown) => T,
): { items: T[]; meta?: unknown } {
	if (!isObject(response)) return { items: [] };
	const items = shapeAll(response['data'], shaper);
	const result: { items: T[]; meta?: unknown } = { items };
	if (response['meta'] !== undefined) result.meta = response['meta'];
	return result;
}

// ──────────────────────────────────────────────────────────────────────
// Per-resource pickers — typed convenience wrappers around shape().
// Every resource shapes identically (drop internals + nulls, never null), so
// these are aliases of one shapeObject rather than byte-identical copies. The
// named exports are kept so call sites stay self-documenting per resource.
// ──────────────────────────────────────────────────────────────────────

export function shapeObject(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export const shapeContact = shapeObject;
export const shapeEmail = shapeObject;
export const shapeDomain = shapeObject;
export const shapeTemplate = shapeObject;
export const shapeBroadcast = shapeObject;
export const shapeSegment = shapeObject;
export const shapeWebhook = shapeObject;
export const shapeMailbox = shapeObject;
export const shapeApiKey = shapeObject;
export const shapeSuppression = shapeObject;
export const shapeContactProperty = shapeObject;
export const shapeSubscriptionTopic = shapeObject;
export const shapeInboundEmail = shapeObject;
export const shapeWorkflow = shapeObject;
export const shapeSignupForm = shapeObject;
export const shapeEmailValidation = shapeObject;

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
// All return a plain Obj (never null), keeping the registry handlers simple.
// ──────────────────────────────────────────────────────────────────────

export function shapeContact(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeEmail(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeDomain(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeTemplate(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeBroadcast(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeSegment(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeWebhook(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeMailbox(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeApiKey(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeSuppression(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeContactProperty(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeSubscriptionTopic(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeInboundEmail(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeWorkflow(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeWorkflowStep(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeSignupForm(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

export function shapeEmailValidation(value: unknown): Obj {
	return isObject(value) ? dropNullsAndInternals(value) : {};
}

/**
 * Strip undefined-valued keys from an object so it satisfies SDK input types
 * declared with `exactOptionalPropertyTypes: true`. Zod-parsed objects always
 * carry `undefined` for missing optional fields, which trips the exact-optional
 * check.
 *
 * The return type strips `undefined` from each property so consumers can pass
 * the result to APIs whose inputs forbid explicit-undefined values.
 */
type Compacted<T> = {
	[K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
} & {
	[K in keyof T as undefined extends T[K] ? never : K]: T[K];
};

export function compact<T extends Record<string, unknown>>(input: T): Compacted<T> {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(input)) {
		if (value !== undefined) out[key] = value;
	}
	return out as Compacted<T>;
}

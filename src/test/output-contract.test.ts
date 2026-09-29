import { describe, expect, test } from 'bun:test';

import { respond, respondError, SUMMARY_MAX_LEN } from '../lib/respond.js';
import { shape, shapeContact, shapePaginated } from '../lib/shape.js';

// ─── respond() ─────────────────────────────────────────────────────────

describe('respond()', () => {
	test('emits summary-only text block + structuredContent (no JSON duplication)', () => {
		// Default: structuredContent carries the payload; text is the
		// summary alone. The fenced JSON block is opt-in (inlineJson) to
		// avoid doubling token cost on every list/get.
		const out = respond({ summary: 'ok', data: { id: 1, name: 'Ada' } });

		expect(out.content).toHaveLength(1);
		expect(out.content[0]).toEqual({ type: 'text', text: 'ok' });
		expect(out.structuredContent).toEqual({ id: 1, name: 'Ada' });
	});

	test('inlineJson: true re-adds the fenced JSON block for clients without structuredContent', () => {
		const out = respond({ summary: 'ok', data: { id: 1, name: 'Ada' } }, { inlineJson: true });
		expect(out.content).toHaveLength(2);
		expect(out.content[0]).toEqual({ type: 'text', text: 'ok' });
		const fenced = out.content[1] as { type: 'text'; text: string };
		expect(fenced.text).toContain('```json');
		expect(fenced.text).toContain('"name": "Ada"');
		expect(out.structuredContent).toEqual({ id: 1, name: 'Ada' });
	});

	test('omits JSON block when no data passed', () => {
		const out = respond({ summary: 'hello' });
		expect(out.content).toHaveLength(1);
		expect(out.structuredContent).toBeUndefined();
	});

	test('wraps non-object data in { result }', () => {
		const arr = respond({ summary: 'ok', data: [1, 2, 3] });
		expect(arr.structuredContent).toEqual({ result: [1, 2, 3] });

		const num = respond({ summary: 'ok', data: 42 });
		expect(num.structuredContent).toEqual({ result: 42 });
	});

	test('throws on empty summary', () => {
		expect(() => respond({ summary: '' })).toThrow();
		expect(() => respond({ summary: '   ' })).toThrow();
	});

	test('throws on summary above max length', () => {
		expect(() => respond({ summary: 'x'.repeat(SUMMARY_MAX_LEN + 1) })).toThrow();
	});

	test('respondError marks isError', () => {
		const out = respondError('boom', { code: 500 });
		expect(out.isError).toBe(true);
		expect(out.content[0]).toEqual({ type: 'text', text: 'Error: boom' });
		expect(out.structuredContent).toEqual({ code: 500 });
	});
});

// ─── shape() ───────────────────────────────────────────────────────────

describe('shape()', () => {
	test('drops internal foreign keys and null fields', () => {
		const input = {
			id: 'con_1',
			email: 'a@b.io',
			teamId: 17,
			accountId: 99,
			lastName: null,
			firstName: 'Ada',
		};
		expect(shapeContact(input)).toEqual({
			id: 'con_1',
			email: 'a@b.io',
			firstName: 'Ada',
		});
	});

	test('shapePaginated unwraps {data, meta}', () => {
		const result = shapePaginated(
			{
				data: [
					{ id: 1, teamId: 9 },
					{ id: 2, accountId: 9 },
				],
				meta: { page: 1, total: 2 },
			},
			shape,
		);
		expect(result.items).toEqual([{ id: 1 }, { id: 2 }]);
		expect(result.meta).toEqual({ page: 1, total: 2 });
	});

	test('shapePaginated handles missing data gracefully', () => {
		expect(shapePaginated(null, shape)).toEqual({ items: [] });
		expect(shapePaginated({}, shape)).toEqual({ items: [] });
	});
});

import { z } from 'zod';

import { respond } from '../lib/respond.js';
import { shapeEmailValidation } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'validate_email',
	category: 'email-validations',
	description: `Check whether an email address is safe to send to BEFORE create_contact or send_email.
Runs syntax → MX → disposable/role detection and returns a result + risk band.
When to use: a user just typed an address, a CSV is being imported, or an agent is about to add a contact. Cheap, real-time, no network egress beyond DNS.
Returns: { email, result: "deliverable"|"undeliverable"|"risky"|"unknown", risk: "low"|"medium"|"high", checks: { syntax, mx, disposable, role, free } }.
Example: { email: "user@example.com" }`,
	input: {
		email: z.string().email().max(320).describe('Single email address to validate'),
	},
	handler: async ({ email }, { poststack }) => {
		const result = await poststack.emailValidations.validate(email);
		const shaped = shapeEmailValidation(result);
		const verdict = typeof shaped['result'] === 'string' ? shaped['result'] : 'unknown';
		const risk = typeof shaped['risk'] === 'string' ? shaped['risk'] : 'unknown';
		return respond({
			summary: `${email} → ${verdict} (risk: ${risk}).`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'validate_email_batch',
	category: 'email-validations',
	description: `Validate up to 100 email addresses in a single call. Same checks as validate_email per address.
When to use: cleaning a freshly-imported list before bulk create_contact, or pre-screening a broadcast segment.
Returns: { results: [{ email, result, risk, checks: { syntax, mx, disposable, role, free } }, ...] } — same shape as validate_email per row, in input order.
Example: { emails: ["a@example.com", "b@example.com"] }`,
	input: {
		emails: z
			.array(z.string().email().max(320))
			.min(1)
			.max(100)
			.describe('1–100 email addresses to validate together'),
	},
	handler: async ({ emails }, { poststack }) => {
		const result = await poststack.emailValidations.validateBatch(emails);
		const rows = (result.results ?? []).map(shapeEmailValidation);
		const undeliverable = rows.filter((r) => r['result'] === 'undeliverable').length;
		const risky = rows.filter((r) => r['result'] === 'risky').length;
		return respond({
			summary: `Validated ${rows.length} address(es): ${undeliverable} undeliverable, ${risky} risky.`,
			data: { results: rows },
		});
	},
});

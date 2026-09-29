import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shape, shapeInboundEmail } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'list_inbound_emails',
	category: 'inbound-emails',
	description: `List inbound emails received on this team's domains, newest first (one row per delivered-to recipient).
When to use: triage support inbox, find a recent message to inspect, or filter for messages needing reply.
Returns: { data: [...], meta: { page, perPage, total, totalPages } } — id (numeric; pass it to get_inbound_email), fromAddress, fromName, toAddress, subject, createdAt, spamVerdict, strippedReply per message. per_page defaults to 20 (max 100). A domain this team does not own returns an empty page.
Example: { per_page: 20, domain: "acme.io" }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page (default 20, max 100)'),
		domain: z
			.string()
			.optional()
			.describe('Filter to inbound emails received on this owned domain (e.g. "acme.io")'),
	},
	handler: async (params, { api }) => {
		const result = await api.get<unknown>('/inbound', params);
		const shaped = shape(result);
		const items = Array.isArray((shaped as { data?: unknown }).data)
			? (shaped as { data: unknown[] }).data
			: [];
		return respond({
			summary: `Found ${items.length} inbound email(s) on this page.`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'get_inbound_email',
	category: 'inbound-emails',
	description: `Get a received inbound email's full headers and body.
When to use: read a specific message before drafting a reply (use draft_from_thread or reply_to_inbound_email next).
Returns: shaped inbound email with html/text body and headers.
Example: { id: 7 }`,
	input: {
		id: z.number().describe('Inbound email ID'),
	},
	handler: async ({ id }, { api }) => {
		const result = await api.get<unknown>(`/inbound/${id}`);
		const shaped = shapeInboundEmail(result);
		const subject = typeof shaped['subject'] === 'string' ? shaped['subject'] : '(no subject)';
		return respond({
			summary: `Inbound ${id}: "${subject}".`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'list_inbound_email_attachments',
	category: 'inbound-emails',
	description: `List attachments on an inbound email (filename, size, contentType).
When to use: decide whether to download attachments before forwarding or processing.
Returns: { items: [{ filename, contentType, size }] }.
Example: { id: 7 }`,
	input: {
		id: z.number().describe('Inbound email ID'),
	},
	handler: async ({ id }, { api }) => {
		const result = await api.get<unknown>(`/inbound/${id}/attachments`);
		const shaped = shape(result);
		const items = Array.isArray(shaped) ? shaped : [];
		return respond({
			summary: `Inbound ${id} has ${items.length} attachment(s).`,
			data: { items: shaped },
		});
	},
});

defineTool({
	name: 'reply_to_inbound_email',
	category: 'inbound-emails',
	description: `Send a reply to an inbound email (subject and threading headers are set automatically).
When to use: the agent has drafted a reply body and wants to dispatch it. Quote the original message in the body if needed.
Signature: if "from" is a mailbox on this account with a signature, it is appended automatically,
below any quoted original. Do NOT write the sender's name, title, phone or company into the body —
reconstructing an identity from memory on each reply is how it drifts out of step with the real one.
Returns: { id } of the new outbound email.
Example: { id: 7, from: "support@acme.io", html: "<p>Thanks for reaching out…</p>" }`,
	input: {
		id: z.number().describe('Inbound email ID to reply to'),
		from: z.string().describe('Sender email address for the reply'),
		html: z.string().optional().describe('HTML body of the reply'),
		text: z.string().optional().describe('Plain text body of the reply'),
		cc: z.array(z.string()).optional().describe('CC recipients'),
		bcc: z.array(z.string()).optional().describe('BCC recipients'),
	},
	handler: async ({ id, ...input }, { api }) => {
		const result = await api.post<unknown>(`/inbound/${id}/reply`, input);
		return respond({
			summary: `Reply sent to inbound ${id}.`,
			data: shape(result),
		});
	},
});

defineTool({
	name: 'forward_inbound_email',
	category: 'inbound-emails',
	description: `Forward an inbound email to other recipients with an optional cover note.
When to use: route a message to a teammate or another address.
Returns: { id } of the forwarded outbound email.
Suppressed addresses in to/cc/bcc are dropped, as for any send.
Example: { id: 7, from: "support@acme.io", to: ["dev@acme.io"], cc: ["lead@acme.io"], message: "FYI" }`,
	input: {
		id: z.number().describe('Inbound email ID to forward'),
		from: z.string().describe('Sender email address'),
		to: z.array(z.string()).describe('Recipient email addresses (1-50)'),
		cc: z.array(z.string()).optional().describe('CC recipients (up to 50)'),
		bcc: z.array(z.string()).optional().describe('BCC recipients (up to 50)'),
		message: z.string().optional().describe('Additional message to include'),
	},
	handler: async ({ id, ...input }, { api }) => {
		const result = await api.post<unknown>(`/inbound/${id}/forward`, input);
		const total = input.to.length + (input.cc?.length ?? 0) + (input.bcc?.length ?? 0);
		return respond({
			summary: `Forwarded inbound ${id} to ${total} recipient(s).`,
			data: shape(result),
		});
	},
});

defineTool({
	name: 'draft_from_thread',
	category: 'inbound-emails',
	description: `Build a reply-draft skeleton for an inbound email — proper threading, quoted original, salutation/sign-off, suggested from + subject. Heuristic only; the agent fills in the body text.
When to use: agent received an inbound email and wants to reply. Call this to get the draft scaffold, fill in body_placeholder with the actual reply, then call reply_to_inbound_email.
Returns: { inbound, suggested_from, suggested_subject, salutation, body_placeholder, quoted_html, quoted_text, threading: { in_reply_to, references }, suggested_html, suggested_text, signs_automatically }.
signs_automatically true means the sending mailbox has a stored signature and suggested_html/_text
carry a {{signature}} tag where it goes. Leave that tag alone and do NOT write a name, title, phone
number or company under the message — reconstructing those from memory is how they end up
contradicting the real ones, and the draft looks fine either way.
Example: { inbound_id: 7, tone: "friendly" }`,
	input: {
		inbound_id: z.number().int().positive().describe('Inbound email ID to reply to'),
		tone: z
			.enum(['formal', 'friendly', 'casual'])
			.optional()
			.describe('Tone for salutation + sign-off (default: friendly)'),
	},
	handler: async ({ inbound_id, tone }, { api }) => {
		const result = (await api.post(
			`/inbound/${inbound_id}/draft-reply`,
			compact({ tone }),
		)) as {
			inbound: { from: string; subject: string | null };
			suggested_from: string;
			suggested_subject: string;
		};

		return respond({
			summary: `Draft reply to "${result.inbound.subject ?? '(no subject)'}" from ${result.inbound.from}: send as ${result.suggested_from}, subject "${result.suggested_subject}".`,
			data: result,
		});
	},
});

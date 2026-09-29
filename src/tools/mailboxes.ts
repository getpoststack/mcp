import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapeMailbox, shapePaginated } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_mailbox',
	category: 'mailboxes',
	description: `Provision a mailbox (IMAP/SMTP inbox) on a verified domain.
When to use: agent is setting up a real human-readable inbox (e.g. support@acme.io). The password is required for IMAP/SMTP login. The domain must already be verified.
Returns: shaped mailbox with emailAddress and quotaBytes.
Example: { domainId: 42, localPart: "support", password: "<strong>", displayName: "Acme Support" }`,
	input: {
		domainId: z.number().describe('Domain ID the mailbox belongs to'),
		localPart: z.string().describe('Local part of the email address (before @)'),
		password: z
			.string()
			.describe('Mailbox password for IMAP/SMTP access: 8 to 72 bytes (bcrypt limit)'),
		displayName: z.string().optional().describe('Display name for the mailbox'),
		quotaBytes: z.number().optional().describe('Storage quota in bytes'),
		webhookEnabled: z
			.boolean()
			.optional()
			.describe('Enable webhook notifications for new mail'),
	},
	handler: async (params, { poststack }) => {
		const mailbox = await poststack.mailboxes.create(compact(params));
		return respond({
			summary: `Created mailbox ${mailbox.emailAddress} (id ${mailbox.publicId}).`,
			data: shapeMailbox(mailbox),
		});
	},
});

defineTool({
	name: 'list_mailboxes',
	category: 'mailboxes',
	description: `List mailboxes across all domains.
When to use: see which inboxes exist, find a mailbox id by email address.
Returns: { items[], meta } — paginated shaped mailboxes.
Example: { per_page: 50 }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.mailboxes.list(compact(params));
		const shaped = shapePaginated(result, shapeMailbox);
		return respond({
			summary: `Found ${shaped.items.length} mailboxes on this page.`,
			data: shaped,
		});
	},
});

defineTool({
	name: 'get_mailbox',
	category: 'mailboxes',
	description: `Get a mailbox's metadata (status, quota, last login).
When to use: inspect a specific mailbox before updating or deleting.
Returns: shaped mailbox.
Example: { id: "mb_abc" }`,
	input: {
		id: z.string().describe('Mailbox publicId, e.g. mb_abc'),
	},
	handler: async ({ id }, { poststack }) => {
		const mailbox = await poststack.mailboxes.get(id);
		return respond({
			summary: `Mailbox ${mailbox.emailAddress} (${mailbox.status}, quota ${mailbox.quotaBytes}).`,
			data: shapeMailbox(mailbox),
		});
	},
});

defineTool({
	name: 'update_mailbox',
	category: 'mailboxes',
	description: `Update a mailbox's display name, quota, status, webhook setting, auto-forwarding, or signature.
When to use: change ownership label, suspend a mailbox, raise quota, set up auto-forwarding, or give
the mailbox a sign-off.
Signature: signatureHtml + signatureText are appended to every message this mailbox sends, so the
identity data (name, title, phone, company) lives in ONE place instead of being retyped into each
message where it drifts. Set BOTH parts — the text one is what recipients on a plain-text client
read, and deriving it from the HTML gives them a worse sign-off than writing one. Do not include the
"-- " delimiter in signatureText; it is added on send. Inline CSS only, and never build a signature
out of only a logo image: most clients block remote images by default, so it renders as an empty box
where a text wordmark would still read. For dark mode, do not hard-code a near-black color on a
transparent background — it disappears. Pass null to clear either part.
The HTML is sanitised on write, so reading the mailbox back can return less markup than you sent.
Auto-forwarding: set forwardTo to one or more comma-separated addresses and every message this
mailbox receives is forwarded on automatically. Clear it (empty string or null) to stop.
forwardMode "relay" (default) reproduces the original exactly, same subject, same body, same
attachments, tracking suppressed, which is what a downstream system matching on subject or body
text needs. "wrapped" is the familiar mail-client style with a Fwd: subject and a quoted header
block: readable for a human, but it changes the text. forwardKeepCopy (default true) also
delivers to this mailbox, so it stays an archive of what passed through.
Loops are guarded: max 3 hops, never to itself, and auto-replies and bulk mail are never forwarded.
Returns: shaped mailbox with new state.
Example: { id: "mb_abc", forwardTo: "support@acme.io", forwardMode: "relay" }`,
	input: {
		id: z.string().describe('Mailbox publicId, e.g. mb_abc'),
		displayName: z.string().nullable().optional().describe('Display name'),
		quotaBytes: z.number().optional().describe('Storage quota in bytes'),
		status: z.enum(['active', 'suspended']).optional().describe('Mailbox status'),
		webhookEnabled: z.boolean().optional().describe('Enable webhook notifications'),
		forwardTo: z
			.string()
			.nullable()
			.optional()
			.describe(
				'Auto-forward destinations: 1-10 comma-separated addresses. Empty or null disables forwarding.',
			),
		forwardMode: z
			.enum(['relay', 'wrapped'])
			.optional()
			.describe(
				'relay (default) forwards the message unchanged; wrapped adds a Fwd: subject and a quoted header block.',
			),
		forwardKeepCopy: z
			.boolean()
			.optional()
			.describe('Also deliver to this mailbox when forwarding. Default true.'),
		signatureHtml: z
			.string()
			.nullable()
			.optional()
			.describe(
				'Signature markup appended to outgoing HTML bodies. Inline CSS only; sanitised on write. Null clears it.',
			),
		signatureText: z
			.string()
			.nullable()
			.optional()
			.describe(
				'Plain-text signature for the text part. Omit the "-- " delimiter; it is added on send. Null clears it.',
			),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const mailbox = await poststack.mailboxes.update(id, compact(input));
		return respond({
			summary: `Updated mailbox ${mailbox.emailAddress}.`,
			data: shapeMailbox(mailbox),
		});
	},
});

const filterRuleInput = z.object({
	name: z.string().min(1).max(100).describe('Label for the rule, e.g. "Invoices to Accounting"'),
	field: z
		.enum(['from', 'to', 'cc', 'subject', 'any_recipient'])
		.describe('Which part of the message to test'),
	operator: z.enum(['contains', 'not_contains', 'is', 'is_not']).describe('How to compare'),
	value: z.string().min(1).max(500).describe('Text to compare against (case-insensitive)'),
	action: z
		.enum(['fileinto', 'addflag', 'discard', 'stop'])
		.describe(
			'fileinto = move to the folder in actionArg; addflag = set the IMAP flag in actionArg (e.g. \\Seen); discard = delete silently; stop = run no later rules',
		),
	actionArg: z
		.string()
		.max(200)
		.nullable()
		.optional()
		.describe('Folder name for fileinto, flag for addflag; omit otherwise'),
	enabled: z.boolean().optional().describe('Default true. A disabled rule is kept but skipped.'),
});

defineTool({
	name: 'list_mailbox_filters',
	category: 'mailboxes',
	description: `List a mailbox's server-side mail filters (Sieve rules), in the order they run.
When to use: before changing filters (set_mailbox_filters replaces the WHOLE set, so read it
first), or to explain why mail is landing in a folder or disappearing — a "discard" rule deletes
silently.
Returns: { rules: [{ publicId, position, name, field, operator, value, action, actionArg, enabled }] }.
Example: { id: "mb_abc" }`,
	input: {
		id: z.string().describe('Mailbox publicId, e.g. mb_abc'),
	},
	handler: async ({ id }, { poststack }) => {
		const rules = await poststack.mailboxes.listFilters(id);
		return respond({
			summary:
				rules.length === 0
					? `Mailbox ${id} has no filters.`
					: `Mailbox ${id} has ${rules.length} filter${rules.length === 1 ? '' : 's'}: ${rules
							.map((r) => `${r.position + 1}. ${r.name}${r.enabled ? '' : ' (off)'}`)
							.join('; ')}.`,
			data: { rules },
		});
	},
});

defineTool({
	name: 'set_mailbox_filters',
	category: 'mailboxes',
	description: `Replace a mailbox's server-side mail filters. Runs on delivery, for every client.
When to use: file mail into folders on arrival, mark it read, or drop it. This REPLACES the whole
set — call list_mailbox_filters first and send the full list back with your change, or you delete
the other rules. Order matters: rules run top to bottom and a "stop" rule ends processing. Max 50.
An empty array removes every filter. "discard" deletes mail with no bounce and no copy; confirm with
the user before adding one.
Returns: { rules } as stored, with their positions.
Example: { id: "mb_abc", rules: [{ name: "Invoices", field: "subject", operator: "contains", value: "invoice", action: "fileinto", actionArg: "Accounting" }] }`,
	input: {
		id: z.string().describe('Mailbox publicId, e.g. mb_abc'),
		rules: z.array(filterRuleInput).max(50).describe('The complete rule set, in run order'),
	},
	handler: async ({ id, rules }, { poststack }) => {
		const saved = await poststack.mailboxes.setFilters(
			id,
			rules.map((r) => compact(r)),
		);
		return respond({
			summary: `Mailbox ${id} now has ${saved.length} filter${saved.length === 1 ? '' : 's'}.`,
			data: { rules: saved },
		});
	},
});

defineTool({
	name: 'delete_mailbox',
	category: 'mailboxes',
	description: `Permanently delete a mailbox and all its stored mail.
When to use: decommissioning a mailbox. IRREVERSIBLE — confirm with the user, mail is gone.
Returns: { success: boolean }.
Example: { id: "mb_abc" }`,
	input: {
		id: z.string().describe('Mailbox publicId to delete, e.g. mb_abc'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.mailboxes.delete(id);
		return respond({
			summary: result.success ? `Deleted mailbox ${id}.` : `Could not delete mailbox ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'change_mailbox_password',
	category: 'mailboxes',
	description: `Reset a mailbox's IMAP/SMTP password.
When to use: rotate after suspected exposure, or onboarding handoff.
Returns: { success: boolean }.
Example: { id: "mb_abc", password: "<new strong>" }`,
	input: {
		id: z.string().describe('Mailbox publicId, e.g. mb_abc'),
		password: z.string().describe('New password: 8 to 72 bytes (bcrypt limit)'),
	},
	handler: async ({ id, password }, { poststack }) => {
		const result = await poststack.mailboxes.changePassword(id, password);
		return respond({
			summary: result.success
				? `Changed password for mailbox ${id}.`
				: `Could not change password for ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'suggest_from_address',
	category: 'mailboxes',
	description: `Suggest sensible from-addresses for a given purpose, drawn from the team's verified domains + existing mailboxes.
When to use: agent doesn't know which from-address to use. Pass the purpose ("transactional", "marketing", "support", "newsletter", etc.); the tool ranks options based on existing mailboxes (real inboxes) and conventional local-parts for the purpose.
Returns: { recommended: string|null, alternatives: string[], reasoning: string }.
Example: { purpose: "transactional" }`,
	input: {
		purpose: z
			.enum([
				'transactional',
				'marketing',
				'support',
				'newsletter',
				'notification',
				'general',
			])
			.describe('What the agent intends to send'),
	},
	handler: async ({ purpose }, { poststack }) => {
		const [{ domains: domainList }, { items: mailboxList }] = await Promise.all([
			poststack.domains.list(),
			poststack.mailboxes.list().then((r) => ({ items: r.data })),
		]);

		const verifiedDomains = domainList.filter((d) => d.status === 'verified');
		if (verifiedDomains.length === 0) {
			return respond({
				summary: 'No verified domains — verify a domain first with verify_domain.',
				data: {
					recommended: null,
					alternatives: [],
					reasoning: 'No verified sending domains exist for this team.',
				},
			});
		}

		// Local-part preferences per purpose, in priority order.
		const PURPOSE_PREFS: Record<string, string[]> = {
			transactional: ['notifications', 'no-reply', 'noreply', 'hello', 'team'],
			marketing: ['marketing', 'news', 'hello', 'team'],
			support: ['support', 'help', 'hello', 'team'],
			newsletter: ['newsletter', 'news', 'hello'],
			notification: ['notifications', 'alerts', 'no-reply'],
			general: ['hello', 'team', 'contact'],
		};
		const preferred = PURPOSE_PREFS[purpose] ?? PURPOSE_PREFS['general']!;

		// Index existing mailboxes by domain.
		const mailboxesByDomain = new Map<number, string[]>();
		for (const mb of mailboxList) {
			const m = mb as { domainId?: number; emailAddress?: string; status?: string };
			if (m.status !== 'active' || typeof m.domainId !== 'number' || !m.emailAddress)
				continue;
			const local = m.emailAddress.split('@')[0]?.toLowerCase();
			if (!local) continue;
			const arr = mailboxesByDomain.get(m.domainId) ?? [];
			arr.push(local);
			mailboxesByDomain.set(m.domainId, arr);
		}

		const suggestions: { address: string; score: number; source: string }[] = [];
		for (const domain of verifiedDomains) {
			const existing = mailboxesByDomain.get(domain.id) ?? [];
			for (const local of existing) {
				const prefIdx = preferred.indexOf(local);
				suggestions.push({
					address: `${local}@${domain.name}`,
					score: 100 + (prefIdx >= 0 ? 20 - prefIdx : 0),
					source: 'mailbox',
				});
			}
			for (const local of preferred) {
				if (existing.includes(local)) continue;
				suggestions.push({
					address: `${local}@${domain.name}`,
					score: 50 + (preferred.length - preferred.indexOf(local)),
					source: 'convention',
				});
			}
		}

		suggestions.sort((a, b) => b.score - a.score);
		const top = suggestions[0];
		const alternatives = suggestions.slice(1, 6).map((s) => s.address);

		const reasoning = top
			? top.source === 'mailbox'
				? `${top.address} is an existing active mailbox on a verified domain — use it so replies have somewhere to land.`
				: `No mailbox matches the "${purpose}" purpose; ${top.address} follows the standard convention for this purpose on a verified domain. Create a real mailbox with create_mailbox if replies are expected.`
			: `No verified sending domains.`;

		return respond({
			summary: top
				? `Recommend ${top.address} (${top.source}). ${alternatives.length} alternative(s).`
				: 'No recommendation possible.',
			data: {
				recommended: top?.address ?? null,
				alternatives,
				reasoning,
				verified_domains: verifiedDomains.map((d) => d.name),
			},
		});
	},
});

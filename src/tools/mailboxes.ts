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
		password: z.string().describe('Mailbox password for IMAP/SMTP access'),
		displayName: z.string().optional().describe('Display name for the mailbox'),
		quotaBytes: z.number().optional().describe('Storage quota in bytes'),
		webhookEnabled: z
			.boolean()
			.optional()
			.describe('Enable webhook notifications for new mail'),
	},
	handler: async (params, { poststack }) => {
		const { mailbox } = await poststack.mailboxes.create(compact(params));
		return respond({
			summary: `Created mailbox ${mailbox.emailAddress} (id ${mailbox.id}).`,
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
Example: { id: 17 }`,
	input: {
		id: z.number().describe('Mailbox ID'),
	},
	handler: async ({ id }, { poststack }) => {
		const { mailbox } = await poststack.mailboxes.get(id);
		return respond({
			summary: `Mailbox ${mailbox.emailAddress} (${mailbox.status}, quota ${mailbox.quotaBytes}).`,
			data: shapeMailbox(mailbox),
		});
	},
});

defineTool({
	name: 'update_mailbox',
	category: 'mailboxes',
	description: `Update a mailbox's display name, quota, status, or webhook setting.
When to use: change ownership label, suspend a mailbox, raise quota.
Returns: shaped mailbox with new state.
Example: { id: 17, status: "suspended" }`,
	input: {
		id: z.number().describe('Mailbox ID'),
		displayName: z.string().nullable().optional().describe('Display name'),
		quotaBytes: z.number().optional().describe('Storage quota in bytes'),
		status: z.enum(['active', 'suspended']).optional().describe('Mailbox status'),
		webhookEnabled: z.boolean().optional().describe('Enable webhook notifications'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const { mailbox } = await poststack.mailboxes.update(id, compact(input));
		return respond({
			summary: `Updated mailbox ${mailbox.emailAddress}.`,
			data: shapeMailbox(mailbox),
		});
	},
});

defineTool({
	name: 'delete_mailbox',
	category: 'mailboxes',
	description: `Permanently delete a mailbox and all its stored mail.
When to use: decommissioning a mailbox. IRREVERSIBLE — confirm with the user, mail is gone.
Returns: { success: boolean }.
Example: { id: 17 }`,
	input: {
		id: z.number().describe('Mailbox ID to delete'),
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
Example: { id: 17, password: "<new strong>" }`,
	input: {
		id: z.number().describe('Mailbox ID'),
		password: z.string().describe('New password'),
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

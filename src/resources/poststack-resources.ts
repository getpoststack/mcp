import { shapeDomain, shapeSegment, shapeTemplate } from '../lib/shape.js';
import { defineResource, defineTemplatedResource, jsonResource } from './registry.js';

defineResource({
	kind: 'static',
	name: 'templates',
	uri: 'poststack://templates',
	description:
		'List of all email templates for the authenticated team. Includes id, name, subject, version, published flag.',
	mimeType: 'application/json',
	read: async (uri, { poststack }) => {
		const result = await poststack.templates.list();
		return jsonResource(uri, {
			templates: result.data.map(shapeTemplate),
			meta: result.meta,
		});
	},
});

defineTemplatedResource({
	kind: 'template',
	name: 'template',
	uriTemplate: 'poststack://templates/{id}',
	description: 'A single template by publicId — full body, subject, variables.',
	mimeType: 'application/json',
	list: async ({ poststack }) => {
		// Resource enumeration must not throw — clients call resources/list
		// to discover what's available, and an upstream error (network blip,
		// invalid key, test stub) shouldn't poison the entire list. If the
		// fetch fails, return an empty array so the static resources still
		// surface.
		try {
			const result = await poststack.templates.list({ per_page: 100 });
			return result.data.map((t) => ({
				uri: `poststack://templates/${t.publicId}`,
				name: t.name,
				description: `Template "${t.name}" — v${t.version} (${t.published ? 'published' : 'draft'})`,
				mimeType: 'application/json',
			}));
		} catch {
			return [];
		}
	},
	read: async (uri, variables, { poststack }) => {
		const id = variables['id'];
		if (!id) {
			throw new Error('Template id missing from URI');
		}
		const template = await poststack.templates.get(id);
		return jsonResource(uri, shapeTemplate(template));
	},
});

defineResource({
	kind: 'static',
	name: 'domains',
	uri: 'poststack://domains',
	description:
		'List of sending domains for the authenticated team — name, status, DNS records, tracking flags.',
	mimeType: 'application/json',
	read: async (uri, { poststack }) => {
		const result = await poststack.domains.list();
		return jsonResource(uri, {
			domains: result.domains.map(shapeDomain),
		});
	},
});

defineResource({
	kind: 'static',
	name: 'segments',
	uri: 'poststack://segments',
	description: 'List of contact segments for the authenticated team — id, name, contact count.',
	mimeType: 'application/json',
	read: async (uri, { poststack }) => {
		const result = await poststack.segments.list();
		return jsonResource(uri, {
			segments: result.segments.map(shapeSegment),
		});
	},
});

defineResource({
	kind: 'static',
	name: 'brand',
	uri: 'poststack://brand',
	description:
		'Authenticated team identity + a default sending suggestion. Includes team name, verified domain count, and the recommended from-address derived from existing mailboxes.',
	mimeType: 'application/json',
	read: async (uri, { poststack, api }) => {
		const [profile, domainResult, mailboxesResult] = await Promise.all([
			api.get<{ team: { id: number; name: string }; user?: { email: string } }>('/me'),
			poststack.domains.list(),
			poststack.mailboxes.list().catch(() => ({ data: [] })),
		]);

		const verifiedDomains = domainResult.domains.filter((d) => d.status === 'verified');
		const verifiedDomainNames = verifiedDomains.map((d) => d.name);

		// Heuristic: prefer an existing "hello@" or "team@" mailbox on a
		// verified domain, otherwise fall back to noreply@<first verified>.
		const mailboxes = (mailboxesResult.data ?? []) as Array<{
			emailAddress?: string;
			status?: string;
			domainId?: number;
		}>;
		const verifiedDomainIds = new Set(verifiedDomains.map((d) => d.id));
		const candidateMailboxes = mailboxes.filter(
			(m) =>
				m.status === 'active' &&
				typeof m.domainId === 'number' &&
				verifiedDomainIds.has(m.domainId),
		);
		const preferredOrder = ['hello', 'team', 'support', 'contact'];
		let defaultFrom: string | null = null;
		for (const local of preferredOrder) {
			const match = candidateMailboxes.find(
				(m) => m.emailAddress?.split('@')[0]?.toLowerCase() === local,
			);
			if (match?.emailAddress) {
				defaultFrom = match.emailAddress;
				break;
			}
		}
		if (!defaultFrom && verifiedDomains[0]) {
			defaultFrom = `noreply@${verifiedDomains[0].name}`;
		}

		return jsonResource(uri, {
			team: profile.team,
			default_from: defaultFrom,
			verified_domains: verifiedDomainNames,
			mailbox_count: candidateMailboxes.length,
		});
	},
});

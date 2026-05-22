import { z } from 'zod';

import { compact } from '../lib/compact.js';
import { respond } from '../lib/respond.js';
import { shapeDomain } from '../lib/shape.js';
import { defineTool } from '../registry.js';

defineTool({
	name: 'create_domain',
	category: 'domains',
	description: `Add a new sending domain to PostStack.
When to use: a customer is onboarding a new sending domain. The response includes DNS records (SPF, DKIM, DMARC, return-path) the user must configure before verify_domain succeeds.
Returns: shaped domain with dnsRecords[] and pending status.
Example: { name: "send.acme.io", region: "eu-west-1" }`,
	input: {
		name: z.string().describe('Domain name (e.g. "example.com")'),
		region: z.enum(['eu-west-1']).optional().describe('Sending region (EU-only platform)'),
		custom_return_path: z.string().optional().describe('Custom return-path subdomain'),
		open_tracking: z.boolean().optional().describe('Enable open tracking'),
		click_tracking: z.boolean().optional().describe('Enable click tracking'),
		tls_mode: z.enum(['opportunistic', 'enforced']).optional().describe('TLS enforcement mode'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.domains.create(compact(params));
		return respond({
			summary: `Created domain ${result.name} (id ${result.id}, status ${result.status}). DNS records returned — configure them and call verify_domain.`,
			data: shapeDomain(result),
		});
	},
});

defineTool({
	name: 'list_domains',
	category: 'domains',
	description: `List sending domains.
When to use: choose which domain to send from, or audit which domains are verified.
Returns: { domains: [...] } — array of shaped domains with status and tracking flags.
Example: { per_page: 50 }`,
	input: {
		page: z.number().optional().describe('Page number'),
		per_page: z.number().optional().describe('Results per page'),
	},
	handler: async (params, { poststack }) => {
		const result = await poststack.domains.list(compact(params));
		const shapedDomains = result.domains.map(shapeDomain);
		return respond({
			summary: `Found ${shapedDomains.length} domain(s).`,
			data: { domains: shapedDomains },
		});
	},
});

defineTool({
	name: 'get_domain',
	category: 'domains',
	description: `Get domain details including DNS records and verification status.
When to use: read DNS records to display, or check whether the domain is verified before sending.
Returns: shaped domain (status, dnsRecords[], tracking flags, verifiedAt).
Example: { id: 42 }`,
	input: {
		id: z.number().describe('Domain ID'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.domains.get(id);
		return respond({
			summary: `Domain ${result.name}: status=${result.status}.`,
			data: shapeDomain(result),
		});
	},
});

defineTool({
	name: 'verify_domain',
	category: 'domains',
	description: `Trigger DNS verification for a domain.
When to use: user has configured DNS records (SPF/DKIM/DMARC/return-path) and wants PostStack to re-check them. Returns the new status — "verified" means sending is unblocked.
Returns: shaped domain with updated status and per-record verified flags.
Example: { id: 42 }`,
	input: {
		id: z.number().describe('Domain ID to verify'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.domains.verify(id);
		return respond({
			summary: `Verification check for ${result.name}: status=${result.status}.`,
			data: shapeDomain(result),
		});
	},
});

defineTool({
	name: 'update_domain',
	category: 'domains',
	description: `Update domain settings (tracking, TLS, inbound, BIMI, sending stream).
When to use: toggle tracking on/off, switch TLS modes, enable inbound webhook receiving + catch-all routing, set BIMI logo, or pin a domain to a specific sending stream.
Returns: shaped domain with updated settings.
Example: { id: 42, click_tracking: false, tls_mode: "enforced", inbound_enabled: true }`,
	input: {
		id: z.number().describe('Domain ID'),
		open_tracking: z.boolean().optional().describe('Enable/disable open tracking'),
		click_tracking: z.boolean().optional().describe('Enable/disable click tracking'),
		tracking_domain: z
			.string()
			.nullable()
			.optional()
			.describe('Custom CNAME host used for open/click tracking links; pass null to clear'),
		tls_mode: z.enum(['opportunistic', 'enforced']).optional().describe('TLS enforcement mode'),
		inbound_enabled: z
			.boolean()
			.optional()
			.describe('Route incoming mail for this domain into PostStack inbound webhooks'),
		catch_all: z
			.boolean()
			.optional()
			.describe('Accept mail to any local-part on this domain (requires inbound_enabled)'),
		stream_preference: z
			.enum(['any', 'transactional', 'marketing', 'notification'])
			.optional()
			.describe('Constrain outbound sends from this domain to a specific IP stream'),
		bimi_logo_url: z
			.string()
			.nullable()
			.optional()
			.describe('HTTPS URL to an SVG BIMI logo (max 2048 chars); pass null to clear'),
	},
	handler: async ({ id, ...input }, { poststack }) => {
		const result = await poststack.domains.update(id, compact(input));
		return respond({
			summary: `Updated domain ${result.name}.`,
			data: shapeDomain(result),
		});
	},
});

defineTool({
	name: 'delete_domain',
	category: 'domains',
	description: `Permanently delete a sending domain (irreversible — historical email records remain).
When to use: a domain is being decommissioned. Confirm with the user first since future sends from any matching from-address will fail.
Returns: { success: boolean }.
Example: { id: 42 }`,
	input: {
		id: z.number().describe('Domain ID to delete'),
	},
	handler: async ({ id }, { poststack }) => {
		const result = await poststack.domains.delete(id);
		return respond({
			summary: result.success ? `Deleted domain ${id}.` : `Could not delete domain ${id}.`,
			data: result,
		});
	},
});

defineTool({
	name: 'check_deliverability',
	category: 'domains',
	description: `Check whether a from-address is safe to send from RIGHT NOW.
When to use: BEFORE sending agent-generated content from a non-default domain. Combines DNS verification (DKIM/SPF/DMARC), 30-day bounce + complaint rates, and the standard deliverability warnings (no plain-text body, link-domain mismatch, oversized HTML, etc.) into one response.
Returns: { from, domain, domain_verified, dkim, spf, dmarc, return_path, volume_30d, bounce_rate, complaint_rate, warnings[] }.
Example: { from: "Acme <hi@acme.io>" }`,
	input: {
		from: z.string().describe('Sender address (e.g. "Acme <hi@acme.io>" or "hi@acme.io")'),
	},
	handler: async ({ from }, { api }) => {
		const result = (await api.get('/domains/check-deliverability', { from })) as {
			from: string;
			domain: string;
			domain_verified: boolean;
			dkim: { verified: boolean };
			spf: { verified: boolean };
			dmarc: { verified: boolean };
			bounce_rate: number;
			complaint_rate: number;
			warnings: { severity: string; code: string; message: string }[];
		};

		const checks = [
			result.domain_verified ? '✓ verified' : '✗ unverified',
			`dkim ${result.dkim.verified ? '✓' : '✗'}`,
			`spf ${result.spf.verified ? '✓' : '✗'}`,
			`dmarc ${result.dmarc.verified ? '✓' : '✗'}`,
		].join(', ');

		return respond({
			summary: `${result.domain}: ${checks}, bounce ${(result.bounce_rate * 100).toFixed(2)}%, complaint ${(result.complaint_rate * 100).toFixed(2)}%, ${result.warnings.length} warning(s).`,
			data: result,
		});
	},
});

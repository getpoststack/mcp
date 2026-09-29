import { z } from 'zod';

import { respond } from '../lib/respond.js';
import { defineTool } from '../registry.js';

interface DeliverabilitySignal {
	provider: string;
	source: string;
	metric: string;
	valueNum: number | null;
	valueText: string | null;
	observedAt: string;
}

interface DeliverabilitySignalsResponse {
	domainId: number;
	signals: DeliverabilitySignal[];
	gmailSpamRate: number | null;
	outlookHealth: string | null;
	fblComplaints30d: number;
}

defineTool({
	name: 'get_deliverability_signals',
	// Reuse the existing 'domains' category — these signals are read per sending
	// domain and live alongside the other domain deliverability tools.
	category: 'domains',
	description: `Read ISP deliverability-intelligence signals for a sending domain.
When to use: inspect the latest Gmail Postmaster, Microsoft SNDS, and Yahoo/FBL feedback collected for a domain — e.g. to explain a deliverability dip or confirm spam-rate is healthy before a broadcast.
Returns: { domainId, signals[] (latest per provider/source/metric), gmailSpamRate, outlookHealth, fblComplaints30d }.
Example: { id: "dom_abc123" }`,
	input: {
		id: z.string().describe('Domain public ID (e.g. "dom_abc123")'),
	},
	handler: async ({ id }, { api }) => {
		const result = await api.get<DeliverabilitySignalsResponse>(
			`/domains/${id}/deliverability-signals`,
		);

		const gmail =
			result.gmailSpamRate === null
				? 'gmail spam n/a'
				: `gmail spam ${(result.gmailSpamRate * 100).toFixed(2)}%`;
		const outlook = result.outlookHealth ? `outlook ${result.outlookHealth}` : 'outlook n/a';

		return respond({
			summary: `${result.signals.length} signal(s): ${gmail}, ${outlook}, ${result.fblComplaints30d} FBL complaint(s) (30d).`,
			data: result,
		});
	},
});

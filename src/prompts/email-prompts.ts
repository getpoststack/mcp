import { z } from 'zod';

import { definePrompt, userMessage } from './registry.js';

const TONE_VOCAB = z.enum(['formal', 'friendly', 'casual']);

definePrompt({
	name: 'draft_welcome_email',
	description:
		'Guide the agent through drafting and sending a personalised welcome email to a new contact. Looks the contact up, picks a published welcome template, renders it, lints, and sends.',
	args: {
		contact_email: z.string().describe('Email address of the contact to welcome'),
		tone: TONE_VOCAB.optional().describe('Tone for the message (default: friendly)'),
		template_hint: z
			.string()
			.optional()
			.describe('Hint to disambiguate which template to use (e.g. "welcome-v3")'),
	},
	handler: async ({ contact_email, tone, template_hint }) => {
		const toneText = tone ?? 'friendly';
		const text = `Goal: send a personalised welcome email to ${contact_email}.

Plan (use these tools in order):
1. \`get_contact_by_email({ email: "${contact_email}" })\` — confirm the contact exists, capture their first_name and any properties (plan, referrer, signup source).
2. \`list_templates({ per_page: 50 })\` — find published welcome templates. ${template_hint ? `Prefer one matching "${template_hint}".` : 'Pick the most recent welcome template.'}
3. \`render_template({ template_id, variables: { first_name: …, …context } })\` — render with the contact's properties. If \`missing_variables\` is non-empty, fill in sensible defaults from the contact record before re-rendering.
4. \`suggest_from_address({ purpose: "transactional" })\` — pick a verified from-address.
5. \`preview_email({ from, to: ["${contact_email}"], template_id, variables })\` — render + lint + warnings in one call. If \`spam.action\` is anything other than \`no_action\` OR \`warnings\` includes a "warning" severity item, surface those to the user and ask whether to proceed.
6. \`send_email({ from, to: ["${contact_email}"], template_id, variables })\` — dispatch.

Tone for any agent-authored copy: ${toneText}.

Do NOT call \`send_email\` if preview_email returned a hard-block (\`spam.action\` of \`reject\` or \`soft_reject\`); report the issue and stop.`;

		return { messages: [userMessage(text)] };
	},
});

definePrompt({
	name: 'reengage_dormant',
	description:
		'Find dormant contacts and draft a re-engagement campaign. Pulls the dormant segment, picks an opt-out-friendly template, and stages a broadcast for review.',
	args: {
		segment_id: z
			.string()
			.optional()
			.describe('Segment to scope the audience to. Omit to use all dormant contacts.'),
		days_dormant: z
			.string()
			.optional()
			.describe('How many days of inactivity defines dormant (default: 90)'),
		tone: TONE_VOCAB.optional().describe('Tone for the message (default: friendly)'),
	},
	handler: async ({ segment_id, days_dormant, tone }) => {
		const toneText = tone ?? 'friendly';
		const dormantWindow = days_dormant ?? '90';
		const text = `Goal: build a re-engagement campaign for contacts who haven't engaged in ${dormantWindow}+ days.

Plan:
1. \`search_contacts({ query: "", filters: { engagement_segment: "dormant"${segment_id ? `, segment_id: "${segment_id}"` : ''}, unsubscribed: false }, limit: 100 })\` — preview the audience size.
2. If the audience is large enough to warrant a broadcast (>=50 contacts):
   a. Confirm the count with the user before proceeding.
   b. \`list_templates({ per_page: 50 })\` — find a re-engagement template (or ask the user which template to use).
   c. \`suggest_from_address({ purpose: "marketing" })\` — pick a from-address.
   d. \`preview_email({ from, to: [<one sample address>], template_id, variables })\` — sanity-check the rendered output + spam score.
   e. ${segment_id ? `\`create_broadcast({ segment_id: "${segment_id}", from, subject, html, text })\`` : 'Build a segment via `create_segment` + `add_contacts_to_segment`, then `create_broadcast`.'}
   f. Show the staged broadcast to the user — DO NOT call \`send_broadcast\` without explicit approval.
3. If the audience is small (<50): use \`send_email\` per-contact with personalised subjects instead.

Tone: ${toneText}. Acknowledge the gap ("we haven't seen you in a while") rather than pretending nothing happened. Always include a clear opt-out — PostStack auto-injects unsubscribe links, but mention the option in the body.`;

		return { messages: [userMessage(text)] };
	},
});

definePrompt({
	name: 'followup_non_clickers',
	description:
		'Demo B path — find the best-performing recent broadcast, identify recipients who did NOT click, and draft a follow-up to them.',
	args: {
		broadcast_id: z
			.string()
			.optional()
			.describe('Specific broadcast id. Omit to auto-pick the best by click rate.'),
		since: z
			.string()
			.optional()
			.describe('ISO 8601 cutoff for "best in window" mode (default: 30 days ago)'),
		tone: TONE_VOCAB.optional().describe('Tone for the follow-up (default: friendly)'),
	},
	handler: async ({ broadcast_id, since, tone }) => {
		const toneText = tone ?? 'friendly';
		const text = broadcast_id
			? `Goal: draft a follow-up to people who received broadcast \`${broadcast_id}\` but did NOT click.

Plan:
1. \`broadcast_performance({ broadcast_id: "${broadcast_id}" })\` — confirm the broadcast and surface the original subject + click rate.
2. \`find_non_clickers({ broadcast_id: "${broadcast_id}", limit: 1000 })\` — pull the audience.
3. \`list_templates({ per_page: 50 })\` — find a follow-up / "did you miss this" template, or ask the user which to use.
4. \`render_template({ template_id, variables: { original_subject: <from step 1> } })\` and \`lint_email\` to validate.
5. \`suggest_from_address({ purpose: "marketing" })\` for the from address.
6. Stage as a one-off send: build a segment from the non-clickers via \`create_segment\` + \`add_contacts_to_segment\`, then \`create_broadcast\` + show it to the user. DO NOT \`send_broadcast\` without approval.

Tone: ${toneText}. Reference the original subject so recipients remember what they're being followed up on. Lead with a one-line "in case you missed our recent <subject>".`
			: `Goal: pick the best-performing recent broadcast and draft a follow-up to its non-clickers.

Plan:
1. \`broadcast_performance({ since: "${since ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()}", best_metric: "click_rate", limit: 5 })\` — get the leaderboard. Use the top entry.
2. \`find_non_clickers({ broadcast_id: <top.id>, limit: 1000 })\`.
3. \`list_templates({ per_page: 50 })\` — find a follow-up template.
4. \`render_template\` + \`lint_email\` to validate.
5. \`suggest_from_address({ purpose: "marketing" })\`.
6. Build a segment from the non-clickers, \`create_broadcast\`, show it to the user. DO NOT \`send_broadcast\` without approval.

Tone: ${toneText}. Reference the original subject in the body.`;

		return { messages: [userMessage(text)] };
	},
});

definePrompt({
	name: 'summarize_campaign',
	description:
		'Produce a short performance report for a broadcast: headline metrics, A/B winner if applicable, and a one-line recommendation.',
	args: {
		broadcast_id: z.string().describe('Broadcast publicId to summarize'),
	},
	handler: async ({ broadcast_id }) => {
		const text = `Goal: summarise broadcast \`${broadcast_id}\` for the user.

Plan:
1. \`broadcast_performance({ broadcast_id: "${broadcast_id}" })\` — get headline counts + variant breakdown if A/B.
2. \`find_non_clickers({ broadcast_id: "${broadcast_id}", limit: 5 })\` — sample the non-engaged tail (just for context, not for follow-up here).
3. Compose a 4-bullet summary:
   - Audience: total recipients, delivered, bounced.
   - Engagement: open rate, click rate, top-line numbers.
   - Variants (if A/B): which won by the chosen metric and by how much.
   - One-line recommendation: e.g. "click rate is below your 30-day baseline — consider followup_non_clickers" OR "winning variant beat the loser by Xpp — promote that subject for next campaign".

Be concise. Numbers, not adjectives.`;

		return { messages: [userMessage(text)] };
	},
});

definePrompt({
	name: 'triage_inbound',
	description:
		'Read an inbound email, classify it (support / sales / billing / spam / other), and propose the next action. Drafts a reply skeleton if appropriate.',
	args: {
		inbound_id: z.string().describe('Inbound email id to triage'),
		tone: TONE_VOCAB.optional().describe('Tone for the suggested reply (default: friendly)'),
	},
	handler: async ({ inbound_id, tone }) => {
		const toneText = tone ?? 'friendly';
		const text = `Goal: triage inbound email \`${inbound_id}\` and suggest the next action.

Plan:
1. \`get_inbound_email({ id: ${inbound_id} })\` — read the message.
2. \`list_inbound_email_attachments({ id: ${inbound_id} })\` — note any attachments (don't download in triage).
3. \`get_contact_by_email({ email: <inbound.from> })\` — if it 404s, this is a new sender; flag it.
4. If the sender is an existing contact, also call \`get_engagement_summary({ email: <inbound.from> })\` for context (are they an active customer?).
5. Classify the message in one short label: support / sales / billing / spam / other.
6. If a reply is warranted: \`draft_from_thread({ inbound_id: ${inbound_id}, tone: "${toneText}" })\` to get the reply scaffold. Fill in the body and call \`reply_to_inbound_email\` only after the user approves the body.
7. If it's spam: \`add_suppression({ email: <sender>, reason: "manual" })\` and inform the user.

Output to the user: the classification, the relevant context (existing customer? engagement?), and the proposed action — DO NOT take destructive actions (suppress, reply) without approval.`;

		return { messages: [userMessage(text)] };
	},
});

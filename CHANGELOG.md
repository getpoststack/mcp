# @poststack.dev/mcp

## 0.7.0

### Added

- `forward_inbound_email` accepts optional `cc` and `bcc` arrays.

## 0.6.1

### Fixed

- 0.6.0 was published depending on `@poststack.dev/sdk@0.12.1`; it now depends on
  `0.13.0`, which the 0.6.0 tools were written against.

## 0.6.0

### Added

- `list_mailbox_filters` and `set_mailbox_filters` — server-side mail filters.
  The set tool REPLACES the whole list, and its description says to read first
  and to confirm before adding a `discard` rule (it deletes mail silently).

### Fixed

- `get_contact_activity` and `get_engagement_summary` called with `email`
  looked the contact up and then addressed it by its numeric internal `id`,
  which those endpoints do not accept (404). They now use its `con_…`
  `publicId`.
- `--print-config cursor` printed only the inner server map, which is not a
  valid `mcp.json`. It now prints the full `{ "mcpServers": { … } }` object,
  the same as `claude-desktop`.
- Tool descriptions that contradicted the API:
    - `trigger_workflow` claimed it works for any trigger type and returns
      `{ success }`. It only starts runs of an ACTIVE `manual` workflow (anything
      else is a 422) and returns `{ run }`; the summary no longer reads a
      `success` field that is never there.
    - `duplicate_template` said the copy is named `"<name> (copy)"`; it is
      `"Copy of <name>"`, version 1, unpublished.
    - `delete_contact_property` said stored contact values are dropped; they are
      left on the contacts, only the definition is deleted.
    - `list_inbound_emails` said "received by mailboxes" and listed `from` /
      `receivedAt`; it lists everything received on the team's domains, and rows
      carry `fromAddress`, `toAddress`, `createdAt`.
    - `delete_workflow` said in-flight runs finish on the live engine; runs are
      deleted with the workflow (and only a draft or paused workflow can be
      deleted).
- `get_webhook_deliveries` threw a `TypeError` on every call: it read
  `result.data`, but the endpoint answers `{ deliveries, pagination }`. It now
  returns that envelope as-is.
- `list_segments`, `list_api_keys`, `list_domains` and `list_webhooks` no longer
  take `page` / `per_page`. The endpoints are not paginated and ignored them;
  every row always came back.
- `manifest.json`: tool count (102 → 117, now asserted against the registry in a
  test), the argument hash is described as the non-cryptographic hash it is
  (was "SHA-256"), and the API-key link points at `/dashboard/api-keys`.

## 0.5.0

### Added

- `rotate_webhook_secret` gains `graceHours`. Its description still promised
  the old no-grace behaviour ("update your endpoint's verification
  immediately"), so an agent had no way to know the old secret keeps verifying
  for 24 hours by default — nor any way to ask for the immediate cutover that a
  leaked secret actually calls for (`graceHours: 0`). The summary now states
  when the old secret stops verifying.

### Docs

- README tool lines for `rotate_webhook_secret` and `update_mailbox` refreshed
  (the latter has accepted auto-forwarding since the feature shipped).

## 0.4.0

### Added

- `rotate_api_key`, `resend_broadcast`, and the webhook ops `test_webhook`,
  `get_webhook_deliveries`, `replay_webhook_delivery`, `rotate_webhook_secret`
  — shipped product/SDK features that agents previously couldn't reach.

### Changed

- `update_workflow` now calls `poststack.workflows.update()` (added in SDK
  0.9.0) instead of a raw PATCH workaround.
- `subscribe`/`unsubscribe`/`delete`/`list`/`create`/`get_contact_subscriptions`
  subscription-topic tools now go through the SDK (`poststack.subscriptionTopics`)
  instead of the raw fallback client, removing duplicated paths that had already
  drifted once (the int→string topic_id fix).
- The fallback `ApiClient` (used only for endpoints the SDK doesn't cover) now
  has a 30s per-request timeout, retries transient failures (408/429/5xx +
  network) with backoff, sends a User-Agent, and throws an `ApiClientError`
  that preserves the HTTP status — matching the SDK's reliability.
- `send_email` / `send_batch_emails` input validation: recipients are
  email-format checked, `to` is 1–50, and `send_batch_emails` enforces 1–100
  emails per call (the description always promised "up to 100") and gained the
  missing `scheduled_at` / `headers` per-email fields.

### Docs

- README tool count corrected (now 110) and the workflows section rewritten for
  the node/edge graph tools (the removed `*_workflow_step` tools were still
  documented).

# Algebra 1 Four-Week — Email delivery reliability handoff (December 14, 2026)

## Scope and authority

Teacher directed the first reliability workstream after the December 13 late-night email batch. Scope: **Google Apps Script Four-Week JSON Email Sender only**. Do not modify the lesson/assessment grading model, 0-5/N approved scores, student Practice/Portfolio outputs, or legacy PDF ZIP sender. Preserve the teacher's existing Drive permissions and student folders. Use current Curriculum Philosophy, latest Four-Week handoffs, live source files and `curriculum_transfer/3` before future edits.

## Authentic production incident, verified at the time

- Prepared and approved email JSON: `Algebra1_FourWeek_Email_Sender_2026-12-14.json`, 78 students.
- Teacher-only tests completed twice.
- One `fourweekSendLive` ran on Apps Script deployment Version 8; browser displayed `HTTP 0` during the long live send.
- Apps Script Executions showed `fourweekSendLive` **Running** while Gmail Sent count increased.
- Eventually Gmail contained **78 unique live student messages** `Algebra 1 · Learning Progress` plus **two teacher tests**. Do **not** resend that same batch.
- Existing CSV live-send log is the receipt authority and must be preserved across releases.

## This candidate release

- Release source path: `memories/Tools/portfolio_email_delivery/Code.gs` and `Index.html`.
- `Code.gs` replaced with version 3.7: `fourweek-delivery/2` API, teacher-owned time-driven worker, 10 students maximum per run, durable journal, fail-closed unknown outcomes, historical send-log preservation, status recovery, paused-only queued resume, optional manual Gmail reconciliation and backend version check.
- `Index.html` replaced with one LIVE SEND confirmation, progress bar and counters, refresh/recovery, historical already-sent display, safe network error and missing-trigger warnings, exceptional uncertain-outcome review controls.
- `Tools/portfolio_email_delivery/tests/test_fourweek_delivery_reliability.js`: **15/15 synthetic tests passing** without Google or private data.
- `Tools/portfolio_email_delivery/FOURWEEK_DELIVERY_RELIABILITY_DEPLOYMENT_20261214.md`: one-time installation and test instructions.
- ZIP uses `curriculum_transfer/3` schema, approved `memories` alias, pinned pre-replace SHA on both files. No student-specific private data in transfer. Teacher installs locally and manually pastes Code/HTML into existing Google Apps Script project, authorizes trigger permission, and redeploys; no automatic Apps Script or Git writes.

## Blocking/verification before next live run

1. Apply transfer and verify no SHA mismatch.
2. Confirm Apps Script manifest grants ScriptApp trigger scope as well as current Drive/mail/identity scopes. Run `fourweekAuthorizeDelivery` once as the teacher, with no active batch.
3. Re-deploy the existing web app with **New version**, not New deployment, preserving same link.
4. Confirm the old December 14 batch appears as **already sent**, not ready to resend.
5. Teacher-only synthetic/new-batch dry-run in actual Apps Script; validate UI status and Gmail receipt against server log. No real student batch until approved.
6. Next independent workstreams: local Four-Week server startup health, consistent versioned Apps Script release deployment, end-to-end rehearsal and permission preflight. No automatic Drive-sharing or grading change.

## Safeguard specifics

- `MailApp.sendEmail` is nontransactional with Drive persistence. `IN_FLIGHT` without receipt becomes `UNCERTAIN`; never blind-retry. If prior receipt exists, reconcile to SENT on worker recovery.
- `fourweekDeliveryWorker` effective account must equal configured `TEACHER_EMAIL`; it deliberately does not rely on trigger ActiveUser.
- Lock prevents concurrent workers; only one recurring worker trigger per project; trigger self-removes at completion/review/pause.
- Teacher's private `email_send_log.csv` is unchanged and used in preflight and worker to suppress previously sent identical message hashes.
- A new JSON cannot replace staged data for an unfinished/review-required job. Completed jobs are archived privately on subsequent starts.
- Manual `Gmail message ID` entry is teacher attestation, not verified by sender. For ambiguous cases, only mark confirmed after inspecting actual Gmail Sent.
- Synthetic validation is not proof that school Apps Script OAuth, execution time, recipient quota, and Drive are operational. Report installation versus deployment versus delivery separately.

## December 14 current-source rebase

This package is rebased on the verified installed `memories/Tools/portfolio_email_delivery/Code.gs` SHA-256 `63f0ce81043c62f3c559d5d0fedf14a6935642fff42baf89bec10231d42d387c`. It explicitly preserves `fourweekIndexStudentDriveLinks()` from the current installed source, alongside the new sender reliability functions. The original package targeting `aa39c7b1fed98e2d38ded97316ee8e1111a970ba0d96ae3a304f1cbb33f97c3d` was rejected safely. Do not retry that original ZIP. This ZIP does not deploy Apps Script, change permissions, or send emails.

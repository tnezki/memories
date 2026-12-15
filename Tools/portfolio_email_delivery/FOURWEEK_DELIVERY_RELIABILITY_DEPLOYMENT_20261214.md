# Algebra 1 Four-Week Email Sender — Reliability release 3.7

**Status:** Teacher-installable candidate / synthetic QA passed. **Not deployed** to Apps Script by this transfer. **No emails sent.**

## Why this release exists

On December 13, 2026 (local time), the 78-recipient Four-Week email batch ran inside one synchronous Apps Script web request. The browser displayed `HTTP 0` during the request, but Apps Script continued and Gmail Sent ultimately contained 78 distinct student messages. A browser error was incorrectly presented as delivery failure. Never resend that batch simply because of the browser error.

## Changes in scope

- Replaces **only** the Four-Week JSON sender implementation in `Code.gs` and its corresponding `Index.html` interface. The older Student Data Tools PDF ZIP sender remains available and is not redesigned.
- Start-live action now records a private delivery job and returns quickly; it does not attempt a whole-class send in the browser request.
- An owner-authorized time-driven worker processes up to **10 students per execution**, using a one-minute recurring Apps Script trigger while the job is active. Each tick holds a script lock.
- Each student moves through **QUEUED -> IN_FLIGHT -> SENT** in a private Drive journal. The IN_FLIGHT state is written **before** calling MailApp. If that call or receipt persistence ends ambiguously, the outcome becomes **UNCERTAIN**, and the sender never retries it automatically.
- A separate existing legacy `email_send_log.csv` remains authoritative for previously confirmed sends, including the 78 December 14 sent messages. No log is cleared, migrated, renamed or regenerated. No student grades, assessment records, or portfolios are changed.
- On browser refresh/reconnect, the interface recovers the active journal, displays **sent/queued/in-progress/uncertain** counters, and checks the server every 12 seconds. Network failure now means **status unknown**, not automatically **send failed**.
- Paused jobs may resume **only QUEUED** rows after teacher confirmation; jobs with uncertain rows require review. If the trigger was lost, teacher can restore the worker without starting a new job.
- Normal LIVE SEND has **one** confirmation. The extra `LIVE SEND 78` typing prompt is removed. Exceptional manual Gmail evidence reconciliation remains explicitly confirmed.
- New backend/frontend protocol check (`fourweek-delivery/2`) fails closed when the deployed files do not match. The general sender version becomes `3.7`.
- A completed job is archived in teacher-private Drive before a subsequent job replaces the latest journal.

## One-time deployment steps (teacher action required)

1. Install the GitHub Transfer ZIP through local **Curriculum Transfer**. Successful installation updates only source files in the local `memories/Tools/portfolio_email_delivery/` tree, and adds documentation and synthetic tests. It does **not** change the live Google Apps Script deployment.
2. Open the **existing** `CPM Tools Email Sender` Apps Script project. Do **not** create a new Apps Script project or deployment.
3. Replace `Code.gs` with the complete installed local `memories/Tools/portfolio_email_delivery/Code.gs` and replace `Index.html` with the installed local `memories/Tools/portfolio_email_delivery/Index.html`. Save both. Do not edit the message batch JSON.
4. In the existing `appsscript.json` manifest, check any explicit `oauthScopes`. **Preserve every existing scope**. Add `https://www.googleapis.com/auth/script.scriptapp` if absent; the existing Drive storage needs `https://www.googleapis.com/auth/drive`, mail sending needs `https://www.googleapis.com/auth/script.send_mail`, and identity verification needs `https://www.googleapis.com/auth/userinfo.email`. Do not blindly replace the whole manifest—its live contents were not independently fetched. The required `script.scriptapp` scope is documented by Google for `ScriptApp.newTrigger/getProjectTriggers/deleteTrigger`.
5. With no active delivery, select `fourweekAuthorizeDelivery` from the Apps Script Run function picker and run it **once** as the configured teacher. Accept the normal Google permission prompt. It creates and removes a temporary test trigger and **does not send email**. You may also run `fourweekDeliveryWorker` once **before** staging a new live batch; with no active job it safely returns idle and verifies the effective account.
6. Use **Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy**, preserving the same deployment URL.
7. Open that web app. The new delivery dashboard must appear and match `fourweek-delivery/2` backend. The existing December 14 batch should show previously sent messages, not a new batch ready for send. **Do not click LIVE SEND on that historical batch.**
8. For a future real batch: prepare and verify a *new* approved JSON in Four-Week Tool, load it, inspect To/BCC rows, send **Test to Me**, verify the actual email and link permissions, confirm a single LIVE SEND, and observe server-side progress to the final recorded total.

## Safeguards and limitations

- An installable Apps Script trigger executes in the authorized teacher's account. This release is designed for the existing **teacher-owned** sender only; trigger execution checks the effective Google account against `TEACHER_EMAIL`.
- The sender **does not claim inbox delivery**. A logged MailApp success is a confirmed send operation. Gmail Sent and provider delivery outcomes may require separate review.
- Even with a durable journal, `MailApp.sendEmail` and Drive receipt-writing are not one atomic transaction; exactly-once delivery cannot be guaranteed across every provider failure. **UNCERTAIN** is intentionally not retried automatically. Manual review is safer than risking duplicate student/family messages.
- The UI `Confirm sent from Gmail` action requires the teacher to verify the exact message in Gmail Sent and provide its message ID. The sender records the attestation; it cannot independently validate the Gmail ID. Do not use it as a substitute for checking Gmail.
- Quota exhaustion pauses without attempting queued records. Google trigger scheduling is approximate rather than a stopwatch. No hard promise is made about end-to-end batch duration.
- If an upgrade is needed while a job is RUNNING/PAUSED/NEEDS_REVIEW, **finish or reconcile it first**. Do not redeploy a new sender mid-batch.
- Folder permissions and approved links still require teacher review; link syntax validation alone does not prove access.
- Existing `email_send_log.csv`, Four-Week staging JSON, student identities and message content live in teacher-private Drive and **are not included in this ZIP**.
- This package intentionally does **not** change local Four-Week Tool startup, sender-app deployment automation, grade calculations, Practice Builder, or student folder sharing. Those are separate reliability steps.

## QA performed in the isolated synthetic runtime

`node Tools/portfolio_email_delivery/tests/test_fourweek_delivery_reliability.js`

All **15 / 15** synthetic tests passed, including 78 unique messages through server ticks, teacher test isolation, approval/digest guards, no same-content duplicate, trigger authorization failure, crash with in-flight uncertainty, post-send ambiguous provider response, safe manual reconciliation, quota pause/resume, old LIVE receipt protection, foreign worker-account rejection, browser recovery, trigger restoration, staged-content tampering, and JavaScript interface parsing.

Production Gmail, Apps Script trigger permission, actual deployed manifest and live Google Drive account were **not tested by the synthetic harness**. Real recipients should only be used after a teacher-only test in the updated deployment.

## Exact pinned mirror sources for this build

- `memories/Tools/portfolio_email_delivery/Code.gs`: SHA-256 `aa39c7b1fed98e2d38ded97316ee8e1111a970ba0d96ae3a304f1cbb33f97c3d` (December 14 latest installed mirror).
- `memories/Tools/portfolio_email_delivery/Index.html`: SHA-256 `af400c75ee7626e13df7ab96895f4058fdf0bf2156d4e5dbd8ed517a7fc454ec` (December 14 mirrored HTML, byte-identical to the teacher-pasted deployed version).
- Current `curriculum_transfer/3` transfer contract; `memories` root alias; REPLACE operations require exact existing hashes. A mismatch must fail closed rather than overwrite.

No Git commands or cloud deployment changes were performed by this build.

## December 14 current-source rebase

This package is rebased on the verified installed `memories/Tools/portfolio_email_delivery/Code.gs` SHA-256 `63f0ce81043c62f3c559d5d0fedf14a6935642fff42baf89bec10231d42d387c`. It explicitly preserves `fourweekIndexStudentDriveLinks()` from the current installed source, alongside the new sender reliability functions. The original package targeting `aa39c7b1fed98e2d38ded97316ee8e1111a970ba0d96ae3a304f1cbb33f97c3d` was rejected safely. Do not retry that original ZIP. This ZIP does not deploy Apps Script, change permissions, or send emails.

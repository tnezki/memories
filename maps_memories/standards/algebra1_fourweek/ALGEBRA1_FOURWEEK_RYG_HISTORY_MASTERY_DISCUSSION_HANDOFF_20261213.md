# Algebra 1 Four-Week — Legacy R/Y/G and numeric M&E: discussion-first NEXT CHAT HANDOFF

**Captured:** Sunday, December 13, 2026 (America/Detroit).  
**Purpose:** Continue the current, locally tested Mastery & Evidence / Portfolio workflow and **BEGIN BY DISCUSSING** the six distinct teacher-approved older **R/Y/G (Red/Yellow/Green)** assessments.  
**Companion copy/paste prompt:** `ALGEBRA1_FOURWEEK_RYG_HISTORY_MASTERY_DISCUSSION_NEW_CHAT_PROMPT_20261213.md`.  
**Scope of this transfer:** DOCUMENTATION ONLY. No implementation, scoring-policy revision, conversion, grading, publication, email, roster, permission, student data, app code, or Git operation is authorized or contained here.  
**Highest-priority teacher direction:** **Share thoughts first; change NOTHING about the six historical assessments or the current mastery engine until the teacher explicitly decides.** Take one decision at a time.

## 0. Required fresh source deep dive in the next chat

Before answering with a concrete proposal, read this handoff **completely**, then inspect the CURRENT authoritative files, not remembered excerpts or stale transfer payloads:

1. `memories/Curriculum_Philosophy.txt` and its current amendments: Portfolio, Portfolio Progress, Print/Layout, Local Tools/Mirrors, teacher/shared workspaces, downstream representation. The universal Philosophy v3.19 was observed on Dec 13; current source wins.
2. Relevant `maps_memories/standards/algebra1_fourweek/` Four-Week Big Picture, actual Assessment Plans and four Demonstrations of Mastery, Assessment and Practice Bank standards and current course/consumer contracts. Read the **entire** 16-workstream list in `ALGEBRA1_FOURWEEK_CH4A1_COMPLETE_HANDOFF_MASTER_TASKS_20261209.md`, the Dec 12 banks/M&E/Portfolio handoff, and the Dec 13 `ALGEBRA1_FOURWEEK_ME_RELIABILITY_ANNOTATION_REPORTING_NEXT_CHAT_HANDOFF_20261213.md` (older priorities have been superseded).
3. Current numeric grading rubric/calibration, six teacher-calibrated examples 0–5, N definition, anonymized AI Request and Return contracts, revision approval rules, and exact current `Algebra1_FourWeek_Tool/app/fourweek_me_mastery.py`. **Do not confuse** the older G/Y/R calculator with the active 0–5/N calculator.
4. Read the entire LIVE Student Portfolio Visual Contract (including superseding post-v13 decisions): https://chatgpt.com/space/page_05349ad9e64c8191af409c5245797487 . Reconcile approved three-page report sections against current code. Read the current agreed workflow handoff page: https://chatgpt.com/space/page_feabc4d8f3f481918dc2bdfcec60e7f4 .
5. Inspect ACTUAL **installed** `Algebra1_FourWeek_Tool` sources, M&E private metadata and latest transaction logs via the connected Google Drive-for-Desktop GitHub mirror before implementation. Read current `memories/Tools/CURRICULUM_TRANSFER_CONTRACT.txt` and the real approved-root registry; no guesses about installations or package paths.
6. For legacy evidence analysis, privately inspect the **seven** old `algebra1-fourweek-me-approved/2` assessment metadata records and compare scan source hashes/fingerprints to the **three** approved numeric source records. Private student names, student IDs, scans, source maps, grades, PDFs and email contacts must never enter this repository documentation or any Curriculum Transfer ZIP.

**Authority:** current explicit teacher instructions > universal Philosophy/amendments > current Four-Week course policies > current approved M&E and Visual Contract > current installed code/records. Earlier handoffs are historical where superseded.

## 1. What the teacher has just asked

The immediately preceding user request was: *Make a handoff and a prompt for the next chat. Start the next chat by sharing thoughts on how to use the other six R/Y/G assessments; do not change anything yet.*

**Required behavior in next chat:** discuss tradeoffs, fidelity to the original scoring evidence, fairness, duplicates, historical chronology, and safeguards. No write to application, grades or student folders. Do not automatically map `R/Y/G` onto `0–5/N`. Even a well-intentioned backfill needs explicit teacher approval.

## 2. Verified current installed application / user-observed results

- The teacher's local-only Curriculum Transfer log for **Dec 13, 2026, 17:52:51 America/Detroit** reports successful, hash-verified installation of `Algebra1_FourWeek_Review_Refresh_Square_Cards_LG_Table_20261213_GITHUB_TRANSFER.zip`, replacing the Review/Refresh JS, CSS, progress report renderer and refresh tests. **This installer SUCCESS is verified**; a post-install visual inspection of this specific last fix has not yet been reported by the teacher. Do not claim that final screenshot QA was completed on their Mac.
- Before this last layout fix, teacher successfully ran a real **December 8 entire-assessment REFRESH** on Mac in private Documents TEST: the UI reported **71 annotated two-page PDFs and 71 three-page Progress Reports**, with no Google Drive student-folder writes. Teacher spot-checked approximately ten annotated PDFs and reported that they matched.
- All **three approved numeric Quick Checks** were PREPARED into private teacher staging: **December 8: 71 students / 568 numeric question scores; December 9: 69 / 552; December 10: 69 / 552**. Total 209 annotated student PDFs across three prepared assessments. December 8/9 PDFs were added with a private-data installer and original scanned page orientation corrections; December 10 was prepared through the working application. Do not restage or silently overwrite any historical evidence.
- UI now uses a contextual **Review and Refresh** left control pane with newest-first assessment chooser, student chooser/Previous/Next, score review, **one REFRESH** (Student or Assessment scope), **Open PDF** on left; right pane displays two frameless annotated original-paper pages. Eight question cards with 0–5/N and +/- controls are in a single compact **square** row at the top. Grade adjustments update preview immediately and autosave private **local drafts**; they become **teacher-approved scores only on deliberate REFRESH**. Verify current behavior before further changes.
- REFRESH regenerates annotated assessments from source evidence, commits teacher-approved numeric revisions, updates the existing numeric mastery calculation, and creates the approved compact **three-page Progress Portfolio PDF** with chapter charts and a two-column `LEARNING GOALS / LG / NOW / CHANGE` section and Recent Quick Checks on page 3. Current output destination is deliberately TEST ONLY: `~/Documents/Algebra1_Portfolio_Refresh_TEST/<student private folder>/assessments/` for annotated PDFs, and `Algebra1_Progress_Portfolio.pdf` **beside** `assessments/`. No real student Google Drive folders, permissions or email are changed by this test route.
- The latest fix removed the persistent full-width green REFRESH banner; compact result now appears in left controls. The report's LG NOW/CHANGE table must be checked visually after installing the final fix. Use real M&E evidence only; mockup percentages must never be treated as student data.
- The old **Teacher 0–5 Scoring Pilot** sidebar link and the temporary **TEST PREPARE — DEC 10** button were removed without removing their underlying historical private data.

## 3. Agreed workflow — do not reopen finished stages

1. **Quick Check Builder:** teacher chooses the current Learning Goal. On the FIRST Quick Check for that LG: Q1 Level 1 of chosen LG, Q2 Level 2 of chosen LG, Q3–Q4 most-needed prior LGs, Q5–Q8 truly random prior LGs. On LATER Quick Checks of that LG: Q1–Q4 most needy, Q5–Q8 random prior LGs. Existing adaptive difficulty and eligibility rules apply to each chosen question. This selection was implemented; no further change authorized in the next discussion.
2. **Scan Evidence -> self-contained AI Request ZIP -> ChatGPT grading -> Return ZIP:** teacher explicitly selects the printed saved Quick Check and confirms source. Unused automatic OCR/sample-page identification was removed. Original two-sided scanned papers, frozen personalized questions/answer keys, source hashes and return contract must be preserved. This stage is approved; do not rework it.
3. **ZIP Return and Prepare:** upload verified numeric AI Return; store complete original ZIP privately and current numeric M&E, recompute current mastery; normal PREPARE starts a managed-Python separate-process annotation job and saves student PDFs to teacher-private `Mastery_Evidence/prepared/` by assessment/revision. Teacher confirmed 69 Dec10 PDFs prepared successfully; student folders untouched at PREPARE.
4. **Review and Refresh:** teacher can adjust 0–5/N via +/-; local drafts are persistent but not teacher-approved until REFRESH. One deliberate REFRESH can process student or entire assessment, regenerate the original-paper annotated PDF and three-page Progress Portfolio, then save under the **Documents TEST** student-specific folders for inspection. No automatic email. Future switch to existing private Google Drive-synced student folders requires a separately approved/tested publishing step and unchanged permissions.
5. **Remaining test order after legacy decision:** Review and Refresh/report QA -> **Current Mastery** -> **Weekly Portfolio Grid & Checklists** -> **Student Handouts** -> **Email Progress Reports** (whole-class message, optional individual message, report link, exact Learning Goals table, Practice Builder link; teacher preview and manual send only). Only AFTER email is complete, use **December 11** as the first complete scan-to-email end-to-end test. Do not regrade Dec11 prematurely.

## 4. Current mastery math — code-level verified facts

`Algebra1_FourWeek_Tool/app/fourweek_me_mastery.py` was read directly Dec 13. The current `calculate_numeric(...)` does the following:

- Accepts **only** `algebra1-fourweek-me-teacher-approved-numeric/1` records with `TEACHER_APPROVED_NUMERIC...` eligibility; older `algebra1-fourweek-me-approved/2` R/Y/G records are **intentionally excluded**.
- For each student and **each individual Learning Goal**, collects approved 0–5 scored question items in chronology. A numeric score of 0 **counts**; `N` does not. Roster and registered Learning Goals filter inputs. Duplicate exact question identities are not counted twice. A new approval revision replaces the previous one; it is not another assessment.
- Uses the **last 8 scored questions per LG**, not the eight questions total on one QC. The first numerical percentage appears at **8 scored items** (`Initial`). **Three distinct approved assessment sources** plus at least eight scored items are needed for status `Scored`; otherwise the status is `Too Soon` when under eight. Multiplication to percentage is score ×20. Do not change this rule while debating legacy evidence.
- The old `calculate(...)` path still exists separately for compatibility: G=100, Y=60, R=0 for its own historical rolling calculations, with the same 8-item / 3-source gates. That mapping is **NOT** an approved mapping of R/Y/G into the current 0–5/N evidence; mixing calculators would silently change grades.
- Earlier aggregate review of the three numeric QCs found maximum per-student scored counts of **7 for LG 3.1**, **6 for LG 3.2**, **6 for LG 3.3**, **6 for LG 4a.1**; no learner had enough for the eight-item initial percentage for these goals at that snapshot. Recompute from live private records before citing as current; teacher drafts/refreshes could advance records.
- Remember the teacher's settled process-based 0–5/N rubric: 5 can allow minor arithmetic error if targeted method is demonstrated; 0 denotes no relevant targeted understanding; `N` is reserved for **blank/missing** responses, not automatically for difficult-to-read attempted work. Teacher's final correction governs. No automatic AI rejudgment on historical data.

**Why teacher noticed Too Soon:** the student Portfolio NOW/CHANGE report is sourced from `calculate_numeric`, not the separate older G/Y/R record path. Three numeric QC dates do not necessarily provide eight scored questions for any one LG.

## 5. Historical R/Y/G inventory — SIX distinct, plus ONE duplicate

Private source metadata were inspected from the current mirror, December 13. Seven legacy `TEACHER_APPROVED` files exist, but one shares the **exact original source scan** with the numeric-approved December 8 assessment. It is an older R/Y/G representation of the SAME evidence, **not a seventh independent Quick Check**. Never double count it.

The SIX distinct historical assessments have these teacher-neutral **scan-file date tags** and broad curricula; these tags are NOT verified class-assessment dates, because the old approved records often retain a blank `source.date`. The `catalog slots` include printed alternatives/parts; they are NOT a count of independent mastery events:

| Scan filename date tag | Catalog slots | Registered learning goal coverage |
|---|---:|---|
| 2026-11-13 | 5 (one alternative fourth item) | LG 3.1, 4a.1, 4a.2 |
| 2026-11-20 | 7 | LG 3.1, 3.2 |
| 2026-12-01 | 2 | LG 3.2, 3.3 |
| 2026-12-02 | 5 | LG 3.1, 3.2, 3.3 |
| 2026-12-03 | 5 | LG 3.2, 3.3 |
| 2026-12-04 | 8 (some multipart IDs) | LG 3.1, 3.2, 3.3, 4a.2 |

**Preserve:** original teacher-approved G/Y/R values and null/unresolved ratings, student source-paper/scan lineage, original printed problems and HTML, original feedback/AI transcriptions where present, precise question-to-LG map, original approval history and dates. Some historic records contain null ratings and human-review flags; never interpret null as numeric 0 or automatic N. Original scan date is not necessarily classroom assignment date. Different number of questions and multiple parts make one-for-one conversion unsafe.

**Historical policy caution:** the November 23 Portfolio Grading Philosophy discussed one **Learning Goal judgment per QC** from all its questions/parts for G/Y/R-style weekly evidence. The newer active numeric engine currently tracks each approved numeric question for its own last-eight window. How to represent historical multipart evidence in the active numeric rollup is part of the teacher discussion, not an implementation decision already made.

## 6. Discussion menu — OPTIONS ONLY, none approved

The first successor-chat response should compare options and tradeoffs in plain language, rather than implement one:

**A. Keep R/Y/G as a separate historical layer.** Safest and preserves meaning. Show early progress/history without pretending old colors are exact 0–5 scores. Numeric `Too Soon` may persist until further QCs.

**B. Teacher-reviewed shadow/context layer.** Use earlier assessments to inform a separate qualitative trajectory or teacher-facing context, while leaving the official numeric threshold and grade unchanged. Avoid confusing the qualitative label with a graded percentage.

**C. Retrospective 0–5/N grading from ORIGINAL student work.** Most faithful way to allow those six to count in the new numeric system *if the teacher wants that*, using exact printed personalized papers/scans and current rubric, with teacher calibration, review, original G/Y/R retained, and an explicit anti-duplication bridge. Material work, privacy and source risks, incomplete/missing scans, ambiguous dates and differing multipart conventions must be audited first. No automatic conversion; teacher approval must be final.

**D. Explicit teacher-approved category bridge.** A hypothetical R/Y/G-to-numeric mapping could be quicker but **loses process-level distinctions** (a Y could mean very different things); old G/Y/R historical legacy `G=100,Y=60,R=0` is not a sound 0–5 scoring rubric by itself. Treat this as a *proposal to evaluate*, NEVER a default.

**E. Hybrid.** Preserve legacy as context and selectively re-evaluate some old original work numerically where learning goals currently lack enough evidence, ensuring students are treated equitably and the six source events are not counted twice. Need to decide whether selection should be entire class, all applicable LGs, or individual targeted cases, and whether a cherry-picking risk is acceptable.

Before choosing: establish pedagogical goal (historical display versus contribute to current grade), how to handle blank/null/unreadable, whether each old assessed LG counts as one source event regardless of parts, how to handle different task difficulty, how to date undated assessments, and how to validate conversion impact. **Ask for teacher direction and stop there.**

## 7. Absolute preservation / publication safeguards

- Do **NOT** modify teacher-approved legacy ratings, current approved numeric scores, M&E mastery math, adaptive QC selection, source maps, stored scans, revisions, bank content, roster identities or private Google Drive sharing because of this documentation request.
- Do **NOT** silently turn Red into zero, Yellow into 2/3, Green into 4/5, null into N, or a multipart item into multiple independent QCs. This is a new grading policy; teacher must decide.
- Check for exact scan SHA/source identity collisions before backfill; especially the duplicate December 8 record. Preserve older original approvals and create an auditable parallel linkage if retrospective regrading is later approved.
- Student folder permissions (students, parents/guardians, authorized special education) are already configured and approved. No reconnection/resharing. No cloud/student folder publication in this discussion.
- No GitHub writes, branches, commits, pushes or pulls. The teacher handles GitHub Desktop. All future repository changes: one verified `curriculum_transfer/3` GitHub Transfer ZIP only, link it at the very top and bottom. Student-specific artifacts, scores and scans must never be included in the transfer.
- Do not send emails or schedule anything. Teacher deliberately previews and approves outgoing communications.

## 8. Exact current test and future workflow order

1. **NOW: discussion only** about the six distinct legacy R/Y/G assessments; present options, preferably with fairness/reliability tradeoffs, recommend a deliberative choice but do not change policy or execute.
2. After decision is explicitly approved, implement only its bounded scope using current installed source/mirror and private controlled synthetic QA; request teacher spot-check of any historical rescoring before it could affect published grade/report.
3. Inspect final **square grade-card** and page-3 **LG/NOW/CHANGE** report fix on teacher's Mac (last transfer installed but no post-fix screenshot yet). Keep REFRESH output in Documents TEST until publication is separately approved.
4. Test **Current Mastery**, then **Weekly Portfolio Grid & Checklists**, **Student Handouts**, and **Email Progress Reports** in that order; do not invent missing report/links. Weekly email order is whole-class message -> optional personal note -> private Report link -> exact LG/NOW/CHANGE two-column table -> Practice Builder link; explicit review/test-send and final-send controls.
5. Only after email is working: use **December 11** as the first full new end-to-end test with real personalized QC -> scan -> AI Request/Return -> PREPARE -> Review/Refresh -> reports -> controlled email. Do not send any actual student messages without teacher approval.

## 9. Important exact references and supersession

- Live Portfolio Visual Contract: https://chatgpt.com/space/page_05349ad9e64c8191af409c5245797487
- Live M&E agreed-workflow handoff: https://chatgpt.com/space/page_feabc4d8f3f481918dc2bdfcec60e7f4
- `maps_memories/standards/algebra1_fourweek/ALGEBRA1_FOURWEEK_ME_RELIABILITY_ANNOTATION_REPORTING_NEXT_CHAT_HANDOFF_20261213.md` — older comprehensive source list and M&E plan; newer Dec 13 user choices here supersede its stale priorities.
- `maps_memories/standards/algebra1_fourweek/ALGEBRA1_FOURWEEK_CH4A1_COMPLETE_HANDOFF_MASTER_TASKS_20261209.md` — full 16-workstream master task ledger; preserve incomplete items.
- `maps_memories/standards/algebra1_fourweek/ALGEBRA1_FOURWEEK_BANKS_ME_PORTFOLIO_MASTER_HANDOFF_20261212.md` — broader bank, M&E, Portfolio priorities.
- `memories/Tools/CURRICULUM_TRANSFER_CONTRACT.txt` — CURRENT schema `curriculum_transfer/3`, root `memories`, `maps_memories/...` relative path. For code, read approved roots and current SHA at job start.
- `Algebra1_FourWeek_Tool/app/fourweek_me_mastery.py`: active numeric-only `calculate_numeric(...)` and separate legacy `calculate(...)`. Reverify current SHA before any implementation.
- Current local-only installer SUCCESS log (Dec 13 17:52:51): `Algebra1_FourWeek_Review_Refresh_Square_Cards_LG_Table_20261213_GITHUB_TRANSFER.zip` installed. Do not present older transfer status as latest.

**Never mistake a prior design mockup, previous assistant answer, imported private history, or a staged PDF as authority to change active grading. The NEXT CHAT FIRST RESPONSE IS DISCUSSION, NOT EXECUTION.**

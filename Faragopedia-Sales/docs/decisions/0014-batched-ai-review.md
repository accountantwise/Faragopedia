# ADR-0014: Batched, incremental AI review (batch shape and cost limits)

> **Status:** Proposed (roadmap 12 part 3)
> **Date:** 2026-12-01
> **Decided by:** Nick + Claude

## Context

The one-request AI lint sends the whole wiki to the model. The live wiki is
about 3,400 pages and roughly 900k tokens, while the lint model (Claude Haiku 4.5
on OpenRouter) reads 200k, so the AI lint has never completed on it. Part 1 moved
everything that doesn't need AI into code checks. What remains for AI is reading
**related** pages together: contradictions, and facts one page has that a
related page lacks or states differently.

Measured on the live wiki (read-only, 2026-12-01):

| Section | Pages | Tokens (≈ chars / 4) | Average page |
|---|---|---|---|
| contacts | 2,675 | 486k | 181 |
| callsheets | 235 | 248k | 1,056 |
| companies | 431 | 169k | 392 |
| industries, outreach | 22 | 3k | — |

- If batches were built only around companies, 1,266 contacts would never be
  reviewed: freelancers are linked only from callsheets.
- A few pages link to almost everything: Farago Projects (225 callsheets),
  Streeters (73), Art Partner (54). Putting their whole neighbourhood in one
  request would be 40k to 250k tokens.

## Decision

### Batch shape (`agent/review_batches.py`)

- **One batch per anchor page.** An anchor is any page outside the people
  sections (contacts): a company, a callsheet, an industry and so on.
- **What goes in a batch:**
  - the anchor page itself, in full;
  - the people it links to, or that link to it, in full;
  - other related pages (companies, callsheets) as **summaries**: their
    frontmatter plus the first 600 characters, at most 20 of them.
- **The model is told summaries are cut short,** so it never reports something
  as "missing" from one.
- **Big batches are split.** A batch is capped at `REVIEW_BATCH_TOKENS`
  (default 12k). A larger neighbourhood continues in `anchor#2`, `#3` and so on.
  Each part repeats the anchor as a summary.
- **People no anchor links to** go into batches of their own, per section, up
  to the cap.
- **The result:** every page is reviewed in at least one batch. Contacts are
  read beside the callsheets and companies they're linked to, which is where
  contradictions show up.

### Incremental by default

- **Fingerprints.** Each batch has a fingerprint, a hash of the paths and text
  of every page it contains. `review/state.json` in the workspace (outside
  `wiki/`, so it survives a snapshot restore) records the fingerprint from the
  last time each batch was reviewed.
- **"Review changes"** sends only the batches whose fingerprint differs. That
  covers ingests, hand edits, lint fixes, archives and restores, with nothing
  extra to keep in sync. This replaces the roadmap's original plan to use
  `.page-metadata.json` `changed_at`, which misses snapshot restores and edits
  made outside the app.
- **An edit never changes other pages.** It only makes the batches around it
  due for the next review.
- **"Full review"** sends every batch, and you confirm it first with a cost
  estimate.

### Running

- **One review at a time per workspace,** run as a background task with 4
  batches at once (`REVIEW_CONCURRENCY`).
- **Progress is saved after every batch** to `review/job.json`, so a restart
  loses at most the batches that were in flight. A review stopped by a restart
  is shown as **paused**, and you resume it yourself: the app never starts
  spending money on its own after a restart.
- **Findings are kept per batch** in `review/findings.json`. When a batch is
  reviewed again, its old findings are replaced. There is no 30-finding cap.
  You can dismiss a finding, and a finding you fix is removed.
- **Each request uses its own short instruction** (about 400 tokens) rather than
  the ingest system prompt (SCHEMA.md and the company profile), which would
  otherwise be repeated in every batch.
- **Each batch reports only problems that involve its anchor page;** the other
  pages are there to compare against. Without this rule, a page linked from
  many others came back once for every batch it appeared in (27 times on the
  local test wiki).
- **What the model is told to skip:** broken links, orphans, field formats and
  duplicates (the code checks cover those), and anything about under-18s
  (ADR 0011). It returns at most 8 findings per batch, and none is a valid
  answer.

### Cost limits

- **Per run:** `REVIEW_MAX_TOKENS` (default 10,000,000, counting input and output
  tokens as the provider reports them). When a run reaches it, the review
  pauses with a note. A full pass fits under it with room to spare.
- **Per batch:** `REVIEW_BATCH_TOKENS` (default 12,000), so no single request
  can be large.
- **Five failed batches in a row** (a bad key, or no credit) stop the run with
  the error instead of failing all ~990 batches.
- **Estimates:** the Lint view shows the batch count, estimated tokens and an
  estimated price before you start. Prices come from a small built-in table
  (OpenRouter list prices on 2026-12-01). They can be overridden with
  `REVIEW_PRICE_IN_PER_M` and `REVIEW_PRICE_OUT_PER_M`. An unknown model shows
  tokens only.

| Model (OpenRouter, 2026-12-01) | Input $/M | Output $/M | Full pass (est.) |
|---|---|---|---|
| anthropic/claude-haiku-4.5 (live `LINT_AI_MODEL`) | 1.00 | 5.00 | ≈ $9 |
| google/gemini-3.5-flash-lite (live `AI_MODEL`) | 0.30 | 2.50 | ≈ $3 |
| google/gemini-2.5-flash-lite | 0.10 | 0.40 | ≈ $0.85 |

These figures come from the live wiki (read-only, 2026-12-01):
- **Token counts are calibrated against what OpenRouter actually billed.** I
  sent 12 sample batches (5 company, 5 callsheet, 1 industry, 1 loose) to
  Haiku 4.5, at a total cost of $0.21 over two runs.
  - Estimating at the usual 4 characters per token gave 51k tokens for the
    sample; the provider counted 82k.
  - Names, tables and markdown make this wiki about 2.5 characters per token,
    plus about 1,000 tokens per request for the instructions and output
    schema.
  - The estimate now uses those figures and lands within 3% of what was billed
    (11,424 estimated against 11,448 billed for the largest sample batch).
- **Replies average about 500 tokens.**
- **With that calibration and the 12k cap, a full pass is 988 batches and about
  6.3M input tokens.** Building the batches takes about 4 s. Contacts appear in
  several batches, and callsheets with long crew lists split into parts.
- **Every one of the 3,363 pages is sent in full in at least one batch.**
- **Run time:** 4 requests at a time at about 10 s each comes to roughly 40
  minutes for a full pass.

After a typical backfill batch that touches a few dozen pages, "Review changes"
costs a few cents.

### What the sample found (quality)

**Real problems, which are why this exists:**
- a contact whose company differs between their page and a callsheet;
- a contact whose title for one job differs from the callsheet for that job;
- a `job_title` field set to "CLIENT";
- duplicated history entries on contact pages;
- two contacts who share a phone number;
- "Jennifer" and "Jenny" Mitschke as two contacts on the same job.

**Noise:** Haiku sometimes reports things the prompt rules out:
- the `source` field;
- empty sections;
- "X is typically …" judgement calls;
- "no page was provided".

A small pattern filter in code (`REVIEW_NOISE`) drops these. It removed 6 of 32
findings in the sample, and none of them were real problems.

**Still reported:** someone's role changing between different jobs, which is
normal. Those are dismissed from the Lint view. If dismissing becomes a chore,
the options are a stronger model for `LINT_AI_MODEL`, or giving the review its
own model setting.

## Consequences

- AI review works at any wiki size, and the cost grows with what changed, not
  with the size of the wiki.
- The one-request `/lint` endpoint stays for API compatibility. The Lint view
  now offers "Run checks" and the batched AI review instead.
- **Not covered:** contradictions between pages that share no link, such as
  two unlinked pages for the same person. The duplicate check covers the usual
  case.
- **Follow-up:** run "Review changes" on a schedule, for example nightly. This
  is left off until the first full pass has been reviewed.

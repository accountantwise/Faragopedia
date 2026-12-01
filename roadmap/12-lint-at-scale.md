# 12 — Lint That Works at Any Wiki Size

| Field | Value |
| --- | --- |
| Priority | **P1**. Without it the wiki slowly fills with broken links and duplicates that nobody can see |
| Effort | S for part 1 (code checks); S for part 1b (archive cleans its links); M for part 2 (small-edit fixes); M for part 3 (batched, incremental AI review) |
| Dependencies | None. Part 3 reuses the page metadata from roadmap 11 part A (`changed_at`) and the operation toasts |
| Repo | `Faragopedia-Sales` |
| Branches touched | `feature/lint-code-checks` (part 1), then one branch per part |
| Review status | **DONE.** Added 2026-11-30 after a manual cleanup of the live wiki. Part 1 shipped 2026-11-30 (PR #71). Part 1b shipped 2026-12-01 (PR #72). Part 2 shipped 2026-12-01 (PR #73). Part 3 shipped 2026-12-01 (PR #74, ADR 0014); the first full review on prod has not been run yet. Code anchors checked against `main` at `fbe0e0e`. |

## Goal

Lint must run over the **whole** wiki, whatever its size, on the same OpenRouter setup we already use, and stay cheap enough to run routinely. Otherwise the wiki drifts out of maintenance: broken links, orphan pages and duplicates pile up after every ingest, backfill batch and archive.

## Verified current state

- **The AI lint cannot run on the live wiki.** `WikiManager.lint()` sends every page in one request (`LINT_HUMAN_TEMPLATE`). The live wiki is ~3,400 pages and ~3.6 MB of text (contacts 1.9 MB, callsheets 1.0 MB, companies 0.7 MB), roughly 1M tokens. The lint model (`LINT_AI_MODEL`, Claude Haiku 4.5) reads 200k. `log.md` has no completed lint. The size grows with every backfill batch.
- **Even if it fit,** the prompt caps findings at 30, so a large wiki would be cut off.
- **The fixer rewrites whole pages** (`FIX_HUMAN_TEMPLATE`, "produce the full updated or new page content"). On a long page that risks losing content to fix one line.
- **Rename and move already rewrite links** (`_rewrite_wikilinks_specific`). **Archive does not** (`archive_page` only moves the file), so links to archived pages go dead. On 2026-11-30 archiving the last two event pages left 16 dead `[[events/…]]` links on 12 pages, cleaned up by hand.
- **The deterministic data rules (`agent/data_lint.py`) already run first** and are never sent to the fixer. They cover the callsheet-import incident shapes and children (ADR 0011), plus links to missing contacts/companies only.

Of the four things the AI lint asks for, most never needed AI:

| Check | Needs AI? | Done by |
|---|---|---|
| Orphan pages | No | Code: link graph |
| Entities mentioned without a page | Mostly no | Code: broken links, links missing their folder |
| Contradictions between pages | **Yes** | AI, on related pages only (part 3) |
| Data gaps | Partly | Code for empty/invalid fields; AI for judgement calls |

## Design

### Part 1. Code checks over the whole wiki (no AI, seconds)

`agent/wiki_checks.py`, run with `data_lint` by `WikiManager.run_checks()` and `POST /api/lint/checks`:

- **broken_link** (error): every `[[link]]` form (alias, heading, `.md`) in every section. A link with no folder that matches exactly one page is reported with the page it probably means.
- **orphan** (suggestion): pages nothing else links to (`index.md`, `log.md` and `_meta/` don't count).
- **frontmatter** (error/warning): frontmatter that does not parse; a `required` field from the section's `_type.yaml` that is empty.
- **field_values** (warning): values that don't match the section's `_type.yaml` (enum, integer, date, list), **one finding per field** with counts, the commonest values and examples, so a schema that's out of step with the data doesn't produce thousands of rows.
- **duplicate** (warning): pages in a section whose names match, nearly match, or (people only) where one name extends the other ("Maite Martinez" / "Maite Martinez Linero"). Callsheet-like sections are skipped because they repeat client names by design.
- **last_job_date** (warning, Farago): a company whose `last_job_date` is older than a callsheet it appears on.

All of these are `source: "rule"` and are fixed by hand. The fixer refuses them. `lint()` runs them first, then the AI review **only if the wiki fits** (`LINT_MAX_TOKENS`, default 150k estimated tokens). Otherwise it returns the checks with a note saying why, instead of making a request that can only fail.

The Lint view leads with **Run checks** and groups findings by check (collapsible, ten shown then "Show all"). Page names and links in a finding open the page.

First run on the live wiki (read-only, 2026-11-30): 39 findings in ~4 s. 5 callsheet/contact pages whose frontmatter doesn't parse (unquoted `:`, a leading `&` or quote: a callsheet-render bug), 9 orphans, 21 likely duplicates (mostly double surnames, e.g. "Laura Novo" / "Laura Novo Porca"), and 4 field mismatches (e.g. contacts' `source` enum doesn't include "Farago callsheet job N", used on 2,666 pages).

### Part 1b. Archiving cleans up its links (no AI)

- The archive confirmation lists the pages that link to the page (`get_backlinks`), with **Unlink** (default: each link becomes plain text, the sentence stays) or **Archive only**.
- Bulk archive shows one summary dialog.
- The archive keeps a note of which pages were unlinked, so **restore** can offer to put the links back.
- Removing whole lines stays a human choice: what's right for an event line is wrong elsewhere.

### Part 2. Fixes as small edits

The fixer returns edit operations, not whole pages (`agent/fix_edits.py`):

| Op | Does | Refused when |
|---|---|---|
| `set_field` | sets one frontmatter field; only that field's lines change | the fields don't parse, or the result wouldn't |
| `replace_text` | replaces an exact snippet | the snippet isn't there, or appears more than once |
| `retarget_link` | points every link to one page at another, heading and alias kept | no such link, or the new target doesn't exist |
| `remove_link` | turns every link to one page into plain text (alias, else the page name) | no such link |
| `create_page` | writes a new page | the page exists, or the section doesn't |

- **Plan, review, apply.** `POST /lint/fix/plan` (AI findings) or `/lint/fix/preview` (a check's quick fix) returns each edit with a diff and writes nothing. The Lint view shows them in a review dialog; you untick any you don't want. `POST /lint/fix/apply` takes a snapshot, then re-runs the edits under the write lock: one whose text changed since the preview is skipped with the reason, never forced.
- **The AI fixer reads only what it needs.** The whole wiki when it fits `LINT_MAX_TOKENS`, otherwise the pages the findings name plus the list of page paths (so links can be checked).
- **Quick fixes from the checks** (no AI): a folder-less link → `retarget_link`; links to missing pages → `remove_link` ("Make plain text"); `last_job_date` behind → `set_field`. One button per finding, and "Review all N fixes" per group.
- Rule findings still never go to the AI fixer.

### Part 3. Batched, incremental AI review

**Built as ADR 0014** (`agent/review_batches.py`, `agent/review_job.py`, the AI review panel in the Lint view). Measured on the live wiki: 988 batches, about 6.3M input tokens for a full pass (≈ $9 on Haiku 4.5, ≈ $3 on Gemini 3.5 Flash-Lite); after that, "Review changes" sends only batches whose pages changed. What changed from the plan below: changes are detected by a fingerprint of each batch's content, not `changed_at`; batches are built around callsheets too, because 1,266 contacts are linked only from callsheets.

The original plan:

- **Batches of related pages:** a company page, its contacts and short versions of its callsheets; a few thousand tokens each, about 430 batches for a full pass.
- **Incremental by default:** only batches with a page changed since the last review (`.page-metadata.json` `changed_at`), plus pages edited by hand. Edits queue their neighbourhood for the next review instead of changing other pages themselves.
- **Full pass** on demand. The estimate is a few dollars on Haiku 4.5 and well under one on a Flash-Lite model; measure on the first run.
- Runs in the background with an operation toast, resumes after a restart, and writes a report file, so there is no 30-finding cap and results can be browsed by section.

### Ruled out

- **One huge-context model:** the wiki is already near 1M tokens and growing; quality also drops over very long inputs.
- **Random sampling:** misses things, and you can't tell what was checked.
- **Embeddings/vector search for duplicates:** a new service to run; name matching in code covers most of it. Revisit with roadmap 09.

## Implementation plan

1. **Part 1** (done, PR #71): `wiki_checks.py` + tests; `run_checks()`, `/lint/checks`, the `LINT_MAX_TOKENS` guard; `check`/`source` on `LintFinding`; the link rule moves out of `data_lint`; Lint view grouped by check. (*S*)
2. **Part 1b** (done, PR #72): backlinks in the archive dialog, Unlink/Archive only, restore offers to relink. (*S*)
3. **Part 2** (done, PR #73): edit-operation fixer and one-click fixes. (*M*)
4. **Part 3** (done, PR #74, ADR 0014): batching, incremental queue, background job, report file. (*M*)

Fix the callsheet-render quoting bug (part 1's frontmatter findings) in the migration repo when the next backfill batch runs.

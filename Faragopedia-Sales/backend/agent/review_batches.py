"""Splits the wiki into small batches of related pages for the AI review (roadmap 12
part 3, ADR 0014). No LLM here: pure file reading and arithmetic.

A batch is built around an **anchor** (any page outside the people sections: a company,
a callsheet, an industry, ...) and holds:

- the anchor in full,
- the people linked to or from it, in full,
- other related pages as short summaries (frontmatter + the first part of the body),
  at most MAX_SUMMARIES.

A neighbourhood bigger than the token budget continues in `anchor#2`, `#3`, ... (each
repeats the anchor as a summary). People no anchor links to are grouped per section.

Every batch has a fingerprint (hash of what it contains), so the review can send only
the batches whose pages changed since they were last reviewed.
"""
from __future__ import annotations

import hashlib
import os
import re
from collections import defaultdict

from agent.wiki_checks import PERSON_SECTIONS, WIKILINK, _load, _schemas

BATCH_TOKENS = int(os.getenv("REVIEW_BATCH_TOKENS", "12000"))
PROMPT_TOKENS = 1000         # instructions, output schema and page headers, per request (measured)
SUMMARY_CHARS = 600          # body characters kept in a summary
MAX_SUMMARIES = 20           # summaries per batch: a hub's other links are reviewed elsewhere
OUTPUT_TOKENS = 500          # reply size, for cost estimates only (measured: ~540)
FRONTMATTER = re.compile(r"^---\n.*?\n---\n?", re.S)


def tokens(text: str) -> int:
    # Measured on the live wiki: names, tables and markdown make ~2.5 characters a token,
    # not the usual 4 (12 batches: chars/4 estimated 51k, the provider counted 82k).
    return int(len(text) / 2.5) + 1


def summary(text: str) -> str:
    """Frontmatter plus the start of the body."""
    m = FRONTMATTER.match(text)
    head, body = (m.group(0), text[m.end():]) if m else ("", text)
    body = body.strip()
    if len(body) > SUMMARY_CHARS:
        body = body[:SUMMARY_CHARS].rsplit(" ", 1)[0] + " …"
    return f"{head}{body}\n"


def _fingerprint(parts: list[tuple[str, str, str]]) -> str:
    h = hashlib.sha1()
    for ref, mode, text in parts:
        h.update(f"{ref}\0{mode}\0{text}\0".encode("utf-8"))
    return h.hexdigest()


def build_batches(wiki_dir: str, budget: int | None = None) -> list[dict]:
    """[{id, anchor, pages: [(ref, 'full'|'summary', text)], tokens, fingerprint}]."""
    budget = budget or BATCH_TOKENS
    pages = _load(wiki_dir)
    schemas = _schemas(wiki_dir)

    def folder(ref):
        return ref.split("/", 1)[0] if "/" in ref else ""

    def is_person(ref):
        f = folder(ref)
        return f in PERSON_SECTIONS or str((schemas.get(f) or {}).get("singular", "")).lower() in PERSON_SECTIONS

    neighbours: dict[str, set] = defaultdict(set)
    for ref, (text, _fm) in pages.items():
        for raw in WIKILINK.findall(text):
            t = raw.strip().removesuffix(".md")
            if t in pages and t != ref:
                neighbours[ref].add(t)
                neighbours[t].add(ref)

    batches: list[dict] = []

    def emit(bid, anchor, parts):
        batches.append({
            "id": bid, "anchor": anchor,
            "pages": [(r, m, t) for r, m, t in parts],
            "tokens": PROMPT_TOKENS + sum(tokens(t) for _r, _m, t in parts),
            "fingerprint": _fingerprint(parts),
        })

    covered: set[str] = set()
    for anchor in sorted(r for r in pages if not is_person(r)):
        text = pages[anchor][0]
        people = sorted(n for n in neighbours[anchor] if is_person(n))
        others = sorted(n for n in neighbours[anchor] if not is_person(n))[:MAX_SUMMARIES]
        queue = [(r, "full", pages[r][0]) for r in people] + [(r, "summary", summary(pages[r][0])) for r in others]
        head = [(anchor, "full", text)]
        part, n = list(head), 1
        used = PROMPT_TOKENS + tokens(text)
        for item in queue:
            cost = tokens(item[2])
            if used + cost > budget and len(part) > 1:
                emit(anchor if n == 1 else f"{anchor}#{n}", anchor, part)
                n += 1
                part = [(anchor, "summary", summary(text))]
                used = PROMPT_TOKENS + tokens(part[0][2])
            part.append(item)
            used += cost
        emit(anchor if n == 1 else f"{anchor}#{n}", anchor, part)
        covered.add(anchor)
        covered.update(people)

    # People that no anchor links to: reviewed together per section.
    loose = defaultdict(list)
    for ref in sorted(pages):
        if ref not in covered:
            loose[folder(ref) or "(top)"].append(ref)
    for section, refs in loose.items():
        part, used, n = [], PROMPT_TOKENS, 1
        for ref in refs:
            cost = tokens(pages[ref][0])
            if part and used + cost > budget:
                emit(f"loose:{section}#{n}", None, part)
                n += 1
                part, used = [], PROMPT_TOKENS
            part.append((ref, "full", pages[ref][0]))
            used += cost
        if part:
            emit(f"loose:{section}#{n}", None, part)
    return batches


def render(batch: dict) -> str:
    out = []
    for ref, mode, text in batch["pages"]:
        label = "" if mode == "full" else " (summary: cut short)"
        out.append(f"=== {ref}.md{label} ===\n{text.rstrip()}\n")
    return "\n".join(out)


def describe(batch: dict) -> str:
    """One line telling the model how the pages are related."""
    if batch["anchor"]:
        return (f"The page under review is the first one, {batch['anchor']}.md. The other "
                f"{len(batch['pages']) - 1} page(s) are linked to or from it and are here to compare "
                f"against: report only problems that involve {batch['anchor']}.md (each of the other "
                "pages gets its own review).")
    return "Pages from one section that nothing else links to. Report problems between any of them."

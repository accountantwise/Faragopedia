"""Whole-wiki checks done in code (roadmap 12, part 1). No LLM, no size limit.

Runs in seconds on any wiki and finds the structural problems that do not need an LLM:

- broken_link    a [[wikilink]] whose target page does not exist (incl. links missing
                 their folder, with the page they probably meant)
- orphan         a page nothing else links to
- frontmatter    frontmatter that does not parse, or a required field that is empty
- field_values   values that do not match the section's _type.yaml (enum, integer, date,
                 list), reported once per field with counts, not once per page
- duplicate      two pages in a section that look like the same thing
- last_job_date  (Farago) a company whose last_job_date is older than a callsheet it is on

Each finding is a dict shaped like WikiManager.LintFinding plus `check` (the id above)
and `source="rule"`. Rule findings never go to the AI fixer. Where the right fix is clear,
a finding carries it as `edits` (agent/fix_edits.py ops) with a button label in
`quick_fix`; the person previews and applies it (roadmap 12 part 2).
"""
from __future__ import annotations

import datetime
import difflib
import os
import re
import unicodedata
from collections import Counter, defaultdict

import yaml

WIKILINK = re.compile(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]")
FRONTMATTER = re.compile(r"^---\n(.*?)\n---", re.S)
SKIP_PAGES = {"index", "log"}
EXAMPLES = 5  # example pages listed in an aggregated finding
# Sections whose pages repeat a name by design (one callsheet per job for the same client).
NO_DUPLICATE_CHECK = {"callsheets", "jobs", "meetings", "events", "outreach"}
# Sections of people: "Laura Novo" and "Laura Novo Porca" are likely one person, whereas
# "Harper's Bazaar" and "Harper's Bazaar AU" are two companies.
PERSON_SECTIONS = {"contacts", "people", "person", "contact"}


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9 ]", "", s.replace("&", "and").replace("-", " ")).strip()


def _finding(check, severity, page, description, fix, quick_fix="", edits=()):
    return {"check": check, "source": "rule", "severity": severity, "page": page,
            "description": description, "fix_confidence": "needs_source", "fix_description": fix,
            "quick_fix": quick_fix, "edits": list(edits)}


def _load(wiki_dir: str):
    """{ref: (text, frontmatter|None)} for every page, ref = path without .md.
    frontmatter is None when the block exists but does not parse, {} when absent."""
    pages = {}
    for root, _dirs, files in os.walk(wiki_dir):
        for fn in files:
            if not fn.endswith(".md") or fn.startswith("_"):
                continue
            rel = os.path.relpath(os.path.join(root, fn), wiki_dir).replace(os.sep, "/")[:-3]
            if rel in SKIP_PAGES or rel.startswith("_meta/"):
                continue
            with open(os.path.join(root, fn), encoding="utf-8") as fh:
                text = fh.read()
            fm: dict | None = {}
            m = FRONTMATTER.match(text)
            if m:
                try:
                    loaded = yaml.safe_load(m.group(1))
                    fm = loaded if isinstance(loaded, dict) else None
                except yaml.YAMLError:
                    fm = None
            pages[rel] = (text, fm)
    return pages


def _schemas(wiki_dir: str) -> dict[str, dict]:
    out = {}
    for folder in sorted(os.listdir(wiki_dir)):
        p = os.path.join(wiki_dir, folder, "_type.yaml")
        if os.path.isfile(p):
            try:
                with open(p, encoding="utf-8") as fh:
                    out[folder] = yaml.safe_load(fh) or {}
            except yaml.YAMLError:
                out[folder] = {}
    return out


def _empty(v) -> bool:
    return v is None or (isinstance(v, str) and not v.strip()) or (isinstance(v, (list, dict)) and not v)


def _is_date(v) -> bool:
    if isinstance(v, (datetime.date, datetime.datetime)):
        return True
    return bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(v).strip()))


def _bad_value(ftype: str, spec: dict, v) -> bool:
    if _empty(v):
        return False
    if ftype == "enum":
        allowed = {str(x).strip().lower() for x in spec.get("values") or []}
        return bool(allowed) and str(v).strip().lower() not in allowed
    if ftype == "integer":
        return not (isinstance(v, int) or re.fullmatch(r"\s*~?\d[\d,]*\+?\s*", str(v)))
    if ftype == "date":
        return not _is_date(v)
    if ftype == "list":
        return not isinstance(v, list)
    return False


def _dup_name(s: str) -> str:
    """Name for duplicate matching: drops a bracketed note such as '(Sasha)' or '(ON)'."""
    return _norm(re.sub(r"\([^)]*\)", " ", str(s)))


def _label(fm: dict, ref: str) -> str:
    return str((fm or {}).get("name") or ref.rsplit("/", 1)[-1])


def run_checks(wiki_dir: str) -> list[dict]:
    pages = _load(wiki_dir)
    schemas = _schemas(wiki_dir)
    findings: list[dict] = []
    by_basename = defaultdict(list)
    for ref in pages:
        by_basename[ref.rsplit("/", 1)[-1]].append(ref)

    # ---- links: broken + inbound counts -------------------------------------------------
    inbound: Counter = Counter()
    for ref, (text, _fm) in pages.items():
        missing, malformed = [], {}
        for raw in WIKILINK.findall(text):
            target = raw.strip().removesuffix(".md")
            if target in pages:
                if target != ref:
                    inbound[target] += 1
                continue
            if "/" not in target:
                guess = by_basename.get(target) or by_basename.get(_norm(target).replace(" ", "-"))
                if guess and len(guess) == 1:
                    malformed[target] = guess[0]
                    if guess[0] != ref:
                        inbound[guess[0]] += 1
                    continue
            missing.append(target)
        page = f"{ref}.md"
        for target, meant in sorted(malformed.items()):
            findings.append(_finding(
                "broken_link", "error", page,
                f"Link [[{target}]] has no folder; it probably means [[{meant}]].",
                f"Change the link to [[{meant}]].",
                quick_fix="Fix the link",
                edits=[{"op": "retarget_link", "page": page, "target": target, "new_target": meant,
                        "reason": f"Point [[{target}]] at {meant}."}]))
        if missing:
            uniq = sorted(set(missing))
            shown = ", ".join(uniq[:EXAMPLES])  # plain text: there is no page to open
            more = f" (+{len(uniq) - EXAMPLES} more)" if len(uniq) > EXAMPLES else ""
            findings.append(_finding(
                "broken_link", "error", page,
                f"Links to {len(uniq)} page(s) that do not exist: {shown}{more}.",
                "Create the page, point the link at the right page, or turn it into plain text.",
                quick_fix="Make plain text",
                edits=[{"op": "remove_link", "page": page, "target": t,
                        "reason": f"{t} doesn't exist: keep the words, drop the link."} for t in uniq]))

    # ---- orphans --------------------------------------------------------------------------
    for ref, (_text, fm) in sorted(pages.items()):
        if inbound[ref] == 0:
            findings.append(_finding(
                "orphan", "suggestion", f"{ref}.md",
                f"Nothing links to '{_label(fm, ref)}'.",
                "Link to it from a related page, or archive it if it is no longer needed."))

    # ---- frontmatter + field values -------------------------------------------------------
    bad_values: dict[tuple, list] = defaultdict(list)  # (folder, field, type) -> [(ref, value)]
    for ref, (_text, fm) in sorted(pages.items()):
        folder = ref.split("/", 1)[0] if "/" in ref else ""
        schema = schemas.get(folder)
        if fm is None:
            findings.append(_finding(
                "frontmatter", "error", f"{ref}.md", "The fields at the top of this page don't load: the frontmatter is not valid YAML.",
                "Fix the lines between the two --- markers (often a value with a colon, or one starting "
                "with & or a quote, that needs \"quotes\" around it)."))
            continue
        if not schema:
            continue
        for spec in schema.get("fields") or []:
            fname = spec.get("name")
            if not fname:
                continue
            v = fm.get(fname)
            if spec.get("required") and _empty(v):
                findings.append(_finding(
                    "frontmatter", "warning", f"{ref}.md", f"Required field '{fname}' is empty.",
                    f"Fill in '{fname}'."))
            ftype = str(spec.get("type") or "string")
            if _bad_value(ftype, spec, v):
                bad_values[(folder, fname, ftype)].append((ref, v))
    for (folder, fname, ftype), rows in sorted(bad_values.items()):
        top = Counter(str(v)[:40] for _r, v in rows).most_common(3)
        tops = "; ".join(f"'{v}' ×{n}" for v, n in top)
        allowed = ""
        if ftype == "enum":
            vals = next((f.get("values") for f in schemas[folder].get("fields", []) if f.get("name") == fname), [])
            allowed = f" Allowed: {', '.join(map(str, vals))}."
        examples = ", ".join(f"[[{r}]]" for r, _v in rows[:EXAMPLES])
        findings.append(_finding(
            "field_values", "warning", folder,
            f"'{fname}' in {folder} is not a valid {ftype} on {len(rows)} page(s). Most common: {tops}.{allowed}"
            f" For example: {examples}.",
            "Either correct the values, or update the section's fields (Reconfigure) if the data is right."))

    # ---- duplicates -----------------------------------------------------------------------
    def is_people(folder):
        return folder in PERSON_SECTIONS or \
            str((schemas.get(folder) or {}).get("singular", "")).lower() in PERSON_SECTIONS

    by_folder = defaultdict(list)
    for ref, (_text, fm) in pages.items():
        folder = ref.split("/", 1)[0] if "/" in ref else ""
        if folder and folder not in NO_DUPLICATE_CHECK:
            # A bracket on a person is a nickname or note ("(Sasha)"); on a company it can
            # name a different entity ("Loewe (Korea)"), so it stays.
            name = _dup_name(_label(fm, ref)) if is_people(folder) else _norm(_label(fm, ref))
            if name:
                by_folder[folder].append((ref, name))
    seen = set()
    for folder, items in by_folder.items():
        people = is_people(folder)
        threshold = 0.9 if people else 0.93  # "Harper's Bazaar AU" is 0.90 from "Harper's Bazaar"
        buckets = defaultdict(list)
        for ref, name in items:
            buckets[name.split()[0]].append((ref, name))
        for bucket in buckets.values():
            for i, (a, an) in enumerate(bucket):
                for b, bn in bucket[i + 1:]:
                    at, bt = an.split(), bn.split()
                    same = an.replace(" ", "") == bn.replace(" ", "")
                    close = len(at) > 1 and len(bt) > 1 and \
                        difflib.SequenceMatcher(None, an, bn).ratio() >= threshold
                    # "Maite Martinez" vs "Maite Martinez Linero": one name extends the other
                    extends = people and len(at) > 1 and len(bt) > 1 and (bt[:len(at)] == at or at[:len(bt)] == bt)
                    if not (same or close or extends):
                        continue
                    key = tuple(sorted((a, b)))
                    if key in seen:
                        continue
                    seen.add(key)
                    findings.append(_finding(
                        "duplicate", "warning", f"{key[0]}.md",
                        f"'{_label(pages[key[0]][1], key[0])}' and '{_label(pages[key[1]][1], key[1])}' "
                        f"may be the same: [[{key[0]}]] and [[{key[1]}]].",
                        "If they are the same, merge them into one page and archive the other "
                        "(moving and renaming keep links working)."))

    # ---- Farago: company last_job_date vs callsheets --------------------------------------
    latest: dict[str, tuple[str, str]] = {}
    for ref, (text, fm) in pages.items():
        if not ref.startswith("callsheets/") or not fm:
            continue
        end = fm.get("shoot_end") or fm.get("shoot_start")
        if not _is_date(end):
            continue
        end = str(end)[:10]
        for target in set(WIKILINK.findall(text)):
            t = target.strip().removesuffix(".md")
            if t.startswith("companies/") and (t not in latest or end > latest[t][0]):
                latest[t] = (end, ref)
    for ref, (_text, fm) in sorted(pages.items()):
        if not ref.startswith("companies/") or not fm or ref not in latest \
                or ref.startswith("companies/farago-projects"):  # the house itself
            continue
        have = fm.get("last_job_date")
        end, sheet = latest[ref]
        if _empty(have) or (_is_date(have) and str(have)[:10] < end):
            findings.append(_finding(
                "last_job_date", "warning", f"{ref}.md",
                f"last_job_date is {('empty' if _empty(have) else str(have)[:10])}, but it is on "
                f"[[{sheet}]], which ended {end}.",
                f"Set last_job_date to {end} if that callsheet counts as a job for this company.",
                quick_fix=f"Set to {end}",
                edits=[{"op": "set_field", "page": f"{ref}.md", "field": "last_job_date", "value": end,
                        "reason": f"Latest callsheet it is on, {sheet.rsplit('/', 1)[-1]}, ended {end}."}]))
    return findings

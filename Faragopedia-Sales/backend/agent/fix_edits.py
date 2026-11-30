"""Small, exact edits to wiki pages (roadmap 12, part 2).

Lint fixes are expressed as edit operations instead of whole rewritten pages, so a fix to
one line can never lose the rest of a long page, and each change can be shown before it
is applied:

- set_field      set one frontmatter field; only that field's lines change
- replace_text   replace an exact snippet that appears once on the page
- retarget_link  point every link to one page at another (heading and alias kept)
- remove_link    turn every link to one page into plain text (alias, else the page name)
- create_page    write a new page in an existing section

Everything here is pure text in, text out. WikiManager does the file I/O, the snapshot
and the locking.
"""
from __future__ import annotations

import difflib
import json
import re
from typing import Callable

import yaml

OPS = ("set_field", "replace_text", "retarget_link", "remove_link", "create_page")

# Same link grammar as WikiManager.WIKILINK_RE: target, heading (with #), alias.
WIKILINK = re.compile(r"\[\[([^\]|#]+?)(#[^\]|]*)?(?:\|([^\]]*))?\]\]")
FIELD_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_-]*$")
FRONTMATTER = re.compile(r"^---\n(.*?)\n---", re.S)


class EditError(ValueError):
    """The edit can't be applied as given (text not found, page missing, ...)."""


def link_ref(raw: str) -> str:
    """Link target as a page ref: no spaces around it, no .md, no leading slash."""
    t = str(raw).strip().lstrip("/")
    return t[:-3] if t.endswith(".md") else t


def parse_value(value):
    """An LLM sends values as text; a JSON list or number in that text is meant as one."""
    if isinstance(value, str):
        s = value.strip()
        if s[:1] == "[" and s[-1:] == "]":
            try:
                loaded = json.loads(s)
                if isinstance(loaded, list):
                    return loaded
            except ValueError:
                pass
    return value


def set_field(text: str, field: str, value) -> str:
    if not FIELD_NAME.match(field or ""):
        raise EditError(f"'{field}' is not a field name.")
    m = FRONTMATTER.match(text)
    if not m:
        raise EditError("The page has no fields block (frontmatter).")
    try:
        before = yaml.safe_load(m.group(1))
    except yaml.YAMLError:
        raise EditError("The page's fields don't load, so a single field can't be set safely. Fix them by hand.")
    if before is not None and not isinstance(before, dict):
        raise EditError("The page's fields don't load, so a single field can't be set safely. Fix them by hand.")

    value = parse_value(value)
    line = f"{field}: {json.dumps(value, ensure_ascii=False)}"  # JSON is valid YAML
    lines = m.group(1).split("\n")
    key = re.compile(rf"^{re.escape(field)}\s*:")
    at = next((i for i, l in enumerate(lines) if key.match(l)), None)
    if at is None:
        lines.append(line)
    else:
        end = at + 1  # a block value continues on indented or "- " lines
        while end < len(lines) and (lines[end][:1] in (" ", "\t") or lines[end].startswith("- ")):
            end += 1
        lines[at:end] = [line]
    block = "\n".join(lines)
    after = yaml.safe_load(block)
    if not isinstance(after, dict) or after.get(field) != value:
        raise EditError(f"Setting '{field}' would break the page's fields.")
    return f"---\n{block}\n---" + text[m.end():]


def replace_text(text: str, old: str, new: str) -> str:
    if not old:
        raise EditError("No text to replace was given.")
    n = text.count(old)
    if n == 0:
        raise EditError("The text to replace isn't on the page (it may have changed).")
    if n > 1:
        raise EditError(f"The text to replace appears {n} times on the page, so it's not clear which one.")
    return text.replace(old, new, 1)


def retarget_link(text: str, target: str, new_target: str) -> str:
    target, new_target = link_ref(target), link_ref(new_target)
    if not new_target:
        raise EditError("No new link target was given.")

    def sub(m):
        if link_ref(m.group(1)) != target:
            return m.group(0)
        return f"[[{new_target}{m.group(2) or ''}{'|' + m.group(3) if m.group(3) is not None else ''}]]"

    out = WIKILINK.sub(sub, text)
    if out == text:
        raise EditError(f"There is no link to {target} on the page.")
    return out


def remove_link(text: str, target: str, plain: str) -> str:
    target = link_ref(target)

    def sub(m):
        if link_ref(m.group(1)) != target:
            return m.group(0)
        return (m.group(3) or "").strip() or plain

    out = WIKILINK.sub(sub, text)
    if out == text:
        raise EditError(f"There is no link to {target} on the page.")
    return out


def apply(text: str | None, edit: dict, display_name: Callable[[str], str]) -> str:
    """Apply one edit to a page's text (None when the page doesn't exist yet)."""
    crlf = text is not None and "\r\n" in text
    if crlf:
        text = text.replace("\r\n", "\n")
    out = _apply(text, edit, display_name)
    return out.replace("\n", "\r\n") if crlf else out


def _apply(text: str | None, edit: dict, display_name: Callable[[str], str]) -> str:
    op = edit.get("op")
    if op == "create_page":
        if text is not None:
            raise EditError("That page already exists.")
        content = edit.get("content") or ""
        if not content.strip():
            raise EditError("The new page is empty.")
        return content if content.endswith("\n") else content + "\n"
    if text is None:
        raise EditError("That page doesn't exist.")
    if op == "set_field":
        return set_field(text, edit.get("field", ""), edit.get("value", ""))
    if op == "replace_text":
        return replace_text(text, edit.get("old", ""), edit.get("new", ""))
    if op == "retarget_link":
        return retarget_link(text, edit.get("target", ""), edit.get("new_target", ""))
    if op == "remove_link":
        target = link_ref(edit.get("target", ""))
        return remove_link(text, target, display_name(f"{target}.md"))
    raise EditError(f"Unknown edit '{op}'.")


def diff(before: str | None, after: str, context: int = 1) -> list[str]:
    """Changed lines with a little context: ' ' kept, '-' removed, '+' added, '…' a gap."""
    a = (before or "").split("\n") if before is not None else []
    b = after.split("\n")
    out: list[str] = []
    for line in difflib.unified_diff(a, b, n=context, lineterm=""):
        if line.startswith(("---", "+++")):
            continue
        if line.startswith("@@"):
            if out:
                out.append("…")
            continue
        out.append(line)
    return out

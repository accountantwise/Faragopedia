"""internal_notes.py — the user-written "Internal Notes" section of a wiki page.

Every page can carry one `## Internal Notes` section, written by people in the app
rather than by imports or the AI. It lives in the page body (so search, chat, export,
rename, move and snapshots all include it) and is always kept as the last section.

Imports and the AI ingest rewrite whole pages, so anything that replaces a page's
content goes through `carry_notes` to keep the notes the page already has.
"""
import re

HEADING = "## Internal Notes"
MAX_NOTES_CHARS = 20_000

# The section runs from its heading to the next level-1/2 heading or the end of the page.
_SECTION_RE = re.compile(
    r"^##[ \t]+Internal Notes[ \t]*\n(?P<body>.*?)(?=^#{1,2}[ \t]|\Z)",
    re.MULTILINE | re.DOTALL | re.IGNORECASE,
)


def get_notes(content: str) -> str | None:
    """The notes text, stripped; None when the page has no notes section."""
    m = _SECTION_RE.search(content)
    return m.group("body").strip() if m else None


def remove_notes(content: str) -> str:
    """The page without its notes section (trailing whitespace tidied)."""
    return _SECTION_RE.sub("", content).rstrip() + "\n"


def set_notes(content: str, notes: str) -> str:
    """Put `notes` in the page's notes section, as the last section.

    Empty notes remove the section, so a page nobody has written on stays as imported.
    """
    base = remove_notes(content)
    # A level-1/2 heading inside the notes would end the section early, so demote it.
    notes = re.sub(r"^#{1,2}(?=[ \t])", "###", notes.strip(), flags=re.MULTILINE)
    if not notes:
        return base
    return f"{base.rstrip()}\n\n{HEADING}\n\n{notes}\n"


def carry_notes(old_content: str | None, new_content: str, *, force: bool) -> str:
    """Keep the notes `old_content` has when `new_content` replaces it.

    force=True (imports, AI ingest): the old notes always win, whatever the new
    content says about them. force=False (a person saving the whole page): the old
    notes are kept only when the new content has no notes section at all.
    """
    if old_content is None:
        return new_content
    old = get_notes(old_content)
    if old is None:
        return remove_notes(new_content) if force and get_notes(new_content) is not None else new_content
    if not force and get_notes(new_content) is not None:
        return new_content
    return set_notes(new_content, old)

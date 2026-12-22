"""Internal Notes: the people-written section that imports and the AI must never overwrite."""
import os
from unittest.mock import patch, MagicMock, AsyncMock

import pytest

from agent import internal_notes as n
from agent.wiki_manager import WikiManager, WikiPage, FaragoIngestionResult

PAGE = "---\ntype: client\nname: Acme\n---\n# Acme\n\n## Overview\n\nA client.\n"


def test_get_notes_none_when_absent():
    assert n.get_notes(PAGE) is None


def test_set_and_get_notes_round_trip():
    page = n.set_notes(PAGE, "Prefers email.\nCall after 3pm.")
    assert page.endswith("## Internal Notes\n\nPrefers email.\nCall after 3pm.\n")
    assert n.get_notes(page) == "Prefers email.\nCall after 3pm."
    assert page.startswith(PAGE.rstrip())


def test_set_notes_replaces_existing_and_empty_removes():
    page = n.set_notes(n.set_notes(PAGE, "old"), "new")
    assert page.count("## Internal Notes") == 1 and n.get_notes(page) == "new"
    assert n.set_notes(page, "   ") == PAGE


def test_notes_section_moves_to_the_end():
    mid = PAGE.replace("## Overview", "## Internal Notes\n\nkept\n\n## Overview")
    page = n.set_notes(mid, "kept")
    assert page.rstrip().endswith("## Internal Notes\n\nkept")
    assert "## Overview\n\nA client." in page


def test_headings_typed_in_notes_are_demoted():
    page = n.set_notes(PAGE, "## Not a section\n# nor this")
    assert n.get_notes(page) == "### Not a section\n### nor this"


def test_carry_force_keeps_old_notes_over_ai_text():
    old = n.set_notes(PAGE, "human note")
    new = n.set_notes(PAGE.replace("A client.", "A big client."), "AI rewrote this")
    out = n.carry_notes(old, new, force=True)
    assert n.get_notes(out) == "human note" and "A big client." in out


def test_carry_force_drops_notes_the_ai_invented():
    out = n.carry_notes(PAGE, n.set_notes(PAGE, "invented"), force=True)
    assert n.get_notes(out) is None


def test_carry_unforced_keeps_old_only_when_new_has_none():
    old = n.set_notes(PAGE, "human note")
    assert n.get_notes(n.carry_notes(old, PAGE, force=False)) == "human note"
    edited = n.set_notes(PAGE, "edited by hand")
    assert n.get_notes(n.carry_notes(old, edited, force=False)) == "edited by hand"
    assert n.carry_notes(None, PAGE, force=True) == PAGE


@pytest.fixture
def manager(tmp_path):
    schema = tmp_path / "schema"
    schema.mkdir()
    (schema / "SCHEMA.md").write_text("# Schema")
    (schema / "company_profile.md").write_text("# Profile")
    sources = tmp_path / "sources"
    wiki = tmp_path / "wiki"
    sources.mkdir()
    (wiki / "clients").mkdir(parents=True)
    (wiki / "clients" / "_type.yaml").write_text("name: Clients\nsingular: client\nfields: []\nsections: []\n")
    (wiki / "clients" / "acme.md").write_text(PAGE)
    with patch.dict(os.environ, {"OPENAI_API_KEY": "test", "AI_PROVIDER": "openai", "AI_MODEL": "gpt-4o-mini"}), \
         patch("agent.wiki_manager.WikiManager._init_llm", return_value=MagicMock()):
        m = WikiManager(sources_dir=str(sources), wiki_dir=str(wiki), schema_dir=str(schema))
    m._suggest_tags = AsyncMock(return_value=[])
    return m, wiki


@pytest.mark.asyncio
async def test_set_internal_notes_writes_only_the_section(manager):
    m, wiki = manager
    content = await m.set_internal_notes("clients/acme.md", "Prefers email.")
    assert (wiki / "clients" / "acme.md").read_text() == content
    assert n.get_notes(content) == "Prefers email."
    m._suggest_tags.assert_not_called()
    assert "Updated internal notes on clients/acme.md" in (wiki / "log.md").read_text()


@pytest.mark.asyncio
async def test_set_internal_notes_limits(manager):
    m, _ = manager
    with pytest.raises(ValueError):
        await m.set_internal_notes("clients/acme.md", "x" * (n.MAX_NOTES_CHARS + 1))
    with pytest.raises(FileNotFoundError):
        await m.set_internal_notes("clients/missing.md", "x")


@pytest.mark.asyncio
async def test_whole_page_save_without_notes_keeps_them(manager):
    m, wiki = manager
    await m.set_internal_notes("clients/acme.md", "human note")
    await m.save_page_content("clients/acme.md", PAGE.replace("A client.", "Replaced by an import."))
    saved = (wiki / "clients" / "acme.md").read_text()
    assert "Replaced by an import." in saved and n.get_notes(saved) == "human note"


@pytest.mark.asyncio
async def test_ingest_update_keeps_notes(manager, tmp_path):
    m, wiki = manager
    await m.set_internal_notes("clients/acme.md", "human note")
    (tmp_path / "sources" / "brief.txt").write_text("Acme grew.")
    result = FaragoIngestionResult(
        pages=[WikiPage(path="clients/acme.md", action="update",
                        content=PAGE.replace("A client.", "A growing client."))],
        log_entry="Updated acme.")
    with patch.object(m, "_run_ingest_llm", new_callable=AsyncMock, return_value=result):
        await m.ingest_source("brief.txt")
    saved = (wiki / "clients" / "acme.md").read_text()
    assert "A growing client." in saved and n.get_notes(saved) == "human note"

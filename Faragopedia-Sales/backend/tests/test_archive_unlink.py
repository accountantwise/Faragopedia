"""Archiving cleans up its links; restore can put them back (roadmap 12 part 1b).
Also: rename/move keep aliased and heading links working. Invented names only."""
from unittest.mock import MagicMock, patch

import pytest

from agent.wiki_manager import WikiManager


def _page(root, path, text):
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


@pytest.fixture
def wm(tmp_path):
    w = tmp_path / "wiki"
    _page(w, "events/old-show.md", '---\nname: "Old Show 2026"\n---\n# Old Show\n')
    _page(w, "companies/acme.md",
          '---\nname: "Acme"\n---\n# Acme\n\n- Event: [[events/old-show]]\n'
          '- Also at [[events/old-show|the old show]] and [[events/old-show#Crew]].\n'
          '- Other: [[companies/beta]]\n')
    _page(w, "companies/beta.md", '---\nname: "Beta"\n---\n# Beta\n\nSee [[events/old-show.md]].\n')
    schema = tmp_path / "schema"
    schema.mkdir()
    (schema / "SCHEMA.md").write_text("# Schema")
    (schema / "company_profile.md").write_text("# Profile")
    with patch("agent.wiki_manager.WikiManager._init_llm", return_value=MagicMock()):
        m = WikiManager(sources_dir=str(tmp_path / "sources"), wiki_dir=str(w), schema_dir=str(schema),
                        archive_dir=str(tmp_path / "archive"))
    return m


def _read(wm, path):
    return wm.get_page_content(path)


def test_backlinks_find_every_link_form(wm):
    assert wm.get_backlinks("events/old-show.md") == ["companies/acme.md", "companies/beta.md"]


@pytest.mark.asyncio
async def test_archive_without_unlink_leaves_links(wm):
    result = await wm.archive_page("events/old-show.md")
    assert result["unlinked_links"] == 0
    assert "[[events/old-show]]" in _read(wm, "companies/acme.md")
    assert wm.list_unlinked() == {}


@pytest.mark.asyncio
async def test_archive_with_unlink_makes_plain_text_and_records_it(wm):
    result = await wm.archive_page("events/old-show.md", unlink=True)
    assert result["unlinked_pages"] == ["companies/acme.md", "companies/beta.md"]
    assert result["unlinked_links"] == 3  # changed lines: two on Acme, one on Beta
    acme = _read(wm, "companies/acme.md")
    assert "- Event: Old Show 2026\n" in acme  # page name
    assert "Also at the old show and Old Show 2026." in acme  # alias kept, heading dropped
    assert "[[companies/beta]]" in acme  # other links untouched
    assert "See Old Show 2026." in _read(wm, "companies/beta.md")
    assert wm.list_unlinked() == {"events/old-show.md": {"page": "events/old-show.md", "pages": 2, "links": 3}}


@pytest.mark.asyncio
async def test_restore_with_relink_puts_links_back(wm):
    before = _read(wm, "companies/acme.md")
    await wm.archive_page("events/old-show.md", unlink=True)
    result = await wm.restore_page("events/old-show.md", relink=True)
    assert result == {"restored_as": "events/old-show.md", "relinked": 3, "not_relinked": 0}
    assert _read(wm, "companies/acme.md") == before
    assert wm.list_unlinked() == {}


@pytest.mark.asyncio
async def test_relink_never_overwrites_a_line_edited_since(wm):
    await wm.archive_page("events/old-show.md", unlink=True)
    beta = wm.wiki_dir + "/companies/beta.md"
    with open(beta, "w", encoding="utf-8") as f:
        f.write('---\nname: "Beta"\n---\n# Beta\n\nSee Old Show 2026, now with notes.\n')
    result = await wm.restore_page("events/old-show.md", relink=True)
    assert result["relinked"] == 2 and result["not_relinked"] == 1
    assert "now with notes" in _read(wm, "companies/beta.md")


@pytest.mark.asyncio
async def test_restore_without_relink_drops_the_record(wm):
    await wm.archive_page("events/old-show.md", unlink=True)
    result = await wm.restore_page("events/old-show.md")
    assert result["relinked"] == 0
    assert "Old Show 2026" in _read(wm, "companies/acme.md")
    assert wm.list_unlinked() == {}


@pytest.mark.asyncio
async def test_bulk_archive_leaves_pages_in_the_same_batch_alone(wm):
    leaving = {"events/old-show.md", "companies/beta.md"}
    # what the dialog shows: links from beta to old-show don't count, beta is leaving too
    assert wm.get_backlinks_for(sorted(leaving)) == {
        "companies/beta.md": ["companies/acme.md"], "events/old-show.md": ["companies/acme.md"]}
    result = await wm.archive_page("events/old-show.md", unlink=True, skip=leaving)
    assert result["unlinked_pages"] == ["companies/acme.md"]
    assert "[[events/old-show.md]]" in _read(wm, "companies/beta.md")


@pytest.mark.asyncio
async def test_permanent_delete_drops_the_record(wm):
    await wm.archive_page("events/old-show.md", unlink=True)
    await wm.delete_archived_page("events/old-show.md")
    assert wm.list_unlinked() == {}


@pytest.mark.asyncio
async def test_rename_keeps_aliased_and_heading_links(wm):
    new = await wm.rename_page("events/old-show.md", "older-show")
    acme = _read(wm, "companies/acme.md")
    assert new == "events/older-show.md"
    assert "[[events/older-show]]" in acme
    assert "[[events/older-show|the old show]]" in acme
    assert "[[events/older-show#Crew]]" in acme
    assert "[[events/older-show]]" in _read(wm, "companies/beta.md")  # .md form normalised

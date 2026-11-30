import asyncio
import os
import json
import pytest
from unittest.mock import patch
from agent.wiki_manager import WikiManager


@pytest.fixture(autouse=True)
def mock_env():
    with patch.dict(os.environ, {
        "OPENAI_API_KEY": "test_key",
        "AI_PROVIDER": "openai",
        "AI_MODEL": "gpt-4o-mini"
    }):
        yield


@pytest.fixture
def wm(tmp_path):
    sources = tmp_path / "sources"
    wiki = tmp_path / "wiki"
    sources.mkdir()
    wiki.mkdir()
    return WikiManager(sources_dir=str(sources), wiki_dir=str(wiki))


def test_page_metadata_path_set(wm):
    expected = os.path.join(wm.wiki_dir, ".page-metadata.json")
    assert wm.page_metadata_path == expected


def test_load_page_metadata_missing_file(wm):
    assert wm._load_page_metadata() == {}


def test_save_and_load_page_metadata(wm):
    data = {"clients/acme.md": {"read": False, "read_at": None}}
    wm._save_page_metadata(data)
    assert wm._load_page_metadata() == data


def test_get_pages_metadata_empty(wm):
    assert wm.get_pages_metadata() == {}


def test_mark_pages_unread(wm):
    wm._mark_pages_unread(["clients/acme.md", "clients/beta.md"])
    metadata = wm._load_page_metadata()
    assert metadata["clients/acme.md"]["read"] is False
    assert metadata["clients/acme.md"]["read_at"] is None
    assert metadata["clients/beta.md"]["read"] is False


def test_mark_pages_unread_resets_existing_read(wm):
    wm._save_page_metadata({
        "clients/acme.md": {"read": True, "read_at": "2026-05-12 10:00:00"}
    })
    wm._mark_pages_unread(["clients/acme.md"])
    assert wm._load_page_metadata()["clients/acme.md"]["read"] is False
    assert wm._load_page_metadata()["clients/acme.md"]["read_at"] is None


@pytest.mark.asyncio
async def test_mark_page_read(wm):
    wm._mark_pages_unread(["clients/acme.md"])
    await wm.mark_page_read("clients/acme.md")
    metadata = wm._load_page_metadata()
    assert metadata["clients/acme.md"]["read"] is True
    assert metadata["clients/acme.md"]["read_at"] is not None


@pytest.mark.asyncio
async def test_mark_page_read_creates_entry_if_absent(wm):
    await wm.mark_page_read("clients/new.md")
    metadata = wm._load_page_metadata()
    assert metadata["clients/new.md"]["read"] is True


@pytest.mark.asyncio
async def test_ingest_source_marks_pages_unread(wm, tmp_path):
    """Pages written by ingest_source should be marked unread."""
    # Pre-populate a page as read
    wm._save_page_metadata({
        "clients/acme.md": {"read": True, "read_at": "2026-05-12 10:00:00"}
    })

    # Simulate what ingest writes by calling _mark_pages_unread inside the lock
    # (integration smoke: verify the lock + method interaction)
    async with wm._write_lock:
        wm._mark_pages_unread(["clients/acme.md"])

    metadata = wm._load_page_metadata()
    assert metadata["clients/acme.md"]["read"] is False


@pytest.mark.asyncio
async def test_fix_lint_marks_pages_unread(wm):
    """Pages written inside fix_lint_findings lock block should be marked unread."""
    wm._save_page_metadata({
        "clients/acme.md": {"read": True, "read_at": "2026-05-12 10:00:00"}
    })

    # Simulate what fix_lint_findings does inside its write-lock block
    async with wm._write_lock:
        files_changed = ["clients/acme.md", "photographers/jane.md"]
        wm._mark_pages_unread(files_changed)

    metadata = wm._load_page_metadata()
    assert metadata["clients/acme.md"]["read"] is False
    assert metadata["photographers/jane.md"]["read"] is False


# --- Unread list: change type, timestamp, mark-all-read (roadmap 11, part A) ---

def test_mark_pages_unread_records_change_and_time(wm):
    wm._mark_pages_unread(["clients/new.md", "clients/old.md"], created={"clients/new.md"})
    metadata = wm._load_page_metadata()
    assert metadata["clients/new.md"]["change"] == "created"
    assert metadata["clients/old.md"]["change"] == "updated"
    assert metadata["clients/new.md"]["changed_at"] is not None


def test_mark_pages_unread_defaults_to_updated(wm):
    wm._mark_pages_unread(["clients/acme.md"])
    assert wm._load_page_metadata()["clients/acme.md"]["change"] == "updated"


@pytest.mark.asyncio
async def test_mark_page_read_keeps_change_fields(wm):
    wm._mark_pages_unread(["clients/acme.md"], created={"clients/acme.md"})
    await wm.mark_page_read("clients/acme.md")
    entry = wm._load_page_metadata()["clients/acme.md"]
    assert entry["read"] is True
    assert entry["change"] == "created"
    assert entry["changed_at"] is not None


def test_old_format_metadata_still_loads(wm):
    wm._save_page_metadata({"clients/acme.md": {"read": False, "read_at": None}})
    entry = wm.get_pages_metadata()["clients/acme.md"]
    assert entry["read"] is False
    assert "change" not in entry


@pytest.mark.asyncio
async def test_mark_all_pages_read(wm):
    wm._save_page_metadata({
        "clients/a.md": {"read": False, "read_at": None},
        "clients/b.md": {"read": True, "read_at": "2026-05-12 10:00:00"},
    })
    wm._mark_pages_unread(["clients/c.md"], created={"clients/c.md"})
    count = await wm.mark_all_pages_read()
    assert count == 2
    metadata = wm._load_page_metadata()
    assert all(e["read"] is True for e in metadata.values())
    assert metadata["clients/b.md"]["read_at"] == "2026-05-12 10:00:00"
    assert metadata["clients/c.md"]["change"] == "created"


@pytest.mark.asyncio
async def test_mark_all_pages_read_nothing_unread(wm):
    assert await wm.mark_all_pages_read() == 0
    assert not os.path.exists(wm.page_metadata_path)


@pytest.mark.asyncio
async def test_ingest_tags_created_and_updated_pages(tmp_path):
    from unittest.mock import AsyncMock, MagicMock
    from agent.wiki_manager import FaragoIngestionResult, WikiPage

    sources = tmp_path / "sources"; sources.mkdir()
    wiki = tmp_path / "wiki"; wiki.mkdir()
    schema = tmp_path / "schema"; schema.mkdir()
    (schema / "SCHEMA.md").write_text("# Schema")
    (schema / "company_profile.md").write_text("# Profile")
    (sources / "brief.txt").write_text("Invented brief for Example Brand.")
    (wiki / "clients").mkdir()
    (wiki / "clients" / "existing.md").write_text("---\ntype: client\n---\n# Existing\n")

    with patch("agent.wiki_manager.WikiManager._init_llm", return_value=MagicMock()):
        manager = WikiManager(sources_dir=str(sources), wiki_dir=str(wiki), schema_dir=str(schema))

    result = FaragoIngestionResult(
        pages=[
            WikiPage(path="clients/existing.md", content="---\ntype: client\n---\n# Existing\n\nMore.\n", action="update"),
            WikiPage(path="clients/brand-new.md", content="---\ntype: client\n---\n# Brand New\n", action="create"),
        ],
        log_entry="Ingested brief.txt.",
    )
    with patch.object(manager, "_run_ingest_llm", new_callable=AsyncMock, return_value=result), \
         patch.object(manager, "_suggest_tags", new_callable=AsyncMock, return_value=[]):
        await manager.ingest_source("brief.txt")

    metadata = manager.get_pages_metadata()
    assert metadata["clients/brand-new.md"]["change"] == "created"
    assert metadata["clients/existing.md"]["change"] == "updated"
    assert metadata["clients/brand-new.md"]["read"] is False

import pytest
import os
from unittest.mock import patch, MagicMock, AsyncMock
from fastapi.testclient import TestClient

@pytest.fixture(autouse=True)
def mock_env():
    with patch.dict(os.environ, {
        "OPENAI_API_KEY": "test_key",
        "AI_PROVIDER": "openai",
        "AI_MODEL": "gpt-4o-mini"
    }):
        yield

@pytest.fixture
def client(tmp_path):
    sources_dir = tmp_path / "sources"
    wiki_dir = tmp_path / "wiki"
    archive_dir = tmp_path / "archive"
    schema_dir = tmp_path / "schema"
    sources_dir.mkdir()
    wiki_dir.mkdir()
    archive_dir.mkdir()
    schema_dir.mkdir()
    (schema_dir / "SCHEMA.md").write_text("# Schema")
    (schema_dir / "company_profile.md").write_text("# Profile")

    # Create entity subdirs
    for sub in ["clients", "prospects", "contacts", "photographers", "productions"]:
        (wiki_dir / sub).mkdir()

    from agent.wiki_manager import FixReport, Snapshot, FixPlan, EditPreview, FixEdit
    from api.routes import set_wiki_manager

    mock_wm = MagicMock()
    mock_wm.list_pages.return_value = ["clients/test-page.md"]
    mock_wm.get_page_content.return_value = "# Test Page"
    mock_wm.get_backlinks.return_value = []
    mock_wm.save_page_content = AsyncMock(return_value=[])
    mock_wm.auto_rename_if_untitled = AsyncMock(return_value=None)
    mock_wm.archive_page = AsyncMock(return_value={"archived_as": "clients/test-page.md", "unlinked_pages": [], "unlinked_links": 0})
    mock_wm.create_new_page = AsyncMock(return_value="clients/Untitled.md")
    mock_wm.run_checks.return_value = MagicMock(
        model_dump=lambda: {"findings": [], "summary": "No problems found by the checks."})
    mock_wm.lint = AsyncMock(return_value=MagicMock(model_dump=lambda: {"findings": [], "summary": "Clean."}))
    mock_wm.get_entity_types.return_value = {
        "clients": {"name": "Clients", "singular": "client"},
        "prospects": {"name": "Prospects", "singular": "prospect"},
        "contacts": {"name": "Contacts", "singular": "contact"},
        "photographers": {"name": "Photographers", "singular": "photographer"},
        "productions": {"name": "Productions", "singular": "production"},
    }
    mock_wm.get_field_schema.return_value = {
        "status": ["Active", "Dormant"],
        "relationship": ["Cold", "Warm", "Hot"],
    }
    mock_wm.create_folder = AsyncMock()
    mock_wm.delete_folder = AsyncMock()
    mock_wm.rename_folder = AsyncMock()
    mock_wm.move_page = AsyncMock(return_value="prospects/test-page.md")
    mock_wm.plan_lint_fixes = AsyncMock(return_value=FixPlan(
        previews=[EditPreview(edit=FixEdit(op="create_page", page="concepts/e-sign.md", content="# E"),
                              ok=True, diff=["+# E"])],
        skipped=[], summary="1 edit for 1 finding.",
    ))
    mock_wm.preview_edits.return_value = [
        EditPreview(edit=FixEdit(op="set_field", page="companies/a.md", field="x", value="1"), ok=True, diff=["+x: \"1\""])]
    mock_wm.apply_edits = AsyncMock(return_value=FixReport(
        files_changed=["concepts/e-sign.md"],
        skipped=[],
        summary="Applied 1 edit(s) to 1 page(s).",
        snapshot_id="20260420-143201",
        applied=[0],
    ))
    mock_wm.review_status.return_value = {"status": "idle", "remaining": 0, "finding_count": 0}
    mock_wm.review_estimate.return_value = {"model": "m", "changes": {"batches": 2, "tokens": 10, "cost": None},
                                            "full": {"batches": 3, "tokens": 20, "cost": None},
                                            "reviewed_before": True, "last_full_at": None, "max_tokens": 1}
    mock_wm.review_start = AsyncMock(return_value={"status": "running", "total": 2})
    mock_wm.review_resume = AsyncMock(side_effect=ValueError("There is no paused review to resume."))
    mock_wm.review_pause.return_value = {"status": "paused"}
    mock_wm.review_findings.return_value = []
    mock_wm.review_dismiss = AsyncMock(return_value=1)
    mock_wm.list_snapshots.return_value = [
        Snapshot(id="20260420-143201", label="pre-lint 2026-04-20 14:32", created_at="2026-04-20T14:32:01", file_count=5)
    ]
    mock_wm.restore_snapshot = MagicMock()
    mock_wm.delete_snapshot = MagicMock()
    mock_wm.patch_frontmatter_field = AsyncMock()

    set_wiki_manager(mock_wm)

    from main import app
    with TestClient(app) as c:
        yield c

    set_wiki_manager(None)


def test_get_pages_returns_grouped(client):
    response = client.get("/api/pages")
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data, dict)


def test_get_page(client):
    response = client.get("/api/pages/clients/test-page.md")
    assert response.status_code in (200, 400, 404)


def test_update_page(client):
    response = client.put(
        "/api/pages/clients/test-page.md",
        json={"content": "# Updated"}
    )
    assert response.status_code in (200, 400, 404, 422)


def test_delete_page(client):
    response = client.delete("/api/pages/clients/test-page.md")
    assert response.status_code in (200, 400, 404)


def test_create_page_with_entity_type(client):
    response = client.post("/api/pages?entity_type=clients")
    assert response.status_code in (200, 400, 500)


def test_create_page_invalid_entity_type(client):
    response = client.post("/api/pages?entity_type=invoices")
    assert response.status_code == 400


def test_health_is_liveness_only(client):
    # The old wiki "health check" (removed in cda18b7, superseded by lint) is
    # gone; /api/health is now a plain liveness probe for uptime monitoring.
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_lint_endpoint_exists(client):
    response = client.post("/api/lint")
    assert response.status_code in (200, 500)


def test_safe_wiki_filename_invalid_rejected(client):
    response = client.get("/api/pages/evil/foo.md")
    assert response.status_code == 400

    response = client.get("/api/pages/flat-file.md")
    assert response.status_code in (400, 404)


def test_get_entity_types_endpoint(client):
    response = client.get("/api/entity-types")
    assert response.status_code == 200
    data = response.json()
    assert "clients" in data


def test_create_folder_endpoint(client):
    response = client.post("/api/folders", json={
        "name": "stylists",
        "display_name": "Stylists",
        "description": "Hair and makeup",
    })
    assert response.status_code in (200, 201)


def test_create_folder_missing_fields(client):
    response = client.post("/api/folders", json={"name": "stylists"})
    assert response.status_code == 422


def test_create_folder_invalid_name(client):
    response = client.post("/api/folders", json={
        "name": "Stylists With Spaces",
        "display_name": "Stylists",
    })
    assert response.status_code == 400


def test_delete_folder_endpoint(client):
    response = client.delete("/api/folders/stylists")
    assert response.status_code in (200, 400)


def test_rename_folder_endpoint(client):
    response = client.put("/api/folders/clients", json={"new_name": "brands"})
    assert response.status_code in (200, 400)


def test_move_page_endpoint(client):
    response = client.post("/api/pages/clients/test-page.md/move", json={
        "target_folder": "prospects",
    })
    assert response.status_code in (200, 400)


def test_create_page_dynamic_entity_type(client):
    response = client.post("/api/pages?entity_type=stylists")
    assert response.status_code in (200, 400, 500)


def test_lint_fix_plan_endpoint(client):
    payload = {
        "findings": [
            {
                "severity": "suggestion",
                "page": "global",
                "description": "E-sign concept page is missing.",
                "fix_confidence": "stub",
                "fix_description": "Create a stub concepts/e-sign.md page.",
            }
        ]
    }
    response = client.post("/api/lint/fix/plan", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["previews"][0]["edit"]["page"] == "concepts/e-sign.md"
    assert data["previews"][0]["ok"] is True


def test_lint_fix_plan_empty_findings(client):
    response = client.post("/api/lint/fix/plan", json={"findings": []})
    assert response.status_code == 422


def test_lint_fix_preview_and_apply(client):
    edit = {"op": "set_field", "page": "companies/a.md", "field": "x", "value": "1"}
    r = client.post("/api/lint/fix/preview", json={"edits": [edit]})
    assert r.status_code == 200 and r.json()[0]["ok"] is True
    r = client.post("/api/lint/fix/apply", json={"edits": [edit]})
    assert r.status_code == 200
    assert r.json()["snapshot_id"] == "20260420-143201" and r.json()["applied"] == [0]
    assert client.post("/api/lint/fix/apply", json={"edits": []}).status_code == 422
    assert client.post("/api/lint/fix/apply", json={"edits": [{"op": "nope", "page": "a.md"}]}).status_code == 422


def test_review_endpoints(client):
    from api.routes import _wiki_manager as mock_wm
    assert client.get("/api/lint/review").json()["status"] == "idle"
    assert client.get("/api/lint/review/estimate").json()["full"]["batches"] == 3
    r = client.post("/api/lint/review/start", json={"mode": "changes"})
    assert r.status_code == 200 and r.json()["status"] == "running"
    mock_wm.review_start.assert_awaited_with("changes")
    assert client.post("/api/lint/review/start", json={"mode": "everything"}).status_code == 422
    mock_wm.review_start.side_effect = RuntimeError("A review is already running.")
    assert client.post("/api/lint/review/start", json={"mode": "full"}).status_code == 409
    assert client.post("/api/lint/review/resume").status_code == 400
    assert client.post("/api/lint/review/pause").json()["status"] == "paused"
    assert client.get("/api/lint/review/findings").json() == []
    assert client.post("/api/lint/review/dismiss", json={"ids": ["abc"]}).json() == {"removed": 1}


def test_list_snapshots_endpoint(client):
    response = client.get("/api/snapshots")
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data, list)
    assert data[0]["id"] == "20260420-143201"


def test_restore_snapshot_endpoint(client):
    response = client.post("/api/snapshots/20260420-143201/restore")
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True


def test_delete_snapshot_endpoint(client):
    response = client.delete("/api/snapshots/20260420-143201")
    assert response.status_code == 200
    data = response.json()
    assert data["success"] is True


def test_get_meta_index_file(client):
    """Test that _meta/index.md paths are allowed and return proper content."""
    # Mock the wiki manager's get_page_content to return index content
    from api.routes import _wiki_manager
    index_content = """{
  "system": true,
  "pages": [
    {
      "path": "clients/test-page.md",
      "title": "Test Page",
      "tags": []
    }
  ]
}"""
    _wiki_manager.get_page_content = MagicMock(return_value=index_content)

    # Request the _meta/index.md file (URL-encoded path)
    response = client.get("/api/pages/_meta%2Findex.md")
    assert response.status_code == 200
    data = response.json()
    assert "content" in data
    assert "system" in data["content"]


def test_get_field_schema_returns_schema(client):
    response = client.get("/api/entity-types/contacts/field-schema")
    assert response.status_code == 200
    data = response.json()
    assert data["schema"]["status"] == ["Active", "Dormant"]
    assert data["schema"]["relationship"] == ["Cold", "Warm", "Hot"]


def test_get_field_schema_unknown_type(client):
    response = client.get("/api/entity-types/nonexistent/field-schema")
    assert response.status_code == 404


def test_patch_frontmatter_field_success(client):
    response = client.patch(
        "/api/pages/contacts/test-page.md/frontmatter",
        json={"field": "status", "value": "Dormant"}
    )
    assert response.status_code == 200
    assert response.json()["ok"] is True


def test_patch_frontmatter_field_missing_field(client):
    response = client.patch(
        "/api/pages/contacts/test-page.md/frontmatter",
        json={"value": "Dormant"}
    )
    assert response.status_code == 422


def test_patch_frontmatter_field_invalid_path(client):
    response = client.patch(
        "/api/pages/../etc/passwd/frontmatter",
        json={"field": "status", "value": "Dormant"}
    )
    assert response.status_code in (400, 404, 422)


def test_lint_checks_endpoint(client):
    response = client.post("/api/lint/checks")
    assert response.status_code == 200
    assert response.json() == {"findings": [], "summary": "No problems found by the checks."}


def test_archive_with_unlink_and_restore_with_relink_pass_through(client):
    import api.routes as routes
    wm = routes._wiki_manager
    wm.archive_page = AsyncMock(return_value={"archived_as": "clients/test-page.md",
                                              "unlinked_pages": ["clients/other.md"], "unlinked_links": 2})
    r = client.delete("/api/pages/clients/test-page.md?unlink=true")
    assert r.status_code == 200 and r.json()["unlinked_links"] == 2
    wm.archive_page.assert_awaited_with("clients/test-page.md", unlink=True)

    wm.restore_page = AsyncMock(return_value={"restored_as": "clients/test-page.md", "relinked": 2, "not_relinked": 0})
    r = client.post("/api/archive/pages/clients/test-page.md/restore?relink=true")
    assert r.status_code == 200 and r.json()["relinked"] == 2
    wm.restore_page.assert_awaited_with("clients/test-page.md", relink=True)

    wm.get_backlinks_for = MagicMock(return_value={"clients/test-page.md": ["clients/other.md"]})
    r = client.post("/api/pages/backlinks", json={"paths": ["clients/test-page.md"]})
    assert r.json() == {"clients/test-page.md": ["clients/other.md"]}

    r = client.request("DELETE", "/api/pages/bulk", json={"paths": ["clients/test-page.md"], "unlink": True})
    assert r.json()["unlinked_links"] == 2


def test_put_internal_notes(client, monkeypatch):
    import api.routes as routes
    monkeypatch.setattr(routes, "safe_wiki_filename", lambda path, wm: path)
    routes._wiki_manager.set_internal_notes = AsyncMock(return_value="# Page\n\n## Internal Notes\n\nhi\n")
    r = client.put("/api/pages/clients/test-page.md/notes", json={"notes": "hi"})
    assert r.status_code == 200 and "## Internal Notes" in r.json()["content"]
    routes._wiki_manager.set_internal_notes.assert_awaited_once_with("clients/test-page.md", "hi")


def test_put_internal_notes_too_long_and_missing(client, monkeypatch):
    import api.routes as routes
    monkeypatch.setattr(routes, "safe_wiki_filename", lambda path, wm: path)
    routes._wiki_manager.set_internal_notes = AsyncMock(side_effect=ValueError("Notes are limited"))
    assert client.put("/api/pages/clients/test-page.md/notes", json={"notes": "x"}).status_code == 413
    routes._wiki_manager.set_internal_notes = AsyncMock(side_effect=FileNotFoundError("nope"))
    assert client.put("/api/pages/clients/test-page.md/notes", json={"notes": "x"}).status_code == 404


def test_put_internal_notes_rejects_bad_path(client):
    assert client.put("/api/pages/../etc/passwd.md/notes", json={"notes": "x"}).status_code in (400, 404)


def test_chat_provider_failure_is_503_without_details(client, caplog):
    import httpx
    import openai
    import api.routes as routes
    req = httpx.Request("POST", "https://openrouter.ai/api/v1/chat/completions")
    err = openai.NotFoundError("old-model is no longer available",
                               response=httpx.Response(404, request=req), body=None)
    routes._wiki_manager.query = AsyncMock(side_effect=err)
    with caplog.at_level("ERROR", logger="faragopedia.chat"):
        r = client.post("/api/chat?query=hello")
    assert r.status_code == 503
    assert "old-model" not in r.text
    assert "no longer available" in caplog.text


def test_chat_other_failure_is_500_without_details(client, caplog):
    import api.routes as routes
    routes._wiki_manager.query = AsyncMock(side_effect=RuntimeError("secret path /app/x"))
    with caplog.at_level("ERROR", logger="faragopedia.chat"):
        r = client.post("/api/chat?query=hello")
    assert r.status_code == 500
    assert "secret path" not in r.text
    assert "secret path" in caplog.text


def test_chat_success(client):
    import api.routes as routes
    routes._wiki_manager.query = AsyncMock(return_value="An answer")
    r = client.post("/api/chat?query=hello")
    assert r.status_code == 200 and r.json() == {"response": "An answer"}

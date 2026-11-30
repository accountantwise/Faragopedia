"""Lint fixes as small edits (agent/fix_edits.py, roadmap 12 part 2).
Invented names only: this repo is public."""
import pytest
import yaml
from unittest.mock import MagicMock, patch

from agent import fix_edits, wiki_checks
from agent.fix_edits import EditError
from agent.wiki_manager import WikiManager, FixEdit

PAGE = """---
name: "Example Co"
status: Prospect
brands:
  - One
  - Two
last_job_date: 2021-03-04
notes: ''
---

# Example Co

Works with [[contacts/ann-test|Ann]] and [[contacts/ann-test#Jobs]].
See [[Example-Shoot]] and [[events/gone]].
"""


def name(path):
    return path.removesuffix(".md").rsplit("/", 1)[-1].replace("-", " ").title()


def fm(text):
    return yaml.safe_load(text.split("---")[1])


def test_set_field_changes_only_that_field():
    out = fix_edits.set_field(PAGE, "last_job_date", "2024-05-01")
    assert fm(out)["last_job_date"] == "2024-05-01"
    assert out.replace('last_job_date: "2024-05-01"', "last_job_date: 2021-03-04") == PAGE


def test_set_field_replaces_a_block_list_and_adds_a_missing_field():
    out = fix_edits.set_field(PAGE, "brands", '["One", "Three"]')
    assert fm(out)["brands"] == ["One", "Three"] and "  - Two" not in out
    out = fix_edits.set_field(out, "website", "https://example.com")
    assert fm(out)["website"] == "https://example.com" and fm(out)["name"] == "Example Co"
    assert out.endswith(PAGE.split("---", 2)[2])  # body untouched


def test_set_field_refuses_broken_frontmatter_and_bad_names():
    with pytest.raises(EditError):
        fix_edits.set_field('---\nname: "A\n---\nx', "name", "A")
    with pytest.raises(EditError):
        fix_edits.set_field(PAGE, "bad name:", "x")
    with pytest.raises(EditError):
        fix_edits.set_field("# no fields\n", "name", "x")


def test_replace_text_needs_exactly_one_match():
    assert "Works with Ann" in fix_edits.replace_text(PAGE, "Works with [[contacts/ann-test|Ann]]", "Works with Ann")
    with pytest.raises(EditError, match="isn't on the page"):
        fix_edits.replace_text(PAGE, "nowhere", "x")
    with pytest.raises(EditError, match="2 times"):
        fix_edits.replace_text(PAGE, "contacts/ann-test", "x")


def test_retarget_link_keeps_heading_and_alias():
    out = fix_edits.retarget_link(PAGE, "contacts/ann-test", "contacts/ann-tester")
    assert "[[contacts/ann-tester|Ann]]" in out and "[[contacts/ann-tester#Jobs]]" in out
    out = fix_edits.retarget_link(PAGE, "Example-Shoot", "callsheets/example-shoot")
    assert "[[callsheets/example-shoot]]" in out
    with pytest.raises(EditError):
        fix_edits.retarget_link(PAGE, "contacts/nobody", "contacts/x")


def test_remove_link_uses_alias_else_name():
    out = fix_edits.remove_link(PAGE, "events/gone", "Gone Show")
    assert "See [[Example-Shoot]] and Gone Show." in out
    out = fix_edits.remove_link(PAGE, "contacts/ann-test", "Ann Test")
    assert "Works with Ann and Ann Test." in out


def test_apply_keeps_crlf_and_create_page_rules():
    crlf = PAGE.replace("\n", "\r\n")
    out = fix_edits.apply(crlf, {"op": "set_field", "field": "status", "value": "Active"}, name)
    assert "\r\n" in out and "status: \"Active\"\r\n" in out
    assert fix_edits.apply(None, {"op": "create_page", "content": "# New"}, name) == "# New\n"
    with pytest.raises(EditError):
        fix_edits.apply(PAGE, {"op": "create_page", "content": "# New"}, name)
    with pytest.raises(EditError):
        fix_edits.apply(None, {"op": "replace_text", "old": "a", "new": "b"}, name)


def test_diff_shows_changed_lines():
    d = fix_edits.diff("a\nb\nc\nd\ne\nf", "a\nb\nC\nd\ne\nf")
    assert d == [" b", "-c", "+C", " d"]


# ---- WikiManager: validation, preview, apply -------------------------------------------

@pytest.fixture
def wm(tmp_path):
    w = tmp_path / "wiki"
    for path, text in {
        "companies/example-co.md": PAGE,
        "contacts/ann-test.md": '---\nname: "Ann Test"\n---\n\n[[companies/example-co]]\n',
        "callsheets/example-shoot.md": "---\nshoot_end: 2024-05-01\n---\n\n[[companies/example-co]]\n",
    }.items():
        p = w / path
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    with patch("agent.wiki_manager.WikiManager._init_llm", return_value=MagicMock()):
        return WikiManager(sources_dir=str(tmp_path / "sources"), wiki_dir=str(w),
                           archive_dir=str(tmp_path / "archive"), snapshots_dir=str(tmp_path / "snaps"))


@pytest.mark.parametrize("page", ["../x.md", "index.md", "_meta/index.md", "companies/_type.md", "/etc/passwd"])
def test_edits_outside_pages_are_refused(wm, page):
    [p] = wm.preview_edits([FixEdit(op="replace_text", page=page, old="a", new="b")])
    assert not p.ok


def test_create_page_needs_an_existing_section(wm):
    [bad, good] = wm.preview_edits([
        FixEdit(op="create_page", page="nosuch/x.md", content="# X"),
        FixEdit(op="create_page", page="contacts/new-person", content="# X"),
    ])
    assert not bad.ok and "no 'nosuch' section" in bad.error
    assert good.ok and good.edit.page == "contacts/new-person.md"


def test_retarget_link_needs_a_target_that_exists(wm):
    [p] = wm.preview_edits([FixEdit(op="retarget_link", page="companies/example-co.md",
                                    target="Example-Shoot", new_target="callsheets/nope")])
    assert not p.ok and "doesn't exist" in p.error


@pytest.mark.asyncio
async def test_apply_skips_an_edit_whose_text_changed_since_the_preview(wm):
    edits = [FixEdit(op="replace_text", page="contacts/ann-test.md", old="[[companies/example-co]]", new="Example Co"),
             FixEdit(op="set_field", page="companies/example-co.md", field="status", value="Active Client")]
    assert all(p.ok for p in wm.preview_edits(edits))
    page = wm.wiki_dir + "/contacts/ann-test.md"
    with open(page, "w") as f:
        f.write("---\nname: Ann Test\n---\nEdited by hand.\n")
    report = await wm.apply_edits(edits)
    assert report.applied == [1] and report.files_changed == ["companies/example-co.md"]
    assert "isn't on the page" in report.skipped[0]
    assert open(page).read().endswith("Edited by hand.\n")
    assert report.snapshot_id


@pytest.mark.asyncio
async def test_apply_with_nothing_valid_writes_no_snapshot(wm, tmp_path):
    report = await wm.apply_edits([FixEdit(op="replace_text", page="contacts/ann-test.md", old="zzz", new="y")])
    assert report.applied == [] and report.snapshot_id == ""
    assert not (tmp_path / "snaps").exists() or not list((tmp_path / "snaps").iterdir())


# ---- quick fixes from the checks -------------------------------------------------------

def test_checks_attach_quick_fixes_that_apply_cleanly(wm):
    findings = {f["check"] + ":" + f["page"] + ":" + f.get("quick_fix", ""): f
                for f in wiki_checks.run_checks(wm.wiki_dir) if f["edits"]}
    assert set(findings) == {
        "broken_link:companies/example-co.md:Fix the link",
        "broken_link:companies/example-co.md:Make plain text",
        "last_job_date:companies/example-co.md:Set to 2024-05-01",
    }
    edits = [FixEdit(**e) for f in findings.values() for e in f["edits"]]
    previews = wm.preview_edits(edits)
    assert all(p.ok for p in previews), [p.error for p in previews]
    with open(wm.wiki_dir + "/companies/example-co.md") as f:
        before = f.read()
    final = before
    for e in edits:
        final = fix_edits.apply(final, e.model_dump(), wm._display_name)
    assert "[[callsheets/example-shoot]]" in final and "[[events/gone]]" not in final and "Gone" in final
    assert fm(final)["last_job_date"] == "2024-05-01"

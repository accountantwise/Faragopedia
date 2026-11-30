"""Whole-wiki checks in code (agent/wiki_checks.py, roadmap 12 part 1).
Invented names only: this repo is public."""
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from agent import wiki_checks
from agent.wiki_manager import WikiManager, LintFinding


def _page(root, path, text):
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


COMPANY_TYPE = """name: Companies
singular: company
fields:
- name: name
  type: string
  required: true
- name: status
  type: enum
  values: [Prospect, Active Client]
- name: company_size
  type: integer
- name: last_job_date
  type: date
"""
CONTACT_TYPE = "name: Contacts\nsingular: contact\nfields:\n- name: name\n  type: string\n  required: true\n"


@pytest.fixture
def wiki(tmp_path):
    w = tmp_path / "wiki"
    _page(w, "companies/_type.yaml", COMPANY_TYPE)
    _page(w, "contacts/_type.yaml", CONTACT_TYPE)
    _page(w, "companies/example-co.md", '---\nname: "Example Co"\nstatus: Prospect\n---\n\n[[contacts/ann-test]]\n')
    _page(w, "contacts/ann-test.md", '---\nname: "Ann Test"\n---\n\nWorks at [[companies/example-co]].\n')
    _page(w, "index.md", "[[companies/nowhere]]\n")  # generated pages are not checked
    _page(w, "_meta/index.md", "[[companies/nowhere]]\n")
    return w


def _checks(w, check=None):
    out = wiki_checks.run_checks(str(w))
    return [f for f in out if check is None or f["check"] == check]


def test_clean_wiki_has_no_findings(wiki):
    assert _checks(wiki) == []


def test_every_finding_is_a_valid_rule_finding(wiki):
    _page(wiki, "contacts/lonely.md", '---\nname: "Lonely"\n---\n[[companies/gone]]\n')
    found = _checks(wiki)
    assert found
    for f in found:
        assert f["source"] == "rule" and f["fix_confidence"] == "needs_source"
        LintFinding(**f)


def test_broken_links_including_aliases_and_missing_folder(wiki):
    _page(wiki, "contacts/bob-test.md",
          '---\nname: "Bob Test"\n---\n[[companies/gone|Gone Ltd]] [[events/old-show]] [[example-co]] '
          '[[contacts/ann-test#Overview]] [[contacts/ann-test.md]]\n')
    found = _checks(wiki, "broken_link")
    descs = " ".join(f["description"] for f in found)
    assert "do not exist: companies/gone, events/old-show." in descs
    assert "[[example-co]] has no folder; it probably means [[companies/example-co]]" in descs
    assert "ann-test" not in descs  # heading and .md forms resolve
    assert all(f["page"] == "contacts/bob-test.md" for f in found)


def test_orphans(wiki):
    _page(wiki, "companies/lonely-co.md", '---\nname: "Lonely Co"\n---\n')
    _page(wiki, "companies/self-ref.md", '---\nname: "Self Ref"\n---\n[[companies/self-ref]]\n')
    pages = {f["page"] for f in _checks(wiki, "orphan")}
    assert pages == {"companies/lonely-co.md", "companies/self-ref.md"}


def test_frontmatter_that_does_not_parse_and_empty_required_field(wiki):
    _page(wiki, "companies/and-co.md", "---\nname: & Co\n---\n[[contacts/ann-test]]\n")
    _page(wiki, "companies/colon.md", "---\nname: BRAND: THE SHOW\n---\n")
    _page(wiki, "contacts/no-name.md", '---\nname: ""\n---\n[[companies/example-co]]\n')
    found = _checks(wiki, "frontmatter")
    bad = {f["page"] for f in found if f["severity"] == "error"}
    assert bad == {"companies/and-co.md", "companies/colon.md"}
    assert any(f["page"] == "contacts/no-name.md" and "'name' is empty" in f["description"] for f in found)


def test_field_values_are_reported_once_per_field(wiki):
    for i in range(3):
        _page(wiki, f"companies/co-{i}.md",
              f'---\nname: "Co {i}"\nstatus: Maybe\ncompany_size: "about 50"\nlast_job_date: "last spring"\n---\n')
    _page(wiki, "companies/ok.md", '---\nname: "OK"\nstatus: active client\ncompany_size: "~1,200"\n'
                                   'last_job_date: 2025-01-02\n---\n')
    found = _checks(wiki, "field_values")
    assert len(found) == 3  # status, company_size, last_job_date: one finding each
    status = next(f for f in found if "'status'" in f["description"])
    assert "3 page(s)" in status["description"] and "'Maybe' ×3" in status["description"]
    assert "Allowed: Prospect, Active Client" in status["description"]
    assert not any("companies/ok" in f["description"] for f in found)


def test_duplicates(wiki):
    _page(wiki, "contacts/maria-testa.md", '---\nname: "Maria Testa"\n---\n')
    _page(wiki, "contacts/maria-testa-lopez.md", '---\nname: "Maria Testa Lopez"\n---\n')
    _page(wiki, "contacts/jo-example.md", '---\nname: "Jo Example"\n---\n')
    _page(wiki, "contacts/jo-example-nick.md", '---\nname: "Jo Example (Jojo)"\n---\n')
    _page(wiki, "companies/print-house.md", '---\nname: "Print House"\n---\n')
    _page(wiki, "companies/print-houses.md", '---\nname: "Print Houses"\n---\n')
    # a regional edition and a bracketed region are different companies
    _page(wiki, "companies/glossy-mag.md", '---\nname: "Glossy Mag"\n---\n')
    _page(wiki, "companies/glossy-mag-au.md", '---\nname: "Glossy Mag AU"\n---\n')
    _page(wiki, "companies/brand-x-korea.md", '---\nname: "Example Co (Korea)"\n---\n')
    # callsheets repeat the client's name by design
    _page(wiki, "callsheets/0001-example-co.md", '---\nname: "Example Co"\n---\n')
    _page(wiki, "callsheets/0002-example-co.md", '---\nname: "Example Co"\n---\n')
    descs = [f["description"] for f in _checks(wiki, "duplicate")]
    assert len(descs) == 3, descs
    assert any("Maria Testa" in d and "Maria Testa Lopez" in d for d in descs)
    assert any("Jo Example (Jojo)" in d for d in descs)
    assert any("Print Houses" in d for d in descs)


def test_company_last_job_date_against_callsheets(wiki):
    sheet = "---\nname: Job\nshoot_start: 2025-03-01\nshoot_end: 2025-03-04\n---\n[[companies/{}]]\n"
    _page(wiki, "callsheets/0100-job.md", sheet.format("example-co"))
    _page(wiki, "callsheets/0101-job.md", sheet.format("farago-projects"))
    _page(wiki, "companies/farago-projects.md", '---\nname: "Farago Projects"\n---\n')
    _page(wiki, "companies/up-to-date.md", '---\nname: "Up To Date"\nlast_job_date: 2025-03-04\n---\n')
    _page(wiki, "callsheets/0102-job.md", sheet.format("up-to-date"))
    found = _checks(wiki, "last_job_date")
    assert [f["page"] for f in found] == ["companies/example-co.md"]
    assert "ended 2025-03-04" in found[0]["description"]


def _manager(tmp_path, wiki):
    schema = tmp_path / "schema"
    schema.mkdir()
    (schema / "SCHEMA.md").write_text("# Schema")
    (schema / "company_profile.md").write_text("# Profile")
    with patch("agent.wiki_manager.WikiManager._init_llm", return_value=MagicMock()):
        return WikiManager(sources_dir=str(tmp_path / "sources"), wiki_dir=str(wiki), schema_dir=str(schema))


def test_run_checks_report(tmp_path, wiki):
    _page(wiki, "companies/lonely-co.md", '---\nname: "Lonely Co"\n---\n')
    report = _manager(tmp_path, wiki).run_checks()
    assert [f.check for f in report.findings] == ["orphan"]
    assert report.summary.startswith("1 finding(s) from the checks")
    assert all(f.source == "rule" for f in report.findings)


@pytest.mark.asyncio
async def test_lint_skips_the_ai_review_when_the_wiki_is_too_big(tmp_path, wiki):
    m = _manager(tmp_path, wiki)
    with patch("agent.wiki_manager.LINT_MAX_TOKENS", 10), \
            patch.object(m, "_run_lint_llm", new_callable=AsyncMock) as llm:
        report = await m.lint()
    llm.assert_not_called()
    assert "AI review skipped" in report.summary


@pytest.mark.asyncio
async def test_rule_findings_never_reach_the_llm_fixer(tmp_path, wiki):
    m = _manager(tmp_path, wiki)
    f = LintFinding(severity="error", page="contacts/x.md", description="Links to 1 page(s) that do not exist",
                    fix_confidence="needs_source", check="broken_link", source="rule")
    with patch.object(m, "_run_fix_llm", new_callable=AsyncMock) as fixer:
        report = await m.fix_lint_findings([f])
    fixer.assert_not_called()
    assert report.files_changed == []

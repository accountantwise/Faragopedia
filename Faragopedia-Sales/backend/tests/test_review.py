"""Batched, incremental AI review (roadmap 12 part 3, ADR 0014).
Invented names only: this repo is public."""
import asyncio
from unittest.mock import MagicMock, patch

import pytest
from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda

from agent import review_batches as rb
from agent import review_job
from agent.review_job import ReviewRunner
from agent.wiki_manager import WikiManager, _AiLintReport, LintFindingBase


def _page(root, path, text):
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")


@pytest.fixture
def wiki(tmp_path):
    w = tmp_path / "ws" / "wiki"
    _page(w, "contacts/_type.yaml", "name: Contacts\nsingular: contact\n")
    _page(w, "companies/example-co.md", '---\nname: "Example Co"\n---\n\nPeople: [[contacts/ann-test]], [[contacts/bo-sample]].\n')
    _page(w, "companies/other-co.md", '---\nname: "Other Co"\n---\n\nWorked on [[callsheets/0001-shoot]].\n')
    _page(w, "callsheets/0001-shoot.md", "---\nshoot_end: 2024-05-01\n---\n\n" + "Crew list. " * 200
          + "\n[[contacts/ann-test]] [[contacts/cy-crew]] [[companies/example-co]]\n")
    _page(w, "contacts/ann-test.md", '---\nname: "Ann Test"\ncompany: Example Co\n---\n\nProducer.\n')
    _page(w, "contacts/bo-sample.md", '---\nname: "Bo Sample"\n---\n\nArt director.\n')
    _page(w, "contacts/cy-crew.md", '---\nname: "Cy Crew"\n---\n\nGaffer.\n')
    _page(w, "contacts/di-alone.md", '---\nname: "Di Alone"\n---\n\nNobody links here.\n')
    return w


def by_id(batches):
    return {b["id"]: b for b in batches}


# ---- batches ---------------------------------------------------------------------------

def test_batches_anchor_people_in_full_others_as_summary(wiki):
    b = by_id(rb.build_batches(str(wiki)))
    assert set(b) == {"callsheets/0001-shoot", "companies/example-co", "companies/other-co", "loose:contacts#1"}
    shoot = {r: m for r, m, _t in b["callsheets/0001-shoot"]["pages"]}
    assert shoot == {"callsheets/0001-shoot": "full", "contacts/ann-test": "full", "contacts/cy-crew": "full",
                     "companies/example-co": "summary", "companies/other-co": "summary"}
    other = {r: m for r, m, _t in b["companies/other-co"]["pages"]}
    assert other == {"companies/other-co": "full", "callsheets/0001-shoot": "summary"}
    # The summary of a long callsheet is cut short.
    summ = dict((r, t) for r, _m, t in b["companies/other-co"]["pages"])["callsheets/0001-shoot"]
    assert len(summ) < 800 and summ.rstrip().endswith("…")
    # A contact nothing but itself links to is still reviewed.
    assert [r for r, _m, _t in b["loose:contacts#1"]["pages"]] == ["contacts/di-alone"]


def test_every_page_is_in_full_somewhere(wiki):
    full = {r for b in rb.build_batches(str(wiki)) for r, m, _t in b["pages"] if m == "full"}
    assert full == {"companies/example-co", "companies/other-co", "callsheets/0001-shoot",
                    "contacts/ann-test", "contacts/bo-sample", "contacts/cy-crew", "contacts/di-alone"}


def test_a_big_neighbourhood_is_split_and_repeats_the_anchor(wiki):
    for i in range(30):
        _page(wiki, f"contacts/p{i:02d}.md", f'---\nname: "P {i}"\n---\n\n' + "Notes. " * 60
              + "\n[[companies/example-co]]\n")
    parts = [b for b in rb.build_batches(str(wiki), budget=2500) if b["anchor"] == "companies/example-co"]
    assert len(parts) > 2 and parts[1]["id"] == "companies/example-co#2"
    assert all(b["tokens"] <= 2500 for b in parts)
    assert parts[1]["pages"][0][:2] == ("companies/example-co", "summary")
    people = [r for b in parts for r, m, _t in b["pages"] if r.startswith("contacts/p")]
    assert len(people) == 30 and len(set(people)) == 30


def test_fingerprint_changes_only_for_batches_holding_the_edited_page(wiki):
    before = {b["id"]: b["fingerprint"] for b in rb.build_batches(str(wiki))}
    _page(wiki, "contacts/cy-crew.md", '---\nname: "Cy Crew"\n---\n\nBest boy.\n')
    after = {b["id"]: b["fingerprint"] for b in rb.build_batches(str(wiki))}
    assert {k for k in before if before[k] != after[k]} == {"callsheets/0001-shoot"}


# ---- runner ----------------------------------------------------------------------------

def fake_review(found_on=None, fail=False, calls=None):
    async def review(batch):
        if calls is not None:
            calls.append(batch["id"])
        if fail:
            raise RuntimeError("401 No auth credentials found")
        if found_on and batch["id"] == found_on:
            return ([{"severity": "warning", "page": "contacts/ann-test.md", "description": "Company differs",
                      "fix_confidence": "full", "fix_description": "x", "check": "ai", "source": "ai"}], 1000, 100)
        return [], 1000, 100
    return review


async def wait(runner):
    if runner.task:
        await runner.task


@pytest.mark.asyncio
async def test_full_then_changes_only_sends_what_changed(wiki):
    r = ReviewRunner(str(wiki.parent / "review"))
    calls = []
    await r.start("full", str(wiki), fake_review("callsheets/0001-shoot", calls=calls))
    await wait(r)
    s = r.status()
    assert s["status"] == "done" and s["done"] == 4 and s["tokens_in"] == 4000 and s["last_full_at"]
    [f] = r.findings()
    assert f["id"] and f["batch"] == "callsheets/0001-shoot"

    calls.clear()
    s = await r.start("changes", str(wiki), fake_review(calls=calls))
    assert s["status"] == "done" and "Nothing has changed" in s["message"] and calls == []

    _page(wiki, "contacts/ann-test.md", '---\nname: "Ann Test"\ncompany: Other Co\n---\n\nProducer.\n')
    est = r.estimate(rb.build_batches(str(wiki)), "anthropic/claude-haiku-4.5")
    assert est["changes"]["batches"] == 2 and est["full"]["batches"] == 4 and est["changes"]["cost"] > 0
    await r.start("changes", str(wiki), fake_review(calls=calls))
    await wait(r)
    assert sorted(calls) == ["callsheets/0001-shoot", "companies/example-co"]
    # Re-reviewed batch replaced its old finding (none this time).
    assert r.findings() == []
    assert r.status()["last_full_at"]  # kept from the full run


@pytest.mark.asyncio
async def test_failures_in_a_row_stop_the_run(wiki, monkeypatch):
    monkeypatch.setattr(review_job, "MAX_FAILURES_IN_A_ROW", 2)
    monkeypatch.setattr(review_job, "CONCURRENCY", 1)
    r = ReviewRunner(str(wiki.parent / "review"))
    calls = []
    await r.start("full", str(wiki), fake_review(fail=True, calls=calls))
    await wait(r)
    s = r.status()
    assert s["status"] == "failed" and "No auth credentials" in s["message"]
    assert len(calls) == 2 and s["remaining"] == 4


@pytest.mark.asyncio
async def test_token_limit_pauses_and_resume_finishes(wiki, monkeypatch):
    monkeypatch.setattr(review_job, "MAX_TOKENS", 2000)
    monkeypatch.setattr(review_job, "CONCURRENCY", 1)
    r = ReviewRunner(str(wiki.parent / "review"))
    await r.start("full", str(wiki), fake_review())
    await wait(r)
    s = r.status()
    assert s["status"] == "paused" and "token limit" in s["message"] and s["done"] == 2 and s["remaining"] == 2
    monkeypatch.setattr(review_job, "MAX_TOKENS", 10 ** 9)
    await r.resume(str(wiki), fake_review())
    await wait(r)
    assert r.status()["status"] == "done" and r.status()["done"] == 4


@pytest.mark.asyncio
async def test_pause_stops_before_the_next_batch(wiki, monkeypatch):
    monkeypatch.setattr(review_job, "CONCURRENCY", 1)
    r = ReviewRunner(str(wiki.parent / "review"))

    async def slow(batch):
        await asyncio.sleep(0.05)
        return [], 10, 1
    await r.start("full", str(wiki), slow)
    await asyncio.sleep(0.01)  # first batch under way
    r.pause()
    await wait(r)
    s = r.status()
    assert s["status"] == "paused" and s["done"] == 1 and s["remaining"] == 3


def test_a_run_interrupted_by_a_restart_shows_as_paused(wiki):
    d = str(wiki.parent / "review")
    ReviewRunner(d)._write("job.json", {"status": "running", "pending": ["a", "b"], "done": 3})
    s = ReviewRunner(d).status()  # a new process: no task
    assert s["status"] == "paused" and "restart" in s["message"] and s["remaining"] == 2


@pytest.mark.asyncio
async def test_dismiss_removes_findings(wiki):
    r = ReviewRunner(str(wiki.parent / "review"))
    await r.start("full", str(wiki), fake_review("companies/example-co"))
    await wait(r)
    [f] = r.findings()
    assert await r.dismiss([f["id"]]) == 1 and r.findings() == []


# ---- WikiManager: the AI call ----------------------------------------------------------

@pytest.mark.asyncio
async def test_review_fn_keeps_findings_on_pages_in_the_batch(wiki):
    report = _AiLintReport(summary="2", findings=[
        LintFindingBase(severity="error", page="contacts/ann-test", description="Role differs: Producer vs PM"),
        LintFindingBase(severity="warning", page="contacts/someone-else.md", description="Made up page"),
        LintFindingBase(severity="warning", page="contacts/ann-test.md", description="The source field says job 4"),
        LintFindingBase(severity="suggestion", page="contacts/ann-test.md", description="Gaffers are typically freelance"),
    ])
    llm = MagicMock()
    llm.with_structured_output.return_value = RunnableLambda(
        lambda _x: {"raw": AIMessage(content="", usage_metadata={"input_tokens": 1234, "output_tokens": 56,
                                                                  "total_tokens": 1290}),
                    "parsed": report, "parsing_error": None})
    with patch("agent.wiki_manager.WikiManager._init_llm", return_value=llm):
        wm = WikiManager(sources_dir=str(wiki.parent / "src"), wiki_dir=str(wiki),
                         archive_dir=str(wiki.parent / "arch"), snapshots_dir=str(wiki.parent / "snap"))
        review = wm._review_fn()
    batch = by_id(rb.build_batches(str(wiki)))["callsheets/0001-shoot"]
    found, tin, tout = await review(batch)
    assert (tin, tout) == (1234, 56)
    assert [f["page"] for f in found] == ["contacts/ann-test.md", "callsheets/0001-shoot.md"]
    assert all(f["source"] == "ai" and f["check"] == "ai" for f in found)
    assert wm.review_dir == str(wiki.parent / "review")

"""Runs the batched AI review in the background (roadmap 12 part 3, ADR 0014).

State lives in `<workspace>/review/` (outside wiki/, so a snapshot restore keeps it):

- state.json     {batch id: {"fp": fingerprint when last reviewed, "at": time}}
- findings.json  {batch id: [finding, ...]}: replaced when a batch is reviewed again
- job.json       the current or last run: status, counts, tokens, pending batch ids

The LLM call is passed in (`review(batch) -> (findings, tokens_in, tokens_out)`), so this
module has no AI code and tests can run it without a model.
"""
from __future__ import annotations

import asyncio
import datetime
import hashlib
import json
import os
from typing import Awaitable, Callable

from agent import review_batches

CONCURRENCY = int(os.getenv("REVIEW_CONCURRENCY", "4"))
MAX_TOKENS = int(os.getenv("REVIEW_MAX_TOKENS", "10000000"))
MAX_FAILURES_IN_A_ROW = 5
# OpenRouter list prices, $ per million tokens (input, output), 2026-12-01. Estimates only;
# REVIEW_PRICE_IN_PER_M / REVIEW_PRICE_OUT_PER_M override them.
PRICES = {
    "anthropic/claude-haiku-4.5": (1.00, 5.00),
    "google/gemini-3.5-flash-lite": (0.30, 2.50),
    "google/gemini-2.5-flash-lite": (0.10, 0.40),
}

ReviewFn = Callable[[dict], Awaitable[tuple[list[dict], int, int]]]


def _now() -> str:
    return datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S")


def price_for(model: str) -> tuple[float, float] | None:
    pin, pout = os.getenv("REVIEW_PRICE_IN_PER_M"), os.getenv("REVIEW_PRICE_OUT_PER_M")
    if pin and pout:
        try:
            return float(pin), float(pout)
        except ValueError:
            pass
    return PRICES.get(model)


def finding_id(batch_id: str, f: dict) -> str:
    return hashlib.sha1(f"{batch_id}\0{f.get('page')}\0{f.get('description')}".encode()).hexdigest()[:12]


class ReviewRunner:
    """One per workspace review folder; survives workspace switches."""
    _registry: dict[str, "ReviewRunner"] = {}

    @classmethod
    def for_dir(cls, review_dir: str) -> "ReviewRunner":
        key = os.path.realpath(review_dir)
        if key not in cls._registry:
            cls._registry[key] = cls(review_dir)
        return cls._registry[key]

    def __init__(self, review_dir: str):
        self.dir = review_dir
        self.task: asyncio.Task | None = None
        self._lock = asyncio.Lock()
        self._pause = False

    # ---- files ---------------------------------------------------------------------------
    def _read(self, name: str, default):
        try:
            with open(os.path.join(self.dir, name), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return default

    def _write(self, name: str, data) -> None:
        os.makedirs(self.dir, exist_ok=True)
        path = os.path.join(self.dir, name)
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(path + ".tmp", path)

    def running(self) -> bool:
        return self.task is not None and not self.task.done()

    # ---- read side -----------------------------------------------------------------------
    def status(self) -> dict:
        job = self._read("job.json", {"status": "idle"})
        if job.get("status") == "running" and not self.running():
            # The process stopped mid-run (restart, deploy). Never resume spending on our own.
            job.update(status="paused", message="Stopped by a restart. Resume to finish the remaining batches.")
            self._write("job.json", job)
        out = {k: v for k, v in job.items() if k != "pending"}
        out["remaining"] = len(job.get("pending", []))
        out["finding_count"] = sum(len(v) for v in self._read("findings.json", {}).values())
        return out

    def estimate(self, batches: list[dict], model: str) -> dict:
        state = self._read("state.json", {})
        due = [b for b in batches if (state.get(b["id"]) or {}).get("fp") != b["fingerprint"]]
        price = price_for(model)

        def plan(bs):
            tin = sum(b["tokens"] for b in bs)
            tout = len(bs) * review_batches.OUTPUT_TOKENS
            cost = round(tin / 1e6 * price[0] + tout / 1e6 * price[1], 4) if price else None
            return {"batches": len(bs), "tokens": tin + tout, "cost": cost}

        job = self._read("job.json", {})
        return {"model": model, "changes": plan(due), "full": plan(batches),
                "reviewed_before": bool(state), "last_full_at": job.get("last_full_at"),
                "max_tokens": MAX_TOKENS}

    def findings(self) -> list[dict]:
        rank = {"error": 0, "warning": 1, "suggestion": 2}
        out = [f for fs in self._read("findings.json", {}).values() for f in fs]
        return sorted(out, key=lambda f: (rank.get(f.get("severity"), 3), f.get("page", "")))

    async def dismiss(self, ids: list[str]) -> int:
        ids = set(ids)
        async with self._lock:
            data = self._read("findings.json", {})
            before = sum(len(v) for v in data.values())
            data = {k: [f for f in v if f.get("id") not in ids] for k, v in data.items()}
            self._write("findings.json", data)
            return before - sum(len(v) for v in data.values())

    # ---- running -------------------------------------------------------------------------
    async def start(self, mode: str, wiki_dir: str, review: ReviewFn) -> dict:
        if mode not in ("changes", "full"):
            raise ValueError("mode must be 'changes' or 'full'")
        if self.running():
            raise RuntimeError("A review is already running.")
        batches = await asyncio.to_thread(review_batches.build_batches, wiki_dir)
        state = self._read("state.json", {})
        due = [b["id"] for b in batches
               if mode == "full" or (state.get(b["id"]) or {}).get("fp") != b["fingerprint"]]
        last_full = self._read("job.json", {}).get("last_full_at")
        job = {"status": "running", "mode": mode, "started_at": _now(), "finished_at": None,
               "total": len(due), "done": 0, "failed": 0, "pending": due,
               "tokens_in": 0, "tokens_out": 0, "new_findings": 0, "message": "",
               "last_full_at": last_full}
        if not due:
            job.update(status="done", finished_at=_now(), message="Nothing has changed since the last review.")
            self._write("job.json", job)
            return self.status()
        self._write("job.json", job)
        self._pause = False
        self.task = asyncio.create_task(self._run(wiki_dir, review))
        return self.status()

    async def resume(self, wiki_dir: str, review: ReviewFn) -> dict:
        if self.running():
            raise RuntimeError("A review is already running.")
        job = self._read("job.json", {})
        if not job.get("pending"):
            raise ValueError("There is no paused review to resume.")
        job.update(status="running", message="", failed=0)
        self._write("job.json", job)
        self._pause = False
        self.task = asyncio.create_task(self._run(wiki_dir, review))
        return self.status()

    def pause(self) -> dict:
        if self.running():
            self._pause = True
            job = self._read("job.json", {})
            job["message"] = "Pausing after the batches in progress…"
            self._write("job.json", job)
        return self.status()

    async def _run(self, wiki_dir: str, review: ReviewFn) -> None:
        job = self._read("job.json", {})
        stop: list[str] = []          # reason the run stopped early, if any
        in_a_row = 0
        try:
            batches = {b["id"]: b for b in await asyncio.to_thread(review_batches.build_batches, wiki_dir)}
            sem = asyncio.Semaphore(CONCURRENCY)

            async def one(bid: str):
                nonlocal in_a_row
                async with sem:
                    if stop or self._pause:
                        return
                    batch = batches.get(bid)
                    if batch is None:  # the anchor was archived or renamed since the run began
                        async with self._lock:
                            job["pending"].remove(bid)
                            job["done"] += 1
                            self._write("job.json", job)
                        return
                    try:
                        found, tin, tout = await review(batch)
                    except Exception as e:  # noqa: BLE001 - recorded, the run goes on
                        async with self._lock:
                            job["failed"] += 1
                            in_a_row += 1
                            job["message"] = f"Last error: {str(e)[:300]}"
                            if in_a_row >= MAX_FAILURES_IN_A_ROW and not stop:
                                stop.append(f"Stopped after {in_a_row} failed batches in a row. Last error: {str(e)[:300]}")
                            self._write("job.json", job)
                        return
                    async with self._lock:
                        in_a_row = 0
                        for f in found:
                            f["id"] = finding_id(bid, f)
                            f["batch"] = bid
                        data = self._read("findings.json", {})
                        if found:
                            data[bid] = found
                        else:
                            data.pop(bid, None)
                        state = self._read("state.json", {})
                        state[bid] = {"fp": batch["fingerprint"], "at": _now()}
                        job["pending"].remove(bid)
                        job["done"] += 1
                        job["tokens_in"] += int(tin)
                        job["tokens_out"] += int(tout)
                        job["new_findings"] += len(found)
                        if job["tokens_in"] + job["tokens_out"] >= MAX_TOKENS and not stop:
                            stop.append(f"Paused at the token limit for one run ({MAX_TOKENS:,}). "
                                        "Resume to continue.")
                        self._write("findings.json", data)
                        self._write("state.json", state)
                        self._write("job.json", job)

            await asyncio.gather(*(one(bid) for bid in list(job["pending"])))
        except Exception as e:  # noqa: BLE001
            stop.append(f"The review stopped: {str(e)[:300]}")
        async with self._lock:
            if stop and stop[0].startswith(("Stopped after", "The review stopped")):
                job.update(status="failed", message=stop[0])
            elif stop or self._pause:
                job.update(status="paused", message=stop[0] if stop else "Paused. Resume to finish the remaining batches.")
            elif job["pending"]:
                job.update(status="paused",
                           message=f"{len(job['pending'])} batch(es) failed. Resume to try them again.")
            else:
                job.update(status="done", finished_at=_now(), message="")
                if job.get("mode") == "full":
                    job["last_full_at"] = job["finished_at"]
            self._write("job.json", job)
        self._pause = False

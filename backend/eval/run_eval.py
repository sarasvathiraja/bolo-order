"""Accuracy check for order interpretation, run on every prompt or parser change.

    python eval/run_eval.py            # rules engine
    GROQ_API_KEY=... python eval/run_eval.py --ai   # AI path (uses the real model)

A line counts as correct when the product (or the set of options asked), quantity and unit all match.
Grow golden.jsonl with real, anonymised voice-note transcripts; aim for 200+.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import ai, seed  # noqa: E402
from app.engine import Catalogue, build_rules  # noqa: E402


class NoStore:
    def log_usage(self, *a, **k):
        pass


def line_ok(got, want):
    if want.get("unclear"):
        return got.get("noise") and got.get("qty") == want["qty"]
    if (got.get("qty"), got.get("unit")) != (want["qty"], want["unit"]):
        return False
    if "ask" in want:
        return set(got.get("ask") or []) == set(want["ask"])
    return got.get("sku") == want["sku"] and not got.get("ask")


def main():
    use_ai = "--ai" in sys.argv
    cat, retailer = Catalogue(seed.product_docs()), seed.RETAILERS[0]
    run = ai.interpret(NoStore()) if use_ai else (lambda t, r, l, c: (build_rules(t, r, l, c), "rules", None))
    lines = passed = cases = cases_ok = 0
    for row in map(json.loads, Path(__file__).with_name("golden.jsonl").read_text().splitlines()):
        got, engine, _ = run(row["text"], retailer, [], cat)
        got = [g for g in got if not g.get("none")] if not row["expect"] else got
        ok = [line_ok(g, w) for g, w in zip(got, row["expect"])] + [False] * abs(len(got) - len(row["expect"]))
        lines += max(len(row["expect"]), len(got))
        passed += sum(ok)
        cases += 1
        cases_ok += all(ok)
        if not all(ok):
            print(f"FAIL [{engine}] {row['text']!r}")
    print(f"engine={'ai' if use_ai else 'rules'} prompt={ai.PROMPT_VERSION} "
          f"line_accuracy={passed}/{lines} ({100 * passed / max(lines, 1):.0f}%) cases={cases_ok}/{cases}")
    return 0 if passed == lines else 1


if __name__ == "__main__":
    sys.exit(main())

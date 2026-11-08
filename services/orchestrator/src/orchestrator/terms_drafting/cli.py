from __future__ import annotations

import argparse
import json
import os
from collections.abc import Sequence
from pathlib import Path

from exposure_reconstruction.repository import JsonFileTreatyDataRepository

from .engine import TermsDraftingEngine


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Terms drafting agent")
    commands = parser.add_subparsers(dest="command", required=True)
    draft_terms = commands.add_parser("draft-terms")
    draft_terms.add_argument("--request", required=True)
    draft_terms.add_argument(
        "--seed",
        action="append",
        required=True,
        help="Seed directory; repeat for separate workflow sources.",
    )
    draft_terms.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    seeds = [
        Path(part)
        for entry in args.seed
        for part in entry.split(os.pathsep)
        if part
    ]
    repository = JsonFileTreatyDataRepository(
        seeds, data_runs_dir=Path(args.out)
    )
    result = TermsDraftingEngine(repository).draft(args.request)
    print(json.dumps(result.to_dict(), indent=2, sort_keys=True))
    if result.document["status"] in {
        "AWAITING_UNDERWRITER_APPROVAL",
        "READY_FOR_RELEASE",
    }:
        return 0
    return 2 if result.document["status"] == "BLOCKED_PRECONDITION" else 1


if __name__ == "__main__":
    raise SystemExit(main())

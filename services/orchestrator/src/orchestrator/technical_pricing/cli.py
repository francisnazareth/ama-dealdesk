from __future__ import annotations

import argparse
import json
import os
from collections.abc import Sequence
from pathlib import Path

from exposure_reconstruction.repository import JsonFileTreatyDataRepository

from .engine import TechnicalPricingEngine


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Technical pricing agent")
    commands = parser.add_subparsers(dest="command", required=True)
    price = commands.add_parser("price")
    price.add_argument("--request", required=True)
    price.add_argument(
        "--seed",
        action="append",
        required=True,
        help="Seed directory; repeat for separate exposure and pricing sources.",
    )
    price.add_argument("--out", required=True)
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
    result = TechnicalPricingEngine(repository).price(args.request)
    print(json.dumps(result.to_dict(), indent=2, sort_keys=True))
    if result.document["status"] == "PRICED":
        return 0
    return 2 if result.document["status"] == "BLOCKED_PRECONDITION" else 1


if __name__ == "__main__":
    raise SystemExit(main())

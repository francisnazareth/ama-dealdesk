from __future__ import annotations

import argparse
import json
from collections.abc import Sequence

from .engine import ExposureReconstructionEngine
from .repository import create_repository


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run deterministic treaty exposure reconstruction."
    )
    parser.add_argument("request_id")
    parser.add_argument(
        "--provider",
        choices=("json", "cosmos"),
        default=None,
        help="Repository provider (default: DATA_PROVIDER or json).",
    )
    args = parser.parse_args(argv)
    result = ExposureReconstructionEngine(
        create_repository(args.provider)
    ).reconstruct(args.request_id)
    print(
        json.dumps(
            result.to_dict(),
            ensure_ascii=False,
            indent=2,
            sort_keys=True,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

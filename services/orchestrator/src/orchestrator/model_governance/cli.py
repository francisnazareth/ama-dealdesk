from __future__ import annotations

import argparse
import json
from pathlib import Path
from collections.abc import Sequence

from .checkpoint import load_checkpoint, save_checkpoint
from .engine import replay_seed


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="governance-replay",
        description="Replay audit events through deterministic governance checks",
    )
    parser.add_argument("seed_positional", nargs="?", type=Path)
    parser.add_argument("out_positional", nargs="?", type=Path)
    parser.add_argument("--events", type=Path)
    parser.add_argument("--seed", dest="seed_option", type=Path)
    parser.add_argument("--out", dest="out_option", type=Path)
    parser.add_argument("--checkpoint", type=Path)
    args = parser.parse_args(argv)
    seed = args.seed_option or args.seed_positional
    out = args.out_option or args.out_positional
    if seed is None or out is None:
        parser.error("--seed and --out are required")
    if args.events and args.events.resolve() != (
        seed / "87_event_stream.jsonl"
    ).resolve():
        parser.error("--events must identify the replay fixture in --seed")
    checkpoint = (
        load_checkpoint(args.checkpoint)
        if args.checkpoint and args.checkpoint.exists()
        else None
    )
    governor = replay_seed(seed, checkpoint=checkpoint)
    out.mkdir(parents=True, exist_ok=True)
    result_path = out / "governance_result.json"
    result_path.write_text(
        json.dumps(governor.result(), indent=2) + "\n",
        encoding="utf-8",
    )
    if args.checkpoint:
        save_checkpoint(governor, args.checkpoint)
    print(f"Final status: {governor.status}")
    for transition in governor.timeline:
        print(
            transition["timestamp"],
            transition["eventId"],
            transition["fromStatus"],
            "->",
            transition["toStatus"],
            transition["action"],
        )
    for finding in governor.findings:
        print(
            finding["findingId"],
            finding["severity"],
            finding["state"],
            "-",
            finding["message"],
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, Mapping

from .engine import Governor, canonical_json


def save_checkpoint(
    governor: Governor, path: str | Path
) -> dict[str, Any]:
    destination = Path(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    state = governor.to_state()
    pending = destination.with_name(f".{destination.name}.pending")
    pending.write_text(canonical_json(state) + "\n", encoding="utf-8")
    os.replace(pending, destination)
    return state


def load_checkpoint(path: str | Path) -> dict[str, Any]:
    with Path(path).open(encoding="utf-8") as handle:
        state: Mapping[str, Any] = json.load(handle)
    return dict(state)


def restore_checkpoint(path: str | Path) -> Governor:
    return Governor.from_state(load_checkpoint(path))

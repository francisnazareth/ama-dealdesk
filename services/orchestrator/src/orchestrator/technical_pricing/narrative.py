from __future__ import annotations

import re
from collections.abc import Callable, Mapping
from typing import Any

NarrativeAdapter = Callable[[Mapping[str, Any]], str]
_NUMBER = re.compile(r"(?<![\w-])(?:€\s*)?(-?\d[\d,]*(?:\.\d+)?)\s*%?")


def fallback_narrative(result: Mapping[str, Any]) -> str:
    layers = result["layers"]
    lines = [
        "Deterministic technical pricing recommendation; underwriter review is required."
    ]
    for layer in layers:
        lines.append(
            f"{layer['layer']}: {layer['recommendation']}; "
            f"technical premium EUR {layer['technicalPremium']}; "
            f"technical ROL {layer['technicalRateOnLine']:.4f}; "
            f"proposed ROL {layer['proposedRateOnLine']:.4f}; "
            f"adequacy {layer['adequacyRatio']:.4f}."
        )
    programme = result["programme"]
    lines.append(
        f"Programme technical premium EUR {programme['technicalPremium']}; "
        f"proposed premium EUR {programme['proposedPremium']}; "
        f"adequacy {programme['adequacyRatio']:.4f}."
    )
    return "\n".join(lines)


def narrative_numbers_are_grounded(
    narrative: str, result: Mapping[str, Any]
) -> bool:
    allowed: set[str] = set()

    def collect(value: Any) -> None:
        if isinstance(value, bool):
            return
        if isinstance(value, int):
            allowed.update({str(value), f"{value:,}"})
        elif isinstance(value, float):
            allowed.update(
                {
                    str(value),
                    f"{value:.4f}",
                    f"{value * 100:g}",
                    f"{value * 100:.1f}",
                    f"{value * 100:.2f}",
                }
            )
        elif isinstance(value, Mapping):
            for child in value.values():
                collect(child)
        elif isinstance(value, (list, tuple)):
            for child in value:
                collect(child)

    collect(result)
    return all(match.group(1) in allowed for match in _NUMBER.finditer(narrative))


def build_narrative(
    result: Mapping[str, Any],
    adapter: NarrativeAdapter | None = None,
) -> tuple[str, bool]:
    if adapter is not None:
        try:
            candidate = adapter(result)
        except Exception:
            candidate = ""
        if candidate and narrative_numbers_are_grounded(candidate, result):
            return candidate, False
    return fallback_narrative(result), adapter is not None

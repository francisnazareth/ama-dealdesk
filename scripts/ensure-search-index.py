"""Ensure the Search index using the intake worker's Python environment."""

from pathlib import Path
import sys

sys.path.insert(
    0,
    str(Path(__file__).resolve().parents[1] / "services" / "submission-intake" / "src" / "submission_intake"),
)

from search_index import main


if __name__ == "__main__":
    main()

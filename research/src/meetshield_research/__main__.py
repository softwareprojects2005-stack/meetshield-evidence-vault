"""Command-line entry point for the local-only research workspace."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Sequence

from .harness import run_synthetic_harness
from .manifest import validate_dataset_records
from .splits import SplitPolicy, validate_splits


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="meetshield-research")
    commands = parser.add_subparsers(dest="command", required=True)

    synthetic = commands.add_parser(
        "synthetic-smoke",
        help="run a software-only synthetic check; it does not evaluate scientific accuracy",
    )
    synthetic.add_argument("--registry", type=Path, required=True)

    manifest = commands.add_parser("validate-manifest", help="validate metadata-only JSON records")
    manifest.add_argument("path", type=Path)

    split = commands.add_parser("validate-splits", help="validate a JSON split manifest")
    split.add_argument("path", type=Path)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    arguments = _parser().parse_args(argv)
    if arguments.command == "synthetic-smoke":
        result = run_synthetic_harness(arguments.registry)
        print(json.dumps({key: value for key, value in result.items() if key != "record_path"}))
        return 0
    if arguments.command == "validate-manifest":
        with arguments.path.open(encoding="utf-8") as manifest_file:
            records = json.load(manifest_file)
        if not isinstance(records, list):
            raise ValueError("Manifest input must be a JSON list of sample records.")
        validate_dataset_records(records)
        print(json.dumps({"status": "VALID", "sample_count": len(records)}))
        return 0
    if arguments.command == "validate-splits":
        with arguments.path.open(encoding="utf-8") as split_file:
            value = json.load(split_file)
        result = validate_splits(value["samples"], SplitPolicy())
        print(json.dumps(result, indent=2))
        return 0 if result["status"] == "PASS" else 2
    raise AssertionError(f"Unhandled command: {arguments.command}")


if __name__ == "__main__":
    raise SystemExit(main())

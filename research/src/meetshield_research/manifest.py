"""Validation and stable serialization for metadata-only sample manifests."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Mapping

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError


_SCHEMA_PATH = Path(__file__).resolve().parents[2] / "schemas" / "dataset_manifest.schema.json"


def load_schema(path: Path = _SCHEMA_PATH) -> dict[str, Any]:
    with path.open(encoding="utf-8") as schema_file:
        schema = json.load(schema_file)
    Draft202012Validator.check_schema(schema)
    return schema


def canonical_json_bytes(value: Any) -> bytes:
    return json.dumps(
        value,
        ensure_ascii=False,
        allow_nan=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")


def validate_dataset_record(record: Mapping[str, Any]) -> None:
    _validate_record(record, Draft202012Validator(load_schema()))


def _validate_record(record: Mapping[str, Any], validator: Draft202012Validator) -> None:
    canonical_json_bytes(record)
    validator.validate(record)


def validate_dataset_records(records: list[Mapping[str, Any]]) -> None:
    if not records:
        raise ValueError("A dataset manifest must contain at least one sample record.")
    validator = Draft202012Validator(load_schema())
    for record in records:
        _validate_record(record, validator)


def assert_finite_numbers(value: Any, path: str = "$") -> None:
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError(f"Non-finite number at {path}.")
    if isinstance(value, Mapping):
        for key, child in value.items():
            assert_finite_numbers(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            assert_finite_numbers(child, f"{path}[{index}]")


__all__ = [
    "ValidationError",
    "assert_finite_numbers",
    "canonical_json_bytes",
    "load_schema",
    "validate_dataset_record",
    "validate_dataset_records",
]

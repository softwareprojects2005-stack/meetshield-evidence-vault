"""Leakage checks for sample-level dataset manifests."""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Mapping, Sequence

from .manifest import canonical_json_bytes, validate_dataset_records


_SPLITS = {"TRAIN", "VALIDATION", "TEST"}
_GROUP_FIELDS = {
    "source_video_id": "source_video_id",
    "original_media_id": "original_media_id",
    "subject_id": "subject_id",
    "file_sha256": "file_sha256",
}


@dataclass(frozen=True)
class SplitPolicy:
    """Declare which grouping keys are required for an auditable split."""

    required_group_keys: tuple[str, ...] = (
        "source_video_id",
        "original_media_id",
        "subject_id",
        "file_sha256",
    )
    disjoint_group_keys: tuple[str, ...] = (
        "source_video_id",
        "original_media_id",
        "subject_id",
        "file_sha256",
    )

    def __post_init__(self) -> None:
        known = set(_GROUP_FIELDS)
        if not set(self.required_group_keys).issubset(known):
            raise ValueError("required_group_keys contains an unsupported grouping key.")
        if not set(self.disjoint_group_keys).issubset(known):
            raise ValueError("disjoint_group_keys contains an unsupported grouping key.")
        if not set(self.required_group_keys).issubset(self.disjoint_group_keys):
            raise ValueError("Every required grouping key must also be checked for overlap.")


def _known_state_value(state: Any) -> str | None:
    if not isinstance(state, Mapping) or state.get("status") != "KNOWN":
        return None
    value = state.get("value")
    return value if isinstance(value, str) and value else None


def _value_for_key(record: Mapping[str, Any], key: str) -> str | None:
    if key == "file_sha256":
        return _known_state_value(record.get(key))
    return _known_state_value(record.get(_GROUP_FIELDS[key]))


def validate_splits(
    records: Sequence[Mapping[str, Any]],
    policy: SplitPolicy = SplitPolicy(),
) -> dict[str, Any]:
    """Return a machine-readable PASS/FAIL/INCOMPLETE split-integrity report."""
    if not records:
        raise ValueError("Cannot validate an empty dataset manifest.")
    materialized = [dict(record) for record in records]
    validate_dataset_records(materialized)

    issues: list[dict[str, Any]] = []
    missing: list[dict[str, str]] = []
    overlaps: list[dict[str, str]] = []
    duplicate_sample_ids: list[str] = []
    duplicate_annotations: list[str] = []

    sample_indexes: dict[str, list[int]] = defaultdict(list)
    annotation_indexes: dict[str, list[str]] = defaultdict(list)
    grouped_values: dict[str, dict[str, set[str]]] = {
        key: defaultdict(set) for key in policy.disjoint_group_keys
    }
    grouped_samples: dict[str, dict[str, list[str]]] = {
        key: defaultdict(list) for key in policy.disjoint_group_keys
    }

    for index, record in enumerate(materialized):
        sample_id = record["sample_id"]
        sample_indexes[sample_id].append(index)
        annotation_hash = hashlib.sha256(canonical_json_bytes(record)).hexdigest()
        annotation_indexes[annotation_hash].append(sample_id)
        split = record["split"]
        if split not in _SPLITS:
            issues.append(
                {
                    "type": "UNASSIGNED_SPLIT",
                    "sample_id": sample_id,
                    "value": split,
                }
            )
        for key in policy.required_group_keys:
            if _value_for_key(record, key) is None:
                missing.append({"sample_id": sample_id, "group_key": key})
        if split in _SPLITS:
            for key in policy.disjoint_group_keys:
                value = _value_for_key(record, key)
                if value is not None:
                    grouped_values[key][value].add(split)
                    grouped_samples[key][value].append(sample_id)

    for sample_id, indexes in sample_indexes.items():
        if len(indexes) > 1:
            duplicate_sample_ids.append(sample_id)
            issues.append({"type": "DUPLICATE_SAMPLE_ID", "sample_id": sample_id})

    for annotation_hash, sample_ids in annotation_indexes.items():
        if len(sample_ids) > 1:
            unique_ids = sorted(set(sample_ids))
            duplicate_annotations.append(annotation_hash)
            issues.append(
                {
                    "type": "DUPLICATE_ANNOTATION",
                    "sample_ids": unique_ids,
                    "annotation_sha256": annotation_hash,
                }
            )

    for key, values in grouped_values.items():
        for value, splits in values.items():
            if len(splits) > 1:
                overlap = {
                    "group_key": key,
                    "group_value": value,
                    "splits": sorted(splits),
                }
                overlaps.append(overlap)
                issues.append({"type": "CROSS_SPLIT_GROUP_OVERLAP", **overlap})

    duplicate_file_hashes: list[str] = []
    for file_hash, sample_ids in grouped_samples.get("file_sha256", {}).items():
        if len(sample_ids) > 1:
            duplicate_file_hashes.append(file_hash)
            issues.append(
                {
                    "type": "DUPLICATE_FILE_HASH",
                    "file_sha256": file_hash,
                    "sample_ids": sorted(set(sample_ids)),
                }
            )

    split_by_sample: dict[str, str] = {}
    for sample_id, indexes in sample_indexes.items():
        if len(indexes) == 1:
            split_by_sample[sample_id] = materialized[indexes[0]]["split"]
    for record in materialized:
        source_split = record["split"]
        for relation in record["derivative_relationships"]:
            related_id = relation["related_sample_id"]
            related_split = split_by_sample.get(related_id)
            if related_split is None:
                missing.append(
                    {
                        "sample_id": record["sample_id"],
                        "group_key": f"derivative_relationship:{related_id}",
                    }
                )
                issues.append(
                    {
                        "type": "UNRESOLVED_DERIVATIVE",
                        "sample_id": record["sample_id"],
                        "related_sample_id": related_id,
                    }
                )
            elif source_split in _SPLITS and related_split in _SPLITS and source_split != related_split:
                overlap = {
                    "group_key": "derivative_relationship",
                    "group_value": f"{record['sample_id']}->{related_id}",
                    "splits": sorted({source_split, related_split}),
                }
                overlaps.append(overlap)
                issues.append({"type": "CROSS_SPLIT_DERIVATIVE_OVERLAP", **overlap})

    if overlaps or duplicate_sample_ids or duplicate_annotations or duplicate_file_hashes:
        status = "FAIL"
    elif missing or any(issue["type"] == "UNASSIGNED_SPLIT" for issue in issues):
        status = "INCOMPLETE"
    else:
        status = "PASS"

    return {
        "report_schema_version": "1.0.0",
        "status": status,
        "safe_for_declared_policy": status == "PASS",
        "checked_splits": ["TRAIN", "VALIDATION", "TEST"],
        "policy": {
            "required_group_keys": list(policy.required_group_keys),
            "disjoint_group_keys": list(policy.disjoint_group_keys),
        },
        "sample_count": len(materialized),
        "duplicate_sample_ids": sorted(duplicate_sample_ids),
        "duplicate_annotation_sha256": sorted(duplicate_annotations),
        "duplicate_file_sha256": sorted(duplicate_file_hashes),
        "overlaps": overlaps,
        "missing_identifiers": missing,
        "issues": issues,
    }

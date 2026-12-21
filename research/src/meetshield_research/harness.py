"""Deterministic synthetic software smoke test; not a scientific benchmark."""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from .manifest import validate_dataset_records
from .metrics import classification_metrics
from .splits import SplitPolicy, validate_splits
from .tracking import (
    ExperimentRegistry,
    capture_hardware_metadata,
    capture_software_metadata,
    sha256_json,
    utc_timestamp,
)


_RESEARCH_ROOT = Path(__file__).resolve().parents[2]
_FIXTURE_PATH = _RESEARCH_ROOT / "manifests" / "examples" / "synthetic_manifest.json"


def run_synthetic_harness(registry_root: Path) -> dict[str, Any]:
    """Validate fixtures and persist one metadata-only run record to local storage."""
    with _FIXTURE_PATH.open(encoding="utf-8") as fixture_file:
        records = json.load(fixture_file)
    validate_dataset_records(records)
    split_report = validate_splits(records, SplitPolicy())
    if split_report["status"] != "PASS":
        raise RuntimeError(f"Synthetic split-integrity fixture did not pass: {split_report['status']}")

    split_manifest = {
        "manifest_path": "manifests/examples/synthetic_manifest.json",
        "samples": [
            {"sample_id": record["sample_id"], "split": record["split"]}
            for record in records
        ],
    }
    config = {
        "fixture_version": "1",
        "purpose": "SOFTWARE_TEST_ONLY",
        "random_seed": 7,
    }
    metrics = classification_metrics(
        [0, 0, 1, 1],
        [0.1, 0.8, 0.4, 0.9],
        calibration_bins=2,
    )
    scalar_metrics = {
        name: metrics[name]
        for name in ("accuracy", "balanced_accuracy", "roc_auc", "pr_auc", "abstention_rate")
    }
    run = {
        "schema_version": "1.0.0",
        "run_id": f"software-smoke-{uuid.uuid4().hex[:12]}",
        "timestamp_utc": utc_timestamp(),
        "milestone": "RESEARCH_MILESTONE_0_1",
        "modality": "SOFTWARE",
        "dataset_name": "SYNTHETIC_SOFTWARE_FIXTURE",
        "dataset_version": "1",
        "split_manifest_sha256": sha256_json(split_manifest),
        "dataset_manifest_sha256": sha256_json(records),
        "preprocessing_version": "not-applicable-software-fixture-v1",
        "model_architecture": "deterministic-metric-fixture-no-model",
        "checkpoint_sha256": None,
        "configuration_sha256": sha256_json(config),
        "random_seed": 7,
        "software": capture_software_metadata(),
        "hardware": capture_hardware_metadata(),
        "execution_settings": {
            "cpu_workers": 1,
            "deterministic": True,
            "accelerator": "NONE",
        },
        "sample_counts": {
            "training": sum(record["split"] == "TRAIN" for record in records),
            "validation": sum(record["split"] == "VALIDATION" for record in records),
            "evaluation": sum(record["split"] == "TEST" for record in records),
        },
        "metrics": scalar_metrics,
        "confidence_intervals": {},
        "abstention_count": 0,
        "failure_counts": {},
        "artifact_references": [],
        "scope": "SOFTWARE_TEST_ONLY",
        "execution_status": "SUCCEEDED",
        "error_details": None,
        "raw_media_included": False,
        "remote_access_used": False,
    }
    run_path = ExperimentRegistry(registry_root).create(run)
    return {
        "status": "SOFTWARE_CHECK_PASSED",
        "run_id": run["run_id"],
        "split_status": split_report["status"],
        "record_path": str(run_path),
        "dataset_manifest_sha256": run["dataset_manifest_sha256"],
        "configuration_sha256": run["configuration_sha256"],
    }

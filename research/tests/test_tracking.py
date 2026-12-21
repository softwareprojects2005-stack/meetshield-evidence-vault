from __future__ import annotations

import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from jsonschema.exceptions import ValidationError

from meetshield_research.tracking import (
    ExperimentRegistry,
    hash_yaml_config,
    load_yaml_config,
    sha256_file,
    sha256_json,
    validate_experiment_run,
)


def _valid_run() -> dict[str, object]:
    digest = "a" * 64
    return {
        "schema_version": "1.0.0",
        "run_id": "unit-test-run",
        "timestamp_utc": "2026-12-17T00:00:00Z",
        "milestone": "TEST",
        "modality": "SOFTWARE",
        "dataset_name": "SYNTHETIC_SOFTWARE_FIXTURE",
        "dataset_version": "1",
        "split_manifest_sha256": digest,
        "dataset_manifest_sha256": digest,
        "preprocessing_version": "test-v1",
        "model_architecture": "no-model",
        "checkpoint_sha256": None,
        "configuration_sha256": digest,
        "random_seed": 1,
        "software": {"python_version": "3.14.7", "dependency_versions": {"test": "1.0"}},
        "hardware": {
            "cpu_model": "test CPU",
            "cpu_logical_cores": 1,
            "gpu_model": None,
            "gpu_memory_bytes": None,
            "gpu_probe_status": "UNAVAILABLE",
            "gpu_probe_error_code": None,
        },
        "execution_settings": {
            "cpu_workers": 1,
            "deterministic": True,
            "accelerator": "NONE",
        },
        "sample_counts": {"training": 1, "validation": 0, "evaluation": 0},
        "metrics": {},
        "confidence_intervals": {},
        "abstention_count": 0,
        "failure_counts": {},
        "artifact_references": [],
        "scope": "SOFTWARE_TEST_ONLY",
        "execution_status": "PLANNED",
        "error_details": None,
        "raw_media_included": False,
        "remote_access_used": False,
    }


class TrackingTests(unittest.TestCase):
    def test_configuration_hash_is_key_order_independent(self) -> None:
        self.assertEqual(sha256_json({"a": 1, "b": [2, 3]}), sha256_json({"b": [2, 3], "a": 1}))
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "config.yaml"
            config.write_text("model: Xception\nseed: 3\n", encoding="utf-8")
            initial_hash = hash_yaml_config(config)
            config.write_text("seed: 3\nmodel: Xception\n", encoding="utf-8")
            self.assertEqual(initial_hash, hash_yaml_config(config))

    def test_yaml_duplicate_keys_are_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "bad.yaml"
            config.write_text("seed: 1\nseed: 2\n", encoding="utf-8")
            with self.assertRaises(ValueError):
                load_yaml_config(config)

    def test_json_hash_rejects_non_finite_values(self) -> None:
        with self.assertRaises(ValueError):
            sha256_json({"metric": float("nan")})

    def test_file_hash_matches_known_sha256(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "metadata.json"
            path.write_text("{}", encoding="utf-8")
            self.assertEqual(sha256_file(path), hashlib.sha256(b"{}").hexdigest())

    def test_run_metadata_requires_hardware_scope_and_non_media_fields(self) -> None:
        run = _valid_run()
        validate_experiment_run(run)
        missing_cpu = copy.deepcopy(run)
        del missing_cpu["hardware"]["cpu_logical_cores"]
        with self.assertRaises(ValidationError):
            validate_experiment_run(missing_cpu)
        raw_media = copy.deepcopy(run)
        raw_media["audio_samples"] = [0.1, 0.2]
        with self.assertRaises(ValueError):
            validate_experiment_run(raw_media)
        secret = copy.deepcopy(run)
        secret["error_details"] = {
            "error_type": "RuntimeError",
            "error_code": "FAILED",
            "summary": "api_key=private",
        }
        secret["execution_status"] = "FAILED"
        with self.assertRaises(ValueError):
            validate_experiment_run(secret)

    def test_registry_is_local_idempotent_and_resumable(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            registry = ExperimentRegistry(Path(directory))
            planned = _valid_run()
            run_path = registry.create(planned)
            self.assertEqual(registry.create(planned), run_path)

            running = copy.deepcopy(planned)
            running["execution_status"] = "RUNNING"
            registry.update(running)
            succeeded = copy.deepcopy(running)
            succeeded["execution_status"] = "SUCCEEDED"
            registry.update(succeeded)
            self.assertEqual(registry.read(planned["run_id"])["execution_status"], "SUCCEEDED")

            changed_config = copy.deepcopy(succeeded)
            changed_config["configuration_sha256"] = "b" * 64
            with self.assertRaises(ValueError):
                registry.update(changed_config)

            conflicting = copy.deepcopy(planned)
            conflicting["milestone"] = "different"
            with self.assertRaises(FileExistsError):
                registry.create(conflicting)

            self.assertEqual(list(Path(directory).glob("*.json")), [run_path])
            self.assertNotIn("audio_samples", json.loads(run_path.read_text(encoding="utf-8")))

    def test_network_paths_and_raw_media_artifacts_are_rejected(self) -> None:
        with self.assertRaises(ValueError):
            ExperimentRegistry(Path(r"\\server\share\research"))
        with tempfile.TemporaryDirectory() as directory:
            run = _valid_run()
            run["artifact_references"] = [
                {"kind": "OTHER", "relative_path": "private/meeting.mp4", "sha256": "a" * 64}
            ]
            with self.assertRaises(ValueError):
                ExperimentRegistry(Path(directory)).create(run)

    def test_artifact_path_traversal_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            run = _valid_run()
            run["artifact_references"] = [
                {"kind": "REPORT", "relative_path": "../outside.json", "sha256": "a" * 64}
            ]
            with self.assertRaises(ValidationError):
                ExperimentRegistry(Path(directory)).create(run)


if __name__ == "__main__":
    unittest.main()

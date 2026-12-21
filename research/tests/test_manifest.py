from __future__ import annotations

import copy
import json
import unittest
from pathlib import Path
from unittest.mock import patch

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError

from meetshield_research.manifest import load_schema, validate_dataset_record, validate_dataset_records
from meetshield_research.tracking import load_yaml_config


_RESEARCH_ROOT = Path(__file__).resolve().parents[1]


class DatasetManifestTests(unittest.TestCase):
    def setUp(self) -> None:
        fixture_path = _RESEARCH_ROOT / "manifests" / "examples" / "synthetic_manifest.json"
        self.records = json.loads(fixture_path.read_text(encoding="utf-8"))

    def test_schema_is_valid_and_accepts_synthetic_examples(self) -> None:
        load_schema()
        validate_dataset_records(self.records)

    def test_batch_validation_loads_the_schema_once(self) -> None:
        with patch(
            "meetshield_research.manifest.load_schema", wraps=load_schema
        ) as schema_loader:
            validate_dataset_records(self.records)
        self.assertEqual(schema_loader.call_count, 1)

    def test_missing_provenance_is_rejected(self) -> None:
        record = copy.deepcopy(self.records[0])
        record["provenance_reference"] = ""
        with self.assertRaises(ValidationError):
            validate_dataset_record(record)

    def test_unknown_and_unavailable_are_explicit_valid_states(self) -> None:
        record = copy.deepcopy(self.records[0])
        record["audio_label"] = "UNKNOWN"
        record["av_manipulation_label"] = "UNAVAILABLE"
        record["subject_id"] = {"status": "UNKNOWN", "value": None}
        record["known_sync_offset_ms"] = {"status": "UNKNOWN", "value": None}
        validate_dataset_record(record)

    def test_invalid_label_is_not_accepted(self) -> None:
        invalid_label = copy.deepcopy(self.records[0])
        invalid_label["audio_label"] = "FAKE"
        with self.assertRaises(ValidationError):
            validate_dataset_record(invalid_label)

    def test_raw_media_fields_and_unversioned_records_are_rejected(self) -> None:
        raw_media = copy.deepcopy(self.records[0])
        raw_media["media_path"] = "private.mp4"
        with self.assertRaises(ValidationError):
            validate_dataset_record(raw_media)
        unversioned = copy.deepcopy(self.records[0])
        unversioned["schema_version"] = "2"
        with self.assertRaises(ValidationError):
            validate_dataset_record(unversioned)

    def test_modality_result_schema_accepts_abstention_without_measurement(self) -> None:
        schema_path = _RESEARCH_ROOT / "schemas" / "modality_result.schema.json"
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)
        Draft202012Validator(schema).validate(
            {
                "schema_version": "1.0.0",
                "result_id": "result-1",
                "run_id": "run-1",
                "modality": "RPPG",
                "dataset_name": "SYNTHETIC_SOFTWARE_FIXTURE",
                "dataset_version": "1",
                "sample_id": "sample-1",
                "subject_id": None,
                "sample_unit": "SESSION",
                "evaluation_scope": "SOFTWARE_TEST_ONLY",
                "result_status": "ABSTAINED",
                "metrics": {"mae": None},
                "uncertainty": {},
                "quality": {
                    "status": "UNAVAILABLE",
                    "coverage": None,
                    "conditions": ["reference signal unavailable"],
                },
                "provenance_reference": "synthetic software fixture",
                "abstention_reason": "No synchronized reference.",
            }
        )

    def test_all_research_configuration_templates_parse_as_yaml(self) -> None:
        config_directory = _RESEARCH_ROOT / "configs"
        configs = sorted(config_directory.glob("*.yaml"))
        self.assertEqual(len(configs), 5)
        for path in configs:
            with self.subTest(config=path.name):
                self.assertIsInstance(load_yaml_config(path), dict)


if __name__ == "__main__":
    unittest.main()

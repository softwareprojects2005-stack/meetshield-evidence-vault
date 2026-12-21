from __future__ import annotations

import copy
import json
import unittest
from pathlib import Path

from meetshield_research.splits import SplitPolicy, validate_splits


_RESEARCH_ROOT = Path(__file__).resolve().parents[1]


class SplitIntegrityTests(unittest.TestCase):
    def setUp(self) -> None:
        fixture_path = (
            _RESEARCH_ROOT / "manifests" / "examples" / "synthetic_manifest.json"
        )
        self.records = json.loads(fixture_path.read_text(encoding="utf-8"))

    def test_valid_subject_and_source_disjoint_splits_pass(self) -> None:
        report = validate_splits(self.records)
        self.assertEqual(report["status"], "PASS")
        self.assertTrue(report["safe_for_declared_policy"])

    def test_source_overlap_across_splits_fails(self) -> None:
        records = copy.deepcopy(self.records)
        records[1]["source_video_id"] = records[0]["source_video_id"]
        report = validate_splits(records)
        self.assertEqual(report["status"], "FAIL")
        self.assertIn("source_video_id", {item["group_key"] for item in report["overlaps"]})

    def test_subject_overlap_across_splits_fails(self) -> None:
        records = copy.deepcopy(self.records)
        records[2]["subject_id"] = records[0]["subject_id"]
        report = validate_splits(records)
        self.assertEqual(report["status"], "FAIL")
        self.assertIn("subject_id", {item["group_key"] for item in report["overlaps"]})

    def test_original_and_manipulated_derivatives_cannot_cross_splits(self) -> None:
        records = copy.deepcopy(self.records)
        records[0]["derivative_relationships"] = [
            {"related_sample_id": records[1]["sample_id"], "relationship": "DERIVED_FROM"}
        ]
        report = validate_splits(records)
        self.assertEqual(report["status"], "FAIL")
        self.assertTrue(
            any(issue["type"] == "CROSS_SPLIT_DERIVATIVE_OVERLAP" for issue in report["issues"])
        )

    def test_duplicate_samples_and_annotations_fail(self) -> None:
        duplicate_id = copy.deepcopy(self.records)
        duplicate_id[1]["sample_id"] = duplicate_id[0]["sample_id"]
        self.assertEqual(validate_splits(duplicate_id)["status"], "FAIL")

        duplicate_annotation = copy.deepcopy(self.records)
        duplicate_annotation.append(copy.deepcopy(duplicate_annotation[0]))
        report = validate_splits(duplicate_annotation)
        self.assertEqual(report["status"], "FAIL")
        self.assertTrue(report["duplicate_annotation_sha256"])

    def test_duplicate_file_hash_is_reported_even_within_one_split(self) -> None:
        records = copy.deepcopy(self.records)
        records[1]["split"] = records[0]["split"]
        records[1]["file_sha256"] = copy.deepcopy(records[0]["file_sha256"])
        report = validate_splits(records)
        self.assertEqual(report["status"], "FAIL")
        self.assertEqual(report["duplicate_file_sha256"], [records[0]["file_sha256"]["value"]])

    def test_missing_group_ids_are_incomplete_not_safe(self) -> None:
        records = copy.deepcopy(self.records)
        records[0]["subject_id"] = {"status": "UNAVAILABLE", "value": None}
        report = validate_splits(records)
        self.assertEqual(report["status"], "INCOMPLETE")
        self.assertFalse(report["safe_for_declared_policy"])
        self.assertIn(
            {"sample_id": records[0]["sample_id"], "group_key": "subject_id"},
            report["missing_identifiers"],
        )

    def test_policy_can_record_dataset_without_subject_grouping(self) -> None:
        policy = SplitPolicy(
            required_group_keys=("source_video_id", "original_media_id", "file_sha256"),
            disjoint_group_keys=(
                "source_video_id",
                "original_media_id",
                "subject_id",
                "file_sha256",
            ),
        )
        records = copy.deepcopy(self.records)
        records[0]["subject_id"] = {"status": "UNAVAILABLE", "value": None}
        report = validate_splits(records, policy)
        self.assertEqual(report["status"], "PASS")
        self.assertIn("subject_id", report["policy"]["disjoint_group_keys"])
        self.assertNotIn("subject_id", {item["group_key"] for item in report["missing_identifiers"]})


if __name__ == "__main__":
    unittest.main()

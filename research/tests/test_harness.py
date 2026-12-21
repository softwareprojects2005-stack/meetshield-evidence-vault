from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from meetshield_research.harness import run_synthetic_harness
from meetshield_research.tracking import ExperimentRegistry


class SyntheticHarnessTests(unittest.TestCase):
    def test_end_to_end_smoke_is_reproducible_metadata_only_and_local(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            registry_path = Path(directory) / "runs"
            first = run_synthetic_harness(registry_path)
            second = run_synthetic_harness(registry_path)
            self.assertEqual(first["status"], "SOFTWARE_CHECK_PASSED")
            self.assertEqual(first["split_status"], "PASS")
            self.assertEqual(
                first["dataset_manifest_sha256"], second["dataset_manifest_sha256"]
            )
            self.assertEqual(first["configuration_sha256"], second["configuration_sha256"])
            self.assertNotEqual(first["run_id"], second["run_id"])
            self.assertEqual(len(list(registry_path.glob("*.json"))), 2)
            for path in registry_path.glob("*.json"):
                run = ExperimentRegistry(registry_path).read(path.stem)
                self.assertEqual(run["scope"], "SOFTWARE_TEST_ONLY")
                self.assertFalse(run["raw_media_included"])
                self.assertFalse(run["remote_access_used"])
                serialized = json.dumps(run).casefold()
                self.assertNotIn(".mp4", serialized)
                self.assertNotIn("audio_samples", serialized)


if __name__ == "__main__":
    unittest.main()

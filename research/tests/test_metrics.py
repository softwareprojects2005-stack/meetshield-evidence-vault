from __future__ import annotations

import unittest

from meetshield_research.metrics import (
    classification_metrics,
    continuous_metrics,
    grouped_bootstrap_interval,
)


class MetricTests(unittest.TestCase):
    def test_classification_metrics_match_known_synthetic_values(self) -> None:
        metrics = classification_metrics([0, 0, 1, 1], [0.1, 0.8, 0.4, 0.9], calibration_bins=2)
        self.assertEqual(metrics["confusion_matrix"]["rows_true_columns_predicted"], [[1, 1], [1, 1]])
        self.assertEqual(metrics["accuracy"], 0.5)
        self.assertEqual(metrics["balanced_accuracy"], 0.5)
        self.assertEqual(metrics["roc_auc"], 0.75)
        self.assertAlmostEqual(metrics["pr_auc"], 5 / 6)
        self.assertEqual(metrics["abstention_rate"], 0)

    def test_classification_abstentions_are_separate_from_failures(self) -> None:
        metrics = classification_metrics(
            [0, 1, 1],
            [0.1, 0.8, 0.6],
            abstained=[False, False, True],
        )
        self.assertEqual(metrics["accepted_count"], 2)
        self.assertEqual(metrics["abstention_rate"], 1 / 3)
        self.assertEqual(metrics["accuracy"], 1)

    def test_all_abstained_has_coverage_but_no_classification_score(self) -> None:
        metrics = classification_metrics([0, 1], [0.2, 0.8], abstained=[True, True])
        self.assertEqual(metrics["abstention_rate"], 1)
        self.assertIsNone(metrics["accuracy"])
        self.assertIsNone(metrics["roc_auc"])

    def test_continuous_error_and_agreement_metrics(self) -> None:
        metrics = continuous_metrics([60, 70, 80], [62, 68, None])
        self.assertEqual(metrics["valid_estimate_count"], 2)
        self.assertAlmostEqual(metrics["valid_estimate_coverage"], 2 / 3)
        self.assertEqual(metrics["mae"], 2)
        self.assertEqual(metrics["rmse"], 2)
        self.assertEqual(metrics["bias"], 0)
        self.assertEqual(metrics["abstention_rate"], 1 / 3)
        self.assertAlmostEqual(metrics["pearson_correlation"], 1)

    def test_grouped_bootstrap_is_repeatable_and_requires_independent_groups(self) -> None:
        values = [0.0, 0.0, 1.0, 1.0]
        groups = ["subject-a", "subject-a", "subject-b", "subject-b"]
        first = grouped_bootstrap_interval(
            values, groups, lambda observations: sum(observations) / len(observations), resamples=200, seed=7
        )
        second = grouped_bootstrap_interval(
            values, groups, lambda observations: sum(observations) / len(observations), resamples=200, seed=7
        )
        self.assertEqual(first, second)
        self.assertEqual(first["estimate"], 0.5)
        with self.assertRaises(ValueError):
            grouped_bootstrap_interval([1.0, 2.0], ["one", "one"], sum, resamples=10)

    def test_invalid_metric_inputs_fail_explicitly(self) -> None:
        with self.assertRaises(ValueError):
            classification_metrics([0, 1], [0.2, float("nan")])
        with self.assertRaises(ValueError):
            continuous_metrics([1, 2], [1, float("inf")])
        for invalid_label in (True, 1.0):
            with self.subTest(label=invalid_label), self.assertRaises(ValueError):
                classification_metrics([invalid_label], [0.9])


if __name__ == "__main__":
    unittest.main()

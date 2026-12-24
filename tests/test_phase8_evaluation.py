"""Phase 8 fairness tests for Evaluation Lab paired questions.

Verifies directly against real data in data/processed/news_crashes_spatial.parquet:
1. Both versions in every pair have DIFFERENT correct answers.
2. Both versions have a clear gap >= 15% between 1st and 2nd place:
   (first - second) / first * 100 >= 15.0.
3. Both versions have similar gaps (|gap_1 - gap_2| <= 5.0 percentage points).
4. Never writes to data/processed/evaluations.csv.
"""

from pathlib import Path

from pipeline.eval_pairs import (
    MAX_GAP_DIFF_PP,
    MIN_GAP_PCT,
    PROCESSED_DIR,
    compute_fair_pairs,
)


def test_all_evaluation_pairs_meet_fairness_rules():
    payload = compute_fair_pairs(PROCESSED_DIR)
    pairs = payload["pairs"]
    assert set(pairs.keys()) == {"pie_vs_bar", "rainbow_vs_viridis", "point_vs_density"}

    for pair_id, info in pairs.items():
        v1, v2 = info["version_1"], info["version_2"]
        assert info["different_answers"] is True, f"{pair_id} must have different answers"
        assert v1["winner"] != v2["winner"], f"{pair_id} winners match"
        assert v1["gap_pct"] >= MIN_GAP_PCT, f"{pair_id} v1 gap {v1['gap_pct']}% < {MIN_GAP_PCT}%"
        assert v2["gap_pct"] >= MIN_GAP_PCT, f"{pair_id} v2 gap {v2['gap_pct']}% < {MIN_GAP_PCT}%"
        assert (
            info["gap_diff_pp"] <= MAX_GAP_DIFF_PP
        ), f"{pair_id} gap diff {info['gap_diff_pp']}pp > {MAX_GAP_DIFF_PP}pp"


def test_real_evaluations_csv_untouched():
    eval_csv = Path(PROCESSED_DIR) / "evaluations.csv"
    assert not eval_csv.exists(), "Test runs must never create real evaluations.csv"

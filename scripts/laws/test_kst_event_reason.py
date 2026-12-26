"""Regression cases for Korea-date cutoff and multiple promulgation summaries.

Repository root: python -m unittest scripts.laws.test_kst_event_reason
scripts/laws: python -m unittest test_kst_event_reason
"""
import unittest
from datetime import datetime, timezone

if __package__:
    from .build_site_data import korea_today, event_reason
else:
    from build_site_data import korea_today, event_reason


class TestLawEventProjection(unittest.TestCase):
    def test_korea_date_boundary(self):
        self.assertEqual(korea_today(datetime(2026, 12, 23, 14, 59, tzinfo=timezone.utc)).isoformat(), "2026-12-23")
        self.assertEqual(korea_today(datetime(2026, 12, 23, 15, 0, tzinfo=timezone.utc)).isoformat(), "2026-12-24")

    def test_multiple_promulgation_reason_is_not_attributed_to_all(self):
        for first, second in [
            ("타법개정", "일부개정"),
            ("타법개정", "타법개정"),
            ("일부개정", "일부개정"),
            ("일부개정", "전부개정"),
        ]:
            with self.subTest(first=first, second=second):
                step = {"공포": [
                    {"제개정구분": first, "공포번호": "1", "MST": "101"},
                    {"제개정구분": second, "공포번호": "2", "MST": "102"},
                ], "제개정이유": ["마지막 전문의 사유"]}
                self.assertIn("원문", event_reason(step))
                self.assertNotIn("마지막 전문의 사유", event_reason(step))
                self.assertEqual(step["제개정이유"], ["마지막 전문의 사유"])

    def test_duplicate_rows_are_conservative(self):
        row = {"제개정구분": "일부개정", "공포번호": "1", "MST": "101"}
        step = {"공포": [row, row.copy()], "제개정이유": ["마지막 전문의 사유"]}
        self.assertIn("원문", event_reason(step))

    def test_single_reason_is_preserved(self):
        step = {"공포": [{"제개정구분": "일부개정"}], "제개정이유": ["원래 설명"]}
        self.assertEqual(event_reason(step), "원래 설명")


if __name__ == "__main__":
    unittest.main()

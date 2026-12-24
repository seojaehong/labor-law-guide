"""Regression cases for Korea-date cutoff and mixed promulgation summaries."""
import unittest
from datetime import datetime, timezone

from build_site_data import korea_today, event_reason


class TestLawEventProjection(unittest.TestCase):
    def test_korea_date_boundary(self):
        self.assertEqual(korea_today(datetime(2026, 12, 23, 14, 59, tzinfo=timezone.utc)).isoformat(), "2026-12-23")
        self.assertEqual(korea_today(datetime(2026, 12, 23, 15, 0, tzinfo=timezone.utc)).isoformat(), "2026-12-24")

    def test_mixed_promulgation_reason_is_not_attributed_to_all(self):
        step = {"공포": [{"제개정구분": "타법개정"}, {"제개정구분": "일부개정"}],
                "제개정이유": ["다른 법령의 사유"]}
        self.assertIn("원문", event_reason(step))
        self.assertNotIn("다른 법령의 사유", event_reason(step))

    def test_single_reason_is_preserved(self):
        step = {"공포": [{"제개정구분": "일부개정"}], "제개정이유": ["원래 설명"]}
        self.assertEqual(event_reason(step), "원래 설명")


if __name__ == "__main__":
    unittest.main()

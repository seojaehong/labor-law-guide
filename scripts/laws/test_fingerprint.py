"""회귀: 생성일만 바뀐 경우와 실제 공개 정보 변경을 구분한다."""
import copy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SOURCE = Path(__file__).with_name("fingerprint.py")


class FingerprintCliTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.script = self.root / "scripts/laws/fingerprint.py"
        self.script.parent.mkdir(parents=True)
        shutil.copyfile(SOURCE, self.script)
        self.data = self.root / "public/data/laws"
        self.data.mkdir(parents=True)
        self.event = {
            "id": "123-20270101", "lawId": "123", "law": "합성법령",
            "date": "20270101", "upcoming": True, "headline": "제목",
            "summary": "사유", "promulgations": [{"no": "1", "mst": "100"}],
            "changes": [{"key": "1", "article": "제1조", "title": "제목", "kind": "개정"}],
        }
        self.index = {"generated": "2026-12-23", "events": [self.event], "groups": [{"lawId": "123"}]}
        self.detail = {"lawId": "123", "steps": [{
            "id": self.event["id"], "base": "20260101", "mst": "100",
            "changes": [{"key": "1", "before": "전", "after": "후"}], "addenda": [],
        }]}
        self.rules = {"rules": [{"article": "제1조"}]}
        self.standard = {"articles": [{"text": "표준"}]}
        self.write_fixture()
        self.before = self.root / "before.txt"
        self.before.write_text(self.cli().stdout, encoding="utf-8")

    def write_fixture(self):
        for name, obj in (("index.json", self.index), ("123.json", self.detail),
                          ("rules.json", self.rules), ("standard.json", self.standard)):
            (self.data / name).write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")

    def cli(self, *args, check=True):
        return subprocess.run([sys.executable, str(self.script), *args], text=True,
                              encoding="utf-8", capture_output=True, check=check)

    def compare(self):
        self.write_fixture()
        return self.cli("--compare", str(self.before)).stdout

    def test_generated_and_json_key_order_only_are_ignored(self):
        self.index["generated"] = "2026-12-24"
        self.event["promulgations"][0] = {"mst": "100", "no": "1"}
        self.assertEqual(self.compare(), "")

    def test_equal_count_index_changes(self):
        old = copy.deepcopy(self.event)
        changes = [
            ("summary", "새 사유"), ("headline", "수정 제목"), ("headline", None),
            ("promulgations", [{"no": "2", "mst": "200"}]),
            ("upcoming", False), ("changes", [{"key": "2", "article": "제2조", "title": "제목", "kind": "개정"}]),
            ("date", "20270102"),
        ]
        for key, value in changes:
            with self.subTest(key=key, value=value):
                self.event.clear()
                self.event.update(copy.deepcopy(old))
                self.event[key] = value
                report = self.compare()
                self.assertIn("내용이 바뀐 개정 1건", report)
                self.assertIn("합성법령", report)

    def test_detail_only_change(self):
        self.detail["steps"][0]["changes"][0]["after"] = "다른 본문"
        self.assertIn("내용이 바뀐 개정 1건", self.compare())

    def test_addenda_change(self):
        self.detail["steps"][0]["addenda"] = [{"text": "새 부칙"}]
        self.assertIn("내용이 바뀐 개정 1건", self.compare())

    def test_global_mapping_and_standard_changes(self):
        self.rules["rules"][0]["article"] = "제2조"
        self.assertIn("점검 매핑 정보 변경", self.compare())
        self.rules["rules"][0]["article"] = "제1조"
        self.standard["articles"][0]["text"] = "새 표준"
        self.assertIn("점검 매핑 정보 변경", self.compare())

    def test_removed_event(self):
        self.index["events"] = []
        self.assertIn("목록에서 빠진 개정 1건", self.compare())

    def test_added_event(self):
        self.before.write_text("", encoding="utf-8")
        self.assertIn("새 개정 1건", self.compare())

    def test_legacy_file_triggers_review_not_silent_pass(self):
        self.before.write_text("123-20270101\t20270101\t1\t1\t합성법령\n", encoding="utf-8")
        self.assertIn("전체 내용 동일 여부 확인 불가", self.compare())

    def test_missing_detail_is_failure(self):
        (self.data / "123.json").unlink()
        self.assertNotEqual(self.cli("--compare", str(self.before), check=False).returncode, 0)


if __name__ == "__main__":
    unittest.main()

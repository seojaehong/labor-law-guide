"""python3 scripts/laws/test_check_prenotices.py — 네트워크를 쓰지 않는다. 입법센터 응답은 이용 안내의 칸 이름으로 만든 본보기다."""
import json
import unittest

from check_prenotices import DATA, Center, iso, number, records, report, update

ITEM = {
    "id": "income", "title": "소득 기준", "proposal": "월 보수 80만원", "effective": "2027. 1. 1.", "state": "pending", "checked": "2026-12-22",
    "notices": [{"ministry": "고용노동부", "no": "2026-357", "kind": "입법예고", "decree": "고용보험법 시행령", "decreeId": "002249",
                 "from": "2026-07-10", "to": "2026-08-19"}],
}
DATA_1 = {"year": 2027, "items": [ITEM]}


def rev(day, no="37000", kind="일부개정"):
    return {"공포일": day, "공포번호": no, "제개정구분": kind}


def center(step="법제처 심사", end="2026. 8. 19.", no="고용노동부공고 제2026-357호", calls=None, day="20261229"):
    def get(url):
        if calls is not None:
            calls.append(url)
        if "ogLmPp" in url:
            return f"<list><row><ogLmPpSeq>1</ogLmPpSeq><pntcNo>{no}</pntcNo><asndOfiNm>고용노동부</asndOfiNm><edYd>{end}</edYd><mappingLbicId>77</mappingLbicId></row></list>"
        return (f"<list><row><lbicId>76</lbicId><lbPrcStsNm>공포</lbPrcStsNm></row>"
                f"<row><lbicId>77</lbicId><lbPrcStsNm>{step}</lbPrcStsNm><lbPrcStsDt>{day}</lbPrcStsDt></row></list>")
    return Center("test", get)


class Prenotices(unittest.TestCase):
    def test_formats(self):
        for value in ("2026. 11. 2.", "20261102", "2026-11-02"):
            self.assertEqual(iso(value), "2026-11-02")
        self.assertIsNone(iso(""))
        self.assertEqual(number("보건복지부 공고 제2026-846호"), "2026-846")
        self.assertEqual(records("<a><b><k>1</k></b><b><x/></b></a>", "k"), [{"k": "1"}])

    def test_nothing_changed_keeps_file(self):
        new, changes, problems = update(DATA_1, "2026-12-28", lambda *_: [rev("20261202"), rev("20261222")], center())
        self.assertIs(new, DATA_1)
        self.assertEqual((changes, problems), ([], []))

    def test_new_promulgation_is_only_a_candidate(self):
        rows = [rev("20261229"), rev("20261230", "37001", "타법개정")]
        new, changes, _ = update(DATA_1, "2027-01-04", lambda *_: rows)
        item = new["items"][0]
        self.assertEqual(item["state"], "pending")
        self.assertEqual([f["no"] for f in item["found"]], ["37000"])
        self.assertEqual(item["checked"], "2027-01-04")
        self.assertEqual(len(changes), 1)
        for key in ("title", "proposal", "effective"):
            self.assertEqual(item[key], ITEM[key])
        self.assertIsNone(DATA_1["items"][0].get("found"))
        # 병합한 뒤에는 같은 공포본으로 다시 알리지 않는다
        self.assertEqual(update(new, "2027-01-11", lambda *_: rows)[1], [])

    def test_center_reads_deadline_and_state_of_the_same_bill(self):
        new, changes, _ = update(DATA_1, "2027-01-04", lambda *_: [rev("20261229")], center("공포", "2026. 8. 21."))
        item = new["items"][0]
        self.assertEqual(item["notices"][0]["to"], "2026-08-21")
        self.assertEqual((item["state"], item["promulgated"]), ("promulgated", {"no": "37000", "date": "2026-12-29"}))
        self.assertEqual(len(changes), 3)  # 마감일·상태·공포본 후보
        self.assertEqual(update(DATA_1, "2027-01-04", None, center("철회"))[0]["items"][0]["state"], "withdrawn")

    def test_step_named_promulgation_needs_a_matching_decree(self):
        """단계 이름에 「공포」가 있어도 법제처에 그 날짜의 새 공포본이 없으면 「공포 전」"""
        cases = {
            "국무회의 의결일이 공포일로 온다(장기요양보험료율)": ("20261222", [rev("20260512", "36325")]),
            "확인한 날보다 앞선 다른 개정(근로기준법 시행령 제36906호)": ("20261207", [rev("20261207", "36906")]),
            "같은 날 타법개정뿐": ("20261229", [rev("20261229", "37001", "타법개정")]),
            "날짜가 비어 있다": ("", [rev("20261229")]),
        }
        for why, (day, rows) in cases.items():
            for step in ("공포", "공포 대기", "공포안 재가"):
                with self.subTest(why=why, step=step):
                    item = update(DATA_1, "2026-12-28", lambda *_: rows, center(step, "2026. 8. 21.", day=day))[0]["items"][0]
                    self.assertEqual(item["state"], "pending")
                    self.assertNotIn("promulgated", item)
                    self.assertEqual(item["notices"][0]["to"], "2026-08-21")
        # 법제처를 읽지 못하는 날에도 바꾸지 않고 까닭을 남긴다
        new, changes, problems = update(DATA_1, "2026-12-28", None, center("공포"))
        self.assertIs(new, DATA_1)
        self.assertEqual((changes, len(problems)), ([], 1))
        # 확인한 날과 같은 날에 공포된 것은 놓치지 않는다
        self.assertEqual(update(DATA_1, "2026-12-28", lambda *_: [rev("20261222")], center("공포", day="20261222"))[0]["items"][0]["state"], "promulgated")

    def test_other_notice_number_and_failures_change_nothing(self):
        new, changes, problems = update(DATA_1, "2027-01-04", None, center("공포", no="고용노동부공고 제2025-357호"))
        self.assertIs(new, DATA_1)
        self.assertEqual((changes, len(problems)), ([], 1))

        def broken(*_):
            raise TimeoutError
        new, changes, problems = update(DATA_1, "2027-01-04", broken, Center("test", broken))
        self.assertIs(new, DATA_1)
        self.assertEqual((changes, len(problems)), ([], 2))

    def test_waits_until_every_notice_of_the_item_is_promulgated(self):
        rule = {**ITEM["notices"][0], "no": "2026-358", "decree": "고용보험법 시행규칙"}

        def get(url):
            if "ogLmPp" in url:
                serial = "358" if "pntcNo2=358" in url else "357"
                return f"<l><r><ogLmPpSeq>1</ogLmPpSeq><pntcNo>2026-{serial}</pntcNo><edYd>20260819</edYd><mappingLbicId>{serial}</mappingLbicId></r></l>"
            return "<l><r><lbicId>357</lbicId><lbPrcStsNm>공포</lbPrcStsNm><lbPrcStsDt>20261229</lbPrcStsDt></r><r><lbicId>358</lbicId><lbPrcStsNm>심사</lbPrcStsNm></r></l>"
        new, _, _ = update({"items": [{**ITEM, "notices": [ITEM["notices"][0], rule]}]}, "2027-01-04", lambda *_: [rev("20261229")], Center("test", get))
        self.assertEqual(new["items"][0]["state"], "pending")

    def test_report_never_claims_numbers_and_hides_the_id(self):
        text = report(["x"], ["y"], False)
        self.assertIn("숫자와 문장을 고치지 않았습니다", text)
        self.assertIn("LAWMAKING_OC", text)

    def test_shipped_file(self):
        data = json.loads(DATA.read_text(encoding="utf-8"))
        self.assertGreater(len(data["items"]), 0)
        new, changes, _ = update(data, "2026-12-28", lambda *_: [])
        self.assertIs(new, data)
        self.assertEqual(changes, [])
        self.assertEqual(json.dumps(data, ensure_ascii=False, indent=2) + "\n", DATA.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()

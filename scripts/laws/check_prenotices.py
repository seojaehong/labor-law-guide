"""하위법령 예고 현황(src/content/law-prenotices.json)의 상태를 읽어 바뀐 것만 고친다. 주 1회, 서버1에서 돈다.

고치는 칸은 넷뿐이다: 의견 마감일(notices[].to), 상태(state·promulgated), 새 공포본 후보(found), 확인한 날(checked).
항목 이름·예고안 숫자·시행일은 건드리지 않는다 — API 는 숫자를 칸으로 주지 않고 글로만 준다. 사람이 공고문과 공포본을 보고 고친다.
화면·PT·계산기의 확정 숫자(rates.ts, laws-newyear.ts)도 건드리지 않는다.

읽는 곳 둘
  1) 법제처 국가법령정보 DRF — 그 시행령·시행규칙이 확인한 날 뒤로 새로 공포됐는지. 매일 수집이 쓰는 LAW_OC 그대로 쓴다.
     같은 시행령이 다른 일로 바뀌었을 수도 있어 state 는 바꾸지 않고 found(후보)로만 남긴다.
  2) 국민참여입법센터 정보공개 서비스 — 공고 번호로 입법예고를 찾아 마감일을 맞추고, 입법현황에서 그 법령안의 공포·철회를 본다.
     이용 신청을 한 이용자 ID 가 LAWMAKING_OC 에 있을 때만 읽는다. 없으면 1)만 돌고 그렇다고 적는다.
     센터의 단계 이름에 「공포」가 있다는 것만으로는 「공포됨」으로 바꾸지 않는다. 2026-12-28 첫 실행에서 국무회의 의결일(장기요양보험료율)과
     같은 시행령의 다른 개정(근로기준법 시행령 제36906호)이 「공포됨」으로 들어왔다. 1)에 그 날짜의 공포본이 있을 때만 바꾼다.

    python3 scripts/laws/check_prenotices.py --report /tmp/changes.md    # 바뀐 것이 있을 때만 파일을 고치고 보고를 쓴다
"""
import argparse
import copy
import json
import os
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "src" / "content" / "law-prenotices.json"
CENTER = "https://www.lawmaking.go.kr/rest"
MAX_BYTES = 5_000_000


def iso(value) -> str | None:
    """「2026. 11. 2.」·「20261102」·「2026-11-02」 → 2026-11-02"""
    m = re.search(r"(20\d{2})\D{0,3}(\d{1,2})\D{1,3}(\d{1,2})|(20\d{2})(\d{2})(\d{2})", value or "")
    if not m:
        return None
    y, mo, d = m.group(1, 2, 3) if m.group(1) else m.group(4, 5, 6)
    return f"{y}-{int(mo):02d}-{int(d):02d}"


def number(value) -> str | None:
    """「고용노동부공고 제2026-450호」 → 2026-450"""
    m = re.search(r"(20\d{2})\s*-\s*(\d+)", value or "")
    return f"{m.group(1)}-{int(m.group(2))}" if m else None


def records(xml_text: str, key: str) -> list[dict]:
    """key 라는 칸을 가진 묶음을 모두 사전으로. 바깥 태그 이름에 기대지 않는다"""
    root = ET.fromstring(xml_text)
    return [{c.tag: (c.text or "").strip() for c in node} for node in root.iter() if node.find(key) is not None]


class Center:
    """국민참여입법센터 정보공개 서비스"""

    def __init__(self, oc: str, get=None):
        self.oc = oc
        self.get = get or self._get

    @staticmethod
    def _get(url: str) -> str:
        with urllib.request.urlopen(url, timeout=30) as r:
            return r.read(MAX_BYTES).decode("utf-8")

    def _list(self, path: str, key: str, **params) -> list[dict]:
        qs = urllib.parse.urlencode({"OC": self.oc, **params})
        return records(self.get(f"{CENTER}/{path}.xml?{qs}"), key)

    def notice(self, ministry: str, no: str) -> dict | None:
        year, serial = no.split("-")
        for ended in ("0", "1"):  # 0 진행, 1 종료
            for r in self._list("ogLmPp", "ogLmPpSeq", pntcNo=year, pntcNo2=serial, diff=ended):
                if number(r.get("pntcNo")) == no and ministry in (r.get("asndOfiNm") or ministry):
                    return r
        return None

    def progress(self, decree: str, lbic_id: str) -> dict | None:
        for r in self._list("govLmSts", "lbicId", lsNmKo=decree):
            if r.get("lbicId") == lbic_id:
                return r
        return None


def promulgation(item: dict, notice: dict, day: str | None, revisions_of) -> tuple[str, str] | None:
    """센터가 말한 공포일에 같은 시행령·시행규칙이 실제로 공포됐으면 (공포일, 공포번호). 확인한 날보다 앞선 공포본은 예고한 개정이 아니다"""
    if not day or day < item["checked"] or not notice["decreeId"] or not revisions_of:
        return None
    for r in revisions_of(notice["decreeId"], notice["decree"]):
        if iso(r.get("공포일")) == day and r.get("제개정구분") != "타법개정":
            return day, str(r.get("공포번호"))
    return None


def apply_center(item: dict, center: Center, log: list[str], revisions_of=None) -> bool:
    """공고 하나하나를 맞춰 본다. 모두 찾았으면 True"""
    complete, states = True, []
    for n in item["notices"]:
        if n["kind"] != "입법예고":
            continue
        found = center.notice(n["ministry"], n["no"])
        if not found:
            complete = False
            log.append(f"{item['title']}: {n['ministry']} 공고 제{n['no']}호를 찾지 못했습니다")
            continue
        end = iso(found.get("edYd"))
        if end and end != n.get("to"):
            n["to"] = end
        bill = found.get("mappingLbicId")
        row = center.progress(n["decree"], bill) if bill else None
        step = (row or {}).get("lbPrcStsNm", "")
        if "공포" in step:
            day = iso(row.get("lbPrcStsDt"))
            proof = promulgation(item, n, day, revisions_of)
            states.append(("promulgated", proof) if proof else ("pending", None))
            if not proof:
                log.append(f"{item['title']}: 입법센터 단계는 「{step}」({day or '날짜 없음'})인데 법제처에 맞는 새 공포본이 없어 「공포 전」으로 두었습니다")
        elif "철회" in step or "폐기" in step:
            states.append(("withdrawn", None))
        else:
            states.append(("pending", None))
    # 시행령과 시행규칙을 함께 예고한 항목은 모두 끝나야 상태를 바꾼다
    kinds = {s for s, _ in states}
    if complete and states and len(kinds) == 1 and item["state"] == "pending" and kinds != {"pending"}:
        item["state"] = kinds.pop()
        if item["state"] == "promulgated":
            proofs = sorted({p for _, p in states})
            item["promulgated"] = {"no": "·".join(no for _, no in proofs), "date": proofs[-1][0]}
    return complete


def apply_revisions(item: dict, revisions_of) -> bool:
    """확인한 날 뒤에 공포된 같은 시행령·시행규칙을 후보로 남긴다. 맞춰 볼 법령이 하나라도 있으면 True"""
    known = {(f["decreeId"], f["no"]) for f in item.get("found", [])}
    looked = False
    for n in item["notices"]:
        if not n["decreeId"]:
            continue
        looked = True
        for r in revisions_of(n["decreeId"], n["decree"]):
            day = iso(r.get("공포일"))
            key = (n["decreeId"], str(r.get("공포번호")))
            # 타법개정은 예고한 내용이 아니다
            if not day or day <= item["checked"] or key in known or r.get("제개정구분") == "타법개정":
                continue
            known.add(key)
            item.setdefault("found", []).append({"decreeId": n["decreeId"], "decree": n["decree"], "no": key[1], "date": day})
    return looked


def update(data: dict, today: str, revisions_of=None, center: Center | None = None) -> tuple[dict, list[str], list[str]]:
    """(새 데이터, 바뀐 것, 읽지 못한 것). 확인한 날만 달라진 것은 바뀐 것으로 치지 않는다"""
    new, changes, problems = copy.deepcopy(data), [], []
    cache: dict[str, list[dict]] = {}

    def cached(law_id: str, name: str) -> list[dict]:
        if law_id not in cache:
            cache[law_id] = revisions_of(law_id, name)
        return cache[law_id]

    for old, item in zip(data["items"], new["items"]):
        if item["state"] != "pending":
            continue
        verified = False
        if revisions_of:
            try:
                verified = apply_revisions(item, cached)
            except Exception as e:  # noqa: BLE001 — 한 항목이 막혀도 나머지는 본다
                problems.append(f"{item['title']}: 법제처 공포 이력을 읽지 못했습니다({type(e).__name__})")
        if center:
            try:
                verified = apply_center(item, center, problems, cached if revisions_of else None) or verified
            except Exception as e:  # noqa: BLE001
                problems.append(f"{item['title']}: 입법예고 상태를 읽지 못했습니다({type(e).__name__})")
        for before, after in zip(old["notices"], item["notices"]):
            if before.get("to") != after.get("to"):
                changes.append(f"**{item['title']}** 의견 마감일(제{after['no']}호): {before.get('to', '없음')} → {after['to']}")
        if item["state"] != old["state"]:
            label = {"promulgated": "공포됨", "withdrawn": "철회"}[item["state"]]
            changes.append(f"**{item['title']}** 상태: 공포 전 → {label}")
        for f in item.get("found", [])[len(old.get("found", [])):]:
            changes.append(f"**{item['title']}** 새 공포본 후보: 「{f['decree']}」 제{f['no']}호({f['date']} 공포). 예고한 내용이 들어 있는지 원문 확인이 필요합니다")
        if verified:
            item["checked"] = today
    return (new if changes else data), changes, problems


def report(changes: list[str], problems: list[str], used_center: bool) -> str:
    lines = ["하위법령 예고 현황에서 바뀐 것이 있습니다.", "", *(f"- {c}" for c in changes), "",
             "### 병합 전에 사람이 할 것",
             "- 공포본 원문을 열어 예고안과 같은지 봅니다. 이 PR 은 숫자와 문장을 고치지 않았습니다.",
             "- 확정됐으면 카드(`src/content/laws-newyear.ts`)나 요율 장부(`src/content/rates.ts`)에 반영하고, 이 목록에서 그 항목을 지웁니다.",
             "- 요율 장부에 새 줄을 넣으면 계산기의 「확인하는 중입니다」 안내가 저절로 사라집니다.",
             "- 공포본이 다른 개정이면 `found` 는 그대로 두고 병합합니다. 같은 공포본으로 다시 알리지 않습니다."]
    if not used_center:
        lines += ["", "입법예고센터 이용자 ID(LAWMAKING_OC)가 없어 의견 마감일과 법령안 진행 상태는 보지 않았습니다."]
    if problems:
        lines += ["", "### 읽지 못했거나 사람이 볼 것", *(f"- {p}" for p in problems)]
    return "\n".join(lines) + "\n"


def drf_revisions(law_id: str, name: str) -> list[dict]:
    from fetch_law_revisions import collect
    rows, _, _ = collect(name, (datetime.now(timezone(timedelta(hours=9))) - timedelta(days=120)).strftime("%Y%m%d"), [], law_id)
    return rows


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--report", type=Path, required=True, help="바뀐 것이 있을 때만 쓰는 PR 본문")
    ap.add_argument("--problems", type=Path, help="읽지 못한 것이 있을 때만 쓴다")
    ap.add_argument("--data", type=Path, default=DATA)
    args = ap.parse_args()
    data = json.loads(args.data.read_text(encoding="utf-8"))
    today = datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%d")
    oc = os.environ.get("LAWMAKING_OC", "").strip()
    new, changes, problems = update(data, today, drf_revisions, Center(oc) if oc else None)
    if problems and args.problems:
        args.problems.write_text("\n".join(problems) + "\n", encoding="utf-8")
    for p in problems:
        print("⚠", p)
    if not changes:
        print("바뀐 예고 상태 없음")
        return
    args.data.write_text(json.dumps(new, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    args.report.write_text(report(changes, problems, bool(oc)), encoding="utf-8")
    print("\n".join(changes))


if __name__ == "__main__":
    main()

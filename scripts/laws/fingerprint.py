"""개정 이벤트 지문 — 날짜만 바뀌는 갱신과 공개 내용 변경을 구분한다.

    python scripts/laws/fingerprint.py > before.txt
    python scripts/laws/fingerprint.py --compare before.txt

각 이벤트의 공개 목록·상세 단계, 목록 공통 정보·표준/규칙 데이터를
정규화된 JSON으로 해시한다. generated 날짜 자체는 비교하지 않는다.
"""
import hashlib
import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parents[2]
INDEX = ROOT / "public" / "data" / "laws" / "index.json"
META = "@public-metadata"


def digest(value):
    payload = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def current() -> dict[str, str]:
    idx = read_json(INDEX)
    root = INDEX.parent
    # 목록에서 가리키는 상세 파일을 한 번씩 읽는다. 누락이면 실패하여
    # 불완전한 생성물을 변경 없음으로 처리하지 않는다.
    details = {}
    for law_id in {e["lawId"] for e in idx["events"]}:
        detail = read_json(root / f"{law_id}.json")
        steps = detail["steps"]
        details[law_id] = {
            "meta": {k: v for k, v in detail.items() if k != "steps"},
            "steps": {s["id"]: s for s in steps},
        }
        if len(details[law_id]["steps"]) != len(steps):
            raise ValueError(f"상세 이벤트 ID 중복: {law_id}")
    rows = {}
    for e in idx["events"]:
        event_id = e["id"]
        detail = details[e["lawId"]]
        if event_id in rows:
            raise ValueError(f"목록 이벤트 ID 중복: {event_id}")
        sig = digest([e, detail["meta"], detail["steps"][event_id]])
        rows[event_id] = f'{event_id}\t{e["date"]}\t{len(e["changes"])}\t{1 if e.get("headline") else 0}\t{e["law"]}\t{sig}'
    # 개별 이벤트가 없어도 목록 범위·법령/그룹·매핑 내용 변경은 놓치지 않는다.
    meta = {k: v for k, v in idx.items() if k not in ("generated", "events")}
    rows[META] = f'{META}\t{digest([meta, read_json(root / "standard.json"), read_json(root / "rules.json")])}'
    return rows


def compare(before, now):
    old = {k: v for k, v in before.items() if k != META}
    new = {k: v for k, v in now.items() if k != META}
    added = [new[k] for k in sorted(new) if k not in old]
    changed = []
    legacy = False
    for k in sorted(new.keys() & old.keys()):
        previous = old[k].split("\t")
        latest = new[k].split("\t")
        if len(previous) == 5:
            # 옛 지문은 내용 해시가 없으므로 일치 여부를 확정할 수 없다.
            legacy = True
            if previous != latest[:5]:
                changed.append(new[k])
        elif previous != latest:
            changed.append(new[k])
    removed = [old[k] for k in sorted(old) if k not in new]
    out = []

    def rows(title, items):
        if not items:
            return []
        report = [f"### {title} {len(items)}건", "", "| 시행일 | 법령 | 변경 조문 | 날짜별 제목 |", "|---|---|---|---|"]
        for it in items:
            _, d, n, h, law, *_ = it.split("\t")
            report.append(f"| {d[:4]}.{d[4:6]}.{d[6:]}. | {law} | {n} | {'있음' if h == '1' else '**없음 — 원문 보고 작성**'} |")
        return report + [""]

    out.extend(rows("새 개정", added))
    out.extend(rows("내용이 바뀐 개정", changed))
    out.extend(rows("목록에서 빠진 개정", removed))
    if legacy or META not in before:
        out.extend(["### 기존 지문 형식 — 전체 내용 동일 여부 확인 불가", "", "이전 지문에는 내용 해시가 없어 새 지문으로 다시 비교해야 합니다.", ""])
    elif before[META] != now[META]:
        out.extend(["### 목록·표준취업규칙·점검 매핑 정보 변경", "", "공통 공개 데이터도 확인해 주세요.", ""])
    return "\n".join(out)


def main():
    now = current()
    if len(sys.argv) < 3 or sys.argv[1] != "--compare":
        print("\n".join(sorted(now.values())))
        return
    before = {}
    for line in Path(sys.argv[2]).read_text(encoding="utf-8").splitlines():
        if line.strip():
            before[line.split("\t")[0]] = line
    report = compare(before, now)
    if report:
        print(report)


if __name__ == "__main__":
    main()

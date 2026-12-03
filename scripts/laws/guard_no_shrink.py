#!/usr/bin/env python3
"""재생성이 **조용히 줄이는 것**을 막는다 (2026-10-19 신설).

계기. 2026-10-13 에 누가 가족돌봄 anchor 를 **생성물** public/data/laws/rules.json 에
직접 써 넣고 원본 scripts/laws/work_rules_map.json 에는 넣지 않았다.
그래서 10-18 자동수집이 재생성하면서 **지웠다**(anchor 10 → 9).
알림은 없었다. PR 본문도 「새 개정 2건」만 말했다. 운영에 안 나간 것은 우연이었다.

생성물을 손으로 고치는 일은 또 생긴다. 그때마다 다음 크론이 말없이 되돌린다.
그래서 **줄어들면 멈춘다.** 늘거나 같으면 통과한다.

    guard_no_shrink.py <기준ref>     예: origin/master
    종료 0 = 통과 · 2 = 줄었다 또는 못 쟀다(부르는 쪽에서 PR 을 열지 말 것)

세는 것은 「있다가 없어지면 안 되는 것」뿐이다. 개정 **이벤트**는 시행일이 지나면 줄 수 있으므로
세지 않는다. 반면 **법령 목록과 개정 단계(연혁)** 는 줄 성질이 아니다 — 지난 개정도 남는다.

🔴 2026-12-02 에 범위를 늘렸다. 종전에는 `rules.json` 의 규칙과 부속 정보만 봤다.
그래서 2026-12-01·12-02 에 법제처 Open API 가 연혁을 더 이상 주지 않아
`index.json` 법령이 **119 → 4**, `data/law-diffs` 의 `단계` 총합이 **639 → 4** 로 깎였는데
가드는 「통과 — 규칙 44→44 …」를 찍었다. 재는 것이 달라서 못 본 것이다.

🔴 같은 날 fail-open 도 닫았다. 종전에는 못 쟀을 때 1 을 돌려 **통과시켰다.**
「검사 못 함」을 「통과」로 쓰면 안 된다 — 이제 2(막음)를 돌린다.
"""
import json, pathlib, subprocess, sys

RULES = "public/data/laws/rules.json"
INDEX = "public/data/laws/index.json"
DIFFS = "data/law-diffs"


def load(ref):
    if ref is None:
        with open(RULES, encoding="utf-8") as f:
            return json.load(f)
    out = subprocess.run(["git", "show", f"{ref}:{RULES}"],
                         capture_output=True, text=True)
    if out.returncode != 0:
        return None
    return json.loads(out.stdout)


def counts(doc):
    rs = doc if isinstance(doc, list) else doc.get("rules", [])
    return {
        "규칙": len(rs),
        "anchor": sum(1 for r in rs if r.get("anchor")),
        "ok 문구": sum(1 for r in rs if r.get("ok")),
        "std 대응": sum(1 for r in rs if r.get("std")),
        "조문안": sum(1 for r in rs if r.get("clause")),
    }


def show(ref, path):
    """ref 가 None 이면 작업트리, 아니면 그 ref 의 파일 내용. 없으면 None."""
    if ref is None:
        try:
            with open(path, encoding="utf-8") as f:
                return f.read()
        except FileNotFoundError:
            return None
    out = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, text=True)
    return None if out.returncode != 0 else out.stdout


def law_counts(ref):
    """법령 목록 수와 개정 단계 총합 — 둘 다 줄 성질이 아니다.

    `index.json` 의 laws 는 `data/law-diffs` 의 `단계` 가 비면 통째로 빠진다
    (build_site_data.py 는 `detail["steps"]` 가 비면 그 법령을 넣지 않는다).
    그래서 둘을 같이 센다 — 원인(단계)과 결과(법령 목록)를 한 줄에서 본다.
    """
    idx = show(ref, INDEX)
    n_laws = None
    if idx is not None:
        d = json.loads(idx)
        n_laws = len(d.get("laws", []))
    if ref is None:
        names = sorted(p.name for p in pathlib.Path(DIFFS).glob("*.json"))
    else:
        out = subprocess.run(["git", "ls-tree", "--name-only", ref, "--", DIFFS + "/"],
                             capture_output=True, text=True)
        names = [l.rsplit("/", 1)[-1] for l in out.stdout.split() if l.endswith(".json")]
    steps = 0
    for name in names:
        raw = show(ref, f"{DIFFS}/{name}")
        if raw:
            steps += len(json.loads(raw).get("단계", []))
    return {"법령 목록": n_laws, "개정 단계": steps, "법령 파일": len(names)}


def main():
    ref = sys.argv[1] if len(sys.argv) > 1 else "origin/master"
    try:
        before, after = load(ref), load(None)
        lb, la = law_counts(ref), law_counts(None)
    except Exception as e:
        # 🔴 못 쟀으면 **막는다.** 「검사 못 함」을 「통과」로 쓰지 않는다(2026-12-02).
        print(f"[guard] 🔴 못 쟀다({type(e).__name__}: {e}) — 막는다", file=sys.stderr)
        return 2
    if before is None:
        print(f"[guard] {ref} 에 {RULES} 가 없다 — 첫 생성으로 보고 통과", file=sys.stderr)
        return 0

    b, a = counts(before), counts(after)
    for k, v in lb.items():
        if v is not None and la.get(k) is not None:
            b[k], a[k] = v, la[k]
    shrank = {k: (b[k], a[k]) for k in b if a[k] < b[k]}
    line = " · ".join(f"{k} {b[k]}→{a[k]}" for k in b)
    if not shrank:
        print(f"[guard] 통과 — {line}")
        return 0

    print(f"[guard] 🔴 재생성이 줄였다 — {line}", file=sys.stderr)
    for k, (x, y) in shrank.items():
        print(f"         {k}: {x} → {y}", file=sys.stderr)
    # 어느 쪽이 줄었는지에 따라 볼 곳이 다르다 — 안내를 섞으면 다음 사람이 엉뚱한 데를 판다
    if shrank.keys() & {"법령 목록", "개정 단계", "법령 파일"}:
        print("         🔴 수집 쪽이다. **법제처가 연혁을 덜 줬을 때** 이렇게 된다.", file=sys.stderr)
        print("            data/law-revisions.json 의 revisions·bases 를 먼저 센다 —", file=sys.stderr)
        print("            법령당 판이 1개뿐이고 bases 가 0 이면 diff 가 단계를 못 만들고,", file=sys.stderr)
        print("            단계가 비면 build_site_data.py 가 그 법령을 index 에서 뺀다.", file=sys.stderr)
        print("            2026-12-01·12-02 실측 — target=eflaw 검색이 「근로기준법」에 법률 1건만 줬다", file=sys.stderr)
        print("            (커밋본은 법령당 최대 30판·revisions 658·bases 120).", file=sys.stderr)
    if shrank.keys() & {"규칙", "anchor", "ok 문구", "std 대응", "조문안"}:
        print("         규칙 쪽이다. 거의 항상 **생성물을 직접 고치고 원본에 안 넣은 것**이다.", file=sys.stderr)
        print("            scripts/laws/work_rules_map.json 을 고치고 다시 돌린다.", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())

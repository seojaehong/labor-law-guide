# -*- coding: utf-8 -*-
"""로컬 PPT 생성기 deckkit 의 rules.json·theme.py 에서 엔진 덱 테마 데이터 2개를 다시 뽑는다.

1) src/lib/office/pptx/theme/rules.json          — 엔진판(출처 설명·내부 이름 제거, 정규식은 JS 문법)
2) tests/fixtures/office/deck-theme-deckkit.json  — deckkit 을 실제로 돌려 얻은 기대값(엔진판과 따로 뽑는다)

사용: python3 scripts/office/gen_deck_theme.py <deckkit 폴더> [--forbidden-file <낱말 목록 txt>]
  deckkit 은 비공개 저장소라 이 스크립트는 그것이 있는 PC 에서만 돈다.
  --forbidden-file = 엔진판에 남으면 안 되는 낱말(한 줄에 하나). 목록은 공개 저장소에 두지 않는다.
"""
import argparse
import json
import re
import sys
from dataclasses import asdict
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ap = argparse.ArgumentParser()
ap.add_argument("deckkit")
ap.add_argument("--forbidden-file")
a = ap.parse_args()
DK = Path(a.deckkit).resolve()
ENG = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(DK.parent))

from deckkit import layout as LY  # noqa: E402
from deckkit import rules as R  # noqa: E402
from deckkit import theme as TH  # noqa: E402

DROP_KEYS = {"why", "source", "decided", "seed", "families"}
src = json.loads((DK / "rules.json").read_text(encoding="utf-8"))


def scrub(o):
    if isinstance(o, dict):
        return {k: scrub(v) for k, v in o.items() if k not in DROP_KEYS}
    if isinstance(o, list):
        return [scrub(v) for v in o]
    return o


# ── 1) 엔진판 rules.json
out = scrub(src)
out["note"] = ("엔진 덱 규칙. 로컬 PPT 생성기(deckkit) rules.json 에서 출처 설명을 뺀 판이며 scripts/office/gen_deck_theme.py 로 다시 뽑는다. "
               "고객 테마는 엔진에 두지 않고 호출자가 getDeckTheme(kind, { theme }) 로 넣는다.")
out["lint_rules"].pop("rule", None)
out["papers"]["A4"]["label"] = "PowerPoint 「A4 용지」 슬라이드 프리셋(780×540pt, 가로세로비 1.444) — 실물 297×210mm 아님"
out["papers"]["_note"] = "opts.paper 로 고른다(대소문자 무시, 비우면 16:9). 세로 A4 는 두지 않는다."
out["profiles"]["reading"]["how"] = "출처·쪽번호·각주는 8까지 허용, 표 본문은 10."
styles = out["tables"]["styles"]
styles.pop("brand_striped")
styles["dark_head"] = styles.pop("brand")
styles["dark_head"]["label"] = "짙은 단색 머리행 + 줄무늬 없음"
# deckkit rules.json 에는 legacy 표시뿐이고 값은 parts/data.py legacy 경로 코드에 있다 — 그 코드에서 읽은 값
styles["navy_striped"] = {
    "label": "짙은 머리행 + 줄무늬(칸마다 사각형 0.5pt 테두리)",
    "body_fill": "paper", "stripes": True, "stripe_fill": "band",
    "head_fill": "primary", "head_text": "paper",
    "inner_pt": 0.5, "head_rule_pt": None, "bottom_pt": 0.5,
    "inner_color": "line", "rule_color": "line",
    "inner_vertical": True, "outer_vertical": True,
    "legacy": True,
}
lint = out["tables"]["lint"]
lint["dark_head"] = lint.pop("brand")
lint.pop("scope", None)
out["citations"].pop("lint", None)
out["citations"]["abbrev_re"] = out["citations"]["abbrev_re"].replace("(?P<", "(?<")  # 파이썬 → JS 이름 그룹
out["title_styles"]["label_lead"].pop("rule", None)

D = TH.DEFAULT
colors = {k: str(v) for k, v in D.colors.items()}
colors.setdefault("danger", "C0392B")  # deckkit parts/legal.py _danger 의 기본값
S = D.sizes
out["default_theme"] = {
    "name": "default",
    "colors": colors,
    "fonts": {"latin": D.fonts.family, "eastAsia": D.fonts.family, "heavy": D.fonts.heavy, "mono": D.fonts.mono, "fallback": []},
    "type_scale": {"kicker": S.kicker, "title": S.title, "subtitle": S.sub, "h2": S.h2, "h3": S.h3, "body": S.body,
                   "small": S.small, "caption": S.caption, "footer": S.footer},
}

txt = json.dumps(out, ensure_ascii=False, indent=1)
if a.forbidden_file:
    words = [w.strip().lower() for w in Path(a.forbidden_file).read_text(encoding="utf-8").splitlines() if w.strip()]
    hits = [w for w in words if w in txt.lower()]
    assert not hits, f"엔진판에 남으면 안 되는 낱말 {len(hits)}개"
(ENG / "src/lib/office/pptx/theme/rules.json").write_text(txt + "\n", encoding="utf-8")

# ── 2) 기대값 — 엔진판(out)을 거치지 않고 deckkit 에서 직접 뽑는다
VALUE_KEYS = ("body_fill", "stripes", "head_fill", "head_text", "inner_pt", "head_rule_pt", "bottom_pt",
              "inner_color", "rule_color", "inner_vertical", "outer_vertical")
fx_tables = {k: {f: v[f] for f in VALUE_KEYS} for k, v in src["tables"]["styles"].items() if not v.get("legacy")}
fx = {"deckkit_version": src["version"], "resolve": {}, "papers": {}, "tables": fx_tables,
      "profiles": {k: v["min"] for k, v in src["profiles"].items()},
      "line_spacing": src["line_spacing"],
      "theme_py": {"colors": {k: str(v) for k, v in D.colors.items()}, "fonts": asdict(D.fonts), "sizes": asdict(S)}}
for kind in src["deck_kinds"]:
    for prof in [None, *src["profiles"]]:
        for tbl in [None, *src["tables"]["styles"]]:
            r = R.resolve(deck_kind=kind, profile=prof, table_style=tbl)
            fx["resolve"][f"{kind}|{prof or ''}|{tbl or ''}"] = {k: r[k] for k in ("title_style", "profile", "table_style")}
for p in ["", "16:9", "A4", "a4"]:
    name, spec = LY.paper_spec(p)
    fx["papers"][p] = {"name": name, "w_in": spec["w_in"], "h_in": spec["h_in"]}
# 정규식 — 파이썬 원본으로 예시를 잘라 둔다(엔진판 JS 정규식이 같은 조각을 내는지 시험이 본다)
m = re.search(src["citations"]["abbrev_re"], "대법 2009다74144, 2010.01.28.")
fx["abbrev_example"] = {"text": "대법 2009다74144, 2010.01.28.", "groups": m.groupdict() if m else None}
fx_txt = json.dumps(fx, ensure_ascii=False, indent=1)
if a.forbidden_file:
    assert not [w for w in words if w in fx_txt.lower()], "기대값에 남으면 안 되는 낱말"
(ENG / "tests/fixtures/office/deck-theme-deckkit.json").write_text(fx_txt + "\n", encoding="utf-8")
print("OK")

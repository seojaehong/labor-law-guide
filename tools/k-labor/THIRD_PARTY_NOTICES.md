# 제3자 고지 (Third-party notices)

k-labor 는 아래 오픈소스를 참고해 일부를 옮겼습니다. 묶은 판(`dist/server.mjs`)에도 해당 파일 머리의 고지가 그대로 남습니다.

## korean-law-mcp

- 저장소: https://github.com/chrisryugj/korean-law-mcp
- 참고한 판: v2.1.6 (npm `korean-law-mcp`)
- 옮긴 곳: `lib/law-open.mjs`, `groups/law.mjs` (`law` 묶음)
- 옮긴 것: 법제처 국가법령정보 Open API 의 요청 대상·인자(판례 `prec`, 법령해석례 `expc`, 조문 연혁 `lsJoHstInf`, 별표서식 `licbyl`), 조문 번호 6자리 코드 변환, 응답 칸 이름, 도구 구성. 코드는 JSON 응답을 받도록 새로 썼고, 고용노동부 법령해석(`moelCgmExpc`)은 k-labor 가 더했습니다.

```
MIT License

Copyright (c) 2025 Chris

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## kordoc

- 저장소: https://github.com/chrisryugj/kordoc (MIT, Copyright (c) 2026 chrisryugj)
- 쓰는 판: 4.25.3 (npm `kordoc`, 정확한 판 고정) · HWP 저장에 `@rhwp/core` 0.9.0 (MIT)
- 쓰는 곳: `lib/hangul-kordoc.mjs` → `docs` 묶음 `read_hwp_as_markdown`·`fill_hwp_form`·`patch_hwp_from_markdown`
- 코드를 옮기지 않고 의존성으로 설치해 라이브러리 API(`parse`·`fillHwpx`·`hwpToHwpx`·`hwpxToHwp`·`patchHwp`·`patchHwpx`)를 부른다. 묶은 판(`dist/server.mjs`)에도 들어가지 않는다(외부 모듈). kordoc 과 그 의존성의 고지는 설치된 `node_modules/kordoc`(LICENSE·NOTICE·THIRD_PARTY/)에 있다.

## im-not-ai (humanize-korean)

- 저장소: https://github.com/epoko77-ai/im-not-ai (MIT, Copyright (c) 2026 epoko77-ai)
- 참고한 판: 커밋 c07df14 · `skills/humanize-korean/references/lexicon.json` v1.3
- 옮긴 곳: `lib/prose/generic-pack.json` (`docs` 묶음 `check_prose` 의 범용 팩)
- 옮긴 것: lexicon 전 115항목(change 61·conditional 54)을 규칙 하나씩으로. 좁은 탐지식 `regex`·`regex_exclude` 는 그대로 옮기되 다음만 바꿨다.
  - L-05·L-54 — 좁은 식에서 「한」(L-05)·「작용」(L-54)을 뺐다(상류 v2.4.3 이 `regex_detect` 에 한 정밀화와 같다).
  - L-08·L-54·INJ-03·INJ-09·INJ-29·INJ-30 — 제외어를 `regex_exclude` 와 `regex_detect_exclude` 의 합으로(상류 음성 예문 `test_detect_neg` 가 좁은 식에 걸렸다).
  - L-04·L-17·L-24·L-51 — 띄어쓰기 없는 긴 한글(L-24는 한글·영문) 줄에서 끝없는 글자 묶음을 반복해서 훑는 비용을 줄이기 위해 해당 갈래 앞에 경계를 붙였다. 일치가 끝난 자리에서는 `resume`으로 이어지는 일치도 찾는다. L-51의 「이는·이것은」은 문체와 공개 수사 검사 모두 어절 첫머리에서만 찾는다. 「보이는 사람」의 「이는」은 제외한다.
  - AST-44·L-32·L-78·L-79·L-87·INJ-08 — 맨 뒤에서 경계(공백·쉼표)를 먹던 `\s`·`[,\s]` 를 앞보기 `(?=…)` 로 바꿨다. 걸리는 자리(시작 칸)는 상류 식과 같고 걸린 글자에서 경계 글자만 빠진다(물러서기가 경계 공백 한 칸 겹침을 같은 자리로 보지 않게).
  - 표제어는 고칠 말 글에 실었다. `skip_genres` 는 우리 장르로 옮겼다(일반 → general, 보고서 → consulting, 논문은 대응 장르가 없어 쓰지 않음). 제외어를 후보 앞뒤 12글자 안에서 찾는 방식은 `scripts/lexical_layer.py` 를 따랐다(단 창은 줄 안에서만 본다 — 상류는 글 전체).
  - 등급(전부 B)·법률 트랙 keep/change 판정(keep 5항목은 `skipGenres: [legal, official]`)·사유·출력 방식과 규칙 실행기(`lib/prose/check.mjs`)는 k-labor 가 새로 썼다.
- 추가 흡수(v1.5): 커밋 2b38e63(https://github.com/epoko77-ai/im-not-ai/commit/2b38e63, MIT) · `lexicon.json` v1.5 197항목 중 30항목 — ISS-001~ISS-013(영어 직역 표현)과 빗댄 말 계열 WEB-007·008·014·021·022·023·026·027·030·032·033·035·037·039·040·042·043. 우리 문서(의견서·발송본·컨설팅 보고서·내부 메모·산재 판례 등 약 1,300건)에 돌려 정당한 용법에 걸린 항목(WEB-001·002·005·017·018·036·048, ISS-014)은 넣지 않았다. 좁은 식 `regex` 와 `regex_exclude` 를 그대로 옮기되 WEB-033 은 「맞닿아 있-」만 보도록 좁혔다(「맞닿은 행」처럼 문자 그대로 쓴 꼴 제외). 등급(B)·사유·고칠 말 문구는 k-labor 가 새로 썼다(상류 `how`·`change_when` 문장은 옮기지 않았다).
- 법률 글 AI 팩(`lib/prose/legal-ai-pack.json`, 2026-12-19) — `density` 의 「A가 아니라 B」 대구 표층형 식 `kl-D-antithesis` 는 같은 판(c07df14) `metrics_v2.py` 의 `_ANTITHESIS_RE` 를 그대로 옮겼다(윤문 대조 `preserve.mjs` 와 같은 식). 구조 알림(`checks.structure` — 문장 길이 고름·문단 길이 고름·문단 첫머리 나열·접속 표지)과 나열·줄표 밀도 알림은 상류의 구조·리듬 범주(나열·대구·줄표·문장 리듬)를 참고해 k-labor 가 새로 쓴 지표다. 상류 코드·문턱값은 옮기지 않았고, 문턱은 판례·노동부 회신(사람 글)과 AI 글 빈도로 k-labor 가 정했다. 관용구 규칙(`kl-AI-*`)·묶음 올리기는 k-labor 것이다.
- 시험 픽스처: 같은 145항목(v1.3 115 + v1.5 30)의 합성 예문(`test_positive`·`test_negative`·`test_detect_neg`)을 그대로 `tests/fixtures/prose/imnotai-lexicon-examples.json` 에 옮겼다(저장소 시험용 — npm 판에는 들어가지 않는다).
- 윤문 뒤 보존 대조(`lib/prose/preserve.mjs`, `docs` 묶음 `check_rewrite`) — 같은 판(c07df14)의 `scripts/checks.py`·`scripts/verify_gates.py`·`scripts/restore_modality.py`·`skills/humanize-korean/references/metrics_v2.py` 를 보고 새로 썼다.
  - 옮긴 것: 당위·추측 표지 사전(`verify_gates.py` 의 `DEONTIC_RE`·`HEDGE_RE` 갈래 — 「-아/어/여야」 앞 음절을 받침 없는 열린 음절로 좁히는 조건 포함)과 대구 표층형 식(`metrics_v2.py` `_ANTITHESIS_RE`). 표지 사전에는 법령 글 꼴(아니 된다·서는 안 된다·지 못한다 / 사료된다·볼 여지·기 어렵)을 더했고, 「듯하」는 활용형(듯한·듯합니다)까지 받게 넓혔다.
  - 가져온 발상: 수치·인용 보존(`checks.py` — 단 k-labor 는 수치를 주입만이 아니라 추가·삭제·변경 모두 개수까지 세고, 인용은 길이·발화 동사와 상관없이 전부 본다), 글자 변경률 30% 경고·50% 중단과 대구 전멸(원문 5개 이상 → 0개) 문턱(`verify_gates.py`·`metrics_v2.py`), 당위·추측을 총수가 아니라 짝 문장으로 보는 방식과 문자 바이그램 Dice 유사도·Needleman-Wunsch 문장 정렬(간격 −0.4)·짝 유사도 하한 0.35(`restore_modality.py`).
  - k-labor 가 새로 쓴 것: 같은 문장을 닻으로 먼저 맞추고 바뀐 덩어리 안에서만 글자 대조(Myers)·문장 정렬을 하는 실행기, `[관련 …]` 블록 불변, 노동 법령 용어 목록, 상태어·출력 방식.

```
MIT License

Copyright (c) 2026 epoko77-ai

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 평이한 말 검사에 참고한 공개 프로젝트

`lib/prose/norms.mjs`의 선택 검사 `plain`을 만들 때 아래 검사 범주를 참고했습니다. 정규식과 예문은 k-labor에서 새로 작성했습니다.

- [hjongc/humanizer-kr](https://github.com/hjongc/humanizer-kr) · [MIT](https://github.com/hjongc/humanizer-kr/blob/main/LICENSE) · `korean-source-rules.md`의 겹친 말(S4)과 이중 피동(S8)
- [leeandev/stop-slop-ko](https://github.com/leeandev/stop-slop-ko) · [MIT](https://github.com/leeandev/stop-slop-ko/blob/main/LICENSE) · `slop_scan.py`의 「되어지다」 계열 이중 피동(`TL_DOEEOJI`)
- [im-not-ai](#im-not-ai-humanize-korean) · `metrics_v2.py`의 이중 피동 집계(`double_passive_count`). MIT 고지는 위 im-not-ai 절에 있습니다.

```
MIT License

Copyright (c) 2026 humanizer-kr contributors
Copyright (c) 2026 leeandev

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 묶어 넣은 라이브러리 (office 묶음)

`dist/server.mjs` 에 아래 라이브러리를 그대로 묶어 넣습니다. 두 라이브러리 모두 MIT 이며 전문은 각 패키지의 `LICENSE` 와 같습니다.

### pptxgenjs

- 저장소: https://github.com/gitbrent/PptxGenJS
- 판: 4.0.1 (npm `pptxgenjs`)
- 쓰는 곳: `src/lib/office/pptx/` (PPTX 만들기)

```
The MIT License (MIT)

Copyright (c) 2015-2022 Brent Ely

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### exceljs

- 저장소: https://github.com/exceljs/exceljs
- 판: 4.4.0 (npm `exceljs`)
- 쓰는 곳: `src/lib/office/xlsx/` (XLSX 검사·추출·채우기·만들기), 노사협의회 기록 묶음

```
The MIT License (MIT)

Copyright (c) 2014-2019 Guyon Roche

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## 덱 아이콘 (office 묶음)

덱 장에 넣는 선 아이콘을 PNG 로 구워 `src/lib/office/pptx/design/icons-data.ts` 에 담았습니다(묶은 판 끝에 출처 주석이 남습니다).
원본 SVG 와 아이콘별 출처는 저장소 `scripts/office/icons/`(`svg/`·`icons.json`)에 있습니다. 바꾼 것은 SVG 를 PNG(한 색 + 투명도)로 구운 것뿐이고 도형은 그대로입니다.
컨베이어·사다리 아이콘은 k-labor 가 직접 그렸습니다(MIT).

### Lucide

- 저장소: https://github.com/lucide-icons/lucide
- 판: npm `lucide-react` 0.577.0 의 아이콘 노드
- 쓰는 곳: `src/lib/office/pptx/design/icons-data.ts`

```
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2026 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2026.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The MIT License (MIT) (for portions derived from Feather)

Copyright (c) 2013-2026 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Tabler Icons

- 저장소: https://github.com/tabler/tabler-icons
- 판: 3.52.0 (npm `@tabler/icons`) — 계단(stairs-up)·구급함(first-aid-kit)
- 쓰는 곳: `src/lib/office/pptx/design/icons-data.ts`

```
MIT License

Copyright (c) 2020-2026 Paweł Kuna

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

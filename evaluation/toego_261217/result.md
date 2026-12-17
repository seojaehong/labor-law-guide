# 퇴고 발견 대장 9건 검증 · 2026-12-17

기준은 `8dd68901`, 빌드한 코드 커밋은 `77766002`이다. 추가한 7개 경고는 모두 B(문맥 확인)다. 공개 규범 검사 3건은 엔진에 적용했다. 나머지 6건은 비공개 팩에 제안을 반영해야 작동한다. 실제 팩 파일은 바꾸지 않았다.

## 검증

- 루트 `npm.cmd ci`와 `npm.cmd --prefix tools/k-labor ci` 모두 rc 0. 하위 패키지 설치 전의 esbuild 오류와 설치 중간 실행 결과를 제외했다.
- 각 번호의 합성 시험을 수정 전에 실패시키고 수정한 뒤 통과시켰다. 로컬 로그는 같은 디렉터리의 `번호-red.log`, `번호-green.log`이며 #38의 첫 검사는 `38-initial-red.log`, `38-initial-green.log`에 있다.
- `npm.cmd --prefix tools/k-labor run build` rc 0 (`build.log`). `node scripts/build-toego-browser.mjs` rc 0 (`browser-build.log`).
- `tools/k-labor/dist/toego.mjs`를 합성 팩과 표준 입력으로 실행해 9건을 확인했다. rc 0 (`smoke.log`). SHA-256은 `bf8dcf90ec44d41f09f658e59efe3ec58f99caf918e8c282268aa708934a32a4`로 build-info와 일치했다.
- 관련 Vitest 19개 파일에서 1,298건 통과, 실패 0건 (`target.log`). `tests/unit/`의 toego-, norms-, prose-, semantic-check, rhetoric-check 시험을 포함한다.
- 전체 `CI=true` 환경에서 `npm.cmd test -- --maxWorkers=6 --no-color` 실행 결과는 **8,995건 통과, 62건 실패, 18건 건너뜀, 2건 예정, rc 1** (`full-final.log`).
- 447개 파일 중 427개 통과, 13개 실패, 7개 건너뜀. 실패 파일 중 5개는 시험 수집 단계에서 멈췄다. 실패한 시험 62건은 퇴직금 관련 51건, 화면 구성 3건, Python 대조 7건(`spawnSync python3 EACCES`), HWP 저장 실패 처리 1건이다. 계산기 시험 등에서 `window is not defined`가 발생했다. 기준 커밋 전체를 별도로 실행하지 않아 기존 실패 여부는 확정하지 않았다.

## 항목별 결과

엔진 파일은 `tools/k-labor/lib/prose/` 기준이다. 시험 이름 앞에 표의 번호와 공백이 붙는다. 시험 파일은 `tests/unit/toego-findings.test.ts`다.

| 번호 | 고친 파일과 줄 | 시험 이름과 줄 | 적용 위치와 커밋 | 남은 한계 |
|---|---|---|---|---|
| #36 | check.mjs:472,558,840–841,866–872,949 · pack_patch.json:4–12 | separates fact review narration from other sections (65) | 엔진 + 팩 제안 · e15777c1 | 마크다운 제목의 상위 장까지 본다. 첫 제목 앞이나 제목이 없는 발췌문은 사실관계일 수 있어 검사한다. 주어에서 60자 안의 표현만 본다. |
| #37 | check.mjs:471,557,839,948 · pack_patch.json:15–20 | requires a disciplinary title before suggesting a role change (77) | 엔진 + 팩 제안 · 30d3ff51 | 전용 장르가 없어 첫 비공백 줄의 1단계 제목 또는 제한된 일반 제목에서 ‘징계’를 확인한다. 표지가 따로 있으면 놓칠 수 있다. |
| #38 | norms.mjs:186–195 | flags a missing separator only between parallel items (17) | 엔진 punct · 762fc32c, 77766002 | 쉼표가 두 번 이상이고 징계 항목이 이어지거나 네 명사가 비·료·금·수당 중 같은 끝말을 공유할 때만 경고한다. 일반 명사구를 폭넓게 분리하지 않는다. |
| #39 | check.mjs:470,556,842,862–863,958–962 · pack_patch.json:23–28 | warns once at the second standalone marker per paragraph (88) | 엔진 + 팩 제안 · dea4aba3 | 빈 줄과 제목·인용·표·목록 시작으로 문단을 나눈다. 일반 줄바꿈은 이어 읽고 두 번째에 한 번만 경고한다. |
| #40 | pack_patch.json:31–38 | warns about abstract legal references but allows descriptions (100) | 팩 제안 · 213b3ac5 | legal 장르에서 수량·유형·행위 등 앞말을 단서로 삼는다. 실제 외관 설명인지 최종 판단은 사람이 한다. |
| #41 | pack_patch.json:41–46 | asks for the content behind numbered references (108) | 팩 제안 · 4d06d03c | 지시어·수량·명사 조합을 찾는다. 앞 목록을 실제로 대조하지 않는다. |
| #43 | pack_patch.json:49–50 | exempts a literal floor without silencing other concrete nouns (115) | 팩 제안 · 1ae89a3f | 회의실 등 장소 표현이 뒤에 있을 때만 R1의 해당 조각을 제외한다. 장소명이 생략되면 남을 수 있다. |
| #44 | norms.mjs:231,407 | exempts the standalone noun but retains verb endings (7) | 엔진 comma · 96f90225 | ‘제고’ 한 어절만 명사로 처리한다. ‘남기고’ 등 연결어미는 유지한다. |
| #46 | norms.mjs:439–461,485–491 | limits awkward endings to the end of a list item (38) | 엔진 listEnd · bc6606f6 | 기존 선택 검사 listEnd를 켜야 한다. 기존 목록 표지(`-`, `*`, `1.`, `1)`)와 항목 마지막 줄을 따르며 끝 괄호를 벗겨 검사한다. |

## 팩 반영과 전달

`pack_patch.json`은 병합 제안이다. 새 엔진에서 기존 rules 배열에 제안 5개를 더하고, semantic의 기존 R1 관형어 시작 자리에만 R1Prefix를 넣는다. semantic 절을 통째로 교체하면 안 된다. 실제 팩의 복사본에 메모리에서만 합쳐 합성 입력으로 검증했다. 문체 규칙 5건은 모두 B였고, R1의 건물 층 오탐 1건은 사라졌으며 양성 대조 3건은 유지됐다 (`pack-check.log`).

원래 작업트리의 Git 관리 경로는 쓰기 허용 범위 밖이라 index.lock 생성이 거부됐다. 원래 브랜치 HEAD는 기준 커밋에 남아 있다. 작업 파일은 현재 작업트리에 있으며 같은 기준에서 별도 로컬 Git 저장소 `evaluation/toego_261217/commits.git`에 번호별로 커밋했다. `evaluation/toego_261217/toego-261217.bundle`은 기준 커밋이 있는 저장소에서 사용할 수 있는 증분 번들이다. 로그·빌드 산출물·번들은 커밋에 포함하지 않았다. 푸시와 PR 생성은 하지 않았다.

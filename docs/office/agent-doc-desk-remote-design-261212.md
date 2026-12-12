# 에이전트용 문서 작업대 — 원격판 설계 (A안, 261212)

> 상태: 설계 초안. 배포·리전 변경·키 발급은 하지 않았다. 코드는 로컬판(`files` 묶음)과 작업자 `doc.*` op 까지 있다(창구 원격 도구는 아직).

## 1. 목표

사용자 말: "애르매스 듀엣 뮤즈 인스팅트 오픈클로 등 모든 에이전트에서 쉽게 온보딩되고 컴터와 동일한 결과물을 나오게 하는 것."

- 한글(hwp·hwpx)·엑셀·PPT(+워드·pdf)를 열고, 읽고, 쪽 그림으로 보고, 고쳐서 저장한다.
- 에이전트가 PC 에서 돌리든(stdio·CLI) 원격 커넥터로 부르든 **같은 입력 → 같은 결과 파일(sha256)**.
- 새로 만들지 않고 k-labor 의 기존 원격 구조(streamable HTTP `/api/mcp/mcp`)를 넓힌다.

## 2. 결론 먼저

| 층 | 자리 | 하는 일 |
|---|---|---|
| MCP 창구 | Vercel 서울(icn1), 지금의 `/api/mcp/mcp` | 도구 목록·인증·올림/내려받기 링크 발급·작업자 호출. 파일 바이트는 거의 싣지 않는다 |
| 작업자 | 기존 convert-worker, AWS Lambda 서울(ap-northeast-2) | `/jobs` 에 한글 op 를 더한다. 서명 URL 로 입력을 받고 결과를 올린다(최대 50MB) |
| 저장소 | **미정(§8-1)** — 지금 있는 것은 싱가포르 Supabase | 올린 원본·결과 파일. 서명 URL 만 오간다 |

엔진은 PC 판과 같은 묶음(kordoc·rhwp·k-labor/office)을 작업자 이미지에 싣는다. 결과의 `meta.engine`(빌드 해시)로 같은 엔진인지 대조한다.

## 3. 지금 있는 것

- **로컬 `files` 묶음**(이 브랜치): `doc_import`·`doc_read`·`doc_preview`·`doc_replace`. stdio·CLI 로만 돈다(파일을 쓰므로 원격판에 싣지 않음).
  - 같은 입력이면 같은 바이트: zip 항목 날짜를 원본 것으로 두고, hwp 를 옮긴 hwpx 는 날짜를 2000-01-01 로 고정한다(시험 있음).
- **원격 k-labor**: `src/app/api/mcp/[transport]/route.ts`. 무인증, `*RemoteSafe` 도구만, 요청 본문 64KB(`request-boundary.ts`), 결과 5MB. `preferredRegion='icn1'`, `maxDuration=60`. 양정 사례 도구만 `SANCTION_API_TOKEN`(Bearer 또는 `?key=`)으로 연다 — 고정 키 방식의 선례.
- **convert-worker**: 한 이미지로 Lambda 컨테이너·HTTP 서버. `/jobs` = 서명 URL 방식, 허용 호스트만(SSRF 차단), office op 는 작업 스레드에서 시간·힙 상한. 배포 안내서 기준 Lambda 2048MB·90초·동시성 5·함수 URL BUFFERED. **한글 op 는 없다**(LibreOffice 는 요즘 hwp·hwpx 를 못 연다 — 261123 실측).

## 4. 흐름

```
에이전트 ──(MCP, 작은 JSON)──▶ Vercel icn1 /api/mcp/mcp
   │                              │ ① doc_upload_link → 저장소 서명 PUT URL + fileId
   │◀─────────────────────────────┘
   │ ② 에이전트가 파일을 PUT (바이트는 Vercel 을 거치지 않음)
   │
   ├─(MCP)─▶ ③ doc_replace{fileId,…} ─▶ 작업자 POST /jobs {op:'doc.replace', inputUrl(GET 서명), outputUrl(PUT 서명)}
   │                                      작업자: GET → 고치기 → 다시 열어 확인 → PUT → {data, output.sha256, meta.engine}
   │◀─ ④ 결과 {counts, losses, sha256, resultFileId, downloadUrl(짧은 수명 GET 서명)}
```

파일을 PUT 할 수 없는 에이전트(셸·HTTP 가 없는 채팅형)는 둘 중 하나로 넣는다.
- **링크 가져오기**: 공개 https 링크를 주면 작업자가 내려받는다(지금 `doc_import url` 과 같은 규칙 — 자격 증명 든 URL 거절, 크기 상한).
- **작은 파일 base64**: 요청 본문 상한 안에서만. 지금 64KB 라 사실상 막혀 있고, 파일 도구에 한해 올리면 Vercel 본문 한도 4.5MB 가 끝이다(§8-3).

## 5. 원격 도구 (안)

| 도구 | 입력 | 출력 | 비고 |
|---|---|---|---|
| `doc_upload_link` | `name`, `bytes`(선언 크기) | `fileId`, `uploadUrl`(PUT, 수명 10분), `maxBytes` | 저장소 키는 창구에만 |
| `doc_import_url` | `url` | `fileId`, `kind`, `bytes`, `sha256` | 작업자가 받는다. 형식은 내용으로 판정 |
| `doc_read` | `fileId`, `maxRows?` | 마크다운 본문(상한 안) 또는 `resultFileId` | 본문이 크면 .md 파일로 내고 링크 |
| `doc_preview` | `fileId`, `pages?`, `scale?` | 쪽마다 PNG 링크(최대 20쪽), `pageCount`, `via` | hwp·hwpx=rhwp, pdf=pdfjs, docx·pptx·xlsx=LibreOffice→pdf |
| `doc_replace` | `fileId`, `replacements?`, `recolor?`, `saveAs?` | `counts`, `crossRun`, `recolored`, `pages`, `losses`, `warnings`, `sha256`, `resultFileId`, `downloadUrl` | 로컬판과 같은 거절 규칙(주민번호 모양·변경 추적·배포용·pdf) |
| `doc_download_link` | `fileId` | `downloadUrl`(GET, 수명 10분) | 다시 받기 |

입력·출력 이름은 로컬판과 맞춘다(`file` 자리에 `fileId`). 에이전트 안내문 하나로 두 판을 다 쓰게 하려는 것이다.

## 6. 작업자 확장

`JOB_OPS` 에 셋을 더한다.

| op | inputUrl | outputUrl | args |
|---|---|---|---|
| `doc.read` | 필요 | 선택(본문이 크면 .md 를 올림) | `{maxRows?}` |
| `doc.replace` | 필요 | 필요 | `{replacements?, recolor?, saveAs?}` |
| `doc.preview` | 필요 | 필요(쪽마다 하나 — `outputUrls[]`) | `{pages?, scale?}` |

- 묶음: `build.mjs` 가 `dist/office` 처럼 `dist/files/index.mjs`(doc-desk·doc-preview)를 따로 만든다. 작업자 이미지는 이것과 `rhwp_bg.wasm`·나눔고딕 글꼴을 복사한다. 이미지의 `fonts-nanum` 과 같은 글꼴 파일인지(판 차이) 해시로 확인한다 — 다르면 묶음의 글꼴을 쓴다.
- **새 의존**: 작업자 `package.json` 에 kordoc 4.25.3·@napi-rs/canvas 1.0.13(k-labor 와 같은 판)을 넣었다. rhwp·pdf.js 는 묶음 안에 묶였다. 작업자에는 잠금파일이 없어 kordoc 의 하위 의존 판은 빌드 때 풀린다 — 배포 전에 잠금파일을 두는 것이 좋다.
- 주민번호 모양 검사: 지금 작업자는 결과를 검사하지 않는다(README). `doc.replace` 는 로컬판처럼 작업자 안에서 바꾼 뒤 글을 검사하고, 걸리면 PUT 하지 않는다.
- `doc.preview` 는 `outputUrls[]`(1~20)를 받아 쪽마다 올리고, 받은 수보다 많은 쪽은 그리지 않는다(에이전트가 그림을 바로 보게 쪽마다 둠).

## 7. "컴터와 동일한 결과" 확인

| 대상 | 맞춰 볼 것 | 기준 |
|---|---|---|
| `doc_replace` 결과 파일 | sha256 | 완전히 같아야 함 |
| `doc_read` 본문 | 글자열 | 완전히 같아야 함 |
| `doc_preview` 그림 | 쪽 수, 그림 크기, 화소 차이 | 쪽 수·크기 같음, 화소 차이 0.5% 이하(글꼴 렌더 차이 허용) |
| 엔진 | `meta.engine`(빌드 해시), 글꼴 sha256 | 같아야 함 |

시험 `tools/convert-worker/test/sameness.mjs`(다음 단계): 견본 5종(hwp·hwpx·docx·pptx·xlsx)을 ① PC CLI(`k-labor call`) ② 작업자 HTTP 모드(Docker, 로컬 저장소 흉내)로 돌려 위 표를 맞춘다. 배포 없이 돈다.

이 브랜치에서 이미 확인한 것: 같은 입력을 2초 간격으로 두 번 고쳐도 5종 모두 sha256 이 같다.

## 8. 미해결 쟁점

1. **저장소가 싱가포르 Supabase다.** 창구·작업자는 서울인데 고객 문서가 나라 밖에 잠깐이라도 놓인다. 안:
   - (가) S3 서울 버킷 + 서명 URL — 작업자와 같은 리전·같은 계정, 수명 주기 규칙으로 자동 삭제.
   - (나) Supabase 서울 리전 새 프로젝트 — 지금 코드 모양을 덜 바꾼다.
   - (다) 그대로 둔다 — 개인정보 처리방침에 국외 이전을 적어야 하는지 검토 필요.
   설계는 저장소를 `StorageAdapter{ signPut, signGet, delete }` 로 감싸 어느 쪽이든 끼우게 한다.
2. **vercel.json `regions: ["sin1"]` 과 라우트 `preferredRegion='icn1'` 이 다르다.** 라우트 설정이 이기는지는 배포 뒤 응답 머리줄(`x-vercel-id`)로 확인해야 한다(미실측). 리전은 바꾸지 않았다.
3. **본문 상한.** 창구 64KB(우리 설정)·Vercel 4.5MB·Lambda 동기 응답 6MB. 파일은 서명 URL 로만 다니게 해서 세 한도를 모두 피한다.
4. **시간.** 창구 60초, 작업자 90초. 25.9MB 백서 같은 큰 한글 파일의 쪽 그림은 넘을 수 있다 — `pages` 로 나눠 부르게 하고, 그래도 넘으면 작업 번호를 주고 나중에 묻는 방식(비동기)으로 바꾼다.
5. **보관.** 올린 파일은 기본 1시간 뒤 지운다(안). 기존 `/api/cron/retention` 에 붙인다.
6. **인증 — 사용자 답 대기.** (1) 무인증 (2) 고정 키(`?key=`, 양정 사례 방식) (3) OAuth. 권고: 계산 도구는 지금처럼 무인증, **파일 도구만 OAuth(필요할 때 로그인)**. Claude 커넥터 요건: 401 + `WWW-Authenticate` resource_metadata, PKCE S256, 콜백 `https://claude.ai/api/mcp/auth_callback`, 토큰 응답 10초 안.

## 9. 에이전트별 온보딩

| 방식 | 대상 | 한 줄 |
|---|---|---|
| 원격 MCP URL | Claude(듀엣·claude.ai 커스텀 커넥터) 등 streamable HTTP 를 받는 에이전트 | `https://<도메인>/api/mcp/mcp` |
| stdio | PC 에서 도는 에이전트 | `npx -y k-labor mcp --groups files,office,hangul` |
| CLI | 셸만 있는 에이전트 | `npx -y k-labor call doc_replace args.json --groups files` |

헤르메스·뮤즈·인스팅트·오픈클로가 각각 무엇을 받는지는 확인하지 않았다(이름도 사용자 확인 전). 받는 방식을 확인한 뒤 표에 칸을 더한다.

## 10. 순서 (배포 없이 할 수 있는 것부터)

1. ✓ `dist/files` 묶음 + 작업자 `doc.*` op(`lib/doc-jobs.mjs` 를 PC 판과 같이 씀). 작업자 HTTP 서버로 돌린 결과와 PC CLI 결과의 sha256 이 같음(`tools/convert-worker/test/doc-jobs.test.mjs`). Docker 이미지 빌드·Lambda 실행은 아직.
2. 창구 원격 도구 + `StorageAdapter`(시험용 메모리 저장소) + 시험.
3. 같음 시험(§7).
4. 인증(§8-6 답 뒤).
5. 배포·저장소·키 — 사용자 승인 뒤.

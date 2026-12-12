# 원격 문서 도구 — 설정 안내 (S3 서울 + 파일 도구만 로그인)

사용자 결정(261212): 저장소는 **AWS S3 서울(ap-northeast-2)**, 인증은 **계산·서식 도구는 지금처럼 무인증, 고객 파일을 다루는 도구만 로그인(OAuth)**.

코드는 PR 에 다 들어 있고, 아래 환경변수가 **모두** 있어야 켜진다. 하나라도 없으면 `/api/mcp/files`·`/api/oauth/*`·`/.well-known/oauth-*` 는 404 이고 지금의 `/api/mcp/mcp` 는 아무것도 바뀌지 않는다.
아래 작업은 AWS·Vercel 계정 주인이 한다(요금·권한이 생기는 일이라 코드 작업에서 하지 않았다).

## 리전 정리

| 무엇 | 어디 | 비고 |
|---|---|---|
| 고객 파일 저장소(새로) | **서울** ap-northeast-2 S3 | 이 안내서 |
| 무거운 작업(작업자) | 서울 Lambda convert-worker | safeguard-contest-mvp 의 기존 작업자 |
| MCP 입구(Vercel 함수) | 라우트는 `preferredRegion='icn1'`(서울), **vercel.json 은 `regions:["sin1"]`(싱가포르)** | 어느 쪽이 이기는지 배포 뒤 응답의 `x-vercel-id` 로 확인해야 한다(미실측). 파일 바이트는 입구를 거치지 않는다 — 입구는 서명 주소만 만든다 |
| 지금 Supabase | 싱가포르 | 원격 파일 도구는 쓰지 않는다 |

## 1. S3 버킷과 역할 만들기 (AWS 계정 주인)

`template.yaml`(CloudFormation)이 만드는 것:

- 비공개 버킷(공개 접근 전부 막음, 서버 쪽 암호화, TLS 아닌 접근 거부)
- 수명 규칙: `files/` 아래는 **1일** 뒤 삭제(안전망. 앱은 1시간 뒤 지운다)
- CORS: `https://yellowenvelope.kr` 에서 GET·HEAD 만(일의 무늬 편집기가 파일을 받아 올 때)
- Vercel OIDC 공급자 + 역할: **이 프로젝트의 운영 배포만** 맡을 수 있고, 권한은 이 버킷의 `files/*` 읽기·쓰기·지우기와 목록뿐

```bash
# 먼저 검사(아무것도 만들지 않음)
aws cloudformation validate-template --region ap-northeast-2 --template-body file://infra/doc-files/template.yaml
# 만들기
aws cloudformation deploy --region ap-northeast-2 \
  --template-file infra/doc-files/template.yaml --stack-name k-labor-doc-files \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides TeamSlug=<Vercel 팀 슬러그> ProjectName=labor-law-guide BucketName=<버킷 이름>
```

- 이 계정에 `oidc.vercel.com/<팀>` 공급자가 이미 있으면 `CreateOidcProvider=false`.
- Vercel 프로젝트의 OIDC 발급 방식이 **Team** 이어야 한다(Settings → Security → Secure backend access with OIDC federation). Global 이면 template 의 공급자 주소·조건 키를 `oidc.vercel.com` 으로 바꾼다.
- template 은 문법만 확인했다(`validate-template` 은 아직 돌리지 않았다).

**대안 — 고정 키.** OIDC 를 쓰지 않으려면 위 역할과 같은 권한(이 버킷 `files/*` + `files/*` 목록)만 가진 IAM 사용자를 만들고 접근 키를 `DOC_FILES_ACCESS_KEY_ID`·`DOC_FILES_SECRET_ACCESS_KEY` 에 넣는다. 오래 가는 키라 권장하지 않는다.

## 2. 작업자(convert-worker) 설정

작업자는 서명 주소로만 파일을 받고 쓰므로 S3 권한이 필요 없다. 허용 호스트만 더한다.

- `ALLOWED_STORAGE_HOSTS` 에 스택 출력 `StorageHost`(`<버킷>.s3.ap-northeast-2.amazonaws.com`) 추가
- 작업자 이미지에 `doc.*` op(문서 작업대)가 들어간 판이어야 한다 — 이 PR 의 작업자 코드. 이미지 빌드·배포는 아직 하지 않았다.
- 작업자 lockfile 이 없다(이 PR 범위 밖, 배포 전 정리 필요).

## 3. Vercel 환경변수 (Production)

| 이름 | 값 |
|---|---|
| `MCP_OAUTH_SECRET` | 32자 이상 무작위 값(예: `openssl rand -base64 48`). 바꾸면 모든 로그인이 끝난다 |
| `DOC_FILES_ALLOWED_EMAILS` | 로그인할 수 있는 이메일, 쉼표로. `@회사.kr` 은 그 도메인 전체, `*` 는 누구나. **비우면 아무도 로그인 못 한다** |
| `DOC_FILES_BUCKET` | 스택 출력 `BucketName` |
| `DOC_FILES_REGION` | `ap-northeast-2`(기본값이라 생략 가능) |
| `DOC_FILES_ROLE_ARN` | 스택 출력 `RoleArn` |
| `DOC_WORKER_URL` · `DOC_WORKER_TOKEN` | 작업자 주소와 `CONVERT_TOKEN` |
| `NEXT_PUBLIC_HWP_OPEN_HOSTS` | 편집기가 링크로 열어도 되는 저장소 호스트 = `StorageHost` |
| `RESEND_API_KEY` | 이미 있음(뉴스레터). 로그인 코드 메일을 `news@yellowenvelope.kr` 에서 보낸다 |
| `CRON_SECRET` | 이미 있음. 하루 한 번 `/api/cron/doc-files-sweep` 이 전체를 쓴다 |

## 4. 연결해 보기 (배포 뒤)

1. Claude 설정 → 커넥터 → 사용자 지정 커넥터 추가 → `https://yellowenvelope.kr/api/mcp/files`
2. 로그인 화면에서 허용한 이메일 → 메일로 온 6자리 코드
3. 도구 목록에 `doc_upload_link`·`doc_read`·`doc_replace`·`doc_download_link` 와 계산 도구가 함께 보이면 성공
4. 한글 파일을 올려 고친 뒤 `editorUrl` 을 열어 일의 무늬 편집기에서 바로 열리는지(컴퓨터·휴대폰)

계산·서식만 쓰는 에이전트는 지금처럼 `https://yellowenvelope.kr/api/mcp/mcp`(로그인 없음).

## 왜 주소를 둘로 나눴나

같은 주소에서 「계산은 그냥, 파일 도구를 부를 때만 로그인」을 하려면 클라이언트가 도구 호출 도중의 401 을 받아 로그인을 시작해야 한다. Claude 등 대부분의 커넥터 화면은 **연결할 때** 로그인 여부를 정하므로 이 방식은 클라이언트마다 될지 모른다. 그래서 무인증 주소(`/mcp`)는 그대로 두고, 로그인 주소(`/files`)에는 계산 도구와 파일 도구를 함께 실었다. 결과는 같다 — 계산은 로그인 없이, 파일은 로그인해야만.

## 한계

- 개별 토큰 취소는 없다(상태 없는 서명 토큰). 사람을 빼려면 `DOC_FILES_ALLOWED_EMAILS` 에서 지운다 — 새 로그인·새로 고침은 막히지만 이미 받은 access token 은 최대 1시간 남는다. 전부 끊으려면 `MCP_OAUTH_SECRET` 을 바꾼다.
- 메일 코드 시도 횟수(5번)는 함수 인스턴스 메모리로 센다 — 인스턴스가 여럿이면 대략의 상한이다.
- 에이전트가 파일을 올리려면 HTTP PUT 을 할 수 있어야 한다(셸·코드 실행이 있는 에이전트). 그런 도구가 없는 대화형 앱은 올릴 수 없다.

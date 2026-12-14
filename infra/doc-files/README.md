# 원격 문서 도구 — 설정 안내 (S3 서울 + 파일 도구만 로그인)

사용자 결정(261212): 저장소는 **AWS S3 서울(ap-northeast-2)**, 인증은 **계산·서식 도구는 지금처럼 무인증, 고객 파일을 다루는 도구만 로그인(OAuth)**.

코드는 master 에 들어갔고(#405), 4절의 환경변수가 **모두** 있어야 켜진다. 하나라도 없으면 `/api/mcp/files`·`/api/oauth/*`·`/.well-known/oauth-*` 는 404 이고 지금의 `/api/mcp/mcp` 는 아무것도 바뀌지 않는다.
AWS·Vercel 계정 작업은 계정 주인이 한다(요금·권한이 생기는 일이라 코드 작업에서 하지 않았다).

## 리전 정리

| 무엇 | 어디 | 비고 |
|---|---|---|
| 고객 파일 저장소 | **서울** ap-northeast-2 S3 `k-labor-docs-752308549009-apne2` | 261212 만들어짐(1절) |
| 무거운 작업(작업자) | 서울 Lambda `k-labor-convert-worker` | SafeClaw 문서 변환과 같은 작업자 |
| MCP 입구(Vercel 함수) | 라우트는 `preferredRegion='icn1'`(서울), **vercel.json 은 `regions:["sin1"]`(싱가포르)** | 어느 쪽이 이기는지 배포 뒤 응답의 `x-vercel-id` 로 확인(미실측). 파일 바이트는 입구를 거치지 않는다 — 입구는 서명 주소만 만든다 |
| 지금 Supabase | 싱가포르 | 원격 파일 도구는 쓰지 않는다 |

## 1. 버킷 — 이미 있음

`k-labor-docs-752308549009-apne2`(ap-northeast-2). 261212 읽어 본 상태:

| 항목 | 상태 | 할 일 |
|---|---|---|
| 공개 접근 차단 | 4개 모두 켬 | 없음 |
| 객체 소유권 | BucketOwnerEnforced(ACL 꺼짐) | 없음 |
| 암호화 | SSE-S3(AES256) + 버킷 키, SSE-C 막힘 | 없음 |
| 버전 관리 | 켠 적 없음 | 없음(켜지 말 것 — 지운 파일이 이전 버전으로 남는다) |
| 수명 규칙 | **모든 객체** 1일 뒤 만료 + 미완료 멀티파트 1일 뒤 중단 | 없음 |
| 버킷 정책 | 없음 | TLS 아닌 접근 거부 — `template.yaml` 이 붙인다 |
| CORS | 없음 | **필요** — 2절 |
| 접근 주체(역할·사용자) | 없음 | **필요** — 3절 |

### 보관 시간

- 앱은 **1시간이 지난 파일부터** 지운다(`RESULT_RETENTION_SEC`). 지우는 때는 ① 같은 사람이 새로 올릴 때 그 사람 칸 ② 하루 한 번 크론 `/api/cron/doc-files-sweep`.
- 버킷 수명 규칙(모든 객체 1일)이 상한이다. 그래서 **늦어도 하루 안에 모두 지워진다**(`RETENTION_MAX_SEC`). S3 수명 규칙은 하루에 한 번 처리되므로 실제로는 하루를 조금 넘길 수 있다.
- 도구 안내문·로그인 화면은 「1시간 뒤 바로 지운다」가 아니라 「1시간이 지나면 지우기 시작해 늦어도 하루 안에 모두」라고 말한다.
- Vercel Pro 요금제면 `vercel.json` 크론을 매시(`0 * * * *`)로 바꿔 1시간에 가깝게 지울 수 있다. Hobby 는 하루 한 번까지만 허용한다(더 자주로 바꾸면 배포가 실패한다).

## 2. CORS

| 누가 | 무엇을 | 필요한 규칙 |
|---|---|---|
| 「일의 무늬」 편집기(`https://yellowenvelope.kr/hwp-editor`) | 서명 GET 주소로 파일을 받아 연다(브라우저) | **GET·HEAD**, Origin `https://yellowenvelope.kr` |
| 편집기 「대화로 보내기」(`/hwp-editor`·`/doc-edit`) | `/api/doc-files/save` 가 준 서명 PUT(크기 서명)으로 고친 hwpx 를 올린다(브라우저) | **PUT**(`content-type`), Origin `https://yellowenvelope.kr` |
| 에이전트 | 서명 PUT 주소로 올린다(셸·코드 실행 — 브라우저 아님) | 필요 없음(CORS 는 브라우저만 검사한다) |
| 작업자(Lambda) | 서명 GET·PUT 주소로 읽고 쓴다(서버) | 필요 없음 |

지금 넣을 규칙은 `cors.json`(GET·HEAD + 「대화로 보내기」 PUT):

```bash
aws s3api put-bucket-cors --region ap-northeast-2 \
  --bucket k-labor-docs-752308549009-apne2 --cors-configuration file://infra/doc-files/cors.json
aws s3api get-bucket-cors --region ap-northeast-2 --bucket k-labor-docs-752308549009-apne2
```

PUT 규칙(`hwp-editor-save-put`)은 편집기 「대화로 보내기」가 쓴다 — 넣기 전에는 그 버튼이 「저장소에 올리지 못했습니다」로 끝나고, 내려받기는 그대로 된다. `content-length` 는 브라우저가 스스로 붙이는 머리줄이라 허용 목록에 넣지 않아도 되고, 파일 형식을 보내려면 `content-type` 만 허용한다. 서명 PUT 은 `content-length` 를 서명에 넣으므로 브라우저가 보낼 파일 크기와 `bytes` 가 정확히 같아야 한다:

```json
{
  "ID": "browser-upload-put",
  "AllowedOrigins": ["https://yellowenvelope.kr"],
  "AllowedMethods": ["PUT"],
  "AllowedHeaders": ["content-type"],
  "ExposeHeaders": ["ETag"],
  "MaxAgeSeconds": 600
}
```

`www.yellowenvelope.kr` 은 middleware 가 `yellowenvelope.kr` 로 넘기므로 따로 넣지 않는다. 미리보기 배포(`*.vercel.app`)는 넣지 않는다 — 운영 역할만 저장소에 닿는다.

## 3. 자격 증명 — 두 방식 비교

Vercel 입구는 S3 에 ① 서명 PUT·GET 주소 만들기 ② 파일 있는지 보기(HEAD) ③ 지우기 ④ 목록(청소)만 한다. 서명 주소는 **만든 자격 증명의 권한으로** 동작하므로 서명용 권한도 같은 최소 권한이면 된다.

| | 방식 1. Vercel OIDC → IAM 역할 (**권장**) | 방식 2. IAM 사용자 접근 키 |
|---|---|---|
| 비밀값 | **없음**. Vercel 이 요청마다 주는 OIDC 토큰으로 1시간짜리 임시 자격을 받는다 | 오래 가는 키 한 쌍을 Vercel 환경변수에 둔다 |
| 새어 나갔을 때 | 토큰은 몇 분~1시간 뒤 끝난다. 신뢰 조건이 이 프로젝트의 **production** 배포로 묶여 있다 | 키를 지울 때까지 어디서든 쓸 수 있다. 미리보기 배포에도 넣으면 거기서도 닿는다 |
| 준비 | Vercel 팀 OIDC 공급자를 IAM 에 등록 + 역할(이 템플릿). Vercel 프로젝트 OIDC 발급 방식이 **Team** 이어야 한다 | 사용자(이 템플릿) + 콘솔에서 접근 키 만들기 |
| 운영 | 키 교체 없음 | 90일 정도마다 교체 권장, 교체 때 재배포 |
| 서명 주소 수명 | 임시 자격이 끝나면 주소도 끝난다. 코드는 20분 남으면 새로 받아 15분짜리 편집기 링크보다 늘 길게 둔다 | 지정한 수명(내려받기 10분·편집기 15분) 그대로 |
| 막히는 경우 | OIDC 발급 방식이 Global 이면 템플릿의 공급자 주소·조건 키를 `oidc.vercel.com` 으로 바꿔야 한다 | 없음 |
| 환경변수 | `DOC_FILES_ROLE_ARN` | `DOC_FILES_ACCESS_KEY_ID`·`DOC_FILES_SECRET_ACCESS_KEY` |

권장: **방식 1**. 비밀값이 없고 운영 배포에만 묶인다. 방식 1이 막히면(OIDC 설정을 바꿀 수 없을 때) 방식 2로 시작해도 코드는 같다 — 환경변수만 다르다.

### 두 방식 공통 최소 권한 (템플릿의 `DocFilesAccessPolicy`)

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "ObjectsUnderFiles", "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::k-labor-docs-752308549009-apne2/files/*" },
    { "Sid": "ListFilesPrefix", "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::k-labor-docs-752308549009-apne2",
      "Condition": { "StringLike": { "s3:prefix": ["files/*"] } } }
  ]
}
```

- 버킷 안 `files/<사람별 칸>/…` 만 쓴다. 다른 접두어·버킷 설정·암호화 키 권한은 주지 않는다.
- HEAD 는 `s3:GetObject` 로 된다. SSE-S3 라 KMS 권한은 필요 없다.

### 방식 1 신뢰 정책 (역할)

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Federated": "arn:aws:iam::<계정>:oidc-provider/oidc.vercel.com/<팀 슬러그>" },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": { "StringEquals": {
      "oidc.vercel.com/<팀 슬러그>:aud": "https://vercel.com/<팀 슬러그>",
      "oidc.vercel.com/<팀 슬러그>:sub": "owner:<팀 슬러그>:project:labor-law-guide:environment:production"
    } }
  }]
}
```

### Lambda 작업자 역할

**S3 권한을 더하지 않는다.** 작업자는 입구가 만든 서명 주소로만 읽고 쓰고, `ALLOWED_STORAGE_HOSTS` 에 있는 호스트만 연다(SSRF 차단). 실행 역할은 지금처럼 `AWSLambdaBasicExecutionRole` 만.
(작업자가 서명 없이 버킷을 직접 다루게 바꾼다면 그때만 위 최소 권한을 실행 역할에 붙인다 — 지금 설계에는 없다.)

### 만들기 (AWS 계정 주인)

```bash
# 먼저 검사(아무것도 만들지 않음)
aws cloudformation validate-template --region ap-northeast-2 --template-body file://infra/doc-files/template.yaml

# 방식 1(권장) — OIDC 공급자 + 역할 + 최소 권한 + TLS 강제 정책
aws cloudformation deploy --region ap-northeast-2 \
  --template-file infra/doc-files/template.yaml --stack-name k-labor-doc-files \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides CredentialMode=oidc

# 방식 2 — 사용자 + 최소 권한 + TLS 강제 정책. 접근 키는 콘솔 IAM → 사용자 → 보안 자격 증명에서 따로 만든다
aws cloudformation deploy --region ap-northeast-2 \
  --template-file infra/doc-files/template.yaml --stack-name k-labor-doc-files \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides CredentialMode=user
```

- 기본값: 버킷 `k-labor-docs-752308549009-apne2`(만들지 않음, `CreateBucket=false`), 팀 `seojaehongs-projects`, 프로젝트 `labor-law-guide`.
- 이 계정에 `oidc.vercel.com/<팀>` 공급자가 이미 있으면 `CreateOidcProvider=false`.
- 기존 convert-worker 배포 역할(GitHub OIDC)은 ECR 하나·Lambda 코드 교체만 할 수 있어 이 스택을 만들 수 없다. 관리자 자격으로 돌린다.

## 4. 환경변수

### Vercel (labor-law-guide, Production) — `vercel-env.example`

| 이름 | 값 |
|---|---|
| `MCP_OAUTH_SECRET` | 32자 이상 무작위 값(예: `openssl rand -base64 48`). 바꾸면 모든 로그인이 끝난다 |
| `DOC_FILES_ALLOWED_EMAILS` | 로그인할 수 있는 이메일, 쉼표로. `@회사.kr` 은 그 도메인 전체, `*` 는 누구나. **비우면 아무도 로그인 못 한다** |
| `DOC_FILES_BUCKET` | `k-labor-docs-752308549009-apne2` |
| `DOC_FILES_REGION` | `ap-northeast-2`(기본값이라 생략 가능) |
| `DOC_FILES_ROLE_ARN` | 방식 1 — 스택 출력 `RoleArn` |
| `DOC_FILES_ACCESS_KEY_ID` · `DOC_FILES_SECRET_ACCESS_KEY` | 방식 2 — 접근 키(방식 1이면 넣지 않는다. 둘 다 있으면 역할이 먼저) |
| `DOC_WORKER_URL` · `DOC_WORKER_TOKEN` | 작업자 함수 URL(끝 `/` 없이)과 `CONVERT_TOKEN` |
| `NEXT_PUBLIC_HWP_OPEN_HOSTS` | `k-labor-docs-752308549009-apne2.s3.ap-northeast-2.amazonaws.com`. 빌드 때 들어가므로 넣은 뒤 재배포 |
| `RESEND_API_KEY` | 이미 있음(뉴스레터). 로그인 코드 메일을 `news@yellowenvelope.kr` 에서 보낸다 |
| `CRON_SECRET` | 이미 있음. 하루 한 번 `/api/cron/doc-files-sweep` 이 전체를 쓴다 |

### Lambda `k-labor-convert-worker` (콘솔 — 배포 역할에 설정 변경 권한이 없다)

| 이름 | 값 |
|---|---|
| `ALLOWED_STORAGE_HOSTS` | 기존 값(SafeClaw 가 쓰는 저장소 호스트)을 **지우지 말고** `,k-labor-docs-752308549009-apne2.s3.ap-northeast-2.amazonaws.com` 을 덧붙인다 |
| `CONVERT_TOKEN` | 그대로(Vercel `DOC_WORKER_TOKEN` 과 같은 값) |

작업자 이미지에 `doc.*`·`doc_preview` op 가 들어가야 한다 — Actions `convert-worker-deploy` 를 master 코드로 한 번 돌린다(SafeClaw 변환도 같은 작업자라 돌린 뒤 한 번 확인). 작업자 잠금 파일은 #410 에서 들어갔다.

## 5. 연결해 보기 (배포 뒤)

1. Claude 설정 → 커넥터 → 사용자 지정 커넥터 추가 → `https://yellowenvelope.kr/api/mcp/files`
2. 로그인 화면에서 허용한 이메일 → 메일로 온 6자리 코드
3. 도구 목록에 `doc_upload_link`·`doc_read`·`doc_replace`·`doc_download_link` 와 계산 도구가 함께 보이면 성공
4. 한글 파일을 올려 고친 뒤 `editorUrl` 을 열어 일의 무늬 편집기에서 바로 열리는지(컴퓨터·휴대폰). 안 열리면 CORS(2절)와 `NEXT_PUBLIC_HWP_OPEN_HOSTS` 를 먼저 본다

계산·서식만 쓰는 에이전트는 지금처럼 `https://yellowenvelope.kr/api/mcp/mcp`(로그인 없음).

## 왜 주소를 둘로 나눴나

같은 주소에서 「계산은 그냥, 파일 도구를 부를 때만 로그인」을 하려면 클라이언트가 도구 호출 도중의 401 을 받아 로그인을 시작해야 한다. Claude 등 대부분의 커넥터 화면은 **연결할 때** 로그인 여부를 정하므로 이 방식은 클라이언트마다 될지 모른다. 그래서 무인증 주소(`/mcp`)는 그대로 두고, 로그인 주소(`/files`)에는 계산 도구와 파일 도구를 함께 실었다. 결과는 같다 — 계산은 로그인 없이, 파일은 로그인해야만.

## 한계

- 개별 토큰 취소는 없다(상태 없는 서명 토큰). 사람을 빼려면 `DOC_FILES_ALLOWED_EMAILS` 에서 지운다 — 새 로그인·새로 고침은 막히지만 이미 받은 access token 은 최대 1시간 남는다. 전부 끊으려면 `MCP_OAUTH_SECRET` 을 바꾼다.
- 메일 코드 시도 횟수(5번)는 함수 인스턴스 메모리로 센다 — 인스턴스가 여럿이면 대략의 상한이다.
- 에이전트가 파일을 올리려면 HTTP PUT 을 할 수 있어야 한다(셸·코드 실행이 있는 에이전트). 그런 도구가 없는 대화형 앱은 올릴 수 없다.

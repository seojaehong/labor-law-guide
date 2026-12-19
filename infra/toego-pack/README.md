# 퇴고 비공개 팩 — 서버 점검 설정 안내

사용자 결정(261219): 비공개 팩은 **서울 리전 비공개 S3 버킷**에 두고 사이트(운영 배포)만 읽는다. 웹 `/tools/toego` 의 「AI 점검도 함께 돌리기」와
원격 MCP 도구 `check_toego_ai` 가 그 팩으로 문체·의미범주·AI 수사를 돌려 **줄·칸·등급·짧은 사유만** 돌려준다.

코드는 `src/lib/toego/server-pack.ts`. 4절의 환경변수가 **모두** 있어야 켜진다. 하나라도 없으면 `/api/tools/toego` 는 404,
MCP 도구 목록·웹 화면·안내 문구는 지금 그대로다. AWS·Vercel 작업은 계정 주인이 한다.

## 결정 요약

| 항목 | 정한 것 |
|---|---|
| 공개 범위 | 웹·MCP 모두 줄·칸·등급·짧은 사유까지. 걸린 글자·고칠 말·규칙 이름은 주지 않는다 |
| 팩 보관 | 서울 비공개 S3 버킷(이 템플릿). 깃(공개 저장소)·환경변수(64KB 한도)·화면 번들에는 두지 않는다 |
| 글 전송 | 웹은 사용자가 직접 켰을 때만 서버로 보낸다. 본문·결과는 기록·저장하지 않는다 |
| 한도 | 웹 IP 당 하루 20번, MCP IP 당 하루 50번(카운터가 죽으면 막는다). 웹 글 10만 자, MCP 는 요청 한도 64KB 때문에 2만 자 |
| PROSE_ALLOW_FULL | 서버 경로는 코드로 무시한다(늘 brief) |

반복 호출로 위치를 모으면 규칙을 거꾸로 좁힐 수 있다(lib/prose/check.mjs 머리말). 하루 한도는 그 속도를 늦출 뿐 막지는 못한다.

## 1. 팩 묶음 만들기(팩이 있는 PC 나 서버1)

`PROSE_PACK_DIR` 의 `*.json` 을 **이름순으로** 한 배열에 담는다(폴더 로더와 같은 순서).

```bash
node -e '
const fs=require("fs"),path=require("path");const d=process.env.PROSE_PACK_DIR;
const packs=fs.readdirSync(d).filter(f=>f.endsWith(".json")).sort().map(f=>JSON.parse(fs.readFileSync(path.join(d,f),"utf8").replace(/^\uFEFF/,"")));
fs.writeFileSync(path.join(require("os").tmpdir(),"prose-pack.json"),JSON.stringify(packs));'
sha256sum "$(node -p 'require("os").tmpdir()')/prose-pack.json"   # 4절 TOEGO_PACK_SHA256 에 넣는다
```

저장소 밖(임시 폴더)에 만든다. `.gitignore` 도 `prose-pack*.json` 을 막는다. 올린 뒤 지운다. 묶기 전에 사유·알림 글(`reason`·`brief`)에 고객 이름·고칠 말이 없는지 본다 — 이 글은 응답에 나간다.
문체·의미범주·AI 수사 규칙이 하나라도 빠진 묶음은 사이트가 쓰지 않는다(`PACK_INCOMPLETE`).

## 2. 버킷·역할 만들기

```bash
aws cloudformation deploy --region ap-northeast-2 --template-file infra/toego-pack/template.yaml \
  --stack-name k-labor-toego-pack --capabilities CAPABILITY_NAMED_IAM
```

- 공개 차단 4개·ACL 꺼짐·SSE-S3·TLS 아닌 접근 거부·버전 관리(예전 판 90일 보관).
- 역할은 이 프로젝트의 **production** 배포만 맡을 수 있고, 팩 객체 하나에 `GetObject` 만 한다(목록·쓰기·지우기 없음).
- Vercel OIDC 공급자는 문서 파일 도구가 이미 만들었다.

## 3. 팩 올리기

```bash
aws s3 cp "$(node -p 'require("os").tmpdir()')/prose-pack.json" s3://k-labor-toego-pack-752308549009-apne2/prose-pack.json --region ap-northeast-2
```

팩을 고치면 다시 묶어 올리고 해시를 바꾼다. 해시가 다른 팩은 사이트가 읽지 않는다(바뀐 팩이 몰래 실리지 않게).
올린 뒤 새 해시로 다시 배포할 때까지, 그리고 예전 배포로 되돌린 동안에는 AI 점검이 「하지 못했습니다」로 멈춘다(기본 점검은 그대로). 되돌릴 때는 버킷의 예전 판(버전 관리)도 함께 되살린다.

## 4. Vercel 환경변수(production)

| 이름 | 값 |
|---|---|
| `TOEGO_PACK_BUCKET` | `k-labor-toego-pack-752308549009-apne2` |
| `TOEGO_PACK_KEY` | `prose-pack.json`(기본값이라 비워도 된다) |
| `TOEGO_PACK_REGION` | `ap-northeast-2`(기본값) |
| `TOEGO_PACK_ROLE_ARN` | 2절 출력 `RoleArn` |
| `TOEGO_PACK_SHA256` | 1절 `sha256sum` 값(소문자 64자) |
| `TOEGO_SERVER_PACK` | `1` — 마지막에 켠다. 지우거나 다른 값으로 바꾸고 다시 배포하면 꺼진다 |

웹 화면의 버튼과 안내는 빌드 때 정해지므로 값을 바꾼 뒤 **다시 배포**한다.

## 5. 켜기 전에

- 개인정보처리방침에 「퇴고 AI 점검: 사용자가 켰을 때 글을 서버로 받아 점검하고 저장하지 않음」 한 줄을 넣는다.
- `/tools/toego` 메타 설명(`META.description`)의 「글은 서버로 보내지 않습니다」를 켤 때 함께 고친다.
- 켠 뒤 확인: 웹에서 체크하고 점검 → 「AI 점검(서버)」 칸에 의미범주·AI 수사 건수가 나온다. MCP `tools/list` 에 `check_toego_ai` 가 있다.

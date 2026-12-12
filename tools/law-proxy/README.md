# law-proxy — 법제처 Open API 국내 고정 IP 중계

원격 k-labor(`/api/mcp/mcp`, Vercel 싱가포르 sin1)에서 법령·판례 도구(law 묶음 21개)를 쓰기 위한 작은 중계입니다.
법제처 DRF 는 해외 IP 와 등록하지 않은 IP 를 받지 않습니다. 사이트와 DB 는 싱가포르에 그대로 두고, **법제처 호출만** 법제처 OC 에 IP 가 등록된 국내 서버(서버1)를 거칩니다(2026-12-12 결정).

```
claude.ai 등 에이전트 ──▶ Vercel sin1 /api/mcp/mcp ──(https + Bearer 토큰)──▶ 서버1 law-proxy ──(OC 붙임)──▶ www.law.go.kr/DRF
```

- OC 는 **서버1 의 env 에만** 둡니다. Vercel 에는 중계 주소와 토큰만 넣습니다.
- 받는 요청: `GET /DRF/lawSearch.do`, `GET /DRF/lawService.do`, `GET /healthz`. 나머지는 404.
- 들어온 `OC` 는 버리고 서버 OC 를 붙입니다. 법제처 응답 안의 `OC=` 값(상세링크)은 지워서 돌려줍니다.
- 분당 요청 수 한도(기본 120, 전체 한 통). 로그는 요청 이름·target·상태·시간만 — 검색어·사건번호·본문은 남기지 않습니다.
- 의존 패키지 없음(Node 20 이상). TLS 는 앞단(Caddy 또는 Cloudflare Tunnel)이 맡고, 이 서버는 `127.0.0.1:8787` 에서만 듣습니다.

## 서버1 에 올리기 (운영자가 직접)

1. 레포를 받은 위치에서 `node -v` 가 20 이상인지 확인합니다.
2. `/etc/law-proxy.env` 를 `law-proxy.env.example` 대로 만들고 `sudo chown root:root /etc/law-proxy.env && sudo chmod 0600 /etc/law-proxy.env` 합니다(systemd 가 root 로 읽으므로 ubuntu 에 읽기 권한이 필요 없습니다).
   토큰은 **서버에서** `openssl rand -hex 32` 로 만들어 바로 넣습니다. 채팅·이슈에 한 번이라도 붙인 값은 노출된 것으로 보고 교체합니다.
3. `law-proxy.service` 를 `/etc/systemd/system/` 에 두고 `WorkingDirectory` 를 실제 경로로 고친 뒤
   `sudo systemctl daemon-reload && sudo systemctl enable --now law-proxy` — `enable` 이 있어야 재부팅 뒤에도 뜹니다(`Restart=always` 는 죽었을 때만 덮습니다).
   재부팅 뒤 점검(서버1 의 기존 `postreboot-check.sh`)에 `curl -fsS localhost:8787/healthz` 한 줄을 붙입니다. 중계가 죽으면 사이트는 멀쩡해 보이고 law 도구만 조용히 실패하기 때문입니다.
4. 서버1 안에서 확인:
   `curl -s localhost:8787/healthz` → `{"ok":true}`
   `curl -s -H "Authorization: Bearer $TOKEN" 'localhost:8787/DRF/lawSearch.do?target=law&type=JSON&query=근로기준법' | head -c 300`
5. 밖에서 https 로 닿게 합니다. 둘 중 하나:
   - **A. Caddy**: DNS 에 `law-proxy.yellowenvelope.kr` A 레코드(서버1 IP), 방화벽·클라우드 보안목록 443 열기, `Caddyfile.example` 적용.
   - **B. Cloudflare Tunnel**: 포트를 열지 않습니다. 도메인이 Cloudflare 에 있을 때 `cloudflared tunnel` 로 `law-proxy.<도메인>` → `http://127.0.0.1:8787`.
6. Vercel(labor-law-guide) 환경변수에 넣고 다시 배포합니다.
   - `LAW_PROXY_URL=https://law-proxy.yellowenvelope.kr` (끝 `/` 없이, https 만)
   - `LAW_PROXY_TOKEN=<4번 토큰>`
   두 값이 다 있어야 원격판에 law 묶음 21개가 실립니다. 긴급 차단은 `K_LABOR_REMOTE_LAW=false`.

## 확인할 점

- 법제처 OC 등록 목록에 서버1 IP 가 있는지(레포 문서상 등록됨, 2026-11-04 대조). 도메인 `yellowenvelope.kr` 도 등록돼 있으면 `LAW_REFERER` 로 보냅니다.
- 원격판은 무인증 공개 끝점이라 누구나 law 도구를 부를 수 있고, 그 호출은 **우리 OC 하나**로 나갑니다. 법제처 일일 한도는 공개 수치가 없습니다(「트래픽 초과 시 제한」). 분당 한도(`RATE_PER_MIN`)와 Vercel 쪽 IP 한도로 막습니다.
- 분당 한도는 전체 한 통입니다(OC 하나를 나눠 씀). 호출자가 늘면 토큰별로 나눕니다.
- `/healthz` 는 인증 없이 열립니다(비밀 없음). 공개 도메인에 붙이면 서비스가 있다는 것만 드러납니다.
- 서버1 이 멈추면 원격판 law 도구만 「법제처 중계 서버에 닿지 못했습니다」로 실패하고 나머지 도구는 그대로입니다.

## 시험

`npx vitest run tests/unit/law-proxy.test.ts` — 가짜 법제처를 띄워 토큰·OC 교체·OC 지우기·한도·로그를 봅니다.

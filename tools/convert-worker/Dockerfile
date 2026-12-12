# LibreOffice 변환 워커 — 한 이미지로 Lambda 와 일반 HTTP 서버를 둘 다 돌린다.
#   기본           : Lambda 런타임(aws-lambda-ric)  — Lambda 컨테이너 이미지로 배포
#   MODE=http      : node server.mjs, PORT(기본 8080) — Lightsail·아무 Docker 호스트
# Lambda 는 /tmp 말고는 읽기 전용이라 HOME·임시 폴더를 /tmp 로 둔다.

# ── 1단계: Lambda 런타임 클라이언트(네이티브 빌드가 필요해 따로 만든다) ──
FROM node:22-trixie-slim AS ric
RUN apt-get update \
 && apt-get install -y --no-install-recommends g++ make cmake autoconf automake libtool unzip xz-utils python3 libcurl4-openssl-dev ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

# ── 2단계: 실행 이미지 ──
FROM node:22-trixie-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-calc-nogui libreoffice-writer-nogui libreoffice-impress-nogui \
      fonts-nanum fontconfig libcurl4t64 tini \
 && fc-cache -f \
 && rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/*

ENV HOME=/tmp \
    TMPDIR=/tmp \
    SAL_USE_VCLPLUGIN=svp \
    SOFFICE_PATH=/usr/bin/soffice \
    LAMBDA_TASK_ROOT=/app \
    NODE_ENV=production \
    PORT=8080

WORKDIR /app
COPY --from=ric /app/node_modules ./node_modules
COPY package.json core.mjs jobs.mjs xlsx-links.mjs office-thread.mjs server.mjs lambda.mjs docker-entrypoint.sh ./
# /jobs 의 office op 는 k-labor/office 묶음(/app/office/index.mjs)이 있어야 돈다.
# 묶음은 빌드 컨텍스트 밖(tools/k-labor/dist/office)이라 배포 워크플로가 빌드 전에 office/ 로 복사한다
# (261201 운영 실측 — 묶음 없이 올라가 xlsx.make 가 503 MISCONFIGURED). 묶음은 node 내장 모듈만 쓴다(3MB).
COPY office ./office
# /jobs 의 doc.* op(문서 작업대 — 한글·워드·PPT·엑셀 읽기·고치기·쪽 그림)는 k-labor/files 묶음(/app/files/index.mjs)을 쓴다.
# 묶음 = tools/k-labor/dist/files(rhwp wasm·나눔고딕 포함). 배포 워크플로가 office 와 같이 files/ 로 복사한다.
# 묶음이 부르는 kordoc·@napi-rs/canvas 는 위 1단계 npm install(package.json, k-labor 와 같은 판)로 들어온다.
COPY files ./files
RUN chmod 0755 /app/docker-entrypoint.sh && chmod -R a+rX /app

# HTTP 모드에서는 root 로 돌 이유가 없다(Lambda 는 자체 사용자로 실행).
USER node
EXPOSE 8080
# tini 는 HTTP 모드에서만 진입점 스크립트가 붙인다(PID 1 로 soffice.bin 좀비를 거둔다, 261123 실측).
# Lambda 안에서는 tini 가 PID 1 이 아니고 subreaper 등록(-s)도 막혀 있다
# (261130 운영 실측 — [FATAL tini] Failed to register as child subreaper: Operation not permitted → Runtime.ExitError).
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["lambda.handler"]

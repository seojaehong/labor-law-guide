#!/bin/sh
# 같은 이미지를 두 가지로 돌린다.
#   MODE=http  → node server.mjs (PORT, 기본 8080)
#   그 밖      → Lambda 런타임(aws-lambda-ric). Lambda 밖에서 그냥 띄우면 안내하고 끝낸다.
set -e
cd /app
if [ "$MODE" = "http" ]; then
  # HTTP 모드는 tini 를 PID 1 로 두어 soffice.bin 좀비를 거둔다(Lambda 모드에는 붙이지 않는다 — Dockerfile 주석 참고).
  exec /usr/bin/tini -- node /app/server.mjs
fi
if [ -z "$AWS_LAMBDA_RUNTIME_API" ]; then
  echo "Lambda 모드인데 AWS_LAMBDA_RUNTIME_API 가 없습니다. 일반 서버로 쓰려면 MODE=http 를 주세요." >&2
  exit 64
fi
# Lambda 는 예약 변수 LAMBDA_TASK_ROOT 를 /var/task 로 덮어쓴다(Dockerfile 의 ENV 는 무시됨).
# RIC 는 이 폴더에서 핸들러 파일을 찾으므로 코드가 있는 /app 으로 다시 지정한다(261130 운영 실측 — Cannot find module 'lambda').
export LAMBDA_TASK_ROOT=/app
# RIC 4.x 는 인자가 아니라 _HANDLER 로 핸들러를 찾는다(Lambda 는 CMD 첫 값을 넣어 준다).
export _HANDLER="${_HANDLER:-${1:-lambda.handler}}"
exec /app/node_modules/.bin/aws-lambda-ric "$_HANDLER"

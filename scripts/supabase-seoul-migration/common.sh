#!/usr/bin/env bash
# 서울 이전 스크립트 공통. 직접 실행하지 않는다.
# 필요한 환경변수(값은 셸에서만 넣고 파일·로그에 남기지 않는다):
#   OLD_DB_URL  싱가포르(mewqgevgdgghhatqtuos) 세션 풀러 또는 직결 연결 문자열
#   NEW_DB_URL  서울 새 프로젝트 연결 문자열
#   WORKDIR     덤프 파일을 둘 폴더(기본 ./seoul-migration-out). 레포 밖 경로 권장
#   I_UNDERSTAND_THIS_WRITES  쓰기 단계에서만 "yes"
set -euo pipefail
WORKDIR="${WORKDIR:-./seoul-migration-out}"
mkdir -p "$WORKDIR"
need() { for v in "$@"; do [ -n "${!v:-}" ] || { echo "환경변수 $v 가 비어 있습니다" >&2; exit 2; }; done; }
need_bin() { for b in "$@"; do command -v "$b" >/dev/null || { echo "$b 가 필요합니다" >&2; exit 2; }; done; }
confirm_write() {
  [ "${I_UNDERSTAND_THIS_WRITES:-}" = "yes" ] || { echo "쓰기 단계입니다. 런북을 읽고 I_UNDERSTAND_THIS_WRITES=yes 를 붙여 다시 실행하세요" >&2; exit 3; }
}
pg_major() { "$1" --version | sed -E 's/[^0-9]*([0-9]+).*/\1/'; }
check_pg17() { for b in pg_dump pg_restore psql; do [ "$(pg_major $b)" -ge 17 ] || { echo "$b 17 이상이 필요합니다(원본이 Postgres 17)" >&2; exit 2; }; done; }
# 앱 데이터 스키마. supabase 관리 스키마(auth, storage, supabase_migrations)는 따로 데이터만 옮긴다.
APP_SCHEMAS=(public lm_legacy nmg_eval)

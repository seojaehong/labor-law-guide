#!/usr/bin/env bash
# 1단계: 싱가포르 DB 덤프(읽기 전용). 원본에 쓰지 않는다.
#   app.dump        public·lm_legacy·nmg_eval 스키마+데이터(custom 포맷, 인덱스는 복원 끝에 다시 만든다)
#   managed.sql     auth·storage·supabase_migrations 데이터만(비밀번호 해시 그대로)
#   roles.sql       사용자 정의 역할(참고용)
# 사용: OLD_DB_URL=... ./01_dump.sh
source "$(dirname "$0")/common.sh"
need OLD_DB_URL; need_bin pg_dump psql supabase; check_pg17
args=(); for s in "${APP_SCHEMAS[@]}"; do args+=(-n "$s"); done
echo "[1/3] 앱 스키마 덤프"; time pg_dump "$OLD_DB_URL" -Fc -Z 6 "${args[@]}" -f "$WORKDIR/app.dump"
echo "[2/3] auth·storage·마이그레이션 이력 데이터 덤프"
time supabase db dump --db-url "$OLD_DB_URL" --data-only --use-copy -s auth,storage,supabase_migrations \
  -x "storage.buckets_vectors" -x "storage.vector_indexes" -f "$WORKDIR/managed.sql"
echo "[3/3] 역할 덤프(참고용)"; supabase db dump --db-url "$OLD_DB_URL" --role-only -f "$WORKDIR/roles.sql"
ls -lh "$WORKDIR"
psql "$OLD_DB_URL" -X -A -t -f "$(dirname "$0")/04_counts.sql" > "$WORKDIR/counts-old.tsv"
echo "원본 행수 기록: $WORKDIR/counts-old.tsv"

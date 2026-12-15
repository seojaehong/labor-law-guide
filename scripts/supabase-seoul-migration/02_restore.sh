#!/usr/bin/env bash
# 2단계: 서울 새 프로젝트에 복원(쓰기). 새 프로젝트가 비어 있을 때만 실행한다.
# 사용: NEW_DB_URL=... I_UNDERSTAND_THIS_WRITES=yes ./02_restore.sh
source "$(dirname "$0")/common.sh"
need NEW_DB_URL; need_bin pg_restore psql; check_pg17; confirm_write
[ -f "$WORKDIR/app.dump" ] && [ -f "$WORKDIR/managed.sql" ] || { echo "01_dump.sh 결과가 없습니다" >&2; exit 2; }
existing=$(psql "$NEW_DB_URL" -X -A -t -c "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")
[ "$existing" = "0" ] || { echo "새 프로젝트 public 에 테이블이 이미 $existing 개 있습니다. 중단" >&2; exit 4; }
echo "[1/4] 확장 준비(원본과 같은 스키마 위치)"
psql "$NEW_DB_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
create extension if not exists vector with schema public;
create extension if not exists pg_trgm with schema public;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists lm_legacy;
create schema if not exists nmg_eval;
-- storage.objects 정책 1개(블로그 표지 공개 읽기). 앱 덤프에 들어가지 않으므로 직접 만든다.
drop policy if exists blog_covers_public_read on storage.objects;
create policy blog_covers_public_read on storage.objects for select using (bucket_id = 'blog-covers');
-- postgres_fdw 는 원본에 서버·외부 테이블이 0개라 옮기지 않는다(2026-06 실패한 FDW 시도의 잔여).
SQL
echo "[2/4] auth·storage·마이그레이션 이력 데이터 먼저 적재(트리거 끔). public.favorites 가 auth.users 를 참조하므로 앱 복원보다 먼저"
time psql "$NEW_DB_URL" -X -v ON_ERROR_STOP=1 --single-transaction \
  -c "SET session_replication_role = replica" -f "$WORKDIR/managed.sql"
echo "[3/4] 앱 스키마 복원(데이터 적재 뒤 인덱스·제약 생성, 병렬 4)"
# 벡터 인덱스(ivfflat·hnsw)는 post-data 단계에서 데이터가 다 들어온 뒤 만들어진다. ivfflat 을 빈 테이블에 만들면 검색 품질이 망가지므로 이 순서가 중요하다.
psql "$NEW_DB_URL" -X -c "alter role postgres set maintenance_work_mem='1GB'" || true
time pg_restore -d "$NEW_DB_URL" -j 4 --no-owner --role=postgres --exit-on-error "$WORKDIR/app.dump"
psql "$NEW_DB_URL" -X -c "alter role postgres reset maintenance_work_mem" || true
echo "[4/4] 통계 갱신"; time psql "$NEW_DB_URL" -X -c "vacuum analyze"
psql "$NEW_DB_URL" -X -A -t -f "$(dirname "$0")/04_counts.sql" > "$WORKDIR/counts-new.tsv"
echo "행수 비교:"; diff <(sort "$WORKDIR/counts-old.tsv") <(sort "$WORKDIR/counts-new.tsv") && echo "모든 테이블 행수 일치"

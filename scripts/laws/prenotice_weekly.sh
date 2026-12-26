#!/usr/bin/env bash
# /laws 하위법령 예고 현황 — 주 1회 확인. 서버1(국내) cron 에서 돈다. 매일 수집(daily_update.sh)과 따로 돈다.
#
# 하는 일: master 최신본에서 예고 상태를 읽어(check_prenotices.py) 바뀐 것이 있을 때만
# 고정 브랜치 bot/law-prenotices 로 PR 을 연다(이미 열려 있으면 본문만 갱신). 병합은 사람이 한다.
# 예고안 숫자·카드·요율 장부는 고치지 않는다.
#
#   crontab(월요일 07:10, 매일 수집이 끝난 뒤): 10 7 * * 1  cd <repo> && bash scripts/laws/prenotice_weekly.sh >> ~/logs/law-prenotices.log 2>&1
#   (서버 시계가 UTC 면 10 22 * * 0)
#   DRY_RUN=1 bash scripts/laws/prenotice_weekly.sh   # 읽고 비교만, 브랜치·PR 안 만듦
#
# 필요한 것
#   LAW_OC        법제처 국가법령정보 이용자 ID — 매일 수집이 쓰는 것 그대로
#   LAWMAKING_OC  국민참여입법센터 정보공개 서비스 이용자 ID(선택). 없으면 새 공포본만 찾는다
set -euo pipefail
export PATH="$HOME/.local/bin:$HOME/bin:/usr/local/bin:$PATH"

read_env() { # 이름… — env 파일에서 첫 값
  local f name v
  for f in "$HOME/work-orchestrator/.env" "$HOME/.claude/.env"; do
    [ -f "$f" ] || continue
    for name in "$@"; do
      v=$(grep -m1 -E "^(export )?$name=" "$f" | cut -d= -f2- | tr -d "\"'\r" || true)
      [ -n "$v" ] && { printf '%s' "$v"; return 0; }
    done
  done
  return 0
}

notify() {
  echo "$1"
  [ "${DRY_RUN:-0}" = "1" ] && return 0
  local tok chat
  tok=$(read_env TELEGRAM_BOT_TOKEN); chat=$(read_env TELEGRAM_CHAT_ID)
  [ -n "$tok" ] && [ -n "$chat" ] || return 0
  curl -s -m 20 -X POST "https://api.telegram.org/bot${tok}/sendMessage" -H 'Content-Type: application/json' \
    --data-raw "$(python3 -c 'import json,sys;print(json.dumps({"chat_id":sys.argv[1],"text":sys.argv[2]}))' "$chat" "$1")" >/dev/null || true
}

cd "$(git rev-parse --show-toplevel)"
BRANCH=bot/law-prenotices
FILE=src/content/law-prenotices.json
TMP=$(mktemp -d)
day=$(TZ=Asia/Seoul date +%Y-%m-%d)
echo "== $day law-prenotices"

if [ -n "$(git status --porcelain)" ]; then
  rm -rf "$TMP"
  notify "🔴 예고 현황 주간 확인 — 작업 트리가 깨끗하지 않아 멈췄습니다."
  exit 1
fi
start=$(git rev-parse --abbrev-ref HEAD)
[ "$start" = "HEAD" ] && start=$(git rev-parse HEAD)
cleanup() { # 어떤 경로로 끝나도 파일과 브랜치를 되돌린다
  local rc=$?
  git checkout -q -- "$FILE" 2>/dev/null || true
  git checkout -q "$start" 2>/dev/null || true
  rm -rf "$TMP"
  [ "$rc" -eq 0 ] || notify "🔴 예고 현황 주간 확인 — 코드 $rc 로 멈췄습니다. 작업 트리는 되돌렸습니다."
}
trap cleanup EXIT

command -v gh >/dev/null 2>&1 || { echo "gh 를 찾지 못했다"; exit 1; }
git fetch -q origin master
git checkout -q --detach origin/master

export LAW_GO_KR_OC="${LAW_GO_KR_OC:-${LAW_OC:-$(read_env LAW_GO_KR_OC LAW_OC)}}"
export LAWMAKING_OC="${LAWMAKING_OC:-$(read_env LAWMAKING_OC)}"
[ -n "$LAW_GO_KR_OC" ] || { echo "법제처 이용자 ID(LAW_OC)가 없다"; exit 1; }

python3 scripts/laws/check_prenotices.py --report "$TMP/body.md" --problems "$TMP/problems.txt"
if [ -s "$TMP/problems.txt" ]; then
  notify "⚠ 예고 현황 주간 확인 — 일부를 읽지 못했습니다.
$(head -c 1500 "$TMP/problems.txt")"
fi
[ -s "$TMP/body.md" ] || exit 0
cat "$TMP/body.md"
[ "${DRY_RUN:-0}" = "1" ] && { echo "DRY_RUN — 브랜치·PR 안 만듦"; exit 0; }

git checkout -q -B "$BRANCH"
git add "$FILE"
git commit -q -m "chore(laws): 하위법령 예고 상태 확인 $day"
git push -q -f origin "$BRANCH"
if gh pr view "$BRANCH" --json state -q .state 2>/dev/null | grep -q OPEN; then
  gh pr edit "$BRANCH" --body-file "$TMP/body.md"
else
  gh pr create --draft --base master --head "$BRANCH" --title "chore(laws): 하위법령 예고 상태 확인 $day" --body-file "$TMP/body.md"
fi

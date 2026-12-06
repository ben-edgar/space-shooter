#!/usr/bin/env bash
# Screenshot the game in headless Chrome so an agent can look at it.
# Usage: scripts/shot.sh [query] [out.png] [wait_ms] [WxH]
#   scripts/shot.sh                         -> shots/latest.png, plain load, 2000 ms, 480x640
#   scripts/shot.sh "demo=1" shots/demo.png 6000
#   scripts/shot.sh "?scene=GameOver" /tmp/over.png 1500 390x844
# A leading "?" on the query is ignored. out.png may be absolute, or relative
# to the repo root. wait_ms is REAL time to let the game run before the shot.
# Thin wrapper over scripts/play.mjs (own server, own Chrome, auto cleanup).
# Prints "OK <png path>"; exits 2 (after printing PAGE ERRORS) if the page threw
# or logged errors, 1 if no screenshot was produced, 3 on tool problems.
# For key presses / taps / assertions use scripts/play.mjs with a JSON spec.
set -euo pipefail
cd "$(dirname "$0")/.."
QUERY="${1:-}"
OUT="${2:-shots/latest.png}"
WAIT="${3:-2000}"
VIEWPORT="${4:-480x640}"
while [[ "$QUERY" == \?* ]]; do QUERY="${QUERY#\?}"; done
[[ "$VIEWPORT" =~ ^[0-9]+x[0-9]+$ ]] || { echo "bad viewport '$VIEWPORT' (want WxH, e.g. 480x640)" >&2; exit 3; }
[[ "$WAIT" =~ ^[0-9]+$ ]] || { echo "bad wait_ms '$WAIT' (want a number of milliseconds)" >&2; exit 3; }
[[ "$OUT" = /* ]] && ABS="$OUT" || ABS="$PWD/$OUT"
mkdir -p "$(dirname "$ABS")"
rm -f "$ABS"
SPEC="$(mktemp "${TMPDIR:-/tmp}/shot-spec.XXXXXX")"
LOG="$(mktemp "${TMPDIR:-/tmp}/shot-log.XXXXXX")"
trap 'rm -f "$SPEC" "$LOG"' EXIT
node -e 'const [q,v,w,o]=process.argv.slice(1);
console.log(JSON.stringify({name:"shot",viewport:v,query:q,steps:[{wait:+w},{shot:o}]}))' \
  "$QUERY" "$VIEWPORT" "$WAIT" "$ABS" > "$SPEC"
RC=0
node scripts/play.mjs "$SPEC" > "$LOG" 2>&1 || RC=$?
HAVE_SHOT=0; [[ -s "$ABS" ]] && HAVE_SHOT=1
if [[ $HAVE_SHOT -eq 1 ]]; then echo "OK $OUT"; fi
if [[ $RC -eq 2 ]]; then
  [[ $HAVE_SHOT -eq 1 ]] || echo "(no screenshot: the page failed to start)"
  echo "PAGE ERRORS:"
  grep '^ERR' "$LOG" | sed 's/^ERR  page: //'
  exit 2
fi
if [[ $HAVE_SHOT -eq 0 ]]; then
  echo "FAILED: no screenshot written (play.mjs exit $RC)" >&2
  cat "$LOG" >&2
  exit 1
fi
if [[ $RC -ne 0 ]]; then
  echo "WARNING: play.mjs exit $RC" >&2
  cat "$LOG" >&2
  exit "$RC"
fi

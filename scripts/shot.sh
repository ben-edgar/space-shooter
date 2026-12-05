#!/usr/bin/env bash
# Screenshot the game in headless Chrome so an agent can look at it.
# Usage: scripts/shot.sh [query] [out.png] [wait_ms]
#   scripts/shot.sh                         -> shots/latest.png, plain load, 2000 ms
#   scripts/shot.sh "demo=1" shots/demo.png 6000
# Starts its own static server on a free port and stops it on exit.
# Prints "OK <png path>" plus any page errors, or exits non-zero.
set -euo pipefail
cd "$(dirname "$0")/.."
QUERY="${1:-}"
OUT="${2:-shots/latest.png}"
WAIT="${3:-2000}"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
mkdir -p "$(dirname "$OUT")"
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do curl -sf "http://127.0.0.1:$PORT/" >/dev/null && break; sleep 0.1; done
URL="http://127.0.0.1:$PORT/index.html${QUERY:+?$QUERY}"
FLAGS=(--headless=new --hide-scrollbars --mute-audio --enable-unsafe-swiftshader --use-angle=swiftshader
       --window-size=480,640 --virtual-time-budget="$WAIT")
"$CHROME" "${FLAGS[@]}" --screenshot="$PWD/$OUT" "$URL" >/dev/null 2>&1
# Pages report uncaught errors into <body data-errors="...">; surface them.
ERRS=$("$CHROME" "${FLAGS[@]}" --dump-dom "$URL" 2>/dev/null | python3 -c '
import re,sys,html
m=re.search(r"data-errors=\"([^\"]*)\"", sys.stdin.read())
print(html.unescape(m.group(1)) if m else "")')
[[ -s "$OUT" ]] || { echo "FAILED: no screenshot written" >&2; exit 1; }
echo "OK $OUT"
if [[ -n "$ERRS" ]]; then echo "PAGE ERRORS: $ERRS"; exit 2; fi

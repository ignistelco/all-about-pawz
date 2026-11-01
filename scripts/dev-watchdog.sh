#!/bin/bash
# AAPAWZ dev watchdog — in-session keepalive for the dev server on :3000.
# Canonical copy lives in upload/ (survives wipes); RESTORE.sh installs it
# to /home/z/allaboutpawz/scripts/dev-watchdog.sh and starts it via setsid.
#
# Rules:
# - Healthy = HTTP response from :3000 whose body mentions "pawz"
#   (guards against the default my-project scaffold hijacking the port,
#   which serves 200 but is not our app).
# - Server process alive but not answering (first compile) -> wait up to
#   3 minutes before killing, never kill mid-compile.
APP=/home/z/allaboutpawz
LOG="$APP/dev.log"
cd "$APP" || exit 1

down=0
while true; do
  sleep 15
  body=$(curl -s --max-time 4 http://localhost:3000/ 2>/dev/null)
  if printf '%s' "$body" | head -c 200000 | grep -qi "pawz"; then
    down=0
    continue
  fi
  down=$((down+1))
  if pgrep -f "next-server|next dev" >/dev/null 2>&1; then
    # process alive but not serving yet — allow up to 12 checks (~3 min) for compile
    if [ "$down" -lt 12 ]; then continue; fi
    echo "[$(date -Is)] watchdog: dev server process stuck ~3min, restarting" >> "$LOG"
  else
    echo "[$(date -Is)] watchdog: dev server down, starting" >> "$LOG"
  fi
  pkill -f "next dev" 2>/dev/null; pkill -f "next-server" 2>/dev/null; pkill -f "bun run dev" 2>/dev/null
  sleep 2
  down=0
  setsid nohup env NODE_OPTIONS=--max-old-space-size=2048 bun run dev >> "$LOG" 2>&1 &
done

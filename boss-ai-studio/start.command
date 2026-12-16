#!/bin/bash
# ดับเบิลคลิกไฟล์นี้ใน Finder เพื่อเปิด BOSS AI Studio
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  for p in /opt/homebrew/bin /usr/local/bin; do [ -x "$p/node" ] && export PATH="$p:$PATH"; done
fi
if ! command -v node >/dev/null 2>&1; then
  echo "ไม่พบ Node.js — กรุณาติดตั้ง Node.js 18 ขึ้นไปจาก https://nodejs.org ก่อน"
  read -n 1 -s -r -p "กดปุ่มใดก็ได้เพื่อปิด"
  exit 1
fi
PORT="${PORT:-5178}"
URL="http://127.0.0.1:$PORT"
if curl -s -o /dev/null "$URL/api/state"; then
  echo "BOSS AI Studio เปิดอยู่แล้ว — กำลังเปิดเบราว์เซอร์"
  open "$URL"
  exit 0
fi
(sleep 1.5 && open "$URL") &
exec node server/index.js

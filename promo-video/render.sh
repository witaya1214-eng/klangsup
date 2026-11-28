#!/usr/bin/env bash
# Build the Yumiko Black Sesame promo video end to end.
# Needs: python3 (numpy, pillow, opencv-python-headless, scipy), node + playwright (chromium), ffmpeg.
set -euo pipefail
cd "$(dirname "$0")"
# uses ./node_modules/playwright (npm install); falls back to a global install
[ -d node_modules/playwright ] || export NODE_PATH="${NODE_PATH:-$(npm root -g)}"
mkdir -p build

python3 tools/timeline.py                 # build/timeline.json
node tools/shot_back.js                   # build/back_label.png (back of the label)
python3 tools/render_jar.py               # build/jar/f####.webp (rotating jar, 1 per frame)
python3 tools/make_audio.py               # build/audio.wav (original music + SFX)
node tools/capture.js video               # build/video_silent.mp4

mkdir -p output
ffmpeg -y -v error -i build/video_silent.mp4 -i build/audio.wav \
  -af "loudnorm=I=-14:TP=-1.0:LRA=11" -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest \
  -movflags +faststart output/yumiko_black_sesame_promo.mp4
ffmpeg -y -v error -ss 5.5 -i output/yumiko_black_sesame_promo.mp4 -frames:v 1 output/cover.jpg
echo "done: output/yumiko_black_sesame_promo.mp4"

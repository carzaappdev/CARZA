#!/bin/bash
# Temporary: makes a few test videos, opens the page in Safari on a simulated iPhone, prints what it says.
set -uo pipefail
cd "$(dirname "$0")"
work="$RUNNER_TEMP/look"; mkdir -p "$work/clips"
(
  for _ in {1..30}; do
    phone=$(xcrun simctl list devices available | sed -nE 's/^ *iPhone 17 \(([0-9A-F-]+)\).*/\1/p' | tail -n 1)
    [ -n "$phone" ] && break
    sleep 10
  done
  echo "$phone" > "$work/phone"
  xcrun simctl boot "$phone"; xcrun simctl bootstatus "$phone" -b > /dev/null
) &
brew install ffmpeg > "$work/brew.log" 2>&1 || tail -5 "$work/brew.log"
make() { ffmpeg -v error -y -f lavfi -i "testsrc2=size=$1:rate=$2" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t "$3" "${@:5}" -c:a aac "$work/clips/$4" < /dev/null; }
make 1080x1920 30 6 1-h264.mp4 -c:v libx264 -preset ultrafast -pix_fmt yuv420p
make 2160x3840 30 5 2-hevc-8bit.mov -c:v libx265 -preset ultrafast -x265-params log-level=error -pix_fmt yuv420p -tag:v hvc1
make 2160x3840 30 5 3-hevc-hdr.mov -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -tag:v hvc1 \
  -color_primaries bt2020 -color_trc arib-std-b67 -colorspace bt2020nc \
  -x265-params "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc"
make 3840x2160 60 5 4-dji-like.mp4 -c:v libx265 -preset ultrafast -b:v 50M -pix_fmt yuv420p10le -tag:v hvc1 -x265-params log-level=error
ls -l "$work/clips"
wait
phone=$(cat "$work/phone")
python3 serve.py "$work/clips" > "$work/said.jsonl" 2> "$work/serve.log" &
sleep 1
xcrun simctl openurl "$phone" 'http://localhost:8123/'
for i in {1..150}; do
  [ -e "$work/done" ] && break
  sleep 4
  [ "$i" = 5 ] && xcrun simctl io "$phone" screenshot "$work/early.png" > /dev/null 2>&1
done
echo '=== said'; cat "$work/said.jsonl"; echo '=== end'
tail -3 "$work/serve.log"
xcrun simctl io "$phone" screenshot "$work/late.png" > /dev/null 2>&1
for n in early late; do
  [ -e "$work/$n.png" ] || continue
  sips -s format jpeg -s formatOptions 50 -Z 700 "$work/$n.png" --out "$work/$n.jpg" > /dev/null
  echo "=== picture $n"; base64 -i "$work/$n.jpg"; echo '=== end picture'
done
[ -e "$work/done" ]

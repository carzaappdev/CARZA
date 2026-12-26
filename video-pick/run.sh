#!/bin/bash
# Temporary: Safari on a simulated iPhone cleans and sends videos, some handed to it and some from its photo library. Prints what the page says.
set -uo pipefail
cd "$(dirname "$0")"
work="$RUNNER_TEMP/pick"; mkdir -p "$work/clips" "$work/stored" "$work/shots"
(
  for _ in {1..30}; do
    phone=$(xcrun simctl list devices available | sed -nE 's/^ *iPhone 17 \(([0-9A-F-]+)\).*/\1/p' | tail -n 1)
    [ -n "$phone" ] && break
    sleep 10
  done
  echo "$phone" > "$work/phone"
  xcrun simctl boot "$phone"; xcrun simctl bootstatus "$phone" -b > /dev/null
) &
boot=$!
python3 -m pip install --quiet --target "$work/py" imageio-ffmpeg==0.6.0
ffmpeg=$(PYTHONPATH="$work/py" python3 -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())')
./make.sh "$ffmpeg" "$work/clips"
for n in 5 8; do curl -sSfL -o "$work/clips/s-hero$n.mp4" "https://raw.githubusercontent.com/gopro/gpmf-parser/main/samples/hero$n.mp4"; done
# The iPhone app's test project (its own branch), with this test in place of its own.
git fetch -q --depth 1 origin claude/project-thread-219fse && git -C .. archive FETCH_HEAD apps/ios | tar -x -C "$work"
cp Pick.swift "$work/apps/ios/CarzaUITests/CarzaUITests.swift"
wait "$boot"
phone=$(cat "$work/phone")
xcrun simctl addmedia "$phone" "$work/clips/l-long.mp4" "$work/clips/s-hero5.mp4" "$work/clips/s-pcm.mov" && echo 'added to the library'
python3 serve.py "$work/clips" "$work/stored" > "$work/said.jsonl" 2> "$work/serve.log" &
server=$!
sleep 1
xcrun simctl openurl "$phone" 'http://localhost:8124/'
( for i in {1..90}; do sleep 10; xcrun simctl io "$phone" screenshot "$work/shots/$(printf %02d "$i").png" > /dev/null 2>&1; done ) &
shots=$!
cd "$work/apps/ios"
xcodebuild build-for-testing -scheme Carza -destination "platform=iOS Simulator,id=$phone" > "$work/build.log" 2>&1; echo "build exit $?"
for _ in {1..60}; do grep -q '"ready"' "$work/said.jsonl" && break; sleep 5; done
echo '=== before the library'; cat "$work/said.jsonl"
xcodebuild test-without-building -scheme Carza -destination "platform=iOS Simulator,id=$phone" -parallel-testing-enabled NO > "$work/test.log" 2>&1
code=$?
cd - > /dev/null
kill "$shots" "$server"
echo "test exit $code"; grep -E 'error: |    t = |Test Case' "$work/test.log" | cut -c1-3000 | tail -40
echo '=== said'; cat "$work/said.jsonl"; echo '=== end'
node --version; node compare.mjs "$work/stored"
for shot in $(ls "$work/shots" | awk 'NR % 5 == 0' | tail -6); do
  sips -s format jpeg -s formatOptions 45 -Z 620 "$work/shots/$shot" --out "$work/shots/$shot.jpg" > /dev/null
  echo "=== picture $shot"; base64 -i "$work/shots/$shot.jpg"; echo '=== end picture'
done
exit "$code"

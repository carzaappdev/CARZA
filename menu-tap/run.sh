#!/bin/bash
# Temporary: what a finger beside an open menu does in Safari on a simulated iPhone. Prints what the pages say.
set -uo pipefail
cd "$(dirname "$0")"
work="$RUNNER_TEMP/tap"; mkdir -p "$work/shots"
for _ in {1..30}; do
  phone=$(xcrun simctl list devices available | sed -nE 's/^ *iPhone 17 \(([0-9A-F-]+)\).*/\1/p' | tail -n 1)
  [ -n "$phone" ] && break
  sleep 10
done
python3 serve.py > "$work/said.txt" 2> "$work/serve.log" &
server=$!
# Safari gets the time of the build to settle.
(
  xcrun simctl boot "$phone"; xcrun simctl bootstatus "$phone" -b > /dev/null
  xcrun simctl openurl "$phone" 'http://localhost:8124/before/'
) &
boot=$!
# The iPhone app's test project (its own branch), with this test in place of its own.
git fetch -q --depth 1 origin claude/project-thread-219fse && git -C .. archive FETCH_HEAD apps/ios | tar -x -C "$work"
cp Tap.swift "$work/apps/ios/CarzaUITests/CarzaUITests.swift"
cd "$work/apps/ios"
xcodebuild build-for-testing -scheme Carza -destination "platform=iOS Simulator,id=$phone" > "$work/build.log" 2>&1; echo "build exit $? $(date +%T)"; grep -E 'error:' "$work/build.log" | head
wait "$boot"
for _ in {1..60}; do grep -q loaded "$work/said.txt" && break; sleep 3; done
sleep 30
try() { xcodebuild test-without-building -scheme Carza -destination "platform=iOS Simulator,id=$phone" -parallel-testing-enabled NO -retry-tests-on-failure -test-iterations 2 -only-testing:"CarzaUITests/CarzaUITests/$1" > "$work/$1.log" 2>&1; echo "$1 exit $? $(date +%T)"; grep -E 'error: |RIG |Test Case' "$work/$1.log" | sed 's/from input.*//' | cut -c1-300 | tail -30; }
( for i in {1..30}; do sleep 20; xcrun simctl io "$phone" screenshot "$work/shots/$(printf %03d "$i").png" > /dev/null 2>&1; done ) &
shots=$!
try testPages
kill "$shots" "$server"
echo '=== said'; cat "$work/said.txt"; echo '=== end'
for shot in $(ls "$work/shots" | awk 'NR % 3 == 1' | head -5); do
  sips -s format jpeg -s formatOptions 40 -Z 560 "$work/shots/$shot" --out "$work/shots/$shot.jpg" > /dev/null
  echo "=== picture $shot"; base64 -i "$work/shots/$shot.jpg"; echo '=== end picture'
done
xcrun simctl openurl "$phone" 'https://www.carzaapp.com/?feed=for-you'
sleep 20
try testLive

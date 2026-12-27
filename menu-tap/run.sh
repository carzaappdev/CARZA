#!/bin/bash
# Temporary: what a finger beside an open menu does in Safari on a simulated iPhone. run.sh <test>...; prints what my own pages say, and yes or no for the live site.
set -uo pipefail
cd "$(dirname "$0")"
work="$RUNNER_TEMP/tap"; mkdir -p "$work"
# The newest Xcode 26, on either Mac.
xcode=$(ls -d /Applications/Xcode_26*.app 2> /dev/null | sort -V | tail -n 1)
[ -n "$xcode" ] && sudo xcode-select -s "$xcode"
xcodebuild -version | tr '\n' ' '; sw_vers -productVersion
for _ in {1..30}; do
  phone=$(xcrun simctl list devices available | sed -nE 's/^ *iPhone 17 \(([0-9A-F-]+)\).*/\1/p' | tail -n 1)
  [ -n "$phone" ] && break
  sleep 10
done
python3 serve.py 2> "$work/serve.log" | tee "$work/said.txt" &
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
sleep 20
worst=0
for test in "$@"; do
  xcodebuild test-without-building -scheme Carza -destination "platform=iOS Simulator,id=$phone" -parallel-testing-enabled NO -retry-tests-on-failure -test-iterations 2 -only-testing:"CarzaUITests/CarzaUITests/$test" > "$work/$test.log" 2>&1
  code=$?; [ "$code" = 0 ] || worst=$code
  echo "$test exit $code $(date +%T)"; grep -E 'error: |RIG |Test Case' "$work/$test.log" | sed 's/from input.*//' | cut -c1-300 | tail -30
done
pkill -f serve.py
exit "$worst"

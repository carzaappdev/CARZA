#!/bin/bash
# Temporary: Safari on a simulated iPhone picks two made-up videos from its photo library. Prints what the page says.
set -uo pipefail
cd "$(dirname "$0")"
work="$RUNNER_TEMP/pick"; mkdir -p "$work/clips" "$work/shots"
(
  for _ in {1..30}; do
    phone=$(xcrun simctl list devices available | sed -nE 's/^ *iPhone 17 \(([0-9A-F-]+)\).*/\1/p' | tail -n 1)
    [ -n "$phone" ] && break
    sleep 10
  done
  echo "$phone" > "$work/phone"
  xcrun simctl boot "$phone"; xcrun simctl bootstatus "$phone" -b > /dev/null
) &
python3 -m pip install --quiet --target "$work/py" imageio-ffmpeg==0.6.0
ffmpeg=$(PYTHONPATH="$work/py" python3 -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())')
make() { "$ffmpeg" -v error -y -f lavfi -i "sine=frequency=440:sample_rate=48000" -f lavfi -i "$3" -t "$2" "${@:4}" -c:a aac -movflags +faststart "$work/clips/$1" < /dev/null; }
make a-h264.mov 4 "testsrc2=s=1080x1920:r=30" -c:v libx264 -preset ultrafast -pix_fmt yuv420p
make b-hdr.mov 3 "testsrc2=s=2160x3840:r=30" -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -tag:v hvc1 -color_primaries bt2020 -color_trc arib-std-b67 -colorspace bt2020nc -x265-params "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc"
ls -l "$work/clips"
# The iPhone app's test project (its own branch), with this test in place of its own.
git fetch -q --depth 1 origin claude/project-thread-219fse && git -C .. archive FETCH_HEAD apps/ios | tar -x -C "$work"
cp Pick.swift "$work/apps/ios/CarzaUITests/CarzaUITests.swift"
wait
phone=$(cat "$work/phone")
xcrun simctl addmedia "$phone" "$work/clips/"*.mov && echo 'added to the library'
python3 serve.py > "$work/said.jsonl" 2> "$work/serve.log" &
server=$!
sleep 1
xcrun simctl openurl "$phone" 'http://localhost:8124/'
( for i in {1..60}; do sleep 10; xcrun simctl io "$phone" screenshot "$work/shots/$(printf %02d "$i").png" > /dev/null 2>&1; done ) &
shots=$!
( cd "$work/apps/ios" && xcodebuild test -scheme Carza -destination "platform=iOS Simulator,id=$phone" -parallel-testing-enabled NO ) > "$work/test.log" 2>&1
code=$?
kill "$shots" "$server"
echo "test exit $code"; grep -E 'error: |    t = |Test Case' "$work/test.log" | cut -c1-6000 | tail -60
echo '=== said'; cat "$work/said.jsonl"; echo '=== end'
for shot in $(ls "$work/shots" | awk 'NR % 3 == 0' | tail -6); do
  sips -s format jpeg -s formatOptions 45 -Z 620 "$work/shots/$shot" --out "$work/shots/$shot.jpg" > /dev/null
  echo "=== picture $shot"; base64 -i "$work/shots/$shot.jpg"; echo '=== end picture'
done
exit "$code"

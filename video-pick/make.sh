#!/bin/bash
# Temporary: made-up videos with notes beside their pictures. make.sh <ffmpeg> <folder>
set -euo pipefail
ff=$1; out=$2; here=$(cd "$(dirname "$0")" && pwd); mkdir -p "$out"
# Three minutes at 60 pictures a second.
"$ff" -v error -y -f lavfi -i "testsrc2=s=640x360:r=60" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 180 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -b:v 6M -minrate 6M -maxrate 6M -bufsize 3M -x264-params nal-hrd=cbr -c:a aac "$out/long.mp4" < /dev/null
"$ff" -v error -y -f lavfi -i "testsrc2=s=1080x1920:r=30" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 6 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac "$out/tall.mp4" < /dev/null
"$ff" -v error -y -f lavfi -i "testsrc2=s=1920x1080:r=30" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 6 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a pcm_s16le "$out/pcm.mov" < /dev/null
"$ff" -v error -y -f lavfi -i "testsrc2=s=2160x3840:r=30" -f lavfi -i "sine=frequency=440:sample_rate=48000" -t 5 -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -tag:v hvc1 -x265-params log-level=error -c:a aac "$out/hevc.mp4" < /dev/null
node "$here/beside.mjs" "$out/long.mp4" "$out/l-long.mp4"
node "$here/beside.mjs" "$out/tall.mp4" "$out/s-tall.mp4"
node "$here/beside.mjs" "$out/pcm.mov" "$out/s-pcm.mov"
node "$here/beside.mjs" "$out/hevc.mp4" "$out/s-hevc.mp4"
rm "$out/long.mp4" "$out/tall.mp4" "$out/pcm.mov" "$out/hevc.mp4"
ls -l "$out"

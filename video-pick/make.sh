#!/bin/bash
# Temporary: made-up videos. make.sh <ffmpeg> <folder>
set -euo pipefail
ff=$1; out=$2; mkdir -p "$out"
captions() { python3 - "$1" "$2" "$3" <<'PY'
import sys
frames, fps, size = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
at = lambda n: '%02d:%02d:%02d,%03d' % (lambda ms: (ms // 3600000, ms // 60000 % 60, ms // 1000 % 60, ms % 1000))(round(n * 1000 / fps))
for n in range(frames):
    print(f"{n + 1}\n{at(n)} --> {at(n + 1)}\nNOTE {n} " + 'made up words ' * (size // 14) + '\n')
PY
}
# Three minutes at 60 pictures a second, with a block of other data after every one, as a drone's camera writes it.
captions 10800 60 4000 > "$out/long.srt"
"$ff" -v error -y -f lavfi -i "testsrc2=s=640x360:r=60" -f lavfi -i "sine=frequency=440:sample_rate=48000" -i "$out/long.srt" -t 180 -map 0:v -map 1:a -map 2:s \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p -b:v 6M -minrate 6M -maxrate 6M -bufsize 3M -x264-params nal-hrd=cbr -c:a aac -c:s mov_text "$out/l-long.mp4" < /dev/null
# Sound that gives one size for all its samples, captions once a second, boxes nobody knows and loose bytes at the end.
captions 6 1 300 > "$out/pcm.srt"
"$ff" -v error -y -f lavfi -i "testsrc2=s=1080x1920:r=30" -f lavfi -i "sine=frequency=440:sample_rate=48000" -i "$out/pcm.srt" -t 6 -map 0:v -map 1:a -map 2:s \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a pcm_s16le -c:s mov_text "$out/s-pcm.mov" < /dev/null
python3 - "$out/s-pcm.mov" <<'PY'
import struct, sys
box = lambda t, b: struct.pack('>I4s', 8 + len(b), t) + b
open(sys.argv[1], 'ab').write(box(b'uuid', b'NOTE made up ' * 40) + box(b'free', b'NOTE made up ' * 40) + b'NOTE made up ' * 40)
PY
"$ff" -v error -y -f lavfi -i "testsrc2=s=2160x3840:r=30" -f lavfi -i "sine=frequency=440:sample_rate=48000" -i "$out/pcm.srt" -t 5 -map 0:v -map 1:a -map 2:s \
  -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -tag:v hvc1 -x265-params log-level=error -c:a aac -c:s mov_text -movflags +faststart "$out/s-hevc.mp4" < /dev/null
rm "$out/long.srt" "$out/pcm.srt"
ls -l "$out"

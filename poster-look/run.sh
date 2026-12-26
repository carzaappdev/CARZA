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
python3 -m pip install --quiet --target "$work/py" imageio-ffmpeg==0.6.0
ffmpeg=$(PYTHONPATH="$work/py" python3 -c 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())')
# make <name> <seconds> <picture> <options…>: the sound first, as in what an iPhone's picker hands over.
make() { "$ffmpeg" -v error -y -f lavfi -i "sine=frequency=440:sample_rate=48000" -f lavfi -i "$3" -t "$2" "${@:4}" -c:a aac -movflags +faststart "$work/clips/$1" < /dev/null; }
hdr="-color_primaries bt2020 -color_trc arib-std-b67 -colorspace bt2020nc"
h264="-c:v libx264 -preset ultrafast -pix_fmt yuv420p"
# Its light says where in it a picture was taken: 51 + 14 a second.
make 1-clock.mov 12 "nullsrc=s=16x16:r=30,geq=lum='60+12*T':cb=128:cr=128,scale=1080:1920,setsar=1" $h264
make 2-dark-start.mov 16 "testsrc2=s=1080x1920:r=30,drawbox=c=black:t=fill:enable='lt(t,3.5)'" $h264
make 3-short.mov 0.4 "testsrc2=s=1080x1920:r=30" $h264
# Dark all through, black from the third second on: the thumbnail is the one from the start (light about 9).
make 4-night.mov 8 "nullsrc=s=16x16:r=30,geq=lum='if(lt(T,2),24,16)':cb=128:cr=128,scale=1080:1920,setsar=1" $h264
make 6-hdr.mov 3 "testsrc2=s=2160x3840:r=30" -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -tag:v hvc1 $hdr -x265-params "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc"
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

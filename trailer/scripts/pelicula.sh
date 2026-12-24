#!/bin/sh
# Graba en cuatro tramos a la vez y une imagen y sonido. Necesita Vite en marcha (npx vite) y PLAYWRIGHT apuntando a playwright-core.
set -e; cd "$(dirname "$0")/.."; mkdir -p salida/tramos
for t in "0 15 a" "15 30 b" "30 44 c" "44 58 d" "58 74 e"; do set -- $t; node scripts/grabar.cjs $1 $2 salida/tramos/$3.mp4 > salida/tramos/$3.log 2>&1 & done; wait
for x in a b c d e; do grep -q hecho salida/tramos/$x.log || { cat salida/tramos/$x.log; exit 1; }; echo "file 'tramos/$x.mp4'"; done > salida/lista.txt
ffmpeg -v error -y -f concat -safe 0 -i salida/lista.txt -i public/mezcla.wav -c:v libx264 -preset slow -crf 17 -maxrate 22M -bufsize 30M -profile:v high -pix_fmt yuv420p -af "aresample=192000,alimiter=limit=0.75:attack=2:release=60:level=false,aresample=48000" -c:a aac -b:a 320k -shortest -movflags +faststart salida/visor-3d-trailer.mp4
echo hecho

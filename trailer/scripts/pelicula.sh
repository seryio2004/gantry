#!/bin/sh
# Graba en tres tramos a la vez por CPU y une imagen y sonido. Necesita Vite en marcha (npx vite; PAGINA si no es el puerto 5199) y PLAYWRIGHT apuntando a playwright-core.
set -e; cd "$(dirname "$0")/.."; rm -rf salida/tramos; mkdir -p salida/tramos; fin=$(node -p "require('./src/tiempos.json').total")
for t in "0 21 a" "21 40 b" "40 $fin c"; do set -- $t; node scripts/grabar.cjs $1 $2 salida/tramos/$3.mp4 > salida/tramos/$3.log 2>&1 & done; wait
for x in a b c; do grep -q hecho salida/tramos/$x.log && ! grep -q ERROR salida/tramos/$x.log || { cat salida/tramos/$x.log; exit 1; }; echo "file 'tramos/$x.mp4'"; done > salida/lista.txt
# Los tramos ya salen en H.264 High, CRF 14: se unen sin volver a comprimir.
ffmpeg -v error -y -f concat -safe 0 -i salida/lista.txt -i public/mezcla.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -movflags +faststart salida/gantry-trailer.nuevo.mp4
mv salida/gantry-trailer.nuevo.mp4 salida/gantry-trailer.mp4
# Copia ligera para la web.
ffmpeg -v error -y -i salida/gantry-trailer.mp4 -vf "scale=1280:-2:flags=lanczos,fps=30" -c:v libx264 -preset slow -crf 30 -profile:v high -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 128k -movflags +faststart ../landing/public/gantry-trailer-720p.mp4
echo hecho

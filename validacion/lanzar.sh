#!/bin/sh
# Pasa la batería y deja calculo/validacion.json, que es lo que enseña la web. Tarda unos 20 minutos.
# Con nombres de grupo repite solo esos y conserva el resto si el motor no ha cambiado. Con «akantu» como argumento, recalcula también las probetas en Akantu (10 minutos más).
set -e; cd "$(dirname "$0")/.."
docker build -q -t visor-3d-validacion validacion
dentro() { docker run --rm --user "$(id -u):$(id -g)" --cpus 8 --memory 8g -v "$PWD:/obra" -v /srv/storage/3d:/modelos:ro -w /obra/validacion -e HOME=/tmp -e PYTHONDONTWRITEBYTECODE=1 -e CALCULO=/obra/calculo -e AKANTU=/obra/validacion/akantu --entrypoint /opt/calculo/bin/python visor-3d-validacion "$@"; }
if [ "$1" = akantu ]; then dentro akantu_rotura.py akantu; shift; fi
[ $# -gt 0 ] || rm -f validacion/ultima.json
dentro validar.py /obra/validacion/ultima.json "$@" && cp validacion/ultima.json calculo/validacion.json && echo "Hecho. Despliega con: docker compose up -d --build"

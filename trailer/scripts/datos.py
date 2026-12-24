"""Reúne en public/ los resultados reales que se ven en el vídeo. Uso: VISOR=http://127.0.0.1:8196 python3 scripts/datos.py"""
import json, os, shutil, struct, urllib.request as u, urllib.parse as q
from pathlib import Path
R = Path(__file__).resolve().parent.parent; V = os.environ.get('VISOR', 'http://127.0.0.1:8094'); OFICIAL = 'http://127.0.0.1:8094'; P = R/'public/datos'; P.mkdir(parents=True, exist_ok=True)
IDS = json.loads((R/'src/origen.json').read_text())
def j(url): return json.load(u.urlopen(url))
def baja(url, d): d.parent.mkdir(parents=True, exist_ok=True); d.write_bytes(u.urlopen(url).read())
D = {'roturas': []}
for i, (base, s) in enumerate(IDS['roturas']):
    b = V if base == 'dev' else OFICIAL; r = j(f'{b}/api/simulaciones/{s}'); baja(f'{b}/api/simulaciones/{s}/rotura.bin', P/f'rot{i}.bin'); D['roturas'].append({'archivo': f'rot{i}.bin', 'r': r['resultado']['rotura']}); print(i, r['nombre'], r['resultado']['rotura']['pico'])
o = j(f"{V}/api/impresiones/{IDS['optimizacion']}")['resultado']; D['opciones'] = [{k: x[k] for k in ('arriba', 'capas', 'material', 'nombre', 'capa', 'paredes', 'segundos', 'gramos', 'coste', 'seguridad', 'veredicto')} for x in o['opciones']]
import random; random.seed(4); orden = list(range(len(D['opciones']))); random.shuffle(orden); orden.remove(0); orden.insert(14, 0); D['orden'] = orden
e = j(f"{V}/api/simulaciones/{o['mejor']['ensayo']}")['resultado']; D['tension'] = {'tension': e['tension'], 'resistencia': e['material']['resistencia'], 'punto_critico': e['punto_critico'], 'desplazamiento': e['desplazamiento_max']}; baja(f"{V}/api/simulaciones/{o['mejor']['ensayo']}/malla.bin", P/'tension.bin'); D['fem_aumento'] = min(60, 5/e['desplazamiento_max']); D['fem_baja'] = e['desplazamiento_max']*D['fem_aumento']*.72
for n, k in (('bueno', 'optimizacion'), ('malo', 'fallo')):
    D[n] = j(f'{V}/api/impresiones/{IDS[k]}')['resultado']['prueba']; baja(f'{V}/api/impresiones/{IDS[k]}/capas.bin', P/f'{n}.bin')
b = (P/'bueno.bin').read_bytes(); n = D['bueno']['segmentos']; i = D['bueno']['fin_capa'][2]; D['cam0'] = [struct.unpack_from('<f', b, (c*n+i+40)*4)[0] for c in (0, 1)]
for k, f in IDS['fases'].items(): baja(f'{V}/archivos/{q.quote(f)}', P/f'{k}.stl')
M = Path('/srv/storage/3d')/IDS['montaje']; m = json.loads((M/'montaje.json').read_text()); (P/'montaje.json').write_text(json.dumps(m, ensure_ascii=False))
for x in m['piezas']: d = R/'public/archivos/montaje'/x['archivo']; d.parent.mkdir(parents=True, exist_ok=True); shutil.copy(M/x['archivo'], d)
D['holgura'] = j(f"{OFICIAL}/api/simulaciones/{IDS['holguras']}")['resultado']['parejas'][0]['holgura']; D['impresoras'] = [x['nombre'] for x in j(f'{V}/api/impresoras')['impresoras']]
(P/'datos.json').write_text(json.dumps(D, ensure_ascii=False)); print(len(D['impresoras']), D['tension'], D['cam0'], D['holgura'])

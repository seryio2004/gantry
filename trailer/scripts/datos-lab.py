"""Real Gantry Lab results used by lab.html. Usage: python3 scripts/datos-lab.py [print id]  (needs Pillow and a running Gantry)."""
import base64, io, json, math, os, subprocess, sys, urllib.request as u
from pathlib import Path
from PIL import Image
R = Path(__file__).resolve().parent.parent; V = os.environ.get('VISOR', 'http://127.0.0.1:8094'); P = R/'public/datos/lab'; P.mkdir(parents=True, exist_ok=True)
def tool(n, a):
    q = u.Request(V+'/mcp', json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': n, 'arguments': a}}).encode(), {'Content-Type': 'application/json'})
    r = json.load(u.urlopen(q, timeout=300)); assert 'result' in r and not r['result'].get('isError'), r; return json.loads(r['result']['content'][0]['text'])
def j(p): return json.load(u.urlopen(V+p))
D = {}
# Beams: the three FEA jobs of the h = 4, 6, 8 sweep.
D['vigas'] = []
for h, i in ((4, '20261228-141346-4513'), (6, '20261228-141400-0a19'), (8, '20261228-141413-f1da')):
    r = j(f'/api/simulaciones/{i}')['resultado']; (P/f'viga{h}.bin').write_bytes(u.urlopen(f'{V}/api/simulaciones/{i}/malla.bin').read())
    D['vigas'].append(dict(h=h, mm=r['desplazamiento_max'], cm3=r['volumen']/1000, tension=r['tension'], seguridad=r['seguridad'], pieza=j(f'/api/simulaciones/{i}')['objeto']))
D['fatiga'] = tool('simulate_fatigue', dict(simulation_id='20261228-141346-4513', ratio=0, blocks=[{'cycles': 1000}]*10, source='Illustrative curve for the trailer, not measured data', curve=[dict(cycles=1000, mpa=20), dict(cycles=1000000, mpa=2)]))
# Hinged hammer against a curved row of dominoes.
cuerpos = [dict(id='mesa', size=[420, 300, 10], center=[110, 60, -5], mass_g=0, friction=.6)]
x = y = a = 0
for k in range(12):
    cuerpos.append(dict(id=f'd{k}', size=[8, 30, 60], center=[x, y, 30], degrees=[0, 0, a], mass_g=18, friction=.35)); s = 27; a2 = a+(9 if k > 2 else 0); m = math.radians((a+a2)/2); x += s*math.cos(m); y += s*math.sin(m); a = a2
th, L, z = math.radians(80), 100, 148  # released 80 degrees from vertical
cuerpos.append(dict(id='brazo', size=[12, 20, L], center=[-14-math.sin(th)*L/2, 0, z-math.cos(th)*L/2], degrees=[0, math.degrees(th), 0], mass_g=90, pivot=[-14, 0, z], axis=[0, 1, 0], brake_nm=.002, friction=.3))
D['dinamica'] = dict(cuerpos=cuerpos, **tool('simulate_dynamics', dict(seconds=1.3, bodies=cuerpos)))
# Synthetic calibration picture: 10 px/mm, 20 mm reference, feature printed 9.6 mm wide.
im = Image.new('L', (800, 500), 255); im.paste(0, (100, 80, 300, 180)); im.paste(0, (100, 290, 196, 430)); b = io.BytesIO(); im.save(b, 'PNG')
D['foto'] = tool('measure_print', dict(image_base64=base64.b64encode(b.getvalue()).decode(), reference_roi=[60, 90, 280, 80], feature_roi=[60, 300, 180, 120], reference_mm=20, target_mm=10))
if len(sys.argv) > 1:
    i = sys.argv[1]; r = j(f'/api/impresiones/{i}')['resultado']; D['laminado'] = r; (P/'capas.bin').write_bytes(u.urlopen(f'{V}/api/impresiones/{i}/capas.bin').read())
    n = r['segmentos'] if 'segmentos' in r else r['prueba']['segmentos']; import struct; bb = (P/'capas.bin').read_bytes(); f = lambda k: struct.unpack_from(f'<{n}f', bb, k*n*4); X0, Y0, X1, Y1 = f(0), f(1), f(2), f(3); t = bb[24*n:25*n]
    print('tipos', {k: t.count(k) for k in set(t)}); ok = [q for q in range(n) if t[q] in (1, 2, 3, 4, 5, 6, 7)]; x0, x1 = min(X0[q] for q in ok), max(X1[q] for q in ok); y0, y1 = min(Y0[q] for q in ok), max(Y1[q] for q in ok); D['caja'] = [x0, y0, x1, y1]; print(D['caja'])
    c = (x0+x1)/2; cy = (y0+y1)/2
    D['relleno'] = tool('simulate_infill', dict(print_id=i, axis='x', span_mm=[c-25, c+25], strip_mm=[cy-5.5, cy+5.5], modulus_mpa=3000, transverse_ratio=.5, force_n=5, bins=25))
(P/'lab.json').write_text(json.dumps(D))
print({k: v for k, v in D.items() if k in ('fatiga', 'foto', 'relleno', 'vigas')}); print(D['dinamica']['peak_normal_n'], [round(v, 2) for v in D['dinamica']['frames'][-1]['poses']['d11']], len(D['dinamica']['frames']))

"""Casos de respuesta conocida para la prueba virtual. Uso: python3 prueba_casos.py (dentro del contenedor)."""
import sys, tempfile
from pathlib import Path
import trimesh
import laminar as la
from prueba import probar
import numpy as np
tmp = Path(tempfile.mkdtemp()); la.MODELOS = tmp; mal = 0


def caja(x, y, z, en): b = trimesh.creation.box((x, y, z)); b.apply_translation(np.array(en) + (0, 0, z / 2)); return b


def une(*m): return trimesh.boolean.union(m) if False else trimesh.util.concatenate(m)


CASOS = {
    'cubo': (caja(20, 20, 20, (0, 0, 0)), {}, 'lista', set()),
    'isla en el aire': (une(caja(20, 20, 20, (0, 0, 0)), caja(8, 8, 5, (30, 0, 10))), {'soportes': 'no'}, 'fallara', {'aire'}),
    'isla con soporte': (une(caja(20, 20, 20, (0, 0, 0)), caja(8, 8, 5, (30, 0, 10))), {'soportes': 'si'}, 'lista', set()),
    'puente de 20 mm': (une(caja(10, 10, 15, (-15, 0, 0)), caja(10, 10, 15, (15, 0, 0)), caja(40, 10, 3, (0, 0, 15))), {'soportes': 'no'}, 'revisar', {'voladizo'}),
    'aguja': (caja(5, 5, 60, (0, 0, 0)), {'borde': 0}, 'revisar', {'agarre'}),
}
for n, (m, aj, v, q) in CASOS.items():
    m.export(tmp / 'x.stl'); d = tmp / 's'; d.mkdir(exist_ok=True)
    f = la.laminar({'pieza': 'x.stl', 'ajustes': aj}, d); r = probar(d / 'pieza.gcode'); que = {p['que'] for p in r['problemas']}
    ok = r['veredicto'] == v and q <= que
    if n == 'cubo':  # 8 cm³: el contacto y la altura salen de la geometría
        ok &= abs(r['contacto'] - 400) < 25 and abs(r['alto'] - 20) < .11
    mal += not ok; print('bien' if ok else 'MAL ', n, r['veredicto'], que, f"contacto {r['contacto']} luz {r['luz']} {r['gramos']} g {r['segundos']} s caudal {r['caudal']}/{r['caudal_max']}")
sys.exit(mal)

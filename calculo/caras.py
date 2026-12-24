"""Caras de una pieza, de mayor a menor, con un punto de cada una: caras.py <ruta>. Sirve a los agentes para marcar zonas sin ver la pieza."""
import json, sys
import numpy as np
from comun import Peticion, malla
from esfuerzo import superficie
LADOS = {(0, -1): 'izquierda (−X)', (0, 1): 'derecha (+X)', (1, -1): 'frente (−Y)', (1, 1): 'detrás (+Y)', (2, -1): 'abajo (−Z)', (2, 1): 'arriba (+Z)'}
try:
    m = malla(sys.argv[1]); superficie(m, m.triangles_center[0]); z = m._cache['zonas_cara']; r = []
    for k in np.argsort(-np.bincount(z, m.area_faces))[:40]:
        f = np.flatnonzero(z == k); a = float(m.area_faces[f].sum()); n = (m.face_normals[f] * m.area_faces[f, None]).sum(0) / a; largo = np.linalg.norm(n); e = int(np.argmax(np.abs(n))); q = f[np.argmax(m.area_faces[f])]
        r.append({'punto': m.triangles_center[q].round(3).tolist(), 'area': round(a, 1), 'mira': 'pared curva' if largo < .9 else LADOS[e, int(np.sign(n[e]))] if abs(n[e]) > .98 * largo else f"[{', '.join(f'{x:.2f}' for x in n / largo)}]", 'plana': bool(largo > .999), 'min': m.triangles[f].reshape(-1, 3).min(0).round(2).tolist(), 'max': m.triangles[f].reshape(-1, 3).max(0).round(2).tolist()})
    print(json.dumps({'total': int(z.max()) + 1, 'caras': r}))
except Peticion as e:
    print(json.dumps({'error': str(e)})); sys.exit(2)

"""Puente con CalculiX (www.calculix.de), motor de elementos finitos libre. Escribe el modelo, lo ejecuta y lee desplazamientos y tensiones."""
import os, re, shutil, subprocess, tempfile
from pathlib import Path
import numpy as np

ORDEN = [0, 4, 6, 2, 1, 5, 7, 3]  # del orden de solido.ESQ al de un C3D8
HILOS = os.environ.get('OMP_NUM_THREADS', '6')  # para el mallador; CalculiX va siempre con uno
# Con varios hilos, el CalculiX 2.20 de Debian (SPOOLES) da de vez en cuando un resultado erróneo sin avisar: 2 de cada 25 veces.
UN_HILO = {k: '1' for k in ('OMP_NUM_THREADS', 'CCX_NPROC_EQUATION_SOLVER', 'CCX_NPROC_RESULTS', 'CCX_NPROC_STIFFNESS')}


def version():
    if not shutil.which('ccx'):
        return None
    m = re.search(r'Version\s+([\d.]+)', subprocess.run(['ccx', '-v'], capture_output=True, text=True).stdout)
    return m.group(1) if m else '?'


def _tabla(t):
    return '\n'.join(','.join(f) for f in t)


def modelo(P, elementos, tipo, modulo, poisson, fijos, F):
    """Texto del .inp. fijos: pares (nodo, grado 0-2). F: fuerza por grado de libertad."""
    l = ['*NODE, NSET=N'] + [f'{i + 1},{x:.9g},{y:.9g},{z:.9g}' for i, (x, y, z) in enumerate(P)] + [f'*ELEMENT, TYPE={tipo}, ELSET=E']
    for i, e in enumerate(elementos):
        l.append(f'{i + 1},' + ','.join(str(n + 1) for n in e))
    l += ['*MATERIAL, NAME=M', '*ELASTIC', f'{modulo},{poisson}', '*SOLID SECTION, ELSET=E, MATERIAL=M', '*BOUNDARY'] + [f'{n + 1},{g + 1},{g + 1}' for n, g in fijos]
    l += ['*STEP', '*STATIC', '*CLOAD'] + [f'{i // 3 + 1},{i % 3 + 1},{F[i]:.10g}' for i in np.flatnonzero(F)]
    return '\n'.join(l + ['*NODE FILE', 'U', '*EL FILE', 'S', '*END STEP', ''])


def ejecutar(texto, n, limite=400):
    """Devuelve U (n × 3) y S (n × 6: xx, yy, zz, xy, yz, zx) promediadas en los nodos."""
    d = Path(tempfile.mkdtemp(dir=os.environ.get('CCX_TMP')))
    try:
        (d / 'm.inp').write_text(texto)
        r = subprocess.run(['ccx', '-i', 'm'], cwd=d, capture_output=True, text=True, timeout=limite, env={**os.environ, **UN_HILO})
        if not (d / 'm.frd').exists() or '*ERROR' in r.stdout:
            raise RuntimeError('CalculiX: ' + ' '.join(r.stdout[r.stdout.find('*ERROR'):].split())[:300])
        campos, actual = {}, None
        with open(d / 'm.frd') as f:
            for linea in f:
                if linea.startswith(' -4'):
                    actual = linea.split()[1]; campos[actual] = []
                elif linea.startswith(' -3'):
                    actual = None
                elif actual and linea.startswith(' -1'):
                    campos[actual].append(linea)
        def leer(k, c):
            a = np.zeros((n, c)); b = campos[k]
            a[np.array([int(x[3:13]) for x in b]) - 1] = np.array([[float(x[13 + 12 * j:25 + 12 * j]) for j in range(c)] for x in b]); return a
        return leer('DISP', 3), leer('STRESS', 6)
    finally:
        shutil.rmtree(d, ignore_errors=True)


def hexaedros(s, fijos, F, vivos=None):
    """El mismo Solido que usa el motor propio, resuelto por CalculiX."""
    usados = np.unique(s.ix); nuevo = np.full(len(s.P), -1); nuevo[usados] = np.arange(len(usados)); q = np.flatnonzero(fijos & (nuevo >= 0))
    U, S = ejecutar(modelo(s.P[usados], nuevo[s.ix][:, ORDEN], 'C3D8', s.mat['modulo'], s.mat['poisson'], [(nuevo[i], g) for i in q for g in range(3)], F.reshape(-1, 3)[usados].ravel()), len(usados))
    u, t = np.zeros((len(s.P), 3)), np.zeros((len(s.P), 6)); u[usados], t[usados] = U, S
    return u, t


def von_mises(S):
    a, b, c, d, e, f = S.T
    return np.sqrt(.5 * ((a - b) ** 2 + (b - c) ** 2 + (c - a) ** 2) + 3 * (d ** 2 + e ** 2 + f ** 2))

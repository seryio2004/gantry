"""Holguras de un montaje a lo largo de su movimiento, capa a capa como lo ve la impresora."""
import json, time
from pathlib import Path
import numpy as np
import shapely
import trimesh
from shapely import affinity
from comun import RAIZ, Peticion, giro, guardar, malla, mover, numeros

CAPA = .2


def interpolar(pasos, t, clave, defecto, suave):
    ts = [p['t'] for p in pasos]
    i = min(max(np.searchsorted(ts, t, 'right') - 1, 0), len(pasos) - 1)
    a = pasos[i]
    if i == len(pasos) - 1:
        return np.array(a.get(clave, defecto), float), None, 0
    b = pasos[i + 1]; u = (t - a['t']) / max(b['t'] - a['t'], 1e-9)
    if suave:
        u = u * u * (3 - 2 * u)
    return np.array(a.get(clave, defecto), float), np.array(b.get(clave, defecto), float), u


def mezcla(pasos, t, clave, defecto, suave):
    a, b, u = interpolar(pasos, t, clave, defecto, suave)
    return a if b is None else a + (b - a) * u


def pose(mov, t, suave):
    """Matriz de la pieza en el instante t. Igual que en src/montaje.js."""
    if not mov or not mov.get('pasos'):
        return np.eye(4)
    pasos = mov['pasos']; eje = np.array(mov.get('eje', [0, 0, 0]), float); tr = trimesh.transformations
    a, b, u = interpolar(pasos, t, 'giro', [0, 0, 0], suave)
    R = giro(a) if b is None else tr.quaternion_matrix(tr.quaternion_slerp(tr.quaternion_from_matrix(giro(a)), tr.quaternion_from_matrix(giro(b)), u))
    return mover(mezcla(pasos, t, 'llevar', [0, 0, 0], suave) + eje) @ R @ mover(mezcla(pasos, t, 'mover', [0, 0, 0], suave) - eje)


def doblar(P, f, valor, z=None):
    """Voladizo: la zona indicada cede con la forma de una viga empotrada."""
    if not valor:
        return P
    if z is not None:
        return doblar(np.c_[P, np.full(len(P), z)], f, valor)[:, :2]
    x = P[:, 'xyz'.index(f.get('eje', 'x'))]; ok = np.ones(len(P), bool)
    for c in f.get('zona', []):
        q = P[:, 'xyz'.index(c['eje'])]; ok &= (q > c.get('min', -1e9)) & (q < c.get('max', 1e9))
    u = np.maximum((x - f['desde']) / (f['hasta'] - f['desde']), 0)
    return P + np.outer(np.where(ok, valor * u * u * (3 - u) / 2, 0), np.array(f['direccion'], float))


def rebanar(m, zs):
    capas = []
    cuerpos = m.split(only_watertight=False)
    for z in zs:
        forma = []
        for c in cuerpos:
            if not c.bounds[0, 2] < z < c.bounds[1, 2]:
                continue
            corte = c.section([0, 0, 1], [0, 0, z])
            if corte is None:
                continue
            g = shapely.Polygon()
            for lazo in corte.discrete:
                if len(lazo) > 3:
                    g = g.symmetric_difference(shapely.make_valid(shapely.Polygon(lazo[:, :2])))
            forma.append(g)
        capas.append(shapely.union_all(forma) if forma else shapely.Polygon())
    return capas


def profundidad(a, b):
    """Cuánto habría que adelgazar una de las piezas para que dejaran de solaparse."""
    lo, hi = 0., 3.
    for _ in range(9):
        c = (lo + hi) / 2
        lo, hi = (c, hi) if a.intersection(b.buffer(-c)).area > 1e-5 else (lo, c)
    return hi


def enfrentar(A, B, zs):
    hueco, punto, solape = np.inf, None, 0.
    for a, b, z in zip(A, B, zs):
        if a.is_empty or b.is_empty:
            continue
        d = a.distance(b)
        if d <= 0:
            area = a.intersection(b).area
            solape += area * CAPA
            if area > 1e-4:
                c = a.intersection(b).centroid; d = -profundidad(a, b); q = (c.x, c.y)
            else:
                q = shapely.shortest_line(a, b).coords[0]
        else:
            q = tuple(np.mean(shapely.shortest_line(a, b).coords, 0))
        if d < hueco:
            hueco, punto = d, [round(q[0], 2), round(q[1], 2), round(float(z), 2)]
    return hueco, punto, solape


def recorrido(A, B, eje, hasta=4.):
    """Cuánto se desplaza la pieza en una dirección antes de tocar. None: no la frena nada."""
    toca = lambda d: any(a.intersection(affinity.translate(b, *(eje * d))).area > 5e-3 for a, b in zip(A, B) if not a.is_empty and not b.is_empty)
    previo = 0.
    if toca(0):
        return 0.
    for d in np.arange(.05, hasta + .01, .05):
        if toca(d):
            for _ in range(5):
                c = (previo + d) / 2
                previo, d = (previo, c) if toca(c) else (c, d)
            return round(float(previo), 3)
        previo = d
    return None


def leer_montaje(p):
    if isinstance(p.get('piezas'), list):
        datos, base = {'piezas': p['piezas'], 'animaciones': []}, ''
    else:
        base = str(p.get('montaje', '')).strip('/')
        f = (RAIZ / base / 'montaje.json').resolve()
        if RAIZ not in f.parents or not f.is_file():
            raise Peticion(f'«{base}» no tiene montaje.json.')
        datos = json.loads(f.read_text())
    if len(datos.get('piezas', [])) < 2:
        raise Peticion('Hacen falta al menos dos piezas montadas.')
    anims = [a for a in datos.get('animaciones', []) if a.get('claves')]
    nombre = p.get('animacion')
    anim = next((a for a in anims if a['id'] == nombre), None) if nombre else next((a for a in anims if a.get('tolerancias', True)), None)
    if nombre and not anim:
        raise Peticion(f'No existe la animación «{nombre}».')
    return datos, anim or {}, base


def ensayo(p, salida):
    inicio = time.time()
    datos, anim, base = leer_montaje(p)
    claves, suave = anim.get('claves', {}), anim.get('suave', False)
    error = float(p.get('error_impresora', .1))
    if not 0 <= error <= 1:
        raise Peticion('El error de la impresora va de 0 a 1 mm por lado.')
    piezas = []
    for q in datos['piezas']:
        if q.get('decorado'):
            continue
        m = malla(f"{base}/{q['archivo']}" if base else q['archivo'])
        m.apply_transform(mover(numeros(q.get('posicion', [0, 0, 0]), 3, 'Posición')) @ giro(numeros(q.get('giro', [0, 0, 0]), 3, 'Giro')))
        piezas.append({'id': str(q.get('id', q['archivo'])), 'nombre': q.get('nombre', q.get('id', '')), 'malla': m, 'mov': claves.get(q.get('id'))})
    pasos = int(np.clip(p.get('pasos', 81), 5, 201))
    ts = np.linspace(0, 1, pasos) if any(q['mov'] for q in piezas) else np.array([0.])
    if anim.get('hasta') is not None:
        ts = ts[ts <= anim['hasta'] + 1e-9]
    z0 = min(q['malla'].bounds[0, 2] for q in piezas); z1 = max(q['malla'].bounds[1, 2] for q in piezas)
    zs = np.arange(np.floor(z0 / CAPA) * CAPA + CAPA / 2, z1, CAPA)
    if len(zs) > 400:
        raise Peticion('El montaje es demasiado alto para este ensayo (más de 80 mm).')
    for q in piezas:
        q['capas'] = rebanar(q['malla'], zs)

    def en(q, t):
        """Capas de la pieza en el instante t."""
        mov = q['mov']
        if not mov:
            return q['capas']
        M, f = pose(mov, t, suave), mov.get('flexion')
        valor = float(mezcla(f['pasos'], t, 'valor', 0, suave)) if f else 0
        if np.allclose(M[2], [0, 0, 1, 0], atol=1e-7):
            salida_ = []
            for g, z in zip(q['capas'], zs):
                if valor and not g.is_empty:
                    g = shapely.make_valid(shapely.transform(shapely.segmentize(g, .25), lambda P: doblar(P, f, valor, z)))
                salida_.append(affinity.affine_transform(g, [M[0, 0], M[0, 1], M[1, 0], M[1, 1], M[0, 3], M[1, 3]]))
            return salida_
        m = q['malla'].copy()
        if valor:
            m.vertices = doblar(m.vertices, f, valor)
        m.apply_transform(M)
        return rebanar(m, zs)

    parejas = []
    pares = [(a, b) for i, a in enumerate(piezas) for b in piezas[i + 1:]]
    serie = {id(x): [] for x in pares}
    for t in ts:
        ahora = {id(q): en(q, t) for q in piezas}
        for par in pares:
            a, b = par
            if t > 0 and not a['mov'] and not b['mov']:
                continue
            serie[id(par)].append((float(t), *enfrentar(ahora[id(a)], ahora[id(b)], zs)))
    for par in pares:
        a, b = par
        s = [x for x in serie[id(par)] if np.isfinite(x[1])]
        if not s:
            continue
        peor = min(s, key=lambda x: x[1]); h = peor[1]
        d = {'piezas': [a['id'], b['id']], 'se_mueve': bool(a['mov'] or b['mov']), 'holgura': round(h, 3), 'momento': round(peor[0], 3), 'punto': peor[2],
             'solape': round(max(x[3] for x in s), 3), 'expansion_max': round(max(h, 0) / 2, 3),
             'curva': [[round(x[0], 3), round(x[1], 3)] for x in s],
             'tabla': [{'expansion': e, 'holgura': round(h - 2 * e, 3)} for e in (0, .05, .1, .15, .2)]}
        # Juego en reposo: lo que baila la pieza cerrada.
        movil, fija = (a, b) if a['mov'] else (b, a)
        d['movil'] = movil['id']
        d['juego'] = {n: recorrido(fija['capas'], movil['capas'], np.array(e)) for n, e in (('-x', [-1., 0]), ('+x', [1., 0]), ('-y', [0, -1.]), ('+y', [0, 1.]))}
        h2 = h - 2 * error
        # Dos piezas que no se mueven entre sí y casi se tocan van a presión a propósito.
        d['veredicto'] = 'presion' if not d['se_mueve'] and h2 < 0 else 'choca' if h < -.01 else 'forzado' if h2 < 0 else 'ajustado' if h2 < .1 else 'holgado'
        parejas.append(d)
    if not parejas:
        raise Peticion('Las piezas no llegan a coincidir en altura: revisa sus posiciones.')

    # Montaje en el peor momento, para enseñarlo en una imagen.
    moviles = [d for d in parejas if d['se_mueve']] or parejas
    peor = min(moviles, key=lambda d: d['holgura'])
    colores = [[.62, .66, .70], [.89, .44, .23], [.31, .56, .84], [.37, .68, .43]]; T, C = [], []
    for i, q in enumerate(piezas):
        m = q['malla'].copy(); mov = q['mov']
        if mov:
            f = mov.get('flexion')
            if f:
                m.vertices = doblar(m.vertices, f, float(mezcla(f['pasos'], peor['momento'], 'valor', 0, suave)))
            m.apply_transform(pose(mov, peor['momento'], suave))
        T.append(m.triangles.reshape(-1, 3)); C.append(np.tile(colores[i % 4], (len(m.faces) * 3, 1)))
    bola = trimesh.creation.icosphere(2, max(np.ptp(np.vstack(T), axis=0)) * .018); bola.apply_translation(peor['punto'])
    T.append(bola.triangles.reshape(-1, 3)); C.append(np.tile([.85, .1, .1], (len(bola.faces) * 3, 1)))
    np.c_[np.vstack(T), np.vstack(C)].astype('<f4').tofile(Path(salida) / 'pose.bin')

    orden = ['choca', 'forzado', 'presion', 'ajustado', 'holgado']
    guardar(salida, {'tipo': 'tolerancias', 'animacion': anim.get('id'), 'error_impresora': error, 'parejas': parejas,
                     'veredicto': min((d['veredicto'] for d in moviles), key=orden.index), 'peor': parejas.index(peor),
                     'momentos': len(ts), 'capas': len(zs), 'segundos': round(time.time() - inicio, 1), 'avisos': []})

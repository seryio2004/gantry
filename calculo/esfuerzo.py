"""Resistencia de una pieza: elementos finitos lineales sobre hexaedros. Unidades: mm, N, MPa."""
import os
import time
from pathlib import Path
import numpy as np
import scipy.sparse as sp
import trimesh
import ccx
import tetra
from scipy.spatial import cKDTree
from pypardiso import spsolve
from scipy.sparse.csgraph import connected_components
from comun import Peticion, es, guardar, malla, numeros
from solido import Solido, material

ROTURA = {'rapida': 5000, 'normal': 9000, 'fina': 16000}  # la rotura rehace el cálculo decenas de veces
OBJETIVO = {'rapida': 12000, 'normal': 40000, 'fina': 65000}
CARAS = {'izquierda': (0, 0), 'derecha': (0, 1), 'frente': (1, 0), 'detras': (1, 1), 'abajo': (2, 0), 'arriba': (2, 1)}
EJES = {'x': [1, 0, 0], '-x': [-1, 0, 0], 'y': [0, 1, 0], '-y': [0, -1, 0], 'z': [0, 0, 1], '-z': [0, 0, -1]}


def superficie(m, punto, normal=None, lejos=.05):
    """Triángulos de la cara que contiene un punto: la cara plana entera, o toda la pared curva de un agujero o un cilindro.
    El mismo criterio que src/caras.js: si cambia uno, hay que cambiar el otro."""
    if 'zonas_cara' not in m._cache:
        n = len(m.faces); par, ang = m.face_adjacency, np.degrees(m.face_adjacency_angles)
        unir = lambda q: connected_components(sp.coo_matrix((np.ones(len(q)), (q[:, 0], q[:, 1])), shape=(n, n)), directed=False)[1]
        plano = unir(par[ang <= 1]); area = np.bincount(plano, m.area_faces)[plano][par]
        m._cache['zonas_cara'] = unir(par[(ang <= 1) | ((ang <= 25) & (area.max(1) <= 6 * area.min(1)))])
    z = m._cache['zonas_cara']; mira = np.arange(len(m.faces))
    if normal is not None and (m.face_normals @ normal > .7).any():
        mira = np.flatnonzero(m.face_normals @ normal > .7)
    d = np.linalg.norm(trimesh.triangles.closest_point(m.triangles[mira], np.tile(punto, (len(mira), 1))) - punto, axis=1); f = mira[np.argmin(d)]
    if d.min() > lejos * max(m.extents):
        raise Peticion('El punto de la superficie está lejos de la pieza.')
    return np.flatnonzero(z == z[f])


def trasladar(p, m):
    """Las zonas se marcaron en otra pieza («referencia»): se llevan a esta por su posición relativa y la orientación de la cara."""
    ref = malla(p['referencia']); a, b = ref.bounds[0], m.bounds[0]; k = m.extents / np.maximum(ref.extents, 1e-9); lleva = lambda q: ((np.array(q, float) - a) * k + b).tolist()
    def zona(z):
        z = dict(z or {})
        if 'superficie' in z:
            q = numeros(z['superficie'].get('punto'), 3, 'Punto de la superficie'); z['superficie'] = {'punto': lleva(q), 'normal': ref.face_normals[trimesh.proximity.closest_point(ref, [q])[2][0]].tolist()}
        if 'esfera' in z:
            z['esfera'] = {**z['esfera'], 'centro': lleva(numeros(z['esfera'].get('centro'), 3, 'Centro de la esfera'))}
        if 'caja' in z:
            z['caja'] = {c: lleva(numeros(z['caja'].get(c), 3, f'Caja, {c}')) for c in ('min', 'max')}
        if 'cuerpo' in z:
            z['cuerpo'] = lleva(numeros(z['cuerpo'], 3, 'Punto del cuerpo'))
        if 'cilindro' in z:
            c = z['cilindro']; q = numeros(c.get('centro'), 2, 'Centro del cilindro (x, y)'); h = c.get('z'); z['cilindro'] = {**c, 'centro': lleva([*q, 0])[:2], **({'z': [lleva([0, 0, x])[2] for x in h]} if h else {})}
        return z
    return {**p, 'fijar': [zona(z) for z in p.get('fijar') or []], 'cargas': [{**c, 'zona': zona(c.get('zona'))} for c in p.get('cargas') or []]}


def region(r, P, caja, margen, m=None, dz=.4):
    """Nodos de una zona. Si hay varias condiciones, se cumplen todas."""
    if not isinstance(r, dict) or not r:
        raise Peticion('Cada zona tiene que indicar superficie, cara, esfera, caja o cilindro.')
    ok = np.ones(len(P), bool)
    if 'cuerpo' in r:
        # El lado de una sola pieza en un archivo con varias: vale la caja de la que está en ese punto.
        punto = numeros(r['cuerpo'], 3, 'Punto del cuerpo'); trozos = m.split(only_watertight=False)
        caja = min(trozos, key=lambda c: trimesh.proximity.closest_point(c, [punto])[1][0]).bounds
        ok = ((P >= caja[0] - margen[0]) & (P <= caja[1] + margen[0])).all(1); r = {k: v for k, v in r.items() if k != 'cuerpo'}
    for tipo, v in r.items():
        if tipo == 'cara':
            if v not in CARAS:
                raise Peticion(f'Cara «{v}» no válida; usa {", ".join(CARAS)}.')
            e, s = CARAS[v]
            ok &= np.abs(P[:, e] - caja[s, e]) <= margen[e]
        elif tipo == 'superficie':
            n = v.get('normal'); t = superficie(m, numeros(v.get('punto'), 3, 'Punto de la superficie'), n if n is None else numeros(n, 3, 'Normal'), .05 if n is None else .15); cerca = np.zeros(len(P), bool); a, b = m.triangles[t].reshape(-1, 3).min(0) - 2 * margen[0], m.triangles[t].reshape(-1, 3).max(0) + 2 * margen[0]
            q = np.flatnonzero(((P >= a) & (P <= b)).all(1))
            if len(q):
                d = np.abs(trimesh.proximity.closest_point(m.submesh([t], append=True, repair=False), P[q])[0] - P[q]); cerca[q] = (np.hypot(d[:, 0], d[:, 1]) <= margen[0]) & (d[:, 2] <= .55 * dz)
            ok &= cerca
        elif tipo == 'esfera':
            c = numeros(v.get('centro'), 3, 'Centro de la esfera')
            ok &= np.linalg.norm(P - c, axis=1) <= float(v.get('radio', 2))
        elif tipo == 'caja':
            a, b = numeros(v.get('min'), 3, 'Caja, min'), numeros(v.get('max'), 3, 'Caja, max')
            ok &= ((P >= a - 1e-6) & (P <= b + 1e-6)).all(1)
        elif tipo == 'cilindro':
            c = numeros(v.get('centro'), 2, 'Centro del cilindro (x, y)'); R = np.hypot(*(P[:, :2] - c).T)
            z = numeros(v.get('z', [-1e9, 1e9]), 2, 'Alturas del cilindro')
            ok &= (R <= float(v['radio'])) & (R >= float(v.get('radio_interior', 0))) & (P[:, 2] >= z[0] - 1e-6) & (P[:, 2] <= z[1] + 1e-6)
        else:
            raise Peticion(f'Tipo de zona «{tipo}» desconocido.')
    return ok


def sentido(c, puntos, superficie):
    d = c.get('direccion', '-z')
    if isinstance(d, str):
        if d == 'empujar' or d == 'tirar':
            # Normal media de la superficie original en la zona.
            _, _, f = superficie.nearest.on_surface(puntos[:: max(1, len(puntos) // 200)])
            n = superficie.face_normals[f].mean(0)
            if np.linalg.norm(n) < .2:
                raise Peticion('La zona rodea varias caras y no tiene una dirección clara: indica un eje.')
            d = -n if d == 'empujar' else n
        elif d in EJES:
            d = EJES[d]
        else:
            raise Peticion(f'Dirección «{d}» no válida; usa empujar, tirar, {", ".join(EJES)} o un vector.')
    d = numeros(d, 3, 'Dirección')
    if not np.linalg.norm(d):
        raise Peticion('La dirección no puede ser cero.')
    return d / np.linalg.norm(d)


def ensayo(p, salida):
    inicio = time.time()
    mat = material(p.get('material', 'PLA'), p.get('propiedades'))
    if p.get('precision', 'normal') not in OBJETIVO:
        raise Peticion(f'Precisión no válida; usa {", ".join(OBJETIVO)}.')
    if p.get('rotura') and not mat.get('fragil', True):
        raise Peticion(f"El {mat['nombre'][0].lower() + mat['nombre'][1:]} se deforma mucho antes de partirse, y este cálculo de rotura es para materiales que rompen en seco. Usa solo el de tensiones.")
    capas = p.get('capas', 'z')
    if capas not in ('x', 'y', 'z'):
        raise Peticion('«capas» es el eje en el que se apilan: x, y o z.')
    m = malla(p.get('pieza'))
    if p.get('referencia') and p['referencia'] != p['pieza']:
        p = trasladar(p, m)
    fijar, cargas, avisos = p.get('fijar') or [], p.get('cargas') or [], []
    if not fijar:
        raise Peticion('Falta indicar qué zona está sujeta (fijar).')
    if not cargas:
        raise Peticion('Falta indicar dónde se aplica la fuerza (cargas).')
    s = Solido(m, (ROTURA if p.get('rotura') else OBJETIVO)[p.get('precision', 'normal')], mat, 26000 if p.get('rotura') else None); P = s.P; s.eje = 'xyz'.index(capas)
    margen = np.array([s.dx * .75, s.dx * .75, .02])
    fijos = s.piel & np.any([region(r, P, m.bounds, margen, m, s.dz) for r in fijar], 0)
    if fijos.sum() < 3:
        raise Peticion('La zona sujeta no toca la pieza: revisa su posición o hazla más grande.')
    zonas = []
    for c in cargas:
        z = s.piel & region(c.get('zona'), P, m.bounds, margen, m, s.dz) & ~fijos
        if not z.any():
            raise Peticion('Una zona con carga no toca la pieza, o coincide con la sujeta.')
        zonas.append(z)
    # Los cuerpos sueltos que no están sujetos no participan.
    g = sp.coo_matrix((np.ones(len(s.ix) * 7), (np.repeat(s.ix[:, 0], 7), s.ix[:, 1:].ravel())), shape=(len(P),) * 2)
    grupo = connected_components(g, directed=False)[1]
    # Solo cuenta lo que está sujeto y además recibe fuerza; el resto del archivo se deja fuera.
    vivos = np.isin(grupo, np.intersect1d(grupo[fijos], grupo[np.any(zonas, 0)]))
    if not vivos.all():
        if not all((z & vivos).any() for z in zonas):
            raise Peticion('Has sujetado una pieza y aplicado la fuerza en otra que está suelta. Marca las dos zonas en la misma pieza.')
        zonas = [z & vivos for z in zonas]; fijos = fijos & vivos
        avisos.append('El archivo trae varias piezas sueltas: solo se ha calculado la que está sujeta y recibe la fuerza.')
        s.conservar(vivos[s.ix[:, 0]])
    s.montar()

    # Se resuelve una fuerza unidad por carga y se combinan. Un desplazamiento es la fuerza que mueve la zona,
    # de media, esos milímetros: así la zona puede girar, como al empujarla con el dedo.
    libre = ~np.repeat(fijos | ~vivos, 3)
    detalle, B = [], np.zeros((3 * len(P), len(cargas)))
    for k, (c, z) in enumerate(zip(cargas, zonas)):
        # Centros de cara: los nodos de los bordes confundirían la normal.
        dentro = z[s.lados].all(1); d = sentido(c, P[s.lados[dentro]].mean(1) if dentro.any() else P[z], m)
        for i in range(3):
            B[i::3, k] = d[i] * s.reparto(z)
        que = 'desplazamiento' if 'desplazamiento' in c else 'fuerza'
        valor = float(c.get(que, 0))
        if not 0 < abs(valor) < 1e6:
            raise Peticion('La fuerza (N) o el desplazamiento (mm) tiene que ser un número mayor que cero.')
        detalle.append({'tipo': que, ('mm' if que == 'desplazamiento' else 'newtons'): valor, 'direccion': d.round(4).tolist(), 'punto': np.round((c['zona'].get('superficie') or {}).get('punto') or (c['zona'].get('esfera') or {}).get('centro') or P[z].mean(0), 3).tolist()})
    X = np.zeros_like(B)
    X[libre] = np.asarray(spsolve(s.K[libre][:, libre].tocsr(), B[libre])).reshape(-1, len(cargas))
    if np.linalg.norm((s.K @ X - B)[libre]) > 1e-5 * np.linalg.norm(B) or not np.isfinite(X).all():
        raise Peticion('El cálculo no converge: la pieza puede no estar bien sujeta.')
    flex = B.T @ X
    f = np.array([x.get('newtons', 0.) for x in detalle]); imp = np.array([x['tipo'] == 'desplazamiento' for x in detalle])
    if imp.any():
        f[imp] = np.linalg.solve(flex[np.ix_(imp, imp)], np.array([x.get('mm', 0.) for x in detalle])[imp] - flex[np.ix_(imp, ~imp)] @ f[~imp])
    U = X @ f; f0 = f.copy()
    for k, x in enumerate(detalle):
        x['desplazamiento_medio'] = round(float(flex[k] @ f), 4); x['newtons'] = round(float(f[k]), 3)

    # Las tensiones las da CalculiX sobre una malla de tetraedros. Lo que ya ha resuelto el motor propio, con cubos, es una
    # comprobación independiente: otro programa y otra malla. En la rotura avisa de si los cubos representan bien la pieza.
    propio, contactos = U, P[np.any([fijos, *zonas], 0)]; r = s.tensiones(U, contactos, sujetos=P[fijos]); motor, S = {'nombre': 'Motor propio de rotura' if p.get('rotura') else 'Motor propio'}, None
    if p.get('motor', 'calculix') == 'calculix' and salida is not None and ccx.version():
        dif = lambda a, b: round((a / b - 1) * 100, 1) if abs(b) > 1e-12 else 0.
        try:
            area = lambda z: float(s.areas[z[s.lados].all(1)].sum()); cuerpo = m if vivos.all() else trimesh.util.concatenate([c for c in m.split(only_watertight=False) if cKDTree(P[vivos]).query(c.triangles_center)[0].min() < s.dx * 1.5])
            t = tetra.Tetra(cuerpo, lambda z, q, mg, dz: region(z, q, m.bounds, mg, m, dz), fijar, cargas, [np.array(x['direccion']) for x in detalle], mat, [area(fijos), *map(area, zonas)], s.dx * .75, {'rapida': 10, 'normal': 14, 'fina': 22}[p.get('precision', 'normal')], os.environ.get('MALLAS'))
            g = f.copy()
            if imp.any():
                # Con movimientos impuestos la fuerza sale de la rigidez, así que se vuelve a sacar con esta malla.
                us = [t.resolver(q)[0].ravel() for q in t.F]; fl = np.array([[a @ b for b in us] for a in t.F]); g[imp] = np.linalg.solve(fl[np.ix_(imp, imp)], np.array([x.get('mm', 0.) for x in detalle])[imp] - fl[np.ix_(imp, ~imp)] @ g[~imp])
            Fv = np.array(t.F).T @ g; u, st = t.resolver(Fv); q = t.medir(u, st, s.eje, s.lejos, s.radio)
            contraste = {'nombre': 'motor propio', 'desplazamiento': dif(r['desplazamiento_max'], q['desplazamiento_max']), 'tension': dif(r['tension'], q['tension'])}
            if imp.any():
                contraste['fuerza'] = dif(float(f.sum()), float(g.sum()))
            if p.get('rotura'):
                motor['contraste'] = {'nombre': f'CalculiX {ccx.version()}', 'desplazamiento': contraste['desplazamiento'], 'tension': contraste['tension']}
                if abs(contraste['desplazamiento']) > 20:
                    avisos.append(f"La malla de rotura no representa bien esta pieza, seguramente por tener paredes finas: se deforma un {es(abs(contraste['desplazamiento']), 0)} % {'más' if contraste['desplazamiento'] > 0 else 'menos'} que en CalculiX. No te fíes de la fuerza de rotura; usa el límite del ensayo de tensiones.")
            else:
                for k, x in enumerate(detalle):
                    x['newtons'] = round(float(g[k]), 3); x['desplazamiento_medio'] = round(float(t.F[k] @ u.ravel()), 4)
                f = g; r = q; motor = {'nombre': 'CalculiX', 'version': ccx.version(), 'tetraedros': len(t.T), 'nodos': len(t.P), 'contraste': contraste}; U, S = t.llevar(P, u, st); U = U.ravel(); s.tensiones(U, contactos, S, P[fijos])
                if abs(contraste['desplazamiento']) > 20 or abs(contraste['tension']) > 40:
                    avisos.append(f"Los dos motores no coinciden (desplazamiento {es(contraste['desplazamiento'], 0)} %, tensión {es(contraste['tension'], 0)} %). Suele pasar con paredes finas, donde la malla de cubos del segundo motor no llega. Vale el resultado de CalculiX; el de rotura de esta pieza no sería fiable.")
        except Exception as e:
            print('CalculiX con tetraedros no ha podido:', repr(e), flush=True); avisos.append(f'No se ha podido contrastar con CalculiX ({e}).' if p.get('rotura') else f'CalculiX no ha podido con esta pieza ({e}): el resultado es solo del motor propio, que en esquinas vivas se queda corto.')
    # Junto a los apoyos el pico de tensión es artificial, pero la fuerza media que pasa por ellos no: una sujeción muy
    # pequeña se arranca aunque el resto de la pieza vaya sobrado. Se compara con la resistencia, como en un cálculo a mano.
    reac = (s.K @ propio - B @ f0).reshape(-1, 3); apoyo = lambda z, fuerzas: float(np.linalg.norm(fuerzas, axis=1).sum() / max(s.area_nodal(z[s.lados].all(1)).sum() or s.hx * s.hy, 1e-9))
    r['tension_apoyo'] = round(apoyo(fijos, reac[fijos]), 2); r['tension_carga'] = round(max(apoyo(z, (B[:, [k]] * f0[k]).reshape(-1, 3)[z]) for k, z in enumerate(zonas)), 2)
    peor = max(r['tension_apoyo'], r['tension_carga']); r['seguridad_apoyo'] = round(min(mat['resistencia'] / max(peor, 1e-9), 999), 2)
    if r['seguridad_apoyo'] < r['seguridad']:
        r['seguridad'], r['limite'] = r['seguridad_apoyo'], 'apoyo'; donde = 'sujeta' if r['tension_apoyo'] >= r['tension_carga'] else 'que recibe la fuerza'
        avisos.append(f'Manda la zona {donde}: es pequeña para esta fuerza ({es(peor)} MPa de media) y cedería antes que el resto. Si en la realidad apoya en más superficie, marca una zona mayor o una cara entera.')
    fs = r['seguridad']
    if r['desplazamiento_max'] > .05 * max(m.extents):
        avisos.append('La pieza se deforma mucho: el cálculo lineal pierde precisión.')
    if not m.is_volume:
        avisos.append('La malla no está cerrada del todo; el volumen es aproximado.')
    if r['deformacion'] > mat['deformacion_max']:
        avisos.append(f"Se estira más de lo que admite el {mat['nombre']} ({es(mat['deformacion_max'])} %).")
    extra = {}
    if p.get('rotura'):
        from rotura import Rotura, guardar_rotura
        total = float(np.abs(f).sum()); cargado = np.any(zonas, 0); F = B @ f / total
        q = Rotura(s, F, fijos=fijos, protegido=P[fijos | cargado]); h, g_, parte, pico = q.correr(total * fs, fijos, cargado)
        extra = {'rotura': guardar_rotura(salida, q, h, g_, parte, pico, fijos, cargado, F.reshape(-1, 3).sum(0) / max(np.linalg.norm(F.reshape(-1, 3).sum(0)), 1e-12))}; fs = pico / total
        if s.pared < 1.6 * q.paso:
            avisos.append(f'Las paredes miden unos {es(s.pared)} mm y la malla {es(q.paso)} mm: tómalo como orientación.')
        elif extra['rotura']['gruesa']:
            avisos.append('La pieza es grande para esta malla: el recorrido de la grieta es fiable, la fuerza de rotura puede salir alta.')
        if p.get('material') in ('PETG', 'PA'):
            avisos.append(f"El {mat['nombre']} se estira antes de partirse; aquí se simula como si rompiera en seco.")
    # Equilibrio: lo que devuelven los apoyos tiene que igualar a lo aplicado.
    carga_total = (B @ f0).reshape(-1, 3).sum(0); reaccion = reac[fijos].sum(0)
    final = {
        'tipo': 'esfuerzo', 'motor': motor, 'capas': capas, 'material': mat, 'cargas': detalle, 'veredicto': 'aguanta' if fs >= 2 else 'justo' if fs >= 1 else 'falla', **r, **extra,
        'fuerza_limite': round(sum(f) * fs, 1) if not imp.any() else None,
        'elementos': len(s.e), 'paso': [round(float(max(s.hx, s.hy)), 3), round(float(np.diff(s.zz).max()), 3)], 'segundos': round(time.time() - inicio, 1), 'avisos': avisos, 'medidas': m.extents.round(2).tolist(), 'volumen': round(float(abs(m.volume)), 1),
        'equilibrio': {'aplicada': carga_total.round(3).tolist(), 'reaccion': reaccion.round(3).tolist(), 'error': round(float(np.linalg.norm(carga_total + reaccion) / max(np.linalg.norm(carga_total), 1e-12) * 100), 4)},
    }
    if salida is None:
        return final
    s.campo(U).tofile(Path(salida) / 'malla.bin'); s.exportar(Path(salida) / 'datos.npz', U, fijos, np.any(zonas, 0))
    if S is None and not p.get('rotura') and p.get('precision', 'normal') != 'rapida':
        # Comprobación de malla: el mismo caso con muchos menos elementos. Si cambia poco, la malla basta.
        try:
            b = ensayo({**p, 'precision': 'rapida'}, None); final['convergencia'] = {'elementos': b['elementos'], 'tension': b['tension'], 'desplazamiento_max': b['desplazamiento_max'], 'seguridad': b['seguridad']}
        except Peticion:
            pass
    final['segundos'] = round(time.time() - inicio, 1); guardar(salida, final)

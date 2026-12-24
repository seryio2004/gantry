"""Seguro de correa ya montado en el botón de un bajo o guitarra, con la correa tirando.

La correa es flexible: pasa plana bajo el seguro y dobla en su borde. Con una tensión T y un ángulo a respecto al
instrumento, el borde recibe T·sen(a) hacia fuera, que aprieta el seguro contra la cabeza del botón, y T·(1 − cos(a))
hacia el cuello. Si el tirón llega por la abertura, ese empuje lo para el pestillo. El seguro puede girar alrededor
del botón, así que se calculan las cuatro direcciones y manda la peor.
"""
import json, os, time
from pathlib import Path
import numpy as np
import scipy.sparse as sp
import trimesh
from pypardiso import PyPardisoSolver
from scipy.spatial import cKDTree
import ccx
import tetra
from comun import RAIZ, Peticion, es, giro, guardar, malla, mover, numeros
from solido import Solido, material

DATOS = json.loads((Path(__file__).parent / 'anclajes.json').read_text())
OBJETIVO = {'rapida': 12000, 'normal': 18000, 'fina': 36000}
LADOS = {'fondo': [0., -1.], 'abertura': [0., 1.], 'izquierda': [-1., 0.], 'derecha': [1., 0.]}


def valor(p, clave, defecto, lo, hi, que):
    try:
        v = float(p.get(clave) if p.get(clave) is not None else defecto)
    except (TypeError, ValueError):
        v = np.nan
    if not lo <= v <= hi:
        raise Peticion(f'{que}: tiene que estar entre {lo} y {hi}.')
    return v


class Flexible:
    """Factoriza la pieza una vez y resuelve los contactos en un sistema pequeño, solo con los nodos que pueden tocar."""
    def __init__(self, K, vertical=.01):
        # Rozamiento mínimo repartido (5 N/mm en total en horizontal): evita que la pieza flote.
        self.K = (K + sp.diags(np.tile([1, 1, vertical], K.shape[0] // 3) * (15 / K.shape[0]))).tocsr()
        self.pardiso = PyPardisoSolver(); self.pardiso.factorize(self.K)

    def solve(self, B):
        return self.pardiso.solve(self.K, B)

    def preparar(self, contactos):
        self.gdl = np.unique(np.concatenate([G.indices for G, _, _ in contactos]))
        self.S, self.hecho = np.zeros((len(self.gdl), len(self.gdl)), 'f4'), np.zeros(len(self.gdl), bool)
        return self

    def asegurar(self, cuales):
        """Flexibilidad de los grados de libertad que hagan falta; cada uno se calcula una sola vez."""
        faltan = cuales[~self.hecho[cuales]]
        for i in range(0, len(faltan), 128):
            cols = faltan[i:i + 128]; B = np.zeros((self.K.shape[0], len(cols)), order='F'); B[self.gdl[cols], np.arange(len(cols))] = 1
            self.S[:, cols] = self.solve(B).reshape(self.K.shape[0], -1)[self.gdl]
        self.hecho[faltan] = True

    def resolver(self, F, G, hueco, rigidez):
        """K·u = F con contactos que solo empujan: cada fila de G mide cuánto se abre un hueco.

        Empieza con unos pocos contactos repartidos y añade los que se atravesarían, hasta que no queda ninguno."""
        g = G[:, self.gdl]; suelto = hueco + G @ self.solve(F); W = np.arange(0, len(hueco), 14); tope = 1e-3
        activo = np.ones(len(W), bool)
        for _ in range(60):
            self.asegurar(np.unique(g[W].indices))
            gw = g[W]; CW = np.asarray((g @ (gw @ self.S.T).T)); C = CW[W]
            for blando in (.01, .1, 1):
                for _ in range(80):
                    f = np.zeros(len(W)); a = np.flatnonzero(activo)
                    if len(a):
                        f[a] = np.linalg.solve(C[np.ix_(a, a)] + np.diag(1 / (rigidez[W[a]] * blando)), -suelto[W[a]])
                    nuevo = np.where(activo, f > 0, suelto[W] + C @ f < 0)
                    igual = (nuevo == activo).all(); activo = nuevo
                    if igual:
                        break
            f = np.maximum(f, 0); abre = suelto + CW @ f; abre[W] = 0
            malos = np.flatnonzero(abre < -tope)
            if not len(malos):
                break
            malos = malos[np.argsort(abre[malos])][:160]; W = np.append(W, malos); activo = np.append(activo, np.ones(len(malos), bool))
        else:
            raise Peticion('El contacto no se estabiliza. Prueba con otra precisión.')
        total = np.zeros(len(hueco)); total[W] = f
        return self.solve(F + G.T @ total), total


class Contactos:
    def __init__(self, n):
        self.n, self.f, self.c, self.v, self.h, self.k = n, [], [], [], [], []

    def poner(self, nodo, normal, hueco, rigidez, pareja=None):
        """El nodo se acerca al obstáculo en la dirección de «normal»."""
        i = len(self.h)
        for a in range(3):
            if normal[a]:
                self.f.append(i); self.c.append(3 * nodo + a); self.v.append(-normal[a])
                if pareja is not None:
                    self.f.append(i); self.c.append(3 * pareja + a); self.v.append(normal[a])
        self.h.append(hueco); self.k.append(rigidez)

    def matriz(self):
        return sp.csr_matrix((self.v, (self.f, self.c)), shape=(len(self.h), 3 * self.n)), np.array(self.h), np.array(self.k)


class Pestillo:
    """El botón empuja el pestillo hacia fuera. Lo frenan el eje y las paredes del túnel, y sus dos ramas entre sí."""
    def __init__(self, s, cuerpo, x0, z0, z1):
        self.s, P, C = s, s.P, Contactos(len(s.P)); duro = s.mat['modulo'] / .5; self.destino = {}
        for n in np.unique(s.normales, axis=0):
            w = s.area_nodal((s.normales == n).all(1)); nodos = np.flatnonzero(w)
            # Desde un poco dentro: los nodos caen justo en la superficie.
            punto, rayo, _ = cuerpo.ray.intersects_location(P[nodos] - n * .02, np.tile(n, (len(nodos), 1)), multiple_hits=False)
            for q, r in zip(punto, rayo):
                i = nodos[r]; d = float((q - P[i]) @ n)
                if d <= 3:
                    self.destino[len(C.h)] = (q, n); C.poner(i, n, max(d, 0), duro * w[i])
        # Las dos ramas del pestillo, cara a cara: cada nodo de la espina con el que tiene enfrente en la lengüeta.
        suben, bajan = (s.area_nodal((s.normales == [0, k, 0]).all(1)) for k in (1, -1))
        columna = {}
        for i in np.flatnonzero((suben > 0) | (bajan > 0)):
            columna.setdefault((round(P[i, 0], 3), round(P[i, 2], 3)), []).append(i)
        pares = []
        for l in columna.values():
            l.sort(key=lambda i: P[i, 1])
            pares += [(a, b) for a, b in zip(l, l[1:]) if suben[a] > 0 and bajan[b] > 0 and bajan[a] == 0 and suben[b] == 0 and .4 < P[b, 1] - P[a, 1] < 3]
        if pares:
            a, b = np.array(pares).T; medio = (P[a] + P[b]) / 2; ancho, caras = np.zeros(len(a)), np.zeros(len(a), int)
            # El hueco de verdad, medido en la pieza y no en la malla de cálculo.
            for k in (1, -1):
                q, r, _ = s.m.ray.intersects_location(medio, np.tile([0, k, 0], (len(a), 1)), multiple_hits=False); ancho[r] += np.abs(q[:, 1] - medio[r, 1]); caras[r] += 1
            malla_ = P[b, 1] - P[a, 1]; ancho = np.where((caras == 2) & (np.abs(ancho - malla_) < 2 * s.hy), ancho, malla_)  # en los bordes un rayo puede perderse
            for x, y_, d in zip(a, b, ancho):
                C.poner(x, [0, 1, 0], d, duro * suben[x], y_)
        # Zona que toca la cabeza: el borde interior de la barra, frente al centro del botón.
        zona = s.piel & (np.abs(P[:, 0] - x0) < 1.6) & (P[:, 2] >= z0 - .01) & (P[:, 2] <= z1 + .01)
        cara = (s.normales == [0, -1, 0]).all(1) & zona[s.lados].all(1)
        if not cara.any():
            raise Peticion('La cabeza del botón no llega a tocar el pestillo: revisa la altura del asiento.')
        y = P[s.lados[cara]][:, :, 1].min(); cara &= P[s.lados].mean(1)[:, 1] < y + .6
        self.w = s.area_nodal(cara); self.c = C.matriz(); self.flexible = Flexible(s.K, 1).preparar([self.c])

    def cargar(self, fuerza):
        s, w = self.s, self.w
        F = np.zeros(3 * len(s.P)); F[1::3] = fuerza * w / w.sum()
        u, r = self.flexible.resolver(F, *self.c)
        self.total = s.K @ u; empuje = [(*self.destino[i], r[i]) for i in np.flatnonzero(r) if i in self.destino]
        res = s.tensiones(u, np.vstack([s.P[w > 0], *[q[None] for q, _, _ in empuje]]))
        return u, res, empuje, s.vm


def romper(p, salida, s, pest, lados, flexible, tirar, rotura, T, a, conf):
    """Parte la pieza que cede antes, tirando por el lado peor o por el que se pida, con los apoyos reales."""
    from rotura import Rotura, guardar_rotura
    casos = {n: tirar(n, T)[0] for n in lados}; limites = {n: T * c['seguridad'] for n, c in casos.items()}  # basta con una estimación: la rotura parte de aquí
    # Lo primero que se daña no siempre es lo que se parte: se prueban el cuerpo y el pestillo, cada uno por su peor lado.
    peores = {}
    for n, t in limites.items():
        x = tirar(n, t)[0]
        for pieza in ('cuerpo', 'pestillo'):
            if x[pieza]:
                f = t * x[pieza]['seguridad']
                if pieza not in peores or f < peores[pieza][1]:
                    peores[pieza] = (n, f)
    menor = min(f for _, f in peores.values()); pruebas = sorted(((f, k, n) for k, (n, f) in peores.items() if f < 1.8 * menor), key=lambda x: x[1]); mejor = None  # el cuerpo primero: suele ser el que se parte
    for limite, debil, lado in pruebas:
        x = lados[lado]
        if debil == 'pestillo':
            q, (G, h, k) = pest.s, pest.c; empuja = 1 - np.cos(a); F = np.zeros(3 * len(q.P)); F[1::3] = empuja * pest.w / pest.w.sum()
            _, reac = pest.flexible.resolver(F * limite, G, h, k); cargado = pest.w > 0; paredes = [i for i in np.flatnonzero(reac) if i in pest.destino]
        else:
            q, (G, h, k) = s, x['c']; F = x['unidad'].copy(); piel = np.flatnonzero(s.piel); cerca = cKDTree(s.P[piel])
            if lado == 'abertura':
                for punto, n, fuerza in pest.cargar(limite * (1 - np.cos(a)))[2]:
                    F[3 * piel[cerca.query(punto)[1]] + np.arange(3)] += fuerza * n / limite
            _, reac = flexible.resolver(F * limite, G, h, k); cargado = np.zeros(len(q.P), bool); cargado[x['filo']] = True; paredes = [i for i in np.flatnonzero(reac) if i < x['asientos']]
        sujeto = np.zeros(len(q.P), bool); sujeto[np.unique(G[paredes].indices // 3)] = True; toca = np.unique(G[np.flatnonzero(reac)].indices // 3); cargado = cargado & ~sujeto
        r = Rotura(q, F, contactos=(G, h, k), activos=reac > 0, protegido=q.P[np.unique(np.concatenate([np.flatnonzero(cargado), toca]))])
        historia, g, parte, pico = r.correr(limite, sujeto, cargado, tope=mejor and mejor[0])
        if mejor is None or pico < mejor[0]:
            mejor = (pico, debil, lado, r, historia, g, parte, sujeto, cargado)
    pico, debil, lado, r, historia, g, parte, sujeto, cargado = mejor
    d = np.array(LADOS[lado]); hacia = np.array([-d[0] * (1 - np.cos(a)), -d[1] * (1 - np.cos(a)), np.sin(a)]) if debil == 'cuerpo' else np.array([0, 1., 0])
    info = guardar_rotura(salida, r, historia, g, parte, pico, sujeto, cargado, hacia / np.linalg.norm(hacia)); fs = pico / T
    return {'veredicto': 'aguanta' if fs >= 2 else 'justo' if fs >= 1 else 'falla', 'seguridad': round(fs, 2), 'rotura': info, 'pieza': conf[debil], 'lado': lado, 'centro': lados[lado]['centro'].round(3).tolist(), 'casos': [], 'limite_kg': round(pico / 9.81, 1)}


def escribir_rampa(p, salida, s, pest, mp, lados, tirar, rotura, T, casos):
    """Guarda cómo se deforma y se carga el seguro desde cero hasta pasado el límite, para recorrerlo en el visor.

    rampa.bin: vértices (float32), triángulos (uint32) y, por lado y nivel, desplazamiento y tensión en int16."""
    cv, ct = s.superficie(); sp2 = pest.s if pest else None
    pv, pt = sp2.superficie() if sp2 else (np.asarray(mp.vertices), np.asarray(mp.faces))
    trozos = [np.vstack([cv, pv]).astype('<f4').tobytes(), np.vstack([ct, pt + len(cv)]).astype('<u4').tobytes()]
    for nombre in lados:
        c = tirar(nombre, T)[0]; limite = rotura(nombre, c['seguridad']); niveles = []
        for f in (.03, .2, .45, .7, 1, 1.25):
            x, U, vm, up, vp = tirar(nombre, limite * f)
            campo = np.vstack([s.muestra(U, vm), sp2.muestra(up, vp) if up is not None else np.zeros((len(pv), 4))])
            escala = [float(np.abs(campo[:, :3]).max() or 1) / 32000, float(campo[:, 3].max() or 1) / 32000]
            trozos.append(np.c_[campo[:, :3] / escala[0], campo[:, 3] / escala[1]].round().astype('<i2').tobytes())
            niveles.append({'newtons': round(limite * f, 2), 'escala': escala, 'seguridad': x['seguridad'], 'cuerpo': x['cuerpo']['tension'], 'pestillo': x['pestillo']['tension'] if x['pestillo'] else None, 'debil': x['debil']})
        casos.append({**c, 'debil': niveles[4]['debil'], 'limite_kg': round(limite / 9.81, 1), 'niveles': niveles})
    (Path(salida) / 'rampa.bin').write_bytes(b''.join(trozos))
    (Path(salida) / 'rampa.json').write_text(json.dumps({'vertices': len(cv) + len(pv), 'triangulos': len(ct) + len(pt), 'cuerpo': len(cv)}))


def ensayo(p, salida):
    inicio = time.time()
    base = str(p.get('montaje', '')).strip('/'); f = (RAIZ / base / 'montaje.json').resolve()
    if RAIZ not in f.parents or not f.is_file():
        raise Peticion(f'«{base}» no tiene montaje.json.')
    datos = json.loads(f.read_text()); conf = datos.get('anclaje')
    if not conf:
        raise Peticion('Ese montaje no es un seguro de correa: a su montaje.json le falta «anclaje».')
    elegir = lambda k, grupo, d: DATOS[grupo].get(p.get(k, d)) or _no(k, grupo)

    def _no(k, grupo):
        raise Peticion(f'{k}: usa {", ".join(DATOS[grupo])}.')
    boton, correa, sit = elegir('boton', 'botones', 'fender'), elegir('correa', 'correas', 'cuero'), elegir('situacion', 'situaciones', 'salto')
    cabeza = valor(p, 'cabeza', boton['cabeza'], 9, 25, 'Diámetro de la cabeza'); cuello = valor(p, 'cuello', boton['cuello'], 4, 14, 'Diámetro del cuello')
    libre = valor(p, 'hueco', boton['hueco'], 2, 20, 'Hueco bajo la cabeza'); grosor = valor(p, 'grosor', correa['grosor'], 1, 10, 'Grosor de la correa')
    peso = valor(p, 'peso', 4.5, .5, 15, 'Peso del instrumento'); factor = valor(p, 'factor', sit['factor'], .1, 20, 'Factor de golpe'); angulo = valor(p, 'angulo', sit['angulo'], 1, 90, 'Ángulo de la correa')
    mat = material(p.get('material', 'PLA'), p.get('propiedades'))
    if p.get('precision', 'normal') not in OBJETIVO:
        raise Peticion(f'Precisión no válida; usa {", ".join(OBJETIVO)}.')
    R, rc, asiento, avisos = cabeza / 2, cuello / 2, float(conf['asiento']), []

    piezas = {}
    for q in datos['piezas']:
        m = malla(f"{base}/{q['archivo']}"); m.apply_transform(mover(numeros(q.get('posicion', [0, 0, 0]), 3, 'Posición')) @ giro(numeros(q.get('giro', [0, 0, 0]), 3, 'Giro'))); piezas[q['id']] = m
    mc, mp = piezas[conf['cuerpo']], piezas[conf['pestillo']]

    # --- ¿Cabe? Se mide en la propia pieza.
    medio = asiento / 2
    ancho = lambda y, z: min(abs(float(q[0])) for q in mc.ray.intersects_location([[0, y, z]] * 2, [[1, 0, 0], [-1, 0, 0]], multiple_hits=False)[0])
    ranura = 2 * ancho(6, medio); paso = 2 * ancho(0, asiento + .3)
    barra = mp.section([0, 0, 1], [0, 0, max(asiento + .5, mp.bounds[0, 2] + .2)]).discrete
    borde = min(float(l[np.abs(l[:, 0]) < 3][:, 1].min()) for l in barra if (np.abs(l[:, 0]) < 3).any())
    sobra = libre - grosor - asiento
    encaje = {'ranura': round(ranura, 2), 'cuello': cuello, 'holgura_cuello': round(ranura - cuello, 2), 'paso_cabeza': round(paso, 2), 'cabeza': cabeza, 'apoyo': round((cabeza - ranura) / 2, 2),
              'hueco': libre, 'correa': grosor, 'asiento': asiento, 'sobra': round(sobra, 2)}
    motivo = None
    if ranura <= cuello:
        motivo = f'El cuello del botón ({es(cuello)} mm) no entra en la ranura ({es(ranura)} mm).'
    elif cabeza > paso:
        motivo = f'La cabeza ({es(cabeza)} mm) choca con el nervio: hay sitio para {es(paso)} mm.'
    elif cabeza <= ranura + .6:
        motivo = f'La cabeza ({es(cabeza)} mm) se cuela por la ranura ({es(ranura)} mm).'
    elif -sobra >= .9 * grosor:
        motivo = f'No cabe bajo la cabeza: faltan {es(-sobra)} mm con la correa puesta.'
    elif sobra < 0:
        # Área de la cara inferior que aplasta la correa.
        area = float(mc.area_faces[(mc.face_normals[:, 2] < -.99) & (mc.triangles_center[:, 2] < .01)].sum()); aprieta = DATOS['cuero_compresion'] / grosor * -sobra * area
        if aprieta > 200:
            motivo = f'Faltan {es(-sobra)} mm bajo la cabeza: habría que aplastar la correa con unos {aprieta / 9.81:.0f} kg, así que no entra a mano.'
    T = peso * 9.81 * factor; a = np.radians(angulo)
    comun = {'tipo': 'anclaje', 'material': mat, 'encaje': encaje, 'boton': {'cabeza': cabeza, 'cuello': cuello, 'hueco': libre}, 'grosor': grosor, 'angulo': angulo, 'peso': peso, 'factor': factor, 'tension_correa': round(T, 1)}
    if motivo:
        guardar(salida, {**comun, 'veredicto': 'nocabe', 'motivo': motivo, 'casos': [], 'avisos': [], 'seguridad': 0, 'segundos': round(time.time() - inicio, 1)}); return
    if sobra < 0:
        avisos.append(f'Hay que aplastar la correa {es(-sobra)} mm para meter el seguro: entrará con esfuerzo.')

    N = {'rapida': 4000, 'normal': 6500, 'fina': 12000}[p.get('precision', 'normal')] if p.get('rotura') else OBJETIVO[p.get('precision', 'normal')]
    s = Solido(mc, N, mat).montar(); P = s.P; duro = mat['modulo'] / .5
    arriba, abajo = s.area_nodal((s.normales == [0, 0, 1]).all(1)), s.area_nodal((s.normales == [0, 0, -1]).all(1) & (P[s.lados][:, :, 2].max(1) < .01))
    paredes = s.area_nodal(np.abs(s.normales[:, 2]) < .5); suelo = P[:, 2] < .01
    # El cuero es muy blando comparado con el plástico: basta un apoyo cada milímetro y medio.
    base_ = np.flatnonzero(abajo); _, celda = np.unique(np.round(P[base_, :2] / 1.5), axis=0, return_inverse=True); celda = celda.ravel()
    cojin = [(base_[celda == c][0], abajo[base_[celda == c]].sum()) for c in range(celda.max() + 1)]
    lados = {}
    for nombre in (['fondo', 'abertura', 'izquierda', 'derecha'] if p.get('lado') is None else [p['lado']]):
        if nombre not in LADOS:
            raise Peticion(f'Lado no válido; usa {", ".join(LADOS)}.')
        d = np.array(LADOS[nombre])
        # El empuje arrima el seguro al cuello; por la abertura, hasta que la cabeza topa con el pestillo.
        centro = np.array([0., borde - R]) if nombre == 'abertura' else d * (ranura - cuello) / 2 if nombre != 'fondo' else np.array([0., 0.])
        C = Contactos(len(P)); r = np.linalg.norm(P[:, :2] - centro, axis=1)
        for i in np.flatnonzero((arriba > 0) & (r <= R) & (P[:, 2] <= asiento + .05)):
            C.poner(i, [0, 0, 1], max(asiento - P[i, 2], 0), duro * arriba[i])
        asientos = len(C.h)
        for i, area in cojin:
            C.poner(i, [0, 0, -1], sobra, DATOS['cuero_compresion'] / grosor * area)
        apoyos = len(C.h)
        if nombre != 'abertura':
            for i in np.flatnonzero((paredes > 0) & (r < rc + 1.2) & (P[:, 2] <= asiento + .01)):
                n = (centro - P[i, :2]) / r[i]; C.poner(i, [n[0], n[1], 0], max(r[i] - rc, 0), duro * paredes[i])
        # Borde donde dobla la correa: lo más saliente del seguro en esa dirección, repartido a lo ancho.
        q = np.flatnonzero(suelo & s.piel); lejos, traves = P[q, :2] @ d, P[q, :2] @ np.array([-d[1], d[0]])
        paso_ = s.hy if d[0] else s.hx; franja = np.round(traves / paso_).astype(int); filo = []
        for b in np.unique(franja):
            j = q[franja == b][np.argmax(lejos[franja == b])]
            if P[j, :2] @ d > lejos.max() - 4 and abs(b * paso_) <= DATOS['ancho_correa'] / 2:
                filo.append(j)
        filo = np.array(filo); t = P[filo, :2] @ np.array([-d[1], d[0]]) - centro @ np.array([-d[1], d[0]])
        # La correa tira en línea con el cuello: el reparto no hace girar el seguro a su alrededor.
        w = np.clip(1 - t * t.sum() / max((t * t).sum(), 1e-9), .05, None)
        for _ in range(30):
            w = np.clip(w - .5 * t * (w @ t) / (t * t).sum(), .02, None)
        w /= w.sum(); unidad = np.zeros(3 * len(P))  # fuerza en el borde por cada newton de correa
        unidad[3 * filo + 2] = np.sin(a) * w; unidad[3 * filo] = -d[0] * (1 - np.cos(a)) * w; unidad[3 * filo + 1] = -d[1] * (1 - np.cos(a)) * w
        lados[nombre] = {'centro': centro, 'filo': filo, 'unidad': unidad, 'c': C.matriz(), 'asientos': asientos, 'apoyos': apoyos}
    flexible = Flexible(s.K).preparar([x['c'] for x in lados.values()])
    # Lo que rodea al pestillo: el cuerpo y también el tapón, que no lo deja levantarse.
    entorno = trimesh.util.concatenate([m for k, m in piezas.items() if k != conf['pestillo']])
    pest, piel = None, np.flatnonzero(s.piel); cerca = cKDTree(P[piel])
    if 'abertura' in lados:
        pest = Pestillo(Solido(mp, 5000 if p.get('rotura') else max(12000, N * .6), mat).montar(), entorno, 0, max(asiento, mp.bounds[0, 2]), min(asiento + DATOS['grosor_cabeza'], mp.bounds[1, 2]))

    # Las tensiones las da CalculiX con las fuerzas de contacto de este cálculo. Se hace una vez por lado, y de ahí sale
    # cuánto se corrige la tensión de la malla de cubos cuando después cambia la fuerza.
    factores, campos, motor, sueltas = {}, {}, {'nombre': 'Motor propio'}, {}
    if not p.get('rotura') and p.get('motor', 'calculix') == 'calculix' and ccx.version():
        try:
            n = {'rapida': 10, 'normal': 14, 'fina': 20}[p.get('precision', 'normal')]; sueltas = {'cuerpo': tetra.Suelta(mc, mat, n, os.environ.get('MALLAS')), **({'pestillo': tetra.Suelta(mp, mat, n, os.environ.get('MALLAS'))} if pest else {})}; motor = {'nombre': 'CalculiX', 'version': ccx.version(), 'contacto': 'motor propio', 'tetraedros': sum(len(x.T) for x in sueltas.values())}
        except Exception as e:
            print('CalculiX no ha podido:', repr(e), flush=True); sueltas = {}; avisos.append(f'CalculiX no ha podido con esta pieza ({e}): las tensiones son del motor propio, que en esquinas vivas se queda corto.')

    def con_calculix(nombre, pieza, q, total, res):
        if not sueltas:
            return res
        if (nombre, pieza) not in factores:
            f = total.reshape(-1, 3); k = np.flatnonzero(np.abs(f).max(1) > 1e-7 * np.abs(f).max()); r, S = sueltas[pieza].cargar(q.P[k], f[k], 2, q.lejos, q.radio)
            factores[nombre, pieza] = {c: r[c] / res[c] if res[c] > 1e-3 else 1. for c in ('tension', 'tension_capas', 'deformacion')}; factores[nombre, pieza]['punto'] = r['punto_critico']; campos[nombre, pieza] = (sueltas[pieza], S, T)
        k = factores[nombre, pieza]; r = {**res, **{c: round(res[c] * k[c], 3) for c in ('tension', 'tension_capas', 'deformacion')}, 'punto_critico': k['punto']}
        a_, b_ = mat['resistencia'] / max(r['tension'], 1e-9), mat['entre_capas'] / max(r['tension_capas'], 1e-9) if mat.get('capas', True) else 999
        return {**r, 'seguridad': round(min(a_, b_, 999), 3), 'seguridad_material': round(min(a_, 999), 2), 'seguridad_capas': round(min(b_, 999), 2), 'limite': 'capas' if b_ < a_ else 'material'}

    def tirar(nombre, T):
        """Estado del seguro con la correa a T newtons por ese lado."""
        x = lados[nombre]; F = T * x['unidad']; rp = up = vp = None; G, h, k = x['c']; n1, n2 = x['asientos'], x['apoyos']
        if nombre == 'abertura':
            up, rp, empuje, vp = pest.cargar(T * (1 - np.cos(a)))
            rp = con_calculix(nombre, 'pestillo', pest.s, pest.total, rp); vp = vp * factores.get((nombre, 'pestillo'), {}).get('tension', 1)
            for punto, n, fuerza in empuje:
                F[3 * piel[cerca.query(punto)[1]] + np.arange(3)] += fuerza * n
        U, reac = flexible.resolver(F, G, h, k)
        nodo = lambda filas: np.unique(G[filas].indices // 3); toca = np.flatnonzero(reac[:n1])
        res = s.tensiones(U, P[np.unique(np.concatenate([x['filo'], nodo(np.flatnonzero(reac))]))]); res = con_calculix(nombre, 'cuerpo', s, s.K @ U, res); s.vm = s.vm * factores.get((nombre, 'cuerpo'), {}).get('tension', 1); u = U.reshape(-1, 3)
        izq, dch = [u[np.argmin(np.linalg.norm(P - np.array([z, 15., medio]), axis=1)), 0] for z in (-ranura / 2 - .5, ranura / 2 + .5)]
        fs = min(res['seguridad'], rp['seguridad'] if rp else 999)
        return {'lado': nombre, 'seguridad': round(fs, 2), 'debil': 'pestillo' if rp and rp['seguridad'] < res['seguridad'] else 'cuerpo', 'cuerpo': res, 'pestillo': rp, 'centro': x['centro'].round(3).tolist(),
                'hacia_fuera': round(T * np.sin(a), 1), 'hacia_cuello': round(T * (1 - np.cos(a)), 1), 'cabeza': round(float(reac[:n1].sum()), 1), 'madera': round(float(reac[n1:n2].sum()), 1),
                'area_apoyo': round(float(arriba[nodo(toca)].sum()), 2) if len(toca) else 0, 'se_abre': round(float(dch - izq), 3), 'tension': max(res['tension'], rp['tension'] if rp else 0)}, U, s.vm, up, vp

    def rotura(nombre, fs):
        """Tensión de la correa a la que se llega al límite. No es proporcional: los apoyos cambian con la fuerza."""
        bajo, alto = None, None; t = T * fs
        for _ in range(5):
            f = tirar(nombre, t)[0]['seguridad']
            if abs(f - 1) < .02:
                break
            bajo, alto = (t, alto) if f > 1 else (bajo, t)
            t2 = t * f; t = (bajo + alto) / 2 if bajo and alto and not bajo < t2 < alto else t2
        return t

    casos = []
    if p.get('rotura'):
        return guardar(salida, {**comun, **romper(p, salida, s, pest, lados, flexible, tirar, rotura, T, a, conf), 'encaje': encaje, 'avisos': avisos, 'segundos': round(time.time() - inicio, 1)})
    if p.get('rampa'):
        escribir_rampa(p, salida, s, pest, mp, lados, tirar, rotura, T, casos)
    else:
        for nombre in lados:
            c, U, _, up, _ = tirar(nombre, T); c['limite_kg'] = round(rotura(nombre, c['seguridad']) / 9.81, 1)
            c2, U, _, up, _ = tirar(nombre, T)  # deja las tensiones de esta fuerza para dibujarlas
            for q, k in ((s, 'cuerpo'), (pest.s if pest else None, 'pestillo')):
                if (nombre, k) in campos:
                    t, S, _ = campos[nombre, k]; x, = t.llevar(q.P, S); q.vm, q.sz = ccx.von_mises(x), x[:, 2]
            campo_p = pest.s.campo(up) if up is not None else np.c_[mp.triangles.reshape(-1, 3), np.zeros((len(mp.faces) * 3, 4))].astype('<f4')
            np.concatenate([s.campo(U), campo_p]).tofile(Path(salida) / f'{nombre}.bin'); casos.append(c)
            s.exportar(Path(salida) / f'{nombre}.npz', U)
            if up is not None:
                pest.s.exportar(Path(salida) / f'{nombre}-pestillo.npz', up)
    peor = min(casos, key=lambda c: c['seguridad']); fs = peor['seguridad']
    if max(max(c['cuerpo']['deformacion'], c['pestillo']['deformacion'] if c['pestillo'] else 0) for c in casos) > mat['deformacion_max']:
        avisos.append(f"En el peor caso se estira más de lo que admite el {mat['nombre']} ({es(mat['deformacion_max'])} %).")
    guardar(salida, {**comun, **({'rampa': json.loads((Path(salida) / 'rampa.json').read_text())} if p.get('rampa') else {}), 'veredicto': 'aguanta' if fs >= 2 else 'justo' if fs >= 1 else 'falla', 'seguridad': fs, 'peor': casos.index(peor), 'casos': casos, 'motor': motor,
                     'limite_kg': min(c['limite_kg'] for c in casos), 'gramos': round((mc.volume + mp.volume + sum(piezas[k].volume for k in piezas if k not in (conf['cuerpo'], conf['pestillo']))) * 1.24 / 1000, 1), 'avisos': avisos, 'elementos': len(s.e), 'segundos': round(time.time() - inicio, 1)})

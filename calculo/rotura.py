"""Rotura progresiva: cómo nace y avanza la grieta, y qué trozos se sueltan.

Campo de fase (phase-field) sobre la malla de hexaedros. El daño d va de 0 (sano) a 1 (roto) y sigue
    d − l²·Δd = (1 − d)·H,   H = máximo histórico de ζ·⟨D − 1⟩
donde D es un criterio de resistencia, como en Miehe et al. (2015): tracción principal frente a la resistencia del
material y, aparte, tracción y cortante entre capas frente a la adhesión entre capas, que en impresión 3D es menor.
El avance se controla por la grieta y no por la fuerza, así que también se ve la caída después del máximo.
Referencias: Miehe, Schänzel y Ulmer, CMAME 294 (2015); Lampron et al., Eng. Fract. Mech. (2023), con PLA impreso.
"""
import json
from pathlib import Path
import numpy as np
import scipy.sparse as sp
import trimesh
from pypardiso import PyPardisoSolver
from scipy.sparse.csgraph import breadth_first_order, connected_components, maximum_flow
from comun import Peticion

ROTO = .9
RESIDUO = 1e-5
AVANCE = 1.3  # cuánto se pasa el frente en cada paso; menor es más fino y más lento
GAUSS = np.array([[a, b, c] for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]) / np.sqrt(3)
SIGNO = np.array([[a, b, c] for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)], float)


class Ensamblador:
    """Suma matrices de elemento siempre en el mismo patrón: rehacer la matriz en cada paso sale barato."""
    def __init__(self, gdl, n):
        m = gdl.shape[1]; f, c = np.repeat(gdl, m, 1).ravel(), np.tile(gdl, (1, m)).ravel()
        clave = f.astype(np.int64) * n + c; unicas, self.donde = np.unique(clave, return_inverse=True)
        self.n, self.filas, self.cols = n, unicas // n, unicas % n
        self.ptr = np.searchsorted(self.filas, np.arange(n + 1)); self.diag = np.flatnonzero(self.filas == self.cols); self.nodo_diag = self.filas[self.diag]

    def __call__(self, valores, diagonal=None):
        d = np.bincount(self.donde, valores.ravel(), len(self.cols))
        if diagonal is not None:
            d[self.diag] += diagonal[self.nodo_diag]
        return sp.csr_matrix((d, self.cols, self.ptr), shape=(self.n,) * 2)


def matrices(s):
    """Rigidez por elemento, deformación en los puntos de Gauss y matrices escalares del daño, por altura de capa."""
    r = {}
    for h in np.unique(s.H):
        L = np.array([s.hx, s.hy, h]); B, N, g = [], [], []
        for p in GAUSS:
            n1 = np.array([SIGNO[:, i] * np.prod(np.delete(1 + SIGNO * p, i, 1), 1) / (4 * L[i]) for i in range(3)])
            b = np.zeros((6, 24))
            for i in range(3):
                j = (i + 1) % 3; b[i, i::3] = n1[i]; b[i + 3, i::3] = n1[j]; b[i + 3, j::3] = n1[i]
            B.append(b); N.append(np.prod(1 + SIGNO * p, 1) / 8); g.append(n1)
        B, N, g = np.array(B), np.array(N), np.array(g); peso = np.prod(L) / 8
        r[h] = {'k': np.einsum('qji,jk,qkl->il', B, s.D, B) * peso, 'B': B, 'N': N, 'M': np.einsum('qi,qj->qij', N, N) * peso, 'L': np.einsum('qki,qkj->ij', g, g) * peso, 'f': N * peso}
    return r


class Rotura:
    def __init__(self, s, fuerza, fijos=None, contactos=None, activos=None, protegido=None, longitud=None):
        """fuerza: vector para una carga de 1. contactos: (G, hueco, rigidez), como en anclaje.py. protegido: puntos junto a los que no se deja romper."""
        self.s, self.F, n = s, fuerza, len(s.P); self.mz = matrices(s); self.grupos = [(h, np.flatnonzero(s.H == h)) for h in self.mz]
        self.K0 = np.empty((len(s.ix), 24, 24))
        for h, q in self.grupos:
            self.K0[q] = self.mz[h]['k']
        self.vivo = np.bincount(s.ix.ravel(), minlength=n) > 0
        self.ensK, self.ensD = Ensamblador(s.gdl, 3 * n), Ensamblador(s.ix, n)
        rigido = 1e3 * np.abs(self.K0).max(); self.muelle = np.zeros(3 * n)
        if fijos is not None:
            self.muelle[np.repeat(fijos, 3)] = rigido
        else:
            self.muelle += 15 / (3 * n)
        self.sin_uso = np.flatnonzero(~self.vivo)
        self.c, self.activo = contactos, activos
        m = s.mat; self.sx, self.sz, self.paso = m['resistencia'], m['entre_capas'], max(s.hx, s.hy, s.H.max())
        # El ancho l de la zona dañada lo pone la malla y ζ se ajusta para que abrir la grieta cueste la energía medida, Gc.
        # Calibrado con la placa con grieta de borde: Gc·E / (l·σ²) = 0,94 + 0,80/ζ. Con ζ ≥ 0,27 la resistencia no cambia.
        propia = m['tenacidad'] * m['modulo'] / m['resistencia'] ** 2; self.l = longitud or max(1.6 * self.paso, propia / 3.6)
        self.zeta = float(np.clip(.8 / max(propia / self.l - .94, .2), .3, 4)); self.gruesa = propia / self.l < 1.1
        self.d, self.H = np.zeros(n), np.zeros((len(s.ix), 8)); self.centros = s.P[s.ix].mean(1)
        self.puede = np.ones(len(s.ix), bool)
        if protegido is not None and len(protegido):
            from scipy.spatial import cKDTree
            self.puede = cKDTree(protegido).query(self.centros)[0] > 1.6 * self.paso
            if self.puede.mean() < .15:
                self.puede[:] = True
        # Vecinos que comparten cara, para saber qué sigue unido.
        caras = np.sort(np.vstack([s.ix[:, q] for q in ([0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 4, 5], [2, 3, 6, 7], [0, 2, 4, 6], [1, 3, 5, 7])]), 1)
        orden = np.lexsort(caras.T); a = caras[orden]; igual = np.flatnonzero((a[1:] == a[:-1]).all(1)); e = np.tile(np.arange(len(s.ix)), 6)[orden]
        self.pares = np.c_[e[igual], e[igual + 1]]
        self.entre_capas = np.zeros(len(s.ix), bool)
        self.pk, self.pd = PyPardisoSolver(), PyPardisoSolver()

    def daño_elemento(self):
        return self.d[self.s.ix].mean(1)

    def resolver(self):
        """Respuesta con el daño actual: u = T·u1 + u0. El término fijo sale de los huecos que ya se han cerrado."""
        g = np.maximum(1 - self.daño_elemento(), 0) ** 2 + RESIDUO; K = self.ensK(self.K0 * g[:, None, None], self.muelle)
        B = np.zeros((len(self.F), 2), order='F'); B[:, 0] = self.F
        if self.c is not None:
            G, h, k = self.c; Ga = G[self.activo]; ka = k[self.activo]; K = (K + Ga.T @ sp.diags(ka) @ Ga).tocsr(); B[:, 1] = -(Ga.T @ (ka * h[self.activo]))
        if len(self.sin_uso):
            x = np.zeros(K.shape[0]); x[(self.sin_uso[:, None] * 3 + np.arange(3)).ravel()] = 1; K = (K + sp.diags(x)).tocsr()
        K.sort_indices(); X = self.pk.solve(K, B); return X.reshape(-1, 2).T

    def criterio(self, u1, u0, T):
        """D en cada punto de Gauss, con las tensiones que tendría el material sano. Vale 1 al llegar a la resistencia."""
        D, capas = np.zeros((len(self.s.ix), 8)), np.zeros((len(self.s.ix), 8), bool); u = T * u1 + u0
        for h, q in self.grupos:
            t = np.einsum('qij,ej->eqi', self.mz[h]['B'], u[self.s.gdl[q]]) @ self.s.D
            # Tensión principal mayor, por la fórmula cerrada.
            a, b_, c, xy, yz, zx = np.moveaxis(t, -1, 0); m = (a + b_ + c) / 3; a, b_, c = a - m, b_ - m, c - m
            j2 = (a * a + b_ * b_ + c * c) / 2 + xy * xy + yz * yz + zx * zx; j3 = a * (b_ * c - yz * yz) - xy * (xy * c - yz * zx) + zx * (xy * yz - b_ * zx)
            raiz = np.sqrt(np.maximum(j2, 1e-30) / 3); angulo = np.arccos(np.clip(j3 / (2 * raiz ** 3), -1, 1)) / 3
            principal = np.maximum(m + 2 * raiz * np.cos(angulo), 0) / self.sx
            e = self.s.eje; normal, (i, j) = t[..., e], ((3, 5), (3, 4), (4, 5))[e]  # tracción y cortantes en el plano de las capas
            z = np.where(normal > 0, np.sqrt(normal ** 2 + (t[..., i] ** 2 + t[..., j] ** 2) * .75) / self.sz, 0) if self.s.mat.get('capas', True) else np.zeros_like(normal)
            D[q] = np.maximum(principal, z) ** 2; capas[q] = z > principal
        return D, capas

    def dañar(self, D, capas):
        nuevo = self.zeta * np.maximum(D - 1, 0) * self.puede[:, None]; crece = nuevo.max(1) > self.H.max(1); self.entre_capas[crece] = capas[crece].mean(1) > .5
        self.H = np.maximum(self.H, nuevo); M, b = np.empty((len(self.s.ix), 8, 8)), np.zeros(len(self.d))
        for h, q in self.grupos:
            z = self.mz[h]; M[q] = np.einsum('eq,qij->eij', 1 + self.H[q], z['M']) + self.l ** 2 * z['L']; np.add.at(b, self.s.ix[q], self.H[q] @ z['f'])
        A = self.ensD(M)
        if len(self.sin_uso):
            x = np.zeros(len(self.d)); x[self.sin_uso] = 1; A = (A + sp.diags(x)).tocsr(); A.sort_indices()
        self.d = np.maximum(self.d, np.clip(self.pd.solve(A, b), 0, 1))

    def trozos(self, limite=ROTO):
        sano = (self.daño_elemento() < limite) | ~self.puede; p = self.pares[sano[self.pares].all(1)]; n = len(sano)
        _, g = connected_components(sp.coo_matrix((np.ones(len(p)), p.T), shape=(n, n)), directed=False); g[~sano] = -1
        return g

    def partida(self, g):
        """Hay al menos dos trozos de tamaño apreciable."""
        return (np.bincount(g[g >= 0], minlength=1) > .012 * len(g)).sum() > 1

    def cortar(self, es, ec):
        """Separa lo sujeto de lo cargado por donde queda menos material sano (corte mínimo de un grafo)."""
        n = len(self.s.ix); sano = (1 - self.daño_elemento()) ** 2; a, b = self.pares.T
        cap = np.maximum(1, (np.minimum(sano[a], sano[b]) ** 2 * 2000)).astype(np.int32); mucho = 10 ** 8; ec = np.setdiff1d(ec, es)
        f = np.r_[a, b, np.full(len(ec), n), es]; c = np.r_[b, a, ec, np.full(len(es), n + 1)]; v = np.r_[cap, cap, np.full(len(ec) + len(es), mucho)].astype(np.int32)
        G = sp.csr_matrix((v, (f, c)), shape=(n + 2,) * 2); flujo = maximum_flow(G, n, n + 1).flow
        resto = G - flujo; resto.data[resto.data < 0] = 0; resto.eliminate_zeros(); lado = np.zeros(n + 2, bool); lado[breadth_first_order(resto, n, return_predecessors=False)] = True
        return np.where(lado[:n], 1, 0)

    def correr(self, T0, sujeto, cargado, pasos=160, tope=None):
        """Avanza hasta que lo cargado se separa de lo sujeto. Ambos son máscaras de nodos."""
        s, historia, pico = self.s, [], 0.; T = T0; minimo = max(4, int(.0006 * len(s.ix)))
        en = lambda nodos: np.flatnonzero(nodos[s.ix].any(1)); es, ec = en(sujeto), en(cargado); roto = False
        for paso in range(pasos):
            u1, u0 = self.resolver(); q = np.flatnonzero((self.daño_elemento() < ROTO) & self.puede); umbral = 1 + self.H[q].max(1) / self.zeta
            if len(q) < minimo:
                break
            # Fuerza con la que el frente avanza un poco: unos pocos elementos superan lo que ya habían soportado.
            def exceso(t):
                return np.partition(self.criterio(u1, u0, t)[0][q].max(1) / umbral, -minimo)[-minimo]
            previa = T if historia else None
            if not np.any(u0):
                T = 1 / np.sqrt(max(exceso(1.), 1e-30))
            else:
                # Con los apoyos dados, la tensión es lineal en la fuerza: unas pocas correcciones bastan.
                T = max(T, 1e-6)
                for _ in range(6):
                    f = exceso(T)
                    if abs(f - 1) < .03:
                        break
                    T *= np.clip(f ** -.6, .5, 2)
                if previa:
                    T = max(T, .85 * previa)  # al bajar la fuerza los apoyos se abren poco a poco, no de golpe
            if self.c is not None:
                G, h, k = self.c; nuevo = h + G @ (T * u1 + u0) < 0; cambian = (nuevo != self.activo).sum(); self.activo = nuevo
                if cambian > .08 * max(nuevo.sum(), 25) and getattr(self, 'vueltas', 0) < 4:
                    self.vueltas = getattr(self, 'vueltas', 0) + 1; continue
                self.vueltas = 0
            pico = max(pico, T); D, capas = self.criterio(u1, u0, T * AVANCE); self.dañar(D, capas); g = self.trozos()
            historia.append({'mm': float(self.F @ (T * u1 + u0)), 'roto': float((self.daño_elemento() >= ROTO).mean()), 'T': float(T), 'u': T * u1 + u0, 'd': self.d.copy(), 'D': D})
            if tope and pico > 1.02 * tope:
                break  # ya aguanta más que la otra pieza: no hace falta seguir
            if self.c is not None and self.partida(g):
                roto = True; break
            unidos = np.intersect1d(g[es][g[es] >= 0], g[ec][g[ec] >= 0])
            if not len(unidos):
                roto = True; break
            if T < .08 * pico:
                roto = True; break
        if roto:
            # Al final puede quedar un hilo, o una bisagra en el lado comprimido, que ya no aguanta nada.
            junto = lambda g: len(np.intersect1d(g[es][g[es] >= 0], g[ec][g[ec] >= 0]))
            limite = ROTO; g = self.trozos()
            if self.c is not None:
                # Con apoyos de contacto no hay un lado sujeto y otro suelto: vale cualquier trozo que quede aparte.
                for limite in (.9, .8, .7, .6, .5, .4):
                    g = self.trozos(limite)
                    if self.partida(g):
                        break
                else:
                    g = self.cortar(es, ec)
            elif junto(g) or not (g[es] >= 0).any() or not (g[ec] >= 0).any():
                limite = .5; g = self.cortar(es, ec)
            self.limite = limite
        if not historia:
            raise Peticion('No se ha podido simular la rotura con esta carga.')
        return historia, g, roto, pico


def lugar(p, caja):
    """Dice en palabras en qué parte de la pieza está un punto."""
    f = (np.asarray(p) - caja[0]) / np.maximum(caja[1] - caja[0], 1e-9); e = caja[1] - caja[0]; t = []
    for i, (menos, mas) in enumerate((('a la izquierda', 'a la derecha'), ('delante', 'detrás'), ('abajo', 'arriba'))):
        if e[i] > .25 * e.max() and abs(f[i] - .5) > .17:
            t.append(menos if f[i] < .5 else mas)
    return ' y '.join(t) or 'por el centro'


def guardar_rotura(salida, r, historia, g, roto, pico, sujeto, cargado, direccion):
    """Convierte la simulación en trozos con superficie propia y fotogramas para el visor.

    rotura.bin: vértices (float32 ×3), triángulos (uint32 ×3), trozo de cada vértice (uint8, relleno a 4) y, por
    fotograma, desplazamiento, daño y tensión en int16 (5 por vértice)."""
    from scipy.spatial import cKDTree
    s, P = r.s, r.s.P; g = g.copy(); total = len(g); ids, cuantos = np.unique(g[g >= 0], return_counts=True)
    buenos = ids[cuantos >= max(6, .004 * total)] if roto else ids[[np.argmax(cuantos)]]
    if not len(buenos):
        buenos = ids[[np.argmax(cuantos)]]
    grande = dict(zip(ids, cuantos)); buenos = sorted(buenos, key=lambda i: -grande[i])[:12]; nuevo = np.full(total, -1)
    for k, i in enumerate(buenos):
        nuevo[g == i] = k
    vivo = nuevo >= 0; nuevo[~vivo] = nuevo[vivo][cKDTree(r.centros[vivo]).query(r.centros[~vivo])[1]] if (~vivo).any() else 0
    # Cada elemento roto va al trozo más cercano: la grieta queda como la frontera entre trozos, sin huecos.
    v, t = s.superficie(); de_tri = nuevo[cKDTree(r.centros).query(v[t].mean(1))[1]]
    caras = np.array([[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]])
    todas = s.ix[:, caras].reshape(-1, 4); clave = np.sort(todas, 1); orden = np.lexsort(clave.T); c = clave[orden]; ig = np.flatnonzero((c[1:] == c[:-1]).all(1)); a, b = orden[ig], orden[ig + 1]
    distinto = nuevo[a // 6] != nuevo[b // 6]; a, b = a[distinto], b[distinto]
    corte = np.concatenate([a, b]); q = todas[corte]; de_cara = nuevo[corte // 6]
    V = np.vstack([v, P]); T = np.vstack([t, len(v) + q[:, [0, 1, 2]], len(v) + q[:, [0, 2, 3]]]); de = np.concatenate([de_tri, de_cara, de_cara])
    par, inv = np.unique(np.c_[T.ravel(), np.repeat(de, 3)], axis=0, return_inverse=True); T = inv.reshape(-1, 3); X, trozo = V[par[:, 0]].copy(), par[:, 1]
    # Un poco de grano en la superficie rota, para que no se vea la cuadrícula. Igual en las dos caras.
    interior = par[:, 0] >= len(v); borde = np.zeros(len(V), bool); borde[len(v):] = s.piel
    ruido = np.random.default_rng(1).normal(0, .16 * r.paso, (len(P), 3)); mover_ = interior & ~borde[par[:, 0]]; X[mover_] += ruido[par[mover_, 0] - len(v)]
    # El filo de la grieta se lleva a la superficie real: si no, asoman los escalones de la malla.
    filo = interior & borde[par[:, 0]]
    if filo.any():
        X[filo] = trimesh.proximity.closest_point(s.m, X[filo])[0]
    # Cada vértice se mueve con los nodos sanos de su propio trozo.
    pesos, cerca = np.empty((len(X), 4)), np.empty((len(X), 4), int)
    for k in range(len(buenos)):
        n = np.unique(s.ix[vivo & (nuevo == k)]); m = trozo == k
        if m.any():
            d, i = cKDTree(P[n]).query(X[m], k=4); w = 1 / (d + .15 * r.paso) ** 2; pesos[m] = w / w.sum(1, keepdims=True); cerca[m] = n[np.minimum(i, len(n) - 1)]
    dd, ii = cKDTree(P[r.vivo]).query(X, k=4); viv = np.flatnonzero(r.vivo)[ii]; wd = 1 / (dd + .15 * r.paso) ** 2; wd /= wd.sum(1, keepdims=True)
    tam = np.ptp(s.m.bounds, axis=0).max(); n_nodo = np.maximum(np.bincount(s.ix.ravel(), minlength=len(P)), 1)
    # Fotogramas: del reposo al máximo y toda la caída, como mucho 28.
    utiles = [i for i, h in enumerate(historia) if np.abs(h['u']).max() < .3 * tam] or [0]; elegidos = sorted({utiles[int(round(k))] for k in np.linspace(0, len(utiles) - 1, min(28, len(utiles)))} | {max(utiles, key=lambda i: historia[i]['T'])})
    trozos_bin = [X.astype('<f4').tobytes(), T.astype('<u4').tobytes(), np.r_[trozo, np.zeros(-len(trozo) % 4)].astype('u1').tobytes()]; cuadros = []; fijo_k = np.bincount(nuevo[np.flatnonzero(sujeto[s.ix].any(1))], minlength=len(buenos)).argmax()
    for i in elegidos:
        h = historia[i]; u = (h['u'].reshape(-1, 3)[cerca] * pesos[:, :, None]).sum(1); d = (h['d'][viv] * wd).sum(1)
        ten = np.zeros(len(P)); np.add.at(ten, s.ix.ravel(), np.repeat(np.sqrt(h['D'].max(1)), 8)); ten = np.minimum(ten / n_nodo, 1.5) * (1 - h['d']) ** 2; ten = (ten[viv] * wd).sum(1)
        e = float(np.abs(u).max() or 1) / 32000; trozos_bin.append(np.c_[u / e, d * 32000, ten * 20000].round().astype('<i2').tobytes())
        base = h['u'].reshape(-1, 3)[np.unique(s.ix[vivo & (nuevo == fijo_k)])].mean(0); cuadros.append({'newtons': round(h['T'], 3), 'mm': round(h['mm'], 4), 'escala': e, 'base': base.round(4).tolist()})
    (Path(salida) / 'rotura.bin').write_bytes(b''.join(trozos_bin))
    vol = np.prod([s.hx, s.hy]) * s.H; F = r.F.reshape(-1, 3); lista = []
    for k in range(len(buenos)):
        m = nuevo == k; n = np.unique(s.ix[m]); f = F[n].sum(0); ligado = r.c is None and bool(sujeto[n].any()) and not cargado[n].any(); lista.append({'centro': np.average(r.centros[m], axis=0, weights=vol[m]).round(3).tolist(), 'volumen': round(float(vol[m].sum()), 2), 'porcentaje': round(float(vol[m].sum() / vol.sum() * 100), 1), 'suelto': k != fijo_k and not ligado, 'fuerza': (f / max(np.linalg.norm(f), 1e-12)).round(3).tolist()})
    rotos = r.daño_elemento() >= (r.limite if roto else .5); rotos &= r.puede; origen = np.argmax(historia[min(len(historia) - 1, max(1, len(historia) // 8))]['d']); zona = r.centros[rotos].mean(0) if rotos.any() else P[origen]
    return {
        'pico': round(float(pico), 2), 'inicio': round(float(historia[0]['T']), 2), 'parte': bool(roto), 'trozos': lista, 'fijo': int(fijo_k), 'cuadros': cuadros,
        'vertices': len(X), 'triangulos': len(T), 'entre_capas': round(float(r.entre_capas[rotos].mean()) if rotos.any() else 0, 2), 'origen': P[origen].round(2).tolist(),
        'centro': zona.round(2).tolist(), 'donde': lugar(zona, s.m.bounds), 'nace': lugar(P[origen], s.m.bounds), 'direccion': np.round(direccion, 3).tolist(),
        # Desplazamiento del punto de carga en la dirección de la fuerza (mm), fuerza (N) y parte de la pieza ya rota (%).
        'curva': [[round(h['mm'], 4), round(h['T'], 2), round(h['roto'] * 100, 3)] for h in historia], 'pasos': len(historia), 'paso_malla': round(float(r.paso), 2), 'gruesa': bool(r.gruesa), 'elementos': int(total),
    }

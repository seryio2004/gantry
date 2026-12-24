"""Cálculo principal de tensiones: malla de tetraedros cuadráticos que sigue la superficie de la pieza (fTetWild) resuelta por CalculiX."""
import hashlib, os, time
import multiprocessing as mp
from pathlib import Path
import numpy as np
import trimesh
import scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
import ccx


def _tetwild(v, f, n, eps, sale):
    import pytetwild, tempfile
    os.chdir(tempfile.gettempdir())  # deja un archivo suelto donde esté
    sale.put(tuple(np.asarray(x) for x in pytetwild.tetrahedralize(v, f, edge_length_fac=1 / n, epsilon=eps, num_threads=int(ccx.HILOS), quiet=True)[:2]))


def _malla(m, n, limite, guardadas):
    """fTetWild, con copia en disco: varios ensayos de la misma pieza comparten malla."""
    # La superficie puede apartarse como mucho una doceava parte del grosor de pared, y nunca más del 0,2 % de la diagonal.
    d = float(np.linalg.norm(m.extents)); eps = float(np.clip(2 * abs(m.volume) / m.area / 12 / d, 5e-4, 2e-3)) * min(1, 14 / n)
    f = Path(guardadas) / f"{hashlib.sha1(m.vertices.tobytes() + m.faces.tobytes() + f'{n:.1f}|{eps:.3e}'.encode()).hexdigest()}.npz" if guardadas else None
    if f and f.is_file():
        q = np.load(f); os.utime(f); return q['v'], q['t']
    c = mp.get_context('fork'); q = c.Queue(); p = c.Process(target=_tetwild, args=(np.asarray(m.vertices, float), np.asarray(m.faces, np.int32), n, eps, q), daemon=True); p.start(); fin = time.time() + limite
    try:
        while True:
            try:
                v, t = q.get(timeout=2); break
            except Exception:
                if not p.is_alive() or time.time() > fin:
                    raise RuntimeError('el mallador de tetraedros no ha terminado')
    finally:
        p.kill(); p.join()
    if f:
        f.parent.mkdir(exist_ok=True); prov = f.with_name(f'{os.getpid()}.tmp.npz'); np.savez_compressed(prov, v=v, t=t.astype('i4')); prov.replace(f)
        for viejo in sorted(f.parent.glob('*.npz'), key=lambda x: x.stat().st_mtime)[:-150]:
            viejo.unlink(missing_ok=True)
    return v, t


def mallar(m, n=14, limite=200, guardadas=None):
    """Nodos, tetraedros de 10 nodos, triángulos exteriores de 6 y volúmenes."""
    v, t = _malla(m, n, limite, guardadas)
    vol = np.einsum('ij,ij->i', np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), v[t[:, 3]] - v[t[:, 0]]); t = np.where((vol < 0)[:, None], t[:, [0, 2, 1, 3]], t)[np.abs(vol) > 1e-9]
    # Fuera los tetraedros que solo cuelgan de un vértice o una arista: harían de bisagra y darían picos falsos.
    k = np.sort(np.vstack([t[:, q] for q in ([0, 1, 2], [0, 1, 3], [1, 2, 3], [0, 2, 3])]), 1); o = np.lexsort(k.T); g = np.flatnonzero((k[o][1:] == k[o][:-1]).all(1)); e = np.tile(np.arange(len(t)), 4)[o]
    _, grupo = connected_components(sp.coo_matrix((np.ones(len(g)), (e[g], e[g + 1])), shape=(len(t),) * 2), directed=False); peso = np.bincount(grupo, np.abs(np.einsum('ij,ij->i', np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), v[t[:, 3]] - v[t[:, 0]]))); t = t[peso[grupo] > 2e-3 * peso.sum()]
    lados = np.array([[0, 1], [1, 2], [0, 2], [0, 3], [1, 3], [2, 3]]); l = np.sort(t[:, lados].reshape(-1, 2), 1); u, inv = np.unique(l, axis=0, return_inverse=True); P = np.vstack([v, v[u].mean(1)]); T = np.c_[t, inv.reshape(-1, 6) + len(v)]
    c = np.vstack([T[:, k] for k in ([0, 1, 2, 4, 5, 6], [0, 3, 1, 7, 8, 4], [1, 3, 2, 8, 9, 5], [2, 3, 0, 9, 7, 6])]); _, i, veces = np.unique(np.sort(c[:, :3], 1), axis=0, return_index=True, return_counts=True); c = c[i[veces == 1]]
    usados = np.unique(T); nuevo = np.full(len(P), -1); nuevo[usados] = np.arange(len(usados)); P, T, c = P[usados], nuevo[T], nuevo[c]
    x = P[T[:, :4]]; volumen = np.abs(np.einsum('ij,ij->i', np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0]), x[:, 3] - x[:, 0])) / 6
    if m.is_volume and abs(volumen.sum() / abs(m.volume) - 1) > .03:
        raise RuntimeError('la malla de tetraedros no conserva el volumen')
    return P, T, c, volumen


class Tetra:
    def __init__(self, m, region, fijar, cargas, sentidos, mat, areas=None, margen=None, n=14, guardadas=None):
        """region(zona, puntos, margen, dz) da los nodos de una zona. sentidos: vector de cada carga. areas: las que midió la otra malla, para saber si estas zonas están bien resueltas."""
        eps = 1.5e-3 * float(np.linalg.norm(m.extents)); hecha = 0
        # En un extremo curvo la zona es una franja: si no hay bastantes nodos justo encima, vale el margen de la otra malla, y si no, tetraedros más finos.
        for n, eps in ((n, eps), (n, max(eps, margen or 0)), (n * 1.9, max(eps, margen or 0)), (n * 3, max(eps, margen or 0))):
            if n != hecha:
                self.P, self.T, self.c, self.vol = mallar(m, n, guardadas=guardadas); hecha = n
            P, T, c = self.P, self.T, self.c; piel = np.zeros(len(P), bool); piel[c] = True
            a = np.linalg.norm(np.cross(P[c[:, 1]] - P[c[:, 0]], P[c[:, 2]] - P[c[:, 0]]), axis=1) / 2; zona = lambda z: piel & region(z, P, np.full(3, eps), eps / .55)
            self.fijos = np.any([zona(z) for z in fijar], 0); zs = [zona(x['zona']) & ~self.fijos for x in cargas]; dentro = [z[c].all(1) for z in zs]; midas = [self.fijos[c].all(1), *dentro]; bien = all(d.any() for d in midas)
            if bien and areas is not None:
                bien = all(.55 < a[d].sum() / max(q, 1e-9) < 1.7 for d, q in zip(midas, areas))
            if bien:
                break
        else:
            raise RuntimeError('las zonas marcadas son demasiado pequeñas para los tetraedros')
        self.mat, self.cargados = mat, np.any(zs, 0); self.F = []
        for d, s in zip(dentro, sentidos):
            # Presión uniforme sobre triángulos de 6 nodos: un tercio del área en cada nodo de lado.
            w = np.zeros(len(P)); np.add.at(w, c[d][:, 3:].ravel(), np.repeat(a[d] / 3, 3)); self.F.append((np.outer(w / w.sum(), s)).ravel())
        self.bloqueo = [(i, g) for i in np.flatnonzero(self.fijos) for g in range(3)]

    def resolver(self, F):
        return ccx.ejecutar(ccx.modelo(self.P, self.T, 'C3D10', self.mat['modulo'], self.mat['poisson'], self.bloqueo, F), len(self.P))

    def medir(self, U, S, eje, lejos, radio):
        """Las mismas cifras que Solido.tensiones, con el mismo criterio: media en un círculo pequeño de la superficie, lejos de los apoyos."""
        P, T, mat = self.P, self.T, self.mat; E, nu = mat['modulo'], mat['poisson']; sm = S[:, :3].sum(1); e = np.zeros((len(P), 3, 3))
        for i in range(3):
            e[:, i, i] = ((1 + nu) * S[:, i] - nu * sm) / E; j = (i + 1) % 3; e[:, i, j] = e[:, j, i] = (1 + nu) * S[:, i + 3] / E
        c = self.c; piel = np.unique(c); q = piel  # el mismo criterio que Solido.tensiones
        for z in (self.fijos | self.cargados, self.fijos):
            if z.any() and (d := cKDTree(P[z]).query(P[piel])[0] > lejos).mean() > .2:
                q = piel[d]; break
        centro = P[c[:, :3]].mean(1); alcance = np.linalg.norm(P[c[:, :3]] - centro[:, None], axis=2).max(1); area = np.linalg.norm(np.cross(P[c[:, 1]] - P[c[:, 0]], P[c[:, 2]] - P[c[:, 0]]), axis=1); arbol = cKDTree(centro)

        def pico(v):
            """Mayor media sobre la superficie en un círculo de ese radio. Un triángulo puede ser más grande que el círculo, así que se muestrea por dentro con su interpolación cuadrática."""
            peor = q[np.argsort(v[q])[-300:]]; cerca = np.unique(np.concatenate(arbol.query_ball_point(P[peor], radio + alcance.max()))).astype(int); cerca = cerca[cKDTree(P[peor]).query(centro[cerca])[0] < radio + alcance[cerca]]
            X, W, Y = [], [], []; partes = np.clip(np.ceil(alcance[cerca] * 4 / radio), 2, 60).astype(int)
            for k in np.unique(partes):
                t = c[cerca[partes == k]]; g = np.array([(a, b, k - 1 - a - b) for a in range(k) for b in range(k - a)]); L = (g + 1 / 3) / k
                N = np.c_[L * (2 * L - 1), 4 * L[:, [0, 1, 0]] * L[:, [1, 2, 2]]]; X.append(np.einsum('qi,eij->eqj', L, P[t[:, :3]]).reshape(-1, 3)); Y.append((v[t] @ N.T).ravel()); W.append(np.repeat(area[cerca[partes == k]] / len(g), len(g)))
            X, Y, W = np.vstack(X), np.concatenate(Y), np.concatenate(W); m = [np.average(Y[k], weights=W[k]) if len(k) else v[n] for n, k in zip(peor, cKDTree(X).query_ball_point(P[peor], radio))]; k = int(np.argmax(m)); return float(m[k]), P[peor[k]]
        (tension, punto), (capas, _), (estira, _) = pico(ccx.von_mises(S)), pico(np.maximum(S[:, eje], 0)), pico(np.linalg.eigvalsh(e)[:, -1])
        a, b = mat['resistencia'] / max(tension, 1e-9), mat['entre_capas'] / max(capas, 1e-9) if mat.get('capas', True) else 999
        return {'seguridad': round(min(a, b, 999), 2), 'seguridad_material': round(min(a, 999), 2), 'seguridad_capas': round(min(b, 999), 2), 'limite': 'capas' if b < a else 'material', 'tension': round(tension, 2), 'tension_max': round(float(ccx.von_mises(S)[np.unique(self.c)].max()), 2),
                'tension_capas': round(capas, 2), 'deformacion': round(estira * 100, 3), 'desplazamiento_max': round(float(np.linalg.norm(U, axis=1).max()), 4), 'punto_critico': punto.round(2).tolist(), 'radio_medida': round(float(radio), 2), 'franja_apoyo': round(float(lejos), 2)}

    def llevar(self, P, *campos):
        """Valores de los campos en otros puntos, para dibujarlos sobre la malla del visor."""
        d, i = cKDTree(self.P).query(P, k=4); w = 1 / (d + 1e-3) ** 2; w /= w.sum(1, keepdims=True); return [(c[i] * w[..., None]).sum(1) for c in campos]


class Suelta(Tetra):
    """Una pieza sin sujetar, cargada con las fuerzas de contacto que ha encontrado otro cálculo. Tienen que estar en equilibrio."""
    def __init__(self, m, mat, n=14, guardadas=None):
        self.P, self.T, self.c, self.vol = mallar(m, n, guardadas=guardadas); self.mat = mat; self.piel = np.unique(self.c); self.arbol = cKDTree(self.P[self.piel]); self.fijos = np.zeros(len(self.P), bool)
        # Seis grados de libertad en tres nodos alejados: solo quitan el movimiento de conjunto, no aguantan nada.
        P = self.P; a = int(np.argmin(P[:, 0])); b = int(np.argmax(np.linalg.norm(P - P[a], axis=1))); e = (P[b] - P[a]) / np.linalg.norm(P[b] - P[a]); d = P - P[a]; c = int(np.argmax(np.linalg.norm(d - np.outer(d @ e, e), axis=1)))
        i = int(np.argmax(np.abs(e))); otros = [k for k in range(3) if k != i]; n_ = np.cross(P[b] - P[a], P[c] - P[a]); j = max(otros, key=lambda k: abs(n_[k])); self.bloqueo = [(a, 0), (a, 1), (a, 2), (b, otros[0]), (b, otros[1]), (c, j)]

    def cargar(self, puntos, fuerzas, eje, lejos, radio):
        d, i = self.arbol.query(puntos, k=4); fuertes = np.linalg.norm(fuerzas, axis=1) > 1e-3 * np.linalg.norm(fuerzas, axis=1).max(); w = 1 / (d + .05) ** 2; w /= w.sum(1, keepdims=True); F = np.zeros((len(self.P), 3)); np.add.at(F, self.piel[i].ravel(), (fuerzas[:, None] * w[..., None]).reshape(-1, 3))
        # El reparto deja un descuadre mínimo: se compensa por igual en toda la pieza.
        r = self.P - self.P.mean(0); N = len(r); A = np.zeros((6, 6)); X = np.zeros((N, 3, 6)); X[:, range(3), range(3)] = 1; X[:, 0, 4], X[:, 0, 5], X[:, 1, 3], X[:, 1, 5], X[:, 2, 3], X[:, 2, 4] = r[:, 2], -r[:, 1], -r[:, 2], r[:, 0], r[:, 1], -r[:, 0]
        A = np.einsum('nij,nik->jk', X, X); b = np.einsum('nij,ni->j', X, F); self.descuadre = float(np.linalg.norm(b[:3]) / np.abs(fuerzas).sum()); F -= X @ np.linalg.solve(A, b)
        self.cargados = np.zeros(len(self.P), bool); self.cargados[self.piel[i[fuertes, 0]]] = True; U, S = self.resolver(F.ravel()); return self.medir(U, S, eje, lejos, radio), S

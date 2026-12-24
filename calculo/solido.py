"""Malla de hexaedros de una pieza impresa, con su rigidez y sus tensiones. Lo usan esfuerzo.py y anclaje.py."""
import itertools, json
from pathlib import Path
import numpy as np
import scipy.sparse as sp
import shapely
import trimesh
from scipy.spatial import cKDTree
from comun import Peticion

MATERIALES = json.loads((Path(__file__).parent / 'materiales.json').read_text())
ESQ = np.array(list(itertools.product([0, 1], repeat=3)))


def elemento(h, D):
    s = 2 * ESQ - 1

    def B(p):
        g = np.array([s[:, i] * np.prod(np.delete(1 + s * p, i, axis=1), axis=1) / (4 * h[i]) for i in range(3)])
        b = np.zeros((6, 24))
        for i in range(3):
            j = (i + 1) % 3
            b[i, i::3] = g[i]; b[i + 3, i::3] = g[j]; b[i + 3, j::3] = g[i]
        return b
    return sum(B(p).T @ D @ B(p) for p in s / np.sqrt(3)) * np.prod(h) / 8, np.stack([B(p) for p in s])


def alturas(m, paso):
    """Niveles Z que respetan las caras horizontales de la pieza."""
    plana = np.abs(m.face_normals[:, 2]) > .999
    z = m.triangles_center[plana, 2].round(3)
    area = {}
    for k, a in zip(z, m.area_faces[plana]):
        area[k] = area.get(k, 0) + a
    z0, z1 = m.bounds[:, 2]
    cortes = [z0]
    for k in sorted(k for k, a in area.items() if a > .004 * m.area):
        if k - cortes[-1] > .12 and z1 - k > .12:
            cortes.append(k)
    cortes.append(z1)
    niveles = [cortes[0]]
    for a, b in zip(cortes, cortes[1:]):
        niveles += list(np.linspace(a, b, max(1, int(np.ceil((b - a) / paso - 1e-6))) + 1)[1:])
    return np.array(niveles)


def ocupacion(m, x, y, z):
    cuerpos = m.split(only_watertight=False)
    capas = []
    for nivel in z:
        capa = np.zeros(x.shape, bool)
        for c in cuerpos:
            if not c.bounds[0, 2] < nivel < c.bounds[1, 2]:
                continue
            corte = c.section([0, 0, 1], [0, 0, nivel])
            if corte is None:
                continue
            dentro = np.zeros(x.shape, bool)
            for lazo in corte.discrete:
                if len(lazo) > 3:
                    dentro ^= shapely.contains_xy(shapely.Polygon(lazo[:, :2]), x, y)
            capa |= dentro
        capas.append(capa)
    return np.stack(capas, -1)


LIMITES_MATERIAL = {'modulo': (10, 400000), 'resistencia': (1, 2000), 'entre_capas': (.5, 2000), 'tenacidad': (.05, 200)}


def material(clave, propias=None):
    """Propiedades del material. «propias» son valores medidos por el usuario, que sustituyen a los de catálogo."""
    if clave not in MATERIALES:
        raise Peticion(f'Material desconocido; usa {", ".join(MATERIALES)}.')
    m = {**MATERIALES[clave], 'medidas': []}
    for k, v in (propias or {}).items():
        if k not in LIMITES_MATERIAL:
            raise Peticion(f'Propiedad «{k}» desconocida; usa {", ".join(LIMITES_MATERIAL)}.')
        lo, hi = LIMITES_MATERIAL[k]
        if not isinstance(v, (int, float)) or not lo <= v <= hi:
            raise Peticion(f'La propiedad «{k}» tiene que estar entre {lo} y {hi}.')
        m[k] = float(v); m['medidas'].append(k)
    return m


class Solido:
    eje = 2  # dirección en la que se apilan las capas

    def __init__(self, m, objetivo, mat, maximo=None):
        self.m, self.mat, lado = m, mat, m.extents
        # Una malla con algún hueco suelto da un volumen casi igual de bueno; solo si es absurdo se estima.
        volumen, tope = abs(m.volume), m.convex_hull.volume
        volumen = volumen if .02 * tope < volumen <= 1.001 * tope else tope * .4
        # Grosor medio de pared: si se admite un máximo mayor, se afina hasta tener al menos dos elementos en él.
        self.pared = 2 * volumen / m.area
        if maximo:
            objetivo = int(np.clip(volumen / (self.pared / 2.3) ** 3, objetivo, maximo))
        # Capas de como mucho 0,4 mm en piezas finas; más gruesas en las grandes.
        dx = (volumen / objetivo) ** (1 / 3)
        dz = min(max(dx, .25), max(.4, dx))
        dx, dz = max(np.sqrt(volumen / objetivo / dz), .12), max(dz, .15)
        zz = alturas(m, dz)
        # La cuadrícula encaja exacta con la caja de la pieza.
        x0, y0 = m.bounds[0, :2]; nx, ny = np.maximum(np.ceil(lado[:2] / dx - 1e-6), 1).astype(int); hx, hy = lado[0] / nx, lado[1] / ny
        x, y = np.meshgrid(x0 + (np.arange(nx) + .5) * hx, y0 + (np.arange(ny) + .5) * hy, indexing='ij')
        e = np.argwhere(ocupacion(m, x, y, (zz[1:] + zz[:-1]) / 2))
        if len(e) < 50:
            raise Peticion('La pieza es demasiado fina para esta precisión, o su malla está abierta.')
        if len(e) > 130000:
            raise Peticion('La pieza da una malla demasiado grande. Usa precisión rápida.')
        nodos, ix = np.unique((e[:, None] + ESQ).reshape(-1, 3), axis=0, return_inverse=True)
        self.e, self.ix, self.zz, self.hx, self.hy, self.dx, self.dz = e, ix.reshape(-1, 8), zz, hx, hy, dx, dz
        self.P = np.c_[x0 + nodos[:, 0] * hx, y0 + nodos[:, 1] * hy, zz[nodos[:, 2]]]
        # Cómo se mide el pico de tensión: media en un círculo de este radio, y entero fuera de la franja del apoyo. No dependen
        # de la precisión pedida: si no, cada malla mediría en un sitio distinto.
        h = max(hx, hy, (volumen / 40000) ** (1 / 3)); self.radio = max(.5, 1.05 * h); self.lejos = 2.2 * h + self.radio
        # Nodos de superficie: los que no están rodeados por ocho elementos.
        self.piel = np.bincount(self.ix.ravel(), minlength=len(self.P)) < 8

    def conservar(self, cuales):
        self.e, self.ix = self.e[cuales], self.ix[cuales]

    def montar(self):
        """Matriz de rigidez y caras exteriores."""
        E, nu, P = self.mat['modulo'], self.mat['poisson'], self.P
        D = np.eye(6) * E / (2 * (1 + nu)); D[:3, :3] *= 2; D[:3, :3] += E * nu / (1 + nu) / (1 - 2 * nu)
        self.D, self.gdl = D, (self.ix[:, :, None] * 3 + np.arange(3)).reshape(-1, 24)
        self.H = np.round(np.diff(self.zz)[self.e[:, 2]], 6)
        self.K, self.Bs = sp.csr_matrix((3 * len(P),) * 2), {}
        for h in np.unique(self.H):
            k, self.Bs[h] = elemento([self.hx, self.hy, h], D)
            q = self.gdl[self.H == h]
            self.K = self.K + sp.coo_matrix((np.tile(k.ravel(), len(q)), (np.repeat(q, 24, 1).ravel(), np.tile(q, (1, 24)).ravel())), shape=self.K.shape).tocsr()
        caras = ([0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5])
        lados = np.vstack([self.ix[:, q] for q in caras]); normal = np.repeat(np.array([[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]], float), len(self.ix), 0)
        _, primera, veces = np.unique(np.sort(lados, 1), axis=0, return_index=True, return_counts=True)
        self.lados, self.normales = lados[primera[veces == 1]], normal[primera[veces == 1]]
        self.areas = np.linalg.norm(np.cross(P[self.lados[:, 1]] - P[self.lados[:, 0]], P[self.lados[:, 3]] - P[self.lados[:, 0]]), axis=1)
        return self

    def area_nodal(self, caras):
        w = np.zeros(len(self.P)); np.add.at(w, self.lados[caras].ravel(), np.repeat(self.areas[caras] / 4, 4)); return w

    def reparto(self, z):
        """Pesos para repartir una fuerza por la zona según su área; suman uno."""
        w = self.area_nodal(z[self.lados].all(1))
        return (w if w.any() else z.astype(float)) / (w.sum() or z.sum())

    def tensiones(self, U, apoyo, S=None, sujetos=None):
        """Tensiones en los nodos y sus valores representativos. «apoyo» son los puntos de contacto. «S», las tensiones de otro motor en el mismo orden."""
        # Deformación en las esquinas de cada elemento, promediada en los nodos: así se ve la de la superficie.
        P, ix, mat = self.P, self.ix, self.mat
        eps = np.zeros((len(P), 6))
        for h, bb in self.Bs.items():
            np.add.at(eps, ix[self.H == h].ravel(), np.einsum('ej,cij->eci', U[self.gdl[self.H == h]], bb).reshape(-1, 6))
        peso = np.bincount(ix.ravel(), minlength=len(P)); self.usados = usados = np.flatnonzero(peso)
        eps[usados] /= peso[usados, None]; a, b, c, d, f, g = (eps @ self.D if S is None else S).T
        self.sz = (a, b, c)[self.eje]; self.vm = vm = np.sqrt(.5 * ((a - b) ** 2 + (b - c) ** 2 + (c - a) ** 2) + 3 * (d ** 2 + f ** 2 + g ** 2))
        T = np.empty((len(P), 3, 3))
        for i in range(3):
            T[:, i, i] = eps[:, i]; j = (i + 1) % 3; T[:, i, j] = T[:, j, i] = eps[:, i + 3] / 2
        # Junto a las zonas sujetas o cargadas el pico es artificial (en la realidad el contacto cede), así que no cuenta
        # una franja alrededor. El pico es la media en un círculo pequeño de la superficie: el punto exacto de
        # una esquina viva crece sin fin al afinar la malla, y en una pared curva los escalones de los cubos meten ruido.
        fuera = piel = np.flatnonzero(self.piel & (peso > 0)); R = self.radio
        # Si la fuerza cubre casi toda la pieza no quedaría nada que mirar: entonces se aparta solo lo sujeto.
        for q in (apoyo, sujetos):
            if q is not None and len(q):
                lejos = piel[cKDTree(q).query(P[piel])[0] > self.lejos]
                if len(lejos) > .2 * len(piel):
                    fuera = lejos; break
        arbol = cKDTree(P[piel])
        def pico(v):
            peor = fuera[np.argsort(v[fuera])[-400:]]; m = [v[piel[k]].mean() for k in arbol.query_ball_point(P[peor], R)]; k = int(np.argmax(m)); return float(m[k]), P[peor[k]]
        (capas, _), (estira, _), (tension, punto) = pico(np.maximum(self.sz, 0)), pico(np.linalg.eigvalsh(T)[:, -1]), pico(vm); estira *= 100
        fs_mat, fs_cap = mat['resistencia'] / max(tension, 1e-9), mat['entre_capas'] / max(capas, 1e-9) if mat.get('capas', True) else 999
        return {
            'seguridad': round(min(fs_mat, fs_cap, 999), 2), 'seguridad_material': round(min(fs_mat, 999), 2), 'seguridad_capas': round(min(fs_cap, 999), 2),
            'limite': 'capas' if fs_cap < fs_mat else 'material', 'tension': round(tension, 2), 'tension_max': round(float(vm[self.piel].max()), 2),
            'tension_capas': round(capas, 2), 'deformacion': round(estira, 3), 'desplazamiento_max': round(float(np.linalg.norm(U.reshape(-1, 3), axis=1).max()), 4),
            'punto_critico': punto.round(2).tolist(), 'radio_medida': round(float(R), 2), 'franja_apoyo': round(float(self.lejos), 2),
        }

    def superficie(self):
        """Superficie original con triángulos pequeños, para que el color sea suave."""
        if not hasattr(self, 'fina'):
            self.fina = trimesh.remesh.subdivide_to_size(self.m.vertices, self.m.faces, max(self.dx * 2, float(max(self.m.extents)) / 70), max_iter=12)
            v = self.fina[0]; usados = np.unique(self.ix); self.dist, cerca = cKDTree(self.P[usados]).query(v, k=6)
            w = 1 / (self.dist + self.dx * .15) ** 2; self.pesos, self.cerca = w / w.sum(1, keepdims=True), usados[cerca]
        return self.fina

    def muestra(self, U, vm):
        """Desplazamiento y tensión en cada vértice de la superficie."""
        self.superficie()
        r = np.c_[(U.reshape(-1, 3)[self.cerca] * self.pesos[:, :, None]).sum(1), (vm[self.cerca] * self.pesos).sum(1)]
        r[self.dist[:, 0] > 3 * max(self.dx, self.dz)] = 0
        return r

    def exportar(self, ruta, U, fijos=None, cargado=None):
        """Todo lo que necesita el informe: la superficie real con sus resultados y la malla de cálculo por dentro."""
        v, t = self.superficie(); m = self.muestra(U, self.vm); sz = (self.sz[self.cerca] * self.pesos).sum(1); sz[self.dist[:, 0] > 3 * max(self.dx, self.dz)] = 0
        nada = np.zeros(len(self.P), bool)
        # Volumen de cada elemento con su tensión media: para los cortes, el perfil por altura y el histograma.
        np.savez_compressed(ruta, v=v.astype('f4'), t=t.astype('i4'), u=m[:, :3].astype('f4'), vm=m[:, 3].astype('f4'), sz=sz.astype('f4'),
                            e=self.e.astype('i2'), hx=self.hx, hy=self.hy, zz=self.zz, origen=self.m.bounds[0], evm=self.vm[self.ix].mean(1).astype('f4'), esz=self.sz[self.ix].mean(1).astype('f4'),
                            fijos=self.P[nada if fijos is None else fijos].astype('f4'), cargado=self.P[nada if cargado is None else cargado].astype('f4'))

    def campo(self, U):
        """Triángulos de la superficie original con desplazamiento y tensión: 7 números por vértice."""
        v, t = self.superficie()
        return np.c_[v, self.muestra(U, self.vm)][t].reshape(-1, 7).astype('<f4')

"""Figuras del informe. Todas salen de los datos calculados: nada es decorativo.

Las piezas se dibujan con VTK en proyección ortogonal y se colocan en ejes de matplotlib en milímetros,
de modo que cotas, flechas y marcas van en su sitio exacto."""
import os
os.environ.setdefault('MPLCONFIGDIR', '/tmp/mpl')
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import matplotlib.patheffects as pe
import pyvista as pv
from matplotlib.colors import BoundaryNorm, ListedColormap
from matplotlib.ticker import FuncFormatter
from scipy.spatial import cKDTree
from comun import es

TINTA, GRIS, AZUL, ROJO, NARANJA, REJA = '#1b1f23', '#5d666e', '#2563a8', '#b3261e', '#d9661f', '#dfe3e6'
plt.rcParams.update({'font.family': ['Inter', 'DejaVu Sans'], 'font.size': 9, 'axes.edgecolor': '#8b949b', 'axes.labelcolor': TINTA, 'text.color': TINTA, 'xtick.color': GRIS, 'ytick.color': GRIS,
                     'axes.spines.top': False, 'axes.spines.right': False, 'axes.linewidth': .8, 'axes.titlesize': 9.5, 'axes.titleweight': 'medium', 'axes.titlelocation': 'left', 'svg.fonttype': 'path', 'figure.facecolor': 'white'})
BANDAS = 12
MAPA = ListedColormap(plt.get_cmap('turbo')(np.linspace(.04, .96, BANDAS)))
VISTAS = {'frontal': ((0, -1, 0), (0, 0, 1)), 'trasera': ((0, 1, 0), (0, 0, 1)), 'lateral': ((1, 0, 0), (0, 0, 1)), 'superior': ((0, 0, 1), (0, 1, 0)), 'inferior': ((0, 0, -1), (0, 1, 0))}
HALO = [pe.withStroke(linewidth=3.2, foreground='white')]
coma = lambda n: FuncFormatter(lambda x, _: es(x, n).replace('-', '−'))
unidad = lambda v: np.asarray(v, float) / np.linalg.norm(v)


def cifras(x):
    return 0 if x >= 20 else 1 if x >= 2 else 2 if x >= .2 else 3


class Vista:
    """Cámara ortogonal. «plano» lleva un punto 3D a sus coordenadas en la figura, en mm."""
    def __init__(self, puntos, mira, arriba=(0, 0, 1), margen=.04):
        self.n = unidad(mira); self.x = unidad(np.cross(arriba, self.n)); self.y = np.cross(self.n, self.x)
        q = self.plano(puntos); self.lo, self.hi = q.min(0), q.max(0); g = margen * (self.hi - self.lo).max(); self.lo, self.hi = self.lo - g, self.hi + g
        c = (self.lo + self.hi) / 2; prof = np.asarray(puntos) @ self.n; self.centro = c[0] * self.x + c[1] * self.y + (prof.min() + prof.max()) / 2 * self.n; self.fondo = np.ptp(prof) + 1

    def plano(self, p):
        p = np.asarray(p, float); return np.stack([p @ self.x, p @ self.y], -1)

    def foto(self, objetos, px=1500):
        ancho, alto = self.hi - self.lo; e = px / max(ancho, alto); tam = (max(64, int(ancho * e)), max(64, int(alto * e)))
        p = pv.Plotter(off_screen=True, window_size=tam, lighting='none'); p.set_background('white')
        for d, i in (((-.35 * self.x + .38 * self.y + .85 * self.n), .74), ((.7 * self.x - .25 * self.y + .7 * self.n), .34)):
            luz = pv.Light(position=self.centro + d * 1000, focal_point=self.centro, intensity=i); luz.positional = False; p.add_light(luz)
        for malla, op in objetos:
            p.add_mesh(malla, **{'ambient': .28, 'diffuse': .85, 'specular': 0, 'show_scalar_bar': False, 'smooth_shading': False, **op})
        lejos = max(ancho, alto, self.fondo) * 4; p.camera.position = self.centro + self.n * lejos; p.camera.focal_point = self.centro; p.camera.up = self.y
        p.camera.parallel_projection = True; p.camera.parallel_scale = alto / 2; p.camera.clipping_range = (lejos * .05, lejos * 3); p.enable_anti_aliasing('ssaa')
        a = p.screenshot(None, return_img=True); p.close(); return a

    def pintar(self, ax, objetos, px=1500, ejes=False):
        ax.imshow(self.foto(objetos, px), extent=(self.lo[0], self.hi[0], self.lo[1], self.hi[1]), interpolation='lanczos', zorder=1); ax.set_aspect('equal')
        if not ejes:
            ax.set_axis_off()
        return self


def poli(v, t):
    return pv.PolyData(np.asarray(v, float), np.c_[np.full(len(t), 3), t].ravel())


def aristas(m, angulo=28):
    return m.extract_feature_edges(angulo, boundary_edges=False, manifold_edges=False, non_manifold_edges=False)


def con_aristas(m, op, color='#30363b'):
    a = aristas(m.clean(tolerance=1e-6) if m.n_points else m); return [(m, op)] + ([(a, {'color': color, 'line_width': 1.6, 'lighting': False})] if a.n_points else [])


def triada(ax, v, tam=.11):
    """Los tres ejes de la pieza, abajo a la izquierda."""
    a = ax.inset_axes([0, 0, tam, tam]); a.set_axis_off(); a.set_xlim(-1.3, 1.3); a.set_ylim(-1.3, 1.3); a.set_aspect('equal')
    for eje, n, c in ((np.eye(3)[0], 'X', ROJO), (np.eye(3)[1], 'Y', '#2e7d32'), (np.eye(3)[2], 'Z', AZUL)):
        q = v.plano(eje)
        if np.linalg.norm(q) > .15:
            a.annotate('', q, (0, 0), arrowprops={'arrowstyle': '-|>', 'color': c, 'lw': 1.2, 'shrinkA': 0, 'shrinkB': 0, 'mutation_scale': 7}); a.text(*(q * 1.32), n, color=c, ha='center', va='center', fontsize=7)


def mirada(punto, normal):
    """De ocho puntos de vista en perspectiva, el que deja ver mejor el punto crítico."""
    ops = [unidad((sx, sy * 1.35, sz * .95)) for sy in (-1, 1) for sx in (1, -1) for sz in (1, -1)]
    return ops[int(np.argmax([o @ normal - .12 * i ** .5 for i, o in enumerate(ops)]))]


def barra(fig, caja, tope, titulo, decimales=None, mapa=MAPA, marca=None):
    ax = fig.add_axes(caja); n = BoundaryNorm(np.linspace(0, tope, BANDAS + 1), mapa.N); cb = fig.colorbar(plt.cm.ScalarMappable(n, mapa), cax=ax, ticks=np.linspace(0, tope, BANDAS + 1)[::2])
    cb.ax.yaxis.set_major_formatter(coma(cifras(tope) if decimales is None else decimales)); cb.outline.set_linewidth(.5); cb.ax.set_title(titulo, fontsize=8.5, loc='left', pad=8)
    if marca and marca[0] <= tope:
        ax.axhline(marca[0], color=TINTA, lw=1.4); ax.text(-.25, marca[0], marca[1], ha='right', va='center', fontsize=7.5)


def guardar(fig, f):
    fig.savefig(f, dpi=190, bbox_inches='tight', pad_inches=.06); plt.close(fig)


def cota(ax, a, b, texto, lejos):
    """Línea de cota paralela a a-b, separada «lejos» mm."""
    a, b = np.array(a, float), np.array(b, float); d = (b - a) / np.linalg.norm(b - a); n = np.array([d[1], -d[0]]); p, q = a + n * lejos, b + n * lejos
    for u, w in ((a, p), (b, q)):
        ax.plot(*np.c_[u + n * lejos * .15, w + n * lejos * .18], color=GRIS, lw=.6, zorder=3)
    ax.annotate('', p, q, arrowprops={'arrowstyle': '<|-|>', 'color': TINTA, 'lw': .8, 'shrinkA': 0, 'shrinkB': 0, 'mutation_scale': 7}, zorder=4)
    ax.text(*((p + q) / 2), texto, ha='center', va='center', fontsize=8.5, rotation=90 if abs(d[1]) > .7 else 0, bbox={'fc': 'white', 'ec': 'none', 'pad': 1.4}, zorder=5)


def flecha(ax, punta, d, largo, texto, color=ROJO):
    """Flecha de fuerza en el plano de la figura; si va hacia quien mira, se dibuja como un punto."""
    d = np.asarray(d, float)
    if np.linalg.norm(d) < .2:
        ax.plot(*punta, 'o', ms=11, mfc='white', mec=color, mew=1.8, zorder=6); ax.plot(*punta, 'o', ms=3.5, color=color, zorder=7); sale = np.array([1, 1]) * .7
        ax.annotate(texto, punta, xytext=(12, 10), textcoords='offset points', color=color, fontsize=9.5, fontweight='semibold', zorder=8); return
    cola = punta - unidad(d) * largo; ax.annotate('', punta, cola, arrowprops={'arrowstyle': '-|>', 'color': color, 'lw': 2.6, 'shrinkA': 0, 'shrinkB': 0, 'mutation_scale': 18, 'path_effects': HALO}, zorder=6)
    ax.annotate(texto, cola, path_effects=HALO, xytext=tuple(-unidad(d) * 9), textcoords='offset points', color=color, fontsize=9.5, fontweight='semibold', ha='center' if abs(d[0]) < .5 * np.linalg.norm(d) else 'right' if d[0] > 0 else 'left', va='center' if abs(d[1]) < .5 * np.linalg.norm(d) else 'top' if d[1] > 0 else 'bottom', zorder=8)


# ---------- Pieza cualquiera
def esquema(f, D, cargas, zona_mm):
    v, t = D['v'], D['t']; m = poli(v, t); color = np.tile([.80, .82, .84], (len(v), 1)); r = 1.15 * zona_mm
    for nodos, c in ((D['fijos'], (.24, .47, .75)), (D['cargado'], (.80, .22, .16))):
        if len(nodos):
            color[cKDTree(nodos).query(v)[0] < r] = c
    m['c'] = (color * 255).astype('u1'); pieza = con_aristas(m, {'scalars': 'c', 'rgb': True}); lo, hi = v.min(0), v.max(0); L = hi - lo
    fig = plt.figure(figsize=(9.2, 4.5)); a1, a2, a3 = fig.add_axes([0, .02, .53, .9]), fig.add_axes([.6, .47, .38, .47]), fig.add_axes([.6, 0, .38, .43])
    mira = mirada(None, unidad(np.array([.6, -1, .6]) - np.sum([np.array(c['direccion']) for c in cargas], 0) * .8)); V = Vista(v, mira).pintar(a1, pieza); triada(a1, V)
    for c in cargas:
        flecha(a1, V.plano(c['punto']), V.plano(c['direccion']), .24 * L.max(), c['texto'])
    if len(D['fijos']):
        q = V.plano(D['fijos'].mean(0)); fuera = unidad(q - (V.lo + V.hi) / 2 + 1e-6); a1.annotate('Sujeta', q, path_effects=HALO, xytext=tuple(fuera * 46), textcoords='offset points', color=AZUL, fontsize=9.5, fontweight='semibold', ha='center', va='center', arrowprops={'arrowstyle': '-', 'color': AZUL, 'lw': 1}, zorder=8)
    a1.margins(.12)
    for ax, nombre, (i, j) in ((a2, 'frontal', (0, 2)), (a3, 'superior', (0, 1))):
        V = Vista(v, *VISTAS[nombre], margen=.01).pintar(ax, pieza, 1100); s = .13 * max(L[i], L[j]); ax.set_title(f'Vista {nombre}', color=GRIS, fontsize=8.5)
        x0, y0, x1, y1 = lo[i], lo[j], hi[i], hi[j]; cota(ax, (x0, y0), (x1, y0), es(L[i], 1), s); cota(ax, (x0, y1), (x0, y0), es(L[j], 1), s); ax.set_xlim(x0 - 1.8 * s, x1 + .3 * s); ax.set_ylim(y0 - 1.7 * s, y1 + .2 * s)
    guardar(fig, f)


def cuatro_vistas(f, D, valor, tope, titulo, punto=None, etiqueta=None, marca=None, extra=()):
    v, t = D['v'], D['t']; m = poli(v, t); m['s'] = np.clip(valor, 0, tope * .9999); m = m.compute_normals(split_vertices=False, consistent_normals=False, auto_orient_normals=False)
    normal = m.point_data['Normals'][cKDTree(v).query(punto)[1]] if punto is not None else np.array([.6, -.8, .5]); L = np.ptp(v, axis=0)
    op = {'scalars': 's', 'cmap': MAPA, 'clim': (0, tope), 'n_colors': BANDAS, 'interpolate_before_map': True}; objetos = con_aristas(m, op) + list(extra); fig = plt.figure(figsize=(9.2, 5.6))
    grande = fig.add_axes([0, .02, .52, .92]); V = Vista(v, mirada(None, np.asarray(normal))).pintar(grande, objetos, 1800); triada(grande, V)
    lados = [('frontal', (0, 2)), ('lateral', (1, 2)), ('superior' if normal[2] > -.5 else 'inferior', (0, 1))]
    if normal[1] > .5:
        lados[0] = ('trasera', (0, 2))
    for k, (n, _) in enumerate(lados):
        ax = fig.add_axes([.56, .675 - .325 * k, .29, .265]); W = Vista(v, *VISTAS[n], margen=.01).pintar(ax, objetos, 1000); ax.set_title(f'Vista {n}', color=GRIS, fontsize=8.5)
        if punto is not None and W.n @ normal > .15:
            ax.plot(*W.plano(punto), 'o', ms=8, mfc='none', mec=TINTA, mew=1.3)
    if punto is not None:
        q = V.plano(punto); fuera = unidad(q - (V.lo + V.hi) / 2 + 1e-6); grande.plot(*q, 'o', ms=10, mfc='none', mec=TINTA, mew=1.5, zorder=6)
        grande.annotate(etiqueta, q, xytext=tuple(fuera * 58), textcoords='offset points', fontsize=9, fontweight='semibold', ha='center', va='center', arrowprops={'arrowstyle': '-', 'color': TINTA, 'lw': .9, 'shrinkB': 5}, bbox={'fc': 'white', 'ec': '#8b949b', 'lw': .6, 'boxstyle': 'round,pad=.3'}, zorder=7)
    barra(fig, [.915, .12, .02, .72], tope, titulo, marca=marca); guardar(fig, f)


def deformada(f, D, aumento, tope):
    v, t, u = D['v'], D['t'], D['u']; m = poli(v + u * aumento, t); m['s'] = np.linalg.norm(u, axis=1); quieta = poli(v, t); junto = np.vstack([v, v + u * aumento])
    fantasma = [(quieta, {'color': '#aab2b9', 'opacity': .16}), (aristas(quieta), {'color': '#6b747b', 'line_width': 1.2, 'lighting': False})]; objetos = con_aristas(m, {'scalars': 's', 'cmap': MAPA, 'clim': (0, tope), 'n_colors': BANDAS, 'interpolate_before_map': True}) + fantasma
    # Se mira de lado a lo que se mueve: así se ve cuánto.
    w = u[np.argmax(m['s'])]; frente = 'lateral' if abs(w[1]) > abs(w[0]) else 'frontal'
    if abs(w[2]) > max(abs(w[0]), abs(w[1])):
        frente = 'frontal' if np.ptp(v[:, 0]) >= np.ptp(v[:, 1]) else 'lateral'
    fig = plt.figure(figsize=(9.2, 3.9)); a, b = fig.add_axes([0, .02, .47, .9]), fig.add_axes([.5, .02, .36, .84]); V = Vista(junto, unidad((1, -1.35, .95))).pintar(a, objetos); triada(a, V)
    Vista(junto, *VISTAS[frente]).pintar(b, objetos, 1200); b.set_title(f'Vista {frente}', color=GRIS, fontsize=8.5); barra(fig, [.925, .12, .02, .7], tope, 'mm'); guardar(fig, f)


def malla_regular(D):
    e = D['e'].astype(int); n = e.max(0) + 1; r = {k: np.full(n, np.nan) for k in ('evm', 'esz')}
    for k in r:
        r[k][tuple(e.T)] = D[k]
    o = D['origen']; return r, (o[0] + np.arange(n[0] + 1) * float(D['hx']), o[1] + np.arange(n[1] + 1) * float(D['hy']), D['zz'][:n[2] + 1])


def cortes(f, D, punto, tope):
    """Tensión por dentro, en los tres planos que pasan por el punto crítico."""
    r, ej = malla_regular(D); g = r['evm']; idx = [int(np.clip(np.searchsorted(ej[i], punto[i]) - 1, 0, g.shape[i] - 1)) for i in range(3)]
    # Si el punto está en la piel, la capa vecina puede estar vacía: se usa el elemento lleno más próximo.
    e = D['e'].astype(int); c = np.stack([(ej[i][:-1] + ej[i][1:])[e[:, i]] / 2 for i in range(3)], 1); idx = e[np.argmin(((c - punto) ** 2).sum(1))]
    planos = [(2, 0, 1, 'Z'), (1, 0, 2, 'Y'), (0, 1, 2, 'X')]; anchos = [np.ptp(ej[a]) for _, a, _, _ in planos]; altos = [np.ptp(ej[b]) for _, _, b, _ in planos]
    escala = min(7.2 / sum(anchos), 3.1 / max(altos)); w = [max(a * escala, .9) for a in anchos]; H = max(max(altos) * escala, 1.3)
    fig, axs = plt.subplots(1, 3, figsize=(sum(w) + 2.6, H + .8), gridspec_kw={'width_ratios': w, 'wspace': .38}); nb = BoundaryNorm(np.linspace(0, tope, BANDAS + 1), MAPA.N); letras = 'XYZ'
    for ax, (n, a, b, letra) in zip(axs, planos):
        corte = np.take(g, idx[n], n); q = ax.pcolormesh(ej[a], ej[b], np.ma.masked_invalid(np.minimum(corte, tope * .9999)).T, cmap=MAPA, norm=nb, rasterized=True); ax.set_aspect('equal'); ax.set_xlabel(f'{letras[a]} (mm)'); ax.set_ylabel(f'{letras[b]} (mm)')
        ax.set_title(f'Corte {letra} = {es((ej[n][idx[n]] + ej[n][idx[n] + 1]) / 2, 1)} mm'.replace('-', '−')); ax.plot(punto[a], punto[b], '+', color=TINTA, ms=11, mew=1.4); ax.xaxis.set_major_formatter(coma(1)); ax.yaxis.set_major_formatter(coma(1)); ax.locator_params(nbins=5)
    fig.subplots_adjust(right=.87); p = axs[2].get_position(); barra(fig, [.915, p.y0, .016, max(p.height, .4)], tope, 'MPa'); guardar(fig, f)


def perfil(f, D, mat):
    """Cuánto trabaja cada altura y cuánto volumen trabaja a cada nivel. En tanto por ciento de la resistencia."""
    e = D['e'].astype(int); zc = (D['zz'][:-1] + D['zz'][1:]) / 2; c = np.c_[D['origen'][0] + (e[:, 0] + .5) * D['hx'], D['origen'][1] + (e[:, 1] + .5) * D['hy'], zc[e[:, 2]]]; apoyo = np.vstack([D['fijos'], D['cargado']])
    lejos = cKDTree(apoyo).query(c)[0] > 2.2 * max(D['hx'], D['hy']) if len(apoyo) else np.ones(len(e), bool)
    if lejos.mean() < .2:
        lejos[:] = True
    vm, sz = D['evm'] / mat['resistencia'] * 100, np.maximum(D['esz'], 0) / mat['entre_capas'] * 100; k = np.unique(e[lejos, 2]); mx = lambda q: np.array([q[lejos & (e[:, 2] == i)].max() for i in k])
    a, b = mx(vm), mx(sz); fig, (p, h) = plt.subplots(1, 2, figsize=(9, 3.3), gridspec_kw={'wspace': .28}); p.plot(a, zc[k], color=AZUL, lw=2, label='Material (Von Mises)'); p.plot(b, zc[k], color=NARANJA, lw=2, label='Unión entre capas')
    tope = max(a.max(), b.max()) * 1.12; p.set_xlim(0, max(tope, 1e-3)); p.set_xlabel('Máximo en esa altura, % de la resistencia'); p.set_ylabel('Altura Z (mm)'); p.set_title('Dónde trabaja más, por altura'); p.grid(color=REJA, lw=.7); p.set_axisbelow(True)
    if tope > 100:
        p.axvline(100, color=ROJO, lw=1.2, ls='--'); p.text(100, zc[k].max(), ' resistencia', color=ROJO, fontsize=8, va='top')
    p.legend(frameon=False, fontsize=8, loc='best'); vol = D['hx'] * D['hy'] * np.diff(D['zz'])[e[:, 2]]; ancho = max(vm.max(), 1e-3); q, bordes = np.histogram(vm, np.linspace(0, ancho, 21), weights=vol / vol.sum() * 100)
    h.bar(bordes[:-1], q, np.diff(bordes) * .92, align='edge', color=AZUL); h.set_xlabel('Tensión, % de la resistencia'); h.set_ylabel('Volumen de la pieza (%)'); h.set_title('Reparto del esfuerzo en el volumen'); h.grid(axis='y', color=REJA, lw=.7); h.set_axisbelow(True)
    for ax in (p, h):
        ax.xaxis.set_major_formatter(coma(2)); ax.yaxis.set_major_formatter(coma(2))
    guardar(fig, f); return zc[k][np.argmax(np.maximum(a, b))]


# ---------- Rotura
def leer_rotura(ruta, r):
    b = ruta.read_bytes(); nv, nt = r['vertices'], r['triangulos']; v = np.frombuffer(b, '<f4', nv * 3).reshape(-1, 3); t = np.frombuffer(b, '<u4', nt * 3, nv * 12).reshape(-1, 3).astype(int)
    de = np.frombuffer(b, 'u1', nv, nv * 12 + nt * 12); q = np.frombuffer(b, '<i2', offset=nv * 12 + nt * 12 + (nv + 3) // 4 * 4).reshape(len(r['cuadros']), nv, 5).astype(float); return v, t, de, q


def curva_rotura(f, r, pedido):
    c = np.array(r['curva']); x, y = np.r_[0, c[:, 0]], np.r_[0, c[:, 1]]; i = int(np.argmax(y)); fig, ax = plt.subplots(figsize=(9, 3.7)); ax.grid(color=REJA, lw=.7); ax.set_axisbelow(True)
    ax.fill_between(x[:i + 1], y[:i + 1], color=AZUL, alpha=.10, lw=0); ax.plot(x[:2], y[:2], color=AZUL, lw=2.2); ax.plot(x[1:], y[1:], color=AZUL, lw=2.2, marker='o', ms=3.2, mfc='white', mew=1.1)
    ax.set_ylim(0, y.max() * 1.2); ax.set_xlim(min(0, x.min()), max(x.max() * 1.06, 1e-6)); ax.set_xlabel('Desplazamiento del punto de carga (mm)'); ax.set_ylabel('Fuerza (N)')
    d = ax.secondary_yaxis('right', functions=(lambda n: n / 9.81, lambda k: k * 9.81)); d.set_ylabel('Fuerza (kg)'); d.spines['right'].set_visible(True); d.yaxis.set_major_formatter(coma(2))
    nota = lambda p, q, txt, col, ha: ax.annotate(txt, p, path_effects=HALO, zorder=8, xytext=q, textcoords='offset points', color=col, fontsize=8.8, fontweight='semibold', ha=ha, va='center', arrowprops={'arrowstyle': '-', 'color': col, 'lw': .8})
    ax.plot(x[1], y[1], 'o', color=NARANJA, ms=7, zorder=5); ax.plot(x[i], y[i], 'o', color=ROJO, ms=7, zorder=5); medio = x[i] < .6 * ax.get_xlim()[1]
    nota((x[i], y[i]), (18 if medio else -18, 14), f'Rotura: {es(y[i], 0)} N · {es(y[i] / 9.81, 1)} kg', ROJO, 'left' if medio else 'right')
    if i > 1 or y[1] < .97 * y[i]:
        nota((x[1], y[1]), (22, -18), f'Empieza el daño: {es(y[1], 0)} N · {es(y[1] / 9.81, 1)} kg', '#b04a10', 'left')
    if 0 < pedido < ax.get_ylim()[1]:
        ax.axhline(pedido, color=TINTA, lw=1, ls='--'); ax.text(ax.get_xlim()[1], pedido, f'Fuerza pedida: {es(pedido, 0)} N ', ha='right', va='bottom', fontsize=8.5, bbox={'fc': 'white', 'ec': 'none', 'pad': 1, 'alpha': .85}, zorder=6)
    ax.xaxis.set_major_formatter(coma(3)); ax.yaxis.set_major_formatter(coma(1)); guardar(fig, f)
    return {'energia': float(np.trapezoid(y[:i + 1], x[:i + 1])), 'rigidez': float(y[1] / max(x[1], 1e-9)), 'mm_rotura': float(x[i])}


def secuencia(f, ruta, r):
    v, t, de, q = leer_rotura(ruta, r); F = r['cuadros']; n = [c['newtons'] for c in F]; pico = int(np.argmax(n)); ultimo = len(F) - 1; medio = pico + max(1, (ultimo - pico) // 2) if ultimo > pico else max(pico // 2, 0)
    L = np.ptp(v, axis=0).max(); origen = np.array(r['centro']); cara = unidad(origen - v.mean(0) + np.array([.02, -.05, .02]) * L) + np.array([.15, -.35, .25]); mira = mirada(None, cara); d = np.array(r['direccion'])
    momentos = [(0, 'Empieza el daño'), (pico, 'Fuerza máxima'), (min(medio, ultimo), 'La grieta avanza'), (ultimo, 'Rota')] if ultimo > pico else [(0, 'Empieza el daño'), (medio, 'La grieta avanza'), (pico, 'Fuerza máxima'), (ultimo, 'Rota')]
    puntos, objetos = [], []; mapa = plt.get_cmap('YlOrRd')
    for k, (i, _) in enumerate(momentos):
        x = v + q[i, :, :3] * F[i]['escala']; col = np.clip(q[i, :, 3] / 32000, 0, 1); rgb = np.where(col[:, None] > .02, mapa(np.clip(col, 0, 1))[:, :3], [.82, .84, .86])
        if k == 3:
            paleta = np.array([plt.matplotlib.colors.to_rgb(c) for c in ('#c3c9ce', '#e2703a', '#4f8fd6', '#5fae6e', '#b98ad0', '#d8b13c')])
            for j, z in enumerate(r['trozos']):
                if z['suelto']:
                    s = np.array(z['fuerza']) if np.linalg.norm(z['fuerza']) > .1 else unidad(np.array(z['centro']) - origen + 1e-6); x[de == j] += s * L * .16
            rgb = paleta[de % 6]
        m = poli(x, t); m['c'] = (rgb * 255).astype('u1'); objetos.append([(m, {'scalars': 'c', 'rgb': True})]); puntos.append(x)
    V = Vista(np.vstack(puntos), mira); prop = (V.hi - V.lo)[1] / (V.hi - V.lo)[0]; fig = plt.figure(figsize=(9.4, min(9.4 / 4 * prop, 5) + .6)); alto = 1 - .5 / fig.get_figheight()
    for k, ((i, nombre), o) in enumerate(zip(momentos, objetos)):
        ax = fig.add_axes([k * .25, 0, .24, alto]); V.pintar(ax, o, 1000); ax.set_title(f'{"abcd"[k]}) {nombre}\n{es(n[i], 0)} N · {es(n[i] / 9.81, 1)} kg' if k < 3 else f'd) {nombre}\nlos trozos, separados para verlos', fontsize=8.6)
    guardar(fig, f)
    # La zona de la grieta, de cerca y con su escala.
    x = v + q[ultimo, :, :3] * F[ultimo]['escala']; m = poli(x, t); daño = np.clip(q[ultimo, :, 3] / 32000, 0, 1); m['c'] = ((np.where(daño[:, None] > .02, mapa(daño)[:, :3], [.82, .84, .86])) * 255).astype('u1')
    fig = plt.figure(figsize=(9.2, 3.8)); a, b = fig.add_axes([0, 0, .42, .9]), fig.add_axes([.45, 0, .4, .9]); W = Vista(x, mira).pintar(a, [(m, {'scalars': 'c', 'rgb': True})]); triada(a, W); zona = x[daño > .5] if (daño > .5).any() else x; q0 = W.plano(zona); c = (q0.min(0) + q0.max(0)) / 2; lado = max(np.ptp(q0, axis=0).max() * .75, L * .09)
    a.set_title('Recorrido de la grieta', fontsize=8.8); ax = fig.add_axes([.925, .1, .02, .7]); cb = fig.colorbar(plt.cm.ScalarMappable(plt.Normalize(0, 1), mapa), cax=ax); cb.ax.yaxis.set_major_formatter(coma(1)); cb.outline.set_linewidth(.5); ax.set_title('Daño', fontsize=8.5, loc='left', pad=8)
    if 2 * lado > .62 * (W.hi - W.lo).max():
        # La grieta cruza casi toda la pieza: en vez del detalle, la otra cara.
        Vista(x, mira * [-1, -1, 1]).pintar(b, [(m, {'scalars': 'c', 'rgb': True})]); b.set_title('Por el lado contrario', fontsize=8.8); return fig
    a.add_patch(plt.Rectangle(c - lado, 2 * lado, 2 * lado, fill=False, ec=TINTA, lw=1.1, clip_on=False)); C = Vista(x, mira); C.lo, C.hi = c - lado, c + lado; C.centro = c[0] * C.x + c[1] * C.y + (C.centro @ C.n) * C.n; C.pintar(b, [(m, {'scalars': 'c', 'rgb': True})])
    regla = 10 ** np.floor(np.log10(lado)); regla *= 5 if lado / regla > 5 else 2 if lado / regla > 2 else 1; b.plot([c[0] - .9 * lado, c[0] - .9 * lado + regla], [c[1] - .92 * lado] * 2, color=TINTA, lw=2.4); b.text(c[0] - .9 * lado, c[1] - .88 * lado, f'{es(regla, 1)} mm', fontsize=8.5, va='bottom'); b.set_title('Detalle', fontsize=8.8); return fig


# ---------- Seguro con la correa
LADOS = {'fondo': (0, -1), 'abertura': (0, 1), 'izquierda': (-1, 0), 'derecha': (1, 0)}


def esquema_correa(f, piezas, r, lado, centro):
    """Conjunto montado: seguro, botón y correa, con el tirón y las medidas del montaje."""
    v = np.vstack([p['v'] for p in piezas]); d = np.array([*LADOS[lado], 0.]); asiento, bot = r['encaje']['asiento'], r['boton']; c = np.array([*centro, 0.]); Z = np.array([0, 0, 1.]); borde = (v @ d).max(); g = r['grosor']; ang = np.radians(r['angulo']); objetos = []
    for p, col in zip(piezas, ('#cfd4d8', '#e2915f')):
        objetos += con_aristas(poli(p['v'], p['t']), {'color': col})
    acero = {'color': '#9aa3aa', 'specular': .3}; cil = lambda z0, z1, rad: pv.Cylinder(center=c + Z * (z0 + z1) / 2, direction=Z, radius=rad, height=z1 - z0, resolution=60)
    objetos += [(cil(asiento, asiento + 2.6, bot['cabeza'] / 2), acero), (cil(asiento - bot['hueco'], asiento, bot['cuello'] / 2), acero), (cil(asiento - bot['hueco'] - 3, asiento - bot['hueco'], bot['cabeza']), {'color': '#8a5a3a'})]
    eje = np.cross(Z, d); n = c + d * (borde - c @ d); tira = lambda a, b, ar: pv.PolyData(np.array([q + s * eje * 14 + w for w in (0 * ar, -ar * g) for q, s in ((a, -1), (a, 1), (b, 1), (b, -1))]), np.hstack([[4, *q] for q in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0))]))
    sube = d * np.cos(ang) + Z * np.sin(ang); largo = .8 * np.ptp(v, axis=0).max(); objetos += [(tira(c - d * 16, n, Z), {'color': '#7a6350'}), (tira(n, n + sube * largo, unidad(np.cross(sube, eje)) * (1 if np.cross(sube, eje) @ Z > 0 else -1)), {'color': '#7a6350'})]
    todo = np.vstack([v, [n + sube * largo * 1.25, c - Z * (bot['hueco'] + 2)], c + np.array([[14, 14, 8], [-14, -14, 0]])]); fig = plt.figure(figsize=(9.2, 4.3)); a, b = fig.add_axes([0, 0, .5, .95]), fig.add_axes([.52, 0, .48, .9]); iso = unidad(-eje * 1.2 * np.sign((-eje) @ np.array([.7, -.7, 0]) or 1) + d * .7 + Z * .75)
    V = Vista(todo, iso).pintar(a, objetos); triada(a, V); W = Vista(todo, -eje if (-eje) @ np.array([.7, -.7, 0]) >= 0 else eje).pintar(b, objetos); b.set_title('De perfil', color=GRIS, fontsize=8.5, loc='right'); T = r['tension_correa']
    for ax, Q in ((a, V), (b, W)):
        q0, q1 = Q.plano(n + sube * largo), Q.plano(n + sube * largo * 1.32); ax.annotate('', q1, q0, arrowprops={'arrowstyle': '-|>', 'color': ROJO, 'lw': 2.6, 'shrinkA': 0, 'shrinkB': 0, 'mutation_scale': 18}, zorder=6); ax.annotate(f'{es(T, 0)} N\n({es(T / 9.81, 1)} kg)', q1, xytext=(0, 7), textcoords='offset points', color=ROJO, ha='center', va='bottom', fontsize=9.5, fontweight='semibold', annotation_clip=False)
    if r['angulo'] >= 8:
        from matplotlib.patches import Arc
        q, h = W.plano(n), W.plano(d); s = np.sign(h[0]); R = largo * .5; b.plot([q[0], q[0] + s * R * 1.3], [q[1]] * 2, color=GRIS, lw=.8, ls=(0, (4, 3))); b.add_patch(Arc(q, 2 * R, 2 * R, theta1=0 if s > 0 else 180 - r['angulo'], theta2=r['angulo'] if s > 0 else 180, color=GRIS, lw=.9)); m = np.radians(r['angulo'] / 2); b.text(q[0] + s * R * 1.12 * np.cos(m), q[1] + R * 1.12 * np.sin(m), f'{es(r["angulo"], 0)}°', ha='center', va='center', fontsize=9)
    guardar(fig, f)


def vistas_correa(f, piezas, tope, punto):
    v = np.vstack([p['v'] for p in piezas]); k = np.cumsum([0] + [len(p['v']) for p in piezas[:-1]]); D = {'v': v, 't': np.vstack([p['t'] + i for p, i in zip(piezas, k)])}
    cuatro_vistas(f, D, np.concatenate([p['vm'] for p in piezas]), tope, 'MPa', punto, f'{es(tope, 1)} MPa')


# ---------- Comparación
def comparar(f, filas):
    """filas: (nombre, fuerza al límite, fuerza de rotura, fuerza pedida), en N."""
    n = len(filas); fig, ax = plt.subplots(figsize=(9, .62 * n + 1.1)); y = np.arange(n)[::-1]; ax.grid(axis='x', color=REJA, lw=.7); ax.set_axisbelow(True); tope = max(max(x or 0 for x in q[1:]) for q in filas); usados = set()
    for yy, (nombre, lim, rot, ped) in zip(y, filas):
        dos = lim and rot
        for valor, col, dy, etiqueta in ((lim, AZUL, .19 if dos else 0, 'Límite de resistencia'), (rot, ROJO, -.19 if dos else 0, 'Rotura')):
            if valor:
                ax.barh(yy + dy, valor, .32 if dos else .46, color=col, label=None if etiqueta in usados else etiqueta); usados.add(etiqueta); ax.text(valor + tope * .008, yy + dy, f'{es(valor, 0)} N · {es(valor / 9.81, 1)} kg', va='center', fontsize=8.3)
        if ped:
            ax.plot([ped] * 2, [yy - .42, yy + .42], color=TINTA, lw=2, label=None if 'p' in usados else 'Fuerza pedida'); usados.add('p')
    ax.set_yticks(y, [q[0] for q in filas], color=TINTA); ax.tick_params(axis='y', length=0); ax.set_xlim(0, tope * 1.17); ax.set_ylim(-.6, n - .4); ax.set_xlabel('Fuerza (N)'); ax.xaxis.set_major_formatter(coma(2)); ax.legend(frameon=False, fontsize=8.5, ncol=3, loc='lower left', bbox_to_anchor=(0, 1)); guardar(fig, f)


def curvas_juntas(f, lista):
    fig, ax = plt.subplots(figsize=(9, 3.9)); ax.grid(color=REJA, lw=.7); ax.set_axisbelow(True); col = [AZUL, NARANJA, '#2e7d32', '#7b4fa3', '#a8871a', '#0f8a8a', '#b03a6b', '#5d666e']; estilos = ['-', '--', ':']
    for k, (nombre, c) in enumerate(lista):
        c = np.array(c); x, y = np.r_[0, c[:, 0]], np.r_[0, c[:, 1]]; i = int(np.argmax(y)); ax.plot(x, y, color=col[k % 8], ls=estilos[k // 8 % 3], lw=2, label=nombre); ax.plot(x[i], y[i], 'o', color=col[k % 8], ms=6)
    ax.set_xlabel('Desplazamiento del punto de carga (mm)'); ax.set_ylabel('Fuerza (N)'); ax.set_ylim(0); ax.xaxis.set_major_formatter(coma(3)); ax.yaxis.set_major_formatter(coma(1)); ax.legend(frameon=False, fontsize=8.5, loc='upper left', bbox_to_anchor=(1.01, 1)); guardar(fig, f)

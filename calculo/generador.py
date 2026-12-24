"""Genera un seguro BassDojo a partir de sus medidas. Procede del build.py de la v5.3 y, con los valores por defecto,
da la misma pieza. Cada prototipo se comprueba: que monta, gira, cierra y deja pasar la cabeza del botón."""
import json
from pathlib import Path
import manifold3d as m
import numpy as np
import shapely
import trimesh
from shapely.affinity import rotate, translate
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union
from comun import Peticion, es

PARAMETROS = {p['id']: (p['nombre'], p['min'], p['max'], p['defecto']) for p in json.loads((Path(__file__).parent / 'parametros.json').read_text())}
MARCA = json.loads((Path(__file__).parent / 'marca.json').read_text())
ARTE = shapely.from_wkt(MARCA['arte']) | shapely.from_wkt(MARCA['letra'])
X, Y = -14.4, 15.2
E = 1.2
RAIZ = -3.55  # donde nace la lengüeta


def leer(p):
    v = {}
    for k, (nombre, lo, hi, defecto) in PARAMETROS.items():
        try:
            v[k] = float(p.get(k, defecto))
        except (TypeError, ValueError):
            v[k] = np.nan
        if not lo - 1e-9 <= v[k] <= hi + 1e-9:
            raise Peticion(f'{nombre}: tiene que estar entre {es(lo)} y {es(hi)} mm.')
    extra = set(p) - set(PARAMETROS)
    if extra:
        raise Peticion(f'Medidas desconocidas: {", ".join(sorted(extra))}. Hay: {", ".join(PARAMETROS)}.')
    return v


def disco(x, y, r):
    return Point(x, y).buffer(r, quad_segs=40)


def solido(p, z, h):
    lazos = []
    for g in getattr(p, 'geoms', [p]):
        g = orient(g, 1); lazos.extend(np.array(r.coords)[:-1] for r in [g.exterior, *g.interiors])
    return m.CrossSection(lazos).extrude(h).translate((0, 0, z))


def cono(x, y, z, h, r0, r1):
    return m.Manifold.cylinder(h, r0, r1, 96).translate((x, y, z))


def silueta_pestillo(tl, extra, corte, gw=0, hueco=1.96):
    g = box(X - 4.9, Y - 4.7, -3, Y + 4.7).buffer(-4.4).buffer(4.4) | box(-10, Y - 3.55 - extra, 15.2 + tl, Y + 3.1).buffer(-.6).buffer(.6)
    diente = Polygon([(12.48 + tl, Y + 2.6), (12.48 + tl, Y + 4.55), (13.14 + tl, Y + 4.55), (15.2 + tl, Y + 2.96), (15.2 + tl, Y + 2.6)])
    pulsador = box(5.2, Y + 2.55, 8.85, Y + 4.45).buffer(-.44).buffer(.44)
    g = (g | diente | pulsador).buffer(.22).buffer(-.22)
    g -= LineString([(X, Y), (X + (6.4 if corte else 6.2), Y)]).buffer(2.8)
    # La espina inferior es rígida. La lengüeta superior cede solo al entrar y salir.
    redondeo = min(.95, hueco / 2 - .03); g -= box(RAIZ, Y + 1.84 - hueco, 18, Y + 1.84).buffer(-redondeo).buffer(redondeo)
    g = g.buffer(-.16).buffer(.16).simplify(.008)
    if gw > 0:
        g |= box(9.4, Y - 3.55 - extra - gw, 15.2 + tl, Y - 3.0).buffer(-.12).buffer(.12) | box(9.4, Y + 2.6, 12.48 + tl, Y + 3.1 + gw).buffer(-.12).buffer(.12)
        g = g.buffer(-.16).buffer(.16).simplify(.008)
    if corte:
        g &= Polygon([(-30, Y - 10), (15.9, Y - 10), (15.9, Y - 3.7), (16.66, Y - .35), (16.66, Y), (16.08, Y + 3.1), (14.84, Y + 4.55), (14.84, Y + 10), (-30, Y + 10)])
    return g


def malla(s):
    # Se quitan los triángulos degenerados (menos de 2 micras): si no, la malla del STL no queda cerrada.
    for tol in (0, .002, .004, .008):
        q = (s.simplify(tol) if tol else s).to_mesh(); t = trimesh.Trimesh(np.asarray(q.vert_properties[:, :3], 'f4'), q.tri_verts); t.merge_vertices(); t.update_faces(t.nondegenerate_faces())
        if t.is_volume:
            break
    return t


def generar(p):
    """Devuelve las piezas en su sitio y para imprimir, y la lista de problemas encontrados."""
    v = leer(p); h, w, gp, extra, tl = v['asiento'], v['ranura'], v['pestillo_grosor'], v['pestillo_extra'], v['diente']; sube = gp - 3.6; corte = tl > 1.2
    exterior = disco(0, 0, 17.4) | box(-18.5, 0, -1, 18.3 + E).buffer(-4).buffer(4) | box(1, 0, 16.3, 21.6 + E).buffer(-1.1).buffer(1.1) | box(-12, -5, 12, 12)
    exterior = exterior.buffer(1.4).buffer(-1.4).simplify(.015)
    canal = box(-.1, 0, .1, 30).buffer(9.25, quad_segs=40)

    # --- Pestillo
    corrido = 6.4 if corte else 6.2
    silueta = silueta_pestillo(tl, extra, corte, v['ajuste_tunel'], v['hueco_lengueta']); bisel = m.Manifold.batch_hull([cono(x, Y, 2.3, .88, 3.58, 2.70) for x in (X, X + corrido)])
    pestillo = solido(silueta, 2.4, gp) - bisel
    pestillo -= solido(Polygon([(-4.5, Y - 1.85), (-2.5, Y - 3.0), (-2.5, Y - 2.25), (2.2, Y - 2.25), (2.2, Y - 1.45), (-2.5, Y - 1.45), (-2.5, Y - .70)]), 2 + gp, 1)
    for x in (5.9, 7.05, 8.2):
        pestillo -= solido(box(x - .18, Y + 2.47, x + .18, Y + 3.94).buffer(.10), 2 + gp, 1)

    # --- Eje con tapón a presión y túnel, a la altura que pida el pestillo
    hr = 1.25
    eje = solido(disco(X, Y, 2.48), 2.1, 4.2 + sube) + cono(X, Y, 2.2, .9, 3.35, 2.45) - solido(disco(X, Y, hr), 2.8, 3.6 + sube) - cono(X, Y, 5.9 + sube, .42, hr, hr + .4)
    tapon = (cono(X, Y, 6.3, 1.402, 4.6, 4.6) + cono(X, Y, 7.7, .4, 4.6, 4.2) + cono(X, Y, 3.299, 3.1, 1.2, 1.2) + cono(X, Y, 3.0, .3, .9, 1.2)).translate((0, 0, sube))
    tunel = solido(box(10.2, 6.65 + E - extra, 15.9, 21.3 + E).buffer(-.85).buffer(.85), 2.1, 6.3 + sube) - solido((box(9, 10.0 + E - extra, 17, 17.6 + E) | box(12.05, 15 + E, 17, 19 + E)).buffer(-.38).buffer(.38), 2.4, 4.2 + sube)

    # --- Cuerpo
    r = w / 2
    base = exterior - (Point(0, 0).buffer(r, quad_segs=48) | box(-r, 0, r, 30))
    base = base.buffer(-1.25, quad_segs=16).buffer(1.25, quad_segs=16).simplify(.008)
    aro = base - canal; arte = ARTE & aro.buffer(-.05)
    cuerpo = solido(base, 0, h) + solido(aro, h - .2, 2.6 - h + .2 - .2) + solido(arte, 2.2, .8) + eje + tunel
    for signo, punta in ((-1, 18.3 + E), (1, 21.6 + E)):
        cuna = solido(Polygon([(punta - 6, h), (punta - .6, 1.2), (punta + 1, 1.2), (punta + 1, 4), (punta - 6, 4)]), 0, 9.35)
        if h > 1.2:
            cuerpo -= cuna.rotate((90, 0, 90)).translate((-9.35 if signo < 0 else 0, 0, 0))
    nervio = (canal.buffer(v['nervio_ancho']) - canal) & box(-20, -20, 20, 9.3)
    nervio -= arte.buffer(.45); nervio -= disco(X, Y, 11.45)
    # Se deja libre todo el barrido del pestillo: abierto, girando, desplazado y pulsado.
    s = silueta_pestillo(1, extra, False)
    barrido = [translate(rotate(translate(s, -X - d, -Y), a, origin=(0, 0)), X, Y) for d, a in [(0, 0)] + [(6.2, i * 3) for i in range(61)] + [(6.2 - i / 2, 90) for i in range(13)] + [(3.1, i * 3) for i in range(30, 46)] + [(d / 5, 0) for d in range(32)]]
    barrido.append(translate(shapely.segmentize(s, .3).buffer(1.3), 0, -1.2))
    nervio -= unary_union(barrido).buffer(.35)
    nervio = nervio.buffer(-.44).buffer(.44).simplify(.009)
    if not nervio.is_empty:
        cuerpo += solido(max(getattr(nervio, 'geoms', [nervio]), key=lambda g: g.area), 2.2, v['nervio_alto'] - 2.2)

    # --- Comprobaciones de siempre: sin choques al abrir, girar y montar, y la cabeza de 18 mm pasa
    problemas = []
    pose = lambda d, a: pestillo.translate((-X - d, -Y, 0)).rotate((0, 0, a)).translate((X, Y, 0))
    choca = lambda a, b: (a ^ b).volume() > 1e-3
    if any(choca(cuerpo, pose(corrido, a)) for a in range(0, 91, 2)):
        problemas.append('El pestillo choca con el cuerpo al girar.')
    if any(choca(cuerpo, pose(corrido - i * .1, 90)) for i in range(33)) or any(choca(cuerpo, pose(3.1, a)) for a in range(90, 136, 3)):
        problemas.append('El pestillo no se puede montar en el eje.')
    if choca(cuerpo, pestillo):
        problemas.append('El pestillo cerrado choca con el cuerpo.')
    if choca(tapon, pestillo) or choca(tapon, pose(corrido, 0)) or choca(tapon, pose(corrido, 90)):
        problemas.append('El tapón aprieta el pestillo.')
    if any(choca(cuerpo + pose(corrido, 90), solido(disco(0, y, 9), h + .1, 7 + sube)) for y in range(0, 35, 2)):
        problemas.append('Una cabeza de 18 mm no pasa al ponerlo.')
    if v['hueco_lengueta'] < 1.35:
        problemas.append('La lengüeta se queda sin sitio para ceder al pulsar: le hacen falta 1,2 mm.')
    piezas = {'cuerpo': cuerpo, 'pestillo': pestillo, 'tapon': tapon}
    piezas_ = {n: malla(s) for n, s in piezas.items()}
    problemas += [f'La malla de «{n}» no queda cerrada.' for n, t in piezas_.items() if not t.is_volume]
    for n, s in piezas.items():
        if s.is_empty() or len(s.decompose()) != 1:
            problemas.append(f'La pieza «{n}» sale partida.')
    suelto = pestillo.translate((0, -Y, -2.4)); boca_abajo = tapon.translate((-X, -Y, -8.1 - sube)).rotate((180, 0, 0))
    impresion = cuerpo + suelto.translate((0, 31, 0)) + boca_abajo.translate((0, 45, 0))
    return v, piezas_, malla(impresion), problemas

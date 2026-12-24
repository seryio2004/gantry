"""Utilidades compartidas: mallas, montajes y salida."""
import json, os
from pathlib import Path
import numpy as np
import trimesh

RAIZ = Path(os.environ.get('MODELOS', '/modelos')).resolve()


class Peticion(ValueError):
    """Error que se enseña tal cual a quien pidió el ensayo."""


def ruta(rel):
    if not isinstance(rel, str):
        raise Peticion('La ruta de la pieza tiene que ser un texto.')
    p = (RAIZ / rel).resolve()
    if RAIZ not in p.parents or not p.is_file() or p.suffix.lower() not in ('.stl', '.obj'):
        raise Peticion(f'No existe la pieza «{rel}».')
    return p


def malla(rel):
    m = trimesh.load(ruta(rel), force='mesh')
    if not len(m.faces):
        raise Peticion(f'«{rel}» no tiene geometría.')
    m.merge_vertices()
    return m


def numeros(v, n, que):
    try:
        a = np.array(v, float)
    except (TypeError, ValueError):
        a = np.array(np.nan)
    if a.shape != (n,) or not np.isfinite(a).all():
        raise Peticion(f'{que}: hacen falta {n} números.')
    return a


def giro(g):
    return trimesh.transformations.euler_matrix(*np.radians(g), 'sxyz')


def mover(v):
    return trimesh.transformations.translation_matrix(v)


def es(x, n=1):
    """Número con coma decimal y sin ceros de más."""
    t = f'{x:.{n}f}'
    return (t.rstrip('0').rstrip('.') if '.' in t else t).replace('.', ',')


def guardar(salida, resultado):
    (Path(salida) / 'resultado.json').write_text(json.dumps(resultado, ensure_ascii=False, allow_nan=False, default=lambda x: x.item()))

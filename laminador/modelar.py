"""Modelado con código: OpenSCAD escribe la pieza y aquí se comprueba que sea un sólido imprimible."""
import hashlib, re, subprocess, tempfile, unicodedata
from pathlib import Path
import trimesh
from perfiles import Peticion

PIEZAS = Path('/piezas')


def limpio(n):
    n = unicodedata.normalize('NFD', str(n or 'pieza')).encode('ascii', 'ignore').decode()
    return re.sub(r'[^A-Za-z0-9]+', '-', n).strip('-').lower()[:50] or 'pieza'


def valor(v):
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, (int, float)): return repr(v)
    if isinstance(v, str): return '"' + v.replace('\\', '\\\\').replace('"', '\\"') + '"'
    if isinstance(v, list): return '[' + ','.join(map(valor, v)) + ']'
    raise Peticion('Los parámetros solo pueden ser números, textos, sí/no o listas.')


def modelar(p):
    codigo = p.get('codigo')
    if not codigo and p.get('partir_de'):
        f = (PIEZAS / Path(str(p['partir_de'])).name).with_suffix('.scad')
        if not f.is_file(): raise Peticion(f'«{p["partir_de"]}» no se hizo aquí, así que no tiene código que cambiar.')
        codigo = f.read_text()
    if not isinstance(codigo, str) or not codigo.strip(): raise Peticion('Falta el código de OpenSCAD.')
    if len(codigo) > 200_000: raise Peticion('El código pasa de 200 KB.')
    par = p.get('parametros') or {}
    if not isinstance(par, dict): raise Peticion('«parametros» tiene que ser un objeto {nombre: valor}.')
    for k in par:
        if not re.fullmatch(r'\$?[A-Za-z_]\w*', k): raise Peticion(f'«{k}» no vale como nombre de parámetro.')
    # Los parámetros se escriben al final: en OpenSCAD manda la última asignación, y así el archivo guardado ya los lleva.
    if par: codigo = codigo.rstrip() + '\n\n// Medidas pedidas\n' + ''.join(f'{k} = {valor(v)};\n' for k, v in par.items())
    with tempfile.TemporaryDirectory() as td:
        a, b = Path(td) / 'pieza.scad', Path(td) / 'pieza.stl'; a.write_text(codigo)
        try: r = subprocess.run(['openscad', '-o', str(b), str(a)], capture_output=True, text=True, timeout=150, cwd=td, env={'PATH': '/usr/bin:/bin', 'HOME': '/tmp', 'OPENSCADPATH': '/modelos', 'LC_ALL': 'C.UTF-8'})
        except subprocess.TimeoutExpired: raise Peticion('OpenSCAD ha tardado más de dos minutos y medio. Baja $fn o evita minkowski().')
        dicho = [l for l in r.stderr.splitlines() if l.startswith(('ERROR', 'WARNING', 'ECHO')) and 'was overwritten' not in l]
        if r.returncode or not b.exists(): raise Peticion('OpenSCAD no ha podido: ' + ' | '.join(l.replace(str(a), 'pieza.scad') for l in (dicho or r.stderr.splitlines()[-4:]))[:900])
        m = trimesh.load(b, force='mesh')
        if not len(m.faces): raise Peticion('El código no genera ningún volumen.')
        datos = m.export(file_type='stl')
    f = f'{limpio(p.get("nombre"))}-{hashlib.sha1(datos).hexdigest()[:8]}'
    if len(list(PIEZAS.iterdir())) > 600: raise Peticion('Hay demasiados archivos en _piezas.')
    (PIEZAS / f'{f}.stl').write_bytes(datos); (PIEZAS / f'{f}.scad').write_text(codigo)
    avisos = [l.replace(str(a), 'pieza.scad') for l in dicho][:12]
    if not m.is_watertight: avisos.append('La malla tiene huecos: revisa caras que solo se tocan por una arista.')
    trozos = len(m.split(only_watertight=False))
    if trozos > 1: avisos.append(f'Son {trozos} cuerpos separados. Si tenía que ser una pieza, no se están tocando.')
    if m.bounds[0][2] < -.01 or m.bounds[0][2] > .01: avisos.append(f'La base está en Z = {m.bounds[0][2]:.2f}. No importa: al laminar se apoya en la cama.')
    return dict(ruta=f'_piezas/{f}.stl', medidas=[round(float(v), 2) for v in m.extents], volumen=round(abs(float(m.volume)) / 1000, 3), cerrada=bool(m.is_watertight), cuerpos=trozos, avisos=avisos)

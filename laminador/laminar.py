"""Lamina con ElegooSlicer: coloca la pieza, monta los tres perfiles, llama al programa oficial y lee lo que dice."""
import json, re, shutil, subprocess, tempfile
from pathlib import Path
import numpy as np
import trimesh
import perfiles as pf
from perfiles import Peticion, uno

MODELOS = Path('/modelos')
# Qué eje de la pieza original queda hacia arriba en la cama.
ARRIBA = {'z': (0, 0, 1), '-z': (0, 0, -1), 'x': (1, 0, 0), '-x': (-1, 0, 0), 'y': (0, 1, 0), '-y': (0, -1, 0)}
# «capa» va como fracción de la boquilla. Lo que no se dice queda como en el perfil del fabricante.
RECETAS = {
    'equilibrada': dict(nombre='Equilibrada', capa=.5, paredes=3, relleno=15, patron='gyroid', solidas=4),
    'rapida': dict(nombre='Rápida', capa=.7, paredes=2, relleno=10, patron='grid', solidas=3),
    'economica': dict(nombre='Económica', capa=.6, paredes=2, relleno=6, patron='gyroid', solidas=3),
    'fuerte': dict(nombre='Resistente', capa=.5, paredes=6, relleno=45, patron='gyroid', solidas=6),
    'fina': dict(nombre='Buen acabado', capa=.3, paredes=3, relleno=15, patron='gyroid', solidas=6),
}
PATRONES = ['gyroid', 'grid', 'cubic', 'honeycomb', 'rectilinear', 'lightning', 'triangles', 'adaptivecubic', 'concentric']


def ruta(rel, ext=('.stl', '.obj')):
    p = (MODELOS / str(rel)).resolve()
    if MODELOS not in p.parents or not p.is_file() or p.suffix.lower() not in ext:
        raise Peticion(f'No existe «{rel}».')
    return p


def malla(rel):
    m = trimesh.load(ruta(rel), force='mesh')
    if not len(m.faces):
        raise Peticion(f'«{rel}» no tiene geometría.')
    return m


def colocar(m, arriba='z', giro=0):
    if arriba not in ARRIBA:
        raise Peticion(f'«arriba» tiene que ser uno de estos: {", ".join(ARRIBA)}.')
    m = m.copy()
    m.apply_transform(trimesh.geometry.align_vectors(ARRIBA[arriba], (0, 0, 1)))
    if giro:
        m.apply_transform(trimesh.transformations.rotation_matrix(np.radians(float(giro)), (0, 0, 1)))
    a, b = m.bounds
    m.apply_translation([-(a[0] + b[0]) / 2, -(a[1] + b[1]) / 2, -a[2]])
    return m


def cama(maq):
    p = np.array([[float(v) for v in q.split('x')] for q in maq['printable_area']])
    return p.min(0).tolist() + p.max(0).tolist() + [uno(maq.get('printable_height'), 200)]


def orientaciones(m, angulo=45):
    """Las seis posturas rectas, medidas: cuánto apoya, cuánto queda en voladizo y qué altura tiene."""
    r = []
    for k in ARRIBA:
        c = colocar(m, k)
        z, n, a = c.triangles[:, :, 2], c.face_normals[:, 2], c.area_faces
        suelo = (z.max(1) < .05) & (n < -.95)
        vuela = (n < -np.cos(np.radians(90 - angulo))) & ~suelo
        apoyo, vol = float(a[suelo].sum()), float((a[vuela] * -n[vuela]).sum())
        r.append(dict(arriba=k, capas=k[-1], alto=round(float(c.extents[2]), 1), planta=[round(float(v), 1) for v in c.extents[:2]], apoyo=round(apoyo, 1), voladizo=round(vol, 1)))
    peor = max(x['voladizo'] for x in r) or 1
    total = max(x['apoyo'] for x in r) or 1
    alto = max(x['alto'] for x in r)
    for x in r:
        x['nota'] = round(100 * (.5 * (1 - x['voladizo'] / peor) + .3 * x['apoyo'] / total + .2 * (1 - x['alto'] / alto)), 1)
    return sorted(r, key=lambda x: -x['nota'])


def _num(a, k, lo, hi, tipo=float):
    if a.get(k) in (None, ''):
        return None
    try:
        v = tipo(float(a[k]))
    except (TypeError, ValueError):
        raise Peticion(f'«{k}» tiene que ser un número.')
    if not lo <= v <= hi:
        raise Peticion(f'«{k}» tiene que estar entre {lo} y {hi}.')
    return v


def montar(p):
    """Los tres perfiles oficiales con los ajustes pedidos encima."""
    boq = str(p.get('boquilla') or '0.4').replace(',', '.')
    mar, modelo, nm = pf.maquina(p.get('impresora'), boq)
    maq = dict(pf.resuelto(mar, 'machine', nm))
    d = float(boq)
    receta = p.get('receta') or 'equilibrada'
    if receta not in RECETAS:
        raise Peticion(f'«receta» tiene que ser una de estas: {", ".join(RECETAS)}.')
    rc, a = RECETAS[receta], p.get('ajustes') or {}
    lo, hi = uno(maq.get('min_layer_height'), .08) or .08, uno(maq.get('max_layer_height'), .7 * d) or .7 * d
    capa = _num(a, 'capa', .04, .8) or round(rc['capa'] * d, 2)
    capa = min(max(capa, lo), hi)
    lista = pf.procesos(mar, nm)
    if not lista:
        raise Peticion(f'El fabricante no da ningún proceso para la {modelo} con boquilla de {boq}.')
    defecto = maq.get('default_print_profile')
    pro = dict(min(lista, key=lambda x: (abs(uno(x.get('layer_height'), .2) - capa), x['name'] != defecto, len(x['name']))))
    fil = dict(pf.filamento(mar, nm, p.get('material')))
    paredes = _num(a, 'paredes', 1, 20, int) or rc['paredes']
    relleno = _num(a, 'relleno', 0, 100)
    relleno = rc['relleno'] if relleno is None else relleno
    solidas = _num(a, 'capas_solidas', 0, 50, int)
    solidas = rc['solidas'] if solidas is None else solidas
    patron = a.get('patron') or rc['patron']
    if patron not in PATRONES:
        raise Peticion(f'«patron» tiene que ser uno de estos: {", ".join(PATRONES)}.')
    if relleno >= 100:
        patron = 'rectilinear'
    pro.update(layer_height=f'{capa:g}', wall_loops=str(paredes), sparse_infill_density=f'{relleno:g}%', sparse_infill_pattern=patron,
               top_shell_layers=str(solidas), bottom_shell_layers=str(max(solidas - 1, 0)), enable_arc_fitting='0', timelapse_type='0')
    soportes = a.get('soportes', 'auto')
    if soportes not in ('auto', 'si', 'no', 'arbol', True, False):
        raise Peticion('«soportes» tiene que ser auto, si, arbol o no.')
    pro['enable_support'] = '1' if soportes in ('si', 'arbol', True) else '0'
    if soportes == 'arbol':
        pro['support_type'] = 'tree(auto)'
    borde = _num(a, 'borde', 0, 30)
    if borde is not None:
        pro.update(brim_type='outer_only' if borde else 'no_brim', brim_width=f'{borde:g}')
    v = _num(a, 'velocidad', 20, 150)
    if v:
        for k in ('outer_wall_speed', 'inner_wall_speed', 'sparse_infill_speed', 'internal_solid_infill_speed', 'top_surface_speed', 'gap_infill_speed'):
            if uno(pro.get(k)):
                w = f'{uno(pro[k]) * v / 100:.0f}'
                pro[k] = [w] if isinstance(pro[k], list) else w
    t = _num(a, 'temperatura', 150, 320)
    if t:
        fil.update(nozzle_temperature=[f'{t:.0f}'], nozzle_temperature_initial_layer=[f'{t:.0f}'])
    # Sin decirle la placa, el programa supone una «Cool Plate» y deja la cama casi fría.
    placas = {'Cool Plate': 'cool_plate_temp', 'Engineering Plate': 'eng_plate_temp', 'High Temp Plate': 'hot_plate_temp', 'Textured PEI Plate': 'textured_plate_temp', 'Supertack Plate': 'supertack_plate_temp', 'Textured Cool Plate': 'textured_cool_plate_temp'}
    suya = maq.get('default_bed_type') or ''
    placa = suya if uno(fil.get(placas.get(suya, ''))) and suya != 'Cool Plate' else next((k for k in ('Textured PEI Plate', 'High Temp Plate') if uno(fil.get(placas[k]))), 'High Temp Plate')
    pro['curr_bed_type'] = placa
    tc = _num(a, 'cama', 0, 130)
    if tc is not None:
        fil[placas[placa]] = fil[placas[placa] + '_initial_layer'] = [f'{tc:.0f}']
    for x, tipo in ((maq, 'machine'), (pro, 'process'), (fil, 'filament')):
        x.update(type=tipo); x['from'] = 'system'; x.pop('inherits', None)
    pro['compatible_printers'] = [nm]; fil['compatible_printers'] = [nm]
    for x in (pro, fil):
        x.pop('compatible_printers_condition', None); x.pop('compatible_prints_condition', None)
    ficha = dict(impresora=modelo, placa=placa, boquilla=boq, perfil=pro['name'], filamento=fil['name'], material=(fil.get('filament_type') or [''])[0], receta=receta, receta_nombre=rc['nombre'], capa=capa, paredes=paredes, relleno=relleno, patron=patron, capas_solidas=solidas,
                 soportes=pro['enable_support'] == '1', cama=cama(maq), densidad=uno(fil.get('filament_density'), 1.24), precio_kg=uno(fil.get('filament_cost'), 20) or 20)
    return maq, pro, fil, ficha


def segundos(t):
    return sum(int(n) * dict(d=86400, h=3600, m=60, s=1)[u] for n, u in re.findall(r'(\d+)\s*([dhms])', t))


def laminar(p, destino):
    """Deja pieza.gcode en destino y devuelve la ficha."""
    maq, pro, fil, ficha = montar(p)
    m = malla(p.get('pieza'))
    arriba, giro = p.get('arriba') or 'z', p.get('giro') or 0
    c = colocar(m, arriba, giro)
    x0, y0, x1, y1, alto = ficha['cama']
    if c.extents[0] > x1 - x0 or c.extents[1] > y1 - y0 or c.extents[2] > alto:
        raise Peticion(f'No cabe: mide {" × ".join(f"{v:.1f}" for v in c.extents)} mm y la cama es de {x1 - x0:g} × {y1 - y0:g} × {alto:g}.')
    copias = _num(p, 'copias', 1, 60, int) or 1
    if (p.get('ajustes') or {}).get('soportes', 'auto') == 'auto':
        o = next(x for x in orientaciones(m, 50) if x['arriba'] == arriba)
        ficha['soportes'] = o['voladizo'] > 25
        pro['enable_support'] = '1' if ficha['soportes'] else '0'
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        for n, x in (('m', maq), ('p', pro), ('f', fil)):
            (td / f'{n}.json').write_text(json.dumps(x))
        c.export(td / 'pieza.stl')
        orden = ['/opt/elegoo/bin/elegoo-slicer', '--datadir', str(td / 'datos'), '--load-settings', f'{td}/m.json;{td}/p.json', '--load-filaments', f'{td}/f.json', '--arrange', '1', '--orient', '0', '--slice', '0', '--outputdir', str(td / 'sale'), *[str(td / 'pieza.stl')] * copias]
        (td / 'sale').mkdir(); (td / 'datos').mkdir()
        try:
            r = subprocess.run(orden, capture_output=True, text=True, timeout=240, errors='replace')
        except subprocess.TimeoutExpired:
            raise Peticion('El laminador ha tardado más de cuatro minutos. Prueba con menos copias o una capa más gruesa.')
        salidas = sorted((td / 'sale').glob('*.gcode'))
        if not salidas:
            motivo = ''
            try:
                motivo = json.loads((td / 'sale' / 'result.json').read_text()).get('error_string', '')
            except (OSError, ValueError):
                pass
            print('laminador:', r.returncode, r.stdout[-1500:], r.stderr[-1500:])
            raise Peticion(f'El laminador no ha podido con esta pieza. {motivo}'.strip())
        if len(salidas) > 1:
            raise Peticion(f'{copias} copias no caben en una cama. Pide menos.')
        shutil.copyfile(salidas[0], destino / 'pieza.gcode')
    ficha.update(arriba=arriba, giro=giro, copias=copias, medidas=[round(float(v), 1) for v in c.extents], volumen=round(float(abs(m.volume)) / 1000, 3))
    return ficha

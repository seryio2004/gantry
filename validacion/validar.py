"""Batería de validación. Compara el cálculo de producción con soluciones publicadas y con otros motores:
CalculiX (mismo modelo y con otra malla, de tetraedros cuadráticos hecha por fTetWild) y Akantu (rotura).
Escribe calculo/validacion.json. Los límites (TOPE) son parte de la prueba: no se tocan para que salga bien.
Uso: validacion/lanzar.sh   ·   validar.py <salida.json> [grupo…]"""
import json, os, sys, tempfile, time, traceback
from datetime import date
from pathlib import Path
import numpy as np
import trimesh

AQUI = Path(__file__).resolve().parent; sys.path[:0] = [str(AQUI), os.environ.get('CALCULO', str(AQUI.parent / 'calculo'))]
T = Path(tempfile.mkdtemp()); REAL = Path('/modelos'); os.environ['MODELOS'] = str(T); os.environ.setdefault('MALLAS', str(T / 'mallas'))
import ccx, comun, comprobar, esfuerzo
from solido import Solido, material
PLA = material('PLA'); E, NU = PLA['modulo'], PLA['poisson']

TOPE = {'repetir': .001, 'mismo': .1, 'teoria': 10, 'malla': 15, 'propio': 15, 'contacto': 5, 'resistencia': 20, 'fractura': 15, 'akantu': 20}
NOMBRE = {
    'repetir': ('El mismo cálculo da siempre lo mismo', 'Quince pasadas seguidas de CalculiX con la misma pieza. Caza los fallos que solo aparecen de vez en cuando.'),
    'mismo': ('Mismo modelo resuelto por CalculiX', 'Desplazamientos y tensiones de piezas reales, nodo a nodo. Prueba que el motor propio, que se usa en la rotura y el contacto, resuelve bien las ecuaciones.'),
    'teoria': ('Soluciones de libro', 'Vigas, torsión y concentración de tensiones con fórmula conocida.'),
    'malla': ('La malla no decide el resultado', 'Piezas reales calculadas con la precisión normal y con una malla mucho más fina.'),
    'propio': ('Rigidez del motor de rotura frente a CalculiX', 'Dos programas y dos mallas distintas para la misma pieza y carga. Donde su malla no sirve, tiene que avisar.'),
    'contacto': ('Contacto entre piezas', 'Una viga que llega a un tope, frente a CalculiX con elementos de contacto y a la fórmula.'),
    'resistencia': ('Rotura de piezas sin grieta', 'Barras estiradas a lo largo y entre capas: tienen que romper a resistencia por sección.'),
    'fractura': ('Rotura de probetas con grieta', 'Probetas normalizadas (SENT, DENT y SENB) frente a la mecánica de fractura clásica.'),
    'akantu': ('Las mismas probetas en Akantu', 'Rotura por campo de fase en el motor libre de la EPFL.'),
}
pruebas = []


def anotar(grupo, nombre, unidad, valor, esperado, contra, **extra):
    dif = (valor / esperado - 1) * 100; ok = abs(dif) <= TOPE[grupo]
    pruebas.append({'grupo': grupo, 'nombre': nombre, 'unidad': unidad, 'valor': float(valor), 'esperado': float(esperado), 'contra': contra, 'diferencia': round(float(dif), 5), 'ok': bool(ok), **extra})
    print('ok ' if ok else 'MAL', f'[{grupo}] {nombre}: {valor:.5g} frente a {esperado:.5g} {unidad} ({dif:+.3g} %)', flush=True)


def ensayo(p):
    d = Path(tempfile.mkdtemp()); esfuerzo.ensayo(p, d); return json.loads((d / 'resultado.json').read_text())


PIEZAS = [
    ('Perilla empujada de lado', 'sampler-raspberry-pi/v1/modelos/perilla.stl', [{'cara': 'abajo'}], [{'zona': {'superficie': {'punto': [0, -8, 8]}}, 'fuerza': 50, 'direccion': 'y'}]),
    ('Pestillo, flexión', 'bassdojo-seguro-correa/v5.3/C/modelos/pestillo_CL53.stl', [{'cara': 'izquierda'}], [{'zona': {'cara': 'derecha'}, 'fuerza': 5, 'direccion': 'z'}]),
    ('Cuerpo del seguro, brazo hacia arriba', 'bassdojo-seguro-correa/v5.3/C/modelos/cuerpo.stl', [{'superficie': {'punto': [0, -17, 1]}}], [{'zona': {'superficie': {'punto': [15, 20, 0]}}, 'fuerza': 20, 'direccion': 'z'}]),
    ('Carcasa del sampler, pared lateral', 'sampler-raspberry-pi/v1/modelos/carcasa-base.stl', [{'cara': 'abajo'}], [{'zona': {'cara': 'izquierda'}, 'fuerza': 30, 'direccion': 'x'}]),
]


def preparar():
    for _, f, *_ in PIEZAS:
        (T / f).parent.mkdir(parents=True, exist_ok=True)
        if not (T / f).exists(): (T / f).symlink_to(REAL / f)
    comun.RAIZ = T.resolve(); comun.ruta = lambda rel: T / rel  # las piezas de prueba y las reales conviven
    trimesh.creation.box((60, 10, 5)).export(T / 'viga.stl'); trimesh.creation.box((60, 10, 10)).export(T / 'barra.stl')
    trimesh.boolean.difference([trimesh.creation.box((80, 30, 4)), trimesh.creation.cylinder(5, 10, sections=96)]).export(T / 'agujero.stl')
    muesca = [trimesh.creation.cylinder(4, 10, sections=96, transform=trimesh.transformations.translation_matrix((0, y, 0))) for y in (15, -15)]; trimesh.boolean.difference([trimesh.creation.box((80, 30, 4)), *muesca]).export(T / 'muescas.stl')


def g_mismo():
    from pypardiso import spsolve
    for n, f, a, c in PIEZAS:
        m = comun.malla(f); s = Solido(m, 40000, PLA); P = s.P; mg = np.array([s.dx * .75, s.dx * .75, .02]); fijo = s.piel & np.any([esfuerzo.region(z, P, m.bounds, mg, m, s.dz) for z in a], 0); z = s.piel & esfuerzo.region(c[0]['zona'], P, m.bounds, mg, m, s.dz) & ~fijo
        g = esfuerzo.connected_components(esfuerzo.sp.coo_matrix((np.ones(len(s.ix) * 7), (np.repeat(s.ix[:, 0], 7), s.ix[:, 1:].ravel())), shape=(len(P),) * 2), directed=False)[1]; vivos = np.isin(g, np.unique(g[fijo & s.piel & np.isin(g, np.argmax(np.bincount(g)))])); s.conservar(vivos[s.ix[:, 0]]); s.montar(); fijo &= vivos; z &= vivos  # los cubos sueltos no cuentan, como en producción
        F = np.outer(s.reparto(z), esfuerzo.EJES[c[0]['direccion']]).ravel() * c[0]['fuerza']; l = ~np.repeat(fijo | ~vivos, 3); U = np.zeros(len(F)); U[l] = spsolve(s.K[l][:, l].tocsr(), F[l]); s.tensiones(U, P[fijo]); u, S = ccx.hexaedros(s, fijo, F)
        dif = lambda a, b: 100 + 100 * float(np.linalg.norm(a - b) / np.linalg.norm(b)); anotar('mismo', f'{n}: desplazamientos', '%', dif(U, u.ravel()), 100, f'CalculiX, {len(s.ix)} hexaedros iguales', pieza=f); anotar('mismo', f'{n}: tensiones', '%', dif(s.vm, ccx.von_mises(S)), 100, f'CalculiX, {len(s.ix)} hexaedros iguales', pieza=f)


def g_teoria():
    viga = {'pieza': 'viga.stl', 'fijar': [{'cara': 'izquierda'}]}; I = 10 * 5 ** 3 / 12; fin = {'cara': 'derecha'}
    r = ensayo({**viga, 'cargas': [{'zona': fin, 'fuerza': 10, 'direccion': '-z'}]}); anotar('teoria', 'Viga en voladizo: flecha', 'mm', r['cargas'][0]['desplazamiento_medio'], 10 * 60 ** 3 / (3 * E * I) + 6 / 5 * 10 * 60 / (E / 2 / (1 + NU) * 50), 'Timoshenko')
    anotar('teoria', 'Viga en voladizo: tensión junto a la franja del apoyo', 'MPa', r['tension'], 10 * (60 - r['franja_apoyo']) / (I / 2.5), 'Navier')
    r = ensayo({**viga, 'cargas': [{'zona': fin, 'fuerza': 500, 'direccion': 'tirar'}]}); anotar('teoria', 'Barra estirada: alargamiento', 'mm', r['cargas'][0]['desplazamiento_medio'], 500 * 60 / (E * 50), 'Hooke')
    # Torsión de una barra cuadrada (Saint-Venant): giro = T·L / (0,1406·b⁴·G)
    s = Solido(comun.malla('barra.stl'), 20000, PLA).montar(); P = s.P; a, b = P[:, 0] < -29.99, P[:, 0] > 29.99; w = s.reparto(b); F = np.zeros((len(P), 3)); F[:, 1], F[:, 2] = -P[:, 2] * w, P[:, 1] * w; F *= 1000 / (P[:, 1] * F[:, 2] - P[:, 2] * F[:, 1]).sum()
    u, _ = ccx.hexaedros(s, a, F.ravel()); giro = ((P[b, 1] * u[b, 2] - P[b, 2] * u[b, 1]).sum() / (P[b, 1] ** 2 + P[b, 2] ** 2).sum()); anotar('teoria', 'Barra cuadrada: giro por torsión', 'rad', giro, 1000 * 60 / (.1406 * 1e4 * E / 2 / (1 + NU)), 'Saint-Venant; Roark')
    tira = lambda f: ensayo({'pieza': f, 'precision': 'fina', 'fijar': [{'cara': 'izquierda'}], 'cargas': [{'zona': fin, 'fuerza': 1000, 'direccion': 'x'}]})
    q = 1 - 10 / 30; k = 2 + .284 * q - .6 * q ** 2 + 1.32 * q ** 3; anotar('teoria', 'Placa con agujero: pico de tensión', 'MPa', tira('agujero.stl')['tension_max'], k * 1000 / (20 * 4), 'Peterson, Heywood')
    x = 8 / 30; k = 3.065 - 3.37 * x + .647 * x ** 2 + .658 * x ** 3
    anotar('teoria', 'Placa con dos muescas redondas: pico de tensión', 'MPa', tira('muescas.stl')['tension_max'], k * 1000 / (22 * 4), 'Peterson; Roark')


def g_malla():
    for n, f, a, c in PIEZAS:
        p = {'pieza': f, 'fijar': a, 'cargas': c}; r = ensayo(p); t = ensayo({**p, 'precision': 'fina'}); k = r['motor']
        for q, u in (('desplazamiento', 'mm'), ('tension', 'MPa')):
            clave = 'desplazamiento_max' if q == 'desplazamiento' else q; anotar('malla', f"{n}: {q.replace('tension', 'tensión')}", u, r[clave], t[clave], f"CalculiX, malla fina de {t['motor'].get('tetraedros', 0)} tetraedros", pieza=f)


def g_repetir():
    import tetra
    n, f, a, c = PIEZAS[1]; m = comun.malla(f); t = tetra.Suelta(m, PLA, 14, os.environ['MALLAS']); azar = np.random.default_rng(1); k = t.piel[azar.integers(0, len(t.piel), 60)]; F = azar.normal(size=(60, 3)); F -= F.mean(0); todas = [t.cargar(t.P[k], F, 2, .5, .5)[1] for _ in range(15)]
    peor = max(float(np.abs(S - todas[0]).max() / np.abs(todas[0]).max()) for S in todas); anotar('repetir', 'Tensiones en 15 pasadas', '%', 100 + 100 * peor, 100, f'CalculiX, {len(t.T)} tetraedros')


notas = {}
def g_propio():
    # Solo se le pide la rigidez, que es de lo que vive la rotura. Las tensiones de sus cubos no se usan: se anota cuánto fallan.
    for n, f, a, c in PIEZAS[:3]:
        r = ensayo({'pieza': f, 'fijar': a, 'cargas': c}); k = r['motor']['contraste']
        anotar('propio', f'{n}: desplazamiento', 'mm', r['desplazamiento_max'] * (1 + k['desplazamiento'] / 100), r['desplazamiento_max'], 'CalculiX, tetraedros', pieza=f); notas[n] = k['tension']
    # Pared más fina que la malla de cubos: aquí no se pide que acierte, sino que lo diga.
    n, f, a, c = PIEZAS[3]; r = ensayo({'pieza': f, 'fijar': a, 'cargas': c}); avisa = any('no coinciden' in x for x in r['avisos']); anotar('propio', f'{n}: avisa de que su malla no sirve', '', 1 if avisa else 0, 1, 'Pared de 1,45 mm', pieza=f)


def g_contacto():
    import anclaje
    b = Solido(comun.malla('viga.stl'), 9000, PLA).montar(); P = b.P; punta = np.flatnonzero(P[:, 0] > 29.99); fijo = P[:, 0] < -29.99; abajo = punta[P[punta, 2] < -2.49]; F = np.zeros(3 * len(P)); F[3 * punta + 2] = -10 / len(punta)
    C = anclaje.Contactos(len(P)); [C.poner(i, [0, 0, -1], 1., 5000) for i in abajo]; u, f = anclaje.Flexible(b.K + anclaje.sp.diags(np.repeat(fijo, 3) * 1e7)).preparar([C.matriz()]).resolver(F, *C.matriz())[:2]
    # En CalculiX, un elemento GAPUNI por nodo del borde, hasta un punto fijo 1 mm más abajo.
    n, ne = len(P), len(b.ix); txt = ccx.modelo(P, b.ix[:, ccx.ORDEN], 'C3D8', E, NU, [(i, g) for i in np.flatnonzero(fijo) for g in range(3)], F)
    nod = '\n'.join(f'{n + 1 + k},{P[i, 0]:.9g},{P[i, 1]:.9g},{P[i, 2] - 1:.9g}' for k, i in enumerate(abajo)); gap = '\n'.join(f'*ELEMENT, TYPE=GAPUNI, ELSET=G{k}\n{ne + 1 + k},{i + 1},{n + 1 + k}\n*GAP, ELSET=G{k}\n1.,0.,0.,-1.,,5000.' for k, i in enumerate(abajo))
    txt = txt.replace('*ELEMENT, TYPE=C3D8, ELSET=E', f'*NODE, NSET=N\n{nod}\n*ELEMENT, TYPE=C3D8, ELSET=E', 1).replace('*MATERIAL, NAME=M', gap + '\n*MATERIAL, NAME=M', 1).replace('*STEP\n', '\n'.join(f'{n + 1 + k},1,3' for k in range(len(abajo))) + '\n*STEP, NLGEOM\n', 1)
    U, _ = ccx.ejecutar(txt, n + len(abajo)); medio = U[abajo, 2].mean(); anotar('contacto', 'Viga contra un tope: descenso de la punta', 'mm', -u.reshape(-1, 3)[abajo, 2].mean(), -medio, 'CalculiX, GAPUNI')
    anotar('contacto', 'Viga contra un tope: fuerza en el tope', 'N', f.sum(), 5000 * np.maximum(-U[abajo, 2] - 1, 0).sum(), 'CalculiX, GAPUNI')


def g_resistencia():
    import rotura
    for nombre, medidas, eje, k in (('Barra estirada a lo largo', (30, 8, 4), [1., 0, 0], 'resistencia'), ('Barra estirada entre capas', (8, 8, 20), [0, 0, 1.], 'entre_capas')):
        for mat in ('PLA', 'PA'):
            M = material(mat); m = trimesh.creation.box(medidas); s = Solido(m, 2600, M).montar(); P = s.P; e = int(np.argmax(eje)); a, b = P[:, e] < m.bounds[0, e] + 1e-3, P[:, e] > m.bounds[1, e] - 1e-3
            pico = rotura.Rotura(s, np.outer(s.reparto(b), eje).ravel(), fijos=a, protegido=P[a | b]).correr(1, a, b)[3]; anotar('resistencia', f"{nombre}, {M['nombre']}", 'N', pico, M[k] * np.delete(medidas, e).prod(), 'Resistencia por sección')


PROBETAS = {'SENT 0,25': (40, 80, 10, 0), 'SENT 0,4': (40, 80, 16, 0), 'SENT 0,5': (40, 80, 20, 0), 'DENT 0,25': (40, 80, 10, 1), 'SENB 0,3': (20, 90, 6, 0), 'SENB 0,5': (20, 90, 10, 0)}
def g_fractura():
    import rotura_casos as R, akantu_rotura as A
    curvas = {}
    for n, (W, H, a, dos) in PROBETAS.items():
        r = R.correr(R.placa(W, H, 4, a, 1.4, dos), R.flexion(80) if n.startswith('SENB') else R.traccion); caso = A.CASOS[n]; anotar('fractura', f'{n}, PLA', 'N', r['pico'], caso[5], 'Tada, Paris e Irwin; ASTM E399')
        d = json.loads((Path(os.environ['AKANTU']) / f"{n.replace(' ', '-').replace(',', '')}.json").read_text()); anotar('akantu', f'{n}, PLA', 'N', r['pico'], d['pico'], 'Akantu 5.0.7'); pruebas[-1]['teoria'] = caso[5]


if __name__ == '__main__':
    preparar(); destino = Path(sys.argv[1]); t0 = time.time(); fallos = 0; pedidos = sys.argv[2:] or ['repetir', 'mismo', 'teoria', 'malla', 'propio', 'contacto', 'resistencia', 'fractura']
    for g in pedidos:
        try: globals()[f'g_{g}']()
        except Exception: traceback.print_exc(); fallos += 1; pruebas.append({'grupo': g, 'nombre': 'No se pudo ejecutar', 'unidad': '', 'valor': 0, 'esperado': 0, 'contra': '', 'diferencia': 999, 'ok': False})
    if destino.is_file() and sys.argv[2:]:
        # Una pasada parcial completa la anterior, solo si el motor es el mismo.
        v = json.loads(destino.read_text())
        if v['huella'] == comprobar.huella():
            nuevos = {x['grupo'] for x in pruebas} | set(pedidos); pruebas = [x for g in v['grupos'] for x in g['pruebas'] if x['grupo'] not in nuevos and x['nombre'] != 'No se pudo ejecutar'] + pruebas; notas = notas or v['tension_cubos']
        else:
            sys.exit('El motor ha cambiado: hay que pasar la batería entera.')
    grupos = [{'id': g, 'nombre': n, 'que': q, 'tope': TOPE[g], 'total': len(l), 'superadas': sum(x['ok'] for x in l), 'peor': max(abs(x['diferencia']) for x in l), 'pruebas': l} for g, (n, q) in NOMBRE.items() if (l := [x for x in pruebas if x['grupo'] == g and x['nombre'] != 'No se pudo ejecutar' or x['grupo'] == g and fallos])]
    destino.write_text(json.dumps({'fecha': date.today().strftime('%d/%m/%Y'), 'motores': {'CalculiX': ccx.version(), 'Akantu': '5.0.7', 'fTetWild': 'pytetwild 0.4.2'}, 'total': len(pruebas), 'superadas': sum(x['ok'] for x in pruebas), 'huella': comprobar.huella(), 'segundos': round(time.time() - t0), 'grupos': grupos, 'tension_cubos': notas}, ensure_ascii=False, indent=1))
    print(sum(x['ok'] for x in pruebas), 'de', len(pruebas), 'en', round(time.time() - t0), 's'); sys.exit(fallos > 0 or not all(x['ok'] for x in pruebas))

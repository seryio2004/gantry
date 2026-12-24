"""Comprueba el motor contra casos con solución conocida. Uso: python pruebas.py"""
import json, os, sys, tempfile
from pathlib import Path
import trimesh

T = Path(tempfile.mkdtemp()); os.environ['MODELOS'] = str(T)
from comun import Peticion
import numpy as np
import anclaje, esfuerzo, tolerancias
from solido import Solido, material


def correr(f, p):
    f.ensayo(p, T); return json.loads((T / 'resultado.json').read_text())


def cerca(nombre, valor, esperado, tol):
    ok = abs(valor - esperado) <= tol * abs(esperado) + 1e-9
    print('ok ' if ok else 'MAL', f'{nombre}: {valor:.4g} (esperado {esperado:.4g})'); return ok


# Viga empotrada de 60 × 10 × 5 mm con 10 N en la punta: flecha = F L³ / 3 E I
trimesh.creation.box((60, 10, 5)).export(T / 'viga.stl')
viga = {'pieza': 'viga.stl', 'fijar': [{'cara': 'izquierda'}]}
I = 10 * 5 ** 3 / 12
r1 = correr(esfuerzo, {**viga, 'cargas': [{'zona': {'cara': 'derecha'}, 'fuerza': 10, 'direccion': '-z'}]})
r2 = correr(esfuerzo, {**viga, 'cargas': [{'zona': {'cara': 'derecha'}, 'desplazamiento': 1, 'direccion': '-z'}]})
r3 = correr(esfuerzo, {**viga, 'cargas': [{'zona': {'cara': 'derecha'}, 'fuerza': 500, 'direccion': 'tirar'}]})
# Bloque con un hueco de 0,30 mm por lado en X y 0,20 en Y
marco = trimesh.boolean.difference([trimesh.creation.box((30, 30, 10)), trimesh.creation.box((10.6, 10.4, 12))])
marco.export(T / 'marco.stl'); trimesh.creation.box((10, 10, 10)).export(T / 'taco.stl')
par = lambda x: {'piezas': [{'id': 'marco', 'archivo': 'marco.stl'}, {'id': 'taco', 'archivo': 'taco.stl', 'posicion': [x, 0, 0]}]}
h = correr(tolerancias, par(0))['parejas'][0]; s = correr(tolerancias, par(.4))['parejas'][0]
# La misma viga con un tope rígido 1 mm por debajo de la punta: el tope aguanta lo que la viga ya no necesita, F − 3EI/L³
b = Solido(esfuerzo.malla('viga.stl'), 9000, material('PLA')).montar(); P = b.P; punta = np.flatnonzero(P[:, 0] > 29.99)
fijo = np.flatnonzero(P[:, 0] < -29.99); K = b.K + anclaje.sp.diags(np.repeat(np.isin(np.arange(len(P)), fijo), 3) * 1e7)
F = np.zeros(3 * len(P)); F[3 * punta + 2] = -10 / len(punta); C = anclaje.Contactos(len(P))
for i in punta[P[punta, 2] < -2.49]:
    C.poner(i, [0, 0, -1], 1., 5000)
tope = anclaje.Flexible(K).preparar([C.matriz()]).resolver(F, *C.matriz())[1].sum()
todo = [
    cerca('Fuerza en un tope (N)', tope, 10 - 3 * 3000 * I / 60 ** 3, .05),
    cerca('Flecha de la viga (mm)', r1['cargas'][0]['desplazamiento_medio'], 10 * 60 ** 3 / (3 * 3000 * I), .04),
    cerca('Tensión de la viga (MPa)', r1['tension'], 10 * 60 / (I / 2.5), .1),
    cerca('Fuerza para doblarla 1 mm (N)', r2['cargas'][0]['newtons'], 3 * 3000 * I / 60 ** 3, .04),
    cerca('Alargamiento a tracción (mm)', r3['cargas'][0]['desplazamiento_medio'], 500 * 60 / (3000 * 50), .03),
    cerca('Holgura (mm)', h['holgura'], .2, .01), cerca('Juego en X (mm)', h['juego']['+x'], .3, .03),
    cerca('Solape (mm)', s['holgura'], -.1, .05), cerca('Volumen que choca (mm³)', s['solape'], .1 * 10 * 10, .03),
]
# Las dos ramas del pestillo se apoyan una en otra: con cualquier malla, ceden lo que mide el hueco más el juego en el túnel, y no más.
import generador
_, piezas, _, problemas = generador.generar({}); print('ok ' if not problemas else 'MAL', 'El generador da una pieza sin problemas'); todo.append(not problemas)
for n in (6000, 12000, 17000):
    s = Solido(piezas['pestillo'], n, material('PLA')).montar(); u, r, _, _ = anclaje.Pestillo(s, trimesh.util.concatenate([piezas['cuerpo'], piezas['tapon']]), 0, 2.4, 3.9).cargar(60)
    todo.append(cerca(f'Pestillo a 60 N con {n} elementos, cede (mm)', r['desplazamiento_max'], 2.3, .12))
# Rotura: una barra de 8 × 4 mm rompe a resistencia × sección; estirada en vertical, a la adhesión entre capas y plana. Sale algo baja: junto a la mordaza se concentra la tensión.
import rotura
def romper(medidas, eje, n=2600):
    m = trimesh.creation.box(medidas); s = Solido(m, n, material('PLA')).montar(); P = s.P; k = int(np.argmax(eje)); a, b = P[:, k] < m.bounds[0, k] + 1e-3, P[:, k] > m.bounds[1, k] - 1e-3
    F = np.outer(s.reparto(b), eje).ravel(); r = rotura.Rotura(s, F, fijos=a, protegido=P[a | b]); h, g, partida, pico = r.correr(1, a, b); return r, g, partida, pico
r, g, partida, pico = romper((30, 8, 4), [1., 0, 0]); todo += [cerca('Rotura a lo largo (N)', pico, 50 * 32, .2), bool(partida and len(np.unique(g[g >= 0])) > 1)]
r, g, partida, pico = romper((8, 8, 20), [0, 0, 1.]); todo += [cerca('Rotura entre capas (N)', pico, 28 * 64, .2), cerca('Parte despegada entre capas', r.entre_capas[r.daño_elemento() > .9].mean(), 1, .15)]
for mala in ({**viga, 'cargas': []}, {'pieza': '../../etc/passwd', 'fijar': [1], 'cargas': [1]}, {**viga, 'cargas': [{'zona': {'esfera': {'centro': [99, 99, 99]}}, 'fuerza': 1}]}):
    try:
        correr(esfuerzo, mala); print('MAL debía rechazarse'); todo.append(False)
    except Peticion as e:
        print('ok  rechaza:', e)
sys.exit(not all(todo))

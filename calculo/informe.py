"""Informe de un estudio: informe.py <carpeta con estudio.json>. Escribe cuerpo.html, informe.pdf y los CSV."""
import html, json, sys, traceback
from datetime import datetime
from pathlib import Path
import numpy as np
import figuras as F
from comun import es as _es

DIR = Path(sys.argv[1]); SIMS = DIR.parent.parent
DIRECCION = {'empujar': 'empujando la superficie', 'tirar': 'tirando de la superficie', 'x': 'hacia +X', '-x': 'hacia −X', 'y': 'hacia +Y', '-y': 'hacia −Y', 'z': 'hacia arriba (+Z)', '-z': 'hacia abajo (−Z)'}
LADO = {'fondo': 'por el fondo', 'abertura': 'por la abertura', 'izquierda': 'por la izquierda', 'derecha': 'por la derecha'}
E = lambda x: html.escape(str(x))


def es(x, n=1):
    """Con separador de millares fino y signo menos de verdad."""
    t = _es(x, n); t = '0' if t == '-0' else t; e, _, d = t.lstrip('-').partition(','); e = f'{int(e):,}'.replace(',', '\u202f') if len(e) > 4 else e
    return ('−' if t.startswith('-') else '') + e + (',' + d if d else '')


kgf = lambda n: f'{es(n / 9.81, 1)}\u00a0kg'
fuerza = lambda n: f'{es(n, 0 if n >= 20 else 1)}\u00a0N ({kgf(n)})'


class Cuerpo:
    def __init__(self):
        self.t, self.fig, self.tab = [], 0, 0

    def __call__(self, *x):
        self.t += x

    def figura(self, f, pie, clase=''):
        self.fig += 1; self(f'<figure class="{clase}"><img src="{f}" alt="{E(pie)}" loading="lazy"><figcaption><b>Figura {self.fig}.</b> {E(pie)}</figcaption></figure>')

    def tabla(self, pie, cabeza, filas, numericas=True):
        self.tab += 1; n = ' class="num"' if numericas else ''
        self(f'<div class="tabla"><table{n}><caption><b>Tabla {self.tab}.</b> {E(pie)}</caption>' + ('<thead><tr>' + ''.join(f'<th scope="col">{c}</th>' for c in cabeza) + '</tr></thead>' if cabeza else '') + '<tbody>' + ''.join('<tr><th scope="row">' + str(f[0]) + '</th>' + ''.join(f'<td>{c}</td>' for c in f[1:]) + '</tr>' for f in filas) + '</tbody></table></div>')


def clave(p):
    return json.dumps({k: v for k, v in p.items() if k not in ('rotura', 'nombre', 'origen', 'precision', 'reutilizar', 'ensayo', 'rampa', 'estudio')}, sort_keys=True)


def leer():
    est = json.loads((DIR / 'estudio.json').read_text()); condiciones = {}
    fallos = []
    for i in est['simulaciones']:
        d = SIMS / i
        try:
            e, p = (json.loads((d / f'{n}.json').read_text()) for n in ('estado', 'peticion'))
        except FileNotFoundError:
            continue
        if e['estado'] != 'listo' or not (d / 'resultado.json').is_file():
            fallos.append((e['nombre'], e.get('error', 'No terminó.'))); continue
        r = json.loads((d / 'resultado.json').read_text()); c = condiciones.setdefault(clave(p), {'p': p, 'mat': r['material'], 'tipo': r['tipo']}); c['rot' if r.get('rotura') else 'ten'] = {'id': i, 'd': d, 'r': r, 'e': e}
    return est, list(condiciones.values()), fallos


def pieza(p):
    q = p.get('pieza') or p.get('montaje') or ''; q = q.replace('_piezas/', '').replace('_prototipos/', ''); partes = q.split('/')
    return partes[-1].rsplit('.', 1)[0] if p.get('pieza') else ' · '.join(partes[-2:]) if len(partes) > 1 else q


def proyecto(p):
    partes = (p.get('pieza') or p.get('montaje') or '').split('/'); return ' / '.join(partes[:-1] if p.get('pieza') else partes)


def describir(cs):
    """Nombre corto de cada condición con lo que cambia entre ellas."""
    def rasgos(c):
        p, r = c['p'], (c.get('ten') or c.get('rot'))['r']
        if c['tipo'] == 'anclaje':
            return [pieza(p), c['mat']['nombre'], f"{es(r['tension_correa'] / 9.81, 1)} kg a {es(r['angulo'], 0)}°", LADO.get(p.get('lado'), ''), f"botón {es(r['boton']['cabeza'])}/{es(r['boton']['cuello'])}/{es(r['boton']['hueco'])} mm", f"correa {es(r['grosor'])} mm"]
        k = p['cargas'][0]; que = f"{es(sum(abs(x['newtons']) for x in r['cargas']), 0)} N" if 'fuerza' in k else f"{es(k['desplazamiento'], 2)} mm"
        return [proyecto(p).split(' / ')[-1] + ' · ' + pieza(p), c['mat']['nombre'], que, DIRECCION.get(k.get('direccion'), 'en diagonal') if not isinstance(k.get('direccion'), list) else 'en diagonal', json.dumps([p.get('fijar'), [x.get('zona') for x in p['cargas']]])]
    rs = [rasgos(c) for c in cs]; n = max(map(len, rs), default=0); varia = [len({r[i] for r in rs if i < len(r)}) > 1 for i in range(n)]
    for k, (c, r) in enumerate(zip(cs, rs), 1):
        c['n'] = k; t = [x for i, x in enumerate(r) if x and varia[i] and not x.startswith('[')]; c['corto'] = ', '.join(t) or ', '.join(x for x in r[1:4] if x); c['caso'] = f'C{k}'
        c['muestra'] = p = c['p'].get('etiqueta')
        if p:
            c['corto'] = p + (', ' + c['mat']['nombre'] if varia[1] else '')


def numeros(c):
    """Las cifras de la tabla resumen de una condición."""
    a, b = c.get('ten'), c.get('rot'); r = (a or b)['r']; pedido = r['tension_correa'] if c['tipo'] == 'anclaje' else sum(abs(x['newtons']) for x in r['cargas']); s = {'pedido': pedido, 'lim': None, 'rot': None, 'ten': None, 'seg': None, 'mm': None, 'ini': None, 'aprox': []}
    if a:
        q = a['r']['casos'][a['r']['peor']] if c['tipo'] == 'anclaje' and a['r'].get('casos') else a['r']; s['ten'], s['seg'] = q.get('tension'), a['r'].get('seguridad'); s['lim'] = a['r'].get('limite_kg', 0) * 9.81 if c['tipo'] == 'anclaje' else pedido * a['r']['seguridad']; s['mm'] = q.get('desplazamiento_max') or (q.get(q.get('debil', ''), {}) or {}).get('desplazamiento_max')
    if b:
        s['rot'], s['ini'] = b['r']['rotura']['pico'], b['r']['rotura']['inicio']
    return s


def dictamen(s):
    if s['rot'] and s['pedido'] >= s['rot']:
        return 'mal', 'Rompe'
    u = s['seg'] if s['seg'] is not None else (s['ini'] / s['pedido'] if s['ini'] else None)
    if u is None:
        return '', '—'
    return ('mal', 'Supera el límite') if u < 1 else ('pend', 'Justo') if u < 2 else ('bien', 'Aguanta')


def parte_esfuerzo(C, c, s):
    k = c['caso'].lower(); fig = lambda n: f'fig/{k}-{n}.png'; dest = lambda n: DIR / fig(n); base = c.get('ten') or c.get('rot'); r, p, mat = base['r'], c['p'], c['mat']; D = dict(np.load(base['d'] / 'datos.npz'))
    celda = max(float(D['hx']), float(D['hy']), float(np.diff(D['zz']).max())); cargas = []
    for q, x in zip(p['cargas'], r['cargas']):
        z = x.get('punto') or (q['zona'].get('esfera') or {}).get('centro') or (q['zona'].get('superficie') or {}).get('punto'); punto = np.array(z, float) if z else D['cargado'].mean(0); cargas.append({'punto': punto, 'direccion': x['direccion'], 'texto': f"{es(abs(x['newtons']), 0 if abs(x['newtons']) >= 20 else 1)} N"})
    F.esquema(dest('esquema'), D, cargas, celda); C.figura(fig('esquema'), 'Esquema del ensayo. En azul, la zona sujeta; en rojo, la zona cargada y el sentido de la fuerza. Cotas en mm.')
    tipo = lambda q: 'mm, impuesto' if q['tipo'] == 'desplazamiento' else 'N'; m = r.get('medidas') or np.ptp(D['v'], axis=0)
    C.tabla('Condiciones del ensayo.', None, [('Pieza', E(proyecto(p) + ' / ' + pieza(p))), ('Medidas', ' × '.join(es(x, 1) for x in m) + ' mm'), ('Material', E(mat['nombre'])), *([('Capas de impresión', f"apiladas en {r.get('capas', 'z').upper()}")] if mat.get('capas', True) else []), *[(f'Carga {i}' if len(r['cargas']) > 1 else 'Carga', f"{fuerza(abs(x['newtons']))}, {DIRECCION.get(q.get('direccion'), 'dirección propia') if not isinstance(q.get('direccion'), list) else 'dirección propia'}" + (f"; movimiento impuesto de {es(x['mm'], 2)} mm" if 'mm' in x else '')) for i, (q, x) in enumerate(zip(p['cargas'], r['cargas']), 1)], ('Sujeción', f"{len(p['fijar'])} {'zona fija' if len(p['fijar']) == 1 else 'zonas fijas'}, sin giro ni desplazamiento")], False)
    if c.get('ten'):
        tope = max(r['tension'], 1e-6); pt = np.array(r['punto_critico']); C('<h4>Tensiones con la fuerza pedida</h4>')
        F.cuatro_vistas(dest('tension'), D, D['vm'], tope, 'MPa', pt, f"{es(tope, F.cifras(tope))} MPa"); C.figura(fig('tension'), f"Tensión equivalente de Von Mises en la superficie. El círculo marca el punto más cargado fuera de los apoyos. Resistencia del material: {es(mat['resistencia'])} MPa.")
        F.cortes(dest('cortes'), D, pt, tope); C.figura(fig('cortes'), 'Tensión en el interior: tres cortes de la malla de cálculo por el punto más cargado (+).')
        z = F.perfil(dest('perfil'), D, mat); C.figura(fig('perfil'), f'Izquierda: esfuerzo máximo a cada altura, sin contar los apoyos. La altura que más trabaja es Z = {es(z, 1)} mm. Derecha: qué parte del volumen trabaja a cada nivel.')
        aum = max(1., min(300., .09 * float(np.ptp(D['v'], axis=0).max()) / max(r['desplazamiento_max'], 1e-9))); aum = float(f'{aum:.1g}') if aum > 3 else 1.; F.deformada(dest('deformada'), D, aum, max(r['desplazamiento_max'], 1e-9)); C.figura(fig('deformada'), f"Desplazamiento, con la deformación aumentada ×{es(aum, 0)}. En gris, la pieza sin carga.")
        uso = 100 / max(r['seguridad'], 1e-9); C.tabla('Resultados con la fuerza pedida.', ['Magnitud', 'Valor', 'Límite', 'Uso'], [
            ('Tensión de Von Mises', f"{es(r['tension'], 2)} MPa", f"{es(mat['resistencia'])} MPa", f"{es(r['tension'] / mat['resistencia'] * 100, 0)} %"), *([] if not mat.get('capas', True) else [('Tracción entre capas', f"{es(r['tension_capas'], 2)} MPa", f"{es(mat['entre_capas'])} MPa", f"{es(r['tension_capas'] / mat['entre_capas'] * 100, 0)} %")]),
            ('Presión media en la zona sujeta', f"{es(r['tension_apoyo'], 2)} MPa", f"{es(mat['resistencia'])} MPa", f"{es(r['tension_apoyo'] / mat['resistencia'] * 100, 0)} %"), ('Presión media en la zona cargada', f"{es(r['tension_carga'], 2)} MPa", f"{es(mat['resistencia'])} MPa", f"{es(r['tension_carga'] / mat['resistencia'] * 100, 0)} %"), ('Alargamiento principal', f"{es(r['deformacion'], 3)} %", f"{es(mat['deformacion_max'])} %", f"{es(r['deformacion'] / mat['deformacion_max'] * 100, 0)} %"), ('Desplazamiento máximo', f"{es(r['desplazamiento_max'], 3)} mm", '—', '—'), ('Coeficiente de seguridad', es(min(r['seguridad'], 999), 2), '≥ 2 recomendado', f'{es(uso, 0)} %'), ('Fuerza al límite de resistencia', fuerza(s['lim']), '—', '—')])
        parte_malla(C, r)
    if c.get('rot'):
        parte_rotura(C, c, s, k)


def parte_malla(C, r):
    o = r.get('motor') or {'nombre': 'Motor propio'}; filas = [('Motor de cálculo', E(' '.join(x for x in (o['nombre'], o.get('version')) if x)))] + ([('Malla principal', f"{es(o['tetraedros'], 0)} tetraedros cuadráticos, {es(o['nodos'], 0)} nodos")] if 'tetraedros' in o else [])
    if o.get('contraste'):
        k = o['contraste']; v = lambda x: ('+' if x > 0 else '') + es(x, 1); filas.append(('Contraste con ' + E(k['nombre']), f"desplazamiento {v(k['desplazamiento'])} %, tensión {v(k['tension'])} %"))
    filas += [('Elementos (hexaedros' + (', malla de contraste)' if 'tetraedros' in o else ')'), es(r['elementos'], 0)), ('Tamaño del elemento, XY y Z', f"{es(r['paso'][0], 2)} y {es(r['paso'][1], 2)} mm")]
    q = r.get('equilibrio')
    if q:
        v = lambda a: '(' + '; '.join(es(x, 1) for x in a) + ') N'; filas += [('Fuerza aplicada (X; Y; Z)', v(q['aplicada'])), ('Reacción en los apoyos', v(q['reaccion'])), ('Error de equilibrio', f"{es(q['error'], 3)} %")]
    q = r.get('convergencia')
    if q and q['elementos'] < .8 * r['elementos']:
        cam = lambda k: (r[k] - q[k]) / max(q[k], 1e-12) * 100; t, d = cam('tension'), cam('desplazamiento_max'); filas.append((f"Cambio al pasar de {es(q['elementos'], 0)} a {es(r['elementos'], 0)} elementos", f"tensión {'+' if t > 0 else ''}{es(t, 1)} %, desplazamiento {'+' if d > 0 else ''}{es(d, 1)} %"))
        filas.append(('Lectura', 'La malla es suficiente.' if abs(t) < 10 else 'La tensión aún depende de la malla: repite con precisión fina antes de fiarte del valor.'))
    C.tabla('Comprobaciones del cálculo.', None, filas, False)


def parte_rotura(C, c, s, k):
    r, d = c['rot']['r'], c['rot']['d']; x = r['rotura']; fig = lambda n: f'fig/{k}-{n}.png'; C('<h4>Rotura</h4>')
    m = F.curva_rotura(DIR / fig('curva'), x, s['pedido']); c['curva'] = x['curva']; C.figura(fig('curva'), 'Curva de fuerza y desplazamiento hasta la rotura. Cada punto es un paso del cálculo; el área sombreada es la energía que absorbe hasta el máximo. Si la curva retrocede, la grieta avanza de golpe y suelta energía.')
    g = F.secuencia(DIR / fig('secuencia'), d / 'rotura.bin', x); C.figura(fig('secuencia'), 'Secuencia de la rotura. De amarillo a rojo oscuro, el daño del material (0, intacto; 1, roto).'); F.guardar(g, DIR / fig('grieta')); C.figura(fig('grieta'), 'Recorrido de la grieta al final del ensayo y detalle a escala.')
    sueltos = [t for t in x['trozos'] if t['suelto']]; que = {'cuerpo': 'el cuerpo', 'pestillo': 'el pestillo'}.get(r.get('pieza'), r.get('pieza')); filas = [('Fuerza de rotura', fuerza(x['pico'])), ('Empieza el daño', fuerza(x['inicio'])), ('Reserva entre el daño y la rotura', f"{es((x['pico'] / max(x['inicio'], 1e-9) - 1) * 100, 0)} %"), ('Desplazamiento al romper', f"{es(m['mm_rotura'], 2)} mm"), ('Energía absorbida hasta el máximo', f"{es(m['energia'] / 1000, 3)} J"), ('Rigidez inicial', f"{es(m['rigidez'], 0 if m['rigidez'] > 20 else 1)} N/mm"), ('Dónde nace la grieta', E(x['nace']) + f" (X {es(x['origen'][0])}, Y {es(x['origen'][1])}, Z {es(x['origen'][2])} mm)"), ('Modo de rotura', f"{es(x['entre_capas'] * 100, 0)} % entre capas, {es(100 - x['entre_capas'] * 100, 0)} % atravesándolas"), ('Trozos sueltos', ', '.join(f"{es(t['porcentaje'], 0)} % ({es(t['volumen'] / 1000, 2)} cm³)" for t in sueltos) or 'ninguno'), ('Malla de rotura', f"{es(x['elementos'], 0)} elementos de {es(x['paso_malla'], 2)} mm, {x['pasos']} pasos")]
    if que:
        filas.insert(0, ('Qué se rompe', f"{E(que)}, tirando {LADO[r['lado']]}"))
    C.tabla('Resultados de la rotura.', None, filas, False)


def parte_correa(C, c, s):
    k = c['caso'].lower(); fig = lambda n: f'fig/{k}-{n}.png'; dest = lambda n: DIR / fig(n); base = c.get('ten') or c.get('rot'); r, mat = base['r'], c['mat']; e = r['encaje']
    if r['veredicto'] == 'nocabe':
        C(f"<p><strong>No se puede montar.</strong> {E(r['motivo'])}</p>")
    piezas = []
    if c.get('ten') and r['casos']:
        q = r['casos'][r['peor']]; lado, centro = q['lado'], q['centro']; D = dict(np.load(base['d'] / f'{lado}.npz')); piezas = [D]; f = base['d'] / f'{lado}-pestillo.npz'
        if f.is_file():
            piezas.append(dict(np.load(f)))
        F.esquema_correa(dest('esquema'), piezas, r, lado, centro); C.figura(fig('esquema'), f"Esquema del ensayo tirando {LADO[lado]}, la peor dirección. Seguro (gris), pestillo (naranja), botón y correa, a escala.")
    C.tabla('Condiciones del ensayo.', None, [('Seguro', E(proyecto(c['p']))), ('Material', E(mat['nombre'])), ('Tirón de la correa', f"{fuerza(r['tension_correa'])}: {es(r['peso'], 1)} kg de instrumento × {es(r['factor'], 2)}"), ('Ángulo de la correa', f"{es(r['angulo'], 0)}°"), ('Botón: cabeza, cuello y hueco', f"Ø {es(r['boton']['cabeza'])}, Ø {es(r['boton']['cuello'])} y {es(r['boton']['hueco'])} mm"), ('Grosor de la correa', f"{es(r['grosor'])} mm"), ('Juego del cuello en la ranura', f"{es(e['holgura_cuello'], 2)} mm"), ('Apoyo de la cabeza', f"{es(e['apoyo'], 2)} mm por lado")], False)
    if piezas:
        C('<h4>Tensiones con el tirón pedido</h4>'); peor = q[q['debil']]; pt = np.array(peor['punto_critico']); F.vistas_correa(dest('tension'), piezas, max(q['tension'], 1e-6), pt); C.figura(fig('tension'), f"Tensión equivalente de Von Mises tirando {LADO[lado]}. El círculo marca el punto más cargado, en {'el pestillo' if q['debil'] == 'pestillo' else 'el cuerpo'}. Resistencia: {es(mat['resistencia'])} MPa.")
        Dd = piezas[1] if q['debil'] == 'pestillo' and len(piezas) > 1 else D; F.cortes(dest('cortes'), Dd, pt, max(q['tension'], 1e-6)); C.figura(fig('cortes'), f"Tensión en el interior {'del pestillo' if q['debil'] == 'pestillo' else 'del cuerpo'}: tres cortes por el punto más cargado (+).")
        C.tabla('Resultados según por dónde tira la correa.', ['Dirección', 'Tensión máx.', 'Entre capas', 'Seguridad', 'Fuerza al límite', 'Cede antes'], [(LADO[x['lado']].capitalize(), f"{es(x['tension'], 1)} MPa", f"{es(x[x['debil']]['tension_capas'], 1)} MPa", es(x['seguridad'], 2), fuerza(x['limite_kg'] * 9.81), 'Pestillo' if x['debil'] == 'pestillo' else 'Cuerpo') for x in r['casos']])
    if c.get('rot') and c['rot']['r'].get('rotura'):
        parte_rotura(C, c, s, k)


METODO = """<p><strong>Tensiones.</strong> Elementos finitos lineales en 3D. Los resuelve CalculiX, programa libre de uso general, con tetraedros cuadráticos que siguen la superficie de la pieza. Un segundo motor propio, con una malla de cubos, repite el cálculo por su cuenta; la diferencia entre los dos aparece en las comprobaciones. En el seguro de correa, el motor propio resuelve el contacto entre las piezas y CalculiX, las tensiones con esas fuerzas. El criterio de fallo compara la tensión de Von Mises con la resistencia del material y, por separado, si la pieza se imprime por capas, la tracción que las separa con la adhesión entre ellas. El pico se mide como media en un círculo de la superficie, de alrededor de medio milímetro de radio. No se cuenta la franja junto a los apoyos, donde el pico es artificial; ahí se comprueba la presión media que pasa por la zona.</p>
<p><strong>Rotura.</strong> Campo de fase (<em>phase-field</em>) con criterio de resistencia, según Miehe, Schänzel y Ulmer (2015), con una resistencia menor entre capas. La grieta nace y avanza sin indicarle el camino. El avance se controla por la propia grieta, así que la curva incluye la caída tras el máximo.</p>"""
VALIDACION = lambda: json.loads((Path(__file__).parent / 'validacion.json').read_text())
LIMITES = ['Es un cálculo, no una medida de laboratorio. El margen de la fuerza de rotura es de ±20 % y suele quedarse corto.', 'Supone la pieza maciza. Con poco relleno o pocas paredes aguanta menos.', 'La rotura es en seco: el PETG y el nailon se estiran antes de partirse, y eso no se simula.', 'No incluye golpes repetidos, fatiga, calor ni envejecimiento.']
FUENTES = [('Miehe, Schänzel y Ulmer, «Phase field modeling of fracture in multi-physics problems. Part I», CMAME 294 (2015)', ''), ('Lampron et al., rotura de PLA impreso con campo de fase, Engineering Fracture Mechanics (2023)', 'https://www.sciencedirect.com/science/article/abs/pii/S0013794423006252'), ('Tenacidad entre capas del PLA, Int. J. Adv. Manuf. Technology (2023)', 'https://link.springer.com/article/10.1007/s00170-023-12223-1'), ('Akantu, código abierto de elementos finitos (EPFL)', 'https://pypi.org/project/akantu/')]


def informe():
    est, cs, fallos = leer(); (DIR / 'fig').mkdir(exist_ok=True)
    for f in (DIR / 'fig').glob('*.png'):
        f.unlink()
    describir(cs); C = Cuerpo(); ss = [numeros(c) for c in cs]
    C('<section><h2>Resumen</h2>')
    if not cs:
        C('<p>Ningún ensayo de este estudio ha terminado bien.</p>')
    else:
        val = lambda s: s['rot'] or s['lim'] or 0; con = [(c, s) for c, s in zip(cs, ss) if val(s)]
        if con:
            peor, mejor = min(con, key=lambda q: val(q[1])), max(con, key=lambda q: val(q[1])); t = lambda s: ' y '.join(x for x in (s['lim'] and f"llega al límite de resistencia con {fuerza(s['lim'])}", s['rot'] and f"rompe con {fuerza(s['rot'])}") if x)
            if len(con) == 1:
                c, s = con[0]; u = (s['pedido'] / s['lim'] * 100) if s['lim'] else s['pedido'] / s['rot'] * 100; C(f"<p class=\"entrada\">La pieza {t(s)}. Con los {fuerza(s['pedido'])} pedidos trabaja al {es(u, 0)} % {'de su resistencia' if s['lim'] else 'de la fuerza de rotura'}.</p>")
            else:
                igual = val(mejor[1]) < 1.1 * val(peor[1]); C(f"<p class=\"entrada\">" + ('Las diferencias entre casos son menores del 10 %: dentro del margen del cálculo, están empatados. ' + f"El que menos aguanta, {peor[0]['caso']}, {t(peor[1])}." if igual else f"El que más aguanta es {mejor[0]['caso']} ({E(mejor[0]['corto'])}): {t(mejor[1])}. El que menos, {peor[0]['caso']} ({E(peor[0]['corto'])}): {t(peor[1])}.") + '</p>')
        filas = []
        for c, s in zip(cs, ss):
            d = dictamen(s); filas.append((f"{c['caso']}. {E(c['corto'])}", fuerza(s['pedido']), f"{es(s['ten'], 1)} MPa" if s['ten'] else '—', es(min(s['seg'], 999), 2) if s['seg'] is not None else '—', fuerza(s['lim']) if s['lim'] else '—', fuerza(s['rot']) if s['rot'] else '—', f'<span class="{d[0]}">{d[1]}</span>'))
        C.tabla('Resultados de todos los casos.', ['Caso', 'Fuerza pedida', 'Tensión máx.', 'Seguridad', 'Al límite de resistencia', 'Rotura', 'Dictamen'], filas)
        if con and (len(con) > 1 or con[0][1]['lim'] and con[0][1]['rot']):
            F.comparar(DIR / 'fig/comparacion.png', [(f"{c['caso']}. {c['corto']}", s['lim'], s['rot'], s['pedido']) for c, s in con]); C.figura('fig/comparacion.png', 'Fuerza a la que cada caso llega al límite de resistencia y a la que rompe, frente a la pedida.')
        rotos = [(f"{c['caso']}. {c['corto']}", c['rot']['r']['rotura']['curva']) for c in cs if c.get('rot') and c['rot']['r'].get('rotura')]
        if len(rotos) > 1:
            F.curvas_juntas(DIR / 'fig/curvas.png', rotos); C.figura('fig/curvas.png', 'Curvas de fuerza y desplazamiento hasta la rotura. El punto marca el máximo.')
        if any(s['lim'] and s['rot'] and s['lim'] > s['rot'] for s in ss):
            C('<p class="aviso">En algún caso la rotura sale antes que el límite de resistencia. Son dos cálculos con criterios distintos y, cuando la pieza rompe de golpe, quedan muy juntos: toma siempre el menor de los dos.</p>')
    for n, e in fallos:
        C(f'<p class="aviso"><strong>{E(n)}</strong> no se pudo calcular: {E(e)}</p>')
    C('</section>')
    for c, s in zip(cs, ss):
        ids = ' '.join(f'<a class="ver3d" href="?simulacion={q["id"]}">{t}</a>' for q, t in ((c.get('ten'), 'Ver las tensiones en 3D'), (c.get('rot'), 'Ver la rotura en 3D')) if q); C(f'<section class="caso" id="{c["caso"]}"><h2>{c["caso"]}. {E(c["corto"])}</h2><p class="enlaces">{ids}</p>')
        try:
            (parte_correa if c['tipo'] == 'anclaje' else parte_esfuerzo)(C, c, s)
        except Exception as err:
            traceback.print_exc(); C(f'<p class="aviso">No se han podido dibujar todas las figuras de este caso ({E(type(err).__name__)}). Las cifras de la tabla resumen son válidas.</p>')
        for a in dict.fromkeys(a for q in (c.get('ten'), c.get('rot')) if q for a in q['r']['avisos']):
            C(f'<p class="aviso">{E(a)}</p>')
        C('</section>')
    C('<section><h2>Material</h2>'); mats = {json.dumps(c['mat'], sort_keys=True): c['mat'] for c in cs}.values(); m_ = lambda m, k, n=1: es(m[k], n) + ('*' if k in m.get('medidas', []) else '')
    C.tabla('Propiedades usadas.' + (' Con asterisco, valores introducidos por el usuario; el resto son valores típicos de catálogo, no medidos en este filamento.' if any(m.get('medidas') for m in mats) else ' Son valores típicos de catálogo, no medidos en este filamento.'), ['Material', 'Módulo E', 'Poisson', 'Resistencia', 'Entre capas', 'Alargamiento máx.', 'Energía de rotura'], [(E(m['nombre']), m_(m, 'modulo', 0) + ' MPa', es(m['poisson'], 2), m_(m, 'resistencia') + ' MPa', m_(m, 'entre_capas') + ' MPa', es(m['deformacion_max']) + ' %', m_(m, 'tenacidad', 2) + ' N/mm') for m in mats]); C('</section>')
    C('<section><h2>Método y validez</h2>', METODO); v = VALIDACION(); C.tabla(f"Pruebas del cálculo frente a otros motores y a soluciones publicadas. Última pasada: {v['fecha']}, {v['superadas']} de {v['total']} superadas.", ['Grupo', 'Pruebas', 'Mayor diferencia', 'Admitida'], [(E(g['nombre']), f"{g['superadas']} de {g['total']}", f"{es(g['peor'], 3 if g['peor'] < .1 else 1)} %", f"{es(g['tope'], 1)} %") for g in v['grupos']], False)
    C('<h4>Límites</h4><ul>' + ''.join(f'<li>{x}</li>' for x in LIMITES) + '</ul><h4>Referencias</h4><ol class="fuentes">' + ''.join(f'<li>{E(t)}' + (f'. <a href="{u}">{E(u)}</a>' if u else '') + '</li>' for t, u in FUENTES) + '</ol></section>')
    cuerpo = '\n'.join(C.t); (DIR / 'cuerpo.html').write_text(cuerpo)
    # Datos en crudo, para hoja de cálculo.
    n = lambda x, d=3: '' if x is None else _es(x, d); q = lambda t: '"' + str(t).replace('"', '""') + '"'
    (DIR / 'resumen.csv').write_text('\ufeff' + '\n'.join(['caso;descripción;pieza;material;fuerza pedida (N);tensión máxima (MPa);seguridad;desplazamiento máximo (mm);fuerza al límite (N);empieza el daño (N);rotura (N)'] + [';'.join([c['caso'], q(c['corto']), q(proyecto(c['p']) + '/' + pieza(c['p'])), q(c['mat']['nombre']), n(s['pedido']), n(s['ten']), n(s['seg']), n(s['mm'], 4), n(s['lim']), n(s['ini']), n(s['rot'])]) for c, s in zip(cs, ss)]) + '\n')
    (DIR / 'curvas.csv').write_text('\ufeff' + '\n'.join(['caso;paso;desplazamiento (mm);fuerza (N);volumen roto (%)'] + [';'.join([c['caso'], str(i), n(x, 4), n(y, 2), n(z, 3)]) for c in cs if c.get('curva') for i, (x, y, z) in enumerate(c['curva'], 1)]) + '\n')
    pdf(est, cuerpo, len(cs))


CSS = """@page{size:A4;margin:18mm 17mm 18mm;@bottom-left{content:string(titulo);font:8pt Inter;color:#5d666e}@bottom-right{content:counter(page) " de " counter(pages);font:8pt Inter;color:#5d666e}}
body{font:9.5pt/1.5 Inter,"DejaVu Sans",sans-serif;color:#1b1f23}h1{font-size:21pt;line-height:1.2;margin:0 0 3mm;string-set:titulo content()}.ficha{color:#5d666e;margin:0 0 7mm;padding-bottom:4mm;border-bottom:.6pt solid #8b949b}
h2{font-size:14pt;margin:7mm 0 2mm;break-after:avoid}h4{font-size:11pt;margin:6mm 0 2mm;break-after:avoid}.caso{break-before:page}.caso h2{margin-top:0}.entrada{font-size:11pt}.enlaces{display:none}
figure{margin:4mm 0 5mm;break-inside:avoid}figure img{width:100%;max-height:125mm;object-fit:contain;object-position:left}figcaption,caption{font-size:8.5pt;color:#444c53;text-align:left;margin-top:1.5mm}caption{caption-side:top;margin:0 0 1.5mm}
table{width:100%;border-collapse:collapse;font-size:8.5pt;font-variant-numeric:tabular-nums}.tabla{margin:4mm 0 5mm;break-inside:avoid}thead th{border-bottom:.8pt solid #1b1f23;vertical-align:bottom}th,td{padding:1.3mm 2mm 1.3mm 0;text-align:left;vertical-align:top;border-bottom:.4pt solid #ccd2d6;font-weight:400}thead th{font-weight:600}.num td,.num thead th+th{text-align:right;padding-right:0;padding-left:2mm}
.bien{color:#1f7a3d;font-weight:600}.mal{color:#b3261e;font-weight:600}.pend{color:#8a5a00;font-weight:600}.aviso{padding:2mm 3mm;background:#fbeee6}a{color:#1b4f86;text-decoration:none;overflow-wrap:anywhere}ul,ol{padding-left:5mm}"""


def pdf(est, cuerpo, n):
    from weasyprint import HTML
    fecha = datetime.fromisoformat(est['creado'].replace('Z', '+00:00')).astimezone(); casos = f"{n} {'caso' if n == 1 else 'casos'}"
    HTML(string=f"<!doctype html><html lang=es><meta charset=utf-8><title>{E(est['nombre'])}</title><style>{CSS}</style><h1>{E(est['nombre'])}</h1><p class=ficha>Informe de ensayo por simulación · {fecha:%d/%m/%Y %H:%M} · {casos} · {E(est['id'])}</p>{cuerpo}</html>", base_url=str(DIR) + '/').write_pdf(DIR / 'informe.pdf', optimize_images=True, jpeg_quality=88, dpi=200)


if __name__ == '__main__':
    try:
        informe()
    except Exception:
        traceback.print_exc(); sys.exit(1)

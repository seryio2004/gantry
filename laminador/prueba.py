"""Prueba virtual de un G-code: lo recorre movimiento a movimiento y busca lo que haría fallar la impresión."""
import json, math, re
import numpy as np
from scipy import ndimage as nd
from laminar import segundos

TIPOS = ['Viaje', 'Pared exterior', 'Pared interior', 'Relleno', 'Relleno macizo', 'Cara superior', 'Puente', 'Soporte', 'Falda y borde', 'Voladizo', 'Otro']
DE = {'outer wall': 1, 'external perimeter': 1, 'wall-outer': 1, 'inner wall': 2, 'perimeter': 2, 'wall-inner': 2, 'sparse infill': 3, 'internal infill': 3, 'fill': 3, 'internal solid infill': 4, 'solid infill': 4, 'bottom surface': 4, 'gap infill': 4, 'skin': 5, 'top surface': 5, 'top solid infill': 5, 'ironing': 5,
      'bridge': 6, 'internal bridge': 6, 'bridge infill': 6, 'support': 7, 'support interface': 7, 'support transition': 7, 'support material': 7, 'support material interface': 7, 'skirt': 8, 'brim': 8, 'skirt/brim': 8, 'overhang wall': 9, 'overhang perimeter': 9, 'custom': 10}
NUM = re.compile(r'([XYZEFIJ])(-?\d*\.?\d+)')
MAX_SEG = 1_500_000


def leer(archivo):
    x = y = z = 0.0; f = 1500.0; absE = absP = True; e = 0.0; tipo = 10; ancho = .42; alto = .2; dentro = False; capa = -1; capas_z = []
    S, conf, tiempo, temps, camas, retr = [], {}, 0, [], [], 0
    A = math.pi * .875 ** 2
    base_x = base_y = 0.0
    with open(archivo, encoding='utf8', errors='replace') as h:
        for l in h:
            c = l[0]
            if c == ';':
                t = l[1:].strip()
                if t.startswith(('FEATURE:', 'LINE_WIDTH:', 'LAYER_HEIGHT:', 'CHANGE_LAYER')): t = t.replace('FEATURE:', 'TYPE:').replace('LINE_WIDTH:', 'WIDTH:').replace('LAYER_HEIGHT:', 'HEIGHT:').replace('CHANGE_LAYER', 'LAYER_CHANGE')  # Bambu
                if t.startswith('TYPE:'): tipo = DE.get(t[5:].strip().lower(), 10)
                elif t.startswith('WIDTH:'): ancho = float(t[6:])
                elif t.startswith('HEIGHT:'): alto = float(t[7:])
                elif t.startswith(('LAYER_CHANGE', 'BEFORE_LAYER_CHANGE')) and not dentro: dentro = True
                elif ' = ' in t:
                    k, v = t.split(' = ', 1); conf[k.strip()] = v.strip()
                    if 'estimated printing time' in k and 'first' not in k and not tiempo: tiempo = segundos(v)
                    if t.count('=') > 1 and 'total estimated time' in t: tiempo = segundos(t.split('total estimated time')[1])
                elif 'total estimated time:' in t: tiempo = segundos(t.split('total estimated time:')[1])
                continue
            if c not in 'GM':
                if not dentro and (m := re.search(r'EXTRUDER(?:_TEMP)?=(\d+)', l)): temps.append(int(m[1]))  # macros de Klipper
                if not dentro and (m := re.search(r'BED(?:_TEMP)?=(\d+)', l)): camas.append(int(m[1]))
                if not dentro and re.match(r'(START_PRINT|PRINT_START)', l): conf['_macro'] = '1'
                continue
            l = l.split(';', 1)[0]; cab = l.split(None, 1)
            if not cab: continue
            g = cab[0]
            if g in ('G0', 'G1', 'G2', 'G3'):
                nx, ny, nz, de = x, y, z, 0.0; ci = cj = 0.0
                for k, v in NUM.findall(l[len(g):]):
                    v = float(v)
                    if k == 'X': nx = v if absP else x + v
                    elif k == 'Y': ny = v if absP else y + v
                    elif k == 'Z': nz = v if absP else z + v
                    elif k == 'E':
                        de = v - e if absE else v; e = v if absE else e + v
                    elif k == 'F': f = v
                    elif k == 'I': ci = v
                    else: cj = v
                if de < 0 and nx == x and ny == y: retr += 1
                if nx != x or ny != y:
                    pts = [(nx, ny)]
                    if g in ('G2', 'G3'):
                        cx, cy = x + ci, y + cj; r = math.hypot(ci, cj); a0 = math.atan2(y - cy, x - cx); a1 = math.atan2(ny - cy, nx - cx)
                        d = a1 - a0
                        if g == 'G3' and d <= 0: d += 2 * math.pi
                        if g == 'G2' and d >= 0: d -= 2 * math.pi
                        n = max(1, int(abs(d) * r / .5)); pts = [(cx + r * math.cos(a0 + d * i / n), cy + r * math.sin(a0 + d * i / n)) for i in range(1, n)] + [(nx, ny)]
                    ex = de > 1e-6; px, py = x, y; L = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip([(x, y)] + pts, pts)) or 1e-9
                    if ex and dentro and (not capas_z or nz > capas_z[-1] + .02): capas_z.append(nz)
                    q = de * A / (L / (f / 60)) if ex else 0
                    for bx, by in pts:
                        S.append((px, py, bx, by, nz, f / 60, (tipo if dentro else 10) if ex else 0, ancho, alto, q)); px, py = bx, by
                x, y, z = nx, ny, nz
            elif g == 'G90': absP = True
            elif g == 'G91': absP = False
            elif g == 'M82': absE = True
            elif g == 'M83': absE = False
            elif g == 'G92':
                m = re.search(r'E(-?[\d.]+)', l); e = float(m[1]) if m else e
            elif g in ('M104', 'M109', 'M140', 'M190'):
                m = re.search(r'S(\d+)', l)
                if m and int(m[1]):
                    q = temps if g in ('M104', 'M109') else camas
                    if not dentro: q.clear()  # antes de empezar solo vale la última: Bambu calienta de más para purgar
                    q.append(int(m[1]))
    return np.array(S, np.float64).reshape(-1, 10), np.array(capas_z), conf, tiempo, temps, camas, retr


def disco(r):
    n = int(math.ceil(r)); a = np.arange(-n, n + 1); return a[:, None] ** 2 + a[None] ** 2 <= r * r + .25


def probar(archivo, destino=None, ficha=None):
    S, zs, conf, tiempo, temps, camas, retr = leer(archivo)
    pieza = (S[:, 6] > 0) & (S[:, 6] != 10) if len(S) else np.zeros(0, bool)
    if not pieza.any():
        return dict(veredicto='fallara', problemas=[dict(nivel='mal', que='vacio', texto='El G-code no deposita plástico en ninguna capa reconocible.')], capas=0)
    num = lambda k, d=0.0: float((re.match(r'-?[\d.]+', conf.get(k, '')) or [d])[0])
    prob = []; avisa = lambda nivel, que, texto, **k: prob.append(dict(nivel=nivel, que=que, texto=texto, **k))
    es = lambda v, n=1: f'{v:.{n}f}'.rstrip('0').rstrip('.').replace('.', ',') if '.' in f'{v:.{n}f}' else f'{v:.{n}f}'
    # Cada movimiento a su capa, por altura.
    # El soporte puede tener alturas propias: se cuenta con la capa de pieza que viene después.
    P = S[pieza]; propias = ~np.isin(P[:, 6], (7, 8)); base = P[propias] if propias.any() else P
    zs = np.unique(np.round(base[:, 4], 3)); capa = np.clip(np.searchsorted(zs, np.round(S[:, 4], 3), 'left'), 0, len(zs) - 1); cp = capa[pieza]
    # 1. ¿Cabe?
    area = [tuple(map(float, q.split('x'))) for q in conf.get('printable_area', '').split(',') if 'x' in q]
    lo, hi = P[:, [0, 1]].min(0), P[:, [0, 1]].max(0); lo = np.minimum(lo, P[:, [2, 3]].min(0)); hi = np.maximum(hi, P[:, [2, 3]].max(0))
    if area:
        a = np.array(area); fuera = max(*(a.min(0) - lo), *(hi - a.max(0)))
        if fuera > .3: avisa('mal', 'cama', f'Se sale {es(fuera)} mm de la zona imprimible.')
    H = num('printable_height')
    if H and zs[-1] > H + .01: avisa('mal', 'alto', f'Llega a {es(zs[-1])} mm de altura y la impresora admite {es(H)}.')
    # 2. Dibujo de cada capa y comparación con la de abajo.
    # Relleno interior cuenta como apoyo; la falda no cuenta como pieza.
    M = .25; caja0 = lo - 2; n = np.ceil((hi + 2 - caja0) / M).astype(int); M = max(M, float(max(n)) * M / 1400); n = np.ceil((hi + 2 - caja0) / M).astype(int)
    # «tope» guarda hasta qué altura hay plástico en cada punto: así da igual quién lo puso, pieza o soporte.
    tope_z = np.full(n, -1e9, np.float32); islas = []; vuelo = np.zeros(len(zs)); luz = np.zeros(len(zs)); contacto = 0.0
    L = np.hypot(P[:, 2] - P[:, 0], P[:, 3] - P[:, 1]); zp = np.round(P[:, 4], 3); alturas, inv = np.unique(zp, return_inverse=True)
    util = P[:, 6] != 8; orden = np.flatnonzero(util)[np.argsort(inv[util], kind='stable')]; cortes = np.searchsorted(inv[orden], np.arange(len(alturas) + 1))

    def pintar(i):
        g = np.zeros(n, bool)
        if not len(i): return g
        m = np.maximum(1, np.ceil(L[i] / (M * .7)).astype(int)) + 1; idx = np.repeat(np.arange(len(i)), m); u = (np.arange(m.sum()) - np.repeat(np.cumsum(m) - m, m)) / np.repeat(m - 1, m)
        q = P[i][idx]; g[((q[:, 0] + (q[:, 2] - q[:, 0]) * u - caja0[0]) / M).astype(int), ((q[:, 1] + (q[:, 3] - q[:, 1]) * u - caja0[1]) / M).astype(int)] = True
        return nd.binary_dilation(g, disco(float(np.median(P[i, 7])) / 2 / M))

    for j, z in enumerate(alturas):
        s = orden[cortes[j]:cortes[j + 1]]
        if not len(s): continue
        de_sop = P[s, 6] == 7; g = pintar(s[~de_sop]); h = float(np.median(P[s, 8])); en_cama = z - h < .06
        if en_cama: contacto = max(contacto, float((g | pintar(s[de_sop])).sum() * M * M))
        elif g.any():
            k = int(np.searchsorted(zs, z)); k = min(k, len(zs) - 1)
            apoyo = nd.binary_dilation(tope_z >= z - h - .26, disco(max(h * math.tan(math.radians(50)), .3) / M))  # hasta ~50° se sostiene solo
            aire = g & ~apoyo
            if aire.any():
                vuelo[k] = aire.sum() * M * M; firme = apoyo & g; luz[k] = nd.distance_transform_edt(~firme)[aire].max() * M if firme.any() else 0
                et, c = nd.label(g, np.ones((3, 3)))
                for t in np.setdiff1d(np.arange(1, c + 1), np.unique(et[apoyo & g])):
                    w = et == t; am = w.sum() * M * M
                    if am > .4:
                        cx, cy = nd.center_of_mass(w); islas.append(dict(capa=k + 1, z=round(float(z), 2), area=round(float(am), 1), punto=[round(float(cx * M + caja0[0]), 1), round(float(cy * M + caja0[1]), 1), round(float(z), 2)]))
        tope_z[g | pintar(s[de_sop])] = z
    if islas:
        p = islas[0]
        avisa('mal', 'aire', f'{"Una zona empieza" if len(islas) == 1 else f"{len(islas)} zonas empiezan"} en el aire, sin nada debajo. La primera, en la capa {p["capa"]} (a {es(p["z"], 2)} mm). Activa los soportes o cambia la postura.', punto=p['punto'], capa=p['capa'])
    peor = int(np.argmax(luz))
    if luz[peor] > 2.5 and not any(i['capa'] == peor + 1 for i in islas):
        avisa('mal' if luz[peor] > 30 else 'ojo', 'voladizo', f'En la capa {peor + 1} hay plástico a {es(luz[peor])} mm del apoyo más cercano. Si está sujeto por los dos lados es un puente y suele salir; si no, colgará.', capa=peor + 1)
    # 3. Agarre a la cama.
    borde = float((L * P[:, 7])[(cp == 0) & (P[:, 6] == 8)].sum()); esbelta = zs[-1] / max(math.sqrt(contacto), .1)
    if contacto < 60 and zs[-1] > 8: avisa('ojo', 'agarre', f'Solo apoyan {es(contacto, 0)} mm² en la cama. Añade un borde (brim) de 5 mm.')
    elif esbelta > 6: avisa('ojo', 'vuelco', f'Es alta para lo que apoya ({es(zs[-1])} mm sobre {es(contacto, 0)} mm²) y puede soltarse o vibrar. Añade un borde o túmbala.')
    # 4. Caudal, temperatura y tiempo por capa.
    tope = num('filament_max_volumetric_speed'); q = P[:, 9]; q99 = float(np.percentile(q[L > 1], 99.5)) if (L > 1).any() else 0.0
    if tope and q99 > tope * 1.08: avisa('mal' if q99 > tope * 1.4 else 'ojo', 'caudal', f'Pide {es(q99)} mm³/s y el filamento está pensado para {es(tope)}. Saldrá con falta de material: baja la velocidad.')
    lo_t, hi_t = num('nozzle_temperature_range_low'), num('nozzle_temperature_range_high')
    if not temps and '_macro' in conf: temps, camas = [int(num('nozzle_temperature_initial_layer'))], camas or [int(num('hot_plate_temp_initial_layer'))]; avisa('ojo', 'temperatura', 'La temperatura la pone una macro de la impresora. Comprueba que sea la buena.')
    elif not temps: avisa('mal', 'temperatura', 'No calienta la boquilla en ningún momento.')
    elif hi_t and not lo_t - 1 <= max(temps) <= hi_t + 1: avisa('ojo', 'temperatura', f'La boquilla va a {max(temps)} °C y el fabricante del filamento da entre {lo_t:.0f} y {hi_t:.0f}.')
    mat = conf.get('filament_type', '').split(';')[0].upper(); minimo = {'PLA': 45, 'PETG': 60, 'ABS': 80, 'ASA': 80, 'PA': 60, 'PC': 80}.get(mat.split('-')[0], 0)
    if max(camas, default=0) < minimo: avisa('ojo', 'cama-fria', f'La cama va a {max(camas, default=0)} °C y el {mat} suele necesitar al menos {minimo} para agarrar. Mira qué placa hay elegida en el laminador.')
    seg = np.hypot(S[:, 2] - S[:, 0], S[:, 3] - S[:, 1]) / np.maximum(S[:, 5], .1); por_capa = np.bincount(capa, seg, len(zs))
    escala = tiempo / seg.sum() if tiempo and seg.sum() else 1.0; por_capa_r = por_capa * escala
    if len(zs) > 4 and por_capa_r[1:-1].min() < 3.5:
        k = int(np.argmin(por_capa_r[1:-1])) + 1; avisa('ojo', 'enfriado', f'La capa {k + 1} dura unos {es(por_capa_r[k])} s y puede quedar blanda. Imprime dos copias a la vez o baja la velocidad.', capa=k + 1)
    gr = lambda *ks: next((num(k) for k in ks if k in conf), 0.0)
    gramos = gr('total filament used [g]', 'filament used [g]'); mm3 = gr('filament used [cm3]')
    sop = P[:, 6] == 7; masa = (L * P[:, 7] * P[:, 8]); d_sop = float(masa[sop].sum() / max(masa.sum(), 1e-9))
    r = dict(veredicto='fallara' if any(p['nivel'] == 'mal' for p in prob) else 'revisar' if prob else 'lista', problemas=prob, islas=islas[:40], capas=len(zs), alto=round(float(zs[-1]), 2), segundos=int(tiempo or seg.sum()), gramos=round(gramos, 2), cm3=round(mm3, 2),
             coste=round(gr('total filament cost', 'filament cost') or gramos / 1000 * (gr('filament_cost') or 20), 3), contacto=round(contacto, 1), borde=round(borde, 1), caudal=round(q99, 2), caudal_max=tope, velocidad_max=round(float(P[:, 5].max())), boquilla_temp=max(temps, default=0), cama_temp=max(camas, default=0), retracciones=retr,
             soporte=round(100 * d_sop, 1), aire=round(float(vuelo.sum()), 1), luz=round(float(luz.max()), 1), impresora=conf.get('printer_model', ''), material=conf.get('filament_type', '').split(';')[0], capa=num('layer_height'), paredes=int(num('wall_loops')), relleno=num('sparse_infill_density'),
             cama=[*np.array(area).min(0).tolist(), *np.array(area).max(0).tolist(), H] if area else None, reparto={TIPOS[t]: round(100 * float(masa[P[:, 6] == t].sum() / masa.sum()), 1) for t in range(1, 11) if (P[:, 6] == t).any()},
             limites=['La prueba mira geometría, caudal y temperaturas. No predice alabeo, humedad del filamento, ni una cama mal nivelada.'])
    if destino:
        d = S; paso = 1
        if len(d) > MAX_SEG: d = d[pieza]; capa = capa[pieza]; seg = seg[pieza]
        if len(d) > MAX_SEG: r['recortado'] = True; capa = capa[:MAX_SEG]; seg = seg[:MAX_SEG]; d = d[:MAX_SEG]
        t = (np.cumsum(seg) * escala).astype('<f4'); por = len(d)
        with open(destino / 'capas.bin', 'wb') as f:
            for col in (0, 1, 2, 3, 4): f.write(d[:, col].astype('<f4').tobytes())
            f.write(t.tobytes()); f.write(d[:, 6].astype('u1').tobytes()); f.write(np.clip(d[:, 7] * 100, 0, 255).astype('u1').tobytes()); f.write(np.clip(d[:, 8] * 100, 0, 255).astype('u1').tobytes()); f.write(np.clip(d[:, 5] / 2, 0, 255).astype('u1').tobytes()); f.write(np.clip(d[:, 9] * 8, 0, 255).astype('u1').tobytes())
            r['segmentos'] = por; r['fin_capa'] = np.searchsorted(capa, np.arange(len(zs)), 'right').tolist() if (np.diff(capa) >= 0).all() else np.maximum.accumulate([int(np.flatnonzero(capa == k)[-1]) + 1 if (capa == k).any() else 0 for k in range(len(zs))]).tolist()
            r['alturas'] = [round(float(v), 3) for v in zs]; r['tiempos_capa'] = [round(float(v), 1) for v in por_capa_r]; r['tipos'] = TIPOS
    return r

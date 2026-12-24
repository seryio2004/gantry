"""Crea un prototipo de seguro: prototipo.py <carpeta con peticion.json y, si se suben, cuerpo.stl o pestillo.stl>.

Deja en la carpeta modelos/, montaje.json y ficha.json, con la misma forma que una versión de la biblioteca."""
import json, sys, traceback
from datetime import date
from pathlib import Path
import numpy as np
import trimesh
from comun import RAIZ, Peticion, es

carpeta = Path(sys.argv[1])


def crear(p):
    base = str(p.get('base') or 'bassdojo-seguro-correa/v5.3/C').strip('/'); f = (RAIZ / base / 'montaje.json').resolve()
    if RAIZ not in f.parents or not f.is_file():
        raise Peticion(f'No existe la versión de partida «{base}».')
    datos = json.loads(f.read_text()); conf = datos.get('anclaje')
    if not conf:
        raise Peticion('La versión de partida no es un seguro de correa.')
    (carpeta / 'modelos').mkdir(exist_ok=True); medidas, problemas = None, []
    subidas = [n for n in ('cuerpo', 'pestillo') if (carpeta / f'{n}.stl').is_file()]
    if subidas:
        for q in datos['piezas']:
            papel = 'cuerpo' if q['id'] == conf['cuerpo'] else 'pestillo' if q['id'] == conf['pestillo'] else None; origen = f.parent / q['archivo']; destino = f"modelos/{q['id']}.stl"
            m = trimesh.load(origen, force='mesh')
            if papel in subidas:
                try:
                    nueva = trimesh.load(carpeta / f'{papel}.stl', force='mesh', file_type='stl')
                except Exception:
                    raise Peticion(f'No se puede leer el STL del {papel}.')
                if not len(nueva.faces) or not np.isfinite(nueva.vertices).all():
                    raise Peticion(f'El STL del {papel} está vacío o dañado.')
                if nueva.body_count > 1:
                    raise Peticion(f'El STL del {papel} trae {nueva.body_count} cuerpos. Sube solo esa pieza.')
                if not nueva.is_volume:
                    problemas.append(f'La malla del {papel} no está cerrada: el resultado es menos fiable.')
                # Vale en las coordenadas del archivo original o ya colocada en su sitio.
                lugar = np.array(q.get('posicion', [0, 0, 0]), float); centro = nueva.bounds.mean(0); original = m.bounds.mean(0)
                if np.abs(centro - original).max() <= 4:
                    pass
                elif not any(q.get('giro', [0, 0, 0])) and np.abs(centro - original - lugar).max() <= 4:
                    q.pop('posicion', None)
                else:
                    raise Peticion(f'El {papel} no está en el mismo sitio que el de {base}: su centro cae en {centro.round(1).tolist()} y debería estar cerca de {original.round(1).tolist()}. Expórtalo sin moverlo.')
                m = nueva
            m.export(carpeta / destino); q['archivo'] = destino
            if papel == 'cuerpo':
                cuerpo = m
        # Altura a la que asienta la cabeza: se mide bajo ella, en el fondo de la U.
        z = cuerpo.ray.intersects_location([[0, -5.8, 50]], [[0, 0, -1]], multiple_hits=False)[0]
        if not len(z):
            raise Peticion('No encuentro el asiento de la cabeza en el cuerpo: ¿está centrado como el original?')
        conf['asiento'] = round(float(z[0][2]), 2); resumen = f"{' y '.join(subidas).capitalize()} propio{'s' if len(subidas) > 1 else ''}, sobre {base.split('/', 1)[1].replace('/', ' ')}."
    else:
        from generador import PARAMETROS, generar
        medidas, piezas, impresion, problemas = generar(p.get('medidas') or {})
        for n, m in piezas.items():
            m.export(carpeta / 'modelos' / f'{n}.stl')
        impresion.export(carpeta / 'modelos' / 'seguro-completo.stl')
        datos['piezas'] = [{'id': 'cuerpo', 'nombre': 'Cuerpo', 'archivo': 'modelos/cuerpo.stl'}, {'id': 'pestillo', 'nombre': 'Pestillo', 'archivo': 'modelos/pestillo.stl'}, {'id': 'tapon', 'nombre': 'Tapón', 'archivo': 'modelos/tapon.stl'}]
        datos['anclaje'] = {'cuerpo': 'cuerpo', 'pestillo': 'pestillo', 'asiento': medidas['asiento']}
        cambios = [f'{PARAMETROS[k][0].lower()} {es(v, 2)}' for k, v in medidas.items() if abs(v - PARAMETROS[k][3]) > 1e-9]
        resumen = (', '.join(cambios).capitalize() + '.') if cambios else 'Igual que la v5.3 C.'
    for n in ('cuerpo', 'pestillo'):
        (carpeta / f'{n}.stl').unlink(missing_ok=True)
    (carpeta / 'montaje.json').write_text(json.dumps(datos, ensure_ascii=False, indent=2))
    (carpeta / 'ficha.json').write_text(json.dumps({'nombre': p['nombre'], 'fecha': str(date.today()), 'estado': 'sin-probar', 'resumen': resumen, 'medidas': medidas, 'problemas': problemas, 'origen': p.get('origen', 'web')}, ensure_ascii=False, indent=2))


try:
    crear(json.loads((carpeta / 'peticion.json').read_text()))
except Peticion as e:
    print(json.dumps({'error': str(e)})); sys.exit(2)
except Exception:
    traceback.print_exc(); sys.exit(1)

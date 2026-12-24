"""Servicio interno del laminador. Solo lo llama el visor, que es quien lleva la cola y da la cara en la red."""
import json, threading, traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import perfiles as pf
from perfiles import Peticion
from laminar import PATRONES, RECETAS, laminar, malla, orientaciones, ruta
from modelar import modelar
from prueba import probar

SALIDA = Path('/impresiones')
turno = threading.Semaphore(2)


def carpeta(p):
    if not re.fullmatch(r'p\d{8}-\d{6}-[0-9a-f]{4}(/[a-z0-9-]{1,40})?', str(p.get('id', ''))): raise Peticion('Falta el identificador del trabajo.')
    d = SALIDA / p['id']; d.mkdir(parents=True, exist_ok=True); return d


def impresoras(p):
    q = str(p.get('buscar') or '').lower().split()
    r = [dict(nombre=n, marca=m, boquillas=sorted(b)) for n, (m, b) in sorted(pf.impresoras().items()) if all(t in n.lower() for t in q)]
    if len(r) <= 3:
        for x in r:
            for b in x['boquillas'][:1] if '0.4' not in x['boquillas'] else ['0.4']:
                mar, _, nm = pf.maquina(x['nombre'], b)
                x['materiales'] = sorted({(f.get('filament_type') or [''])[0] for f in pf.filamentos(mar, nm).values()} - {''})
    return dict(total=len(r), impresoras=r)


def hacer_laminar(p):
    d = carpeta(p); ficha = laminar(p, d); r = probar(d / 'pieza.gcode', d if p.get('capas', True) else None)
    # Cuánto plástico queda dentro respecto a la pieza maciza: sirve para corregir la resistencia.
    util = r.get('cm3', 0) * (1 - r.get('soporte', 0) / 100) / ficha['copias']; ficha['macizo'] = round(min(1, util / max(ficha['volumen'], 1e-6)), 3)
    return dict(ficha=ficha, prueba=r)


def hacer_probar(p):
    d = carpeta(p); return dict(prueba=probar(ruta(p.get('gcode'), ('.gcode',)), d))


RUTAS = {'/impresoras': impresoras, '/laminar': hacer_laminar, '/probar': hacer_probar, '/modelar': modelar, '/orientar': lambda p: dict(orientaciones=orientaciones(malla(p.get('pieza')))), '/opciones': lambda p: dict(recetas=RECETAS, patrones=PATRONES)}


class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def responder(self, codigo, d):
        b = json.dumps(d, ensure_ascii=False, default=lambda x: x.item()).encode()
        self.send_response(codigo); self.send_header('Content-Type', 'application/json; charset=utf-8'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self): self.responder(200 if self.path == '/salud' else 404, {})

    def do_POST(self):
        try:
            p = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
            if self.path not in RUTAS: return self.responder(404, {'error': 'No existe.'})
            with turno: self.responder(200, RUTAS[self.path](p))
        except Peticion as e: self.responder(400, {'error': str(e)})
        except Exception: traceback.print_exc(); self.responder(500, {'error': 'Fallo interno del laminador.'})

    def log_message(self, *a): pass


pf.impresoras()  # deja leídos los perfiles antes de atender
print(f'Laminador listo: {len(pf.impresoras())} impresoras')
ThreadingHTTPServer(('', 8090), H).serve_forever()

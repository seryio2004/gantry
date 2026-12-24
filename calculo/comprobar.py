"""Impide publicar un motor sin validar: la huella de validacion.json tiene que ser la de estos archivos, y todas las pruebas, superadas."""
import hashlib, json, sys
from pathlib import Path
AQUI = Path(__file__).parent; MOTOR = ['comun.py', 'solido.py', 'esfuerzo.py', 'rotura.py', 'anclaje.py', 'ccx.py', 'tetra.py', 'materiales.json', 'requirements.txt']


def huella():
    return hashlib.sha256(b''.join((AQUI / f).read_bytes() for f in MOTOR)).hexdigest()[:16]


if __name__ == '__main__':
    v = json.loads((AQUI / 'validacion.json').read_text())
    if v.get('huella') != huella():
        sys.exit('El motor ha cambiado desde la última validación. Pasa validacion/lanzar.sh antes de publicar.')
    if v['superadas'] != v['total']:
        sys.exit(f"Hay {v['total'] - v['superadas']} pruebas sin superar. No se publica.")
    print(f"Motor validado el {v['fecha']}: {v['superadas']} de {v['total']} pruebas.")

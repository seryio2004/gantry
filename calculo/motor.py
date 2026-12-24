"""Ejecuta un ensayo: motor.py <carpeta con peticion.json>. Deja ahí resultado.json y las mallas."""
import json, sys, traceback
from pathlib import Path

carpeta = Path(sys.argv[1])
try:
    p = json.loads((carpeta / 'peticion.json').read_text())
    from comun import Peticion
    if p.get('tipo') == 'esfuerzo':
        from esfuerzo import ensayo
    elif p.get('tipo') == 'tolerancias':
        from tolerancias import ensayo
    elif p.get('tipo') == 'anclaje':
        from anclaje import ensayo
    else:
        raise ValueError('tipo')
    try:
        ensayo(p, carpeta)
    except Peticion as e:
        print(json.dumps({'error': str(e)})); sys.exit(2)
    except (KeyError, TypeError, AttributeError, ValueError) as e:
        traceback.print_exc()
        print(json.dumps({'error': f'La petición o el montaje tienen un dato que falta o no es válido ({type(e).__name__}: {e}).'})); sys.exit(2)
except Exception:
    traceback.print_exc(); sys.exit(1)

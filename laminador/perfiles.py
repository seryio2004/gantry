"""Perfiles oficiales que trae ElegooSlicer: impresoras, procesos y filamentos, con la herencia ya resuelta."""
import json, re
from functools import lru_cache
from pathlib import Path

BASE = Path('/opt/elegoo/resources/profiles')


class Peticion(ValueError):
    """Error que se enseña tal cual a quien pidió el trabajo."""


@lru_cache(None)
def marca(nombre):
    d = json.loads((BASE / f'{nombre}.json').read_text())
    return {t: {x['name']: BASE / nombre / x['sub_path'] for x in d.get(f'{t}_list', [])} for t in ('machine_model', 'machine', 'process', 'filament')}


@lru_cache(None)
def resuelto(mar, tipo, nombre):
    f = marca(mar)[tipo].get(nombre) or marca('OrcaFilamentLibrary')[tipo].get(nombre)
    if not f:
        raise Peticion(f'Falta el perfil «{nombre}».')
    d = json.loads(f.read_text())
    padre = d.pop('inherits', '')
    return {**(resuelto(mar, tipo, padre) if padre else {}), **d}


@lru_cache(None)
def impresoras():
    """{nombre del modelo: (marca, {boquilla: nombre del perfil de máquina})}"""
    r = {}
    for f in sorted(BASE.glob('*.json')):
        if f.stem in ('blacklist', 'OrcaFilamentLibrary') or not (BASE / f.stem).is_dir():
            continue
        for n in marca(f.stem)['machine']:
            try:
                m = resuelto(f.stem, 'machine', n)
            except (Peticion, OSError, ValueError):
                continue
            if m.get('instantiation') == 'true' and m.get('printer_model'):
                r.setdefault(m['printer_model'], (f.stem, {}))[1].setdefault(str(m.get('printer_variant', '0.4')), n)
    return r


def maquina(modelo, boquilla='0.4'):
    todas = impresoras()
    buscado = str(modelo or 'Elegoo Neptune 4 Pro').lower()
    hay = [m for m in todas if m.lower() == buscado] or [m for m in todas if buscado in m.lower()]
    if not hay:
        raise Peticion(f'No conozco la impresora «{modelo}». Búscala con listar_impresoras.')
    m = min(hay, key=len)
    mar, bo = todas[m]
    b = str(boquilla or '0.4').replace(',', '.')
    if b not in bo:
        raise Peticion(f'La {m} no tiene perfil para boquilla de {b} mm. Hay: {", ".join(sorted(bo))}.')
    return mar, m, bo[b]


def _vale(p, maq, mar=None):
    c = p.get('compatible_printers') or []
    if c or not p.get('compatible_printers_condition') or not mar:
        return maq in c
    # Prusa no da una lista, sino una condición: notas de la impresora y diámetro de boquilla.
    m = resuelto(mar, 'machine', maq)
    notas = m.get('printer_notes', '')
    notas = '\n'.join(notas) if isinstance(notas, list) else str(notas)
    for t in re.split(r'\s+and\s+', p['compatible_printers_condition']):
        t = t.strip()
        if (q := re.fullmatch(r'printer_notes\s*([=!])~\s*/(.*)/', t)):
            if bool(re.search(q[2], notas, re.S)) != (q[1] == '='):
                return False
        elif (q := re.fullmatch(r'nozzle_diameter\[0\]\s*([=!])=\s*([\d.]+)', t)):
            if (abs(uno(m.get('nozzle_diameter')) - float(q[2])) < 1e-6) != (q[1] == '='):
                return False
        else:
            return False
    return True


def procesos(mar, maq):
    r = []
    for n in marca(mar)['process']:
        p = resuelto(mar, 'process', n)
        if p.get('instantiation') == 'true' and _vale(p, maq, mar):
            r.append(p)
    return r


def filamentos(mar, maq):
    r = {}
    for origen in (mar, 'OrcaFilamentLibrary'):
        for n in marca(origen)['filament']:
            p = resuelto(origen, 'filament', n)
            if p.get('instantiation') == 'true' and (_vale(p, maq, mar) or (origen != mar and not p.get('compatible_printers'))):
                r.setdefault(n, p)
    return r


def uno(v, defecto=0.0):
    v = v[0] if isinstance(v, list) else v
    try:
        return float(str(v).rstrip('%'))
    except (TypeError, ValueError):
        return defecto


def filamento(mar, maq, material):
    """Un material (PLA, PETG…) o el nombre completo de un filamento."""
    todos = filamentos(mar, maq)
    material = str(material or 'PLA')
    if material in todos:
        return todos[material]
    tipo = {'PA': 'PA', 'NAILON': 'PA', 'NYLON': 'PA'}.get(material.upper(), material.upper())
    hay = [n for n, p in todos.items() if (p.get('filament_type') or [''])[0].upper() == tipo]
    if not hay:
        tipos = sorted({(p.get('filament_type') or [''])[0] for p in todos.values()})
        raise Peticion(f'No hay perfil de «{material}» para esta impresora. Hay: {", ".join(t for t in tipos if t)}.')
    serie = resuelto(mar, 'machine', maq).get('default_filament_profile') or []
    propios, casa = marca(mar)['filament'], pf_casa(mar, maq)
    # Primero el que recomienda el fabricante; después los de su marca, los genéricos y los nombres más simples.
    return todos[min(hay, key=lambda n: (n not in serie, not n.lower().startswith(casa), 'generic' not in n.lower(), n not in propios, len(n), n))]


def pf_casa(mar, maq):
    return resuelto(mar, 'machine', maq).get('printer_model', '').lower().split(' ')[0]

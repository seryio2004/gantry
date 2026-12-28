"""Equivalent cantilever from deposited G-code volume, not the STL envelope."""
import math
import os
import re
from pathlib import Path


def segments(lines):
    x = y = z = e = 0.
    relative = relative_e = False
    feature, height = '', 0.
    for line in lines:
        code, _, tag = line.partition(';')
        key, _, val = tag.strip().partition(':')
        if key in ('TYPE','FEATURE'):
            feature = val.strip().lower()
        if key == 'HEIGHT':
            height = float(val)
        tokens = code.upper().split()
        if not tokens:
            continue
        op = tokens[0]
        if op in ('G90','G91'):
            relative = op == 'G91'
        elif op in ('M82','M83'):
            relative_e = op == 'M83'
        elif op in ('G20','M200'):
            raise ValueError('Only mm and non-volumetric E supported')
        elif op in ('G1','G0','G2','G3','G92'):
            d = {s[0]:float(s[1:]) for s in tokens[1:] if s[0] in 'XYZE'}
            if op == 'G92':
                x,y,z,e = [d.get(k,v) for k,v in zip('XYZE',(x,y,z,e))]
                continue
            nx,ny,nz = [v+d.get(k,0) if relative else d.get(k,v) for k,v in zip('XYZ',(x,y,z))]
            de = d.get('E',0) if relative_e else d.get('E',e)-e
            if de > 0 and feature and not any(s in feature for s in ('support','skirt','brim','custom','prime','wipe')):
                if op in ('G2','G3'):
                    raise ValueError('Linearize extruding arcs before analysis')
                if (nx,ny) != (x,y):
                    if height <= 0 or height > 5 or nz != z:
                        raise ValueError('Need planar layers and ;HEIGHT: tags')
                    yield x,y,nx,ny,z-height/2,height,de,feature
            x,y,z,e = nx,ny,nz,e+de


def beam(a):
    pid = a['print_id']
    if not re.fullmatch(r'p[0-9]{8}-[0-9]{6}-[a-f0-9]{4}',pid):
        raise ValueError('Invalid print ID')
    path = Path(os.getenv('IMPRESIONES','/impresiones'))/pid/'pieza.gcode'
    with path.open() as f:
        return solve(segments(f),a)


def solve(paths,a):
    start,end = a['span_mm']
    lo,hi = a['strip_mm']
    n = a.get('bins',16)
    axis = a['axis']
    E,ratio,F = a['modulus_mpa'],a['transverse_ratio'],a['force_n']
    diameter = a.get('filament_mm',1.75)
    if not (axis in ('x','y') and 1 <= n <= 100 and end > start and hi > lo and
            E > 0 and 0 < ratio <= 1 and F > 0 and 0 < diameter <= 5):
        raise ValueError('Invalid beam parameters')
    dx = (end-start)/n
    sums = [[0.]*4 for _ in range(n)]
    totals = {}
    for x,y,X,Y,z,h,de,feature in paths:
        if axis == 'y':
            x,y,X,Y = y,x,Y,X
        du,dv = X-x,Y-y
        if max(x,X)<start or min(x,X)>=end or max(y,Y)<lo or min(y,Y)>=hi:
            continue
        if dv:
            t0,t1 = sorted(((lo-y)/dv,(hi-y)/dv))
        else:
            t0,t1 = 0,1
        cos = abs(du)/math.hypot(du,dv)
        modulus = E*(ratio+(1-ratio)*cos**4)
        for i in range(max(0,int((min(x,X)-start)/dx)),min(n,int((max(x,X)-start)/dx)+1)):
            u = start+i*dx
            s,t = sorted(((u-x)/du,(u+dx-x)/du)) if du else (0,1)
            volume = max(0,min(1,t,t1)-max(0,s,t0))*de*math.pi*(diameter/2)**2
            weighted = modulus*volume/dx
            row = sums[i]
            row[0] += weighted
            row[1] += weighted*z
            row[2] += weighted*(z*z+h*h/12)
            row[3] += volume/dx
            totals[feature] = totals.get(feature,0)+volume
    sections,tip = [],0
    for i,(ea,ez,ez2,area) in enumerate(sums):
        if ea <= 0 or ez2 <= ez**2/ea:
            raise ValueError(f'No stiffness in bin {i}. Check bed coordinates and path tags.')
        ei = ez2-ez**2/ea
        arm = (n-i)*dx
        tip += F*(arm**3-(arm-dx)**3)/(3*ei)
        sections.append(dict(area_mm2=area, neutral_z_mm=ez/ea, ei_n_mm2=ei))
    return dict(tip_mm=tip, sections=sections, deposited_mm3=totals,
                limits='Z tip force, fixed at span start. Perfect bonding, smeared sections, estimated directional stiffness. Select ONE continuous beam. No joint, buckling or failure prediction.')

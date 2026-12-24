"""Las mismas probetas con Akantu (EPFL, akantu.ch), motor libre con campo de fase. Montaje del ejemplo oficial phasefield-static.py."""
import sys, os, tempfile, time
import numpy as np, gmsh
import akantu as aka
from rotura_casos import E, GC, KC, MAT, F_sent, F_dent, F_senb

NU = MAT['poisson']; Es, NUs = E * (1 + 2 * NU) / (1 + NU) ** 2, NU / (1 + NU)  # tensión plana escrita como deformación plana equivalente
L0 = .5; FINO = L0 / 5


def mallar(W, H, a, dos, apoyo):
    """Rectángulo [0,W]×[±H/2] con ranura fina; los elementos son pequeños en el camino de la grieta."""
    gmsh.initialize(); gmsh.option.setNumber('General.Terminal', 0); gmsh.option.setNumber('Mesh.MshFileVersion', 2.2); o = gmsh.model.occ; g = .1
    r = o.addRectangle(0, -H / 2, 0, W, H); t = [(2, o.addRectangle(-1, -g / 2, 0, a + 1, g))] + ([(2, o.addRectangle(W - a, -g / 2, 0, a + 1, g))] if dos else [])
    o.cut([(2, r)], t); o.synchronize(); s = [x[1] for x in gmsh.model.getEntities(2)]; gmsh.model.addPhysicalGroup(2, s, name='plate')
    f = gmsh.model.mesh.field; b = f.add('Box'); [f.setNumber(b, k, v) for k, v in dict(VIn=FINO, VOut=2.5, XMin=a - .5, XMax=a + 4, YMin=-.7, YMax=.7, Thickness=10).items()]
    if dos: c = f.add('Box'); [f.setNumber(c, k, v) for k, v in dict(VIn=FINO, VOut=2.5, XMin=W - a - 4, XMax=W - a + .5, YMin=-.7, YMax=.7, Thickness=10).items()]; m = f.add('Min'); f.setNumbers(m, 'FieldsList', [b, c]); b = m
    f.setAsBackgroundMesh(b)
    for k in ('MeshSizeExtendFromBoundary', 'MeshSizeFromPoints', 'MeshSizeFromCurvature'): gmsh.option.setNumber('Mesh.' + k, 0)
    gmsh.model.mesh.generate(2); gmsh.write('p.msh'); gmsh.finalize()


def correr(W, H, B, a, tipo, teo, S=None):
    antes = os.getcwd(); d = tempfile.mkdtemp(); os.chdir(d); t0 = time.time()
    try:
        mallar(W, H, a, tipo == 'dent', None)
        open('m.dat', 'w').write(f'material phasefield [\n name = plate\n rho = 1.\n E = {Es}\n nu = {NUs}\n eta = 1e-8\n Plane_Stress = false\n]\nphasefield exponential [\n name = plate\n l0 = {L0}\n gc = {GC}\n E = {Es}\n nu = {NUs}\n]\n')
        aka.parseInput('m.dat'); mesh = aka.Mesh(2); mesh.read('p.msh'); mo = aka.CouplerSolidPhaseField(mesh); so, ph = mo.getSolidMechanicsModel(), mo.getPhaseFieldModel()
        for x, tol in ((so, 1e-8), (ph, 1e-4)):
            x.initFull(_analysis_method=aka._static); q = x.getNonLinearSolver('static'); q.set('max_iterations', 100); q.set('threshold', tol); q.set('convergence_type', aka.SolveConvergenceCriteria.solution)
        P, u, bl, fi, da = mesh.getNodes(), so.getDisplacement(), so.getBlockedDOFs(), so.getInternalForce(), ph.getDamage(); y0, y1 = P[:, 1].min(), P[:, 1].max()
        if tipo == 'senb':
            i = [np.argmin(np.hypot(P[:, 0], P[:, 1] - y)) for y in (-S / 2, S / 2)]; bl[i, 0] = True; bl[i[0], 1] = True; c = np.flatnonzero((np.abs(P[:, 1]) < 1.) & (P[:, 0] > W - 1e-6)); eje, sg = 0, -1
        elif tipo == 'sent':
            # Se tira de un pasador en el centro: la placa puede girar, como supone la fórmula. Junto a los pasadores no se deja dañar.
            i, c = [np.array([np.argmin(np.hypot(P[:, 0] - W / 2, P[:, 1] - y))]) for y in (y0, y1)]; bl[i] = True; bl[c, 0] = True; eje, sg = 1, 1
            ph.getBlockedDOFs()[np.abs(P[:, 1]) > H / 4] = True
        else:
            b = P[:, 1] < y0 + 1e-6; bl[b, 1] = True; bl[np.flatnonzero(b)[0], 0] = True; c = np.flatnonzero(P[:, 1] > y1 - 1e-6); eje, sg = 1, 1
        bl[c, eje] = True; curva = []; val = 0.; paso = 1e-3; primero = None
        for n in range(400):
            val += paso; u[c, eje] = sg * val; du = u.copy(); dd = da.copy()
            for it in range(250):
                mo.solve('static', 'static'); e1, e2 = np.linalg.norm(u - du), np.linalg.norm(da - dd); du, dd = u.copy(), da.copy()
                if e1 < 1e-5 and e2 < 1e-4: break
            T = abs(fi[c, eje].sum()) * B; curva.append((val, T)); pico = max(x[1] for x in curva)
            if os.environ.get('VER'): print(n, it, round(val, 5), round(T, 1), round(float(da.max()), 3), round(time.time() - t0), flush=True)
            if primero is None:
                primero = T / val; val = .85 * teo / primero; paso = .02 * teo / primero  # hasta el 70 % va de una vez
            # La grieta ya corre sola: el máximo ha pasado.
            if T < .93 * pico or it == 249: break
        return {'pico': pico, 'nodos': len(P), 'curva': curva, 'segundos': round(time.time() - t0)}
    finally:
        os.chdir(antes)


CASOS = {
    'SENT 0,25': (40, 80, 4, 10, 'sent', KC / np.sqrt(np.pi * 10) / F_sent(.25) * 160), 'SENT 0,4': (40, 80, 4, 16, 'sent', KC / np.sqrt(np.pi * 16) / F_sent(.4) * 160), 'SENT 0,5': (40, 80, 4, 20, 'sent', KC / np.sqrt(np.pi * 20) / F_sent(.5) * 160),
    'DENT 0,25': (40, 80, 4, 10, 'dent', KC / np.sqrt(np.pi * 10) / F_dent(.5) * 160),
    'SENB 0,3': (20, 90, 4, 6, 'senb', KC * 4 * 20 ** 1.5 / 80 / F_senb(.3), 80), 'SENB 0,5': (20, 90, 4, 10, 'senb', KC * 4 * 20 ** 1.5 / 80 / F_senb(.5), 80),
}
if __name__ == '__main__':
    import json
    for k in sys.argv[2:] or CASOS:
        c = CASOS[k]; r = correr(*c); print(k, round(r['pico']), round(c[5]), round(r['pico'] / c[5], 3), r['nodos'], r['segundos'], 's', len(r['curva']), flush=True)
        json.dump(r, open(f"{sys.argv[1]}/{k.replace(' ', '-').replace(',', '')}.json", 'w'))

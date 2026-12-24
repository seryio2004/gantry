"""Placas con grieta cuya carga de rotura se conoce por mecánica de fractura (Tada, Paris e Irwin; ASTM E399 y D5045)."""
import sys, time
import numpy as np
import trimesh
sys.path[:0] = ['/app/calculo', str(__import__('pathlib').Path(__file__).resolve().parents[1] / 'calculo')]
from solido import Solido, material
import rotura

MAT = material('PLA'); E, GC, SIGMA = MAT['modulo'], MAT['tenacidad'], MAT['resistencia']; KC = np.sqrt(E * GC)  # tensión plana, N/mm^1.5


def caja(x0, x1, y0, y1, z0, z1):
    m = trimesh.creation.box((x1 - x0, y1 - y0, z1 - z0)); m.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); return m


def placa(W, H, B, a, ranura, dos=False):
    """Placa en el plano XY, grieta en X desde el borde izquierdo a media altura. Se imprime tumbada: las capas no intervienen."""
    q = [caja(-1, a, -ranura / 2, ranura / 2, -1, B + 1)] + ([caja(W - a, W + 1, -ranura / 2, ranura / 2, -1, B + 1)] if dos else [])
    return trimesh.boolean.difference([caja(0, W, -H / 2, H / 2, 0, B)] + q)


def correr(m, preparar, n=26000):
    s = Solido(m, 9000, MAT, n).montar(); P = s.P; F, muelle, sujeto, cargado = preparar(P, s)
    r = rotura.Rotura(s, F, fijos=np.zeros(len(P), bool), protegido=P[sujeto | cargado]); r.muelle[:] = muelle * 1e3 * np.abs(r.K0).max()
    t = time.time(); h, g, parte, pico = r.correr(1., sujeto, cargado); return {'pico': float(pico), 'parte': bool(parte), 'elementos': len(s.ix), 'paso': float(r.paso), 'l': float(r.l), 'zeta': float(r.zeta), 'segundos': round(time.time() - t), 'curva': [(x['mm'], x['T']) for x in h]}


def traccion(P, s):
    y0, y1 = P[:, 1].min(), P[:, 1].max(); a, b = P[:, 1] < y0 + 1e-3, P[:, 1] > y1 - 1e-3; F = np.zeros(3 * len(P)); F[1::3] = s.reparto(b); m = np.zeros(3 * len(P)); m[1::3] = a
    k = np.flatnonzero(a)[0]; m[3 * k] = m[3 * k + 2] = 1; k2 = np.flatnonzero(a)[np.argmax(P[a, 0])]; m[3 * k2 + 2] = 1; k3 = np.flatnonzero(a)[np.argmax(P[a, 2] - P[a, 0] * 1e-3)]; m[3 * k3] = 1
    return F, m, a, b


def flexion(S, paso_apoyo=1.):
    def f(P, s):
        x, y = P[:, 1], P[:, 0]; W = y.max(); ap = [(np.abs(x - q) <= max(s.hy * .6, paso_apoyo)) & (y < 1e-3) for q in (-S / 2, S / 2)]; c = (np.abs(x) <= max(s.hy * .6, paso_apoyo)) & (y > W - 1e-3)
        F = np.zeros(3 * len(P)); F[0::3] = -c.astype(float) / c.sum(); m = np.zeros(3 * len(P)); m[0::3] = ap[0] | ap[1]; i = np.flatnonzero(ap[0]); m[3 * i[0] + 1] = 1; m[3 * i + 2] = 1; j = np.flatnonzero(ap[1]); m[3 * j + 2] = 1; return F, m, ap[0] | ap[1], c
    return f


F_sent = lambda q: 1.122 - .231 * q + 10.55 * q ** 2 - 21.71 * q ** 3 + 30.382 * q ** 4
F_dent = lambda q: (1.122 - .561 * q - .205 * q ** 2 + .471 * q ** 3 - .190 * q ** 4) / np.sqrt(1 - q)
F_senb = lambda q: 3 * np.sqrt(q) * (1.99 - q * (1 - q) * (2.15 - 3.93 * q + 2.7 * q ** 2)) / (2 * (1 + 2 * q) * (1 - q) ** 1.5)  # S/W = 4

if __name__ == '__main__':
    for nombre, W, H, B, a, dos in (('SENT 0,25', 40, 80, 4, 10, 0), ('SENT 0,4', 40, 80, 4, 16, 0), ('SENT 0,5', 40, 80, 4, 20, 0), ('DENT 0,25', 40, 80, 4, 10, 1)):
        for ran in (1.4,):
            r = correr(placa(W, H, B, a, ran, dos), traccion); teo = KC / np.sqrt(np.pi * a) / ((F_dent(2 * a / W) if dos else F_sent(a / W))) * W * B
            print(nombre, 'pico %.0f teoria %.0f razon %.2f' % (r['pico'], teo, r['pico'] / teo), {k: v for k, v in r.items() if k != 'curva'}, flush=True)
    for q in (.3, .5):
        W, B = 20, 4; S = 4 * W; r = correr(placa(W, S + 10, B, q * W, 1.4), flexion(S)); teo = KC * B * W ** 1.5 / S / F_senb(q)
        print('SENB', q, 'pico %.0f teoria %.0f razon %.2f' % (r['pico'], teo, r['pico'] / teo), {k: v for k, v in r.items() if k != 'curva'}, flush=True)

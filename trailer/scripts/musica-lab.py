"""Music and effects for lab.html, synthesized: 120 BPM, F minor, no voice. Domino clicks use the simulated topple times.
Usage: uv run --no-project --with numpy,scipy,pyloudnorm python scripts/musica-lab.py"""
import json, math
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.io import wavfile
import pyloudnorm as ln
R = Path(__file__).resolve().parent.parent; SR = 48000; T = 48; N = T*SR; rng = np.random.default_rng(11)
D = json.loads((R/'public/datos/lab/lab.json').read_text())
bat, mus, fx = (np.zeros((N, 2)) for _ in range(3)); bombos = []
eje = lambda d: np.arange(int(d*SR))/SR
def f(x, a, b=None, t='low', o=2): return sosfilt(butter(o, (a, b) if b else a, 'band' if b else t, fs=SR, output='sos'), x, axis=0)
def pon(bus, s, t, g=1., pan=0.):
    i = int(round(t*SR))
    if i < 0 or i >= N: return
    if s.ndim == 1: s = np.c_[s*np.cos((pan+1)*np.pi/4), s*np.sin((pan+1)*np.pi/4)]*1.41
    s = s[:N-i]; bus[i:i+len(s)] += s*g
nota = lambda s: 43.654*2**(s/12)  # F1
ruido = lambda t: rng.normal(0, 1, len(t))
def bombo(t0, g=1.): t = eje(.4); pon(bat, np.tanh((np.sin(2*np.pi*(47*t+5.5*(1-np.exp(-t*36))))*np.exp(-t*7)+ruido(t)*.3*np.exp(-t*300))*2.4)*.85, t0, g); bombos.append((t0, g))
def palma(t0, g=1.):
    t = eje(.28); e = sum(np.where(t >= d, np.exp(-(t-d)*(90 if d < .02 else 17)), 0) for d in (0, .01, .021)); pon(bat, np.c_[f(ruido(t), 900, 6500), f(ruido(t), 900, 6500)]*e[:, None]*.42, t0, g)
def plato(t0, d=.04, g=1., pan=0): t = eje(d*3); pon(bat, f(ruido(t), 8000, t='high')*np.exp(-t/d*1.6)*.28, t0, g, pan)
def sierra(fr, d, corte, env=6, des=(0, .006, -.007)):
    t = eje(d); x = sum(2*((fr*(1+k)*t+k*31) % 1)-1 for k in des)/len(des); a = f(x, min(corte*2.6, 15000)); b = f(x, corte*.6); m = np.exp(-t*env); return (a*m+b*(1-m))*np.minimum(1, t*400)*np.minimum(1, (d-t)*60)
def bajo(t0, s, d=.115, corte=500, g=.5): t = eje(d); pon(mus, np.tanh((sierra(nota(s), d, corte, 14)*1.3+np.sin(2*np.pi*nota(s)*t)*.8*np.minimum(1, (d-t)*60))*1.4)*.6, t0, g)
def acorde(t0, ss, d=.3, corte=1800, g=.2):
    for i, s in enumerate(ss): pon(mus, sierra(nota(s), d, corte, 9), t0, g, (-.6, .6, -.2, .3)[i % 4])
def pluma(t0, s, g=.2, pan=0): t = eje(.35); fr = nota(s); pon(mus, (np.sin(2*np.pi*fr*t+1.6*np.exp(-t*20)*np.sin(4*np.pi*fr*t)))*np.exp(-t*11), t0, g, pan); pon(mus, (np.sin(2*np.pi*fr*t))*np.exp(-t*11), t0+.375, g*.3, -pan)
def barrido(a, d, g=.5): t = eje(d); u = t/d; x = np.c_[ruido(t), ruido(t)]; pon(fx, (f(x, 700, 9000)*(u**2.6)[:, None]*.3+(np.sin(2*np.pi*np.cumsum(150*14**u)/SR)*u**3*.12)[:, None])*np.minimum(1, (d-t)*200)[:, None], a, g)
def impacto(t0, g=1.): t = eje(1.8); pon(fx, np.tanh((np.sin(2*np.pi*(36*t+3*(1-np.exp(-t*20))))*np.exp(-t*2.6)*1.2+f(ruido(t), 3200)*np.exp(-t*9))*1.6)*.7, t0, g)
def chapa(t0, fr, g=.3, d=.4, pan=0): t = eje(d); pon(fx, sum(np.sin(2*np.pi*fr*k*t+k)*np.exp(-t*(8+k*4)) for k in (1, 1.51, 2.27, 3.41))*.25+ruido(t)*.4*np.exp(-t*260), t0, g, pan)
def madera(t0, fr, g=.6, pan=0): t = eje(.12); pon(fx, (np.sin(2*np.pi*fr*t)*np.exp(-t*55)+np.sin(2*np.pi*fr*2.7*t)*np.exp(-t*90)*.5+ruido(t)*.4*np.exp(-t*400)), t0, g, pan)
_ = None; LINEA = [0, _, _, 0, _, _, 12, _, _, _, 10, _, 7, _, _, _]; RAIZ = [0, 0, -4, 3]; AC = [(24, 27, 31, 36), (24, 27, 31, 34), (20, 24, 27, 31), (22, 27, 31, 34)]
def colchon(t0, d, n, corte=700, g=.07):  # slow pad
    e = eje(d); a = np.minimum(1, e/.35)*np.minimum(1, (d-e)/.4)
    for i, s in enumerate(AC[n % 4]): pon(mus, sierra(nota(s), d, corte, 1.2)*a, t0, g, (-.6, .6, -.25, .3)[i])
def compas(t0, n, k=1, p=1, b=1, h=1, corte=(400, 600), arp=0, pad=1):  # one half-time bar = 2 s
    r = RAIZ[n % 4]
    for i in range(16):
        t = t0+i*.125; c = corte[0]+(corte[1]-corte[0])*i/16
        if k and i in (0, 10): bombo(t, k*(1 if i == 0 else .7))
        if p and i == 8: palma(t, p)
        if h and i % 4 == 2: plato(t, .07, h*.6, .25)
        if b and LINEA[i] is not None: bajo(t, LINEA[i]+r, .26, c, .42*b)
        if arp and i % 2 == 0: pluma(t, AC[n % 4][(0, 2, 1, 3, 2, 1, 3, 2)[i//2]]+12, .17*arp, .5*math.sin(i*1.3))
    if pad: colchon(t0, 2.1, n, 600+c*.5, .065*pad)
# 0-4 one push: the load lands at 2.
colchon(0, 2.1, 0, 500, .09); barrido(.6, 1.4, .35); impacto(2, .8); chapa(2, 210, .4, .7); colchon(2, 2.1, 0, 800, .09); chapa(2.75, 300, .2)
for i in range(4): pluma(i*.5, (36, 39, 43, 48)[i], .16, -.4+.27*i)
# 4-10 one hit per visible bending cycle: phase u+.35u², same as FASE() in lab.js.
for c in range(17):
    u = (-1+math.sqrt(1+1.4*(c+.5)))/.7; madera(4+u, 190+c*14, .3+.012*c, .35*(-1)**c); bajo(4+u, 0 if c < 11 else 12, .16, 300+c*50, .38)
    if c < 8: bombo(4+u, .55)
for b in range(3): colchon(4+2*b, 2.1, b, 500+250*b, .075)
barrido(7.8, 2.1, .65)
# 10-14 title
impacto(10, 1.); compas(10, 0, corte=(500, 700)); compas(12, 1, arp=.7); chapa(11, 330, .25)
# 14-20 dynamics: air, hit at 16, then every domino at its simulated instant
colchon(14, 2.1, 2, 500, .08); bajo(14, -4, 1.6, 260, .35); barrido(14.8, 1.2, .4); impacto(16, .9); chapa(16, 260, .5, .8)
esc = [0, 3, 5, 7, 10]; fr = D['dinamica']['frames']
for k in range(12):
    t = next(q['time_s'] for q in fr if 1-2*(q['poses'][f'd{k}'][3]**2+q['poses'][f'd{k}'][4]**2) < .9976); t = 16+max(0, (t-.15)/.258*2.5); s = 36+esc[k % 5]+12*(k//5)
    madera(t, nota(s), .55, -.7+1.4*k/11); pluma(t, s, .22, -.7+1.4*k/11)
compas(16, 3, p=.6, h=.5, b=.8); compas(18, 0, corte=(450, 650)); barrido(19.2, .8, .3)
# 20-26 printing: arpeggio; the slice at 23 opens it up
impacto(20, .45); compas(20, 0, k=0, p=0, b=.5, h=.4, corte=(260, 360), arp=1.1); compas(22, 1, k=.6, p=0, b=.7, h=.5, corte=(320, 480), arp=1.1); compas(24, 2, p=.7, corte=(420, 600), arp=1.1); chapa(23.5, 420, .25); barrido(25.2, .8, .35)
# 26-32 geometry: a stamp per verdict
impacto(26, .6); compas(26, 0, corte=(420, 560)); compas(28, 1, corte=(450, 620), arp=.6); compas(30, 2, corte=(500, 750), arp=.8)
for t, h in ((28, 160), (29, 200), (30, 420)): chapa(t, h, .5, .6); impacto(t, .3)
# 32-38 photo: shutter, marks, reading, correction
impacto(32, .5); compas(32, 3, k=.7, p=0, b=.7, corte=(320, 480), arp=.6); compas(34, 0, corte=(420, 600), arp=.8); compas(36, 1, corte=(450, 700), arp=.8)
for t in (32., 32.09): e = eje(.05); pon(fx, f(ruido(e), 2500, 9000)*np.exp(-e*120), t, .7)
for t in (32.75, 33.5): madera(t, 900, .3)
for t, h in ((34.5, 520), (36.25, 700)): chapa(t, h, .4); pluma(t, 48, .26); pluma(t+.25, 55, .26)
barrido(37.1, .9, .35)
# 38-42 the five names, same instants as RAFAGA
for i, d in enumerate((0, .75, 1.5, 2.25, 3)): impacto(38+d, .5); bombo(38+d, .7); bajo(38+d, (0, 3, 5, 7, 10)[i], .6, 600, .5); acorde(38+d, [x+(0, 3, 5, 7, 10)[i] for x in AC[0]], .7, 1500, .13)
palma(41.5, .5); barrido(41, 1, .4)
# 42-48 close
impacto(42, .9); compas(42, 0, corte=(500, 700), arp=.8); compas(44, 2, corte=(450, 600), arp=.6); impacto(46, .6); colchon(46, 1.95, 0, 900, .11); bajo(46, 0, 1.8, 320, .5); bombo(46); pluma(46, 60, .22)
mus *= 1; ganancia = np.ones(N)  # sidechain
for t0, g in bombos: i = int(t0*SR); e = eje(.24)[:max(0, N-i)]; ganancia[i:i+len(e)] = np.minimum(ganancia[i:i+len(e)], 1-.62*g*(1-e/.24)**1.6)
mus *= ganancia[:, None]
t = eje(1.3); ir = f(rng.normal(0, 1, (len(t), 2))*np.exp(-t*4.5)[:, None], 350, 6500); ir /= np.sqrt((ir**2).sum(0)); eco = np.stack([fftconvolve(mus[:, c]*.5+fx[:, c]*.5+bat[:, c]*.08, ir[:, c])[:N] for c in (0, 1)], 1)
mz = f(bat*.62+mus*.8+fx*.5+eco*.22*ganancia[:, None], 28, t='high'); mz = np.tanh(mz*.9)/.9; q = int(.5*SR); mz[-q:] *= np.linspace(1, 0, q)[:, None]**1.5
tp = 10**(-2/20); w = int(.004*SR); med = ln.Meter(SR)
def limita(x): p = np.abs(resample_poly(x, 4, 1, axis=0)).max(1).reshape(-1, 4).max(1); return np.clip(x*uniform_filter1d(np.minimum(1, tp/np.maximum(maximum_filter1d(p, 2*w+1), 1e-9)), w)[:, None], -tp, tp)
g = 10**((-14-med.integrated_loudness(mz))/20)
for _ in range(6): L = med.integrated_loudness(limita(mz*g)); g *= 10**((-14-L)/20)
mz = limita(mz*g); wavfile.write(R/'public/mezcla-lab.wav', SR, (mz*32767).astype(np.int16)); print('LUFS', round(med.integrated_loudness(mz), 1), [round(20*math.log10(np.sqrt((mz[i*2*SR:(i+1)*2*SR]**2).mean())+1e-9), 1) for i in range(24)])

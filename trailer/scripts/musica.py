"""Banda sonora, sintetizada aquí: 120 BPM, metal y motores. En la parte de impresión, la melodía son las velocidades reales de los motores X e Y del G-code.
Uso: uv run --no-project --with numpy,scipy,pyloudnorm python scripts/musica.py"""
import json, subprocess
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.io import wavfile
import pyloudnorm as ln
R = Path(__file__).resolve().parent.parent; SR = 48000
T = json.loads((R/'src/tiempos.json').read_text(encoding='utf-8')); E = T['escenas']; GO = T['golpes']; N = int(T['total']*SR); rng = np.random.default_rng(7)
D = json.loads((R/'public/datos/datos.json').read_text(encoding='utf-8'))
V = json.loads((R/'src/voz.json').read_text(encoding='utf-8')); pal = lambda k, i: T['voz'][k]+V[k][i]['de']  # instante en que suena una palabra
mus = np.zeros((N, 2)); fx = np.zeros((N, 2)); voz = np.zeros((N, 2))
def f(x, a, b=None, t='low', o=2):
    return sosfilt(butter(o, (a, b) if b else a, 'band' if b else t, fs=SR, output='sos'), x, axis=0)
def pon(bus, s, t, g=1.0, pan=0.0):
    i = int(t*SR)
    if i >= N or i < 0: return
    if s.ndim == 1: s = np.c_[s*np.cos((pan+1)*np.pi/4), s*np.sin((pan+1)*np.pi/4)]*1.41
    s = s[:N-i]; bus[i:i+len(s)] += s*g
eje = lambda d: np.arange(int(d*SR))/SR
def bombo(d=.42, fuerte=1): t = eje(d); x = np.sin(2*np.pi*(46*t + 34*(1-np.exp(-t*34))/34*6))*np.exp(-t*7.5) + rng.normal(0, .5, len(t))*np.exp(-t*240); return np.tanh(x*2.6*fuerte)*.8
def caja(): t = eje(.24); return np.tanh((f(rng.normal(0, 1, len(t)), 900, 7000)*np.exp(-t*17)*1.6 + np.sin(2*np.pi*188*t)*np.exp(-t*26))*1.6)*.55
def plato(d=.05): t = eje(d+.04); return f(rng.normal(0, 1, len(t)), 7500, t='high')*np.exp(-t/d*3)*.35
def chapa(fr=417, d=.6): t = eje(d); return sum(np.sin(2*np.pi*fr*k*t + k)*np.exp(-t*(6+k*2.4)) for k in (1, 1.51, 2.27, 3.41, 4.88))*.22 + rng.normal(0, .5, len(t))*np.exp(-t*160)
def sierra(fr, d, corte=900, res=.0):
    t = eje(d); x = 2*((fr*t) % 1)-1 + .8*(2*((fr*1.006*t) % 1)-1); e = np.exp(-t*5); return np.tanh(f(x, 90+corte*.4)*.6 + f(x, corte*.7, corte*1.4)*e*1.4)*np.minimum(1, t*300)*np.minimum(1, (d-t)*120)
MI = 41.203; ac = [0, 0, 12, 0, 3, 0, 10, 12, 0, 0, 15, 12, 7, 3, 0, 10]
def nota(s): return MI*2**(s/12)
P = .5; paso = P/4
def tramo(a, b, bombo_=1, bajo=1, platos=1, cajas=1, metal=0, corte=(500, 900)):
    n = int(round((b-a)/paso))
    for i in range(n):
        t = a+i*paso; c = corte[0]+(corte[1]-corte[0])*i/max(1, n)
        if bombo_ and i % 4 == 0: pon(mus, bombo(), t, .9*bombo_)
        if cajas and i % 8 == 4: pon(mus, caja(), t, .62*cajas)
        if platos and i % 2 == 0: pon(mus, plato(.09 if i % 4 == 2 else .03), t, (.62 if i % 4 == 2 else .3)*platos, .3 if i % 4 else -.3)
        if bajo and (i % 16) not in (1, 5, 9): pon(mus, sierra(nota(ac[i % 16]), paso*.92, c), t, .30*bajo)
        if metal and i % 16 in (3, 6, 11, 14): pon(mus, chapa([417, 556, 312, 624][(i//3) % 4], .3), t, .16*metal, [-.7, .7][i % 2])
def barrido(a, d, g=.4):
    t = eje(d); u = t/d; fr = 200*(18**u); x = np.sin(2*np.pi*np.cumsum(fr)/SR)*.25 + f(rng.normal(0, 1, len(t)), 1500, t='high')*.35; pon(fx, x*u**2.4, a, g)
def impacto(t, g=1.0):
    e = eje(1.7); x = np.sin(2*np.pi*(34*e+9*(1-np.exp(-e*18))))*np.exp(-e*2.6)*1.3 + f(rng.normal(0, 1, len(e)), 2600)*np.exp(-e*8)*.9; pon(fx, np.tanh(x*1.8), t, .8*g)
def crac(t, g=1.0):
    # Rotura: chasquido seco, astillas y trozos que caen.
    impacto(t, g); e = eje(.12); pon(fx, f(rng.normal(0, 1, len(e)), 1800, t='high')*np.exp(-e*60)*2.4, t, g*.9)
    for k in range(26): d = rng.exponential(.085); q = eje(.03); pon(fx, f(rng.normal(0, 1, len(q)), 1200+rng.random()*4000, t='high')*np.exp(-q*220), t+.012+d, g*.75*np.exp(-d*5), rng.uniform(-.8, .8))
    for k in range(5): pon(fx, chapa(700+rng.random()*1500, .12), t+.35+k*.11+rng.random()*.05, g*.16*(1-k*.15), rng.uniform(-.7, .7))
def golpe(t, g=.6, fr=300): pon(fx, chapa(fr, .35), t, g*.5); pon(fx, bombo(.25), t, g*.7)
def tecla(t): e = eje(.02); pon(fx, f(rng.normal(0, 1, len(e)), 2500, 6000)*np.exp(-e*300), t, .55, rng.uniform(-.3, .3))
# Todos los instantes salen de tiempos.json y voz.json: aquí no hay ninguno escrito a mano.
# 1. Rotura: solo tensión que sube, y silencio seco tras cada chasquido.
for a, c in zip((E['rompe1'], E['rompe2'], E['rompe3']), GO['crac']):
    d = c-a; e = eje(d); u = e/d; tension = np.sin(2*np.pi*np.cumsum(55+90*u**2)/SR)*.4 + (2*((np.cumsum(55+90*u**2)/SR*1.01) % 1)-1)*.16*u; cruj = np.zeros(len(e))
    for k in range(int(60*d)): i = int(len(e)*min(.999, rng.random()**.45)); n = min(260, len(e)-i); cruj[i:i+n] += rng.normal(0, 1, n)*np.exp(-np.arange(n)/40)*rng.random()
    pon(fx, tension*(.25+.75*u) + f(cruj, 700, t='high')*.5*u, a, .5); crac(c, 1.0)
    for k in range(int(d/.25)): pon(mus, plato(.02), c-(k+1)*.25, .35)
# 2. «Todavía no la has impreso»: al revés, silencio, y el nombre cae con el golpe.
e = eje(1.4); u = e/1.4; pon(fx, np.sin(2*np.pi*np.cumsum(180-120*u)/SR)*(1-u)*.3, E['noexiste'], .5); barrido(E['titulo']-1.0, 1.0, .75)
impacto(E['titulo'], 1.15); tramo(E['titulo'], E['encargo'], corte=(700, 1500), metal=1); golpe(pal('04', 1)-.04, .35, 200); golpe(pal('04', 5)-.04, .5, 240); golpe(pal('05', 3)-.04, .5, 260); golpe(pal('05', 7)-.04, .5, 330)
# 3. Encargo: se para la música y se oyen las teclas.
tramo(E['encargo'], E['modela'], bombo_=0, cajas=0, platos=.5, bajo=.35, corte=(260, 260)); golpe(E['encargo'], .8, 220)
for w in V['06']:
    for k in range(len(w['t'])): tecla(T['voz']['06']+w['de']-.12+(w['a']-w['de'])*k/len(w['t']))
barrido(E['modela']-.8, .8, .5); tramo(E['modela'], E['carga'], corte=(500, 1100), metal=.6)
for k, t in enumerate(GO['fases']): golpe(t, .85, 260+k*70)
# 4. Carga y rotura.
sube = pal('09', 4)-.04; roto = GO['crac'][3]
golpe(GO['peso'], 1.1, 160); golpe(GO['cerca']+.35, .5, 520); tramo(E['carga'], sube, corte=(1100, 500), cajas=.7, metal=.4)
d = roto-sube; e = eje(d); u = e/d; pon(fx, np.sin(2*np.pi*np.cumsum(60+130*u**2)/SR)*u*.5, sube, .8); crac(roto, 1.1)
tramo(roto+1.5, E['treinta'], bombo_=.7, cajas=0, platos=.6, bajo=.5, corte=(300, 650)); barrido(E['treinta']-.6, .6, .3)
# 5. Treinta: una nota por laminado.
tramo(E['treinta'], E['mejor'], corte=(600, 2200), metal=.5); esc = [0, 3, 5, 7, 10, 12, 15, 17]; LA = GO['laminados']
def pitido(k, t, g=.62): q = eje(.09); fr = 329.6*2**(esc[(k*3) % 8]/12)*(1+k//15); pon(fx, np.sign(np.sin(2*np.pi*fr*q))*np.exp(-q*38)*.22, t, g, -.7+1.4*(k % 6)/5)
for k in range(30): pitido(k, LA['de']+k*LA['paso'])
golpe(LA['criba'], .9, 180); barrido(E['mejor']-.75, .75, .5); impacto(E['mejor'], .9); tramo(E['mejor'], E['imprime']-1, corte=(500, 900), metal=.3, cajas=.8, bajo=.8)
for k, t in enumerate((pal('11', 1)-.05, pal('11', 2)-.05, pal('11', 6)-.05, GO['seguridad'])): golpe(t, .75, 220+60*k)
barrido(E['imprime']-1, 1.0, .6); impacto(E['imprime'], .7)
# 6. Motores: la velocidad de cada eje en el G-code, afinada a la escala, cuenta la impresión.
b = np.fromfile(R/'public/datos/bueno.bin', np.uint8); n = D['bueno']['segmentos']; F4 = b[:24*n].view('<f4').reshape(6, n); x0, y0, x1, y1, z, tt = F4; dt = np.maximum(np.diff(tt, prepend=0), 1e-5); vx = np.abs(x1-x0)/dt; vy = np.abs(y1-y0)/dt
t0 = tt[D['bueno']['fin_capa'][2]]; escala = np.array([nota(12*o+s) for o in range(2, 6) for s in (0, 3, 5, 7, 10)])
def afina(v, k): fr = v*k; return np.where(v > 4, escala[np.argmin(np.abs(np.log(np.maximum(fr, 1)[:, None])-np.log(escala)[None]), 1)], 0)
largo = GO['lista']-E['imprime']; lento = 1.8  # igual que imprime() en pelicula.js
q = int(.0625*SR); pasos = int(round(largo/.0625)); fase = [0., 0.]; bus = np.zeros((pasos*q, 2))
for i in range(pasos):
    l = i*.0625; s = t0+l*16 if l < lento else t0+lento*16+(tt[-1]-t0-lento*16)*(((l-lento)/(largo-lento))**3)**.72; j = min(np.searchsorted(tt, s, 'right'), n-1)
    for c, v in enumerate((vx, vy)):
        fr = afina(v[j:j+1], 4.2)[0]
        if fr == 0: continue
        ph = fase[c]+2*np.pi*fr*np.arange(q)/SR; fase[c] = ph[-1]; e = np.minimum(1, np.arange(q)/120)*np.minimum(1, (q-np.arange(q))/300)*np.exp(-np.arange(q)/SR*7); o = (np.sign(np.sin(ph))*.5+np.sin(ph))*e*.3; bus[i*q:(i+1)*q, c] += o; bus[i*q:(i+1)*q, 1-c] += o*.35
pon(mus, f(bus, 5200), E['imprime'], .72); tramo(E['imprime'], GO['lista'], bombo_=.75, bajo=.55, cajas=0, platos=.8, corte=(350, 800)); barrido(GO['lista']-1, 1.0, .5); impacto(GO['lista'], .9); tramo(GO['lista'], E['falla'], corte=(900, 900))
# 7. Fallo: alarma justo en «alerta en capa cuarenta y nueve».
fa = GO['fallo']; tramo(E['falla'], fa, bombo_=0, cajas=0, platos=.6, bajo=.5, corte=(260, 420)); barrido(fa-.7, .7, .25)
for k in range(5):
    q = eje(.22); pon(fx, np.sign(np.sin(2*np.pi*(311 if k % 2 else 233)*q))*np.minimum(1, (.22-q)*60)*.3, fa+k*.25, .55*(1-k*.12))
impacto(fa, 1.1); e = eje(.5); pon(fx, (2*((np.cumsum(220*np.exp(-e*4)+30)/SR) % 1)-1)*np.exp(-e*4)*.5, fa, .6); golpe(pal('13', 8)-.04, .5, 240); tramo(fa+1.75, E['mueve'], bombo_=.8, cajas=0, corte=(300, 700), bajo=.7)
# 8. Mecanismo, impresoras, cuatro golpes y cierre.
tramo(E['mueve'], E['maquinas'], corte=(700, 1200), metal=1); golpe(E['mueve']+1.6, .7, 900); golpe(pal('15', 4)-.04, .5, 420); golpe(E['mueve']+3.3, .8, 760); barrido(E['maquinas']-.7, .7, .4); impacto(E['maquinas'], .8)
tramo(E['maquinas'], E['cuatro'], corte=(900, 1800), metal=.8); impacto(pal('16', 2)-.04, .6); impacto(pal('16', 6)-.04, .8); barrido(E['cuatro']-.6, .6, .5)
tramo(E['cuatro'], E['cierre'], bombo_=0, cajas=0, platos=1, bajo=.9, corte=(700, 1900), metal=.6)
for i, t in enumerate(GO['cuatro']): impacto(t, 1.0); golpe(t, .9, 200+80*i); pon(mus, caja(), t, .7)
crac(GO['cuatro'][1]+.12, .8)
for k in range(5): pitido(k, GO['cuatro'][2]+.1+k*.072, .5)
barrido(E['cierre']-.7, .7, .7); impacto(E['cierre'], 1.2); tramo(E['cierre'], GO['banda'], corte=(1200, 500), metal=.5, cajas=.8); crac(pal('18', 1)-.04, .3); impacto(GO['banda'], 1.0); e = eje(2.3); pon(mus, sierra(nota(0), 2.3, 300)*np.exp(-e*1.4), GO['banda'], .5)
# Voces. La del agente pasa por un altavoz pequeño.
G = {l['id']: l for l in json.loads((R/'src/guion.json').read_text(encoding='utf-8'))['lineas']}
for k, t in T['voz'].items():
    a = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(R/f'public/voz/{k}.mp3'), '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout, np.float32).astype(float)
    a = f(a, 85, t='high'); r = np.sqrt(np.mean(a[np.abs(a) > .02]**2)) or 1; a = a/r*.13
    if G[k]['v'] == 'A': a = np.tanh(f(a, 420, 3600)*3.4)*.42; r = eje(.05); a = a + .12*np.r_[np.zeros(int(.03*SR)), a[:-int(.03*SR)]]
    else: a = np.tanh(a*2.2)/2.0 + f(a, 3000, t='high')*.18
    pon(voz, a, t, 1.0)
# La música se aparta cuando alguien habla.
env = np.abs(voz).max(1); k = int(.02*SR); env = np.convolve(env, np.ones(k)/k, 'same'); nivel = np.zeros(N); v = 0.; e10 = env[::48]; salida = []
for x in e10: obj = min(1, x*14); v += (obj-v)*(.12 if obj > v else .006); salida.append(v)
duck = np.interp(np.arange(N), np.arange(len(salida))*48, salida)[:, None]
ir = rng.normal(0, 1, (int(.9*SR), 2))*np.exp(-np.arange(int(.9*SR))/SR*7)[:, None]; ir = f(ir, 300, 5000); ir /= np.sqrt((ir**2).sum(0)); sala = np.stack([fftconvolve(fx[:, c]*.7+mus[:, c]*.12, ir[:, c])[:N] for c in (0, 1)], 1)
def hueco(x):  # con voz, la música deja libre además la zona donde se entiende el habla
    medio = f(x, 350, 4200); return x*(1-.62*duck) - medio*.30*duck
mz = hueco(mus)*.60 + hueco(fx)*.56 + sala*.14*(1-.7*duck) + voz*2.5
mz = np.tanh(mz*.95)/.95; mz[-int(.25*SR):] *= np.linspace(1, 0, int(.25*SR))[:, None]
# Limitador a -2 dB sobre el pico real (muestreado ×4), para que el AAC no se pase de 0. La ganancia se busca hasta dar -14,0 LUFS ya limitado.
tp = 10**(-2.0/20); w = int(.004*SR); med = ln.Meter(SR)
def limita(x): pico = np.abs(resample_poly(x, 4, 1, axis=0)).max(1).reshape(-1, 4).max(1); return np.clip(x*uniform_filter1d(np.minimum(1, tp/np.maximum(maximum_filter1d(pico, 2*w+1), 1e-9)), w)[:, None], -tp, tp)
gan = 10**((-14-med.integrated_loudness(mz))/20)
for _ in range(6): sal = limita(mz*gan); L = med.integrated_loudness(sal); gan *= 10**((-14-L)/20)
mz = limita(mz*gan)
def banda(x): return f(x.mean(1), 300, 4000)
fondo = banda(hueco(mus)*.60 + hueco(fx)*.56); vv = banda(voz*2.5)
for k, t in T['voz'].items(): a, b_ = int((t+V[k][0]['de'])*SR), int((t+V[k][-1]['a'])*SR); print(k, f"{10*np.log10((vv[a:b_]**2).mean()/(fondo[a:b_]**2).mean()):.0f}", end=' dB · ')
wavfile.write(R/'public/mezcla.wav', SR, (mz*32767).astype(np.int16)); wavfile.write(R/'public/voz.wav', SR, (np.clip(voz*1.5, -1, 1)*32767).astype(np.int16))
print('LUFS', round(ln.Meter(SR).integrated_loudness(mz), 1), 'pico', round(20*np.log10(np.abs(mz).max()), 2), 'dB')

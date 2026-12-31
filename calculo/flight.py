"""Fixed-wing aerodynamics (AeroSandbox) and 6-DOF flight (JSBSim) for small aircraft.

API units: mm, grams, degrees, m/s, N. Axes: x aft, y right, z up, the same as the STL library.
Control commands are positive nose up, nose right and roll right.
"""
import contextlib
import ctypes
import math
import os
import re
import sys
import tempfile

AXES = {'pitch': 'Cm', 'yaw': 'Cn', 'roll': 'Cl'}
G, FT, LBF = 9.80665, .3048, 4.4482216
ALPHAS = [-20, -16, -12, -9, -6, -4, -2, 0, 2, 4, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 30]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def num(value, low, high, name):
    require(type(value) in (int, float) and low <= value <= high, f'{name}: expected number in [{low}, {high}]')
    return float(value)


def xyz(value, name, limit=5000):
    require(isinstance(value, list) and len(value) == 3, f'{name}: expected [x, y, z]')
    return [num(v, -limit, limit, name) / 1000 for v in value]


@contextlib.contextmanager
def quiet():
    """Both engines print to stdout, which carries the JSON answer."""
    sys.stdout.flush()
    saved, sink = os.dup(1), os.open(os.devnull, os.O_WRONLY)
    try:
        os.dup2(sink, 1)
        with contextlib.redirect_stdout(sys.stderr):
            yield
    finally:
        sys.stdout.flush()
        ctypes.CDLL(None).fflush(None)  # JSBSim leaves its banner in the C buffer
        os.dup2(saved, 1)
        os.close(saved)
        os.close(sink)


class Aircraft:
    def __init__(self, a):
        import aerosandbox as asb
        import numpy as np
        self.asb, self.np, self.spec = asb, np, a
        surfaces = a['surfaces']
        require(isinstance(surfaces, list) and 1 <= len(surfaces) <= 8, 'Use 1–8 surfaces')
        self.controls, self.foils = {}, {}
        for s in surfaces:
            require(isinstance(s.get('sections'), list) and 2 <= len(s['sections']) <= 12, 'Each surface needs 2–12 sections')
            for c in s['sections']:
                xyz(c['at'], 'at'), num(c['chord'], 1, 3000, 'chord'), num(c.get('twist', 0), -20, 20, 'twist')
            if s.get('control'):
                c = s['control']
                require(c.get('axis') in AXES, 'Control axis: pitch, yaw or roll')
                num(c.get('hinge', .7), .3, .95, 'hinge')
                require(c['axis'] not in self.controls, f"Only one {c['axis']} control is supported")
                self.controls[c['axis']] = num(c.get('max_deg', 20), 1, 40, 'max_deg')
        self.masses()
        self.plane = self.airplane()
        self.S, self.b, self.c = float(self.plane.s_ref), float(self.plane.b_ref), float(self.plane.c_ref)
        self.sign = {}

    def masses(self):
        asb, items = self.asb, self.spec['masses']
        require(isinstance(items, list) and 1 <= len(items) <= 60, 'Provide 1–60 masses')
        total = None
        for m in items:
            kg, at = num(m['mass_g'], .01, 25000, 'mass_g') / 1000, xyz(m['at'], 'mass at')
            size = xyz(m.get('size', [0, 0, 0]), 'size')
            i = [kg * (size[(k+1) % 3]**2 + size[(k+2) % 3]**2) / 12 for k in range(3)]
            part = asb.MassProperties(mass=kg, x_cg=at[0], y_cg=at[1], z_cg=at[2], Ixx=i[0], Iyy=i[1], Izz=i[2])
            total = part if total is None else total + part
        require(min(total.Ixx, total.Iyy, total.Izz) > 0, 'Zero inertia: give the parts a size or spread the masses')
        self.mass, self.m = total, float(total.mass)
        self.cg = [float(total.x_cg), float(total.y_cg), float(total.z_cg)]

    def foil(self, name):
        require(isinstance(name, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,40}', name), 'Airfoil: a NACA code or a UIUC name')
        if name not in self.foils:
            f = self.asb.Airfoil(name.lower())
            require(f.coordinates is not None, f'Unknown airfoil {name}')
            self.foils[name] = f
        return self.foils[name]

    def airplane(self, deflections=None):
        asb, wings = self.asb, []
        for i, s in enumerate(self.spec['surfaces']):
            c, sections = s.get('control'), s['sections']
            flap = [asb.ControlSurface(name=c['axis'], symmetric=c['axis'] != 'roll', hinge_point=c.get('hinge', .7),
                                       deflection_deg=(deflections or {}).get(c['axis'], 0.))] if c else []
            first, last = (c.get('from', 0), c.get('to', len(sections)-1)) if c else (0, 0)
            wings.append(asb.Wing(name=str(s.get('id', i))[:32], symmetric=bool(s.get('symmetric', True)), xsecs=[
                asb.WingXSec(xyz_le=xyz(q['at'], 'at'), chord=q['chord']/1000, twist_deg=q.get('twist', 0),
                             airfoil=self.foil(q.get('airfoil', 'naca0008')), control_surfaces=flap if first <= k < last else [])
                for k, q in enumerate(sections)]))
        wings.sort(key=lambda w: -w.area())  # The largest surface is the reference wing
        bodies = []
        for i, f in enumerate(self.spec.get('bodies', [])):
            require(isinstance(f, list) and 2 <= len(f) <= 12, 'Each body needs 2–12 sections')
            bodies.append(asb.Fuselage(name=f'body{i}', xsecs=[asb.FuselageXSec(
                xyz_c=xyz(q['at'], 'at'), width=num(q['width'], .1, 2000, 'width')/1000,
                height=num(q['height'], .1, 2000, 'height')/1000, shape=num(q.get('shape', 2), 1, 20, 'shape')) for q in f]))
        return asb.Airplane(name='aircraft', xyz_ref=self.cg, wings=wings, fuselages=bodies)

    def solver(self, V, alpha=0., deflections=None):
        asb = self.asb
        op = asb.OperatingPoint(atmosphere=asb.Atmosphere(altitude=self.altitude), velocity=V, alpha_deg=alpha)
        plane = self.airplane(deflections) if deflections else self.plane
        return asb.AeroBuildup(airplane=plane, op_point=op, xyz_ref=self.cg, model_size='medium')

    altitude = 0.

    @property
    def rho(self):
        return float(self.asb.Atmosphere(altitude=self.altitude).density())

    @property
    def cd_extra(self):
        """Exposed parts outside the geometry, as an equivalent drag area."""
        return num(self.spec.get('extra_drag_area_mm2', 0), 0, 1e6, 'extra_drag_area_mm2') / 1e6 / self.S

    def model(self, V):
        """Coefficient tables around one speed. JSBSim, trim and the polar all read these same numbers."""
        np = self.np
        a = np.array(ALPHAS, float)
        r = self.solver(V, a).run()
        t = {k: np.broadcast_to(np.asarray(r[k], float), a.shape).copy() for k in ('CL', 'CD', 'Cm')}
        t['CD'] += self.cd_extra
        t['alpha'] = a
        # Derivatives against angle of attack. Rates use p b/2V, q c/2V, r b/2V.
        d_alpha = np.array([-6., -2., 2., 6., 10.])
        d = self.solver(V, d_alpha).run_with_stability_derivatives()
        t['d_alpha'] = d_alpha
        t['d'] = {k: np.broadcast_to(np.asarray(d[k], float), d_alpha.shape).copy()
                  for k in ('CYb', 'Clb', 'Cnb', 'CYp', 'Clp', 'Cnp', 'CYr', 'Clr', 'Cnr', 'CLq', 'Cmq')}
        t['control'] = {}
        for axis, top in self.controls.items():
            u = np.array([-1., -.5, 0., .5, 1.])
            r = self.solver(V, np.full(5, 2.), {axis: u*top}).run()
            c = {k: np.asarray(r[k], float) for k in ('CL', 'CD', 'CY', 'Cl', 'Cm', 'Cn')}
            c = {k: np.broadcast_to(v, u.shape) - np.broadcast_to(v, u.shape)[2] for k, v in c.items()}
            s = 1 if c[AXES[axis]][-1] > c[AXES[axis]][0] else -1  # Positive command, positive moment
            self.sign[axis] = s
            t['control'][axis] = dict(deg=u*top, **{k: (v if s > 0 else v[::-1]).copy() for k, v in c.items()})
        i = int(np.argmax(np.where((a >= 0) & (a <= 20), t['CL'], -9)))
        t.update(alpha_stall=float(a[i]), CLmax=float(t['CL'][i]), V=V)
        return t

    def thrust(self, throttle, V):
        p = self.spec.get('motor')
        if not p or throttle <= 0:
            return 0.
        top = num(p['pitch_speed_m_s'], .5, 300, 'pitch_speed_m_s') * math.sqrt(throttle)
        return throttle * num(p['static_thrust_n'], .01, 500, 'static_thrust_n') * max(0., 1 - V/top)

    def throttle(self, force, V):
        """Throttle that gives a force, above 1 if the motor cannot reach it."""
        full = self.thrust(1, V)
        if force <= 0:
            return 0.
        if full < force:
            return math.inf
        lo, hi = 0., 1.
        for _ in range(50):
            mid = (lo+hi)/2
            lo, hi = (lo, mid) if self.thrust(mid, V) >= force else (mid, hi)
        return hi

    def motor_axis(self):
        """Unit thrust direction and lever arm from the CG, both in body axes (forward, right, down)."""
        p = self.spec.get('motor') or {}
        d = [num(v, -1, 1, 'direction') for v in p.get('direction', [-1, 0, 0])]
        n = math.sqrt(sum(v*v for v in d))
        require(n > .1, 'Zero motor direction')
        at = xyz(p.get('at', [v*1000 for v in self.cg]), 'motor at')
        arm = [x-y for x, y in zip(at, self.cg)]
        return [-d[0]/n, d[1]/n, -d[2]/n], [-arm[0], arm[1], -arm[2]]

    def trim(self, t, V):
        """Steady level flight: angle of attack, pitch command in degrees and thrust."""
        from scipy.optimize import least_squares
        np, q, pitch = self.np, .5*self.rho*V*V*self.S, t['control'].get('pitch')
        d, r = self.motor_axis()
        W, top = self.m*G, self.controls.get('pitch', 0)

        def coef(k, alpha, e):
            return np.interp(alpha, t['alpha'], t[k]) + (np.interp(e, pitch['deg'], pitch[k]) if pitch else 0)

        def balance(x):
            alpha, e, T = x[0], x[1], x[2]*W
            ca, sa = math.cos(math.radians(alpha)), math.sin(math.radians(alpha))
            L, D = q*coef('CL', alpha, e), q*coef('CD', alpha, e)
            along, up = T*(d[0]*ca + d[2]*sa), T*(d[0]*sa - d[2]*ca)
            pitching = T*(r[2]*d[0] - r[0]*d[2])
            return [(L + up - W)/W, (along - D)/W, coef('Cm', alpha, e) + pitching/(q*self.c)]
        guess = float(np.interp(W/q, t['CL'][:t['CL'].argmax()+1], t['alpha'][:t['CL'].argmax()+1]))
        s = least_squares(balance, [guess, 0, .15], bounds=([-20, -max(top, 1e-6), 0], [t['alpha_stall'], max(top, 1e-6), 3]), x_scale=[1, 5, .1])
        ok = bool(max(abs(v) for v in s.fun) < 2e-3)
        alpha, e, T = float(s.x[0]), float(s.x[1]), float(s.x[2])*W
        return dict(ok=ok, alpha=alpha, pitch=e, thrust=T, throttle=self.throttle(T, V),
                    CL=float(coef('CL', alpha, e)), CD=float(coef('CD', alpha, e)))


def cruise(a, plane):
    """Requested speed, or 1.4 times the stall speed. The stall speed follows the Reynolds number."""
    V = 8.
    for _ in range(4):
        CLmax = plane.model_stall(V)
        V = math.sqrt(2*plane.m*G/(plane.rho*plane.S*CLmax))
    return V, num(a['speed_m_s'], .5, 150, 'speed_m_s') if a.get('speed_m_s') is not None else 1.4*V


def model_stall(self, V):
    np = self.np
    al = np.linspace(4, 18, 29)
    CL = float(np.max(np.asarray(self.solver(max(V, .5), al).run()['CL'], float)))
    require(CL > .1, 'The aircraft produces no usable lift')
    return CL


Aircraft.model_stall = model_stall


def note(code, text, **values):
    return dict(code=code, text=text, **values)


def r3(x, n=3):
    x = float(x)
    return round(x, n) if math.isfinite(x) else None


def aero(a):
    """Polar, stability, trim against speed and dynamic modes."""
    with quiet():
        p = Aircraft(a['aircraft'])
        np, asb = p.np, p.asb
        p.altitude = num(a.get('altitude_m', 0), 0, 6000, 'altitude_m')
        Vs, V = cruise(a, p)
        t = p.model(V)
        warnings = []
        lead = float(p.plane.wings[0].aerodynamic_center(chord_fraction=0)[0])

        # Speed sweep. Each point has its own tables, so drag follows the Reynolds number.
        speeds, rows = np.unique(np.round(np.append(np.geomspace(1.05*Vs, 3*Vs, 10), V), 3)), []
        for v in speeds:
            tv = t if abs(v-V) < 1e-3 else sweep_model(p, t, float(v))
            s = p.trim(tv, float(v))
            if not s['ok']:
                continue
            drag = .5*p.rho*v*v*p.S*s['CD']
            spare = p.thrust(1, v) - s['thrust']
            rows.append(dict(speed_m_s=r3(v, 2), alpha_deg=r3(s['alpha'], 2), pitch_deg=r3(s['pitch'], 2), drag_n=r3(drag),
                             throttle=r3(s['throttle']), lift_to_drag=r3(s['CL']/s['CD'], 2),
                             sink_m_s=r3(v*s['CD']/s['CL']), climb_m_s=r3(spare*v/(p.m*G), 2), aero_power_w=r3(drag*v, 2)))
        here = p.trim(t, V)

        op = asb.OperatingPoint(atmosphere=asb.Atmosphere(altitude=p.altitude), velocity=V, alpha_deg=here['alpha'])
        d = asb.AeroBuildup(airplane=p.plane, op_point=op, xyz_ref=p.cg, model_size='medium').run_with_stability_derivatives()
        d = {k: float(np.ravel(v)[0]) for k, v in d.items() if np.size(v) == 1 and not isinstance(v, (dict, list, str))}
        d['CD'] = d['CD'] + p.cd_extra
        margin = (d['x_np'] - p.cg[0]) / p.c
        # Second method: potential flow, which has no viscosity and no bodies.
        v = asb.VortexLatticeMethod(airplane=p.plane, op_point=op, xyz_ref=p.cg, spanwise_resolution=8,
                                    chordwise_resolution=6).run_with_stability_derivatives(beta=False, p=False, q=False, r=False)
        vlm = dict(neutral_point_mm=r3(float(np.ravel(v['x_np'])[0])*1000, 1), lift_slope_per_rad=r3(np.ravel(v['CLa'])[0]))
        gap = abs(float(np.ravel(v['x_np'])[0]) - d['x_np'])/p.c

        modes = {}
        from aerosandbox.dynamics.flight_dynamics.airplane import get_modes
        for k, m in get_modes(p.plane, op, p.mass, d, g=G).items():
            re_, im = float(np.ravel(m['eigenvalue_real'])[0]), float(np.ravel(m['eigenvalue_imag'])[0])
            modes[k] = dict(stable=re_ < 0, damping_ratio=r3(np.ravel(m['damping_ratio'])[0]) if im else None,
                            period_s=r3(2*math.pi/abs(im), 2) if im else None,
                            **{'half_life_s' if re_ < 0 else 'double_time_s': r3(math.log(2)/abs(re_), 2) if re_ else None})

        Re = p.rho*V*p.c/1.81e-5
        if margin < 0:
            warnings.append(note('unstable', 'CG is behind the neutral point: unstable in pitch.', margin=r3(margin)))
        elif margin < .05:
            warnings.append(note('low_margin', 'Static margin below 5 % of the mean chord.', margin=r3(margin)))
        elif margin > .3:
            warnings.append(note('high_margin', 'Static margin above 30 %: heavy nose, limited pitch authority.', margin=r3(margin)))
        if d['Cnb'] <= 0:
            warnings.append(note('yaw_unstable', 'Negative yaw stability: enlarge the fin.'))
        if d['Clb'] >= 0:
            warnings.append(note('no_dihedral_effect', 'No dihedral effect: bank does not recover and rudder does not roll.'))
        if not here['ok']:
            warnings.append(note('no_trim', 'No steady level trim at this speed within the control travel.', speed=r3(V, 2)))
        elif 'pitch' in p.controls and abs(here['pitch']) > .6*p.controls['pitch']:
            warnings.append(note('trim_travel', 'Trim uses over 60 % of the pitch travel.', pitch=r3(here['pitch'], 1)))
        if here['ok'] and here['throttle'] > 1 and p.spec.get('motor'):
            warnings.append(note('no_thrust', 'The motor cannot hold level flight at this speed.', thrust=r3(here['thrust'])))
        if gap > .08:
            warnings.append(note('solver_gap', 'AeroBuildup and the vortex lattice place the neutral point over 8 % of the chord apart.', gap=r3(gap)))
        if Re < 1e5:
            warnings.append(note('low_reynolds', 'Below Re 100,000 separation bubbles make stall and drag uncertain.', reynolds=round(Re, -2)))
        best = max(rows, key=lambda x: x['lift_to_drag'] or 0, default=None)
        sink = min(rows, key=lambda x: x['sink_m_s'], default=None)
        reach = [x['speed_m_s'] for x in rows if x['throttle'] is not None and x['throttle'] <= 1]
        return dict(
            speed_m_s=r3(V, 2), stall_speed_m_s=r3(Vs, 2), reynolds=round(Re, -2),
            geometry=dict(wing_area_dm2=r3(p.S*100, 2), span_mm=r3(p.b*1000, 1), mean_chord_mm=r3(p.c*1000, 1), aspect_ratio=r3(p.b**2/p.S, 2)),
            mass=dict(mass_g=r3(p.m*1000, 1), wing_loading_g_dm2=r3(p.m*10/p.S, 1), cg_mm=[r3(x*1000, 1) for x in p.cg],
                      cg_percent_chord=r3((p.cg[0]-lead)/p.c*100, 1), inertia_g_m2=[r3(float(x)*1000, 4) for x in (p.mass.Ixx, p.mass.Iyy, p.mass.Izz)]),
            stability=dict(static_margin_percent=r3(margin*100, 1), neutral_point_mm=r3(d['x_np']*1000, 1), vortex_lattice=vlm,
                           derivatives={k: r3(d[k], 4) for k in ('CLa', 'Cma', 'Cmq', 'CYb', 'Clb', 'Cnb', 'Clp', 'Cnr', 'Clr', 'Cnp')}, modes=modes),
            trim=dict(ok=here['ok'], alpha_deg=r3(here['alpha'], 2), pitch_deg=r3(here['pitch'], 2), thrust_n=r3(here['thrust']), throttle=r3(here['throttle'])),
            performance=dict(best_glide=best and dict(speed_m_s=best['speed_m_s'], ratio=best['lift_to_drag']),
                             min_sink=sink and dict(speed_m_s=sink['speed_m_s'], sink_m_s=sink['sink_m_s']),
                             max_climb_m_s=max((x['climb_m_s'] for x in rows), default=None) if p.spec.get('motor') else None,
                             fastest_level_m_s=max(reach, default=None) if p.spec.get('motor') else None, speeds=rows),
            polar=dict(alpha_deg=ALPHAS, CL=[r3(x, 4) for x in t['CL']], CD=[r3(x, 5) for x in t['CD']], Cm=[r3(x, 4) for x in t['Cm']],
                       stall_alpha_deg=t['alpha_stall'], CLmax=r3(t['CLmax'])),
            controls={k: dict(max_deg=v, moment_at_full=r3(t['control'][k][AXES[k]][-1], 4), side='trailing edge ' + ('down' if p.sign[k] > 0 else 'up') if k == 'pitch' else None) for k, v in p.controls.items()},
            warnings=warnings, engines=dict(aerodynamics=f'AeroSandbox {asb.__version__} AeroBuildup + NeuralFoil', check='AeroSandbox vortex lattice'),
            limits='Quasi-steady estimate. No propeller wash, torque, flexing, surface finish or hinge gaps. Verify CG, thrust and deflections on the real aircraft.')


def sweep_model(p, t, V):
    """Recompute the polar at another speed and keep the control increments."""
    np = p.np
    a = t['alpha']
    r = p.solver(V, a).run()
    n = dict(t, V=V, **{k: np.broadcast_to(np.asarray(r[k], float), a.shape).copy() for k in ('CL', 'CD', 'Cm')})
    n['CD'] = n['CD'] + p.cd_extra
    i = int(np.argmax(np.where((a >= 0) & (a <= 20), n['CL'], -9)))
    return dict(n, alpha_stall=float(a[i]), CLmax=float(n['CL'][i]))


def table(x, y, prop):
    rows = '\n'.join(f'{float(i):.5f} {float(j):.8f}' for i, j in zip(x, y))
    return f'<table><independentVar lookup="row">{prop}</independentVar><tableData>\n{rows}\n</tableData></table>'


def jsbsim_xml(p, t):
    """JSBSim aircraft built from the same tables the trim uses. Moments are about the CG."""
    qS = '<property>aero/qbar-psf</property><property>metrics/Sw-sqft</property>'
    bw, cbar = '<property>metrics/bw-ft</property>', '<property>metrics/cbarw-ft</property>'

    def fn(name, *factors):
        return f'<function name="aero/gantry/{name}"><product>{qS}{"".join(factors)}</product></function>'
    al, be = 'aero/alpha-deg', '<property>aero/beta-rad</property>'
    rate = {k: f'<property>velocities/{k}-aero-rad_sec</property><property>aero/{"ci" if k == "q" else "bi"}2vel</property>' for k in 'pqr'}
    d = {k: table(t['d_alpha'], v, al) for k, v in t['d'].items()}
    ax = dict(LIFT=[fn('CL', table(t['alpha'], t['CL'], al)), fn('CLq', d['CLq'], rate['q'])],
              DRAG=[fn('CD', table(t['alpha'], t['CD'], al))],
              SIDE=[fn('CYb', d['CYb'], be), fn('CYp', d['CYp'], rate['p']), fn('CYr', d['CYr'], rate['r'])],
              PITCH=[fn('Cm', cbar, table(t['alpha'], t['Cm'], al)), fn('Cmq', cbar, d['Cmq'], rate['q'])],
              ROLL=[fn('Clb', bw, d['Clb'], be), fn('Clp', bw, d['Clp'], rate['p']), fn('Clr', bw, d['Clr'], rate['r'])],
              YAW=[fn('Cnb', bw, d['Cnb'], be), fn('Cnp', bw, d['Cnp'], rate['p']), fn('Cnr', bw, d['Cnr'], rate['r'])])
    for axis, c in t['control'].items():
        prop = f'gantry/{axis}-deg'
        for force, k, arm in (('LIFT', 'CL', ''), ('DRAG', 'CD', ''), ('SIDE', 'CY', ''), ('PITCH', 'Cm', cbar), ('ROLL', 'Cl', bw), ('YAW', 'Cn', bw)):
            ax[force].append(fn(f'{k}_{axis}', arm, table(c['deg'], c[k], prop)))
    def loc(name, v):
        return f'<location name="{name}" unit="M"><x>{v[0]:.6f}</x><y>{v[1]:.6f}</y><z>{v[2]:.6f}</z></location>'
    I, (dx, dy, dz) = p.mass, p.motor_axis()[0]
    at = xyz((p.spec.get('motor') or {}).get('at', [v*1000 for v in p.cg]), 'motor at')
    return f'''<?xml version="1.0"?>
<fdm_config name="gantry" version="2.0" release="ALPHA">
<metrics><wingarea unit="M2">{p.S:.8f}</wingarea><wingspan unit="M">{p.b:.6f}</wingspan><chord unit="M">{p.c:.6f}</chord>
{loc('AERORP', p.cg)}{loc('EYEPOINT', p.cg)}{loc('VRP', p.cg)}</metrics>
<mass_balance><ixx unit="KG*M2">{float(I.Ixx):.9f}</ixx><iyy unit="KG*M2">{float(I.Iyy):.9f}</iyy><izz unit="KG*M2">{float(I.Izz):.9f}</izz>
<emptywt unit="KG">{p.m:.7f}</emptywt>{loc('CG', p.cg)}</mass_balance>
<ground_reactions/>
<external_reactions><property>gantry/none</property><force name="motor" frame="BODY">{loc('motor', at)}
<direction><x>{dx:.6f}</x><y>{dy:.6f}</y><z>{dz:.6f}</z></direction></force></external_reactions>
<propulsion/><flight_control name="direct">{''.join(f'<property value="0">gantry/{k}-deg</property>' for k in AXES)}</flight_control>
<aerodynamics>{''.join(f'<axis name="{k}">{"".join(v)}</axis>' for k, v in ax.items())}</aerodynamics>
</fdm_config>'''


GAINS = dict(pitch=.8, pitch_rate=.06, altitude=4., roll=.5, roll_rate=.05, yaw_rate=.05, heading=1., throttle=.12)
# Without ailerons the rudder banks the aircraft through sideslip, which lags: softer and with yaw damping.
RUDDER_ONLY = dict(GAINS, roll=.9, yaw_rate=.12, heading=.35)


def flight(a):
    """Six degrees of freedom from trimmed or launched flight, with commands, an optional hold and wind."""
    import jsbsim
    with quiet(), tempfile.TemporaryDirectory() as root:
        p = Aircraft(a['aircraft'])
        p.altitude = num(a.get('site_altitude_m', 0), 0, 5000, 'site_altitude_m')
        Vs, V = cruise(a, p)
        t = p.model(V)
        s = p.trim(t, V)
        warnings = [] if s['ok'] else [note('no_trim', 'No steady level trim at this speed: starts out of balance.', speed=r3(V, 2))]
        if Vs*1.1 > V:
            warnings.append(note('near_stall', 'Start speed within 10 % of the stall speed.', stall=r3(Vs, 2)))
        seconds, h0 = num(a.get('seconds', 20), .5, 120, 'seconds'), num(a.get('height_m', 30), .2, 2000, 'height_m')
        v0 = num(a.get('launch_speed_m_s', V), .5, 150, 'launch_speed_m_s')
        pitch0 = num(a['launch_pitch_deg'], -60, 60, 'launch_pitch_deg') if a.get('launch_pitch_deg') is not None else s['alpha']
        heading = num(a.get('heading_deg', 0), -360, 360, 'heading_deg')
        bank0 = num(a.get('launch_bank_deg', 0), -80, 80, 'launch_bank_deg')
        wind = a.get('wind_m_s', [0, 0, 0])
        require(isinstance(wind, list) and len(wind) == 3, 'wind_m_s: [towards north, towards east, up]')
        wind = [num(w, -40, 40, 'wind_m_s') for w in wind]
        turb = num(a.get('turbulence_m_s', 0), 0, 25, 'turbulence_m_s')
        servo = num(a.get('servo_deg_s', 400), 10, 5000, 'servo_deg_s')
        script = a.get('commands', [])
        require(isinstance(script, list) and len(script) <= 200, 'Up to 200 commands')
        for c in script:
            num(c['t'], 0, 120, 't')
            require(all(k in ('t', 'throttle', *AXES) for k in c), 'Command keys: t, throttle, pitch, yaw, roll')
            for k in c:
                if k != 't':
                    num(c[k], 0 if k == 'throttle' else -1, 1, k)
                    require(k == 'throttle' or k in p.controls, f'The aircraft has no {k} control')
        script = sorted(script, key=lambda c: c['t'])
        hold = a.get('hold') or {}
        lateral = 'roll' if 'roll' in p.controls else 'yaw'
        gains = {**(GAINS if lateral == 'roll' else RUDDER_ONLY), **(hold.get('gains') or {})}
        require(set(gains) == set(GAINS) and all(type(v) in (int, float) and abs(v) < 1000 for v in gains.values()), f'Gains: {", ".join(GAINS)}')

        os.makedirs(f'{root}/aircraft/gantry')
        with open(f'{root}/aircraft/gantry/gantry.xml', 'w') as f:
            f.write(jsbsim_xml(p, t))
        fdm = jsbsim.FGFDMExec(root)
        fdm.set_debug_level(0)
        require(fdm.load_model('gantry'), 'JSBSim rejected the aircraft')
        dt = 1/400
        fdm.set_dt(dt)
        # The start state is given over the ground, so that the airspeed is v0 whatever the wind.
        th, ph, ps, al0 = (math.radians(x) for x in (pitch0, bank0, heading, min(s['alpha'], t['alpha_stall'])))
        ned = [wind[0], wind[1], -wind[2]]
        ct, st, cp, sp, cs, ss = math.cos(th), math.sin(th), math.cos(ph), math.sin(ph), math.cos(ps), math.sin(ps)
        R = [[ct*cs, ct*ss, -st], [sp*st*cs-cp*ss, sp*st*ss+cp*cs, sp*ct], [cp*st*cs+sp*ss, cp*st*ss-sp*cs, cp*ct]]
        body = [sum(R[i][k]*ned[k] for k in range(3)) for i in range(3)]
        fdm['ic/terrain-elevation-ft'] = p.altitude/FT
        fdm['ic/h-agl-ft'] = h0/FT
        for k, v in (('phi', bank0), ('theta', pitch0), ('psi-true', heading)):
            fdm[f'ic/{k}-deg'] = v
        for k, v in zip('uvw', (v0*math.cos(al0)+body[0], body[1], v0*math.sin(al0)+body[2])):
            fdm[f'ic/{k}-fps'] = v/FT

        def set_wind():
            for k, w in zip(('north', 'east', 'down'), ned):
                fdm[f'atmosphere/wind-{k}-fps'] = w/FT
        set_wind()
        base_thr = num(hold['throttle'], 0, 1, 'throttle') if hold.get('throttle') is not None else min(1., s['throttle']) if s['ok'] else .6 if p.spec.get('motor') else 0.
        state = dict(throttle=base_thr, pitch=0., yaw=0., roll=0.)
        actual = dict(pitch=s['pitch'] if 'pitch' in p.controls else 0., yaw=0., roll=0.)

        def drive():
            for k in p.controls:
                fdm[f'gantry/{k}-deg'] = actual[k]
            fdm['external_reactions/motor/magnitude'] = p.thrust(state['live'], speed())/LBF

        def speed():
            return fdm['velocities/vt-fps']*FT
        state['live'] = state['throttle']
        require(fdm.run_ic(), 'JSBSim could not start')
        set_wind()
        if turb:
            fdm['simulation/randomseed'] = int(num(a.get('seed', 1), 1, 1e6, 'seed'))
            fdm['atmosphere/turb-type'] = 3
            fdm['atmosphere/turbulence/milspec/windspeed_at_20ft_AGL-fps'] = turb/FT
            fdm['atmosphere/turbulence/milspec/severity'] = 3
        drive()
        require(fdm.run(), 'JSBSim could not start')  # The first step still sees calm air

        want_h = num(hold.get('height_m', h0), 0, 5000, 'height_m')
        want_v = num(hold.get('speed_m_s', V), .5, 150, 'speed_m_s')
        north0, east0 = 0., 0.
        out, stalls, end, integral = [], [], 'time', 0.
        steps, every = round(seconds/dt), max(1, round(seconds/dt/600))
        peak = dict(load=0., alpha=-99., bank=0., speed=0., slow=1e9)
        lat = lon = None
        for i in range(steps+1):
            time = i*dt
            for c in script:
                if c['t'] <= time + 1e-9:
                    state.update({k: v for k, v in c.items() if k != 't'})
            h = fdm['position/h-sl-ft']*FT - p.altitude
            v = speed()
            phi, theta, psi = (math.degrees(fdm[f'attitude/{k}-rad']) for k in ('phi', 'theta', 'psi'))
            pr, qr, rr = (math.degrees(fdm[f'velocities/{k}-rad_sec']) for k in 'pqr')
            alpha, beta = fdm['aero/alpha-deg'], fdm['aero/beta-deg']
            if not all(math.isfinite(x) for x in (h, v, phi, theta, alpha)) or v > 400:
                end = 'diverged'
                break
            # Position from integrated ground speed: flat field, enough for a model aircraft.
            if i:
                north0 += fdm['velocities/v-north-fps']*FT*dt
                east0 += fdm['velocities/v-east-fps']*FT*dt
            load = fdm['forces/fbz-aero-lbs']*-LBF/(p.m*G)
            stalled = alpha > t['alpha_stall'] or alpha < -12
            if stalled and (not stalls or time - stalls[-1][1] > .25):
                stalls.append([time, time])
            elif stalled:
                stalls[-1][1] = time
            peak['load'], peak['alpha'], peak['bank'] = max(peak['load'], load), max(peak['alpha'], alpha), max(peak['bank'], abs(phi))
            peak['speed'], peak['slow'] = max(peak['speed'], v), min(peak['slow'], v)
            if i % every == 0 or h <= 0 or i == steps:
                out.append([r3(x, n) for x, n in ((time, 3), (north0, 3), (east0, 3), (h, 3), (phi, 2), (theta, 2), (psi % 360, 2), (v, 3),
                            (alpha, 2), (beta, 2), (load, 3), (state['live'], 3), (actual['pitch'], 2), (actual['yaw'], 2), (actual['roll'], 2))])
            if h <= 0:
                end = 'ground'
                break
            target = {k: state[k]*p.controls[k] for k in p.controls}
            if 'pitch' in p.controls:
                target['pitch'] += s['pitch']
            state['live'] = state['throttle']
            if hold:
                if 'pitch' in p.controls:
                    climb = max(-12., min(12., gains['altitude']*(want_h-h)))
                    target['pitch'] += gains['pitch']*(s['alpha'] + climb - theta) - gains['pitch_rate']*qr
                if hold.get('throttle') is None:
                    integral = max(-.5, min(.5, integral + .02*(want_v-v)*dt))
                    state['live'] = max(0., min(1., state['throttle'] + gains['throttle']*(want_v-v) + integral))
                bank = num(hold.get('bank_deg', 0), -60, 60, 'bank_deg')
                if hold.get('heading_deg') is not None:
                    err = (num(hold['heading_deg'], -360, 360, 'heading_deg') - psi + 180) % 360 - 180
                    bank = max(-25., min(25., gains['heading']*err))
                if lateral in p.controls:
                    target[lateral] += gains['roll']*(bank-phi) - gains['roll_rate']*pr
                if 'yaw' in p.controls:
                    turn = math.degrees(G*math.tan(math.radians(max(-60, min(60, phi))))/max(v, 1))
                    target['yaw'] += gains['yaw_rate']*(turn - rr)
            for k, top in p.controls.items():
                goal = max(-top, min(top, target[k]))
                actual[k] += max(-servo*dt, min(servo*dt, goal-actual[k]))
            drive()
            if not fdm.run():
                end = 'diverged'
                break
        require(out, 'The simulation diverged at the start')
        last = out[-1]
        if end == 'ground' and len(out) > 1:
            before = next((x for x in reversed(out[:-1]) if last[0]-x[0] > .04), out[0])
            sink = (before[3]-last[3])/max(1e-6, last[0]-before[0])
            warnings.append(note('ground', 'Touches the ground.', time=last[0], sink=r3(sink, 2)))
        if stalls:
            warnings.append(note('stall', 'Exceeds the stall angle. Post-stall motion is only indicative.', first=r3(stalls[0][0], 2), seconds=r3(sum(b-a_+dt for a_, b in stalls), 2)))
        if end == 'diverged':
            warnings.append(note('diverged', 'The motion diverged. The aircraft or its inputs are not flyable.', time=last[0]))
        if peak['speed'] > 1.8*V or peak['slow'] < .5*V:
            warnings.append(note('speed_range', 'Speed left the range where the tables hold (one Reynolds number).', fastest=r3(peak['speed'], 1), slowest=r3(peak['slow'], 1)))
        return dict(
            end=end, seconds=last[0], columns=['t', 'north_m', 'east_m', 'height_m', 'bank_deg', 'pitch_deg', 'heading_deg', 'airspeed_m_s', 'alpha_deg',
                                              'beta_deg', 'load_g', 'throttle', 'pitch_control_deg', 'yaw_control_deg', 'roll_control_deg'], samples=out,
            start=dict(speed_m_s=r3(v0, 2), stall_speed_m_s=r3(Vs, 2), trim_speed_m_s=r3(V, 2), trimmed=s['ok'], alpha_deg=r3(s['alpha'], 2), pitch_control_deg=r3(s['pitch'], 2), throttle=r3(base_thr)),
            summary=dict(height_change_m=r3(last[3]-out[0][3], 2), distance_m=r3(math.hypot(last[1], last[2]), 1), min_height_m=min(x[3] for x in out), max_height_m=max(x[3] for x in out),
                         max_load_g=r3(peak['load'], 2), max_alpha_deg=r3(peak['alpha'], 1), stall_alpha_deg=t['alpha_stall'], max_bank_deg=r3(peak['bank'], 1),
                         min_airspeed_m_s=r3(peak['slow'], 2), max_airspeed_m_s=r3(peak['speed'], 2)),
            gains=gains if hold else None, warnings=warnings, engines=dict(flight=f'JSBSim {jsbsim.__version__}', aerodynamics=f'AeroSandbox {p.asb.__version__}'),
            limits='Rigid aircraft and coefficients at one speed. No propeller wash or torque, ground effect or landing gear. Ends at ground contact.')

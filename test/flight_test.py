import copy
import json
import math
import pathlib
import unittest

from calculo.flight import aero, flight

PLANE = json.loads((pathlib.Path(__file__).parents[1] / 'calculo/avion-ejemplo.json').read_text())


class Flight(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.aero = aero(dict(aircraft=PLANE))

    def test_statics(self):
        r = self.aero
        self.assertAlmostEqual(r['mass']['mass_g'], 700)
        self.assertTrue(r['trim']['ok'])
        self.assertTrue(5 < r['stability']['static_margin_percent'] < 30)
        # W = q S CLmax at the reported stall speed
        lift = .5*1.225*r['stall_speed_m_s']**2*r['geometry']['wing_area_dm2']/100*r['polar']['CLmax']
        self.assertAlmostEqual(lift/(.7*9.80665), 1, delta=.08)
        wing, vlm = r['stability']['neutral_point_mm'], r['stability']['vortex_lattice']['neutral_point_mm']
        self.assertLess(abs(wing-vlm), 15)

    def test_aft_cg_is_unstable(self):
        plane = copy.deepcopy(PLANE)
        plane['masses'][4]['at'][0] = 420
        r = aero(dict(aircraft=plane))
        self.assertIn('unstable', [w['code'] for w in r['warnings']])
        self.assertLess(r['stability']['static_margin_percent'], 0)

    def test_trimmed_flight_stays_level(self):
        r = flight(dict(aircraft=PLANE, seconds=5))
        self.assertEqual(r['end'], 'time')
        self.assertLess(abs(r['summary']['height_change_m']), .3)
        self.assertAlmostEqual(r['samples'][0][10], 1, delta=.02)

    def test_phugoid_matches_the_linear_mode(self):
        r = flight(dict(aircraft=PLANE, seconds=20, height_m=200, launch_pitch_deg=self.aero['trim']['alpha_deg']+3))
        v, V = [(s[0], s[7]) for s in r['samples']], self.aero['speed_m_s']
        up = [t for (_, a), (t, b) in zip(v, v[1:]) if a < V <= b]
        period = (up[-1]-up[0])/(len(up)-1)
        self.assertAlmostEqual(period/self.aero['stability']['modes']['phugoid']['period_s'], 1, delta=.12)

    def test_glide_matches_the_polar(self):
        r = flight(dict(aircraft=PLANE, seconds=40, height_m=300, hold=dict(throttle=0, height_m=0, gains=dict(altitude=0))))
        s = [x for x in r['samples'] if x[0] > 20]
        ratio = math.dist(s[0][1:3], s[-1][1:3])/(s[0][3]-s[-1][3])
        table = min(self.aero['performance']['speeds'], key=lambda x: abs(x['speed_m_s']-s[-1][7]))
        self.assertAlmostEqual(ratio/table['lift_to_drag'], 1, delta=.1)

    def test_autopilot_signs_and_wind(self):
        r = flight(dict(aircraft=PLANE, seconds=20, wind_m_s=[0, 2, 0], hold=dict(heading_deg=90, height_m=35)))
        last = r['samples'][-1]
        self.assertAlmostEqual(last[6], 90, delta=3)
        self.assertAlmostEqual(last[3], 35, delta=1)
        # Heading east with 2 m/s from behind: ground speed is airspeed plus wind
        a, b = r['samples'][-40], last
        self.assertAlmostEqual((b[2]-a[2])/(b[0]-a[0]), b[7]+2, delta=.3)
        self.assertGreater(r['samples'][60][4], 5)

    def test_turbulence_is_real_and_reproducible(self):
        a, b, c = (flight(dict(aircraft=PLANE, seconds=6, turbulence_m_s=5, seed=k, hold={})) for k in (1, 1, 2))
        self.assertEqual(a['samples'], b['samples'])
        self.assertNotEqual(a['samples'], c['samples'])
        self.assertGreater(a['summary']['max_airspeed_m_s']-a['summary']['min_airspeed_m_s'], .3)

    def test_ground_and_bad_input(self):
        r = flight(dict(aircraft=PLANE, seconds=30, height_m=3, hold=dict(throttle=0, height_m=0)))
        self.assertEqual(r['end'], 'ground')
        for bad in (dict(PLANE, masses=[]), dict(PLANE, surfaces=[{'sections': [{'at': [0, 0, 0], 'chord': 1}]}]),
                    dict(PLANE, masses=[dict(mass_g=100, at=[0, 0, 0])])):
            with self.assertRaises(ValueError):
                aero(dict(aircraft=bad))
        with self.assertRaises(ValueError):
            flight(dict(aircraft=PLANE, commands=[dict(t=1, flaps=1)]))

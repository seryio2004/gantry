import unittest
from calculo.engineering import dynamics


class Physics(unittest.TestCase):
    def test_drop(self):
        floor = dict(id='floor', size=[200,200,10], center=[0,0,-5], mass_g=0)
        box = dict(id='box', size=[20]*3, center=[0,0,50], mass_g=100)
        r = dynamics(dict(bodies=[floor, box]))
        self.assertAlmostEqual(r['frames'][-1]['poses']['box'][2], 10, delta=.15)
        self.assertGreater(r['peak_normal_n'][0]['force'], .9)

    def test_hinge(self):
        arm = dict(id='arm', size=[80,5,5], center=[40,0,0], mass_g=100, pivot=[0]*3, axis=[0,1,0])
        x, _, z = dynamics(dict(bodies=[arm],seconds=.08))['frames'][-1]['poses']['arm'][:3]
        self.assertLess(z,-5)
        self.assertAlmostEqual(x*x+z*z,1600,delta=.1)

    def test_beam(self):
        from calculo.bead_beam import segments, solve
        import math
        a = dict(axis='x', span_mm=[0,10],strip_mm=[0,1],force_n=1,modulus_mpa=1000,
                 transverse_ratio=.25,filament_mm=2/math.sqrt(math.pi),bins=5)
        for mode,second in [('M82',20),('M83',10)]:
            lines = [mode,';HEIGHT:1',';TYPE:Inner wall','G0 Y0.5 Z1','G1 X10 E10','G0 Z2',f'G1 X0 E{second}']
            r = solve(segments(lines),a)
            self.assertAlmostEqual(r['tip_mm'],.5)
            self.assertAlmostEqual(r['deposited_mm3']['inner wall'],20)
        cross = [(i+.5,0,i+.5,1,z,1,1,'infill') for i in range(10) for z in [.5,1.5]]
        self.assertAlmostEqual(solve(cross,a)['tip_mm'],2)

    def test_photo(self):
        import base64, io
        from PIL import Image
        from calculo.photo_feedback import feedback
        img = Image.new('L',(400,160),255)
        img.paste(0,(20,20,220,60))
        img.paste(0,(30,90,126,150))
        data = io.BytesIO()
        img.save(data,'PNG')
        args = dict(image_base64=base64.b64encode(data.getvalue()).decode(), reference_mm=20,
                    target_mm=10,reference_roi=[0,25,240,30],feature_roi=[0,100,150,40])
        r = feedback(args)
        self.assertAlmostEqual(r['correction_mm'],.4)
        self.assertTrue(r['resolved'])
        with self.assertRaises(ValueError):
            feedback(dict(args,feature_roi=[250,100,100,40]))

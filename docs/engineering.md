# Gantry Lab

Open [the local lab](http://127.0.0.1:8094/lab.html) or call the tools with `./cli/gantry tool NAME 'JSON'`. New tools return JSON as MCP text. Units are mm, N and MPa unless specified. The examples below are engineering estimates. The existing 45 solver benchmarks do not validate the new models.

## 1. Cyclic loading

```json
{"simulation_id":"<stress ID>","ratio":0,"blocks":[{"cycles":1000},{"cycles":9000,"scale":1}]}
```

`simulate_fatigue` takes the maximum equivalent stress from one proportional elastic load case. For signed load ratio R, the nominal amplitude is peak × scale × (1 − R)/2. Each block adds cycles to the previous blocks. The example requests cumulative checkpoints at 1,000 and 10,000. Repeated loading of a stationary part cannot predict hinge friction or wear.

For a life estimate supply `source` and `curve` as an array of `{"cycles": N, "mpa": alternating_stress}`, increasing N and decreasing stress. Use measured data for the same R, print orientation, environment, material and stress convention. No built-in PLA fatigue curve is assumed. The tool interpolates log stress vs log life, sums cycles/life (Miner damage), flags the static limit and refuses extrapolation. Damage of one is an empirical threshold. Inspect local stress concentrations and mesh convergence.

## 2. Mechanism dynamics

```json
{"seconds":1,"bodies":[{"id":"table","size":[180,90,8],"center":[0,0,-4],"mass_g":0},{"id":"arm","center":[-19,0,45],"size":[82,12,8],"mass_g":120,"pivot":[-60,0,45],"axis":[0,1,0],"brake_nm":0.001}]}
```

`simulate_dynamics` runs PyBullet at 480 Hz with gravity [0,0,-9.81] m/s². Use full box sizes, XYZ Euler angles in `degrees`, `friction` per body and optional `velocity_mm_s` for free bodies. A pivot constrains the body to a revolute joint fixed in world coordinates. Returned poses contain center XYZ followed by quaternion XYZW. Peak normal forces sum simultaneous contacts per pair. Check timestep sensitivity before using them. Approximate the mechanism with boxes and check STL fit separately with `simulate_tolerances`.

## 3. Sliced beam stiffness

```json
{"print_id":"<print ID>","span_mm":[85,135],"strip_mm":[94,100],"axis":"x","bins":16,"force_n":1,"modulus_mpa":3000,"transverse_ratio":0.5}
```

`simulate_infill` reads the saved print's linear G-code with TYPE or FEATURE and HEIGHT tags. Use absolute bed coordinates. For the example, X=85 is fixed, X=135 carries a Z tip load, and Y=94…100 selects the strip. Use the actual `filament_mm` diameter (default 1.75). Select one connected cantilever. Extruded volume comes from positive E travel. The model distributes volume into longitudinal bins, weights each bead by an assumed directional modulus E × (r + (1 − r) cos⁴ θ), computes the stiffness-weighted neutral axis and integrates bending compliance. Measure r and E on coupons. Compare bin counts. A uniform, fully bonded section is assumed within each bin. Disconnected parts, shear, delamination, startup purge moves and nonstandard tags can invalidate results. The output is a stiffness estimate, not a breaking load.

## 4. Parametric geometry search

Model `h=6; cube([60,10,h]);` using `model_part`. Pass its path to `optimize_geometry`.

```json
{"part":"_piezas/<model>.stl","parameter":"h","values":[4,6,8],"material":"PLA","min_safety":2,"max_mm":1,"fijar":[{"cara":"izquierda"}],"cargas":[{"zona":{"cara":"derecha"},"fuerza":5,"direccion":"-z"}]}
```

Poll `get_geometry_search` with `{"id":"<search ID>"}`. One search runs at a time. The server retains the last 50 summaries in memory. Model files and FEA jobs persist. Gantry minimizes solid volume among the supplied candidates meeting both constraints with CalculiX. Keep load faces consistent, inspect warnings and check mating features. Slice the selected candidate to determine actual filament use.

## 5. Printed dimension feedback

`measure_print` accepts a front-facing JPEG or PNG as raw `image_base64`. Keep requests under 512 KiB. Use a known-width reference in the same plane. For example, specify `reference_mm: 20`, `target_mm: 10`, and pixel rectangles `reference_roi` and `feature_roi` in [left, top, width, height] format after EXIF orientation. Each rectangle should tightly frame one vertical strip with clear margins. Use `reference_light` or `feature_light` for bright features on a dark background.

The tool returns the measured width, the target minus measured width, and sensitivity to a two-pixel error. For a direct dimension with one-to-one response, add `parameter` and `current_mm`. Only `apply: true` together with `part` asks Gantry to generate a separate corrected model. Verify the proposed value with calipers, especially for small gaps. Recheck fit and strength before printing. Source images are processed in memory.

## 6. Fixed-wing flight

Open [the flight page](http://127.0.0.1:8094/vuelo.html) or use `simulate_aerodynamics`, `simulate_flight` and `get_flight`. Two existing engines do the physics:

- [AeroSandbox](https://github.com/peterdsharpe/AeroSandbox) 4.6.2 (MIT): AeroBuildup with NeuralFoil airfoils for the polar, stall, control effect and stability derivatives. Its vortex lattice gives a second, inviscid neutral point.
- [JSBSim](https://github.com/JSBSim-Team/jsbsim) 1.3.3 (LGPL-2.1): six-degree-of-freedom motion at 400 Hz. Gantry writes a JSBSim aircraft from the AeroSandbox tables, with moments about the CG.

Axes follow the STL: x aft, y right, z up, in mm and grams. Positive commands are nose up, nose right and roll right, whatever the hinge does.

```json
{"aircraft":{"name":"Trainer","surfaces":[
  {"id":"wing","sections":[{"at":[180,0,60],"chord":160,"twist":2,"airfoil":"naca2412"},{"at":[190,450,76],"chord":130,"airfoil":"naca2412"}]},
  {"id":"tail","sections":[{"at":[620,0,20],"chord":95,"airfoil":"naca0006"},{"at":[630,170,20],"chord":75,"airfoil":"naca0006"}],"control":{"axis":"pitch","hinge":0.65,"max_deg":20}},
  {"id":"fin","symmetric":false,"sections":[{"at":[610,0,20],"chord":105,"airfoil":"naca0006"},{"at":[650,0,160],"chord":60,"airfoil":"naca0006"}],"control":{"axis":"yaw","hinge":0.6,"max_deg":25}}],
  "bodies":[[{"at":[0,0,10],"width":50,"height":50,"shape":4},{"at":[700,0,20],"width":20,"height":26,"shape":4}]],
  "motor":{"at":[-30,0,10],"static_thrust_n":7,"pitch_speed_m_s":24},
  "masses":[{"name":"airframe","mass_g":405,"at":[320,0,45],"size":[700,900,60]},{"name":"motor","mass_g":75,"at":[-10,0,10]},{"name":"battery","mass_g":220,"at":[150,0,5],"size":[75,35,25]}]},
 "seconds":25,"wind_m_s":[0,2,0],"turbulence_m_s":2,"hold":{"heading_deg":90}}
```

- **Masses** set the CG and the inertia, so include wiring, battery and servos. Give large parts a `size`.
- **Motor** thrust is `throttle × static_thrust × (1 − V / (pitch_speed × √throttle))`. Measure the static thrust. Pitch speed is about rpm × pitch.
- **Speed** defaults to 1.4 × stall. Tables hold at that Reynolds number. The speed sweep in the aerodynamic answer recomputes them.
- **Commands** `[{"t":2,"pitch":0.3},{"t":3,"pitch":0}]` are fractions of `max_deg` added to trim. `servo_deg_s` limits the servo (400 by default).
- **Hold** closes height, speed, heading or bank loops. Gains are degrees of control per degree, returned in the answer as a starting point for real firmware. Without a roll control the rudder banks the aircraft.
- **Wind** is the air velocity towards north and east. `turbulence_m_s` is the wind at 6 m in the MIL-F-8785C model, reproducible with `seed`.

The engines are independent of the 45 benchmarks. The regression tests check that a trimmed aircraft stays level, that the phugoid period in JSBSim matches the linear mode, that the glide ratio matches L/D, and that moving the CG aft of the neutral point is reported as unstable.

Not modelled: propeller wash and torque, ground effect, flexing, hinge gaps, print surface roughness and unsteady stall. Below Re 100,000 stall and drag are uncertain. Treat post-stall motion as indicative. The run ends at ground contact, without landing gear.

## Regression tests

Run `node --test test/*.mjs` and `python -m unittest test.engineering_test` in an environment with NumPy, SciPy, Pillow, PyBullet 3.2.7, AeroSandbox 4.6.2 and JSBSim 1.3.3. The Docker image includes these dependencies.

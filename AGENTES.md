# Gantry for agents

Local 3D engineering workbench: parametric CAD modeling (`OpenSCAD`), FEA stress/fracture and clearance simulation (`CalculiX`), multi-recipe slicing (`ElegooSlicer`, 383 official printers), layer-by-layer G-code verification, and fixed-wing flight simulation (`AeroSandbox` + `JSBSim`). Runs 100% locally (`http://127.0.0.1:8094`).

## Three interfaces

1. **MCP** (recommended): `{WEB}/mcp`, stateless HTTP JSON-RPC (`serverInfo.name = "gantry"`, 31 tools).
2. **CLI:** `./cli/gantry --help` (auto-uploads local STL/OBJ files).
3. **HTTP API:** see table below.

## End-to-end stress test

1. Find or upload a part: `list_parts`, `upload_part`, or `curl -T examples/shelf-bracket.stl {WEB}/api/piezas/shelf-bracket.stl`.
2. Inspect faces with `inspect_faces`: returns up to 40 faces sorted by area with surface points.
3. Run `simulate_stress` with fixed zones (`fijar`) and loads (`cargas`):

```json
{
  "pieza": "_piezas/shelf-bracket-5fb0b750.stl",
  "fijar": [{"superficie": {"punto": [0, 12, 40]}}],
  "cargas": [{"zona": {"superficie": {"punto": [75, 12, 80]}}, "fuerza": 147, "direccion": "-z"}],
  "material": "PLA",
  "rotura": false
}
```

4. If still running, poll `get_simulation` with the job `id`.
5. Report the web link, numerical result, and warnings to the user.

Use `compare_parts` to compare revisions with shared zones, and `create_study` for multi-case PDF/CSV reports.

## Model, slice, and verify

1. `model_part`: OpenSCAD code → watertight STL + saved `.scad`. Iterate dimensions with `partir_de` + `parametros`.
2. `optimize_print`: slices orientations, recipes, and materials, audits each G-code, and ranks candidates. With `fijar`, `cargas`, and `seguridad_minima`, discards under-strength combinations.
3. `slice_part`: slices directly with ElegooSlicer official printer profiles (`list_printers` searches all 383).
4. `check_gcode`: audits an existing G-code file layer by layer.
5. Poll `get_print` if still running.

Before recommending print settings or diagnosing defects, read `{WEB}/gantry-print.md` (skill `gantry-print`). When the user provides a photo of a hand-drawn sketch or prototype drawing, follow `{WEB}/gantry-sketch.md` (skill `gantry-sketch`) to run the full sketch → `model_part` → `inspect_faces` → `simulate_stress` → `compare_parts` → `optimize_print` → `check_gcode` pipeline. Never deliver a G-code whose verdict is `Fallaría` (would fail). Gantry never sends jobs to a physical printer automatically.

## Rules

- Units: millimeters, newtons, and MPa (`10 N ≈ 1 kg`).
- Prefer `superficie` over tiny `esfera` zones so local bearing stress does not dominate artificially.
- `capas` sets the layer-stacking axis (`x`, `y`, `z`) and strongly affects interlayer strength.
- Read `avisos`. If the two solvers disagree, do not rely on the fracture estimate.
- Stress/strength estimates assume solid/infill-corrected geometry without fatigue, impact, or creep — never present them as physical certification.

## Solvers

Elastic stresses: CalculiX 2.20 (`fTetWild` quadratic tetrahedra). Fracture & contact: custom phase-field solver validated against CalculiX, Akantu 5, and analytical benchmarks (`{WEB}/?validacion` / `get_validation`).

## HTTP endpoints

| Request | Purpose |
|---|---|
| `GET /api/catalogo` | Projects, versions, and parts |
| `PUT /api/piezas/<name>.stl` | Upload STL/OBJ; returns `ruta` |
| `GET /api/caras?pieza=<path>` | Part faces with surface points |
| `POST /api/simulaciones` | Start FEA/tolerance/anchor job (`?esperar=1` waits) |
| `GET /api/simulaciones/<id>` | Status, results, and `/imagen.png` |
| `POST /api/estudios` | Batch study; `/informe.pdf` and `/resumen.csv` |
| `POST /api/modelar` | `{"nombre", "codigo", "parametros"}` → STL |
| `POST /api/impresiones` | `{"tipo": "laminar" \| "optimizar" \| "probar", …}` |
| `GET /api/impresiones/<id>` | Status, results, and `/pieza.gcode` |
| `GET /api/impresoras?buscar=` | Search 383 factory printer profiles |
| `POST /api/vuelos` | `{"nombre", "avion" \| "desde", "condiciones"}` → aerodynamics, plus a flight if `condiciones` is present |
| `GET /api/vuelos/<id>` | Saved aircraft, polar, stability and full trajectory |
| `GET /api/validacion` | 45/45 solver validation benchmarks |

## Verify components and assemblies

1. Find parts with `search_components`. Use `get_component` for dimensions, source, mounting holes, keepouts and fasteners such as `M3x12` or `M3-insert`. Include `use <gantry_vitamins.scad>` in OpenSCAD and apply the returned cutout and hole calls inside `difference()`.
2. For an LCSC ID, `fetch_lcsc_component` downloads an EasyEDA OBJ into the local library. Check its measured bounds and supply measured `mass_g` per unit when missing.
3. Run `resolve_components_assembly` with `components` such as `[{"id":"sg90","at":[40,20,0]}]` and optional `extra_masses`. Review the BOM, CG and warnings. For `simulate_aerodynamics` or `simulate_flight`, pass the same entries as `aircraft.components`. Only include other parts in `aircraft.masses`. An explicit `aircraft.motor` overrides catalog thrust.

## Fly an aircraft

1. Describe the aircraft in STL axes (x aft, y right, z up; mm, grams): lifting `surfaces`, `bodies`, `motor` and every mass, battery included. `GET /api/avion-ejemplo` is a complete example.
2. `simulate_aerodynamics`: check `static_margin_percent` (5–20 is usual), stall speed, trim and warnings first. Fix an unstable aircraft before flying it.
3. `simulate_flight` with `from: <id>`: hand launch, wind, turbulence, timed commands or the `hold` autopilot.
4. Give the user the `web` link, state the warnings, and say that it is an estimate. Thrust and masses are inputs: ask for measured values.

Full format and limits: [engineering guide]({WEB}/engineering.md).

## Gantry Lab

Open [Lab]({WEB}/lab.html) for editable MCP examples. Use `simulate_fatigue` with a completed stress ID, load ratio and matched S-N curve. Missing data means unknown life. Use `simulate_dynamics` for rigid boxes with world hinges and `simulate_infill` for a continuous cantilever strip of a sliced print. Use `optimize_geometry` with fixed load and support zones and poll `get_geometry_search`. Use `measure_print` with a calibrated image, keeping the suggested correction separate from the source part. See [methods and limits]({WEB}/engineering.md).

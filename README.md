# Gantry

**Break your parts before you print them.**

[Try the interactive demo and watch the trailer](https://gantry.continuousdisintegration.com/)

[![Layer 49 of the shelf bracket showing where the nozzle would extrude into mid-air](docs/layer-49.png)](https://gantry.continuousdisintegration.com/?modulo=impresion)
[![Stress distribution on the same bracket under load](docs/load.png)](https://gantry.continuousdisintegration.com/?modulo=carga&peso=87)

Gantry is a local 3D workbench for makers and AI agents. Model a part in OpenSCAD, test it under load with CalculiX, then compare orientations and print settings with ElegooSlicer. The G-code inspector shows where a print could fail, down to the layer.

The public demo replays a precomputed example. Run Gantry locally to try your own parts through the web app, CLI, HTTP API or MCP. The slicer runs on an internal Docker network with no published ports or internet access. You decide whether to download and print the G-code.

## Quick start

Use Docker with Compose v2 and Python 3 for the CLI. The tested platform is **Linux x86-64**. The bundled ElegooSlicer AppImage targets x86-64.

```bash
git clone https://github.com/seryio2004/gantry.git
cd gantry
docker compose up -d --build --wait
```

Open [Gantry](http://127.0.0.1:8094/). The first build downloads the slicer and solver dependencies. Compose creates the four writable directories under `./data` and assigns them to UID/GID 1000. Both services mount the rest of the library read-only.

To change the data path, bind address, port or resource limits, copy [.env.example](.env.example) to `.env` before starting. Generated links follow `GANTRY_HOST` and `GANTRY_PORT` unless you set `GANTRY_URL`. The CLI reads the shell environment, so for a custom port such as 28749 run `export GANTRY_URL=http://127.0.0.1:28749` in your terminal.

## Reproduce the layer 49 failure in three commands

Run these from the repository root. The first command uploads the [sample STL](examples/shelf-bracket.stl) and lists its faces. The next two slice the same part with +Y up, the strong recipe, PLA and the default Elegoo Neptune 4 Pro profile with a 0.4 mm nozzle. Only the support setting changes.

```bash
./cli/gantry faces examples/shelf-bracket.stl
./cli/gantry tool slice_part '{"pieza":"_piezas/shelf-bracket-5fb0b750.stl","arriba":"y","receta":"fuerte","ajustes":{"soportes":"no"}}'
./cli/gantry tool slice_part '{"pieza":"_piezas/shelf-bracket-5fb0b750.stl","arriba":"y","receta":"fuerte","ajustes":{"soportes":"si"}}'
```

| Supports | G-code verdict | Estimated time | Filament | Material cost |
|---|---|---:|---:|---:|
| Off | Layer 49 mid-air failure (`Fallaría`) | 48m 47s | 31.38 g | €0.63 |
| On | Ready (`Lista para imprimir`) | 59m 21s | 36.81 g | €0.74 |

On layer 49, the nearest support is 38.5 mm away. Fixing the unsupported extrusion costs **+5.43 g / +10m 34s / +€0.11** in slicer estimates. Open the job link in each result to inspect the toolpaths. Treat the failed G-code as diagnostic output only.

The CLI rounds time to minutes. For exact seconds, read `resultado.prueba.segundos` at `/api/impresiones/<id>`. The example path includes a hash of the STL. If you edit or rename the file, use the path printed by `faces` or listed by `./cli/gantry parts`.

## CLI

[The CLI](cli/gantry) uses the Python standard library. Commands that take a part accept a library path or automatically upload a local STL or OBJ. Edit the [OpenSCAD source](examples/shelf-bracket.scad) or override a parameter such as the rib thickness (`nervio`, in mm).

```bash
./cli/gantry parts
./cli/gantry model examples/shelf-bracket.scad nervio=8
./cli/gantry test examples/shelf-bracket.stl --fijar 0,12,40 --carga 75,12,80 --fuerza 147 --hacia -z --material PLA
./cli/gantry slice examples/shelf-bracket.stl --receta fuerte --arriba y
./cli/gantry optimize examples/shelf-bracket.stl --objetivo resistencia
./cli/gantry validation
./cli/gantry tool
./cli/gantry tool list_printers '{"buscar":"neptune 4"}'
```

Find uploads and generated models under **Piezas recientes** in the library and print selector. To save a local file from the viewer, open a single STL or OBJ and choose **Guardar y laminar el original**.

## Connect an AI agent

Configure your MCP client to use Gantry's stateless HTTP endpoint.

```json
{
  "mcpServers": {
    "gantry": {
      "type": "http",
      "url": "http://127.0.0.1:8094/mcp"
    }
  }
}
```

The [agent guide](AGENTES.md) is served with local URLs at [`/agents.md`](http://127.0.0.1:8094/agents.md). Tool names are in English. Use the Spanish parameter names and enum values shown in the schemas. The MCP request limit is 512 KiB including Base64. For files over about 350 KB, use the CLI or HTTP PUT to `/api/piezas/<filename>`.

- [Gantry Print](skills/gantry-print/SKILL.md) covers orientation, walls, infill, support settings and troubleshooting. Available locally at `/gantry-print.md`.
- [Gantry Sketch](skills/gantry-sketch/SKILL.md) guides a vision-capable agent through reading a sketch, building a parametric model and checking it against the photo before simulation and slicing. Available locally at `/gantry-sketch.md`.

### MCP tools

| Group | Tools |
|---|---|
| CAD and library | `list_parts`, `upload_part`, `inspect_faces`, `model_part` |
| Stress, fracture and clearances | `simulate_stress`, `simulate_tolerances`, `simulate_anchor`, `compare_parts`, `run_test`, `list_simulations`, `get_simulation` |
| Studies and validation | `create_study`, `get_study`, `get_validation` |
| Strap-lock prototypes | `create_prototype`, `compare_prototypes` |
| Slicing and G-code inspection | `list_printers`, `optimize_print`, `slice_part`, `check_gcode`, `get_print`, `list_prints` |
| [Flight](docs/engineering.md#6-fixed-wing-flight) | `simulate_aerodynamics`, `simulate_flight`, `get_flight` |
| [Gantry Lab](docs/engineering.md) | `simulate_fatigue`, `simulate_dynamics`, `simulate_infill`, `optimize_geometry`, `get_geometry_search`, `measure_print` |

The server also accepts earlier Spanish tool aliases. `run_test` requires a project with preset tests. `create_prototype` requires the BassDojo strap-lock template at `bassdojo-seguro-correa/v5.3/C/montaje.json` in your library. For general CAD on a fresh install, use `model_part`.

## Solvers and validation

| Analysis | Engine | Implementation |
|---|---|---|
| Elastic stress and deflection | CalculiX 2.20 with quadratic tetrahedra (fTetWild) | `calculo/tetra.py`, `calculo/ccx.py` |
| Independent cross-check | Voxel finite-element solver | `calculo/solido.py` |
| Fracture and contact | Phase-field damage model with interlayer adhesion | `calculo/rotura.py`, `calculo/anclaje.py` |
| CAD and slicing | OpenSCAD and ElegooSlicer 1.5.3.5 with 383 printer profiles | `laminador/` |
| G-code inspection | Height map, bed contact, flow and temperature checks | `laminador/prueba.py` |

The [stored validation report](calculo/validacion.json) records **45 of 45 passing benchmarks** against analytical results, CalculiX and Akantu 5.0.7. During the build, `python3 calculo/comprobar.py` checks the solver fingerprint and recorded pass count. Recomputing the full suite requires the additional software and external fixtures used by [the validation runner](validacion/lanzar.sh).

Run the smaller test suites in the running containers with

```bash
docker compose exec gantry /opt/calculo/bin/python calculo/pruebas.py
docker compose exec laminador python3 prueba_casos.py
```

### Engineering limits

- Stress and fracture estimates assume static loads and solid geometry. The model omits fatigue, impact, thermal creep and general multi-body contact outside the dedicated strap-lock case.
- The optimizer scales the solid-part safety factor by estimated filled fraction. This approximation lacks calibration against destructive tests.
- G-code inspection cannot predict wet filament, warping, nozzle wear or bed leveling errors. A passing result is a software check. Safety-critical designs require physical testing.

## Build the public demo

The static site builds from a fresh clone using Node.js 22, the committed demo data and the existing trailer.

```bash
npm ci
npx vite build --config landing/vite.config.js landing
```

Re-recording the trailer is a separate workflow. The [trailer scripts](trailer/README.md) require local simulation and print jobs, model files, audio assets and rendering tools. Recording new narration also requires an ElevenLabs API key. None of these inputs are needed to build the static site.

## License

Gantry is distributed under the [MIT License](LICENSE). Third-party software, fonts and other assets retain their respective licenses.

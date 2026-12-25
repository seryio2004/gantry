# Gantry

**Break your parts before you print them.**

Gantry is a local-first 3D engineering workbench built for AI agents and makers. Given a part (or even a photo of a hand-drawn sketch), an agent can model it parametrically in OpenSCAD, run finite-element stress and fracture checks with CalculiX, compare slicing orientations and recipes across 383 factory printer profiles with ElegooSlicer, and audit the resulting G-code layer by layer before spending a single gram of filament.

- **Interactive demo & trailer:** [gantry.continuousdisintegration.com](https://gantry.continuousdisintegration.com)
- **Interfaces:** stateless HTTP MCP server (`/mcp`), zero-dependency CLI (`cli/gantry`), web 3D viewer, and HTTP API.
- **Privacy & safety:** 100% local via Docker Compose. The slicing container (`laminador`) runs on an internal Docker network with no exposed ports and no internet access. Gantry never sends print jobs to a physical printer automatically.

---

## Quick Start

Requires Docker with Compose. By default Gantry listens on `127.0.0.1:8094` and stores files in `./data`.

```bash
git clone https://github.com/seryio2004/gantry.git
cd gantry
docker compose up -d --build
```

The first build downloads ElegooSlicer and compiles the solver and web images. To customize the storage path, bind address, port, or CPU/RAM limits, copy `.env.example` to `.env` and adjust the variables.

---

## Connecting an AI Agent (MCP)

Point your MCP-compatible client at `http://127.0.0.1:8094/mcp`:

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

### MCP Tools (`22`)

| Group | Tools |
|---|---|
| **CAD & Library** | `list_parts`, `upload_part`, `inspect_faces`, `model_part` |
| **FEA, Fracture & Clearances** | `simulate_stress`, `simulate_tolerances`, `simulate_anchor`, `compare_parts`, `run_test`, `list_simulations`, `get_simulation` |
| **Studies & Validation** | `create_study`, `get_study`, `get_validation` |
| **Parametric Prototypes** | `create_prototype`, `compare_prototypes` |
| **Slicing & G-code Audit** | `list_printers`, `optimize_print`, `slice_part`, `check_gcode`, `get_print`, `list_prints` |

Backward-compatible aliases for earlier Spanish tool names remain active in `mcp.mjs`.

### Agent Skills

Gantry ships two agent skills (under `skills/` and `.claude/skills/`, also served directly over HTTP):

- **`gantry-print`** (`skills/gantry-print/SKILL.md` · `/gantry-print.md`): print orientation, walls vs. infill trade-offs, G-code failure recovery, and physical defect troubleshooting.
- **`gantry-sketch`** (`skills/gantry-sketch/SKILL.md` · `/gantry-sketch.md`): end-to-end workflow to turn a **photo of a hand-drawn sketch or prototype drawing** into a parametric OpenSCAD model, visually verify it against the sketch, run FEA stress/tolerance checks, optimize print settings, and audit the G-code before printing.

Full agent instructions are served at `/agents.md` (`AGENTES.md`).

---

## CLI Usage

`cli/gantry` is a standalone Python 3 script with zero external dependencies (set `GANTRY_URL` if running on another host/port):

```bash
./cli/gantry tool
./cli/gantry tool list_printers '{"buscar":"neptune 4"}'
./cli/gantry faces bracket.stl
./cli/gantry test bracket.stl --fijar 0,12,40 --carga 75,12,80 --fuerza 147 --hacia -z --material PLA
./cli/gantry slice bracket.stl --receta fuerte --arriba y
./cli/gantry optimize bracket.stl --objetivo resistencia
./cli/gantry model bracket.scad nervio=8
./cli/gantry validation
```

Local STL/OBJ paths passed to `cli/gantry` are uploaded automatically.

---

## Solvers & Validation (`45 / 45`)

| Analysis | Engine | Files |
|---|---|---|
| Elastic stress & deflection | **CalculiX 2.20** with quadratic tetrahedra (**fTetWild**) | `calculo/tetra.py`, `calculo/ccx.py` |
| Cross-check solver | Custom voxel FEA solver (flags discrepancies automatically) | `calculo/solido.py` |
| Fracture & contact | Custom phase-field damage solver (Miehe et al. 2015 + interlayer adhesion) | `calculo/rotura.py`, `calculo/anclaje.py` |
| Parametric CAD & slicing | **OpenSCAD** + **ElegooSlicer 1.5.3.5** (383 factory printer profiles) | `laminador/` |
| Virtual G-code audit | Height-map overhang, air extrusion, bed contact, flow & thermal checker | `laminador/prueba.py` |

- **Build-time validation lock:** `calculo/validacion.json` stores **45 / 45** passing benchmarks against analytical solutions (Timoshenko, Saint-Venant, Peterson, Roark, Tada), CalculiX 2.20, and **Akantu 5.0.7 (EPFL)**. `Dockerfile` runs `calculo/comprobar.py` during every build and fails if the solver code changes without re-passing validation (`validacion/lanzar.sh`).
- **Quick checks inside running containers:**
  ```bash
  docker compose exec gantry /opt/calculo/bin/python calculo/pruebas.py
  docker compose exec laminador python3 prueba_casos.py
  ```

---

## Engineering Limits

Gantry is built to compare designs and catch print failures early — not to certify safety-critical parts:

- **FEA & fracture:** assumes solid or infill-corrected geometry under static dry loads; does not model fatigue, impact, thermal creep, or general multi-body contact (except the dedicated strap-lock template).
- **Print optimization strength:** scales solid-part safety by estimated filled fraction; not calibrated against destructive physical tests.
- **G-code audit:** checks geometry, supports, overhangs, bed contact, volumetric flow, and temperatures; cannot detect wet filament, warping, worn nozzles, or an unlevel bed.

---

## Repository Structure

| Path | Role |
|---|---|
| `server.mjs` | HTTP server: web UI, REST API, thumbnails, and `/mcp` endpoint |
| `mcp.mjs`, `mcp-impresion.mjs` | Stateless JSON-RPC MCP server (`gantry`, 22 tools) |
| `simulaciones.mjs`, `estudios.mjs`, `impresion.mjs` | Job queues, multi-case PDF/CSV reports, and slicing coordinator |
| `calculo/` | Python FEA, phase-field fracture, clearances, figures, and validation lock |
| `laminador/` | Air-gapped Docker service running OpenSCAD, ElegooSlicer, and G-code audit |
| `skills/` | `gantry-print` and `gantry-sketch` agent skills |
| `cli/gantry` | Zero-dependency command-line client |
| `src/`, `index.html`, `impresion.html` | Three.js 3D viewer, assembly animations, and G-code layer inspector |
| `landing/` | Static retro-brutalist showcase deployed to `gantry.continuousdisintegration.com` |
| `trailer/` | Reproducible 1080p60 WebGL + ElevenLabs + procedural-audio trailer pipeline |

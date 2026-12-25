---
name: gantry-sketch
description: Turn a photo of a hand-drawn sketch, blueprint, or rough prototype drawing into a parametric OpenSCAD model, FEA-verified part, and audited G-code using the full Gantry MCP pipeline (model_part, inspect_faces, simulate_stress, compare_parts, simulate_tolerances, list_printers, optimize_print, slice_part, check_gcode). Use whenever the user sends a photo/image of a drawing or sketch of a part they want to design, test, and 3D-print.
---

# Gantry Sketch (`gantry-sketch`)

Turn a photo of a hand-drawn sketch or rough prototype drawing into a parametric, FEA-checked, sliced, and G-code-audited 3D part using the full `gantry` MCP pipeline.

## 1. Read the sketch before writing code

Extract every explicit detail from the photo and **ask only for missing critical constraints**:

1. **Geometry and dimensions:** length, width, height, wall thicknesses, bolt/shaft diameters, fillets, and chamfers. If dimensions are missing, look for a visual scale reference (ruler, coin, 5 mm graph paper) or ask only for the 2–3 primary dimensions.
2. **Function and environment:** what it holds or pushes against, where it mounts/rests, and whether it will see direct sun, a car interior, or > 50 °C.
3. **Printer and material:** if unspecified, check `list_printers` to confirm the profile (defaults to `Elegoo Neptune 4 Pro`, PLA).

## 2. Full `gantry` MCP pipeline

Run each phase in order and **verify every output visually and numerically** before moving on:

### Phase A — Model and verify against the photo
1. Write a clean parametric **OpenSCAD** model with all key dimensions as top-level variables (in mm, `$fn = 64`).
2. Call `model_part` (`nombre`, `codigo`).
3. **Mandatory visual self-check:** inspect the rendered image returned by `model_part`, compare it directly against the user's sketch (proportions, hole positions, ribs, cutouts), and confirm the mesh is watertight (`sólido cerrado`).
4. If anything deviates from the sketch, iterate cleanly using `model_part` with `partir_de` and `parametros` (or an updated `.scad`).

### Phase B — Run stress, fracture, and clearance checks
1. Call `inspect_faces` on the generated part to obtain `superficie` face points for supports and loads.
2. If the part carries a load, run `simulate_stress` (`pieza`, `fijar`, `cargas`, `material`, `capas`). To estimate peak failure load, add a run with `rotura: true` (or batch variants with `create_study`).
3. **Engineering iteration:** if safety factor is low or stress concentrates at a sharp corner, **fix geometry before adding infill** (add an inner fillet ≥ 2 mm, a rib, or more wall thickness via `model_part`) and benchmark v1 vs v2 with `compare_parts`.
4. If the sketch involves mating or moving parts, check collisions and clearances with `simulate_tolerances`.

### Phase C — Slice and audit the G-code
1. Follow `gantry-print` (`/gantry-print.md`) for orientation, walls, infill, and troubleshooting rules.
2. Call `optimize_print` with `pieza`, `impresora`, `materiales`, and (if load-bearing) `fijar`, `cargas`, and `seguridad_minima`. If orientation and recipe are already fixed, call `slice_part`.
3. Poll `get_print` until complete (or inspect an external file with `check_gcode`).
4. **Hard rule:** if the verdict is **`Fallaría`** (would fail — e.g., mid-air extrusion or unsupported overhang), do NOT deliver that G-code. Change orientation, enable supports (`ajustes.soportes`: `"si"` or `"arbol"`), or add a 45° chamfer in the model and slice again until the verdict is **`Lista`**.

In `slice_part`, pass `arriba`, `giro`, and `copias` at the top level. Support settings go inside `ajustes` (same for `optimize_print`). Use the library path returned by `upload_part` or `model_part`. Complete example for the sample shelf bracket with supports enabled:

```json
{
  "pieza": "_piezas/shelf-bracket-5fb0b750.stl",
  "arriba": "y",
  "giro": 0,
  "copias": 1,
  "receta": "fuerte",
  "ajustes": { "soportes": "si" }
}
```

To compare without supports, change only that nested field to `"ajustes": { "soportes": "no" }`. If the audit fails, treat the G-code as diagnostic output only.

## 3. What to deliver to the user

Give a concise, verifiable summary:
- **Local web links** to the part (`/?pieza=…`), FEA/study (`/?simulacion=…` or `/?estudio=…`), and print job (`/impresion.html?id=…`).
- **Model summary:** final dimensions, volume, and which dimensions were inferred or assumed from the sketch.
- **Mechanical result:** peak stress, deflection, safety factor, and an explicit note that it is an **estimate** (solid part corrected for infill, excluding fatigue and impact).
- **Verified print:** chosen orientation, print time, grams, cost, G-code audit verdict, and `.gcode` download link.

Never send print jobs directly to a physical printer: downloading and printing is always a human decision.

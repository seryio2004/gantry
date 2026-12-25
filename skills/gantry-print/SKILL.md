---
name: gantry-print
description: Decide how to 3D-print a part, turn a photo of a sketch/prototype into a printable part, and fix print defects using the Gantry MCP tools (model_part, simulate_stress, optimize_print, slice_part, check_gcode). Use when preparing an STL/OBJ, designing from a sketch photo, optimizing orientation, walls, infill, supports, material, cost, time, or strength, or troubleshooting defects.
---

# Gantry Print (`gantry-print`)

The slicer, FEA solvers, and G-code inspector are exposed as tools on the `gantry` MCP server. Call them instead of guessing from memory — every recommendation below can be verified in seconds.

## Before slicing

Clarify three things, and only ask for what you cannot infer:

1. **Purpose.** Decorative, mating/clearance fit, or load-bearing. This drives almost every other setting.
2. **Load and mounting**, if load-bearing. Kilograms are fine (`1 kg ≈ 10 N`).
3. **Environment.** Sunlight, inside a car, or temperatures above 50 °C rule out PLA.

## Workflow

1. **Part (or sketch photo).** Use `list_parts` if it already exists, `upload_part` for an STL/OBJ file, or `model_part` to generate it in OpenSCAD. If the user sends a photo of a hand-drawn sketch, also follow `gantry-sketch` (`/gantry-sketch.md`): extract dimensions, put key parameters at the top of the `.scad` file, compare the rendered preview against the photo, and iterate before running simulations.
2. **Load-bearing parts:** call `inspect_faces`, then `optimize_print` with `fijar`, `cargas`, and `seguridad_minima`. **Non-structural parts:** call `optimize_print` with `objetivo`.
3. **If no candidate passes**, improve geometry before increasing infill. Inspect peak stress with `simulate_stress`, add thickness, a rib, or an inner fillet, and return to step 2.
4. **If it mates with another part**, run `simulate_tolerances` on the assembly.
5. **Read the G-code audit.** Never deliver a file whose verdict is `Fallaría` (would fail) — fix it using the table below and slice again.
6. **Report** the web link, print time, grams, cost, why that orientation was chosen, and any warnings. State explicitly that mechanical strength is an estimate.

Never send jobs directly to a physical printer: downloading and printing is always a human decision.

## What affects the outcome most, in order

1. **Orientation.** Interlayer strength is roughly half of in-plane strength. Load should run along the layers, not pull them apart. Print a hook lying flat on its side.
2. **Geometry.** An inner fillet on a sharp corner lowers peak stress more than any slicer setting.
3. **Walls (perimeters).** Going from 3 to 6 walls adds more bending strength than raising infill from 15% to 50%, because outer skins carry bending loads.
4. **Material.** PETG is less stiff than PLA and yields more before snapping. ABS and ASA handle heat better, but warp without an enclosure.
5. **Infill.** Beyond 40%, extra infill mostly adds print time and filament cost.

## `slice_part` arguments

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

To compare without supports, change only that nested field to `"ajustes": { "soportes": "no" }`. If the audit returns `Fallaría`, treat the G-code as diagnostic output only.

## G-code audit warnings

| Warning | What to do, in order |
|---|---|
| Mid-air extrusion (`Zona en el aire`) | Try another orientation first, then enable `ajustes.soportes` with `"si"` or `"arbol"` on visible surfaces |
| Overhang (`Voladizo`) | Supported on both ends is a bridge and usually prints up to ~20 mm; cantilevered overhangs need supports or a 45° chamfer in the model |
| Low bed contact / tipping (`Poco agarre o vuelco`) | Set `ajustes.borde: 5`; lay the part down; widen the base |
| Excessive flow (`Caudal excesivo`) | Set `ajustes.velocidad: 80` or use a thinner layer height |
| Very short layer time (`Capa que dura poco`) | Set `copias: 2` or lower print speed |
| Cold bed (`Cama fría`) | Set `ajustes.cama`: PLA 60, PETG 70–80, ABS/ASA 90–100 |
| Does not fit bed (`No cabe`) | Rotate 45° with `giro`, or split the part and fasten with screws |

## Defects on already-printed parts

Ask for a photo or description, the filament material, and the print settings. Change **one variable at a time** and verify on a small test piece.

| Defect | Most likely cause | First test |
|---|---|---|
| Stringing | Wet filament or nozzle too hot | Dry filament; `ajustes.temperatura` −10 |
| Layer delamination | Cold ambient air, draft, or too much cooling | `ajustes.temperatura` +10; shield or enclose printer |
| Warped corners | Thermal contraction while cooling | `ajustes.borde: 8`; clean build plate with IPA |
| Intermittent under-extrusion | Flow too high or partial nozzle clog | `ajustes.velocidad: 70`; clean nozzle |
| First layer not sticking | Z-offset / nozzle height | Re-level bed before tweaking slicer settings |
| Elephant's foot (wide base) | Nozzle too close to the bed | Raise Z-offset slightly |
| Parts do not fit | Model clearance ignores printer expansion | 0.2 mm per side for sliding fit, 0.1 mm for snug fit; `simulate_tolerances` |
| Clean flat break | Interlayer fracture | Change orientation using `optimize_print` with the real load |
| Break at a corner | Stress concentration | Add a fillet radius ≥ 2 mm |
| Ringing / ghosting near edges | Frame vibration | `ajustes.velocidad: 70`; tension belts |

## Scope and limits

The G-code check inspects geometry, volumetric flow, and temperatures. It cannot detect wet filament, warping, a poorly leveled bed, or a worn nozzle. Mechanical simulation assumes a solid part and scales for infill — use it to compare options, not to certify safety-critical hardware. If a failure could injure someone, state that clearly and recommend destructive testing beyond the expected load.

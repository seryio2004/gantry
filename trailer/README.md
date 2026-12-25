# Gantry Trailer

64.5 s, 1080p, 60 fps trailer produced for `@adrian_dev`'s contest. Renders to `salida/gantry-trailer.mp4`, with the lightweight web copy exported to `../landing/public/gantry-trailer-720p.mp4`.

Every figure, fracture simulation, stress field, and G-code toolpath shown in the video comes from Gantry's own solvers (`src/origen.json` lists the source jobs). Fracture loads and the `×5.1` strength multiplier are estimates and are labeled as such on screen.

| File | Purpose |
|---|---|
| `src/pelicula.js` | Timeline and frame renderer: `pintar(t)` draws any timestamp deterministically |
| `src/tinta.js` | Visual style: flat ink fills, hatching, and outlines |
| `src/tiempos.json`, `src/guion.json` | Scene cues and voiceover script |
| `scripts/musica.py` | Procedural soundtrack and SFX — the printing melody is synthesized from actual stepper feed rates in the G-code |

```bash
npx vite --config vite.config.js .                                   # preview live at http://127.0.0.1:5199 (?t=28.7 jumps to timestamp)
python3 scripts/datos.py                                             # regenerate public/datos from local jobs
ELEVENLABS_API_KEY=… node scripts/voz.mjs graba [N|A]                # re-record voices (uses API credits; single take per voice)
node scripts/voz.mjs                                                 # re-slice existing takes from salida/tomas
uv run --no-project --with numpy,scipy,pyloudnorm python scripts/musica.py
PLAYWRIGHT=/path/to/playwright-core sh scripts/pelicula.sh           # ~15 min on CPU, ~1.5 min on GPU
```

- Fonts: Archivo and JetBrains Mono (OFL). Voices: David Martin and Fiona via ElevenLabs.
- Jobs tagged `dev` in `src/origen.json` were computed on a local staging instance; `public/datos` holds the captured data used for the render.

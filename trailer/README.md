# Tráiler de Gantry

64,5 s, 1080p, 60 fps, para el reto de @adrian_dev. Sale en `salida/gantry-trailer.mp4`, y la copia ligera de la web en `../landing/public/gantry-trailer-720p.mp4`.

Los números, las roturas, las tensiones y el G-code que se ven son resultados del propio visor (`src/origen.json` dice cuáles). Las roturas y el «×5,1» son estimaciones, y así están rotuladas.

| Archivo | Qué es |
|---|---|
| `src/pelicula.js` | La película: `pintar(t)` dibuja cualquier instante |
| `src/tinta.js` | Aspecto: tonos planos, tramado y contorno |
| `src/tiempos.json`, `src/guion.json` | Montaje y texto |
| `scripts/musica.py` | Música y efectos sintetizados. En la parte de impresión, la melodía son las velocidades de los motores en el G-code |

```bash
npx vite --config vite.config.js .                                   # abre http://127.0.0.1:5199 para verla en directo; ?t=28.7 para un instante
python3 scripts/datos.py                                             # solo para rehacer public/datos
ELEVENLABS_API_KEY=… node scripts/voz.mjs graba [N|A]                # solo para cambiar la voz; gasta créditos. Una toma por voz
node scripts/voz.mjs                                                 # vuelve a recortar las tomas de salida/tomas
uv run --no-project --with numpy,scipy,pyloudnorm python scripts/musica.py
PLAYWRIGHT=/ruta/a/playwright-core sh scripts/pelicula.sh            # unos 15 min por CPU
```

- Letra: Archivo y JetBrains Mono (OFL). Voces: David Martin y Fiona, de ElevenLabs.
- Los resultados que cita `origen.json` como `dev` se calcularon en un visor de pruebas; `public/datos` guarda la copia usada.

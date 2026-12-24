# Visor 3D para agentes

Taller 3D local: modelar con código, ensayar, elegir cómo imprimir, laminar y probar el G-code. Ensayos de resistencia, rotura y holguras sobre cualquier STL u OBJ, y la biblioteca de piezas de `/srv/storage/3d`. Todo es local: LAN, Tailscale y `127.0.0.1:8094`.

## Tres formas de usarlo

1. **MCP** (recomendada): `{WEB}/mcp`, HTTP sin sesión ni clave. En este servidor, `http://127.0.0.1:8094/mcp`.
2. **Terminal:** `visor3d --help`. Acepta archivos de este equipo y los sube solo.
3. **HTTP:** ver abajo.

## Un ensayo de principio a fin

1. Consigue la ruta: `listar_piezas`, o sube tu archivo con `subir_pieza` (o `curl -T soporte.stl {WEB}/api/piezas/soporte.stl`).
2. Mira sus caras con `ver_caras`: da un punto de cada una.
3. Lanza `simular_esfuerzo` con lo que está sujeto (`fijar`) y lo que empuja (`cargas`):

```json
{"pieza": "_piezas/soporte-1a2b3c4d.stl",
 "fijar": [{"superficie": {"punto": [0, 12, 5]}}],
 "cargas": [{"zona": {"superficie": {"punto": [40, 0, 8]}}, "fuerza": 50, "direccion": "-z"}],
 "material": "PETG", "rotura": false}
```

4. Si la respuesta dice que sigue en marcha, llama a `ver_simulacion` con el id hasta que acabe.
5. Da a la persona el enlace, el resultado y los avisos.

Para varias versiones o diseños, `comparar_piezas`: las zonas se marcan solo en la primera. Para varias fuerzas o materiales, `crear_estudio`. Los dos acaban en un informe con PDF y CSV.

## Modelar e imprimir

1. `modelar_pieza`: código de OpenSCAD → STL comprobado, con su código guardado. Para cambiar medidas: `partir_de` y `parametros`.
2. `optimizar_impresion`: lamina todas las posturas, recetas y materiales, las prueba y elige. Con `fijar`, `cargas` y `seguridad_minima` descarta lo que no aguante.
3. `laminar`: si ya sabes cómo la quieres. Usa ElegooSlicer con el perfil del fabricante; hay casi 400 impresoras (`listar_impresoras`). Por defecto, Neptune 4 Pro.
4. `probar_gcode`: prueba un G-code que ya existe.
5. Si tarda, `ver_impresion` con el id.

Antes de recomendar ajustes o arreglar una impresión que salió mal, lee {WEB}/imprimir-mejor.md. Con el veredicto «Fallaría» no entregues el G-code. Nada de esto manda trabajos a la impresora.

## Reglas

- Milímetros, newtons y MPa. 10 N son casi 1 kg.
- `superficie` coge la cara entera que contiene el punto. Es mejor que `esfera`: una zona muy pequeña cede antes que la pieza.
- `capas` es el eje en el que se apilan al imprimir. Cambia mucho el resultado.
- Lee `avisos`. Si dicen que los dos motores no coinciden, no uses la rotura de esa pieza.
- Es una estimación con la pieza maciza, sin fatiga, golpes ni calor. No la presentes como una prueba física.
- No borres ensayos ni piezas que no hayas creado tú.

## Qué calcula cada cosa

Tensiones: CalculiX. Rotura y contacto: motor propio, probado contra CalculiX, Akantu y soluciones publicadas. Resultados en `{WEB}/?validacion` y con `ver_validacion`.

## HTTP

| Petición | Qué hace |
|---|---|
| `GET /api/catalogo` | Proyectos, versiones y piezas |
| `PUT /api/piezas/<nombre>.stl` | Sube el archivo del cuerpo; devuelve `ruta` |
| `GET /api/caras?pieza=<ruta>` | Caras con un punto de cada una |
| `POST /api/simulaciones` | Lanza un ensayo: `{"tipo": "esfuerzo", …}` con los campos de arriba. Con `?esperar=1` contesta al terminar |
| `GET /api/simulaciones/<id>` | Estado y resultado; `/imagen.png`, su imagen |
| `POST /api/estudios` | `{"nombre", "casos": […]}`; `GET /api/estudios/<id>/informe.pdf` y `/resumen.csv` |
| `POST /api/modelar` | `{"nombre", "codigo", "parametros"}` → STL |
| `POST /api/impresiones` | `{"tipo": "laminar" \| "optimizar" \| "probar", …}` con los campos de las herramientas |
| `GET /api/impresiones/<id>` | Estado y resultado; `/pieza.gcode`, el archivo |
| `GET /api/impresoras?buscar=` | Impresoras con perfil |
| `GET /api/validacion` | Pruebas de los motores |

Los `POST` van con `Content-Type: application/json`.

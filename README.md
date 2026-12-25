# Gantry

Taller 3D local para personas y agentes de IA: modelar en OpenSCAD, calcular tensiones y rotura con CalculiX, comparar laminados oficiales con ElegooSlicer (383 impresoras) y auditar el G-code capa a capa antes de imprimir.

- LAN: http://192.168.1.100:8094
- Tailscale: http://100.101.31.91:8094

La carpeta se monta en solo lectura y se relee en cada visita: lo nuevo aparece sin reiniciar. Los nombres, estados, notas y la versión actual salen del `proyecto.json` de cada proyecto; las reglas están en `/srv/storage/3d/LEEME.md`.

| Archivo | Qué hace |
|---|---|
| `server.mjs` | HTTP: catálogo, archivos y miniaturas |
| `catalogo.mjs` | Carpetas → proyectos, versiones y piezas; medidas, tiempos y gramos |
| `malla.mjs` | Lee STL/OBJ y dibuja las miniaturas sin GPU |
| `simulaciones.mjs` | Cola de ensayos: lanza el motor de uno en uno y guarda cada resultado |
| `mcp.mjs` | Las mismas herramientas para agentes, en `/mcp` |
| `calculo/` | Motor en Python: `esfuerzo.py` (elementos finitos), `anclaje.py` (seguro montado con la correa) y `tolerancias.py` (holguras); `solido.py` es la malla común. `pruebas.py` lo compara con casos de solución exacta |
| `src/montaje.js`, `src/taller.js` | Animaciones, elección de zonas y resultados sobre la pieza |
| `src/biblioteca.js` | Biblioteca, búsqueda, documentos y navegación |
| `src/main.js` | Visor y edición (viene de STL Lab) |

Enlaces directos: `/?proyecto=<carpeta>&version=<v5.3/C>`, `/?pieza=<ruta dentro de 3d>`, `/?montaje=<versión>&anim=<id>` y `/?simulacion=<id>`.

## Ensayos

Los resultados se guardan en `/srv/storage/3d/_simulaciones/<id>/`. Es lo único que el servicio puede escribir.

- **Agentes:** guía en `AGENTES.md` (servida en `/agents.md` y `/agentes.md`). Servidor MCP `gantry` en `/mcp` (22 herramientas en inglés con alias de compatibilidad), CLI `cli/gantry` y API HTTP. En local, `127.0.0.1:8094`.
- **Plantilla: seguro montado en el bajo (`anclaje`).** Lo único que no es genérico, junto con el banco y los prototipos. `calculo/anclaje.py`. Botón rígido con contacto real, correa que dobla en el borde del seguro y tirón por los cuatro lados. Las medidas de botones y correas están en `calculo/anclajes.json`, con lo que es dato y lo que es estimación.
- **Banco de pruebas:** `/?banco=<carpetas separadas por comas>`. Sube la fuerza hasta el límite de cada seguro (`rampa: true`) y lo guarda en `rampa.bin` para recorrerlo sin recalcular. `src/banco.js`.
- **Prototipos:** `calculo/generador.py` crea la pieza a partir de `calculo/parametros.json`; `prototipo.py` también admite STL propios. Viven en `/srv/storage/3d/_prototipos/`. Con las medidas de serie da la v5.3 C.
- **Rotura (`rotura: true`):** `calculo/rotura.py`, campo de fase con criterio de resistencia (Miehe, Schänzel y Ulmer, 2015) y adhesión entre capas aparte (idea de Lampron et al., 2023, con PLA impreso). La tenacidad está calibrada con la placa con grieta de borde. Contrastado con Akantu 5 (EPFL, LGPL) en una placa con muesca y agujero: mismo recorrido y 217 frente a 241 N/mm. Vale para `esfuerzo` y `anclaje`. Límites: rotura en seco, pieza maciza, sin impacto ni fatiga; con paredes de menos de dos elementos solo orienta.
- **Piezas propias:** se suben a `/srv/storage/3d/_piezas/` al calcularlas.
- **API:** `POST /api/simulaciones?esperar=1` con `{"version": "bassdojo-seguro-correa/v5.3/C", "ensayo": "tiron-abertura"}` lanza uno preparado. `GET /api/simulaciones/<id>` da el resultado e `/imagen.png` su imagen.
- **Comprobación rápida:** `docker exec visor-3d /opt/calculo/bin/python calculo/pruebas.py`

Qué no tiene en cuenta: relleno parcial, golpes, fatiga, calor ni contacto entre piezas al cargarlas (salvo en el seguro de correa). La tensión descarta el pico pegado a las zonas sujetas. Las holguras se miden en horizontal.

    docker compose up -d --build

## Estudios e informes

- Un **estudio** (`estudios.mjs`) agrupa varios ensayos lanzados juntos. Al terminar el último, `calculo/informe.py` genera `cuerpo.html`, `informe.pdf`, `resumen.csv`, `curvas.csv` y `fig/` en `_simulaciones/estudios/<id>/`.
- Las figuras están en `calculo/figuras.py`: PyVista/VTK sin pantalla para las piezas y matplotlib para ejes, cotas y curvas. El PDF sale con WeasyPrint del mismo HTML.
- Los ensayos guardan `*.npz` con la superficie y la malla interior. Los anteriores a los informes no lo tienen: al pedir su informe se recalculan en su sitio.
- `propiedades` en una petición sustituye valores de `materiales.json` por otros medidos (`modulo`, `resistencia`, `entre_capas`, `tenacidad`).
- La seguridad de un ensayo de tensiones incluye la presión media en las zonas sujeta y cargada (`seguridad_apoyo`): sin eso, una sujeción muy pequeña parecía aguantar mucho más de lo real.
- Web: `?ensayos` (lista) y `?estudio=<id>`. API: `/api/estudios`. MCP: `crear_estudio` y `ver_estudio`.

## Visor (diciembre de 2026)

- `src/camara.js`: cámara sin topes y cubo de orientación. `src/vista.js`: sólido, aristas, rayos X, malla, corte y ocultar el entorno; actúa sobre lo marcado con `userData.pieza` y `userData.entorno`.
- `src/caras.js` y `superficie()` de `calculo/esfuerzo.py` reconocen las caras con el mismo criterio. Si cambia uno, hay que cambiar el otro.
- Las pestañas del panel se definen en `TAREAS` (`src/main.js`); cada bloque de `index.html` dice dónde sale con `data-en="panel:pestaña"`.
- Zona nueva para los ensayos: `{"superficie": {"punto": [x, y, z]}}`, la cara entera que contiene ese punto.

## Motores y validación

| Cálculo | Motor | Archivo |
|---|---|---|
| Tensiones | CalculiX 2.20 con tetraedros cuadráticos (malla de fTetWild) | `calculo/tetra.py`, `calculo/ccx.py` |
| Contraste de cada ensayo | Motor propio con cubos; avisa si no coinciden | `calculo/solido.py` |
| Rotura y contacto | Motor propio | `calculo/rotura.py`, `calculo/anclaje.py` |

- **Regla:** un motor propio tiene que pasar pruebas contra otros. `validacion/lanzar.sh` pasa la batería (unos 25 minutos) y escribe `calculo/validacion.json`, que se ve en `/?validacion`.
- **Candado:** `docker compose build` falla si el motor ha cambiado sin pasar la batería o si alguna prueba no se supera (`calculo/comprobar.py`). Los límites (`TOPE` en `validacion/validar.py`) no se aflojan para que algo pase.
- Referencias: fórmulas publicadas (Timoshenko, Saint-Venant, Peterson, Roark, Tada), CalculiX y Akantu. Las curvas de Akantu están en `validacion/akantu/`; `lanzar.sh akantu` las recalcula.
- El motor propio no da tensiones: en esquinas vivas se queda corto. Solo se usa si CalculiX no puede con una pieza, y el resultado lo dice.
- Las mallas se guardan en `_simulaciones/_mallas/` (como mucho 150); se pueden borrar.

## Para cualquier pieza

- `materiales.json`: `capas: false` si no se imprime por capas; `fragil: false` si no tiene sentido romperlo en seco (metales).
- `capas`: eje de apilado (`x`, `y`, `z`). `referencia`: pieza en la que se marcaron las zonas; se llevan a otra por posición relativa. Así compara «Probar lo mismo en otras piezas» y `comparar_piezas`.

## Modelar, laminar y probar

`impresion.mjs` lleva la cola y da la cara; el trabajo lo hace `laminador/`, un contenedor aparte sin puertos ni internet, con ElegooSlicer oficial (versión y huella fijadas en su `Dockerfile`) y OpenSCAD.

| Archivo | Qué hace |
|---|---|
| `laminador/perfiles.py` | Lee los perfiles de fábrica y resuelve su herencia |
| `laminador/laminar.py` | Recetas, posturas y llamada al laminador |
| `laminador/prueba.py` | Recorre el G-code: zonas en el aire, voladizos, agarre, caudal, temperaturas. `prueba_casos.py` lo comprueba con casos de respuesta conocida |
| `laminador/modelar.py` | OpenSCAD → STL comprobado, con su `.scad` al lado en `_piezas/` |
| `mcp-impresion.mjs` | Herramientas de agentes |
| `impresion.html`, `src/impresion.js`, `src/gcode3d.js` | Página «Imprimir» y dibujo del G-code |
| `skills/gantry-print/` | Skill `gantry-print` para elegir ajustes y arreglar defectos; copia en `.claude/skills/gantry-print/` y en `/gantry-print.md` |
| `skills/gantry-sketch/` | Skill `gantry-sketch` para pasar de la foto de un dibujo/boceto al modelo OpenSCAD ensayado, laminado y auditado con todo el MCP; copia en `.claude/skills/gantry-sketch/` y en `/gantry-sketch.md` |

- Los trabajos se guardan en `/srv/storage/3d/_impresiones/<id>/`.
- **Placa:** sin `curr_bed_type`, el laminador supone una «Cool Plate» y deja la cama del PLA a 35 °C. `laminar.py` elige la placa caliente del perfil.
- **Optimizar:** con carga ensaya cada dirección de capas con el motor de esfuerzos y multiplica la seguridad por la parte de la pieza que queda rellena. Esa corrección no está contrastada con piezas rotas.
- **Otro laminador:** cambia `VERSION` y la huella en `laminador/Dockerfile`. OrcaSlicer usa los mismos argumentos.
- Comprobar: `docker exec visor-3d-laminador python3 prueba_casos.py`
- El tráiler está en `trailer/`.

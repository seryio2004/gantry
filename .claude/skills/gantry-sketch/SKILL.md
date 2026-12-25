---
name: gantry-sketch
description: Turn a photo of a hand-drawn sketch, blueprint, or rough prototype drawing into a parametric OpenSCAD model, FEA-verified part, and audited G-code using the full Gantry MCP pipeline (model_part, inspect_faces, simulate_stress, compare_parts, simulate_tolerances, list_printers, optimize_print, slice_part, check_gcode). Use whenever the user sends a photo/image of a drawing or sketch of a part they want to design, test, and 3D-print.
---

# Gantry Sketch (`gantry-sketch`)

Convierte la foto de un dibujo a mano o boceto de un prototipo en una pieza paramétrica ensayada, laminada y auditada usando todo el servidor MCP `gantry`.

## 1. Leer el dibujo antes de escribir código

Extrae de la foto todo lo que sea explícito y **pregunta solo por lo crítico que falte**:

1. **Geometría y cotas:** largo, ancho, alto, espesores, diámetros de tornillos o ejes, radios y chaflanes. Si el dibujo no trae medidas, busca una referencia visible (regla, moneda, cuaderno cuadriculado de 5 mm) o pide solo las 2–3 cotas principales.
2. **Función y entorno:** qué sujeta o empuja, dónde va atornillada/apoyada y si estará al sol, en coche o a más de 50 °C.
3. **Impresora y material:** si no los indica, usa `list_printers` para confirmar el perfil (por defecto `Elegoo Neptune 4 Pro`, PLA).

## 2. Recorrido completo por el MCP `gantry`

Ejecuta las fases en orden y **comprueba visualmente y con números cada salida** antes de pasar a la siguiente:

### Fase A — Modelar y contrastar con la foto
1. Escribe el modelo paramétrico en **OpenSCAD** con todas las medidas clave como variables arriba del archivo (en mm, `$fn = 64`).
2. Llama a `model_part` (`nombre`, `codigo`).
3. **Autocomprobación visual obligatoria:** mira la imagen que devuelve `model_part` y compárala con la foto del usuario (proporciones, orientación de taladros, nervios, huecos) y verifica que devuelve `sólido cerrado`.
4. Si algo no coincide con el boceto, ajusta sin reescribir usando `model_part` con `partir_de` y `parametros` (o corrigiendo el `.scad`).

### Fase B — Ensayar esfuerzos, rotura y holguras
1. Llama a `inspect_faces` sobre la pieza generada para obtener los puntos de cara (`superficie`) de sujeción y carga.
2. Si la pieza soporta carga, lanza `simulate_stress` (`pieza`, `fijar`, `cargas`, `material`, `capas`). Si hay que saber el límite estimado de fallo, añade un caso con `rotura: true` (o agrupa variantes con `create_study`).
3. **Iteración de ingeniería:** si el margen de seguridad es insuficiente o la tensión se concentra en una esquina viva, **mejora la geometría antes que el relleno** (añade radio interior ≥ 2 mm, nervio o mayor espesor con `model_part`) y compara v1 frente a v2 con `compare_parts`.
4. Si el boceto incluye varias piezas que encajan o se mueven, comprueba colisiones y rozamientos con `simulate_tolerances`.

### Fase C — Elegir cómo imprimir y auditar el G-code
1. Consulta la skill `gantry-print` (`/gantry-print.md`) para criterios de postura, paredes y defectos.
2. Llama a `optimize_print` pasando `pieza`, `impresora`, `materiales` y —si hay carga— `fijar`, `cargas` y `seguridad_minima`. Si ya conoces postura y receta exacta, usa `slice_part`.
3. Espera el resultado con `get_print` (o audita un archivo externo con `check_gcode`).
4. **Regla dura:** si el veredicto es **«Fallaría»** (p. ej. plástico en el aire o voladizo sin apoyo), NO entregues ese G-code. Corrige orientación, añade soportes (`ajustes.soportes` con valor `"si"` o `"arbol"`) o añade un chaflán de 45° en el modelo y vuelve a laminar hasta obtener **«Lista»**.

En `slice_part`, pasa `arriba`, `giro` y `copias` en la raíz. Los soportes van dentro de `ajustes`, también en `optimize_print`. Usa la ruta que devuelva `upload_part` o `model_part`. Estos son los argumentos completos de `slice_part` para la escuadra del ejemplo con apoyos.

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

Para comparar sin apoyos, cambia solo ese campo a `"ajustes": { "soportes": "no" }`. Si falla, usa el G-code únicamente para el diagnóstico.

## 3. Qué entregar al usuario

Presenta un resumen conciso y verificable:
- **Enlaces locales** de la pieza (`/?pieza=…`), del ensayo (`/?simulacion=…` o `/?estudio=…`) y de la impresión (`/impresion.html?id=…`).
- **Resumen del modelo:** medidas finales, volumen y qué medidas se dedujeron o asumieron del boceto.
- **Resultado mecánico:** tensión, desplazamiento, margen y aviso explícito de que es una **estimación** (pieza maciza corregida por relleno, sin fatiga ni impacto).
- **Impresión verificada:** postura elegida, tiempo, gramos, coste, veredicto de la auditoría de G-code y enlace al `.gcode`.

No envíes nunca trabajos directamente a la impresora: descargar e imprimir lo decide la persona.

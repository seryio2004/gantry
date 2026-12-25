---
name: gantry-print
description: Decide how to 3D-print a part, turn a photo of a sketch/prototype into a printable part, and fix print defects using the Gantry MCP tools (model_part, simulate_stress, optimize_print, slice_part, check_gcode). Use when preparing an STL/OBJ, designing from a sketch photo, optimizing orientation, walls, infill, supports, material, cost, time, or strength, or troubleshooting defects.
---

# Gantry Print (`gantry-print`)

El laminador, los ensayos y la prueba del G-code son herramientas del servidor MCP `gantry`. Úsalas en lugar de aconsejar de memoria: cada consejo de aquí se puede comprobar en segundos.

## Antes de laminar

Averigua tres cosas, y pregunta solo por la que no puedas deducir:

1. **Para qué es.** Decorativa, que encaje con otra, o que soporte carga. Decide casi todo lo demás.
2. **Qué fuerza aguanta y por dónde se sujeta**, si soporta carga. En kilos vale: 1 kg son unos 10 N.
3. **Dónde va a estar.** Sol, coche o más de 50 °C descartan el PLA.

## El camino

1. **Pieza (o foto de un dibujo).** `list_parts` si ya existe, `upload_part` si es un archivo, `model_part` si hay que crearla. Si el usuario manda una foto de un boceto a mano, sigue también la skill `gantry-sketch` (`/gantry-sketch.md`): extrae cotas, modela con variables arriba en OpenSCAD, comprueba la imagen devuelta frente al dibujo y itera antes de ensayar.
2. **Con carga:** `inspect_faces`, y después `optimize_print` con `fijar`, `cargas` y `seguridad_minima`. **Sin carga:** `optimize_print` solo con `objetivo`.
3. **Si ninguna opción cumple,** cambia la geometría antes que el relleno. Mira la zona más cargada con `simulate_stress` y añade ahí grosor, un nervio o un radio. Vuelve al paso 2.
4. **Si encaja con otra pieza,** `simulate_tolerances` con el montaje.
5. **Lee la prueba del G-code.** Con «Fallaría» no entregues el archivo: arréglalo con la tabla de abajo y lamina otra vez.
6. **Entrega** el enlace, el tiempo, los gramos, el coste, por qué esa postura y los avisos. Di que la resistencia es una estimación.

No mandes nada a la impresora: descargar e imprimir lo decide la persona.

## Lo que más cambia el resultado, por orden

1. **La postura.** Entre capas aguanta casi la mitad que dentro de una capa. La fuerza tiene que ir a lo largo de las capas, no separándolas. Un gancho se imprime tumbado.
2. **La forma.** Un radio en una esquina interior reduce la tensión más que cualquier ajuste del laminador.
3. **Las paredes.** De 3 a 6 paredes refuerza más que subir el relleno del 15 al 50 %, porque al doblarse trabaja la parte de fuera.
4. **El material.** El PETG es menos rígido que el PLA y cede antes de partir. ABS y ASA aguantan más calor, pero se alabean sin cámara cerrada.
5. **El relleno.** Pasado el 40 % suma sobre todo tiempo y plástico.

## Argumentos de `slice_part`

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

## Avisos de la prueba

| Aviso | Qué hacer, en este orden |
|---|---|
| Zona en el aire | Prueba otra postura y luego activa `ajustes.soportes` con `"si"` o `"arbol"` si afecta a una cara visible |
| Voladizo | Si está sujeto por los dos lados es un puente y hasta unos 20 mm suele salir. Si cuelga, soportes o un chaflán de 45° en el modelo |
| Poco agarre o vuelco | `ajustes.borde: 5`; tumbarla; ensanchar la base |
| Caudal excesivo | `ajustes.velocidad: 80`, o una capa más fina |
| Capa que dura poco | `copias: 2`, o bajar la velocidad |
| Cama fría | Fija `ajustes.cama`: PLA 60, PETG 70–80, ABS y ASA 90–100 |
| No cabe | Girar 45° con `giro`; partirla y unirla con tornillos |

## Defectos en piezas ya impresas

Pide una foto o una descripción, el material y los ajustes. Cambia **una cosa cada vez**, y prueba con una pieza pequeña.

| Defecto | Causa más probable | Primera prueba |
|---|---|---|
| Hilos entre partes | Filamento húmedo o boquilla muy caliente | Secar el filamento; `ajustes.temperatura` −10 |
| Capas que se separan | Frío, corriente de aire o demasiado ventilador | `ajustes.temperatura` +10; tapar la impresora |
| Esquinas levantadas | Se contrae al enfriar | `ajustes.borde: 8`; limpiar la cama con alcohol |
| Falta material a rachas | Caudal alto o boquilla sucia | `ajustes.velocidad: 70`; limpiar la boquilla |
| Primera capa que no pega | Altura de boquilla | Volver a nivelar antes de tocar el laminador |
| Base más ancha que el resto | Boquilla muy cerca de la cama | Subirla un poco |
| No encaja | La holgura del modelo no cuenta con la impresora | 0,2 mm por lado para deslizar, 0,1 para apretar; `simulate_tolerances` |
| Se rompe limpia y plana | Partió entre capas | Otra postura, con `optimize_print` y la carga real |
| Se rompe en una esquina | Tensión concentrada | Radio de 2 mm o más |
| Anillos cerca de los bordes | Vibración | `ajustes.velocidad: 70`; tensar las correas |

## Hasta dónde llega

La prueba comprueba geometría, caudal y temperaturas. No ve alabeo, humedad, una cama mal nivelada ni una boquilla gastada. El ensayo supone la pieza maciza y corrige después por el plástico que lleva: sirve para elegir entre opciones, no para certificar. Si un fallo puede hacer daño a alguien, dilo y recomienda probar una pieza real con más carga de la prevista.

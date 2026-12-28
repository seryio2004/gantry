const $ = id => document.getElementById(id);
const examples = {
  simulate_dynamics: ['Dinámica · caída sobre una mesa', 'Posición y tamaño en mm, masa en gramos. Cada fotograma devuelve XYZ y un cuaternión.', {
    seconds:0.5,bodies:[{id:'floor',size:[200,200,10],center:[0,0,-5],mass_g:0},{id:'box',size:[20,20,20],center:[0,0,50],mass_g:100,friction:0.5}]}],
  simulate_fatigue: ['Fatiga · ciclos acumulados','Introduce el ID de un ensayo. Para obtener daño acumulado añade una curva S-N calibrada y su fuente.',{ simulation_id:'',ratio:0,blocks:[{cycles:1000},{cycles:9000}]}],
  simulate_infill: ['Relleno · flexión de una sección','Usa las coordenadas de la cama de tu G-code. Selecciona una sola franja continua. Ajusta el módulo y el factor transversal.',{print_id:'',axis:'x',span_mm:[85,135],strip_mm:[94,100],force_n:1,modulus_mpa:3000,transverse_ratio:0.5}],
  optimize_geometry: ['Geometría · buscar variantes','Genera piezas y ensayos nuevos. Cambia la ruta, variable, caras y cargas. Consulta el ID devuelto en Resultados.',{part:'_piezas/',parameter:'h',values:[4,6,8],material:'PLA',min_safety:2,max_mm:1,fijar:[{cara:'izquierda'}],cargas:[{zona:{cara:'derecha'},fuerza:5,direccion:'-z'}]}],
  get_geometry_search: ['Resultados · variantes','Pega el ID de la búsqueda.',{id:''}],
  measure_print: ['Foto · corrección dimensional','JPEG o PNG frontal de hasta 380 KB. Indica los rectángulos [x, y, ancho, alto] alrededor de la referencia y la pieza, con bordes verticales y fondo claro.',{reference_mm:20,target_mm:10,reference_roi:[0,25,240,30],feature_roi:[0,100,150,40]}]
};
const tool = $('tool');
for (const [id,[label]] of Object.entries(examples)) tool.add(new Option(label,id));
tool.onchange = () => {
  const [,hint,args] = examples[tool.value];
  $('hint').textContent = hint;
  $('payload').value = JSON.stringify(args,null,2);
  $('photo').hidden = tool.value !== 'measure_print';
};
tool.onchange();
document.querySelector('form').onsubmit = async event => {
  event.preventDefault();
  const btn = document.querySelector('form button');
  btn.disabled = true;
  $('result').textContent = 'Calculando…';
  try {
    const name = tool.value, args = JSON.parse($('payload').value);
    if (name === 'measure_print') {
      const file = $('photo').files[0];
      if (!file || file.size > 380000) throw Error('Selecciona una imagen de hasta 380 KB.');
      const reader = new FileReader();
      args.image_base64 = await new Promise((ok,fail) => {
        reader.onload = () => ok(reader.result.split(',')[1]);
        reader.onerror = () => fail(reader.error);
        reader.readAsDataURL(file);
      });
    }
    const res = await fetch('/mcp',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});
    const data = await res.json();
    if (!data.result) throw Error(data.error?.message || data.error || res.statusText);
    const value = data.result.content[0].text;
    $('result').textContent = data.result.isError ? value : JSON.stringify(JSON.parse(value),null,2);
  } catch (e) { $('result').textContent = e.message; }
  finally { btn.disabled = false; }
};

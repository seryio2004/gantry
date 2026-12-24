// Campos de la fuerza: peso × golpe = tirón total. Se puede escribir cualquiera de los tres y el resto se ajusta.
const G = 9.81, $ = id => document.getElementById(id);
const es = (v, d = 1) => Number(v).toLocaleString('es-ES', { maximumFractionDigits: d, useGrouping: false });
export const leerNumero = id => Number(String($(id).value).trim().replace(',', '.'));
const LIMITES = { peso: [.5, 15], golpe: [.1, 20], angulo: [1, 90] };

export function camposFuerza(pre, { alCambiar, avisar }) {
  const v = { peso: 4.5, golpe: 3, angulo: 45 }; let situaciones = {};
  const pintar = () => {
    for (const k of ['peso', 'golpe', 'angulo']) $(`${pre}-${k}`).value = es(v[k], 2);
    const kg = v.peso * v.golpe; $(`${pre}-total`).value = es(kg, 2); $(`${pre}-newtons`).textContent = `La correa tira con ${es(kg, 1)} kg (${es(kg * G, 0)} N), todo en un solo botón.`;
    $(`${pre}-situacion`).value = Object.keys(situaciones).find(k => Math.abs(situaciones[k].factor - v.golpe) < 1e-6 && Math.abs(situaciones[k].angulo - v.angulo) < 1e-6) || '';
  };
  const poner = (k, x) => {
    const [lo, hi] = LIMITES[k];
    if (!(x >= lo && x <= hi)) { avisar(`${{ peso: 'El peso', golpe: 'El golpe', angulo: 'El ángulo' }[k]} va de ${es(lo)} a ${es(hi)}.`); return false; }
    v[k] = x; return true;
  };
  for (const k of ['peso', 'golpe', 'angulo']) $(`${pre}-${k}`).onchange = () => { const antes = v[k], ok = poner(k, leerNumero(`${pre}-${k}`)); pintar(); if (ok && v[k] !== antes) alCambiar(k); };
  // El tirón total manda sobre el golpe: el peso del instrumento no cambia.
  $(`${pre}-total`).onchange = () => { const kg = leerNumero(`${pre}-total`), lo = v.peso * LIMITES.golpe[0], hi = v.peso * LIMITES.golpe[1]; if (kg >= lo && kg <= hi) { v.golpe = kg / v.peso; pintar(); alCambiar('golpe'); } else { avisar(`Con ese peso, el tirón va de ${es(lo, 2)} a ${es(hi)} kg.`); pintar(); } };
  $(`${pre}-situacion`).onchange = () => { const s = situaciones[$(`${pre}-situacion`).value]; if (s) { const giro = s.angulo !== v.angulo; v.golpe = s.factor; v.angulo = s.angulo; pintar(); alCambiar(giro ? 'angulo' : 'golpe'); } };
  return {
    preparar(s) { situaciones = s; $(`${pre}-situacion`).replaceChildren(...[...Object.entries(s).map(([k, x]) => [k, `${x.nombre} · ×${es(x.factor)}, ${x.angulo}°`]), ['', 'A mi medida']].map(([k, t]) => { const o = document.createElement('option'); o.value = k; o.textContent = t; return o; })); pintar(); },
    fijar(x) { for (const k of ['peso', 'golpe', 'angulo']) { const n = Number(x[k]), [lo, hi] = LIMITES[k]; if (n >= lo && n <= hi) v[k] = n; } pintar(); },
    get peso() { return v.peso; }, get golpe() { return v.golpe; }, get angulo() { return v.angulo; }, get kg() { return v.peso * v.golpe; },
  };
}

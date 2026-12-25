// Voces con ElevenLabs: una toma continua por voz, recortada línea a línea en los silencios, con el tiempo de cada palabra.
// ELEVENLABS_API_KEY=… node scripts/voz.mjs graba [N|A]   gasta créditos; deja la toma en salida/tomas
// node scripts/voz.mjs [corta]                            solo recorta las tomas guardadas y escribe public/voz y src/voz.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = new URL('..', import.meta.url), ruta = p => fileURLToPath(new URL(p, raiz)), g = JSON.parse(readFileSync(ruta('src/guion.json'))), [orden = 'corta', solo] = process.argv.slice(2), SR = 44100, SEP = '\n\n';
const lineas = v => g.lineas.filter(l => l.v === v), ff = (args, input) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { input, maxBuffer: 1 << 28 }); if (r.status) throw new Error(String(r.stderr)); return r.stdout; };
mkdirSync(ruta('salida/tomas'), { recursive: true });
if (orden === 'graba') {
  const clave = process.env.ELEVENLABS_API_KEY?.trim(); if (!clave) throw new Error('Falta ELEVENLABS_API_KEY.');
  for (const v of solo ? [solo] : Object.keys(g.voces)) {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${g.voces[v].id}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': clave, 'content-type': 'application/json' }, body: JSON.stringify({ text: lineas(v).map(l => l.t).join(SEP), model_id: g.modelo, language_code: 'es', voice_settings: { stability: g.voces[v].estabilidad, similarity_boost: .8, use_speaker_boost: true } }) });
    if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const { audio_base64, alignment } = await r.json(); writeFileSync(ruta(`salida/tomas/${v}.mp3`), Buffer.from(audio_base64, 'base64')); writeFileSync(ruta(`salida/tomas/${v}.json`), JSON.stringify(alignment)); console.log('toma', v, alignment.character_end_times_seconds.at(-1).toFixed(2), 's');
  }
}
const T = {};
for (const v of Object.keys(g.voces)) {
  const a = JSON.parse(readFileSync(ruta(`salida/tomas/${v}.json`))), L = lineas(v), b = ff(['-i', ruta(`salida/tomas/${v}.mp3`), '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-']), x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  if (a.characters.join('') !== L.map(l => l.t).join(SEP)) throw new Error(`La toma ${v} no corresponde al guion.`);
  // Nivel cada 5 ms; hay voz por encima de -45 dB del máximo.
  const q = Math.round(.005 * SR), e = Array.from({ length: Math.floor(x.length / q) }, (_, i) => { let s = 0; for (let j = i * q; j < (i + 1) * q; j++) s += x[j] ** 2; return Math.sqrt(s / q); }), um = Math.max(...e) * 10 ** (-45 / 20), dur = x.length / SR;
  let n = 0; const tr = L.map(l => { const p = []; let w = null; for (const c of l.t) { if (/\s/.test(c)) w = null; else { if (!w) p.push(w = { t: '', de: a.character_start_times_seconds[n] }); w.t += c; w.a = a.character_end_times_seconds[n]; } n++; } n += SEP.length; return p; });
  // El corte va en el centro del silencio más largo entre una línea y la siguiente.
  const cortes = [0]; for (let i = 1; i < tr.length; i++) { const i0 = Math.floor((tr[i - 1].at(-1).a - .25) * SR / q), i1 = Math.ceil((tr[i][0].de + .25) * SR / q); let m = [0, 0], k = -1; for (let j = i0; j <= i1; j++) { if (j < i1 && e[j] < um) { if (k < 0) k = j; } else { if (k >= 0 && j - k > m[1] - m[0]) m = [k, j]; k = -1; } } if ((m[1] - m[0]) * q / SR < .12) throw new Error(`Sin silencio claro antes de ${L[i].id}`); cortes.push((m[0] + m[1]) / 2 * q / SR); } cortes.push(dur);
  tr.forEach((p, i) => {
    let j0 = Math.floor(cortes[i] * SR / q), j1 = Math.floor(cortes[i + 1] * SR / q) - 1; while (e[j0] < um) j0++; while (e[j1] < um) j1--;
    const de = Math.max(cortes[i], j0 * q / SR - .08), a1 = Math.min(cortes[i + 1], (j1 + 1) * q / SR + .16), y = x.slice(Math.round(de * SR), Math.round(a1 * SR)), fu = Math.round(.01 * SR); for (let k = 0; k < fu; k++) { y[k] *= k / fu; y[y.length - 1 - k] *= k / fu; }
    ff(['-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '192k', ruta(`public/voz/${L[i].id}.mp3`)], Buffer.from(y.buffer));
    // «de» en el guion corrige a mano una palabra que la API coloca mal.
    // La primera palabra empieza y la última acaba donde de verdad hay sonido.
    T[L[i].id] = p.map((w, k) => ({ t: w.t, de: +(L[i].de?.[k] ?? Math.max(0, (k ? w.de : j0 * q / SR) - de)).toFixed(3), a: +((k < p.length - 1 ? w.a : (j1 + 1) * q / SR) - de).toFixed(3) }));
    console.log(L[i].id, `${de.toFixed(2)}–${a1.toFixed(2)}`, `API ${p[0].de.toFixed(2)}–${p.at(-1).a.toFixed(2)}`, `${(a1 - de).toFixed(2)} s`, T[L[i].id].map(w => `${w.t}@${w.de.toFixed(2)}`).join(' '));
  });
}
writeFileSync(ruta('src/voz.json'), JSON.stringify(Object.fromEntries(g.lineas.map(l => [l.id, T[l.id]])), null, 1));

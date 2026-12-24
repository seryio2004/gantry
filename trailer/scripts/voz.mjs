// Voces con ElevenLabs y tiempos de cada palabra: ELEVENLABS_API_KEY=… node scripts/voz.mjs [ids]. Gasta créditos.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const raiz = new URL('..', import.meta.url), g = JSON.parse(readFileSync(new URL('src/guion.json', raiz))), clave = process.env.ELEVENLABS_API_KEY?.trim(), solo = process.argv.slice(2);
if (!clave) throw new Error('Falta ELEVENLABS_API_KEY.');
const dest = new URL('src/voz.json', raiz), T = existsSync(dest) ? JSON.parse(readFileSync(dest)) : {};
for (const { id, v, t, e = .45 } of g.lineas) {
  if (solo.length && !solo.includes(id)) continue;
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${g.voces[v].id}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': clave, 'content-type': 'application/json' }, body: JSON.stringify({ text: t, model_id: g.modelo, language_code: 'es', voice_settings: { stability: e, similarity_boost: .8, use_speaker_boost: true } }) });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const { audio_base64, alignment: a } = await r.json(); writeFileSync(new URL(`public/voz/${id}.mp3`, raiz), Buffer.from(audio_base64, 'base64'));
  const p = []; let w = null, tag = false;
  a.characters.forEach((c, i) => { if (c === '[') tag = true; if (tag) { if (c === ']') tag = false; w = null; return; } if (/\s/.test(c)) return void (w = null); if (!w) p.push(w = { t: '', de: a.character_start_times_seconds[i] }); w.t += c; w.a = a.character_end_times_seconds[i]; });
  T[id] = p; console.log(id, p[0].de.toFixed(2), p.at(-1).a.toFixed(2), p.map(x => x.t).join(' '));
}
writeFileSync(dest, JSON.stringify(T, null, 1));

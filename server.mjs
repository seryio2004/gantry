import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { catalogo, esMalla } from './catalogo.mjs';
import { leerMalla, miniatura } from './malla.mjs';
import * as sim from './simulaciones.mjs';
import { atenderMcp } from './mcp.mjs';
import * as proto from './prototipos.mjs';
import * as est from './estudios.mjs';
import * as imp from './impresion.mjs';
import { buscarComponentes, obtenerComponente, resolverEnsamblaje } from './componentes.mjs';
import * as vue from './vuelos.mjs';

const WEB = path.resolve('dist'), MODELOS = path.resolve(process.env.MODELOS || '/modelos');
const TIPOS = {
  '.json': 'application/json; charset=utf-8', '.bin': 'application/octet-stream',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.pdf': 'application/pdf',
  '.stl': 'model/stl', '.obj': 'text/plain; charset=utf-8', '.gcode': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.zip': 'application/zip',
};
const noEsta = () => Object.assign(new Error('No encontrado'), { code: 'ENOENT' });

async function localizar(raiz, relativa) {
  const archivo = await fs.promises.realpath(path.join(raiz, relativa));
  if (!archivo.startsWith(await fs.promises.realpath(raiz) + path.sep)) throw noEsta();
  const info = await fs.promises.stat(archivo);
  if (!info.isFile()) throw noEsta();
  return { archivo, info };
}

async function enviar(req, res, raiz, relativa, cache) {
  const { archivo, info } = await localizar(raiz, relativa);
  const cabeceras = { ETag: `"${info.size}-${Math.trunc(info.mtimeMs)}"`, 'Cache-Control': cache, 'Accept-Ranges': 'bytes' };
  if (req.headers['if-none-match'] === cabeceras.ETag) return res.writeHead(304, cabeceras).end();
  cabeceras['Content-Type'] = TIPOS[path.extname(archivo).toLowerCase()] || 'application/octet-stream';
  // Los vídeos piden trozos para poder avanzar.
  const r = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/), desde = r ? +r[1] : 0, hasta = r?.[2] ? Math.min(+r[2], info.size - 1) : info.size - 1;
  if (r && (desde >= info.size || hasta < desde)) return res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end();
  if (r) cabeceras['Content-Range'] = `bytes ${desde}-${hasta}/${info.size}`;
  res.writeHead(r ? 206 : 200, { ...cabeceras, 'Content-Length': Math.max(0, hasta - desde + 1) });
  if (req.method === 'HEAD' || !info.size) return res.end();
  pipeline(fs.createReadStream(archivo, { start: desde, end: hasta }), res, () => {});
}

async function leerJson(req, tope = 131072) {
  // Exigir JSON impide que otra web lance ensayos desde el navegador de quien la visita.
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new sim.Invalida('Envía la petición como application/json.');
  const partes = []; let n = 0;
  for await (const p of req) { n += p.length; if (n > tope) throw new sim.Invalida('Petición demasiado grande.'); partes.push(p); }
  try { return JSON.parse(Buffer.concat(partes).toString()); } catch { throw new sim.Invalida('El JSON no es válido.'); }
}
const json = (res, codigo, datos) => res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(datos));

async function simulaciones(req, res, [id, que], consulta) {
  if (!id) {
    if (req.method === 'POST') {
      const e = await sim.crear(await leerJson(req));
      if (consulta.get('esperar')) { await sim.esperar(e.id, 280000); return json(res, 200, await sim.ver(e.id)); }
      return json(res, 202, e);
    }
    return json(res, 200, sim.listar());
  }
  if (!sim.idValido(id)) throw noEsta();
  if (req.method === 'DELETE') return (await sim.borrar(id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No existe.' });
  if (!que) { const s = await sim.ver(id); return s ? json(res, 200, s) : json(res, 404, { error: 'No existe.' }); }
  if (que === 'imagen.png') { const png = await sim.imagen(id); if (!png) throw noEsta(); return res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' }).end(png); }
  if (/^(malla|pose|rampa|rotura|fondo|abertura|izquierda|derecha)\.bin$/.test(que)) return enviar(req, res, sim.carpeta, `${id}/${que}`, 'no-cache');
  throw noEsta();
}

async function estudios(req, res, [id, ...resto]) {
  if (!id) return req.method === 'POST' ? json(res, 202, await est.crear(await leerJson(req, 1e6))) : json(res, 200, est.listar());
  if (!est.idValido(id)) throw noEsta();
  if (req.method === 'DELETE') return (await est.borrar(id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No existe.' });
  if (!resto.length) { const e = est.ver(id); return e ? json(res, 200, e) : json(res, 404, { error: 'Ese estudio ya no existe.' }); }
  const f = resto.join('/');
  if (!/^(cuerpo\.html|informe\.pdf|resumen\.csv|curvas\.csv|fig\/[\w-]+\.png)$/.test(f)) throw noEsta();
  if (f === 'cuerpo.html') res.setHeader('Content-Security-Policy', 'sandbox');
  if (/\.(pdf|csv)$/.test(f)) res.setHeader('Content-Disposition', `${f.endsWith('pdf') ? 'inline' : 'attachment'}; filename="${est.archivo(id)}${f === 'informe.pdf' ? '' : `-${f.split('.')[0]}`}.${f.split('.').pop()}"`);
  return enviar(req, res, est.carpeta, `${id}/${f}`, 'no-cache');
}

// Impresión: trabajos de laminado, prueba y optimización, y modelado con código.
async function impresiones(req, res, [id, que, ...resto]) {
  if (!id) return req.method === 'POST' ? json(res, 202, await imp.crear(await leerJson(req))) : json(res, 200, imp.listar());
  if (!imp.idValido(id) || resto.length) throw noEsta();
  if (req.method === 'DELETE') return (await imp.borrar(id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No existe.' });
  if (!que) { const t = imp.ver(id); return t ? json(res, 200, t) : json(res, 404, { error: 'Ese trabajo ya no existe.' }); }
  if (!['pieza.gcode', 'capas.bin'].includes(que)) throw noEsta();
  if (que === 'pieza.gcode') res.setHeader('Content-Disposition', `attachment; filename="${imp.nombreGcode(id)}"`);
  return enviar(req, res, imp.carpeta, `${id}/${que}`, 'no-cache');
}

// Vuelos: aerodinámica y simulación de seis grados de libertad.
async function vuelos(req, res, [id, ...resto]) {
  if (!id) return req.method === 'POST' ? json(res, 201, await vue.crear(await leerJson(req))) : json(res, 200, vue.listar());
  if (!vue.idValido(id) || resto.length || req.method === 'POST') throw noEsta();
  if (req.method === 'DELETE') return (await vue.borrar(id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No existe.' });
  const v = await vue.ver(id); return v ? json(res, 200, v) : json(res, 404, { error: 'Ese vuelo ya no existe.' });
}

const minis = new Map();
async function prepararMini(relativa) {
  const { archivo, info } = await localizar(MODELOS, relativa), etag = `"m1-${info.size}-${Math.trunc(info.mtimeMs)}"`, clave = archivo + etag;
  if (!minis.has(clave)) {
    if (minis.size >= 400) minis.delete(minis.keys().next().value);
    minis.set(clave, miniatura(leerMalla(await fs.promises.readFile(archivo), archivo)));
  }
  return { etag, png: minis.get(clave) };
}
async function enviarMini(req, res, relativa) {
  if (!esMalla(relativa)) throw noEsta();
  const { etag, png } = await prepararMini(relativa);
  const cabeceras = { ETag: etag, 'Cache-Control': 'no-cache', 'Content-Type': 'image/png' };
  if (req.headers['if-none-match'] === etag) return res.writeHead(304, cabeceras).end();
  res.writeHead(200, cabeceras).end(png);
}

// Al arrancar deja medidas y dibujadas todas las piezas, de una en una para no bloquear las visitas.
async function calentar() {
  for (const p of (await catalogo(MODELOS)).proyectos) for (const a of [...p.versiones.flatMap(v => [...v.modelos, ...v.camas, ...v.archivo]), ...p.archivo]) {
    if (!esMalla(a.ruta)) continue;
    await prepararMini(a.ruta).catch(() => {}); await new Promise(r => setTimeout(r, 20));
  }
  console.log(`${minis.size} miniaturas listas`);
}

await sim.iniciar(); await est.iniciar(); await imp.iniciar(); await vue.iniciar();
http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const ruta = decodeURIComponent(req.url.split('?')[0]), trozos = ruta.split('/').slice(1);
    if (ruta === '/mcp') return req.method === 'POST' ? await atenderMcp(res, await leerJson(req, 524288)) : res.writeHead(405, { Allow: 'POST' }).end();
    if (trozos[0] === 'api') {
      const [, recurso, ...partes] = trozos;
      if (partes.at(-1) === '') partes.pop();
      if (partes.includes('')) throw noEsta();
      if (recurso === 'componentes') {
        if (partes.length > 1) throw noEsta();
        if (req.method === 'POST' && partes[0] === 'ensamblaje') return json(res, 200, resolverEnsamblaje(await leerJson(req)));
        if (req.method !== 'GET') return res.writeHead(405).end();
        if (partes.length) return json(res, 200, obtenerComponente(partes[0]));
        const q = new URL(req.url, 'http://x').searchParams;
        return json(res, 200, buscarComponentes({ query: q.get('q') || '', category: q.get('categoria') || '' }));
      }
      // DELETE solo admite el identificador, nunca un archivo del trabajo.
      if (req.method === 'DELETE' && partes.length !== 1) return res.writeHead(405).end();
      if (recurso === 'simulaciones' && ['GET', 'POST', 'DELETE'].includes(req.method)) {
        if (partes.length > 2) throw noEsta();
        return await simulaciones(req, res, partes, new URL(req.url, 'http://x').searchParams);
      }
      if (['GET', 'HEAD', 'POST', 'DELETE'].includes(req.method)) {
        if (recurso === 'estudios') return await estudios(req, res, partes);
        if (recurso === 'impresiones') return await impresiones(req, res, partes);
        if (recurso === 'vuelos') return await vuelos(req, res, partes);
      }
    }
    if (ruta === '/api/modelar' && req.method === 'POST') return json(res, 201, await imp.pedir('/modelar', await leerJson(req, 262144)));
    if (ruta === '/api/impresoras') return json(res, 200, await imp.pedir('/impresoras', { buscar: new URL(req.url, 'http://x').searchParams.get('buscar') || '' }));
    if (ruta === '/api/piezas' && req.method === 'POST') { const d = await leerJson(req, 82e6); return json(res, 201, await sim.guardarPieza(d.nombre, d.datos)); }
    if (ruta.startsWith('/api/piezas/') && req.method === 'PUT') {
      // Subida directa del archivo, cómoda desde una terminal: curl -T pieza.stl .../api/piezas/pieza.stl
      const partes = []; let n = 0; for await (const p of req) { n += p.length; if (n > 60e6) throw new sim.Invalida('El archivo pasa de 60 MB.'); partes.push(p); }
      return json(res, 201, await sim.guardarPieza(trozos[2] || '', Buffer.concat(partes)));
    }
    if (ruta === '/api/prototipos' && req.method === 'POST') return json(res, 201, await proto.crear(await leerJson(req, 42e6)));
    if (ruta.startsWith('/api/prototipos/') && req.method === 'DELETE') return (await proto.borrar(trozos[2])) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No existe.' });
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    if (ruta === '/api/medidas') return await enviar(req, res, path.resolve('calculo'), 'parametros.json', 'no-cache');
    if (ruta === '/api/anclajes') return await enviar(req, res, path.resolve('calculo'), 'anclajes.json', 'no-cache');
    if (ruta === '/api/caras') return json(res, 200, await sim.caras(new URL(req.url, 'http://x').searchParams.get('pieza')));
    if (ruta === '/api/validacion') return await enviar(req, res, path.resolve('calculo'), 'validacion.json', 'no-cache');
    if (ruta === '/agentes.md' || ruta === '/agents.md') return res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8' }).end((await fs.promises.readFile('AGENTES.md', 'utf8')).replaceAll('{WEB}', process.env.URL_PUBLICA || ''));
    if (ruta === '/engineering.md') return await enviar(req, res, path.resolve('docs'), 'engineering.md', 'no-cache');
    if (ruta === '/api/avion-ejemplo') return await enviar(req, res, path.resolve('calculo'), 'avion-ejemplo.json', 'no-cache');
    if (ruta === '/gantry-print.md' || ruta === '/imprimir-mejor.md') return await enviar(req, res, path.resolve('skills/gantry-print'), 'SKILL.md', 'no-cache');
    if (ruta === '/gantry-sketch.md') return await enviar(req, res, path.resolve('skills/gantry-sketch'), 'SKILL.md', 'no-cache');
    if (ruta === '/api/materiales') return await enviar(req, res, path.resolve('calculo'), 'materiales.json', 'no-cache');
    if (ruta === '/healthz') return res.end('ok\n');
    if (ruta === '/api/catalogo') {
      const datos = JSON.stringify(await catalogo(MODELOS));
      return res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(datos);
    }
    const [, zona, ...resto] = ruta.split('/'), relativa = resto.join('/');
    if (zona === 'mini') return await enviarMini(req, res, relativa);
    if (zona === 'archivos') {
      if (resto.some((p, i) => /^[._]/.test(p) && !(i === 0 && (p === proto.PREFIJO || p === '_piezas'))) || /\.(json|bin)$/i.test(relativa) || !TIPOS[path.extname(relativa).toLowerCase()]) throw noEsta();
      // Los HTML y SVG de la carpeta se abren aislados del visor.
      if (/\.(html|svg)$/i.test(relativa)) res.setHeader('Content-Security-Policy', 'sandbox allow-scripts');
      return await enviar(req, res, MODELOS, relativa, 'no-cache');
    }
    await enviar(req, res, WEB, ruta === '/' ? 'index.html' : ruta, zona === 'assets' ? 'public, max-age=31536000, immutable' : 'no-cache');
  } catch (error) {
    if (error instanceof sim.Invalida) return json(res, 400, { error: error.message });
    const falta = ['ENOENT', 'ENOTDIR', 'ERR_INVALID_ARG_VALUE'].includes(error.code) || error instanceof URIError;
    if (!falta) console.error(error);
    if (!res.headersSent) res.writeHead(falta ? 404 : 500);
    res.end();
  }
}).listen(process.env.PORT || 8080, function () {
  console.log('Gantry listo en puerto', this.address().port);
  calentar().catch(console.error);
});
process.on('SIGTERM', () => process.exit(0));

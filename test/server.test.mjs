import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

test('La API distingue colecciones, trabajos y archivos', { timeout: 10000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'gantry-'));
  const env = { ...process.env, PORT: '0' };
  for (const key of ['MODELOS', 'IMPRESIONES', 'SIMULACIONES', 'PIEZAS', 'PROTOTIPOS']) env[key] = join(dir, key);
  const server = spawn(process.execPath, ['server.mjs'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  });
  let base;
  for await (const line of createInterface({ input: server.stdout })) {
    const match = line.match(/Gantry listo en puerto (\d+)/);
    if (match) { base = 'http://127.0.0.1:' + match[1] + '/api/'; break; }
  }
  assert.ok(base);
  for (const [resource, prefix] of [['simulaciones', ''], ['estudios', 'e'], ['impresiones', 'p'], ['vuelos', 'v'], ['prototipos', '']]) {
    const url = base + resource + '/' + prefix + '20261226-120000-abcd';
    assert.equal((await fetch(url + '/archivo', { method: 'DELETE' })).status, 405);
    assert.equal((await fetch(url, { method: 'DELETE' })).status, 404);
    if (resource === 'prototipos') continue;
    assert.equal((await fetch(base + resource)).status, 200);
    assert.equal((await fetch(base + resource + 'Extra')).status, 404);
  }
  const root = base.replace(/api\/$/, '');
  const docs = await fetch(root + 'engineering.md');
  assert.equal(docs.status, 200);
  assert.match(await docs.text(), /Gantry Lab/);
  const mcp = await fetch(root + 'mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(mcp.status, 200);
  const names = (await mcp.json()).result.tools.map(tool => tool.name);
  for (const name of ['simulate_fatigue', 'simulate_dynamics', 'simulate_infill', 'optimize_geometry', 'get_geometry_search', 'measure_print', 'simulate_aerodynamics', 'simulate_flight', 'get_flight']) {
    assert.ok(names.includes(name), `missing MCP tool ${name}`);
  }
});

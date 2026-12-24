import { iniciarVisor } from './visor.js';

const CONFIG = {
  githubUrl: 'https://github.com/seryio2004/gantry',
  githubLabel: 'github.com/seryio2004/gantry',
};

const POS_LABEL = {
  y: 'TUMBADA (Y)',
  '-y': 'TUMBADA (-Y)',
  z: 'DE PIE (Z)',
  '-z': 'BOCA ABAJO (-Z)',
  x: 'VERTICAL (X)',
  '-x': 'VERTICAL (-X)',
};

const PHASE_LABELS = [
  'FASE 1/4 · PLACA DE PARED (5 MM)',
  'FASE 2/4 · BRAZO EN VOLADIZO (90 MM)',
  'FASE 3/4 · NERVIO ESTRUCTURAL LATERAL',
  'FASE 4/4 · TALADROS Y SÓLIDO CERRADO',
];

const SNIPPETS = {
  docker: `git clone ${CONFIG.githubUrl}.git
cd gantry
docker compose up -d --build

# Visor web, API y MCP: http://127.0.0.1:8094
# Laminador (ElegooSlicer + OpenSCAD): red interna sin salida a internet`,

  mcp: `{
  "mcpServers": {
    "gantry": {
      "type": "http",
      "url": "http://127.0.0.1:8094/mcp"
    }
  }
}

// Secuencia habitual del agente:
// 1. modelar_pieza({ nombre, codigo })
// 2. simular_esfuerzo({ pieza, fijar, cargas, material })
// 3. optimizar_impresion({ pieza, fijar, cargas, seguridad_minima })
// 4. probar_gcode({ id })`,

  skill: `# Skill imprimir-mejor
# Servida en http://127.0.0.1:8094/imprimir-mejor.md

Criterios que consulta el agente antes de fijar parámetros o corregir defectos:
- Selección de material (PLA, PETG, ABS, ASA, TPU) según carga y temperatura
- Orientación de capas respecto a la dirección del esfuerzo
- Balance entre número de paredes y relleno
- Diagnóstico de voladizos, hilos, alabeo y delaminación`,

  cli: `curl -T soporte.stl http://127.0.0.1:8094/api/piezas/soporte.stl

curl -X POST "http://127.0.0.1:8094/api/simulaciones?esperar=1" \\
  -H "Content-Type: application/json" \\
  -d '{
    "tipo": "esfuerzo",
    "pieza": "_piezas/soporte.stl",
    "material": "PLA",
    "fijar": [{"superficie": {"punto": [0, 12, 40]}}],
    "cargas": [{"zona": {"superficie": {"punto": [75, 12, 80]}}, "fuerza": 147, "direccion": "-z"}]
  }'`,
};

const es = (v, d = 1) =>
  Number(v).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });

const dur = s => {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};

// Sincronizar enlaces a GitHub desde CONFIG
document.querySelectorAll('[data-github]').forEach(el => {
  el.setAttribute('href', CONFIG.githubUrl);
});
const urlText = document.getElementById('github-url-text');
if (urlText) urlText.textContent = CONFIG.githubLabel;

// Hoja activa al desplazar
const sheetLabel = document.getElementById('sheet-label');
const sheets = [...document.querySelectorAll('[data-sheet]')];
if ('IntersectionObserver' in window && sheetLabel) {
  const io = new IntersectionObserver(
    entries => {
      const visible = entries.filter(e => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) sheetLabel.textContent = visible.target.dataset.sheet;
    },
    { threshold: [0.25, 0.5, 0.75] },
  );
  sheets.forEach(s => io.observe(s));
}

// Visor 3D interactivo
const hudMode = document.getElementById('hud-mode');
const hudMpa = document.getElementById('hud-mpa');
const hudSafety = document.getElementById('hud-safety');
const stageAlert = document.getElementById('stage-alert');
const stageLegend = document.getElementById('stage-legend');
const loadControl = document.getElementById('load-control');
const phaseControl = document.getElementById('phase-control');
const loadSlider = document.getElementById('load-slider');
const loadKgText = document.getElementById('load-kg');
const phaseName = document.getElementById('phase-name');

const MODE_NAMES = {
  fea: 'TENSIÓN FEA · CALCULIX',
  solido: 'SÓLIDO · TRAMADO BAYER',
  plano: 'PLANO TÉCNICO · CONTORNO',
  fases: 'CONSTRUCCIÓN · OPENSCAD',
};

let visor = null;
async function bootVisor() {
  visor = await iniciarVisor(
    document.getElementById('visor-canvas'),
    document.getElementById('stage-wrap'),
    {
      onState({ mode, phase, loadKg, mpa, broken }) {
        hudMode.textContent = MODE_NAMES[mode];
        stageLegend.hidden = mode !== 'fea';
        loadControl.hidden = mode !== 'fea';
        phaseControl.hidden = mode !== 'fases';
        stageAlert.hidden = !broken;

        if (mode === 'fea') {
          hudMpa.textContent = es(mpa, 1);
          const factor = mpa > 0.05 ? 50 / mpa : 99;
          hudSafety.textContent = broken
            ? 'SUPERA EL LÍMITE ESTIMADO DE ROTURA'
            : loadKg === 0
              ? 'REPOSO · 0 N'
              : `FACTOR ×${es(Math.min(factor, 99), 1)} · PLA 50 MPa`;
        } else if (mode === 'fases') {
          hudMpa.textContent = `0${phase + 1}`;
          hudSafety.textContent = PHASE_LABELS[phase];
        } else {
          hudMpa.textContent = '28,6';
          hudSafety.textContent = 'CM³ · SÓLIDO CERRADO';
        }
      },
    },
  );
}
bootVisor().catch(console.error);

function fijarCarga(kg) {
  loadSlider.value = String(kg);
  loadKgText.textContent = `${kg} kg (${Math.round(kg * 9.81)} N)`;
  visor?.setLoad(kg);
}

document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.mode-btn').forEach(b => {
      b.classList.toggle('is-active', b === btn);
      b.setAttribute('aria-selected', String(b === btn));
    });
    visor?.setMode(btn.dataset.mode);
  });
});

loadSlider?.addEventListener('input', () => fijarCarga(Number(loadSlider.value)));

document.querySelectorAll('.tick-btn').forEach(btn => {
  btn.addEventListener('click', () => fijarCarga(Number(btn.dataset.kg)));
});

document.querySelectorAll('.phase-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const idx = Number(btn.dataset.phase);
    document.querySelectorAll('.phase-btn').forEach(b => b.classList.toggle('is-active', b === btn));
    phaseName.textContent = PHASE_LABELS[idx];
    visor?.setPhase(idx);
  });
});

// Pestañas de código y copia
const codeEl = document.getElementById('code-content');
const copyBtn = document.getElementById('copy-code');
let currentTab = 'docker';

function renderTab(tab) {
  currentTab = tab;
  codeEl.textContent = SNIPPETS[tab];
  document.querySelectorAll('.code-tab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === tab));
}
renderTab('docker');

document.querySelectorAll('.code-tab').forEach(btn => {
  btn.addEventListener('click', () => renderTab(btn.dataset.tab));
});

copyBtn?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(SNIPPETS[currentTab]);
    copyBtn.textContent = 'COPIADO';
    setTimeout(() => { copyBtn.textContent = 'COPIAR'; }, 1400);
  } catch {
    copyBtn.textContent = 'ERROR';
  }
});

// Datos reales de Gantry
async function bootDatos() {
  const data = await (await fetch('./datos/gantry.json')).json();

  document.getElementById('kpi-validacion').textContent =
    `${data.validacion.superadas} / ${data.validacion.total} pruebas (CalculiX ${data.validacion.motores.CalculiX} · Akantu ${data.validacion.motores.Akantu})`;
  document.getElementById('kpi-impresoras').textContent = String(data.impresoras_total);
  document.getElementById('printers-count').textContent = String(data.impresoras_total);

  // Buscador de las 383 impresoras
  const allPrinters = data.impresoras || [];
  const printerQuery = document.getElementById('printer-query');
  const printerMatches = document.getElementById('printer-matches');
  const printerList = document.getElementById('printer-list');

  function renderPrinters(q = '') {
    const term = q.trim().toLowerCase();
    const filtered = term
      ? allPrinters.filter(p => p.toLowerCase().includes(term))
      : ['Elegoo Neptune 4 Pro', ...allPrinters.filter(p => p !== 'Elegoo Neptune 4 Pro')];

    const shown = filtered.slice(0, 24);
    printerMatches.textContent = term
      ? `${filtered.length} de ${allPrinters.length}`
      : `24 de ${allPrinters.length} · escribe para filtrar`;

    if (!shown.length) {
      printerList.innerHTML = `<div class="printer-empty">Sin coincidencias para «${q.replace(/[<>&"]/g, '')}».</div>`;
      return;
    }

    printerList.innerHTML = shown
      .map(p => `<div class="printer-item ${p === 'Elegoo Neptune 4 Pro' ? 'is-hi' : ''}" title="${p}">${p}</div>`)
      .join('');
  }

  printerQuery?.addEventListener('input', () => renderPrinters(printerQuery.value));
  renderPrinters();

  // Optimizador interactivo de 30 laminados
  const optGrid = document.getElementById('opt-grid');
  const winOrient = document.getElementById('win-orient');
  const winRecipe = document.getElementById('win-recipe');
  const winTime = document.getElementById('win-time');
  const winCost = document.getElementById('win-cost');
  const winGrams = document.getElementById('win-grams');
  const winSafety = document.getElementById('win-safety');

  let sortMode = 'equilibrado';
  let selectedIdx = 0;

  function ordenarOpciones(lista, modo) {
    const arr = lista.map((o, i) => ({ ...o, _orig: i }));
    if (modo === 'resistente') return arr.sort((a, b) => b.seguridad - a.seguridad);
    if (modo === 'rapido') return arr.sort((a, b) => a.segundos - b.segundos);
    if (modo === 'barato') return arr.sort((a, b) => a.coste - b.coste);
    if (modo === 'acabado') return arr.sort((a, b) => a.capa - b.capa || b.seguridad - a.seguridad);
    return arr;
  }

  function pintarGanadora(o) {
    winOrient.textContent = POS_LABEL[o.arriba] || o.arriba.toUpperCase();
    winRecipe.textContent = `${o.material} · ${o.nombre.toUpperCase()} · CAPA ${es(o.capa, 2)} · ${o.paredes} PAREDES`;
    winTime.textContent = dur(o.segundos);
    winCost.textContent = `${es(o.coste, 2)} €`;
    winGrams.textContent = `${es(o.gramos, 1)} g`;
    winSafety.textContent = `×${es(o.seguridad, 2)}`;
  }

  function renderOpciones() {
    const ordenadas = ordenarOpciones(data.opciones, sortMode);
    const elegida = ordenadas[selectedIdx] || ordenadas[0];
    pintarGanadora(elegida);

    optGrid.innerHTML = ordenadas
      .map((o, idx) => {
        const winner = idx === selectedIdx;
        const dim = !winner && idx > 5;
        return `
          <button type="button" class="opt-card ${winner ? 'is-winner' : ''} ${dim ? 'is-dim' : ''}" data-idx="${idx}">
            <div class="opt-card__head">
              <span>#${String(idx + 1).padStart(2, '0')}</span>
              <span>${o.material}</span>
            </div>
            <div class="opt-card__name">${o.nombre}</div>
            <div class="opt-card__ori">${POS_LABEL[o.arriba] || o.arriba}</div>
            <div class="opt-card__nums">
              <span>${dur(o.segundos)}</span>
              <span>×${es(o.seguridad, 1)}</span>
            </div>
          </button>
        `;
      })
      .join('');

    optGrid.querySelectorAll('.opt-card').forEach(card => {
      card.addEventListener('click', () => {
        selectedIdx = Number(card.dataset.idx);
        renderOpciones();
      });
    });
  }

  document.querySelectorAll('.opt-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      sortMode = btn.dataset.sort;
      selectedIdx = 0;
      document.querySelectorAll('.opt-btn').forEach(b => b.classList.toggle('is-active', b === btn));
      renderOpciones();
    });
  });
  renderOpciones();

  // Validación 45/45
  document.getElementById('val-date').textContent = data.validacion.fecha;
  document.getElementById('val-badge').textContent = `${data.validacion.superadas} / ${data.validacion.total} OK`;
  document.getElementById('val-rows').innerHTML = data.validacion.grupos
    .map(g => {
      const pct = Math.round((g.superadas / g.total) * 100);
      return `
        <div class="val-row">
          <div class="val-row__name"><strong>${g.nombre}</strong></div>
          <div class="val-row__bar" aria-label="${pct}%"><i style="width:${pct}%"></i></div>
          <div class="val-row__score">${g.superadas}/${g.total}</div>
        </div>
      `;
    })
    .join('');
}
bootDatos().catch(console.error);

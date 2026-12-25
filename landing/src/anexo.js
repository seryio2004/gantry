// Datos técnicos: una ficha por vez. Cada una se monta la primera vez que se abre y conserva su estado en la dirección.
import { bandaDe } from './bandas.js';
import { es, leerDossier } from './lienzo.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pulsar = (botones, cual) => botones.forEach(b => b.setAttribute('aria-pressed', String(cual(b))));
const plano = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const coincide = (texto, q) => plano(q).split(/\s+/).filter(Boolean).every(t => texto.includes(t));
const ficha = n => $(`[data-ficha="${n}"]`);
const estadoDe = n => {
  const p = $('.estado', ficha(n));
  return texto => { p.hidden = !texto; p.textContent = texto || ''; };
};

export function montarAnexo({ demo, guardar }) {
  const tresD = { dimensiones: demo.dimensiones, tension: demo.tension, kgInforme: demo.kg };

  /* ---------- Copiar ---------- */
  $$('[data-copiar]').forEach(b => {
    const texto = b.textContent;
    let reloj;
    b.addEventListener('click', async () => {
      const que = b.dataset.copiar;
      let dice = 'Copiado';
      try {
        const t = que === 'skill' ? (await leerDossier()).skill.raw : que === 'scad' ? (await leerDossier()).pieza.scad : $(`#${que}`).textContent;
        await navigator.clipboard.writeText(t);
      } catch {
        dice = 'No se ha podido copiar';
      }
      b.textContent = dice;
      clearTimeout(reloj);
      reloj = setTimeout(() => { b.textContent = texto; }, 2000);
    });
  });

  // Cada función monta su ficha y devuelve otra que aplica los valores de la dirección.
  const MONTAR = {
    modelo() {
      const decir = estadoDe('modelo');
      let visor = null;
      let fase = -1;
      const botones = $$('[data-fase]', ficha('modelo'));
      const poner = async n => {
        if (n === fase) return;
        fase = n;
        pulsar(botones, b => Number(b.dataset.fase) === n);
        try {
          visor ??= import('./visor3d.js').then(m => m.crearVisor3D($('#a-modelo'), tresD));
          await (await visor).verModelo(n, true);
          decir('');
        } catch (err) {
          fase = -1;
          visor = null;
          decir(`No se ha podido dibujar el modelo (${err.message}).`);
        }
      };
      botones.forEach(b => b.addEventListener('click', () => {
        const n = Number(b.dataset.fase);
        guardar({ fase: n === 3 ? null : n + 1 });
        poner(n);
      }));
      return p => poner(Math.min(3, Math.max(0, (Number(p.fase) || 4) - 1)));
    },

    ensayo() {
      const decir = estadoDe('ensayo');
      const mando = $('#a-carga');
      const cota = $('#a-cota');
      const escalas = $$('[data-escala]');
      const bandas = $$('#a-bandas [data-banda]');
      const vertice = Number(mando.dataset.vertice);
      const deInforme = v => (v * Number(mando.value)) / demo.kg;
      let visor = null;
      let curva = null;
      let amplia = true;
      const leer = () => {
        const kg = Number(mando.value);
        const enVertice = deInforme(vertice);
        const n = deInforme(demo.newtons);
        $('#a-carga-v').textContent = `${kg} kg`;
        $('#a-escala').textContent = amplia ? 'Deformación ampliada ×36' : 'Deformación a escala real';
        $('#a-lectura').textContent = `A ${kg}\u00a0kg (${es(n, 0)}\u00a0N): movimiento ${es(deInforme(demo.tension.desplazamiento), 4)}\u00a0mm · vértice ${es(enVertice, 2)}\u00a0MPa · informe ${es(deInforme(demo.tension.tension), 2)}\u00a0MPa.`;
        mando.setAttribute('aria-valuetext', `${kg} kilos, vértice ${es(enVertice, 2)} megapascales`);
        const banda = bandaDe(enVertice, demo.tension.resistencia);
        bandas.forEach((s, i) => s.classList.toggle('activa', i === banda));
        pulsar(escalas, b => (b.dataset.escala === '36') === amplia);
        curva?.setNewtons(n);
        visor?.setAmplificar(amplia);
        visor?.setCarga(kg);
      };
      const colocar = ({ critico }) => {
        const { x, y, tapado } = critico();
        cota.hidden = false;
        cota.classList.toggle('tapado', tapado);
        cota.classList.toggle('izquierda', x + 220 > cota.parentElement.clientWidth);
        const b = cota.firstChild || cota.appendChild(document.createElement('b'));
        b.textContent = `vértice ${es(deInforme(vertice), 2)} MPa${tapado ? ', detrás' : ''}`;
        cota.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      };
      mando.addEventListener('input', () => { leer(); guardar({ carga: Number(mando.value) === demo.kg ? null : mando.value }); });
      escalas.forEach(b => b.addEventListener('click', () => {
        amplia = b.dataset.escala === '36';
        leer();
        guardar({ escala: amplia ? null : 'real' });
      }));
      (async () => {
        decir('Cargando la malla de CalculiX, 1,1 MB');
        try {
          const [{ crearVisor3D }, { crearCurva }, d] = await Promise.all([import('./visor3d.js'), import('./visor-curva.js'), leerDossier()]);
          curva = crearCurva($('#a-curva'), d.rotura);
          visor = crearVisor3D($('#a-ensayo'), { ...tresD, vista: 'dorso', onDibujar: colocar });
          leer();
          await visor.verEnsayo();
          decir('');
        } catch (err) {
          decir(`No se ha podido dibujar la malla (${err.message}).`);
        }
      })();
      return p => {
        mando.value = p.carga ?? demo.kg;
        amplia = p.escala !== 'real';
        leer();
      };
    },

    ajustes() {
      const tabla = $('#a-opciones');
      const cuerpo = $('tbody', tabla);
      const filas = new Map($$('tr', cuerpo).map(f => [Number(f.dataset.id), f]));
      const cabeceras = $$('th[data-col]', tabla);
      let nube = null;
      function elegir(id) {
        filas.forEach((f, k) => f.classList.toggle('elegida', k === id));
        $$('button', cuerpo).forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.id) === id)));
        const o = demo.opciones[id - 1];
        $('#a-opcion').textContent = `Opción ${o.id}: ${o.nombre}, ${o.material}, ${o.arriba.replace('-', '−')} arriba. ${es(o.segundos / 60, 0)} min, ${es(o.gramos, 2)} g, ${es(o.coste, 2)} €, factor ${es(o.seguridad, 2)}. ${o.veredicto === 'lista' ? 'Lista' : 'Requiere revisión'}.`;
        nube?.elegir(id);
      }
      const escoger = id => { elegir(id); guardar({ fila: id === 1 ? null : id }); };
      import('./nube.js').then(({ crearNube }) => {
        nube = crearNube($('#a-nube'), demo.opciones, { campo: 'seguridad', paso: 1, desdeCero: true, titulo: 'factor de seguridad estimado', onElegir: escoger });
        elegir(Number($('.elegida', cuerpo)?.dataset.id) || 1);
      });
      cuerpo.addEventListener('click', e => {
        const f = e.target.closest('tr');
        if (f) escoger(Number(f.dataset.id));
      });
      // En la dirección, «segundos» es de menor a mayor y «-segundos», al revés. Las filas se mueven sin recrearse.
      function ordenar(clave) {
        const baja = clave.startsWith('-');
        const th = cabeceras.find(o => o.dataset.col === clave.slice(baja ? 1 : 0)) || cabeceras[0];
        const { col } = th.dataset;
        cabeceras.forEach(o => o.removeAttribute('aria-sort'));
        th.setAttribute('aria-sort', baja ? 'descending' : 'ascending');
        const s = baja ? -1 : 1;
        cuerpo.append(...[...demo.opciones].sort((a, b) => s * (typeof a[col] === 'number' ? a[col] - b[col] : a[col].localeCompare(b[col], 'es')) || a.id - b.id).map(o => filas.get(o.id)));
      }
      cabeceras.forEach(th => $('button', th).addEventListener('click', () => {
        const clave = `${th.getAttribute('aria-sort') === 'ascending' ? '-' : ''}${th.dataset.col}`;
        ordenar(clave);
        guardar({ orden: clave === 'id' ? null : clave });
      }));
      return p => {
        ordenar(p.orden || 'id');
        elegir(filas.has(Number(p.fila)) ? Number(p.fila) : 1);
      };
    },

    impresion() {
      const decir = estadoDe('impresion');
      const barras = $('#a-barras');
      const F = ficha('impresion');
      let g = null;
      let anotar = false;
      let pedido = null;
      const poner = p => {
        if (!g) { pedido = p; return; }
        anotar = false;
        g.setVariante(p.soportes === 'si' ? 'con_soportes' : 'sin_soportes');
        g.setAislarSoportes(p.aislar === 'si');
        g.setCapa(Number(p.capa) || demo.capa);
      };
      Promise.all([import('./visor-gcode.js'), leerDossier()]).then(([{ crearVisorGcode }, d]) => {
        g = crearVisorGcode($('#a-capas'), barras, d, {
          onLoading: t => { if (t !== undefined) decir(t); },
          onError: decir,
          onUpdate(e) {
            const con = e.variante === 'con_soportes';
            $('#a-capa-lectura').textContent = `Capa ${e.capa} de ${e.totalCapas} · ${es(e.z, 2)} mm · ${es(e.segundos, 1)} s`;
            $('#a-apoyos-l').textContent = con && e.capaApoyo && e.capaApoyo < e.capa ? `apoyos hasta la ${e.capaApoyo}` : 'apoyos';
            barras.setAttribute('aria-valuenow', e.capa);
            barras.setAttribute('aria-valuetext', `capa ${e.capa}, ${es(e.segundos, 1)} segundos`);
            pulsar($$('[data-pon]', F), b => b.dataset.pon === e.variante);
            pulsar([$('#a-aislar')], () => e.aislar);
            $$('[data-fila]', F).forEach(f => f.classList.toggle('elegida', f.dataset.fila === e.variante));
            if (anotar) guardar({ capa: e.capa, soportes: con ? 'si' : null, aislar: e.aislar ? 'si' : null });
          },
        });
        const cambiar = fn => () => { anotar = true; fn(); };
        $$('[data-pon]', F).forEach(b => b.addEventListener('click', cambiar(() => g.setVariante(b.dataset.pon))));
        $('#a-menos').addEventListener('click', cambiar(() => g.setCapa(g.getState().capa - 1)));
        $('#a-mas').addEventListener('click', cambiar(() => g.setCapa(g.getState().capa + 1)));
        $('#a-aislar').addEventListener('click', cambiar(() => g.setAislarSoportes(!g.getState().aislarSoportes)));
        for (const ev of ['pointerdown', 'keydown']) barras.addEventListener(ev, () => { anotar = true; }, { capture: true });
        poner(pedido || {});
        g.precargar();
      }).catch(err => decir(`No se han podido leer los datos (${err.message}).`));
      return poner;
    },

    integracion() {
      const filas = $$('#a-defectos tbody tr').map(f => ({ f, t: plano(f.textContent) }));
      const campo = $('#a-sintoma');
      const filtrar = () => {
        let n = 0;
        for (const { f, t } of filas) {
          f.hidden = !coincide(t, campo.value);
          n += !f.hidden;
        }
        $('#a-sintoma-n').textContent = campo.value.trim() ? `${n} de ${filas.length}` : '';
      };
      campo.addEventListener('input', () => { filtrar(); guardar({ sintoma: campo.value.trim() || null }); });
      return p => { campo.value = p.sintoma || ''; filtrar(); };
    },

    impresoras() {
      const POR_PAGINA = 48;
      const campo = $('#a-buscar');
      let todas = [];
      let pagina = 1;
      let pedido = {};
      const pintar = () => {
        const hay = todas.filter(i => coincide(i.t, campo.value));
        const paginas = Math.max(1, Math.ceil(hay.length / POR_PAGINA));
        pagina = Math.min(paginas, Math.max(1, pagina));
        $('#a-lista').replaceChildren(...hay.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map(i => Object.assign(document.createElement('li'), { textContent: i.n })));
        $('#a-buscar-n').textContent = hay.length ? `${hay.length} de ${todas.length}` : `Ninguna de las ${todas.length} coincide`;
        $('#a-pagina').textContent = `Página ${pagina} de ${paginas}`;
        $('#a-antes').disabled = pagina === 1;
        $('#a-despues').disabled = pagina === paginas;
      };
      const mover = d => {
        pagina += d;
        pintar();
        guardar({ pagina: pagina === 1 ? null : pagina });
      };
      campo.addEventListener('input', () => { pagina = 1; pintar(); guardar({ buscar: campo.value.trim() || null, pagina: null }); });
      $('#a-antes').addEventListener('click', () => mover(-1));
      $('#a-despues').addEventListener('click', () => mover(1));
      const poner = p => {
        pedido = p;
        campo.value = p.buscar || '';
        pagina = Number(p.pagina) || 1;
        if (todas.length) pintar();
      };
      leerDossier().then(d => {
        todas = d.impresoras.map(n => ({ n, t: plano(n) }));
        poner(pedido);
      }).catch(err => { $('#a-buscar-n').textContent = `No se ha podido leer la lista (${err.message}).`; });
      return poner;
    },

    validacion: () => () => {},
  };

  const montadas = {};
  return {
    mostrar(apartado, valores) {
      montadas[apartado] ??= MONTAR[apartado]();
      montadas[apartado](valores);
    },
  };
}

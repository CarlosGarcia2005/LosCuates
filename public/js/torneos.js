/* =====================================================================
   Panel de administración · Torneos
   - Listado con fase (En curso, Próximo, Finalizado, Cancelado), avance y campeón
   - Detalle: indicadores, clasificación automática, partidos por jornada
     y equipos inscritos con su pago
   - Panel Añadir / Editar torneo: avisa mientras se escribe si el nombre ya
     existe, no deja elegir fechas pasadas y guarda el formato (Liga o
     Eliminación directa) y cuándo se juega para sortear con un clic
   - "Sortear calendario" de un clic; cuadro de la liguilla / eliminatoria,
     "Deshacer" la última ronda y "Programar ronda" si una no cupo sola
   - Diálogo Registrar resultado (con penales) y "Generar horario" (horario.js)
   La tabla de posiciones la calcula public/js/clasificacion.js y el sorteo
   public/js/calendario.js (las mismas funciones que usa el servidor).
   ===================================================================== */
(function () {
  'use strict';
  const { api, h, aviso, mostrarErrores, limpiarErrores, limpiarAlEscribir, ocupado, numero, dinero, iniciales, svgIcono } = window.App;
  const { icono, paginacion, F, tonoDe, colorCancha, opciones } = window.UI;
  const { confirmar, fila, celda, filaVacia, ICONO_EDITAR } = window.Panel;
  const V = window.Validacion;
  const C = window.Clasificacion;
  const K = window.Calendario;
  const $ = (id) => document.getElementById(id);

  const POR_PAGINA = 10;
  const estado = {
    lista: null, filtro: 'todos', buscar: '', pagina: 1,
    detalle: null, idDetalle: null, vista: 'general', jornada: 'todas',
    catalogos: null, editando: null, alCrear: null, resultado: null, sorteo: null,
    nombre: { repetido: false, turno: 0 }, plan: { bloqueado: false, desdeManual: false, duracionManual: false }, previa: null
  };

  /* ---------- Íconos propios ---------- */
  const T = {
    trofeo: [['path', { d: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z' }], ['path', { d: 'M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3' }]],
    enCurso: [['circle', { cx: '12', cy: '12', r: '9' }], ['path', { d: 'm10 8.5 5 3.5-5 3.5z' }]],
    ir: [['path', { d: 'M5 12h14M13 6l6 6-6 6' }]],
    volver: [['path', { d: 'M19 12H5M11 6l-6 6 6 6' }]],
    menos: [['path', { d: 'M6 12h12' }]],
    sube: [['path', { d: 'M12 19V5M6 11l6-6 6 6' }]],
    baja: [['path', { d: 'M12 5v14M6 13l6 6 6-6' }]],
    cancelado: [['circle', { cx: '12', cy: '12', r: '9' }], ['path', { d: 'm9 9 6 6M15 9l-6 6' }]],
    dados: [['rect', { x: '3', y: '3', width: '18', height: '18', rx: '3' }], ['circle', { cx: '8.5', cy: '8.5', r: '1.2' }], ['circle', { cx: '15.5', cy: '15.5', r: '1.2' }],
      ['circle', { cx: '15.5', cy: '8.5', r: '1.2' }], ['circle', { cx: '8.5', cy: '15.5', r: '1.2' }], ['circle', { cx: '12', cy: '12', r: '1.2' }]],
    llaves: [['path', { d: 'M3 4h5v6H3M3 14h5v6H3M8 7h4v10H8M12 12h4M16 9h5v6h-5' }]],
    deshacer: [['path', { d: 'M3 7v6h6' }], ['path', { d: 'M3.5 13A8.5 8.5 0 1 0 6 6.3L3 9' }]],
    paloma: [['path', { d: 'm5 12.5 4.5 4.5L19 7.5' }]],
    espera: [['circle', { cx: '12', cy: '12', r: '8.5' }], ['path', { d: 'M12 7.5V12l3 2' }]],
    rechazo: [['path', { d: 'm7 7 10 10M17 7 7 17' }]],
    persona: [['circle', { cx: '12', cy: '8', r: '3.5' }], ['path', { d: 'M5 20a7 7 0 0 1 14 0' }]],
    horario: [['rect', { x: '3', y: '4', width: '18', height: '17', rx: '2' }], ['path', { d: 'M3 9.5h18M3 15h18M9 4v17M15 4v17' }]]
  };
  const ic = (nombre) => (T[nombre] ? svgIcono(T[nombre]) : icono(nombre));

  /* ---------- Formatos ---------- */
  const pill = (texto, clase, titulo) => h('span', { class: `etiqueta etiqueta--punto ${clase}`, title: titulo || null }, texto);
  const CLASE_FASE = { 'En curso': 'etiqueta--verde', Próximo: 'etiqueta--azul', Finalizado: 'etiqueta--gris', Cancelado: 'etiqueta--rojo', 'Por cerrar': 'etiqueta--ambar' };
  const AYUDA_FASE = {
    'Por cerrar': 'Ya pasó su fecha de fin. Cuando tenga todos sus resultados, edítalo y márcalo como Finalizado.'
  };
  const avatar = (nombre, clase = '') => h('span', { class: `avatar-cuadro ${tonoDe(nombre)} ${clase}`.trim(), 'aria-hidden': 'true' }, iniciales(nombre));
  const mosaicoModalidad = (tipo) => (V.esFutbol11(tipo) ? 'mosaico--azul' : /r[aá]pido/i.test(tipo || '') ? 'mosaico--ambar' : 'mosaico--verde');
  const dias = (n) => `${n} ${n === 1 ? 'día' : 'días'}`;
  const costoTexto = (c) => (Number(c) === 0 ? 'Gratis' : dinero(c));
  function rango(a, b) {
    const fa = F.aFecha(a), fb = F.aFecha(b), m = F.MESES_CORTOS;
    if (a === b) return `${fa.getDate()} ${m[fa.getMonth()]} ${fa.getFullYear()}`;
    if (fa.getFullYear() === fb.getFullYear()) return `${fa.getDate()} ${m[fa.getMonth()]} – ${fb.getDate()} ${m[fb.getMonth()]} ${fb.getFullYear()}`;
    return `${fa.getDate()} ${m[fa.getMonth()]} ${fa.getFullYear()} – ${fb.getDate()} ${m[fb.getMonth()]} ${fb.getFullYear()}`;
  }
  /** El rango en dos piezas que no se cortan a la mitad ("21 nov 2026 –" / "23 ene 2027"). */
  function rangoPartido(a, b) {
    const texto = rango(a, b);
    const [x, y] = texto.split(' – ');
    return y ? [h('span', { class: 'sin-corte' }, `${x} –`), ' ', h('span', { class: 'sin-corte' }, y)] : texto;
  }
  /** Sáb 21 nov 2026 */
  const diaLargo = (iso) => { const f = F.aFecha(iso); return `${F.DIAS_CORTOS[f.getDay()]} ${f.getDate()} ${F.MESES_CORTOS[f.getMonth()]} ${f.getFullYear()}`; };
  const dg = (n) => (n > 0 ? h('span', { class: 'dg-pos' }, `+${n}`) : n < 0 ? h('span', { class: 'dg-neg' }, `−${Math.abs(n)}`) : '0');
  const textoDg = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

  function indicador(icon, claseIcono, etiqueta, valor, detalle) {
    return h('article', { class: 'tarjeta indicador indicador--con-icono' },
      h('span', { class: `indicador__icono ${claseIcono}` }, icon),
      h('div', null,
        h('p', { class: 'indicador__etiqueta' }, etiqueta),
        h('p', { class: 'indicador__valor' }, valor),
        detalle ? h('p', { class: 'indicador__detalle' }, detalle) : null));
  }

  /* ================================================================ */
  /*  LISTADO                                                          */
  /* ================================================================ */
  const FILTROS = [
    ['todos', 'Todos', () => true],
    ['curso', 'En curso', (t) => t.fase === 'En curso' || t.fase === 'Por cerrar'],
    ['proximos', 'Próximos', (t) => t.fase === 'Próximo'],
    ['finalizados', 'Finalizados', (t) => t.fase === 'Finalizado'],
    ['cancelados', 'Cancelados', (t) => t.fase === 'Cancelado']
  ];

  async function cargarLista() {
    const r = await api('GET', '/api/admin/torneos');
    if (!r.ok) return aviso(r.datos.mensaje, 'error');
    estado.lista = r.datos;
    const s = r.datos.resumen;
    $('indicadoresTorneos').replaceChildren(
      indicador(ic('trofeo'), '', 'Total de torneos', numero(s.total), 'Registrados en el sistema'),
      indicador(ic('enCurso'), '', 'En curso', numero(s.enCurso),
        s.porCerrar ? `${s.porCerrar} por cerrar (ya pasó su fecha de fin)` : 'Se están jugando ahora'),
      indicador(icono('calendario'), 'indicador__icono--azul', 'Próximos', numero(s.proximos), 'Aún no inician · aceptan equipos'),
      indicador(ic('bandera'), 'indicador__icono--gris', 'Finalizados', numero(s.finalizados),
        `${numero(s.cancelados)} cancelado${s.cancelados === 1 ? '' : 's'}`));
    pintarLista();
  }

  function pintarLista() {
    const d = estado.lista;
    if (!d) return;
    const texto = V.sinAcentos(estado.buscar.trim());
    const [, , condicion] = FILTROS.find((f) => f[0] === estado.filtro) || FILTROS[0];
    const lista = d.torneos.filter((t) => condicion(t) && (!texto || V.sinAcentos(t.nombre).includes(texto)));

    $('chipsTorneos').replaceChildren(...FILTROS.map(([clave, nombre, cond]) => h('button', {
      type: 'button', 'aria-pressed': String(estado.filtro === clave),
      onclick: () => { estado.filtro = clave; estado.pagina = 1; pintarLista(); }
    }, nombre, h('span', null, String(d.torneos.filter(cond).length)))));

    const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    estado.pagina = Math.min(estado.pagina, paginas);
    const visibles = lista.slice((estado.pagina - 1) * POR_PAGINA, estado.pagina * POR_PAGINA);

    $('tablaTorneos').replaceChildren(...(visibles.length ? visibles.map(filaTorneo)
      : [filaVacia(7, d.torneos.length ? 'No hay torneos con ese filtro o búsqueda.' : 'Todavía no hay torneos. Crea el primero con "Nuevo torneo".')]));
    $('infoTorneos').textContent = lista.length
      ? `Mostrando ${(estado.pagina - 1) * POR_PAGINA + 1}–${(estado.pagina - 1) * POR_PAGINA + visibles.length} de ${lista.length} torneo${lista.length === 1 ? '' : 's'}`
      : 'Sin resultados';
    paginacion($('paginasTorneos'), estado.pagina, paginas, (p) => { estado.pagina = p; pintarLista(); });
  }

  function avance(t) {
    if (t.fase === 'En curso' || t.fase === 'Por cerrar') {
      if (!t.partidos) return h('span', { class: 'avance-texto texto-tenue' }, icono('calendario'), 'Sin partidos programados');
      const barra = h('span');
      barra.style.width = `${Math.round((t.jugados / t.partidos) * 100)}%`;
      return h('div', { class: 'avance' },
        h('div', { class: 'avance__barra', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(t.partidos), 'aria-valuenow': String(t.jugados) }, barra),
        h('small', null, `${t.jugados} de ${t.partidos} partidos`));
    }
    if (t.fase === 'Próximo') {
      return h('span', { class: 'avance-texto texto-tenue' }, icono('calendario'),
        t.iniciaEn <= 1 ? (t.iniciaEn === 1 ? 'Inicia mañana' : 'Inicia hoy') : `Inicia en ${t.iniciaEn} días`);
    }
    if (t.fase === 'Finalizado') {
      return t.campeon
        ? h('span', { class: 'avance-texto' }, ic('trofeo'), h('span', null, 'Campeón: ', h('strong', null, t.campeon)))
        : h('span', { class: 'texto-tenue' }, 'Sin resultados');
    }
    return h('span', { class: 'texto-tenue' }, t.jugados ? `${t.jugados} partido(s) jugados` : 'Sin partidos');
  }

  function filaTorneo(t) {
    const tr = fila(
      celda(h('div', { class: 'celda-torneo' },
        h('span', { class: `mosaico ${mosaicoModalidad(t.tipo)}` }, ic('trofeo')),
        h('div', null, h('strong', null, t.nombre), h('small', null, t.tipo)))),
      celda(h('div', { class: 'fechas' }, rangoPartido(t.inicio, t.fin), h('small', null, dias(t.dias)))),
      celda(costoTexto(t.costo), 'num'),
      celda(t.equipos ? numero(t.equipos) : h('span', { class: 'texto-tenue' }, '0'), 'c num'),
      celda(avance(t)),
      celda(pill(t.fase, CLASE_FASE[t.fase], AYUDA_FASE[t.fase])),
      celda(h('div', { class: 'celda-acciones' },
        h('button', { class: 'boton boton--icono boton--icono-ir', type: 'button', title: `Ver ${t.nombre}`, 'aria-label': `Ver ${t.nombre}`,
          onclick: () => verTorneo(t.idTorneo) }, ic('ir')),
        h('button', { class: 'boton boton--icono', type: 'button', title: `Editar ${t.nombre}`, 'aria-label': `Editar ${t.nombre}`,
          onclick: () => editarDesdeLista(t.idTorneo) }, ICONO_EDITAR()),
        h('button', { class: 'boton boton--icono boton--icono-rojo', type: 'button', title: `Eliminar ${t.nombre}`, 'aria-label': `Eliminar ${t.nombre}`,
          onclick: () => eliminarTorneo(t) }, icono('borrar')))));
    tr.classList.add('fila-clic');
    tr.addEventListener('click', (e) => { if (!e.target.closest('button, a')) verTorneo(t.idTorneo); });
    return tr;
  }

  const verTorneo = (id) => { location.hash = `#torneos/${id}`; };

  let esperaBusqueda;
  $('buscarTorneo').addEventListener('input', () => {
    clearTimeout(esperaBusqueda);
    esperaBusqueda = setTimeout(() => { estado.buscar = $('buscarTorneo').value; estado.pagina = 1; pintarLista(); }, 200);
  });

  async function eliminarTorneo(t) {
    if (t.partidos || t.jugados) {
      return confirmar(`No se puede eliminar "${t.nombre}"`,
        'Ya tiene partidos registrados y se conserva como historial. Si ya no se jugará, edítalo y márcalo como Cancelado.', '', { soloAviso: true });
    }
    const ok = await confirmar(`¿Eliminar "${t.nombre}"?`,
      t.equipos ? `Se quitarán también sus ${t.equipos} inscripción(es) sin pago. Esta acción no se puede deshacer.` : 'Esta acción no se puede deshacer.',
      'Eliminar torneo');
    if (!ok) return;
    const r = await api('DELETE', `/api/admin/torneos/${t.idTorneo}`);
    aviso(r.datos.mensaje, r.ok ? 'exito' : 'error', r.ok ? 4200 : 7000);
    if (r.ok) {
      if (estado.idDetalle === t.idTorneo) location.hash = '#torneos';
      else cargarLista();
    }
  }

  /* ================================================================ */
  /*  DETALLE                                                          */
  /* ================================================================ */
  async function cargarDetalle(id, { conservarFiltros = false } = {}) {
    const r = await api('GET', `/api/admin/torneos/${id}`);
    if (!r.ok) {
      aviso(r.datos.mensaje, 'error');
      if (r.estado === 404) location.hash = '#torneos';
      return;
    }
    if (!conservarFiltros || estado.idDetalle !== id) { estado.vista = 'general'; estado.jornada = 'todas'; }
    estado.idDetalle = id;
    estado.detalle = r.datos;
    estado.previa = null;
    pintarDetalle();
    pedirPreviaDelPlan();
  }
  const recargarDetalle = () => (estado.idDetalle ? cargarDetalle(estado.idDetalle, { conservarFiltros: true }) : null);

  function pintarDetalle() {
    const d = estado.detalle;
    const t = d.torneo, R = d.resumen;
    const abierto = t.estado === 'Abierto';
    document.title = `${t.nombre} | Rancho Seco`;

    const meta = h('div', { class: 'meta-torneo' },
      pill(t.fase, CLASE_FASE[t.fase], AYUDA_FASE[t.fase]),
      h('span', { class: 'etiqueta' }, icono('cancha'), t.tipo),
      h('span', { class: 'etiqueta' }, icono('calendario'), `${rango(t.inicio, t.fin)} · ${dias(t.dias)}`),
      h('span', { class: 'etiqueta' }, icono('billete'), t.costo === 0 ? 'Inscripción gratis' : `Inscripción ${dinero(t.costo)} por equipo`));

    // Botón principal: sortear el calendario (torneo sin partidos), programar la siguiente ronda
    // (si no cupo sola) o, en torneos programados a mano, programar un partido más.
    const cal = d.calendario;
    const vivos = d.partidos.filter((p) => p.estado !== 'Cancelado').length;
    let btnProgramar = null;
    if (!cal && !vivos) {
      btnProgramar = botonSortear(d);
    } else if (!cal) {
      btnProgramar = h('button', {
        class: 'boton boton--primario', type: 'button', disabled: !abierto || null,
        title: abierto ? null : `El torneo está ${t.estado.toLowerCase()}; ya no se programan partidos.`,
        onclick: () => window.Arbitros.programarPartido(t.idTorneo, recargarDetalle)
      }, icono('mas'), 'Programar partido');
    } else if (cal.siguiente.tipo === 'generar' && abierto) {
      btnProgramar = h('button', { class: 'boton boton--primario', type: 'button', onclick: () => abrirSiguienteRonda() },
        ic('llaves'), `Programar ${cal.siguiente.fase}`);
    }

    const cabeza = h('header', { class: 'encabezado encabezado--torneo' },
      h('div', { class: 'encabezado__titulo' },
        h('nav', { class: 'migas', 'aria-label': 'Ruta' }, h('span', null, 'Competencias'), h('span', null, '/'),
          h('a', { href: '#torneos' }, 'Torneos'), h('span', null, '/'), h('strong', null, t.nombre)),
        h('div', { class: 'titulo-torneo' },
          h('span', { class: `mosaico ${mosaicoModalidad(t.tipo)}` }, ic('trofeo')),
          h('div', null, h('h1', null, t.nombre), meta))),
      h('div', { class: 'encabezado__acciones' },
        h('button', { class: 'boton boton--secundario', type: 'button', onclick: () => abrirPanel(d) }, icono('editar'), 'Editar torneo'),
        h('button', {
          class: 'boton boton--secundario', type: 'button', disabled: vivos ? null : true,
          title: vivos ? 'Horario de partidos por día y hora, para descargar en PDF o JPG' : 'Aún no hay partidos programados',
          onclick: () => window.Horario.abrir(d)
        }, ic('horario'), 'Generar horario'),
        btnProgramar));
    if (cal) meta.append(h('span', { class: 'etiqueta' }, ic(cal.formato === K.COPA ? 'llaves' : 'dados'), d.formato));

    // Indicadores
    const pagosTexto = !R.equipos ? 'Inscríbelos en Editar torneo'
      : R.sinCosto ? 'Inscripción sin costo'
        : [R.pagados && `${R.pagados} pagado${R.pagados === 1 ? '' : 's'}`, R.porValidar && `${R.porValidar} por validar`,
          R.sinPagar && `${R.sinPagar} sin pagar`].filter(Boolean).join(' · ');
    const valorPartidos = h('span', null, numero(R.jugados), h('small', { class: 'valor-de' }, ` de ${numero(R.partidos)}`));
    const detallePartidos = !R.partidos ? 'Aún no hay partidos programados'
      : h('span', null, R.sinResultado ? h('span', { class: 'texto-ambar' }, `${R.sinResultado} sin resultado`) : null,
        R.sinResultado ? ' · ' : '', `${R.porJugar} por jugar`, R.cancelados ? ` · ${R.cancelados} cancelado${R.cancelados === 1 ? '' : 's'}` : '');
    const etiquetaLider = t.estado === 'Finalizado' ? 'Campeón' : 'Líder';
    let cuarto;
    if (cal && cal.campeon) {
      cuarto = indicador(ic('trofeo'), 'indicador__icono--ambar', 'Campeón', h('span', { class: 'valor-texto' }, cal.campeon.nombre),
        cal.formato === K.COPA || cal.clasificados ? 'Ganó la final' : 'Primer lugar de la tabla');
    } else if (cal && cal.formato === K.COPA) {
      const rondas = cal.cuadro ? cal.cuadro.rondas.filter((r) => r.jornada) : [];
      const actual = rondas[rondas.length - 1];
      cuarto = indicador(ic('llaves'), 'indicador__icono--ambar', 'Ronda actual',
        h('span', { class: 'valor-texto' }, actual ? actual.fase : '—'),
        actual ? `${actual.llaves.length} partido${actual.llaves.length === 1 ? '' : 's'} · eliminación directa` : 'Sin partidos');
    } else {
      cuarto = indicador(ic('trofeo'), 'indicador__icono--ambar', etiquetaLider,
        R.lider ? h('span', { class: 'valor-texto' }, R.lider.nombre) : h('span', { class: 'valor-texto texto-tenue' }, '—'),
        R.lider ? `${R.lider.pts} pts · ${R.lider.pj} PJ · DG ${textoDg(R.lider.dg)}` : 'Sin resultados todavía');
    }
    const indicadores = h('div', { class: 'indicadores' },
      indicador(icono('usuarios'), '', 'Equipos inscritos', numero(R.equipos), pagosTexto),
      indicador(icono('calendario'), '', 'Partidos con resultado', valorPartidos, detallePartidos),
      indicador(icono('balon'), 'indicador__icono--azul', 'Goles anotados', numero(R.goles),
        R.jugados ? `${R.promedio} por partido` : 'Sin partidos jugados'),
      cuarto);

    const piezas = [h('a', { class: 'volver', href: '#torneos' }, ic('volver'), 'Volver a torneos'), cabeza, indicadores];
    const avisoEstado = avisoDelEstado(d);
    if (avisoEstado) piezas.push(avisoEstado);
    const tarjetas = [];
    if (!cal || cal.formato === K.LIGA) tarjetas.push(tarjetaClasificacion());
    if (cal && cal.cuadro) tarjetas.push(tarjetaCuadro());
    tarjetas.push(tarjetaPartidos(), tarjetaInscritos());
    piezas.push(h('div', { class: 'tor-rejilla' }, ...tarjetas));
    $('torneoDetalle').replaceChildren(...piezas);
    programarRecarga();
  }

  /* ---------- Recarga sola cuando empieza o termina un partido ---------- */
  let temporizador = null;
  const aMs = (texto) => { const [f, hm] = texto.split(' '); const [a, m, dd] = f.split('-').map(Number); const [hh, mm] = hm.split(':').map(Number); return new Date(a, m - 1, dd, hh, mm).getTime(); };
  /**
   * El botón "Registrar resultado" aparece en cuanto empieza el partido. Para no tener que
   * recargar la página, se vuelve a pedir el torneo justo a la hora de inicio (o de fin) del siguiente partido.
   */
  function programarRecarga() {
    clearTimeout(temporizador);
    const d = estado.detalle;
    if (!d || d.torneo.estado !== 'Abierto' || !d.ahora) return;
    const desfase = aMs(d.ahora) - Date.now();   // reloj del servidor menos el de esta computadora
    const eventos = d.partidos.flatMap((p) => (p.situacion === 'programado' ? [aMs(`${p.fecha} ${p.inicio}`)]
      : p.situacion === 'en_juego' ? [aMs(`${p.fecha} ${p.fin}`)] : []));
    if (!eventos.length) return;
    const espera = Math.min(...eventos) - (Date.now() + desfase) + 2000;
    if (espera > 6 * 3600 * 1000) return;
    const id = estado.idDetalle;
    temporizador = setTimeout(() => {
      if (estado.idDetalle !== id || $('torneoDetalle').hidden) return;
      if (document.hidden || document.querySelector('dialog[open]')) { temporizador = setTimeout(programarRecarga, 30000); return; }
      recargarDetalle();
    }, Math.max(1000, espera));
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && estado.idDetalle && !$('torneoDetalle').hidden) programarRecarga();
  });

  /* ---------- Sortear calendario (un clic, con el formato guardado en el torneo) ---------- */
  const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  /** "Liga a una vuelta + liguilla de 8 · sáb y dom de 09:00 a 14:00 · desde el sáb 5 dic" */
  function textoDelPlan(plan) {
    const que = plan.formato === K.COPA ? 'Eliminación directa'
      : `Liga ${plan.idaVuelta ? 'ida y vuelta' : 'a una vuelta'}${plan.clasificados ? ` + liguilla de ${plan.clasificados}` : ''}`;
    const dias = [...plan.dias].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((x) => DIAS_CORTOS[x]);   // lunes primero
    const diasTexto = dias.length > 1 ? `${dias.slice(0, -1).join(', ')} y ${dias[dias.length - 1]}` : dias[0];
    return `${que} · ${diasTexto} de ${plan.horaInicio} a ${plan.horaFin} · desde el ${diaMes(plan.desde).toLowerCase()}`;
  }

  /** Por qué no se puede sortear todavía (o null). */
  function motivoSinSorteo(d) {
    const t = d.torneo;
    if (t.estado !== 'Abierto') return `El torneo está ${t.estado.toLowerCase()}; ya no se sortea su calendario.`;
    if (d.inscritos.length < 2) return 'Inscribe al menos 2 equipos (Editar torneo) para hacer el sorteo.';
    if (estado.previa && estado.previa.id === t.idTorneo && estado.previa.error) return estado.previa.error;
    return null;
  }

  /** Torneo sin partidos: con formato guardado sortea con un clic; sin formato, abre Editar torneo en esa sección. */
  function botonSortear(d, clase = 'boton boton--primario') {
    const plan = d.torneo.plan;
    const motivo = motivoSinSorteo(d);
    const boton = h('button', {
      class: clase, type: 'button', disabled: motivo && (plan || d.torneo.estado !== 'Abierto') ? true : null, dataset: { sortear: '1' },
      title: motivo || (plan ? `Arma todos los partidos: ${textoDelPlan(plan)}` : 'Primero elige el formato y cuándo se juega (Editar torneo)'),
      onclick: () => (plan ? sortearAhora(boton) : abrirPanel(d, null, { enfocarPlan: true }))
    }, ic('dados'), 'Sortear calendario');
    return boton;
  }

  async function sortearAhora(boton) {
    const d = estado.detalle;
    document.querySelectorAll('[data-sortear]').forEach((b) => ocupado(b, true, 'Sorteando…'));
    const r = await api('POST', `/api/admin/torneos/${d.torneo.idTorneo}/calendario`, {});
    document.querySelectorAll('[data-sortear]').forEach((b) => ocupado(b, false));
    if (!r.ok) { aviso(r.datos.mensaje, 'error', 9000); return; }
    aviso(r.datos.mensaje, 'exito', 9000);
    estado.jornada = 'todas';
    estado.previa = null;
    if (boton) boton.blur();
    recargarDetalle();
  }

  /** Lo que hará el sorteo (fechas reales, con las canchas ya ocupadas): se pide al servidor sin guardar nada. */
  async function pedirPreviaDelPlan() {
    const d = estado.detalle;
    const t = d.torneo;
    if (!t.plan || d.calendario || d.partidos.some((p) => p.estado !== 'Cancelado') || t.estado !== 'Abierto' || d.inscritos.length < 2) return;
    const id = t.idTorneo;
    const r = await api('GET', `/api/admin/torneos/${id}/calendario/previa`);
    if (estado.idDetalle !== id || !estado.detalle || estado.detalle.torneo.idTorneo !== id) return;
    estado.previa = r.ok && r.datos.puede ? { id, resumen: r.datos.resumen } : { id, error: r.datos.mensaje };
    const destino = $('avisoPrevia');
    if (destino) destino.replaceChildren(...textoPrevia(estado.previa));
    if (estado.previa.error && $('avisoPreviaTitulo')) {
      $('avisoPreviaTitulo').textContent = 'Falta algo para sortear. ';
      $('avisoPreviaTitulo').closest('.aviso-resultado').classList.remove('aviso-resultado--verde');
    }
    const motivo = motivoSinSorteo(estado.detalle);
    document.querySelectorAll('[data-sortear]').forEach((b) => { b.disabled = Boolean(motivo); b.title = motivo || b.title; });
    // Si algo del formato no deja sortear, el aviso ofrece ir directo a corregirlo
    const enAviso = document.querySelector('#torneoDetalle .aviso-resultado [data-sortear]');
    if (motivo && enAviso) {
      enAviso.replaceWith(h('button', { class: 'boton boton--primario', type: 'button', onclick: () => abrirPanel(estado.detalle, null, { enfocarPlan: true }) },
        icono('editar'), 'Corregir formato'));
    }
  }

  function textoPrevia(p) {
    if (!p) return [h('span', { class: 'texto-tenue' }, 'Calculando fechas…')];
    if (p.error) return [h('span', { class: 'texto-rojo' }, p.error)];
    const r = p.resumen;
    const t = estado.detalle.torneo;
    const cuando = r.primera === r.ultima ? `el ${diaLargo(r.primera).toLowerCase()}` : `del ${diaLargo(r.primera).toLowerCase()} al ${diaLargo(r.ultima).toLowerCase()}`;
    const piezas = [r.formato === K.LIGA
      ? `Se crearán ${r.partidos} partidos en ${r.rondas} jornadas, ${cuando}.`
      : `${r.primeraFase}: ${r.partidos} partido${r.partidos === 1 ? '' : 's'} ${cuando}; las siguientes rondas se programan solas.`];
    if (r.alarga) piezas.push(` La fecha de fin se moverá del ${diaMes(t.fin).toLowerCase()} al ${diaMes(r.nuevaFin).toLowerCase()} para que quepan.`);
    return [h('span', null, ...piezas)];
  }

  /** Aviso arriba de la tabla: resultados pendientes, torneo por cerrar, finalizado o cancelado. */
  function avisoDelEstado(d) {
    const t = d.torneo, R = d.resumen;
    const caja = (clase, iconoNombre, ...contenido) => h('div', { class: `aviso-resultado ${clase}` },
      h('span', { class: 'aviso-resultado__icono' }, ic(iconoNombre)), ...contenido);
    if (t.estado === 'Cancelado') {
      return caja('aviso-resultado--rojo', 'cancelado', h('p', null, h('strong', null, 'Torneo cancelado. '),
        'Se conserva como historial: ya no se programan partidos ni se capturan resultados. Para reactivarlo, edítalo y márcalo como Abierto.'));
    }
    const cal = d.calendario;
    if (t.estado === 'Finalizado') {
      const campeon = cal && cal.campeon ? `Campeón: ${cal.campeon.nombre}. ` : R.lider ? `Campeón: ${R.lider.nombre} con ${R.lider.pts} puntos. ` : '';
      return caja('aviso-resultado--verde', 'trofeo', h('p', null, h('strong', null, 'Torneo finalizado. '),
        campeon, 'Para corregir un resultado, edítalo y cámbialo a Abierto.'));
    }
    // Torneo sin partidos: listo para sortear (o falta elegir el formato)
    if (!cal && t.estado === 'Abierto' && !d.partidos.some((p) => p.estado !== 'Cancelado')) {
      if (!t.plan) {
        return caja('aviso-resultado--azul', 'dados', h('p', null, h('strong', null, 'Falta elegir el formato. '),
          'En Editar torneo elige Liga o Eliminación directa y cuándo se juega; después el sorteo del calendario es de un clic.'),
        h('button', { class: 'boton boton--primario', type: 'button', onclick: () => abrirPanel(d, null, { enfocarPlan: true }) }, icono('editar'), 'Elegir formato'));
      }
      const previa = estado.previa && estado.previa.id === t.idTorneo ? estado.previa : null;
      return caja('aviso-resultado--verde', 'dados', h('p', null, h('strong', { id: 'avisoPreviaTitulo' }, d.inscritos.length < 2 ? 'Faltan equipos. ' : 'Listo para sortear. '),
        `${textoDelPlan(t.plan)}. `,
        d.inscritos.length < 2 ? h('span', null, 'Inscribe al menos 2 equipos en Editar torneo.') : h('span', { id: 'avisoPrevia' }, ...textoPrevia(previa))),
      botonSortear(d));
    }
    if (R.sinResultado) {
      const p = R.pendiente;
      return caja('', 'alerta',
        h('p', null, h('strong', null, `Falta capturar ${R.sinResultado} resultado${R.sinResultado === 1 ? '' : 's'}. `),
          `${p.local} vs ${p.visitante} se jugó el ${diaLargo(p.fecha).toLowerCase()} a las ${p.inicio} (${p.cancha}). ` +
          (K.esEliminatoria(p.fase) ? 'En cuanto lo registres se sabe quién avanza.' : 'La tabla se actualiza en cuanto lo registres.')),
        h('button', { class: 'boton boton--primario', type: 'button', onclick: () => abrirResultado(p.idJuego) }, icono('balon'), 'Registrar resultado'));
    }
    if (cal && cal.pendiente && cal.siguiente.tipo === 'generar') {
      return caja('', 'alerta', h('p', null, h('strong', null, `${cal.siguiente.fase}: falta programarla. `),
        `No se pudo programar sola porque ${cal.pendiente.motivo} Elige otros días u horarios.`),
      h('button', { class: 'boton boton--primario', type: 'button', onclick: () => abrirSiguienteRonda() }, ic('llaves'), `Programar ${cal.siguiente.fase}`));
    }
    if (cal && cal.campeon) {
      return caja('aviso-resultado--verde', 'trofeo', h('p', null, h('strong', null, `¡${cal.campeon.nombre} es campeón! `),
        'Ya se jugaron todas las rondas. Edita el torneo y márcalo como Finalizado para cerrarlo.'),
      h('button', { class: 'boton boton--primario', type: 'button', onclick: () => abrirPanel(d) }, icono('editar'), 'Finalizar torneo'));
    }
    if (R.enJuego) {
      const p = R.jugandose;
      return caja('aviso-resultado--azul', 'balon', h('p', null, h('strong', null, `En juego ahora: ${p.local} vs ${p.visitante}. `),
        `${p.cancha}, de ${p.inicio} a ${p.fin}. Ya puedes registrar el resultado; si un equipo no llegó, márcalo como default.`),
      h('button', { class: 'boton boton--primario', type: 'button', onclick: () => abrirResultado(p.idJuego) }, icono('balon'), 'Registrar resultado'));
    }
    if (t.fase === 'Por cerrar') {
      return caja('aviso-resultado--azul', 'bandera', h('p', null, h('strong', null, 'Ya pasó la fecha de fin. '),
        'Si ya se jugaron todos los partidos, edita el torneo y márcalo como Finalizado para declarar al campeón.'));
    }
    return null;
  }

  /* ---------- Clasificación ---------- */
  const FORMA = { V: ['v', 'check', 'Ganó'], E: ['e', 'menos', 'Empató'], D: ['d', 'x', 'Perdió'] };
  function forma(resultados) {
    const chips = resultados.map((r) => h('i', { class: FORMA[r][0], title: FORMA[r][2] }, ic(FORMA[r][1])));
    while (chips.length < 5) chips.push(h('i', { class: 'n', title: 'Por jugar' }));
    return h('span', { class: 'forma', 'aria-label': resultados.length ? `Últimos resultados: ${resultados.map((r) => FORMA[r][2]).join(', ')}` : 'Sin partidos jugados' }, chips);
  }

  function tarjetaClasificacion() {
    const d = estado.detalle;
    const tabla = d.clasificacion[estado.vista];
    const lider = C.lider(d.clasificacion.general);
    const campeon = d.torneo.estado === 'Finalizado';
    const segmentos = h('div', { class: 'segmentos-jornada', role: 'group', 'aria-label': 'Vista de la tabla' },
      ...[['general', 'General'], ['local', 'Local'], ['visita', 'Visita']].map(([v, texto]) => h('button', {
        type: 'button', 'aria-pressed': String(estado.vista === v),
        title: v === 'general' ? 'Todos los partidos' : v === 'local' ? 'Solo partidos como local' : 'Solo partidos como visitante',
        onclick: () => { estado.vista = v; pintarDetalle(); }
      }, texto)));

    // Liga con liguilla: los N primeros (vista general) están en zona de liguilla
    const cal = d.calendario;
    const zona = cal && cal.formato === K.LIGA && estado.vista === 'general' ? cal.clasificados : 0;
    const filas = tabla.map((f) => {
      const esLider = estado.vista === 'general' && lider && f.idEquipo === lider.idEquipo && !(cal && cal.campeon);
      const clases = [esLider ? 'lider' : null, zona && f.pos <= zona ? 'zona-liguilla' : null, zona && f.pos === zona ? 'zona-liguilla--corte' : null].filter(Boolean);
      return h('tr', { class: clases.join(' ') || null },
        h('td', { class: 'pos' }, String(f.pos)),
        h('td', null, h('div', { class: 'celda-club' }, avatar(f.nombre), h('strong', null, f.nombre),
          esLider ? h('span', { class: 'lider-tag' }, ic('trofeo'), campeon ? 'Campeón' : 'Líder') : null)),
        h('td', { class: 'c' }, String(f.pj)), h('td', { class: 'c' }, String(f.v)), h('td', { class: 'c' }, String(f.e)),
        h('td', { class: 'c' }, String(f.d)), h('td', { class: 'c' }, String(f.gf)), h('td', { class: 'c' }, String(f.gc)),
        h('td', { class: 'c' }, dg(f.dg)), h('td', { class: 'c pts' }, String(f.pts)), h('td', { class: 'c' }, forma(f.forma)));
    });

    const leyendaForma = (r) => [h('span', { class: 'forma forma--leyenda' }, h('i', { class: FORMA[r][0] }, ic(FORMA[r][1]))), h('span', null, FORMA[r][2])];
    return h('article', { class: 'tarjeta' },
      h('div', { class: 'tarjeta__cabeza' },
        h('div', null, h('h2', null, 'Clasificación'),
          h('p', null, cal && cal.formato === K.LIGA
            ? `Fase regular · se calcula sola con los resultados · ${d.partidos.filter((p) => !K.esEliminatoria(p.fase) && p.estado === 'Finalizado').length} de ${d.partidos.filter((p) => !K.esEliminatoria(p.fase) && p.estado !== 'Cancelado').length} partidos`
            : `Se calcula sola con los resultados registrados · ${d.resumen.jugados} de ${d.resumen.partidos} partidos`)),
        segmentos),
      h('div', { class: 'tabla-contenedor' },
        h('table', { class: 'tabla-posiciones' },
          h('thead', null, h('tr', null, h('th', { class: 'c' }, '#'), h('th', null, 'Equipo'),
            ...['PJ', 'V', 'E', 'D', 'GF', 'GC', 'DG'].map((x) => h('th', { class: 'c' }, x)),
            h('th', { class: 'c pts-th' }, 'Pts'), h('th', { class: 'c' }, 'Últimos 5'))),
          h('tbody', null, ...(filas.length ? filas : [filaVacia(11, 'Inscribe equipos (Editar torneo) para ver la tabla de posiciones.')])))),
      h('div', { class: 'leyenda-tabla' },
        zona ? h('span', { class: 'leyenda-zona' }, h('i', { 'aria-hidden': 'true' }), `Zona de liguilla: los ${zona} primeros`) : null,
        h('span', null, h('b', null, 'PJ'), ' jugados'), h('span', null, h('b', null, 'V'), ' victorias'),
        h('span', null, h('b', null, 'E'), ' empates'), h('span', null, h('b', null, 'D'), ' derrotas'),
        h('span', null, h('b', null, 'GF/GC'), ' goles a favor / en contra'), h('span', null, h('b', null, 'DG'), ' diferencia'),
        h('span', null, h('b', null, 'Pts'), ' V×3 + E×1'),
        h('span', { class: 'leyenda-tabla__forma' }, ...leyendaForma('V'), ...leyendaForma('E'), ...leyendaForma('D')),
        h('span', null, '(el más reciente a la derecha) · Desempate: Pts → DG → GF')));
  }

  /* ---------- Cuadro de la liguilla / eliminación directa ---------- */
  const diaMes = (iso) => { const f = F.aFecha(iso); return `${F.DIAS_CORTOS[f.getDay()]} ${f.getDate()} ${F.MESES_CORTOS[f.getMonth()]}`; };

  function ladoCuadro(lado, p, esLocal) {
    if (!lado.idEquipo) {
      return h('div', { class: 'llave__equipo llave__equipo--vacio' }, h('span', { class: 'llave__nombre' }, lado.texto || 'Por definir'));
    }
    const terminado = p && p.situacion === 'finalizado';
    const gana = terminado && p.ganador === lado.idEquipo;
    const pierde = terminado && p.ganador && !gana;
    const goles = terminado ? (esLocal ? p.golesLocal : p.golesVisitante) : null;
    const pen = terminado && p.penalesLocal !== null && p.penalesLocal !== undefined ? (esLocal ? p.penalesLocal : p.penalesVisitante) : null;
    return h('div', { class: `llave__equipo${gana ? ' gana' : ''}${pierde ? ' pierde' : ''}` },
      lado.semilla ? h('span', { class: 'llave__semilla', title: `${lado.semilla}° lugar de la tabla` }, String(lado.semilla)) : null,
      avatar(lado.nombre),
      h('span', { class: 'llave__nombre' }, lado.nombre),
      goles !== null ? h('span', { class: 'llave__goles' }, String(goles), pen !== null ? h('small', null, `(${pen})`) : null) : null);
  }

  function tarjetaCuadro() {
    const d = estado.detalle;
    const cal = d.calendario;
    const cuadro = cal.cuadro;
    const abierto = d.torneo.estado === 'Abierto';
    const columnas = cuadro.rondas.map((r) => {
      const fechas = r.llaves.map((l) => l.partido && l.partido.fecha).filter(Boolean).sort();
      const cuando = !fechas.length ? (cuadro.proyeccion ? 'Proyección' : 'Por programar')
        : fechas[0] === fechas[fechas.length - 1] ? diaMes(fechas[0]) : `${diaMes(fechas[0])} – ${diaMes(fechas[fechas.length - 1])}`;
      return h('div', { class: 'cuadro__ronda' },
        h('div', { class: 'cuadro__cabeza' }, h('strong', null, r.fase), h('small', null, cuando)),
        h('div', { class: 'cuadro__llaves' }, ...r.llaves.map((l) => {
          const p = l.partido;
          let pie = null;
          if (p) {
            pie = p.situacion === 'finalizado' ? (p.porDefault ? 'Ganado por default' : p.penalesLocal !== null && p.penalesLocal !== undefined ? 'Se definió en penales' : 'Final')
              : p.situacion === 'en_juego' ? 'En juego' : p.situacion === 'falta_resultado' ? 'Falta resultado' : `${diaMes(p.fecha)} · ${p.inicio} · ${p.cancha}`;
          }
          const accion = p && abierto && ['en_juego', 'falta_resultado', 'finalizado'].includes(p.situacion);
          return h('div', {
            class: `llave${p ? '' : ' llave--futura'}${accion ? ' llave--accion' : ''}${p && (p.situacion === 'en_juego' || p.situacion === 'falta_resultado') ? ' llave--pendiente' : ''}`,
            role: accion ? 'button' : null, tabindex: accion ? '0' : null,
            title: accion ? (p.situacion === 'finalizado' ? 'Editar resultado' : 'Registrar resultado') : null,
            onclick: accion ? () => abrirResultado(p.idJuego) : null,
            onkeydown: accion ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirResultado(p.idJuego); } } : null
          }, ladoCuadro(l.local, p, true), ladoCuadro(l.visitante, p, false), pie ? h('small', { class: 'llave__pie' }, pie) : null);
        })));
    });
    columnas.push(h('div', { class: 'cuadro__ronda cuadro__ronda--campeon' },
      h('div', { class: 'cuadro__cabeza' }, h('strong', null, 'Campeón'), h('small', null, cal.campeon ? '¡Felicidades!' : 'Por definir')),
      h('div', { class: 'cuadro__llaves' }, h('div', { class: `campeon${cal.campeon ? '' : ' campeon--pendiente'}` },
        ic('trofeo'), h('strong', null, cal.campeon ? cal.campeon.nombre : '¿Quién será?')))));
    const titulo = cal.formato === K.LIGA ? 'Liguilla' : 'Cuadro de eliminación';
    let sub;
    if (cuadro.proyeccion) sub = `Así se jugaría si la fase regular terminara hoy (los ${cal.clasificados} mejores de la tabla). Se programa sola al terminar la última jornada.`;
    else if (cal.formato === K.LIGA) sub = cal.clasificados > 2 ? 'Partido único. Si empatan en cuartos o semifinal avanza el mejor ubicado en la tabla; en la final, penales.' : 'Partido único. Si empatan, penales.';
    else sub = 'Partido único. Si empatan, se define en penales. Cada ronda se programa sola al terminar la anterior.';
    return h('article', { class: 'tarjeta' },
      h('div', { class: 'tarjeta__cabeza' }, h('div', null, h('h2', null, titulo), h('p', null, sub))),
      h('div', { class: 'cuadro-contenedor' }, h('div', { class: `cuadro${cuadro.proyeccion ? ' cuadro--proyeccion' : ''}` }, ...columnas)));
  }

  /* ---------- Cuerpo arbitral de cada partido ---------- */
  const PUESTO_TEXTO = { Central: 'Árbitro central', Lateral: 'Asistente lateral', Contralateral: 'Asistente contralateral', Cuarto: 'Cuarto árbitro' };

  /**
   * Fútbol 7: un renglón con el árbitro central. Fútbol 11: los cuatro puestos (central, lateral,
   * contralateral y cuarto árbitro), cada uno con su nombre y si ya confirmó.
   */
  function cuerpoArbitral(p, abierto) {
    const cuerpo = p.cuerpo && p.cuerpo.length ? p.cuerpo : [{ puesto: 'Central', ...(p.arbitro || { nombre: null, estado: null }) }];
    const cancelado = p.situacion === 'cancelado';
    const editable = abierto && p.situacion === 'programado' && window.Arbitros;
    const asignados = cuerpo.filter((a) => a.nombre && a.estado !== 'Rechazado');
    const confirmados = asignados.filter((a) => a.estado !== 'Pendiente').length;

    const renglon = (a) => {
      const vacio = !a.nombre || a.estado === 'Rechazado';
      const tipo = vacio ? 'vacio' : a.estado === 'Pendiente' ? 'pendiente' : 'confirmado';
      const estadoTexto = vacio ? (a.estado === 'Rechazado' ? `${a.nombre} rechazó` : 'Sin asignar')
        : tipo === 'pendiente' ? 'Por confirmar' : 'Confirmado';
      return h('li', { class: `arbitro arbitro--${tipo}${a.puesto === 'Central' ? ' arbitro--central' : ''}`,
        title: `${PUESTO_TEXTO[a.puesto]}: ${vacio ? estadoTexto : `${a.nombre} · ${estadoTexto.toLowerCase()}`}` },
      h('span', { class: 'arbitro__avatar', 'aria-hidden': 'true' }, vacio ? ic('persona') : iniciales(a.nombre)),
      h('span', { class: 'arbitro__datos' },
        h('strong', null, vacio ? 'Sin asignar' : a.nombre),
        h('small', null, PUESTO_TEXTO[a.puesto], a.estado === 'Rechazado' ? h('em', null, ` · ${a.nombre} rechazó`) : null)),
      cancelado || vacio ? null : h('span', { class: `arbitro__estado arbitro__estado--${tipo}`, title: estadoTexto },
        ic(tipo === 'pendiente' ? 'espera' : 'paloma'), h('span', null, estadoTexto)));
    };

    const varios = cuerpo.length > 1;
    const resumen = varios ? `${asignados.length} de ${cuerpo.length}`
      : asignados.length ? (confirmados ? 'Confirmado' : 'Por confirmar') : 'Sin asignar';
    const boton = editable ? h('button', {
      class: 'cuerpo-arbitral__editar', type: 'button',
      title: asignados.length ? 'Cambiar árbitros' : 'Asignar árbitros',
      onclick: () => window.Arbitros.editarPartido(p.idJuego, recargarDetalle)
    }, icono(asignados.length ? 'editar' : 'mas'), asignados.length ? 'Cambiar' : 'Asignar') : null;

    return h('section', { class: `cuerpo-arbitral${varios ? ' cuerpo-arbitral--completo' : ''}${!asignados.length && !cancelado ? ' cuerpo-arbitral--falta' : ''}`,
      'aria-label': 'Cuerpo arbitral' },
    h('div', { class: 'cuerpo-arbitral__cabeza' },
      h('span', { class: 'cuerpo-arbitral__titulo' }, icono('silbato'), varios ? 'Cuerpo arbitral' : 'Árbitro'),
      varios ? h('span', { class: 'cuerpo-arbitral__resumen', title: `${asignados.length} de ${cuerpo.length} asignados · ${confirmados} confirmado${confirmados === 1 ? '' : 's'}` }, resumen) : null,
      boton),
    h('ul', { class: 'cuerpo-arbitral__lista' }, ...cuerpo.map(renglon)));
  }

  /* ---------- Partidos por jornada ---------- */
  function tarjetaPartido(p) {
    const fin = p.situacion === 'finalizado';
    const elim = K.esEliminatoria(p.fase);
    const renglon = (nombre, goles, otros, lado, id) => {
      const gana = fin && (elim && p.ganador ? p.ganador === id : goles > otros);
      return h('div', { class: `equipo-marcador${gana ? ' gana' : ''}` },
        avatar(nombre),
        h('span', { class: 'nombre' }, nombre, h('span', { class: 'local-visita' }, lado)),
        fin ? h('span', { class: 'goles' }, String(goles)) : null,
        fin ? h('span', { class: gana ? 'marca-gana' : 'marca-vacia', title: gana ? 'Ganador' : null }) : null);
    };
    const ESTADOS = {
      finalizado: pill('Finalizado', 'etiqueta--gris'),
      falta_resultado: pill('Falta resultado', 'etiqueta--ambar'),
      en_juego: pill('En juego', 'etiqueta--verde etiqueta--vivo', 'Ya empezó: puedes registrar el resultado'),
      programado: pill('Programado', 'etiqueta--azul'),
      cancelado: pill('Cancelado', 'etiqueta--rojo')
    };
    const abierto = estado.detalle.torneo.estado === 'Abierto';
    let accion;
    if (p.situacion === 'finalizado') {
      accion = abierto
        ? h('button', { class: 'boton boton--secundario boton--chico', type: 'button', onclick: () => abrirResultado(p.idJuego) }, icono('editar'), 'Editar resultado')
        : h('span', null, p.porDefault ? 'Ganado por default' : 'Resultado final');
    } else if (p.situacion === 'falta_resultado' || p.situacion === 'en_juego') {
      accion = abierto
        ? h('button', { class: 'boton boton--primario boton--chico', type: 'button', onclick: () => abrirResultado(p.idJuego) }, icono('balon'), 'Registrar resultado')
        : h('span', null, 'Sin resultado');
    } else if (p.situacion === 'programado') {
      accion = h('span', { title: 'El botón para capturar el marcador aparece a la hora de inicio' }, `Resultado desde las ${p.inicio}`);
    } else {
      accion = h('span', null, 'No se jugó');
    }

    const arbitros = cuerpoArbitral(p, abierto);

    let nota = null;
    if (fin && p.porDefault) nota = h('p', { class: 'por-default' }, `Por default: ${p.golesLocal > p.golesVisitante ? p.visitante : p.local} no se presentó`);
    else if (fin && p.penalesLocal !== null && p.penalesLocal !== undefined) {
      nota = h('p', { class: 'por-default por-penales' }, `Penales ${p.penalesLocal}–${p.penalesVisitante}: avanza ${p.ganador === p.idLocal ? p.local : p.visitante}`);
    } else if (fin && elim && p.golesLocal === p.golesVisitante && p.ganador) {
      nota = h('p', { class: 'por-default por-penales' }, `Empate: avanza ${p.ganador === p.idLocal ? p.local : p.visitante} por estar mejor ubicado en la tabla`);
    }
    return h('article', { class: `partido${p.situacion === 'falta_resultado' && abierto ? ' partido--pendiente' : ''}${p.situacion === 'en_juego' ? ' partido--vivo' : ''}${p.situacion === 'cancelado' ? ' partido--cancelado' : ''}` },
      h('div', { class: 'partido__cabeza' },
        h('span', null, icono('reloj'), `${p.inicio} – ${p.fin} · `, h('span', { class: `celda-con-punto ${colorCancha(p.cancha)}` }, h('span', { class: 'anillo' }), p.cancha)),
        ESTADOS[p.situacion]),
      h('div', { class: 'partido__equipos' },
        renglon(p.local, p.golesLocal, p.golesVisitante, 'Local', p.idLocal),
        renglon(p.visitante, p.golesVisitante, p.golesLocal, 'Visita', p.idVisitante),
        nota),
      arbitros,
      h('div', { class: 'partido__pie partido__pie--accion' }, accion),
      h('div', { class: 'partido__pie' },
        h('span', { class: 'mono-folio' }, p.folio || 'Sin reserva'),
        h('span', null, p.folio ? (p.situacion === 'cancelado' ? 'Reserva cancelada' : 'Reserva de cancha automática') : '')));
  }

  function tarjetaPartidos() {
    const d = estado.detalle;
    const R = d.resumen;
    const cal = d.calendario;
    const abierto = d.torneo.estado === 'Abierto';
    const jornadas = [...new Set(d.partidos.map((p) => p.jornada))].sort((a, b) => a - b);
    const faseDe = (j) => (d.partidos.find((p) => p.jornada === j) || {}).fase || 'Regular';
    if (estado.jornada !== 'todas' && !jornadas.includes(estado.jornada)) estado.jornada = 'todas';
    const segmentos = jornadas.length > 1 ? h('div', { class: 'segmentos-jornada segmentos-jornada--envolver', role: 'group', 'aria-label': 'Jornada o ronda' },
      h('button', { type: 'button', 'aria-pressed': String(estado.jornada === 'todas'), onclick: () => { estado.jornada = 'todas'; pintarDetalle(); } }, 'Todas'),
      ...jornadas.map((j) => h('button', {
        type: 'button', 'aria-pressed': String(estado.jornada === j), title: K.etiqueta(j, faseDe(j)),
        onclick: () => { estado.jornada = j; pintarDetalle(); }
      }, K.etiquetaCorta(j, faseDe(j))))) : null;

    const regulares = jornadas.filter((j) => !K.esEliminatoria(faseDe(j))).length;
    const rondas = jornadas.length - regulares;
    const sub = !d.partidos.length ? 'Aún no hay partidos programados'
      : [`${R.partidos} partido${R.partidos === 1 ? '' : 's'}`,
        regulares ? `${regulares} jornada${regulares === 1 ? '' : 's'}` : null,
        rondas ? `${rondas} ronda${rondas === 1 ? '' : 's'} de eliminación` : null,
        cal ? null : d.formato,
        R.cancelados ? `${R.cancelados} cancelado${R.cancelados === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ');

    // Deshacer lo último que se sorteó (mientras no tenga resultados)
    const u = cal && cal.deshacer;
    const btnDeshacer = u && u.puede && abierto
      ? h('button', { class: 'boton boton--secundario boton--chico', type: 'button', onclick: deshacerUltima,
        title: u.primera ? 'Quita todos los partidos del sorteo para volver a sortear' : `Quita los partidos de ${u.fase} para corregir la ronda anterior` },
      ic('deshacer'), u.primera ? 'Deshacer sorteo' : `Deshacer ${u.fase}`) : null;

    const grupos = (estado.jornada === 'todas' ? jornadas : [estado.jornada]).map((j) => {
      const ps = d.partidos.filter((p) => p.jornada === j);
      const fase = faseDe(j);
      const validos = ps.filter((p) => p.situacion !== 'cancelado');
      const con = validos.filter((p) => p.situacion === 'finalizado').length;
      let chip;
      if (!validos.length) chip = pill('Cancelada', 'etiqueta--rojo');
      else if (con === validos.length) chip = pill('Jornada completa', 'etiqueta--verde');
      else if (validos.some((p) => p.situacion === 'falta_resultado')) chip = pill(`${con} de ${validos.length} con resultado`, 'etiqueta--ambar');
      else if (con) chip = pill(`${con} de ${validos.length} con resultado`, 'etiqueta--azul');
      else chip = pill('Por jugar', 'etiqueta--azul');
      const fechas = [...new Set(ps.map((p) => p.fecha))].sort();
      const cuando = fechas.length === 1 ? F.larga(fechas[0]) : `Del ${diaLargo(fechas[0])} al ${diaLargo(fechas[fechas.length - 1])}`;
      // En una liga con número impar de equipos, uno descansa cada jornada
      let descansa = null;
      if (cal && cal.formato === K.LIGA && !K.esEliminatoria(fase)) {
        const juegan = new Set(validos.flatMap((p) => [p.idLocal, p.idVisitante]));
        const libres = d.inscritos.filter((i) => !juegan.has(i.idEquipo)).map((i) => i.nombre);
        if (libres.length && validos.length) descansa = h('p', { class: 'descansa' }, `Descansa: ${libres.join(', ')}`);
      }
      return h('div', { class: 'jornada' },
        h('div', { class: 'jornada__cabeza' }, h('div', null, h('h3', null, K.etiqueta(j, fase)), h('p', null, cuando)), chip),
        h('div', { class: 'partidos-rejilla' }, ...ps.map(tarjetaPartido)),
        descansa);
    });

    let vacio;
    if (abierto && !cal) {
      vacio = d.inscritos.length < 2 ? 'Aún no hay partidos. Inscribe al menos 2 equipos (Editar torneo) y luego usa "Sortear calendario".'
        : d.torneo.plan ? 'Aún no hay partidos. Da clic en "Sortear calendario": arma todas las jornadas (o la eliminación directa) con fechas, horarios y canchas.'
          : 'Aún no hay partidos. Elige el formato en Editar torneo y después da clic en "Sortear calendario".';
    } else vacio = 'Este torneo no tiene partidos.';
    return h('article', { class: 'tarjeta' },
      h('div', { class: 'tarjeta__cabeza' }, h('div', null, h('h2', null, 'Partidos'), h('p', null, sub)),
        btnDeshacer || segmentos ? h('div', { class: 'acciones-partidos' }, segmentos, btnDeshacer) : null),
      ...(grupos.length ? grupos : [h('p', { class: 'vacio' }, vacio)]));
  }

  /* ---------- Equipos inscritos y su pago ---------- */
  const CLASE_PAGO = { Pagado: 'etiqueta--verde', 'Por validar': 'etiqueta--ambar', 'Con discrepancia': 'etiqueta--rojo', 'Sin pagar': 'etiqueta--rojo', 'Sin costo': 'etiqueta--gris' };
  function tarjetaInscritos() {
    const d = estado.detalle;
    const t = d.torneo;
    const filas = d.inscritos.map((i) => {
      let accion = null;
      if (!window.App.puede('pagos')) {
        accion = null;   // los cobros son del módulo Pagos (Administrador)
      } else if (i.pago === 'Sin pagar' && t.estado !== 'Cancelado') {
        accion = h('button', { class: 'boton boton--secundario boton--chico', type: 'button',
          onclick: () => window.Pagos.registrarInscripcion(t.idTorneo, i.idEquipo, recargarDetalle) }, icono('billete'), 'Registrar pago');
      } else if (i.pago === 'Por validar' || i.pago === 'Con discrepancia') {
        accion = h('button', { class: 'boton boton--secundario boton--chico', type: 'button',
          onclick: () => window.Pagos.buscar(i.nombre) }, icono('flecha'), 'Revisar en Pagos');
      }
      return fila(
        celda(h('div', { class: 'celda-club' }, avatar(i.nombre), h('div', null, h('strong', null, i.nombre), h('small', null, `Responsable: ${i.responsable}`)))),
        celda(F.corta(F.iso(new Date(i.fechaInscripcion))), 'texto-tenue'),
        celda(h('span', null, pill(i.pago, CLASE_PAGO[i.pago]),
          i.monto !== null ? h('small', { class: 'pago-detalle' }, `${dinero(i.monto)} · ${i.metodo}`) : null)),
        celda(i.partidos ? numero(i.partidos) : h('span', { class: 'texto-tenue' }, '0'), 'c'),
        celda(h('div', { class: 'celda-acciones' }, accion)));
    });
    return h('article', { class: 'tarjeta' },
      h('div', { class: 'tarjeta__cabeza' },
        h('div', null, h('h2', null, 'Equipos inscritos'),
          h('p', null, `${d.inscritos.length} equipo${d.inscritos.length === 1 ? '' : 's'} · ${t.costo === 0 ? 'inscripción gratis' : `inscripción de ${dinero(t.costo)} por equipo; los pagos aparecen en Pagos`}`)),
        h('button', { class: 'boton boton--secundario boton--chico', type: 'button', onclick: () => abrirPanel(d) }, icono('usuarios'),
          t.estado === 'Abierto' && !d.calendario ? 'Inscribir o quitar equipos' : 'Ver en Editar torneo')),
      h('div', { class: 'tabla-contenedor' },
        h('table', { class: 'tabla-inscritos' },
          h('thead', null, h('tr', null, h('th', null, 'Equipo'), h('th', null, 'Inscrito el'), h('th', null, 'Pago de inscripción'),
            h('th', { class: 'c' }, 'Partidos'), h('th', { class: 'a-der' }, 'Acción'))),
          h('tbody', null, ...(filas.length ? filas : [filaVacia(5, 'Aún no hay equipos inscritos.')])))));
  }

  /* ================================================================ */
  /*  PANEL AÑADIR / EDITAR TORNEO                                     */
  /* ================================================================ */
  const form = $('formTorneo');
  limpiarAlEscribir(form);

  async function cargarCatalogos() {
    const r = await api('GET', '/api/admin/torneos/catalogos');
    if (!r.ok) { aviso(r.datos.mensaje, 'error'); return false; }
    estado.catalogos = r.datos;
    return true;
  }

  /**
   * detalle = respuesta de GET /torneos/:id (editar) o null (nuevo). alCrear(torneo) se llama al crear.
   * enfocarPlan: abre el panel directo en "Formato y calendario".
   */
  async function abrirPanel(detalle, alCrear = null, { enfocarPlan = false } = {}) {
    if (!(await cargarCatalogos())) return;
    estado.editando = detalle;
    estado.alCrear = alCrear;
    form.reset();
    limpiarErrores(form);
    const nuevo = !detalle;
    const t = detalle ? detalle.torneo : null;
    const conPartidos = detalle ? detalle.partidos.length > 0 : false;
    const pagados = detalle ? detalle.inscritos.filter((i) => i.idPago).length : 0;

    $('dlgTorneoKicker').textContent = nuevo ? 'Nuevo registro' : 'Editar registro';
    $('dlgTorneoTitulo').textContent = nuevo ? 'Añadir torneo' : 'Editar torneo';
    $('dlgTorneoSub').textContent = nuevo ? 'Registra un nuevo torneo del deportivo' : t.nombre;
    $('btnGuardarTorneo').textContent = nuevo ? 'Añadir torneo' : 'Guardar cambios';
    $('toNota').hidden = !nuevo;
    $('toEstadoNuevo').hidden = !nuevo;
    $('toEstados').hidden = nuevo;

    // Modalidades con sus canchas activas
    $('toModalidades').replaceChildren(...estado.catalogos.tipos.map((tp) => h('label', { class: 'opcion-tarjeta' },
      h('input', { type: 'radio', name: 'idTipo', value: String(tp.id), disabled: (conPartidos && t.idTipo !== tp.id) || null }),
      h('span', { class: `mosaico ${mosaicoModalidad(tp.nombre)}` }, ic('trofeo')),
      h('span', null, h('strong', null, tp.nombre),
        h('small', { class: tp.canchas.length ? null : 'texto-ambar' }, tp.canchas.length ? tp.canchas.join(' · ') : 'Sin canchas activas')))));

    const el = form.elements;
    if (t) {
      el.nombre.value = t.nombre;
      const radio = form.querySelector(`input[name="idTipo"][value="${t.idTipo}"]`);
      if (radio) radio.checked = true;
      el.fechaInicio.value = t.inicio;
      el.fechaFin.value = t.fin;
      el.costo.value = t.costo.toFixed(2);
      form.querySelector(`input[name="estado"][value="${t.estado}"]`).checked = true;
    } else {
      const unico = estado.catalogos.tipos.filter((tp) => tp.canchas.length);
      if (unico.length === 1) form.querySelector(`input[name="idTipo"][value="${unico[0].id}"]`).checked = true;
    }
    el.costo.disabled = pagados > 0;
    $('toCostoAyuda').textContent = pagados > 0
      ? `${pagados} equipo(s) ya pagaron la inscripción; el costo ya no se puede cambiar.`
      : 'Se cobra a cada equipo al inscribirlo y aparece en Pagos. Escribe 0 si es gratis.';
    $('toModalidadAyuda').hidden = !conPartidos;

    // Equipos
    const inscritos = new Map((detalle ? detalle.inscritos : []).map((i) => [i.idEquipo, i]));
    const sorteado = Boolean(detalle && detalle.calendario);
    $('toBuscarEquipo').value = '';
    $('toListaEquipos').replaceChildren(...(estado.catalogos.equipos.length ? estado.catalogos.equipos.map((q) => {
      const i = inscritos.get(q.id);
      const bloqueado = (i && i.bloqueado) || sorteado;
      const nota = i ? [i.pago !== 'Sin costo' ? i.pago : null, i.partidos ? `${i.partidos} partido(s)` : null].filter(Boolean).join(' · ') : '';
      return h('label', {
        dataset: { nombre: V.sinAcentos(q.nombre) },
        title: sorteado ? 'Ya se hizo el sorteo del calendario: los equipos ya no cambian.'
          : bloqueado ? `${q.nombre} ya tiene ${i.idPago ? 'pago' : 'partidos'} en este torneo; no se puede quitar.` : null
      },
      h('input', { type: 'checkbox', value: String(q.id), checked: Boolean(i) || null, disabled: bloqueado || null }),
      avatar(q.nombre), h('span', { class: 'lista-check__nombre' }, q.nombre),
      nota ? h('small', null, nota) : null);
    }) : [h('p', { class: 'vacio vacio--chico' }, 'No hay equipos registrados. Agrégalos en Equipos.')]));
    $('toEquiposAyuda').textContent = nuevo ? 'También puedes inscribirlos después desde Editar torneo.'
      : sorteado ? 'Ya se hizo el sorteo del calendario: los equipos ya no cambian. Si aún no hay resultados, deshaz el sorteo en Partidos.'
        : 'Los equipos con pago o con partidos en este torneo no se pueden quitar.';

    // Fechas: el calendario no deja elegir días que ya pasaron
    el.fechaInicio.min = estado.catalogos.hoy;
    // Nombre repetido: se revisa mientras se escribe
    estado.nombre = { repetido: false, turno: estado.nombre.turno + 1 };
    ponerRepetido(null);
    prepararPlan(detalle);

    actualizarContador();
    actualizarDuracion();
    actualizarSeleccionados();
    actualizarAvisoEstado();
    actualizarFechasMinimas();
    actualizarPlan();
    $('dlgTorneo').showModal();
    if (enfocarPlan && !estado.plan.bloqueado) {
      const seccion = $('toPlan');
      seccion.scrollIntoView({ block: 'start' });
      seccion.classList.add('seccion-plan--resaltar');
      setTimeout(() => seccion.classList.remove('seccion-plan--resaltar'), 1600);
      const primero = form.querySelector('input[name="formato"]:checked') || form.querySelector('input[name="formato"]');
      if (primero) primero.focus({ preventScroll: true });
    } else el.nombre.focus();
  }

  /* ---------- Nombre repetido (mientras se escribe) ---------- */
  let esperaNombre = null;
  /** El botón de guardar se apaga mientras el nombre ya exista en otro torneo. */
  function ponerRepetido(mensaje) {
    estado.nombre.repetido = Boolean(mensaje);
    const salida = $('toNombreAviso');
    salida.hidden = !mensaje;
    salida.replaceChildren(...(mensaje ? [icono('alerta'), h('span', null, mensaje)] : []));
    form.elements.nombre.classList.toggle('input--repetido', Boolean(mensaje));
    form.elements.nombre.setAttribute('aria-invalid', mensaje ? 'true' : 'false');
    const boton = $('btnGuardarTorneo');
    boton.disabled = Boolean(mensaje);
    boton.title = mensaje ? 'Ese nombre ya está en uso: escribe otro para poder guardar.' : '';
  }

  function revisarNombre() {
    clearTimeout(esperaNombre);
    const turno = ++estado.nombre.turno;
    const valor = form.elements.nombre.value.trim();
    if (valor.length < 3) { ponerRepetido(null); return; }
    // Al instante con los torneos ya cargados (sin distinguir mayúsculas ni acentos, como el servidor)…
    const idActual = estado.editando ? estado.editando.torneo.idTorneo : 0;
    const clave = V.sinAcentos(valor).toLowerCase();
    const igual = ((estado.lista && estado.lista.torneos) || []).find((t) => t.idTorneo !== idActual && V.sinAcentos(t.nombre).toLowerCase() === clave);
    if (igual) ponerRepetido(`Ya existe un torneo llamado "${igual.nombre}". Escribe otro nombre.`);
    // …y se confirma con el servidor (la lista puede no estar al día)
    esperaNombre = setTimeout(async () => {
      const r = await api('GET', `/api/admin/torneos/nombre-disponible?nombre=${encodeURIComponent(valor)}${idActual ? `&id=${idActual}` : ''}`);
      if (turno !== estado.nombre.turno || !$('dlgTorneo').open) return;
      if (r.ok) ponerRepetido(r.datos.disponible ? null : r.datos.mensaje);
    }, 250);
  }

  /** Fin: no antes de hoy ni del inicio. Primer día de juego: dentro de las fechas del torneo. */
  function actualizarFechasMinimas() {
    const el = form.elements;
    const hoy = estado.catalogos.hoy;
    const ini = V.fechaReal(el.fechaInicio.value) ? el.fechaInicio.value : '';
    el.fechaFin.min = ini && ini > hoy ? ini : hoy;
    const desdeMin = ini && ini > hoy ? ini : hoy;
    el.desde.min = desdeMin;
    el.desde.max = el.alargar.checked || !V.fechaReal(el.fechaFin.value) ? '' : el.fechaFin.value;
    // Si el primer día no se ha tocado, sigue a la fecha de inicio
    if (!estado.plan.desdeManual && ini) el.desde.value = ini < hoy ? hoy : ini;
  }

  /* ---------- Formato y calendario (se guarda con el torneo; el sorteo es de un clic) ---------- */
  const OPCIONES_LIGUILLA = [[0, 'Sin liguilla'], [2, 'Final'], [4, 'Semis'], [8, 'Cuartos'], [16, 'Octavos']];
  const AYUDA_LIGUILLA = {
    0: 'Sin liguilla: el campeón es el primer lugar de la tabla al terminar las jornadas.',
    2: 'Final entre el 1° y el 2° de la tabla.',
    4: 'Los 4 primeros: semifinal (1° vs 4°, 2° vs 3°) y final.',
    8: 'Los 8 primeros: cuartos (1° vs 8°, 2° vs 7°, 3° vs 6°, 4° vs 5°), semifinal y final. En cada ronda se reacomodan: el mejor que siga vivo contra el peor.',
    16: 'Los 16 primeros: octavos (1° vs 16°, 2° vs 15°…), cuartos, semifinal y final, reacomodándose en cada ronda.'
  };
  const DIAS_JUEGO = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [0, 'Dom']];
  const textoDuracion = (m) => (m === 60 ? '1 hora' : m === 90 ? '1 h 30 min' : m === 120 ? '2 horas' : `${m} min`);
  const enPlan = (selector) => form.querySelector(`#toPlan ${selector}`);
  const planMarcados = (nombre) => [...form.querySelectorAll(`#toPlan input[name="${nombre}"]:checked`)].map((c) => Number(c.value));
  const planElegido = (nombre) => (enPlan(`input[name="${nombre}"]:checked`) || {}).value;
  const tipoElegido = () => {
    const radio = form.querySelector('input[name="idTipo"]:checked');
    return radio ? estado.catalogos.tipos.find((x) => x.id === Number(radio.value)) || null : null;
  };

  function prepararPlan(detalle) {
    const c = estado.catalogos;
    const t = detalle ? detalle.torneo : null;
    const vivos = detalle ? detalle.partidos.filter((p) => p.estado !== 'Cancelado').length : 0;
    const bloqueo = detalle && detalle.calendario
      ? `Ya se sorteó el calendario (${detalle.formato}). Para cambiar el formato o los horarios, primero usa "Deshacer sorteo" en Partidos (se puede mientras no haya resultados).`
      : vivos ? 'Este torneo ya tiene partidos programados a mano; el sorteo del calendario es para torneos sin partidos.' : null;
    estado.plan = { bloqueado: Boolean(bloqueo), desdeManual: false, duracionManual: false };
    $('toFormatoAyuda').textContent = detalle
      ? 'Elige uno para que "Sortear calendario" arme todos los partidos con un clic.'
      : 'Si eliges uno, aparecen sus opciones. Si no, el torneo se crea sin formato y lo puedes elegir después en Editar torneo.';
    $('toPlanBloqueado').hidden = !bloqueo;
    $('toPlanBloqueado').textContent = bloqueo || '';
    $('toPlanCampos').hidden = Boolean(bloqueo);

    const el = form.elements;
    opciones(el.duracion, c.duraciones.map((m) => ({ valor: m, texto: textoDuracion(m) })));
    const horas = [];
    for (let m = V.aMinutos(c.apertura); m <= V.aMinutos(c.cierre); m += 60) horas.push(`${String(m / 60).padStart(2, '0')}:00`);
    opciones(el.horaInicio, horas.slice(0, -1).map((x) => ({ valor: x, texto: x })));
    opciones(el.horaFin, horas.slice(1).map((x) => ({ valor: x, texto: x })));
    $('toDias').replaceChildren(...DIAS_JUEGO.map(([num, texto]) => h('label', { class: 'dia-chip', title: K.DIAS_SEMANA[num] },
      h('input', { type: 'checkbox', name: 'dias', value: String(num) }), h('span', null, texto))));
    $('toClasificados').replaceChildren(...OPCIONES_LIGUILLA.map(([k, texto]) => h('label', { title: AYUDA_LIGUILLA[k] },
      h('input', { type: 'radio', name: 'clasificados', value: String(k) }), h('span', null, texto))));

    const plan = t && t.plan;
    const tipo = tipoElegido();
    const marcar = (nombre, valor) => { const x = enPlan(`input[name="${nombre}"][value="${valor}"]`); if (x) x.checked = true; };
    if (plan) marcar('formato', plan.formato);
    marcar('idaVuelta', plan ? String(plan.idaVuelta) : 'false');
    const n = detalle ? detalle.inscritos.length : 0;
    marcar('clasificados', plan ? plan.clasificados : (n && n < 6 ? (n >= 3 ? 2 : 0) : n && n < 10 ? 4 : 8));
    const dias = plan ? plan.dias : [6];
    form.querySelectorAll('#toDias input').forEach((x) => { x.checked = dias.includes(Number(x.value)); });
    const duracion = plan ? plan.duracion : (tipo ? tipo.duracion : 60);
    el.duracion.value = String(duracion);
    el.horaInicio.value = plan ? plan.horaInicio : '09:00';
    el.horaFin.value = plan ? plan.horaFin : (duracion >= 120 ? '15:00' : '14:00');
    el.alargar.checked = plan ? Boolean(plan.alargar) : true;
    el.arbitros.checked = plan ? Boolean(plan.arbitros) : true;
    el.desde.value = plan ? plan.desde : (t ? t.inicio : '');
    estado.plan.desdeManual = Boolean(plan);
    estado.plan.duracionManual = Boolean(plan);
    estado.plan.desdeGuardado = plan ? plan.desde : null;
    pintarCanchasPlan(plan ? plan.canchas : null);
  }

  /** Canchas activas de la modalidad elegida (todas marcadas si no hay una elección previa). */
  function pintarCanchasPlan(seleccion) {
    const tipo = tipoElegido();
    const caja = $('toCanchas');
    if (!tipo) { caja.replaceChildren(h('p', { class: 'vacio vacio--chico' }, 'Elige la modalidad para ver sus canchas.')); return; }
    if (!tipo.listaCanchas.length) { caja.replaceChildren(h('p', { class: 'vacio vacio--chico' }, `No hay canchas activas de ${tipo.nombre}. Actívalas en Canchas.`)); return; }
    caja.replaceChildren(...tipo.listaCanchas.map((x) => h('label', { class: 'cancha-check' },
      h('input', { type: 'checkbox', name: 'canchas', value: String(x.id), checked: !seleccion || seleccion.includes(x.id) ? true : null }),
      h('span', { class: `celda-con-punto ${colorCancha(x.nombre)}` }, h('span', { class: 'anillo' }), x.nombre))));
  }

  /** Lo que se manda al servidor: solo el formato vacío si no se eligió ninguno. */
  function leerPlan() {
    const formato = planElegido('formato') || '';
    if (!formato) return { formato: '' };
    const el = form.elements;
    return {
      formato, idaVuelta: planElegido('idaVuelta') === 'true', clasificados: Number(planElegido('clasificados') || 0),
      desde: el.desde.value, dias: planMarcados('dias'), horaInicio: el.horaInicio.value, horaFin: el.horaFin.value,
      duracion: Number(el.duracion.value), canchas: planMarcados('canchas'), alargar: el.alargar.checked, arbitros: el.arbitros.checked
    };
  }

  /** Mismas reglas que el servidor (public/js/calendario.js). */
  function validarPlanLocal(datos) {
    const el = form.elements;
    const tipo = tipoElegido();
    const ctx = { inicio: V.fechaReal(el.fechaInicio.value) ? el.fechaInicio.value : '', fin: V.fechaReal(el.fechaFin.value) ? el.fechaFin.value : '',
      canchas: tipo ? tipo.listaCanchas.map((x) => x.id) : [] };
    const v = K.validarPlan(datos, ctx);
    if (v.datos && v.datos.desde !== estado.plan.desdeGuardado && V.fechaReal(v.datos.desde) && v.datos.desde < estado.catalogos.hoy) {
      v.errores.desde = 'Esa fecha ya pasó. Elige hoy o un día después.';
      v.ok = false;
    }
    return v;
  }

  /** Muestra las opciones del formato elegido, sus textos de ayuda y el resumen aproximado. */
  function actualizarPlan() {
    if (estado.plan.bloqueado) return;
    const formato = planElegido('formato');
    $('toOpcionesPlan').hidden = !formato;
    $('toQuitarFormato').hidden = !formato;
    $('toFormatoAyuda').hidden = Boolean(formato);
    $('toLiga').hidden = formato !== K.LIGA;
    $('toCopa').hidden = formato !== K.COPA;
    const n = seleccionados().length;
    if (formato === K.LIGA) {
      const ida = planElegido('idaVuelta') === 'true';
      const jornadas = (n % 2 ? n : n - 1) * (ida ? 2 : 1);
      $('toVueltasAyuda').textContent = (n >= 2 ? `Con ${n} equipos: ${jornadas} jornadas de ${Math.floor(n / 2)} partido${Math.floor(n / 2) === 1 ? '' : 's'}` +
        `${n % 2 ? ' (cada jornada descansa un equipo)' : ''}. ` : '') +
        (ida ? 'Cada pareja juega dos veces: una de local y otra de visitante.' : 'Cada equipo juega una vez contra cada rival.');
      $('toLiguillaAyuda').textContent = AYUDA_LIGUILLA[Number(planElegido('clasificados') || 0)];
    } else if (formato === K.COPA) {
      if (n >= 2) {
        const P = K.potenciaMenor(n);
        const previa = n - P;
        const rondas = [];
        if (previa) rondas.push('Ronda previa');
        for (let k = P; k >= 2; k /= 2) rondas.push(K.nombreRonda(k));
        $('toCopa').textContent = `Con ${n} equipos: ${rondas.join(' → ')}.` +
          (previa ? ` En la ronda previa juegan ${2 * previa} equipos (sorteados) y ${n - 2 * previa === 1 ? 'el otro pasa' : `los otros ${n - 2 * previa} pasan`} directo a ${K.nombreRonda(P) === 'Final' ? 'la final' : K.nombreRonda(P).toLowerCase()}.` : '') +
          ' Los empates se definen en penales.';
      } else {
        $('toCopa').textContent = 'Las llaves se sortean con los equipos inscritos. Si no son 2, 4, 8, 16…, primero se juega una ronda previa. Los empates se definen en penales.';
      }
    }
    actualizarFechasMinimas();
    resumenDelPlan();
  }

  const filaResumen = (iconoEl, titulo, detalle) => h('div', { class: 'resumen-sorteo__fila' }, iconoEl,
    h('div', null, h('strong', null, titulo), detalle ? h('small', null, detalle) : null));

  /**
   * Resumen aproximado (sin ver qué canchas ya están ocupadas): jornadas, partidos y fechas.
   * Las fechas exactas se calculan al sortear (también se ven dentro del torneo antes de dar clic).
   */
  function resumenDelPlan() {
    const caja = $('toResumenPlan');
    const datos = leerPlan();
    if (!datos.formato) { caja.replaceChildren(); return; }
    const v = validarPlanLocal(datos);
    if (!v.ok) { caja.replaceChildren(h('p', { class: 'resumen-sorteo__error' }, icono('alerta'), Object.values(v.errores)[0])); return; }
    const d = v.datos;
    const n = seleccionados().length;
    const el = form.elements;
    if (n < 2) {
      caja.replaceChildren(filaResumen(icono('usuarios'), 'Faltan equipos para el sorteo',
        'Selecciona al menos 2 equipos (o inscríbelos después en Editar torneo). El sorteo se hace con los inscritos.'));
      return;
    }
    const piezas = [];
    const liga = d.formato === K.LIGA;
    const rondas = K.primeraFase(d, Array.from({ length: n }, (_, i) => i + 1));
    const partidos = rondas.reduce((suma, r) => suma + r.cruces.length, 0);
    const porRonda = Math.max(...rondas.map((r) => r.cruces.length));
    const cap = K.capacidadPorDia(d);
    const diasRonda = K.diasParaRonda(porRonda, d);
    const inicio = V.fechaReal(el.fechaInicio.value) ? el.fechaInicio.value : d.desde;
    const fin = V.fechaReal(el.fechaFin.value) ? el.fechaFin.value : null;
    const limite = K.sumarDias(inicio, 365);
    const r = K.programar(rondas, { ...d, hasta: limite });
    if (!r.ok) {
      caja.replaceChildren(h('p', { class: 'resumen-sorteo__error' }, icono('alerta'),
        `No cabe ni en un año: elige más días de juego, más canchas o un horario más amplio.`));
      return;
    }
    const partesDia = diasRonda > 1 ? ` → cada ${liga ? 'jornada' : 'ronda'} ocupa ${diasRonda} días de juego` : '';
    piezas.push(filaResumen(ic(liga ? 'dados' : 'llaves'),
      liga ? `${rondas.length} jornadas · ${partidos} partidos` : `${rondas[0].fase}: ${partidos} partido${partidos === 1 ? '' : 's'}`,
      liga ? `${porRonda} partidos por jornada · caben ${cap} por día${partesDia}` : `Caben ${cap} partidos por día${partesDia}`));
    piezas.push(filaResumen(icono('calendario'), r.primera === r.ultima ? diaLargo(r.primera) : `Del ${diaLargo(r.primera)} al ${diaLargo(r.ultima)}`,
      liga ? 'Fase regular (fechas aproximadas)' : 'Primera ronda (fecha aproximada)'));
    // Rondas que siguen (liguilla o eliminatorias): cada una después de la anterior
    const futuras = K.rondasPorVenir(d, n);
    let ultima = r.ultima;
    if (futuras.length) {
      let desde = K.sumarDias(r.ultima, 1);
      let falso = -1;
      const textos = futuras.map((f) => {
        const cruces = Array.from({ length: f.partidos }, () => ({ idLocal: falso--, idVisitante: falso-- }));
        const x = K.programar([{ jornada: 0, fase: f.fase, cruces }], { ...d, desde, hasta: limite });
        if (!x.ok) return `${f.fase}: sin lugar`;
        desde = K.sumarDias(x.ultima, 1);
        ultima = x.ultima;
        return `${f.fase}: ${diaMes(x.primera)}`;
      });
      piezas.push(filaResumen(ic('trofeo'), liga ? 'Después, la liguilla' : 'Siguientes rondas', textos.join(' · ')));
    }
    if (fin && r.ultima > fin) {
      piezas.push(h('p', { class: `aviso-campo ${d.alargar ? 'aviso-campo--alerta' : 'aviso-campo--error'}` }, d.alargar
        ? `La fase ${liga ? 'regular' : 'inicial'} terminaría el ${diaLargo(r.ultima)}: la fecha de fin del torneo se moverá para que quepan todos los partidos.`
        : `No alcanza el tiempo: terminaría el ${diaLargo(r.ultima)} y el torneo acaba el ${diaLargo(fin)}. Marca "alargar" o elige más días de juego.`));
    } else if (fin && ultima > fin && !d.alargar) {
      piezas.push(h('p', { class: 'aviso-campo aviso-campo--alerta' }, `Las últimas rondas quedarían después del fin del torneo (${diaLargo(fin)}). Marca "alargar" o elige más días de juego.`));
    }
    if (liga && d.clasificados > n) {
      piezas.push(h('p', { class: 'aviso-campo aviso-campo--alerta' }, `Hay ${n} equipos seleccionados y la liguilla es de ${d.clasificados}: inscribe más equipos antes de sortear o elige una liguilla más chica.`));
    }
    if (liga && K.jornadasLiga(n, d.idaVuelta, d.clasificados) > K.MAX_JORNADAS) {
      piezas.push(h('p', { class: 'aviso-campo aviso-campo--alerta' }, `Con ${n} equipos serían ${K.jornadasLiga(n, d.idaVuelta, d.clasificados)} jornadas (máximo ${K.MAX_JORNADAS}). Usa solo ida o eliminación directa.`));
    }
    piezas.push(h('p', { class: 'texto-tenue texto-chico' }, 'Fechas aproximadas: al sortear se saltan los horarios que ya estén ocupados en las canchas. Dentro del torneo verás las fechas exactas antes de dar clic.'));
    caja.replaceChildren(...piezas);
  }

  function actualizarContador() {
    $('toContador').textContent = `${form.elements.nombre.value.length}/50`;
  }

  /** "Duración: 9 días · 2 fines de semana (sáb 12 dic – dom 20 dic)" */
  function actualizarDuracion() {
    const a = form.elements.fechaInicio.value, b = form.elements.fechaFin.value;
    const ok = V.fechaReal(a) && V.fechaReal(b) && b >= a && V.diasEntre(a, b) <= 366;
    $('toDuracion').hidden = !ok;
    if (!ok) return;
    const n = V.diasEntre(a, b);
    let fines = 0;
    for (let i = 0; i < n; i++) {
      const dia = F.aFecha(F.sumarDias(a, i)).getDay();
      if (dia === 6 || (dia === 0 && i === 0)) fines += 1;
    }
    const corto = (iso) => { const f = F.aFecha(iso); return `${F.DIAS_CORTOS[f.getDay()].toLowerCase()} ${f.getDate()} ${F.MESES_CORTOS[f.getMonth()]}`; };
    $('toDuracion').replaceChildren(icono('calendario'),
      `Duración: ${dias(n)}${fines ? ` · ${fines} fin${fines === 1 ? '' : 'es'} de semana` : ''} (${corto(a)} – ${corto(b)})`);
  }

  const seleccionados = () => [...$('toListaEquipos').querySelectorAll('input[type=checkbox]:checked')].map((c) => Number(c.value));
  function actualizarSeleccionados() {
    const n = seleccionados().length;
    $('toSeleccionados').textContent = `${n} seleccionado${n === 1 ? '' : 's'}`;
  }

  /** Lo que pasará al cambiar el estado (finalizar, cancelar o reabrir). */
  function actualizarAvisoEstado() {
    const d = estado.editando;
    const salida = $('toEstadoAviso');
    const marcado = form.querySelector('input[name="estado"]:checked');
    if (!d || !marcado || marcado.value === d.torneo.estado) { salida.hidden = true; return; }
    const R = d.resumen;
    const programados = R.sinResultado + R.porJugar;
    let texto = '', clase = 'aviso-campo';
    if (marcado.value === 'Finalizado') {
      if (programados) { texto = `Faltan ${programados} partido(s) sin resultado o por jugar. Registra sus resultados (o elimínalos en Árbitros) antes de finalizar.`; clase += ' aviso-campo--error'; }
      else if (!R.jugados) { texto = 'No se puede finalizar sin resultados. Si ya no se jugará, márcalo como Cancelado.'; clase += ' aviso-campo--error'; }
      else texto = `El campeón será ${R.lider.nombre} (primer lugar de la tabla).`;
    } else if (marcado.value === 'Cancelado') {
      texto = programados
        ? `Los ${programados} partido(s) sin resultado se cancelarán y las canchas de los que aún no se juegan quedarán libres.` +
          (R.porJugarPagados ? ` ${R.porJugarPagados} ya tienen pago: revisa la devolución en Pagos.` : '')
        : 'Ya no se podrán programar partidos ni capturar resultados.';
      clase += ' aviso-campo--alerta';
    } else {
      texto = 'El torneo se reabre. Los partidos cancelados no se reactivan; prográmalos de nuevo si hace falta.';
    }
    salida.className = clase;
    salida.textContent = texto;
    salida.hidden = false;
  }

  form.elements.nombre.addEventListener('input', () => { actualizarContador(); revisarNombre(); });
  ['fechaInicio', 'fechaFin'].forEach((n) => form.elements[n].addEventListener('change', () => { actualizarDuracion(); actualizarPlan(); }));
  // Formato y calendario
  $('toPlan').addEventListener('change', (e) => {
    const nombre = e.target.name;
    if (nombre === 'desde') estado.plan.desdeManual = true;
    if (nombre === 'duracion') {
      estado.plan.duracionManual = true;
      // Que el horario alcance para al menos un partido
      const el = form.elements;
      if (V.aMinutos(el.horaFin.value) - V.aMinutos(el.horaInicio.value) < Number(el.duracion.value)) {
        const fin = V.aMinutos(el.horaInicio.value) + Number(el.duracion.value);
        const texto = `${String(Math.ceil(fin / 60)).padStart(2, '0')}:00`;
        if ([...el.horaFin.options].some((o) => o.value === texto)) el.horaFin.value = texto;
      }
    }
    actualizarPlan();
  });
  $('toPlan').addEventListener('input', (e) => { if (e.target.name === 'desde') { estado.plan.desdeManual = true; resumenDelPlan(); } });
  $('toQuitarFormato').addEventListener('click', () => {
    form.querySelectorAll('#toPlan input[name="formato"]').forEach((x) => { x.checked = false; });
    actualizarPlan();
    const primero = form.querySelector('#toPlan input[name="formato"]');
    if (primero) primero.focus();
  });
  $('toModalidades').addEventListener('change', () => {
    if (estado.plan.bloqueado) return;
    const tipo = tipoElegido();
    pintarCanchasPlan(null);
    if (tipo && !estado.plan.duracionManual) {
      form.elements.duracion.value = String(tipo.duracion);
      form.elements.horaFin.value = tipo.duracion >= 120 ? '15:00' : '14:00';
    }
    actualizarPlan();
  });
  form.elements.costo.addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^\d.,]/g, ''); });
  $('toEstados').addEventListener('change', actualizarAvisoEstado);
  $('toListaEquipos').addEventListener('change', () => {
    actualizarSeleccionados();
    actualizarPlan();
    const salida = form.querySelector('[data-error="equipos"]');
    if (salida) salida.textContent = '';
  });
  $('toBuscarEquipo').addEventListener('input', () => {
    const texto = V.sinAcentos($('toBuscarEquipo').value.trim());
    $('toListaEquipos').querySelectorAll('label').forEach((l) => { l.hidden = Boolean(texto) && !l.dataset.nombre.includes(texto); });
  });
  // Enter en el buscador no envía el formulario
  $('toBuscarEquipo').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = estado.editando;
    const nuevo = !d;
    const tipo = form.querySelector('input[name="idTipo"]:checked');
    const cuerpo = {
      nombre: form.elements.nombre.value,
      idTipo: tipo ? tipo.value : '',
      fechaInicio: form.elements.fechaInicio.value,
      fechaFin: form.elements.fechaFin.value,
      costo: form.elements.costo.value,
      equipos: seleccionados()
    };
    if (!nuevo) cuerpo.estado = (form.querySelector('input[name="estado"]:checked') || {}).value || '';
    if (estado.nombre.repetido) return;   // el botón está apagado: el nombre ya existe
    const v = V.validarTorneo(cuerpo, { nuevo });
    const errores = { ...V.fechasPasadas(cuerpo, { hoy: estado.catalogos.hoy, antes: d ? { inicio: d.torneo.inicio, fin: d.torneo.fin } : null }), ...v.errores };
    // Formato y calendario (si se puede cambiar)
    const plan = estado.plan.bloqueado ? null : leerPlan();
    if (plan && plan.formato) Object.assign(errores, validarPlanLocal(plan).errores);
    if (!nuevo && !errores.equipos && cuerpo.estado !== 'Abierto') {
      const antes = new Set(d.inscritos.map((i) => i.idEquipo));
      if (v.datos.equipos.some((id) => !antes.has(id))) errores.equipos = 'Solo se pueden inscribir equipos mientras el torneo está Abierto.';
    }
    if (Object.keys(errores).length) return mostrarErrores(form, errores, 'Revisa los campos marcados.');

    if (!nuevo && v.datos.estado === 'Cancelado' && d.torneo.estado !== 'Cancelado') {
      const programados = d.resumen.sinResultado + d.resumen.porJugar;
      const ok = await confirmar(`¿Cancelar "${d.torneo.nombre}"?`, 'El torneo se conserva como historial.', 'Cancelar torneo', {
        lista: programados ? [`${programados} partido(s) sin resultado pasarán a Cancelado.`, 'Las canchas de los partidos que aún no se juegan quedarán libres.',
          ...(d.resumen.porJugarPagados ? [`${d.resumen.porJugarPagados} de esos partidos ya tienen pago: revisa la devolución en Pagos.`] : [])] : []
      });
      if (!ok) return;
    }

    const datos = { ...v.datos, costo: v.datos.costo, ...(plan || {}) };
    if (nuevo) delete datos.estado;
    const boton = $('btnGuardarTorneo');
    ocupado(boton, true, 'Guardando…');
    const r = nuevo ? await api('POST', '/api/admin/torneos', datos) : await api('PUT', `/api/admin/torneos/${d.torneo.idTorneo}`, datos);
    ocupado(boton, false);
    if (!r.ok) {
      if (r.datos.errores && /Ya existe un torneo/.test(r.datos.errores.nombre || '')) ponerRepetido(r.datos.errores.nombre);
      return mostrarErrores(form, r.datos.errores || {}, r.datos.mensaje);
    }
    $('dlgTorneo').close();
    aviso(r.datos.mensaje, 'exito', 6000);
    if (nuevo && estado.alCrear) {
      const alCrear = estado.alCrear;
      estado.alCrear = null;
      return alCrear(r.datos.torneo);
    }
    if (estado.idDetalle && !$('torneoDetalle').hidden) recargarDetalle();
    else if (location.hash.startsWith('#torneos')) cargarLista();
  });

  async function editarDesdeLista(id) {
    const r = await api('GET', `/api/admin/torneos/${id}`);
    if (!r.ok) return aviso(r.datos.mensaje, 'error');
    abrirPanel(r.datos);
  }

  $('btnNuevoTorneo').addEventListener('click', () => abrirPanel(null));

  /* ================================================================ */
  /*  REGISTRAR / EDITAR RESULTADO                                     */
  /* ================================================================ */
  const formR = $('formResultado');
  limpiarAlEscribir(formR);

  function abrirResultado(idJuego) {
    const d = estado.detalle;
    const p = d.partidos.find((x) => x.idJuego === idJuego);
    if (!p) return;
    formR.reset();
    limpiarErrores(formR);
    const editar = p.situacion === 'finalizado';
    const elim = K.esEliminatoria(p.fase);
    const formato = d.calendario ? d.calendario.formato : null;
    estado.resultado = { p, elim, desempate: elim && formato ? K.desempateDe(formato, p.fase) : null };
    $('dlgResultadoTitulo').textContent = editar ? 'Editar resultado' : 'Registrar resultado';
    $('dlgResultadoSub').textContent = `${d.torneo.nombre} · ${K.etiqueta(p.jornada, p.fase)} · ${diaLargo(p.fecha)}, ${p.inicio} · ${p.cancha}`;
    $('btnQuitarResultado').hidden = !editar;
    $('rsTablaBloque').hidden = elim;
    $('rsNota').textContent = elim
      ? 'Al guardar, el partido pasa a Finalizado y el ganador avanza. Si con eso se completa la ronda, la siguiente se programa sola. Cada cambio queda en la Bitácora.'
      : 'Al guardar, el partido pasa a Finalizado y la tabla, los goles y el líder se recalculan automáticamente. Si te equivocas, usa Editar resultado en el partido; cada cambio queda en la Bitácora.';
    $('rsPenLocal').textContent = p.local;
    $('rsPenVisitante').textContent = p.visitante;
    formR.elements.penalesLocal.value = editar && p.penalesLocal !== null && p.penalesLocal !== undefined ? String(p.penalesLocal) : '';
    formR.elements.penalesVisitante.value = editar && p.penalesVisitante !== null && p.penalesVisitante !== undefined ? String(p.penalesVisitante) : '';

    const lado = (nombre, rotulo, campo, valor) => h('div', { class: 'marcador-captura__equipo' },
      avatar(nombre, 'avatar-cuadro--grande'), h('strong', null, nombre), h('small', null, rotulo),
      h('div', { class: 'paso-goles' },
        h('button', { type: 'button', 'aria-label': `Quitar un gol a ${nombre}`, onclick: () => pasoGol(campo, -1) }, '−'),
        h('input', { name: campo, value: String(valor), inputmode: 'numeric', maxlength: '2', autocomplete: 'off', 'aria-label': `Goles de ${nombre}` }),
        h('button', { type: 'button', 'aria-label': `Sumar un gol a ${nombre}`, onclick: () => pasoGol(campo, 1) }, '+')),
      h('small', { 'data-error': campo, class: 'error-goles' }));
    $('rsMarcador').replaceChildren(
      lado(p.local, 'LOCAL', 'golesLocal', editar ? p.golesLocal : 0),
      h('div', { class: 'marcador-captura__vs' }, 'VS'),
      lado(p.visitante, 'VISITANTE', 'golesVisitante', editar ? p.golesVisitante : 0));
    $('rsQuienLocal').textContent = p.local;
    $('rsQuienVisitante').textContent = p.visitante;
    $('rsDefault').checked = editar && p.porDefault;
    if (editar && p.porDefault) {
      formR.querySelector(`input[name="noSePresento"][value="${p.golesLocal < p.golesVisitante ? 'local' : 'visitante'}"]`).checked = true;
    }
    aplicarDefault();
    $('dlgResultado').showModal();
    const primero = formR.elements.golesLocal;
    if (!primero.disabled) { primero.focus(); primero.select(); }
  }

  function pasoGol(campo, delta) {
    const input = formR.elements[campo];
    if (input.disabled) return;
    const n = Math.max(0, Math.min(99, (parseInt(input.value, 10) || 0) + delta));
    input.value = String(n);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** "Un equipo no se presentó": el marcador queda 3–0 a favor del que sí llegó. */
  function aplicarDefault() {
    const activo = $('rsDefault').checked;
    $('rsQuien').hidden = !activo;
    const quien = (formR.querySelector('input[name="noSePresento"]:checked') || {}).value;
    formR.elements.golesLocal.disabled = activo;
    formR.elements.golesVisitante.disabled = activo;
    formR.querySelectorAll('.paso-goles button').forEach((b) => { b.disabled = activo; });
    if (activo && quien) {
      formR.elements.golesLocal.value = quien === 'local' ? '0' : '3';
      formR.elements.golesVisitante.value = quien === 'visitante' ? '0' : '3';
    }
    vistaPrevia();
  }

  function leerResultado() {
    const activo = $('rsDefault').checked;
    const quien = activo ? ((formR.querySelector('input[name="noSePresento"]:checked') || {}).value || 'falta') : '';
    return V.validarResultado({
      golesLocal: formR.elements.golesLocal.value, golesVisitante: formR.elements.golesVisitante.value,
      noSePresento: quien === 'falta' ? 'x' : quien,
      penalesLocal: formR.elements.penalesLocal.value, penalesVisitante: formR.elements.penalesVisitante.value
    }, { penales: estado.resultado.desempate === 'penales' });
  }

  /** ¿Se ve la tanda de penales? Solo en eliminatorias que se definen así, con empate y sin default. */
  function mostrarPenales() {
    const r = estado.resultado;
    const gl = formR.elements.golesLocal.value, gv = formR.elements.golesVisitante.value;
    const ver = r.desempate === 'penales' && !$('rsDefault').checked && /^\d{1,2}$/.test(gl) && gl !== '' && Number(gl) === Number(gv) && /^\d{1,2}$/.test(gv);
    $('rsPenales').hidden = !ver;
    return ver;
  }

  /** Nombre de la ronda que sigue en el cuadro (o null si es la final). */
  function rondaSiguiente(p) {
    const cal = estado.detalle.calendario;
    if (!cal || !cal.cuadro) return null;
    const i = cal.cuadro.rondas.findIndex((r) => r.fase === p.fase);
    const sig = i >= 0 ? cal.cuadro.rondas[i + 1] : null;
    return sig ? sig.fase : null;
  }

  function vistaPrevia() {
    const { p, elim, desempate } = estado.resultado;
    const d = estado.detalle;
    mostrarPenales();
    const v = leerResultado();
    const previo = $('rsPrevio');
    const soloPenales = !v.ok && Object.keys(v.errores).every((k) => k.startsWith('penales'));
    if (!v.ok && !soloPenales) {
      previo.replaceChildren(h('span', { class: 'texto-tenue' }, $('rsDefault').checked && v.errores.noSePresento
        ? 'Elige qué equipo no se presentó.' : 'Escribe los goles de cada equipo (0 a 99).'));
      $('rsTabla').replaceChildren(filaVacia(6, 'La tabla se mostrará en cuanto el marcador sea válido.'));
      return;
    }
    if (elim) {
      // Eliminatoria: quién avanza (o quién es campeón)
      const gl = Number(formR.elements.golesLocal.value), gv = Number(formR.elements.golesVisitante.value);
      const datos = v.ok ? v.datos : null;
      const sig = rondaSiguiente(p);
      const destino = !sig ? 'es campeón'
        : `pasa a ${/^(Semifinal|Final)$/.test(sig) ? 'la' : 'los'} ${sig}`;
      let gana = null, como = '';
      if ($('rsDefault').checked && datos) { gana = datos.noSePresento === 'local' ? p.visitante : p.local; como = 'gana por default y '; }
      else if (gl !== gv) { gana = gl > gv ? p.local : p.visitante; como = 'gana y '; }
      else if (desempate === 'posicion') { gana = p.local; como = 'está mejor ubicado en la tabla y '; }
      else if (datos && datos.penalesLocal !== null) { gana = datos.penalesLocal > datos.penalesVisitante ? p.local : p.visitante; como = 'gana en penales y '; }
      previo.replaceChildren(gana
        ? h('span', { class: 'etiqueta etiqueta--verde' }, ic('trofeo'), `${gana} ${como}${destino}`)
        : h('span', { class: 'etiqueta etiqueta--ambar' }, ic('menos'), 'Empate: escribe cómo quedó la tanda de penales'),
      h('span', { class: 'texto-tenue texto-chico' }, desempate === 'posicion'
        ? 'En la liguilla, si empatan avanza el mejor ubicado de la tabla (el local).'
        : 'En eliminación no hay empates: si quedan iguales, se define en penales.'));
      return;
    }
    const { golesLocal: gl, golesVisitante: gv, noSePresento } = v.datos;
    const piezas = [];
    if (gl === gv) {
      piezas.push(h('span', { class: 'etiqueta etiqueta--gris' }, ic('menos'), `Empate · +1 pt para ${p.local} y ${p.visitante}`));
    } else {
      const [gana, pierde] = gl > gv ? [p.local, p.visitante] : [p.visitante, p.local];
      piezas.push(h('span', { class: 'etiqueta etiqueta--verde' }, ic('trofeo'), `Gana ${gana}${noSePresento ? ' por default' : ''} · +3 pts`));
      piezas.push(h('span', { class: 'etiqueta etiqueta--rojo' }, icono('x'), `Pierde ${pierde} · 0 pts`));
    }
    piezas.push(h('span', { class: 'texto-tenue texto-chico' }, noSePresento
      ? 'Por default el marcador queda 3–0 a favor del equipo que sí se presentó.'
      : 'Se decide solo con el marcador (empate = 1 pt a cada uno).'));
    previo.replaceChildren(...piezas);

    // Así quedará la tabla (misma función que la tabla real)
    const equipos = d.inscritos.map((i) => ({ idEquipo: i.idEquipo, nombre: i.nombre }));
    const regulares = d.partidos.filter((x) => !K.esEliminatoria(x.fase));
    const antes = C.calcular(equipos, regulares);
    const despues = C.calcular(equipos, regulares.map((x) => (x.idJuego === p.idJuego
      ? { ...x, estado: 'Finalizado', golesLocal: gl, golesVisitante: gv } : x)));
    const mov = C.movimientos(antes, despues);
    $('rsTabla').replaceChildren(...despues.map((f) => {
      const m = mov[f.idEquipo];
      const cambia = m !== 0 || f.idEquipo === p.idLocal || f.idEquipo === p.idVisitante;
      const marca = m > 0 ? h('span', { class: 'mov mov--sube', title: `Sube ${m}` }, ic('sube'), String(m))
        : m < 0 ? h('span', { class: 'mov mov--baja', title: `Baja ${-m}` }, ic('baja'), String(-m))
          : h('span', { class: 'mov mov--igual' }, '—');
      return h('tr', { class: cambia ? 'cambia' : null },
        h('td', { class: 'c pos' }, String(f.pos)),
        h('td', null, h('div', { class: 'celda-club celda-club--chica' }, avatar(f.nombre), h('strong', null, f.nombre))),
        h('td', { class: 'c' }, String(f.pj)), h('td', { class: 'c' }, dg(f.dg)), h('td', { class: 'c pts' }, String(f.pts)), h('td', { class: 'c' }, marca));
    }));
  }

  formR.addEventListener('input', (e) => {
    if (['golesLocal', 'golesVisitante', 'penalesLocal', 'penalesVisitante'].includes(e.target.name)) {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2);
      vistaPrevia();
    }
    // Si ya no queda ningún error en los campos, se quita también el aviso general
    const general = formR.querySelector('.form-error');
    if (!general.hidden && [...formR.querySelectorAll('[data-error]')].every((x) => !x.textContent.trim())) general.hidden = true;
  });
  $('rsDefault').addEventListener('change', aplicarDefault);
  $('rsQuien').addEventListener('change', aplicarDefault);

  formR.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { p } = estado.resultado;
    const v = leerResultado();
    if (!v.ok) return mostrarErrores(formR, v.errores, 'Revisa el marcador.');
    const cuerpo = v.datos.noSePresento
      ? { golesLocal: v.datos.golesLocal, golesVisitante: v.datos.golesVisitante, noSePresento: v.datos.noSePresento }
      : { golesLocal: v.datos.golesLocal, golesVisitante: v.datos.golesVisitante, noSePresento: '' };
    if (v.datos.penalesLocal !== null) Object.assign(cuerpo, { penalesLocal: v.datos.penalesLocal, penalesVisitante: v.datos.penalesVisitante });
    const boton = $('btnGuardarResultado');
    ocupado(boton, true, 'Guardando…');
    const r = await api('PUT', `/api/admin/torneos/${estado.detalle.torneo.idTorneo}/partidos/${p.idJuego}/resultado`, cuerpo);
    ocupado(boton, false);
    if (!r.ok) return mostrarErrores(formR, r.datos.errores || {}, r.datos.mensaje);
    $('dlgResultado').close();
    aviso(r.datos.mensaje, 'exito', r.datos.ronda && r.datos.ronda.tipo !== 'esperando' ? 9000 : 4200);
    recargarDetalle();
  });

  $('btnQuitarResultado').addEventListener('click', async () => {
    const { p } = estado.resultado;
    $('dlgResultado').close();
    const ok = await confirmar('¿Quitar el resultado?',
      `${p.local} ${p.golesLocal} – ${p.golesVisitante} ${p.visitante}. El partido volverá a "Falta resultado"` +
      `${K.esEliminatoria(p.fase) ? '' : ' y la tabla se recalcula'}. Queda registrado en la Bitácora.`,
      'Quitar resultado');
    if (!ok) return;
    const r = await api('DELETE', `/api/admin/torneos/${estado.detalle.torneo.idTorneo}/partidos/${p.idJuego}/resultado`);
    aviso(r.datos.mensaje, r.ok ? 'exito' : 'error');
    if (r.ok) recargarDetalle();
  });

  /* ================================================================ */
  /*  PROGRAMAR LA SIGUIENTE RONDA (si no cupo sola)                   */
  /* ================================================================ */
  // El sorteo de la primera fase es de un clic (con el formato guardado en el torneo). Las rondas
  // siguientes se programan solas; si una no cupo, aquí se eligen otros días u horarios.
  const formS = $('formSorteo');
  limpiarAlEscribir(formS);
  let esperaRonda = null;
  const marcados = (nombre) => [...formS.querySelectorAll(`input[name="${nombre}"]:checked`)].map((c) => Number(c.value));

  async function abrirSiguienteRonda() {
    if (!(await cargarCatalogos())) return;
    const d = estado.detalle;
    const t = d.torneo;
    const cal = d.calendario;
    if (!cal || cal.siguiente.tipo !== 'generar') return;
    const tipo = estado.catalogos.tipos.find((x) => x.id === t.idTipo) || { listaCanchas: [], duracion: 60 };
    estado.sorteo = { tipo };
    formS.reset();
    limpiarErrores(formS);
    $('dlgSorteoTitulo').textContent = `Programar ${cal.siguiente.fase}`;
    $('dlgSorteoSub').textContent = `${t.nombre} · los cruces ya están definidos; elige cuándo se juegan`;
    $('btnSortear').replaceChildren(ic('llaves'), `Programar ${cal.siguiente.fase}`);

    const el = formS.elements;
    const c = estado.catalogos;
    opciones(el.duracion, c.duraciones.map((m) => ({ valor: m, texto: textoDuracion(m) })));
    const horas = [];
    for (let m = V.aMinutos(c.apertura); m <= V.aMinutos(c.cierre); m += 60) horas.push(`${String(m / 60).padStart(2, '0')}:00`);
    opciones(el.horaInicio, horas.slice(0, -1).map((x) => ({ valor: x, texto: x })));
    opciones(el.horaFin, horas.slice(1).map((x) => ({ valor: x, texto: x })));
    $('soDias').replaceChildren(...DIAS_JUEGO.map(([num, texto]) => h('label', { class: 'dia-chip', title: K.DIAS_SEMANA[num] },
      h('input', { type: 'checkbox', name: 'dias', value: String(num) }), h('span', null, texto))));
    $('soCanchas').replaceChildren(...(tipo.listaCanchas.length
      ? tipo.listaCanchas.map((x) => h('label', { class: 'cancha-check' },
        h('input', { type: 'checkbox', name: 'canchas', value: String(x.id) }),
        h('span', { class: `celda-con-punto ${colorCancha(x.nombre)}` }, h('span', { class: 'anillo' }), x.nombre)))
      : [h('p', { class: 'vacio vacio--chico' }, `No hay canchas activas de ${t.tipo}. Actívalas en Canchas.`)]));

    // Valores iniciales: los del sorteo
    const prog = cal.programa || {};
    const dias = prog.dias || [6];
    formS.querySelectorAll('input[name="dias"]').forEach((x) => { x.checked = dias.includes(Number(x.value)); });
    const canchas = prog.canchas || tipo.listaCanchas.map((x) => x.id);
    formS.querySelectorAll('input[name="canchas"]').forEach((x) => { x.checked = canchas.includes(Number(x.value)); });
    el.duracion.value = String(prog.duracion || tipo.duracion);
    el.horaInicio.value = prog.horaInicio || '09:00';
    el.horaFin.value = prog.horaFin || (tipo.duracion >= 120 ? '15:00' : '14:00');
    $('soAlargar').checked = prog.alargar !== undefined ? Boolean(prog.alargar) : true;
    $('soArbitros').checked = prog.arbitros !== undefined ? Boolean(prog.arbitros) : true;
    let desde = F.sumarDias(c.hoy, 1);
    const fechas = d.partidos.filter((p) => p.estado !== 'Cancelado').map((p) => p.fecha).sort();
    const tras = fechas.length ? F.sumarDias(fechas[fechas.length - 1], 1) : null;
    if (tras && tras > desde) desde = tras;
    el.desde.value = desde;
    el.desde.min = c.hoy;

    $('soCruces').hidden = false;
    $('soCruces').replaceChildren(h('p', { class: 'subtitulo-dlg' }, `Cruces de ${cal.siguiente.fase}`),
      h('ul', { class: 'lista-cruces' }, ...cal.siguiente.cruces.map((x) => h('li', null,
        h('span', { class: 'lista-cruces__lado' }, avatar(x.local), h('strong', null, x.local)), h('span', { class: 'vs' }, 'vs'),
        h('span', { class: 'lista-cruces__lado lista-cruces__lado--der' }, h('strong', null, x.visitante), avatar(x.visitante))))));
    $('soResumen').replaceChildren();
    $('dlgSorteo').showModal();
    revisarRonda();
  }

  function leerRonda() {
    const el = formS.elements;
    return {
      desde: el.desde.value, dias: marcados('dias'), horaInicio: el.horaInicio.value, horaFin: el.horaFin.value,
      duracion: Number(el.duracion.value), canchas: marcados('canchas'), alargar: $('soAlargar').checked, arbitros: $('soArbitros').checked
    };
  }

  /** Las mismas reglas que el servidor (public/js/calendario.js). */
  function validarRondaLocal(datos) {
    const t = estado.detalle.torneo;
    return K.validarPrograma(datos, { hoy: estado.catalogos.hoy, inicio: t.inicio, fin: t.fin, canchas: estado.sorteo.tipo.listaCanchas.map((c) => c.id) });
  }

  function revisarRonda() {
    clearTimeout(esperaRonda);
    esperaRonda = setTimeout(() => {
      if (!$('dlgSorteo').open) return;
      const datos = leerRonda();
      const v = validarRondaLocal(datos);
      formS.querySelectorAll('[data-error]').forEach((x) => { x.textContent = v.errores[x.dataset.error] || ''; });
      const caja = $('soResumen');
      if (!v.ok) { caja.replaceChildren(h('p', { class: 'resumen-sorteo__error' }, icono('alerta'), Object.values(v.errores)[0])); return; }
      const cal = estado.detalle.calendario;
      const n = cal.siguiente.cruces.length;
      const cap = K.capacidadPorDia(datos);
      const diasR = K.diasParaRonda(n, datos);
      caja.replaceChildren(filaResumen(ic('llaves'), `${cal.siguiente.fase}: ${n} partido${n === 1 ? '' : 's'}`,
        `Caben ${cap} por día${diasR > 1 ? ` · se reparte en ${diasR} días de juego` : ''} · empieza el primer día libre desde el ${diaLargo(datos.desde)}`));
    }, 250);
  }

  formS.addEventListener('change', revisarRonda);
  formS.elements.desde.addEventListener('input', revisarRonda);

  formS.addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = leerRonda();
    const v = validarRondaLocal(datos);
    if (!v.ok) return mostrarErrores(formS, v.errores, 'Revisa los campos marcados.');
    const boton = $('btnSortear');
    ocupado(boton, true, 'Programando…');
    const r = await api('POST', `/api/admin/torneos/${estado.detalle.torneo.idTorneo}/calendario/siguiente`, v.datos);
    ocupado(boton, false);
    if (!r.ok) return mostrarErrores(formS, r.datos.errores || {}, r.datos.mensaje);
    $('dlgSorteo').close();
    aviso(r.datos.mensaje, 'exito', 9000);
    estado.jornada = 'todas';
    recargarDetalle();
  });

  /** Quita lo último que se sorteó (todo el calendario o la última ronda) si aún no tiene resultados. */
  async function deshacerUltima() {
    const d = estado.detalle;
    const u = d.calendario && d.calendario.deshacer;
    if (!u) return;
    const ok = await confirmar(u.primera ? '¿Deshacer el sorteo?' : `¿Deshacer ${u.fase}?`,
      u.primera
        ? `Se quitarán los ${u.total} partidos del calendario y sus canchas quedarán libres. Después podrás volver a sortear (saldrá otro orden al azar).`
        : `Se quitarán los ${u.total} partido(s) de ${u.fase} y sus canchas quedarán libres. Sirve para corregir un resultado de la ronda anterior: al guardarlo, ${u.fase} se vuelve a programar sola.`,
      u.primera ? 'Deshacer sorteo' : `Deshacer ${u.fase}`);
    if (!ok) return;
    const r = await api('DELETE', `/api/admin/torneos/${d.torneo.idTorneo}/calendario/ultima`);
    aviso(r.datos.mensaje, r.ok ? 'exito' : 'error', 7000);
    if (r.ok) { estado.jornada = 'todas'; recargarDetalle(); }
  }

  /* ================================================================ */
  /*  Navegación: #torneos (listado) y #torneos/12 (detalle)           */
  /* ================================================================ */
  async function cargar(ruta = '') {
    const id = /^\d{1,10}$/.test(ruta) ? Number(ruta) : null;
    $('torneosLista').hidden = Boolean(id);
    $('torneoDetalle').hidden = !id;
    if (id) {
      if (estado.idDetalle !== id) $('torneoDetalle').replaceChildren(h('p', { class: 'vacio' }, 'Cargando torneo…'));
      await cargarDetalle(id, { conservarFiltros: true });
    } else {
      estado.idDetalle = null;
      await cargarLista();
    }
    window.scrollTo(0, 0);
  }

  window.Panel.registrar('torneos', 'Torneos', cargar, { conRuta: true });
  /** Para Árbitros: "+ Nuevo torneo" abre este mismo panel. */
  window.Torneos = { abrirNuevo: (alCrear) => abrirPanel(null, alCrear) };
})();

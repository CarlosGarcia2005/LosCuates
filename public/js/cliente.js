/* =====================================================================
   Mi perfil · rol Cliente
   - Mis reservas y pagos: sus reservas con folio, estado y pago; sube o
     reemplaza el comprobante de un pago por validar o con discrepancia.
   - Mis equipos y torneos: sus equipos, los torneos donde están inscritos
     (con el pago de la inscripción), el calendario y la tabla (solo consulta).
   Todo lo filtra el servidor con la sesión: aquí no hay datos de otros clientes.
   ===================================================================== */
(function () {
  'use strict';
  const { api, h, aviso, dinero, numero } = window.App;
  const { icono, F, colorCancha } = window.UI;
  const $ = (id) => document.getElementById(id);
  if (!$('seccion-mis-reservas')) return;

  const TIPOS_ARCHIVO = ['image/png', 'image/jpeg', 'application/pdf'];
  const TAMANO_MAXIMO = 5 * 1024 * 1024;

  /* ---------------------------------------------------------------- */
  /*  Mis reservas y pagos                                             */
  /* ---------------------------------------------------------------- */
  const ESTADOS = {
    pendiente: ['Sin pago', 'estado--sin'],
    por_validar: ['Pago por validar', 'estado--pendiente'],
    discrepancia: ['Pago con discrepancia', 'estado--rechazado'],
    pagada: ['Pagada', 'estado--confirmado'],
    confirmada: ['Confirmada', 'estado--confirmado'],
    cancelada: ['Cancelada', 'estado--rechazado'],
    finalizada: ['Finalizada', 'estado--sin']
  };
  const pastilla = (clave) => {
    const [texto, clase] = ESTADOS[clave] || [clave, 'estado--sin'];
    return h('span', { class: `estado-pastilla ${clase}` }, texto);
  };
  const stat = (ic, clase, n, texto) => h('article', { class: 'tarjeta stat' },
    h('span', { class: `stat__icono ${clase}` }, icono(ic)), h('div', null, h('strong', null, numero(n)), h('small', null, texto)));

  let subiendo = null;   // reserva a la que se le sube comprobante

  async function cargarReservas() {
    const r = await api('GET', '/api/cliente/reservas');
    if (!r.ok) return aviso(r.datos.mensaje, 'error');
    const d = r.datos;
    $('crResumen').replaceChildren(
      stat('calendario', '', d.resumen.proximas, 'Próximas'),
      stat('reloj', 'stat__icono--ambar', d.resumen.porValidar, 'Pagos por validar'),
      stat('billete', 'stat__icono--azul', d.resumen.sinPago, 'Sin pago'));
    $('crLista').replaceChildren(...(d.reservas.length
      ? d.reservas.map(filaReserva)
      : [h('tr', null, h('td', { colspan: 6, class: 'vacio' }, 'Todavía no tienes reservas.'))]));
  }

  function filaReserva(x) {
    const pago = x.pago
      ? h('div', null, h('strong', null, dinero(x.pago.monto)), h('small', { class: 'texto-tenue' }, ` · ${x.pago.metodo}`),
        x.pago.nota ? h('p', { class: 'motivo' }, `Nota del administrador: ${x.pago.nota}`) : null)
      : h('span', { class: 'texto-tenue' }, 'Paga en recepción');
    const acciones = [];
    if (x.pago && x.pago.tieneComprobante) {
      acciones.push(h('button', { class: 'boton boton--secundario boton--chico', type: 'button',
        onclick: () => window.open(`/api/cliente/reservas/${x.idReserva}/comprobante`, '_blank', 'noopener') }, icono('ojo'), 'Ver comprobante'));
    }
    if (x.puedeSubir) {
      acciones.push(h('button', { class: 'boton boton--primario boton--chico', type: 'button', onclick: () => elegirArchivo(x) },
        icono('subir'), x.pago.tieneComprobante ? 'Reemplazar' : 'Subir comprobante'));
    }
    return h('tr', null,
      h('td', null, h('strong', { class: 'mono' }, x.folio), x.torneo ? h('small', { class: 'texto-tenue' }, h('br'), `Partido de ${x.torneo}`) : null),
      h('td', { class: 'sin-salto' }, `${F.corta(x.fecha)} · ${x.inicio}–${x.fin}`),
      h('td', null, h('span', { class: `celda-con-punto ${colorCancha(x.cancha)}` }, h('span', { class: 'anillo' }), h('span', { class: 'texto-normal' }, x.cancha)),
        x.equipo ? h('small', { class: 'texto-tenue' }, h('br'), x.equipo) : null),
      h('td', null, pastilla(x.estadoVista)),
      h('td', null, pago),
      h('td', null, h('div', { class: 'acciones-fila' }, ...acciones)));
  }

  // Un solo <input type="file"> para todas las filas
  const archivo = h('input', { type: 'file', accept: TIPOS_ARCHIVO.join(','), hidden: true });
  document.body.append(archivo);
  function elegirArchivo(x) {
    subiendo = x;
    archivo.value = '';
    archivo.click();
  }
  archivo.addEventListener('change', async () => {
    const a = archivo.files[0];
    if (!a || !subiendo) return;
    if (!TIPOS_ARCHIVO.includes(a.type)) return aviso('El comprobante debe ser PNG, JPG o PDF.', 'error');
    if (a.size > TAMANO_MAXIMO) return aviso('El comprobante no puede pesar más de 5 MB.', 'error');
    if (a.size === 0) return aviso('El archivo está vacío.', 'error');
    aviso('Subiendo comprobante…');
    try {
      const resp = await fetch(`/api/cliente/reservas/${subiendo.idReserva}/comprobante`, {
        method: 'PUT', credentials: 'same-origin',
        headers: { 'X-Requested-With': 'fetch', 'Content-Type': a.type, Accept: 'application/json' },
        body: a
      });
      let datos = {};
      try { datos = await resp.json(); } catch { datos = {}; }
      aviso(datos.mensaje || (resp.ok ? 'Comprobante guardado.' : 'No se pudo subir el comprobante.'), resp.ok ? 'exito' : 'error');
      if (resp.ok) cargarReservas();
    } catch {
      aviso('No hay conexión con el servidor.', 'error');
    }
  });

  /* ---------------------------------------------------------------- */
  /*  Mis equipos y torneos                                            */
  /* ---------------------------------------------------------------- */
  const PAGO_INSCRIPCION = { Pagado: 'estado--confirmado', 'Sin costo': 'estado--sin', 'Por validar': 'estado--pendiente',
    'Con discrepancia': 'estado--rechazado', 'Sin pagar': 'estado--rechazado' };
  const FASE_TORNEO = { 'En curso': 'estado--confirmado', Próximo: 'estado--pendiente', 'Por cerrar': 'estado--pendiente',
    Finalizado: 'estado--sin', Cancelado: 'estado--rechazado' };

  async function cargarEquipos() {
    $('ceDetalle').hidden = true;
    $('ceEquipos').hidden = false;
    const r = await api('GET', '/api/cliente/equipos');
    if (!r.ok) return aviso(r.datos.mensaje, 'error');
    const equipos = r.datos.equipos;
    $('ceEquipos').replaceChildren(...(equipos.length ? equipos.map(tarjetaEquipo)
      : [h('div', { class: 'tarjeta vacio-tarjeta' }, icono('balon'),
        'Todavía no eres responsable de ningún equipo. El administrador te puede registrar como responsable.')]));
  }

  function tarjetaEquipo(q) {
    const filas = q.torneos.map((t) => h('tr', null,
      h('td', null, h('strong', null, t.nombre), h('small', { class: 'texto-tenue' }, h('br'), `${t.modalidad}${t.formato ? ` · ${t.formato}` : ''}`)),
      h('td', { class: 'sin-salto' }, `${F.corta(t.inicio)} – ${F.corta(t.fin)}`),
      h('td', null, h('span', { class: `estado-pastilla ${FASE_TORNEO[t.fase] || 'estado--sin'}` }, t.fase)),
      h('td', null, h('span', { class: `estado-pastilla ${PAGO_INSCRIPCION[t.pago] || 'estado--sin'}` }, t.pago),
        t.costo ? h('small', { class: 'texto-tenue' }, ` ${dinero(t.costo)}`) : null),
      h('td', null, h('button', { class: 'boton boton--secundario boton--chico', type: 'button', onclick: () => verTorneo(t.idTorneo) },
        icono('flecha'), 'Ver torneo'))));
    return h('article', { class: 'tarjeta' },
      h('div', { class: 'tarjeta__cabeza' }, h('div', null, h('h2', null, q.nombre),
        h('p', null, q.torneos.length ? `Inscrito en ${q.torneos.length} torneo${q.torneos.length === 1 ? '' : 's'}` : 'Sin torneos por ahora'))),
      q.torneos.length ? h('div', { class: 'tabla-contenedor' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Torneo'), h('th', null, 'Fechas'), h('th', null, 'Estado'), h('th', null, 'Inscripción'), h('th', null, ''))),
        h('tbody', null, ...filas))) : null);
  }

  const etiquetaRonda = (p) => (p.fase && p.fase !== 'Regular' ? p.fase : `Jornada ${p.jornada}`);
  function marcador(p) {
    if (p.estado === 'Cancelado') return 'Cancelado';
    if (p.golesLocal === null) return p.yaPaso ? 'En juego / sin resultado' : `${p.inicio}`;
    let t = `${p.golesLocal} – ${p.golesVisitante}`;
    if (p.penalesLocal !== null) t += ` (pen. ${p.penalesLocal}–${p.penalesVisitante})`;
    if (p.porDefault) t += ' · default';
    return t;
  }

  async function verTorneo(id) {
    const r = await api('GET', `/api/cliente/torneos/${id}`);
    if (!r.ok) return aviso(r.datos.mensaje, 'error');
    const d = r.datos;
    const mios = new Set(d.misEquipos);
    const t = d.torneo;

    const bloques = [
      h('button', { class: 'boton boton--enlace', type: 'button', onclick: cargarEquipos }, '← Volver a mis equipos'),
      h('header', { class: 'encabezado' }, h('div', null, h('p', { class: 'kicker' }, `${t.modalidad}${t.formato ? ` · ${t.formato}` : ''}`),
        h('h2', null, t.nombre), h('p', null, `${F.media(t.inicio)} al ${F.media(t.fin)}`)))
    ];

    if (d.tabla) {
      bloques.push(h('article', { class: 'tarjeta' },
        h('div', { class: 'tarjeta__cabeza' }, h('div', null, h('h2', null, 'Tabla de posiciones'), h('p', null, 'Victoria 3 pts, empate 1. Desempate: puntos, diferencia de goles y goles a favor.'))),
        h('div', { class: 'tabla-contenedor' }, h('table', null,
          h('thead', null, h('tr', null, ...['#', 'Equipo', 'PJ', 'G', 'E', 'P', 'GF', 'GC', 'DG', 'Pts'].map((c) => h('th', c === 'Equipo' ? null : { class: 'c' }, c)))),
          h('tbody', null, ...d.tabla.map((f, i) => h('tr', mios.has(f.idEquipo) ? { class: 'fila-resaltada' } : null,
            h('td', { class: 'c' }, String(f.pos || i + 1)), h('td', null, mios.has(f.idEquipo) ? h('strong', null, f.nombre) : f.nombre),
            ...[f.pj, f.v, f.e, f.d, f.gf, f.gc, f.dg > 0 ? `+${f.dg}` : f.dg].map((v) => h('td', { class: 'c' }, String(v))),
            h('td', { class: 'c' }, h('strong', null, String(f.pts))))))))));
    }

    // Partidos agrupados por jornada o ronda
    const grupos = new Map();
    for (const p of d.partidos) {
      const clave = etiquetaRonda(p);
      if (!grupos.has(clave)) grupos.set(clave, []);
      grupos.get(clave).push(p);
    }
    bloques.push(h('article', { class: 'tarjeta' },
      h('div', { class: 'tarjeta__cabeza' }, h('div', null, h('h2', null, 'Calendario y resultados'), h('p', null, 'Tus partidos aparecen en negritas.'))),
      grupos.size ? h('div', { class: 'tabla-contenedor' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Ronda'), h('th', null, 'Fecha'), h('th', null, 'Partido'), h('th', null, 'Cancha'), h('th', { class: 'c' }, 'Marcador'))),
        h('tbody', null, ...[...grupos.entries()].flatMap(([ronda, lista]) => lista.map((p, i) => h('tr', p.mio ? { class: 'fila-resaltada' } : null,
          h('td', null, i === 0 ? ronda : ''),
          h('td', { class: 'sin-salto' }, `${F.diaCorto(p.fecha)} · ${p.inicio}`),
          h('td', null, p.mio ? h('strong', null, `${p.local} vs ${p.visitante}`) : `${p.local} vs ${p.visitante}`),
          h('td', null, p.cancha),
          h('td', { class: 'c sin-salto' }, marcador(p)))))))) : h('p', { class: 'vacio' }, 'Todavía no hay partidos programados.')));

    $('ceDetalle').replaceChildren(...bloques);
    $('ceEquipos').hidden = true;
    $('ceDetalle').hidden = false;
    window.scrollTo(0, 0);
  }

  window.Cliente = { cargarReservas, cargarEquipos };
})();

/* =====================================================================
   Mi perfil · Mis partidos (usuarios con rol Árbitro)
   El árbitro confirma o rechaza (con motivo) los partidos que le asignan.
   El administrador ve la respuesta en Árbitros → Confirmaciones.
   El árbitro central registra el marcador desde la hora de inicio (con las
   mismas reglas que Torneos: por default, penales y rondas siguientes).
   ===================================================================== */
(function () {
  'use strict';
  const { api, h, aviso, mostrarErrores, limpiarErrores, limpiarAlEscribir, datosFormulario, ocupado, numero, soloNumeros } = window.App;
  const { icono, F, colorCancha, dialogos } = window.UI;
  const V = window.Validacion;
  const $ = (id) => document.getElementById(id);
  if (!$('seccion-mis-partidos')) return;
  dialogos();

  const CLASE = { Confirmado: 'estado--confirmado', Pendiente: 'estado--pendiente', Rechazado: 'estado--rechazado' };
  let rechazando = null;

  async function cargar() {
    const r = await api('GET', '/api/arbitraje/mis-partidos');
    if (!r.ok) return aviso(r.datos.mensaje, 'error');
    const d = r.datos;
    const stat = (ic, clase, n, texto) => h('article', { class: 'tarjeta stat' },
      h('span', { class: `stat__icono ${clase}` }, icono(ic)), h('div', null, h('strong', null, numero(n)), h('small', null, texto)));
    $('mpResumen').replaceChildren(
      stat('reloj', 'stat__icono--ambar', d.resumen.pendientes, 'Por responder'),
      stat('escudoOk', '', d.resumen.confirmados, 'Confirmados'),
      stat('x', 'stat__icono--azul', d.resumen.rechazados, 'Rechazados'));
    const insignia = $('menuMisPartidos');
    if (insignia) { insignia.textContent = d.resumen.pendientes; insignia.hidden = !d.resumen.pendientes; }

    // Partidos que ya empezaron y esperan su marcador (solo el árbitro central)
    $('mpRegistrarBloque').hidden = !d.porRegistrar.length;
    $('mpPorRegistrar').replaceChildren(...d.porRegistrar.map(tarjetaResultado));

    $('mpProximos').replaceChildren(...(d.proximos.length ? d.proximos.map(tarjeta)
      : [h('div', { class: 'tarjeta vacio-tarjeta' }, icono('silbato'), 'No tienes partidos asignados por ahora.')]));
    $('mpAnteriores').replaceChildren(...(d.anteriores.length ? d.anteriores.map((x) => h('tr', null,
      h('td', { class: 'sin-salto' }, `${F.corta(x.fecha)} · ${x.inicio}`), h('td', null, `${x.local} vs ${x.visitante}`),
      h('td', null, x.torneo), h('td', null, x.puestoNombre),
      // Un partido que ya pasó sin respuesta se muestra como "Sin respuesta"
      h('td', null, h('span', { class: `estado-pastilla ${x.estado === 'Pendiente' ? 'estado--sin' : CLASE[x.estado]}` }, x.estado === 'Pendiente' ? 'Sin respuesta' : x.estado)),
      h('td', { class: 'sin-salto' }, textoMarcador(x))))
      : [h('tr', null, h('td', { colspan: 6, class: 'vacio' }, 'Sin partidos en los últimos 30 días.'))]));
  }

  function tarjeta(x) {
    const acciones = [];
    if (x.estado !== 'Confirmado') {
      acciones.push(h('button', { class: 'boton boton--primario', type: 'button', onclick: () => responder(x, 'confirmar') },
        icono('check'), x.estado === 'Rechazado' ? 'Sí puedo, aceptar' : 'Confirmar'));
    }
    if (x.estado !== 'Rechazado') {
      acciones.push(h('button', { class: 'boton boton--peligro', type: 'button', onclick: () => abrirRechazo(x) },
        icono('x'), x.estado === 'Confirmado' ? 'Ya no puedo asistir' : 'Rechazar'));
    }
    return h('article', { class: 'tarjeta partido-tarjeta' },
      h('div', { class: 'partido-tarjeta__cabeza' },
        h('div', null, h('small', null, `${F.larga(x.fecha)} · ${x.inicio}–${x.fin}`), h('h3', null, `${x.local} vs ${x.visitante}`)),
        h('span', { class: `estado-pastilla ${CLASE[x.estado]}` }, x.estado)),
      h('dl', null,
        h('div', null, h('dt', null, 'Torneo'), h('dd', null, `${x.torneo} · ${x.fase && x.fase !== 'Regular' ? x.fase : `J${x.jornada}`}`)),
        h('div', null, h('dt', null, 'Cancha'), h('dd', null, h('span', { class: `celda-con-punto ${colorCancha(x.cancha)}` }, h('span', { class: 'anillo' }), h('span', { class: 'texto-normal' }, x.cancha)))),
        h('div', null, h('dt', null, 'Modalidad'), h('dd', null, x.superficie)),
        h('div', null, h('dt', null, 'Tu puesto'), h('dd', null, x.puestoNombre))),
      x.estado === 'Rechazado' && x.motivo ? h('p', { class: 'motivo' }, `Tu motivo: ${x.motivo}`) : null,
      h('div', { class: 'partido-tarjeta__acciones' }, ...acciones));
  }

  /** "2 – 1", "3 – 0 (default)", "1 – 1 (pen. 4–3)" o el estado si aún no hay marcador. */
  function textoMarcador(x) {
    if (x.estadoJuego === 'Cancelado') return 'Cancelado';
    if (x.golesLocal === null) return x.puedeCapturar ? 'Falta registrar' : '—';
    let t = `${x.golesLocal} – ${x.golesVisitante}`;
    if (x.penalesLocal !== null) t += ` (pen. ${x.penalesLocal}–${x.penalesVisitante})`;
    if (x.porDefault) t += ' (default)';
    return t;
  }

  function tarjetaResultado(x) {
    return h('article', { class: 'tarjeta partido-tarjeta' },
      h('div', { class: 'partido-tarjeta__cabeza' },
        h('div', null, h('small', null, `${F.larga(x.fecha)} · ${x.inicio}–${x.fin}`), h('h3', null, `${x.local} vs ${x.visitante}`)),
        h('span', { class: 'estado-pastilla estado--pendiente' }, 'Falta resultado')),
      h('dl', null,
        h('div', null, h('dt', null, 'Torneo'), h('dd', null, `${x.torneo} · ${x.fase && x.fase !== 'Regular' ? x.fase : `J${x.jornada}`}`)),
        h('div', null, h('dt', null, 'Cancha'), h('dd', null, x.cancha))),
      h('div', { class: 'partido-tarjeta__acciones' },
        h('button', { class: 'boton boton--primario', type: 'button', onclick: () => abrirMarcador(x) }, icono('check'), 'Registrar resultado')));
  }

  /* ---------- Registrar resultado (árbitro central) ---------- */
  const formM = $('formMarcador');
  let marcando = null;
  limpiarAlEscribir(formM);
  ['mkLocal', 'mkVisitante', 'mkPenLocal', 'mkPenVisitante'].forEach((id) => soloNumeros($(id), 2));

  /** Muestra u oculta lo que depende de lo escrito: goles (si hubo default) y penales (si empatan). */
  function ajustarMarcador() {
    const sinJugar = Boolean($('mkDefault').value);
    $('mkLocal').disabled = sinJugar;
    $('mkVisitante').disabled = sinJugar;
    const gl = $('mkLocal').value, gv = $('mkVisitante').value;
    const empate = !sinJugar && gl !== '' && gl === gv;
    const penales = Boolean(marcando && marcando.requierePenales && empate);
    $('mkPenLocalCampo').hidden = !penales;
    $('mkPenVisitanteCampo').hidden = !penales;
  }
  ['mkLocal', 'mkVisitante', 'mkDefault'].forEach((id) => $(id).addEventListener('input', ajustarMarcador));
  $('mkDefault').addEventListener('change', ajustarMarcador);

  function abrirMarcador(x) {
    marcando = x;
    formM.reset();
    limpiarErrores(formM);
    $('dlgMarcadorSub').textContent = `${x.local} vs ${x.visitante} · ${F.larga(x.fecha)}, ${x.inicio} · ${x.cancha}`;
    $('mkLocalTexto').textContent = `Goles de ${x.local}`;
    $('mkVisitanteTexto').textContent = `Goles de ${x.visitante}`;
    $('mkDefLocal').textContent = `No llegó ${x.local}`;
    $('mkDefVisitante').textContent = `No llegó ${x.visitante}`;
    $('mkPenLocalTexto').textContent = `Penales de ${x.local}`;
    $('mkPenVisitanteTexto').textContent = `Penales de ${x.visitante}`;
    ajustarMarcador();
    $('dlgMarcador').showModal();
    $('mkLocal').focus();
  }

  formM.addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = datosFormulario(formM);
    const penales = !$('mkPenLocalCampo').hidden;
    const v = V.validarResultado(datos, { penales });
    if (!v.ok) return mostrarErrores(formM, v.errores, 'Revisa el marcador.');
    const cuerpo = { golesLocal: String(v.datos.golesLocal), golesVisitante: String(v.datos.golesVisitante), noSePresento: v.datos.noSePresento };
    if (penales) Object.assign(cuerpo, { penalesLocal: String(v.datos.penalesLocal), penalesVisitante: String(v.datos.penalesVisitante) });
    const boton = formM.querySelector('[type=submit]');
    ocupado(boton, true, 'Guardando…');
    const r = await api('PUT', `/api/arbitraje/partidos/${marcando.idJuego}/resultado`, cuerpo);
    ocupado(boton, false);
    if (!r.ok) return mostrarErrores(formM, r.datos.errores || {}, r.datos.mensaje);
    $('dlgMarcador').close();
    aviso(r.datos.mensaje);
    cargar();
  });

  async function responder(x, accion, motivo) {
    const r = await api('POST', `/api/arbitraje/asignaciones/${x.id}/${accion}`, accion === 'rechazar' ? { motivo } : undefined);
    if (!r.ok) { aviso(r.datos.mensaje, 'error'); return r; }
    aviso(r.datos.mensaje);
    cargar();
    return r;
  }

  const form = $('formRechazo');
  limpiarAlEscribir(form);
  function abrirRechazo(x) {
    rechazando = x;
    form.reset();
    limpiarErrores(form);
    $('dlgRechazoSub').textContent = `${x.local} vs ${x.visitante} · ${F.larga(x.fecha)}, ${x.inicio} · ${x.puestoNombre}`;
    $('dlgRechazo').showModal();
    $('rzMotivo').focus();
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = V.validarRechazo(datosFormulario(form));
    if (!v.ok) return mostrarErrores(form, v.errores);
    const boton = form.querySelector('[type=submit]');
    ocupado(boton, true, 'Enviando…');
    const r = await api('POST', `/api/arbitraje/asignaciones/${rechazando.id}/rechazar`, v.datos);
    ocupado(boton, false);
    if (!r.ok) return mostrarErrores(form, r.datos.errores || {}, r.datos.mensaje);
    $('dlgRechazo').close();
    aviso(r.datos.mensaje);
    cargar();
  });

  window.MisPartidos = { cargar };
})();

// =====================================================================
//  API de Torneos (solo administradores)
//    GET    /                         listado con fase, equipos, avance y campeón
//    GET    /catalogos                modalidades (con sus canchas activas) y equipos
//    GET    /nombre-disponible        ¿ya hay un torneo con ese nombre? (se revisa mientras se escribe)
//    POST   /                         crear torneo (y, opcional, inscribir equipos y elegir formato y horario)
//    GET    /:id                      detalle: inscritos, partidos, clasificación, cuadro y resumen
//    PUT    /:id                      editar datos, estado y equipos inscritos
//    DELETE /:id                      eliminar (solo sin partidos ni pagos)
//    PUT    /:id/partidos/:idJuego/resultado   registrar o corregir el marcador (y penales)
//    POST   /:id/horario              deja en la bitácora que se exportó el horario (PDF o JPG)
//    DELETE /:id/partidos/:idJuego/resultado   quitar un resultado capturado por error
//
//  Calendario por sorteo (public/js/calendario.js + src/servicios/calendario.js):
//    El formato (Liga o Eliminación directa) y cuándo se juega se eligen al crear o editar el torneo
//    (Torneo.Plan_Calendario). Con eso el sorteo es de un clic:
//    GET    /:id/calendario/previa    cuántas jornadas/rondas, fechas y si alcanza el tiempo (no guarda nada)
//    POST   /:id/calendario           sortear y programar la primera fase con el plan guardado
//    POST   /:id/calendario/siguiente programar a mano la siguiente ronda (si no cupo sola)
//    DELETE /:id/calendario/ultima    deshacer la última ronda (o todo el sorteo) mientras no tenga resultados
//
//  La tabla de posiciones se calcula sola (public/js/clasificacion.js) con los
//  partidos de la fase regular en estado "Finalizado"; nadie la escribe a mano.
//  Al completarse una ronda de eliminación (o la fase regular de una liga con
//  liguilla), la siguiente ronda se programa sola.
// =====================================================================
const express = require('express');

const { consulta, transaccion } = require('../../config/db');
const V = require('../../public/js/validacion');
const C = require('../../public/js/clasificacion');
const K = require('../../public/js/calendario');
const S = require('../servicios/calendario');
const bitacora = require('../bitacora');
const { contexto } = require('../autenticacion');
const { soloCampos } = require('../seguridad/campos');
const { idsEstados, dinero } = require('../servicios/pagos');
const { ErrorApp, errorValidacion, validacionEvadida, asincrono } = require('../errores');

const router = express.Router();
const MODULO = 'Torneos';
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const idValido = (valor, que = 'torneo') => {
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > 4294967295) throw new ErrorApp(400, `Identificador de ${que} no válido.`);
  return n;
};
const dos = (n) => String(n).padStart(2, '0');
const fechaIso = (f) => `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`;
const hoyIso = () => fechaIso(new Date());
const textoFecha = (iso) => { const [a, m, d] = iso.split('-').map(Number); return `${d} ${MESES[m - 1]} ${a}`; };
const textoDia = (iso, hora) => {
  const [a, m, d] = iso.split('-').map(Number);
  return `${DIAS[new Date(a, m - 1, d).getDay()]} ${d} ${MESES[m - 1]}${hora ? `, ${hora}` : ''}`;
};
/** "los Cuartos de final", "la Semifinal" */
const esPlural = (fase) => /^(Cuartos|Octavos|Dieciseisavos|Treintaidosavos)/.test(fase);
const conArticulo = (fase) => `${esPlural(fase) ? 'los' : 'la'} ${fase}`;
/** "Se programó 1 partido" / "Se programaron 4 partidos" */
const seProgramaron = (n) => (n === 1 ? 'Se programó 1 partido' : `Se programaron ${n} partidos`);

/* ------------------------------------------------------------------ */
/*  Consultas                                                          */
/* ------------------------------------------------------------------ */
const SELECT_TORNEO = `
  SELECT t.idTorneo, t.Torneo AS nombre, t.idTipo_Cancha AS idTipo, tc.Tipo_Cancha AS tipo,
         CONVERT(CHAR(10), t.Fecha_Inicio, 23) AS inicio, CONVERT(CHAR(10), t.Fecha_Fin, 23) AS fin,
         t.Costo AS costo, t.Estado_Torneo AS estado, t.Formato AS formato, t.Calendario AS calendario,
         t.Plan_Calendario AS [plan]
    FROM Torneo t JOIN Tipo_Cancha tc ON tc.idTipo_Cancha = t.idTipo_Cancha`;
// Igual, pero con candado sobre la fila del torneo (SQL Server: el candado va en el FROM)
const SELECT_TORNEO_BLOQUEADO = SELECT_TORNEO.replace('FROM Torneo t JOIN', 'FROM Torneo t WITH (UPDLOCK, ROWLOCK) JOIN');

function normalizarTorneo(t, hoy = hoyIso()) {
  const config = t.formato ? S.leerJson(t.calendario) : null;
  return {
    idTorneo: Number(t.idTorneo), nombre: t.nombre, idTipo: Number(t.idTipo), tipo: t.tipo,
    inicio: t.inicio, fin: t.fin, costo: Number(t.costo), estado: t.estado,
    formato: config ? t.formato : null, config,
    plan: S.leerJson(t.plan) || null,
    fase: V.faseTorneo(t.estado, t.inicio, t.fin, hoy),
    dias: V.diasEntre(t.inicio, t.fin),
    iniciaEn: t.inicio > hoy ? V.diasEntre(hoy, t.inicio) - 1 : 0
  };
}
/** El torneo sin los datos internos del sorteo (lo que se manda a la página). */
const publico = ({ config, ...t }) => t;

async function torneoPorId(id, cx, { bloquear = false } = {}) {
  const [t] = await consulta(`${bloquear ? SELECT_TORNEO_BLOQUEADO : SELECT_TORNEO} WHERE t.idTorneo = @id`, { id }, cx);
  return t ? normalizarTorneo(t) : null;
}

/**
 * Situación de un partido para las tarjetas:
 *  finalizado · cancelado · programado (aún no empieza) · en_juego (ya empezó y no ha terminado)
 *  · falta_resultado (ya terminó su horario y no tiene marcador)
 * El resultado se puede capturar desde que empieza (en_juego), por ejemplo si un equipo no llegó.
 */
function situacion(p, ahoraTexto) {
  if (p.estado === 'Finalizado') return 'finalizado';
  if (p.estado === 'Cancelado') return 'cancelado';
  if (!p.yaPaso) return 'programado';
  return ahoraTexto < `${p.fecha} ${p.fin}` ? 'en_juego' : 'falta_resultado';
}

/** Equipos inscritos con el estado de su pago de inscripción. */
async function inscritosDe(idTorneo, costo, cx) {
  const filas = await consulta(`
    SELECT i.idEquipo, q.Equipo AS nombre, CONCAT(u.Nombre, ' ', u.Apellido_Paterno) AS responsable,
           i.Fecha_Inscripcion AS fechaInscripcion, i.Estado_Inscripcion AS estadoInscripcion,
           i.idPago, p.Estado_Pago AS estadoPago, p.Monto AS monto, m.Metodo_Pago AS metodo,
           (SELECT COUNT(*) FROM Juego j WHERE j.idTorneo = i.idTorneo AND j.Estado_Juego <> 'Cancelado'
               AND (j.idEquipo_Local = i.idEquipo OR j.idEquipo_Visitante = i.idEquipo)) AS partidos
      FROM Inscripcion_Torneo i
      JOIN Equipo q ON q.idEquipo = i.idEquipo
      JOIN Usuario u ON u.idUsuario = q.idUsuario
      LEFT JOIN Pago p ON p.idPago = i.idPago
      LEFT JOIN Metodo_Pago m ON m.idMetodo_Pago = p.idMetodo_Pago
     WHERE i.idTorneo = @idTorneo
     ORDER BY q.Equipo`, { idTorneo }, cx);
  return filas.map((f) => {
    let pago = 'Sin pagar';
    if (f.idPago) pago = ['Pagado', 'Validado'].includes(f.estadoPago) ? 'Pagado' : f.estadoPago === 'Con discrepancia' ? 'Con discrepancia' : 'Por validar';
    else if (Number(costo) === 0) pago = 'Sin costo';
    const partidos = Number(f.partidos);
    return {
      idEquipo: Number(f.idEquipo), nombre: f.nombre, responsable: f.responsable, fechaInscripcion: f.fechaInscripcion,
      idPago: f.idPago ? Number(f.idPago) : null, pago, monto: f.monto === null ? null : Number(f.monto), metodo: f.metodo || null,
      partidos,
      // No se puede quitar del torneo si ya pagó o ya tiene partidos
      bloqueado: Boolean(f.idPago) || partidos > 0
    };
  });
}

/** Deja Estado_Inscripcion al día: "Pagada" si ya no debe nada (pago aprobado o torneo sin costo). */
async function sincronizarInscripciones(idTorneo, cx) {
  await consulta(`
    UPDATE Inscripcion_Torneo
       SET Estado_Inscripcion = CASE
             WHEN (SELECT t.Costo FROM Torneo t WHERE t.idTorneo = Inscripcion_Torneo.idTorneo) = 0 THEN 'Pagada'
             WHEN (SELECT p.Estado_Pago FROM Pago p WHERE p.idPago = Inscripcion_Torneo.idPago) IN ('Pagado', 'Validado') THEN 'Pagada'
             ELSE 'Pendiente' END
     WHERE idTorneo = @idTorneo`, { idTorneo }, cx);
}

/**
 * Cuerpo arbitral de cada partido: Map idJuego → { central, total, rechazados, puestos: { Central: {nombre, estado}, … } }
 * (Fútbol 7: solo central; Fútbol 11: central, lateral, contralateral y cuarto árbitro)
 */
async function arbitrosDe(ids, cx) {
  if (!ids.length) return new Map();
  const filas = await consulta(`
    SELECT a.idJuego, a.Rol_Arbitro AS puesto, a.Estado_Asignacion AS estado, CONCAT(u.Nombre, ' ', u.Apellido_Paterno) AS nombre
      FROM Asignacion_Arbitro a JOIN Usuario u ON u.idUsuario = a.idUsuario
     WHERE a.idJuego IN (@ids)
     ORDER BY a.idJuego, CASE a.Rol_Arbitro WHEN 'Central' THEN 1 WHEN 'Lateral' THEN 2 WHEN 'Contralateral' THEN 3 WHEN 'Cuarto' THEN 4 ELSE 0 END`, { ids }, cx);
  const mapa = new Map();
  for (const f of filas) {
    const id = Number(f.idJuego);
    if (!mapa.has(id)) mapa.set(id, { central: null, total: 0, rechazados: 0, puestos: {} });
    const m = mapa.get(id);
    m.puestos[f.puesto] = { nombre: f.nombre, estado: f.estado };
    if (f.estado === 'Rechazado') { m.rechazados += 1; continue; }
    m.total += 1;
    if (f.puesto === 'Central') m.central = { nombre: f.nombre, estado: f.estado };
  }
  return mapa;
}

/** Resumen de los números del torneo (lo que muestran los indicadores). */
function resumir(torneo, inscritos, partidos, tabla) {
  const validos = partidos.filter((p) => p.estado !== 'Cancelado');
  const jugados = validos.filter((p) => p.estado === 'Finalizado');
  const porFecha = (a, b) => (a.fecha + a.inicio < b.fecha + b.inicio ? -1 : 1);
  const faltan = validos.filter((p) => p.situacion === 'falta_resultado').sort(porFecha);
  const enJuego = validos.filter((p) => p.situacion === 'en_juego').sort(porFecha);
  const goles = jugados.reduce((s, p) => s + p.golesLocal + p.golesVisitante, 0);
  const lider = C.lider(tabla);
  const pagos = (que) => inscritos.filter((i) => i.pago === que).length;
  return {
    equipos: inscritos.length,
    pagados: pagos('Pagado'), porValidar: pagos('Por validar') + pagos('Con discrepancia'), sinPagar: pagos('Sin pagar'),
    sinCosto: torneo.costo === 0,
    partidos: validos.length, jugados: jugados.length, sinResultado: faltan.length, enJuego: enJuego.length,
    porJugar: validos.filter((p) => p.situacion === 'programado').length,
    porJugarPagados: validos.filter((p) => p.situacion === 'programado' && p.pagado).length,
    cancelados: partidos.length - validos.length,
    jornadas: new Set(validos.map((p) => p.jornada)).size,
    goles, promedio: jugados.length ? Math.round((goles / jugados.length) * 10) / 10 : 0,
    lider: lider ? { idEquipo: lider.idEquipo, nombre: lider.nombre, pts: lider.pts, pj: lider.pj, dg: lider.dg } : null,
    pendiente: faltan[0] || null,
    jugandose: enJuego[0] || null
  };
}

/** "Liga a una vuelta + liguilla de 8" · "Eliminación directa" · "todos contra todos" (programado a mano) */
function textoFormato(torneo, equipos, partidos) {
  if (!torneo.formato) return C.formato(equipos, partidos.filter(S.esRegular));
  if (torneo.formato === K.COPA) return 'Eliminación directa';
  const c = torneo.config || {};
  const n = Number(c.clasificados) || 0;
  return `Liga ${c.idaVuelta ? 'ida y vuelta' : 'a una vuelta'}${n ? ` + liguilla de ${n}` : ''}`;
}

/** "Liga a una vuelta + liguilla de 8 · sáb y dom de 09:00 a 14:00 en Azul y Roja · desde el 5 dic 2026" */
function textoPlan(plan, canchas = []) {
  if (!plan) return 'sin formato';
  const que = plan.formato === K.COPA ? 'Eliminación directa'
    : `Liga ${plan.idaVuelta ? 'ida y vuelta' : 'a una vuelta'}${plan.clasificados ? ` + liguilla de ${plan.clasificados}` : ''}`;
  const dias = [...plan.dias].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((x) => DIAS[x]).join(', ');   // lunes primero
  const nombres = canchas.filter((c) => plan.canchas.includes(c.id)).map((c) => c.nombre).join(', ');
  return `${que} · ${dias} de ${plan.horaInicio} a ${plan.horaFin} (partidos de ${plan.duracion} min)` +
    `${nombres ? ` en ${nombres}` : ''} · desde el ${textoFecha(plan.desde)}`;
}

/**
 * Lo último que se sorteó y si se puede deshacer:
 * liga → la última ronda de liguilla o, si aún no hay, todo el calendario;
 * eliminación → la última ronda (si es la primera, se deshace todo el sorteo).
 */
function ultimaFase(torneo, partidos) {
  if (!torneo.formato || !partidos.length) return null;
  const elim = partidos.filter((p) => K.esEliminatoria(p.fase));
  let grupo, primera;
  if (torneo.formato === K.LIGA && !elim.length) {
    grupo = partidos;
    primera = true;
  } else {
    const ultima = Math.max(...partidos.map((p) => p.jornada));
    grupo = partidos.filter((p) => p.jornada === ultima);
    primera = torneo.formato === K.COPA ? ultima === Math.min(...partidos.map((p) => p.jornada)) : false;
  }
  const conResultado = grupo.filter((p) => p.estado === 'Finalizado').length;
  const conPago = grupo.filter((p) => p.pagado).length;
  let motivo = null;
  if (conResultado) motivo = `ya tiene ${conResultado} resultado${conResultado === 1 ? '' : 's'} capturado${conResultado === 1 ? '' : 's'}`;
  else if (conPago) motivo = `${conPago} de sus reservas ya tiene${conPago === 1 ? '' : 'n'} un pago registrado`;
  return {
    fase: primera ? null : grupo[0].fase, jornada: grupo[0].jornada, primera,
    partidos: grupo, total: grupo.length, puede: !motivo, motivo
  };
}

/* ------------------------------------------------------------------ */
/*  Listado                                                            */
/* ------------------------------------------------------------------ */
const ORDEN_FASE = { 'En curso': 0, 'Por cerrar': 0, Próximo: 1, Finalizado: 2, Cancelado: 3 };

router.get('/', asincrono(async (req, res) => {
  const hoy = hoyIso();
  const filas = await consulta(`
    SELECT t.idTorneo, t.Torneo AS nombre, t.idTipo_Cancha AS idTipo, tc.Tipo_Cancha AS tipo,
           CONVERT(CHAR(10), t.Fecha_Inicio, 23) AS inicio, CONVERT(CHAR(10), t.Fecha_Fin, 23) AS fin,
           t.Costo AS costo, t.Estado_Torneo AS estado, t.Formato AS formato, t.Calendario AS calendario,
           t.Plan_Calendario AS [plan],
           (SELECT COUNT(*) FROM Inscripcion_Torneo i WHERE i.idTorneo = t.idTorneo) AS equipos,
           (SELECT COUNT(*) FROM Juego j WHERE j.idTorneo = t.idTorneo AND j.Estado_Juego <> 'Cancelado') AS partidos,
           (SELECT COUNT(*) FROM Juego j WHERE j.idTorneo = t.idTorneo AND j.Estado_Juego = 'Finalizado') AS jugados
      FROM Torneo t JOIN Tipo_Cancha tc ON tc.idTipo_Cancha = t.idTipo_Cancha`);
  const torneos = filas.map((f) => ({
    ...normalizarTorneo(f, hoy), equipos: Number(f.equipos), partidos: Number(f.partidos), jugados: Number(f.jugados), campeon: null
  }));

  // Campeón de los torneos finalizados: ganador de la final (sorteo con eliminatorias) o primer lugar de la tabla
  const finalizados = torneos.filter((t) => t.fase === 'Finalizado' && t.jugados > 0);
  if (finalizados.length) {
    const ids = finalizados.map((t) => t.idTorneo);
    const [partidos, inscritos] = await consulta(`
      ${S.SELECT_PARTIDOS} WHERE j.idTorneo IN (@ids) AND j.Estado_Juego = 'Finalizado';
      SELECT i.idTorneo, i.idEquipo, q.Equipo AS nombre FROM Inscripcion_Torneo i JOIN Equipo q ON q.idEquipo = i.idEquipo
       WHERE i.idTorneo IN (@ids);`, { ids });
    for (const t of finalizados) {
      const equipos = inscritos.filter((i) => Number(i.idTorneo) === t.idTorneo).map((i) => ({ idEquipo: Number(i.idEquipo), nombre: i.nombre }));
      const suyos = partidos.filter((p) => Number(p.idTorneo) === t.idTorneo).map(S.normalizarPartido);
      const tabla = S.tablaRegular(equipos, suyos);
      if (t.formato) {
        const id = K.campeon(t.config, suyos, tabla);
        const nombres = new Map([...equipos.map((e) => [e.idEquipo, e.nombre]), ...suyos.flatMap((p) => [[p.idLocal, p.local], [p.idVisitante, p.visitante]])]);
        t.campeon = id ? nombres.get(id) || null : null;
      } else {
        const l = C.lider(tabla);
        t.campeon = l ? l.nombre : null;
      }
    }
  }

  torneos.sort((a, b) => ORDEN_FASE[a.fase] - ORDEN_FASE[b.fase]
    || (a.fase === 'Finalizado' || a.fase === 'Cancelado' ? (a.fin < b.fin ? 1 : a.fin > b.fin ? -1 : 0) : (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0))
    || a.nombre.localeCompare(b.nombre, 'es'));
  const cuenta = (...fases) => torneos.filter((t) => fases.includes(t.fase)).length;
  res.json({
    hoy,
    torneos: torneos.map(publico),
    resumen: {
      total: torneos.length, enCurso: cuenta('En curso', 'Por cerrar'), porCerrar: cuenta('Por cerrar'),
      proximos: cuenta('Próximo'), finalizados: cuenta('Finalizado'), cancelados: cuenta('Cancelado')
    }
  });
}));

/* ------------------------------------------------------------------ */
/*  Catálogos del formulario                                           */
/* ------------------------------------------------------------------ */
router.get('/catalogos', asincrono(async (req, res) => {
  const [tipos, canchas, equipos] = await consulta(`
    SELECT idTipo_Cancha AS id, Tipo_Cancha AS nombre FROM Tipo_Cancha ORDER BY idTipo_Cancha;
    SELECT idCancha AS id, Cancha AS nombre, idTipo_Cancha AS idTipo FROM Cancha WHERE Estado_Cancha = 'Activa' ORDER BY Cancha;
    SELECT q.idEquipo AS id, q.Equipo AS nombre, CONCAT(u.Nombre, ' ', u.Apellido_Paterno) AS responsable
      FROM Equipo q JOIN Usuario u ON u.idUsuario = q.idUsuario ORDER BY q.Equipo;`);
  res.json({
    tipos: tipos.map((t) => {
      const suyas = canchas.filter((c) => Number(c.idTipo) === Number(t.id));
      return {
        id: Number(t.id), nombre: t.nombre,
        canchas: suyas.map((c) => c.nombre),
        listaCanchas: suyas.map((c) => ({ id: Number(c.id), nombre: c.nombre })),
        duracion: V.esFutbol11(t.nombre) ? 120 : 60
      };
    }),
    equipos: equipos.map((q) => ({ ...q, id: Number(q.id) })),
    hoy: hoyIso(), apertura: V.HORA_APERTURA, cierre: V.HORA_CIERRE, duraciones: V.DURACIONES
  });
}));

/* ------------------------------------------------------------------ */
/*  Crear                                                              */
/* ------------------------------------------------------------------ */
// Formato y horario del sorteo (opcionales): se guardan en Torneo.Plan_Calendario
const CAMPOS_PLAN = ['formato', 'idaVuelta', 'clasificados', 'desde', 'dias', 'horaInicio', 'horaFin', 'duracion', 'canchas', 'alargar', 'arbitros'];
const CAMPOS_TORNEO = ['nombre', 'idTipo', 'fechaInicio', 'fechaFin', 'costo', 'estado', 'equipos', ...CAMPOS_PLAN];

/**
 * Otro torneo con el mismo nombre, sin distinguir mayúsculas ni acentos
 * ("Copa Navideña" = "copa navidena"). Devuelve su nombre o null.
 */
async function nombreRepetido(nombre, idActual, cx) {
  const [t] = await consulta('SELECT TOP (1) Torneo AS nombre FROM Torneo WHERE Torneo COLLATE Latin1_General_CI_AI = @nombre COLLATE Latin1_General_CI_AI AND idTorneo <> @idActual',
    { nombre, idActual }, cx);
  return t ? t.nombre : null;
}
const mensajeRepetido = (otro) => `Ya existe un torneo llamado "${otro}". Escribe otro nombre.`;

/** Modalidad existente, nombre sin repetir y equipos existentes. */
async function revisarDatos(d, cx, idActual = 0) {
  const [r] = await consulta('SELECT Tipo_Cancha AS tipo FROM Tipo_Cancha WHERE idTipo_Cancha = @idTipo', { idTipo: d.idTipo }, cx);
  const errores = {};
  if (!r) errores.idTipo = 'La modalidad no existe.';
  const otro = await nombreRepetido(d.nombre, idActual, cx);
  if (otro) errores.nombre = mensajeRepetido(otro);
  let equipos = [];
  if (d.equipos.length) {
    equipos = await consulta('SELECT idEquipo, Equipo AS nombre FROM Equipo WHERE idEquipo IN (@ids)', { ids: d.equipos }, cx);
    if (equipos.length !== d.equipos.length) errores.equipos = 'Uno de los equipos ya no existe. Cierra el panel y vuelve a abrirlo.';
  }
  if (Object.keys(errores).length) throw errorValidacion(errores);
  return { tipo: r.tipo, equipos: new Map(equipos.map((q) => [Number(q.idEquipo), q.nombre])) };
}

/**
 * Formato y horario del sorteo. Las reglas (public/js/calendario.js) son las mismas que revisa la página:
 * si no se cumplen, alguien se la saltó (validacionEvadida). Que las canchas sigan activas se revisa aparte
 * porque pudo cambiar mientras el panel estaba abierto.
 * @returns {Promise<{plan: object|null, canchas: Array}>}
 */
async function revisarPlan(cuerpo, d, cx, { desdeAnterior = null } = {}) {
  const sinCanchas = { inicio: d.fechaInicio, fin: d.fechaFin };
  const v = K.validarPlan(cuerpo, sinCanchas);
  if (!v.ok) throw validacionEvadida(v.errores);
  if (!v.datos) return { plan: null, canchas: [] };
  const canchas = await canchasDe(d.idTipo, cx);
  const errores = {};
  if (v.datos.canchas.some((c) => !canchas.some((x) => x.id === c))) {
    errores.canchas = 'Una de las canchas ya no está activa en esta modalidad. Vuelve a elegirlas.';
  }
  // El primer día de juego no puede haber pasado (si se dejó igual al editar, se respeta)
  if (v.datos.desde !== desdeAnterior && v.datos.desde < hoyIso()) errores.desde = 'Esa fecha ya pasó. Elige hoy o un día después.';
  if (Object.keys(errores).length) throw errorValidacion(errores);
  const p = v.datos;
  return {
    plan: { v: 1, formato: p.formato, idaVuelta: p.idaVuelta, clasificados: p.clasificados, desde: p.desde, dias: p.dias,
      horaInicio: p.horaInicio, horaFin: p.horaFin, duracion: p.duracion, canchas: p.canchas, alargar: p.alargar, arbitros: p.arbitros },
    canchas
  };
}

/* ¿Ya existe un torneo con ese nombre? (la página lo pregunta mientras se escribe) */
router.get('/nombre-disponible', asincrono(async (req, res) => {
  const nombre = typeof req.query.nombre === 'string' ? req.query.nombre.trim() : '';
  const id = req.query.id === undefined || req.query.id === '' ? 0 : idValido(req.query.id);
  if (nombre.length < 3 || nombre.length > 50) return res.json({ disponible: true });
  const otro = await nombreRepetido(nombre, id);
  res.json(otro ? { disponible: false, mensaje: mensajeRepetido(otro) } : { disponible: true });
}));

router.post('/', contexto('TORNEO_CREADO', MODULO, 'Torneo'), soloCampos(CAMPOS_TORNEO), asincrono(async (req, res) => {
  const v = V.validarTorneo(req.body, { nuevo: true });
  if (!v.ok) throw validacionEvadida(v.errores);
  const d = v.datos;
  // Un torneo nuevo no puede empezar ni terminar en una fecha que ya pasó
  const pasadas = V.fechasPasadas(d, { hoy: hoyIso() });
  if (Object.keys(pasadas).length) throw errorValidacion(pasadas);

  const { id, tipo, nombres, plan, canchas } = await transaccion(async (cx) => {
    const { tipo, equipos } = await revisarDatos(d, cx);
    const { plan, canchas } = await revisarPlan(req.body, d, cx);
    const r = await consulta(`
      INSERT INTO Torneo (idTipo_Cancha, Torneo, Fecha_Inicio, Fecha_Fin, Costo, Estado_Torneo, Plan_Calendario)
      VALUES (@idTipo, @nombre, @fechaInicio, @fechaFin, @costo, 'Abierto', @plan)`, { ...d, plan: plan ? JSON.stringify(plan) : null }, cx);
    for (const idEquipo of d.equipos) {
      await consulta(`INSERT INTO Inscripcion_Torneo (idTorneo, idEquipo, idPago, Fecha_Inscripcion, Estado_Inscripcion)
                      VALUES (@idTorneo, @idEquipo, NULL, GETDATE(), 'Pendiente')`, { idTorneo: r.insertId, idEquipo }, cx);
    }
    await sincronizarInscripciones(r.insertId, cx);
    return { id: r.insertId, tipo, nombres: d.equipos.map((e) => equipos.get(e)), plan, canchas };
  });

  await bitacora.registrar(req, {
    accion: 'TORNEO_CREADO', modulo: MODULO, tabla: 'Torneo', idRegistro: id,
    descripcion: (`Creó el torneo "${d.nombre}" (${tipo}) del ${textoFecha(d.fechaInicio)} al ${textoFecha(d.fechaFin)}, ` +
      `inscripción ${d.costo ? `de ${dinero(d.costo)}` : 'gratis'}` + (plan ? `. Formato: ${textoPlan(plan, canchas)}` : '') +
      (nombres.length ? `. Equipos inscritos: ${nombres.join(', ')}` : '')).slice(0, 500),
    despues: { torneo: d.nombre, modalidad: tipo, inicio: d.fechaInicio, fin: d.fechaFin, costo: d.costo, equipos: nombres, plan }
  });
  res.status(201).json({
    mensaje: `Torneo "${d.nombre}" creado.` + (plan ? ' Cuando estén inscritos los equipos, entra al torneo y da clic en "Sortear calendario".' : ''),
    torneo: { id, nombre: d.nombre, idTipo: d.idTipo, tipo }
  });
}));

/* ------------------------------------------------------------------ */
/*  Detalle                                                            */
/* ------------------------------------------------------------------ */
/** Lado de una llave del cuadro con el nombre del equipo. */
function conNombres(vista, nombres) {
  if (!vista) return null;
  for (const r of vista.rondas) {
    for (const l of r.llaves) {
      for (const lado of ['local', 'visitante']) if (l[lado].idEquipo) l[lado].nombre = nombres.get(l[lado].idEquipo) || '';
      if (l.partido) {
        const p = l.partido;
        l.partido = {
          idJuego: p.idJuego, situacion: p.situacion, golesLocal: p.golesLocal, golesVisitante: p.golesVisitante,
          penalesLocal: p.penalesLocal, penalesVisitante: p.penalesVisitante, porDefault: p.porDefault,
          fecha: p.fecha, inicio: p.inicio, cancha: p.cancha, ganador: p.ganador || null
        };
      }
    }
  }
  return vista;
}

async function detalle(id, cx) {
  const torneo = await torneoPorId(id, cx);
  if (!torneo) throw new ErrorApp(404, 'El torneo no existe.');
  const inscritos = await inscritosDe(id, torneo.costo, cx);
  const partidos = await S.partidosDe(id, cx);
  const t = S.ahora();
  const arbitros = await arbitrosDe(partidos.map((p) => p.idJuego), cx);
  for (const p of partidos) {
    const a = arbitros.get(p.idJuego);
    p.arbitro = a && a.central ? a.central : null;
    p.arbitros = a ? a.total : 0;
    p.puestos = V.puestosDe(p.superficie).length;
    // Un renglón por puesto que usa la modalidad (vacío si nadie lo tiene)
    p.cuerpo = V.puestosDe(p.superficie).map((puesto) => ({ puesto, ...((a && a.puestos[puesto]) || { nombre: null, estado: null }) }));
    p.situacion = situacion(p, t.texto);
  }
  const equipos = inscritos.map((i) => ({ idEquipo: i.idEquipo, nombre: i.nombre }));
  const clasificacion = Object.fromEntries(C.VISTAS.map((vista) => [vista, S.tablaRegular(equipos, partidos, vista)]));

  let calendario = null;
  if (torneo.formato) {
    const config = torneo.config;
    const nombres = new Map([...equipos.map((e) => [e.idEquipo, e.nombre]),
      ...partidos.flatMap((p) => [[p.idLocal, p.local], [p.idVisitante, p.visitante]])]);
    const semillas = K.semillasDe(clasificacion.general, Number(config.clasificados) || 0);
    for (const p of partidos) {
      if (K.esEliminatoria(p.fase)) p.ganador = K.ganador(p, { desempate: K.desempateDe(torneo.formato, p.fase), semillas });
    }
    const sig = K.siguiente(config, partidos, clasificacion.general);
    let campeon = null;
    if (sig.tipo === 'campeon') campeon = sig.idEquipo;
    else if (sig.tipo === 'terminado') campeon = (C.lider(clasificacion.general) || {}).idEquipo || null;
    const deshacer = ultimaFase(torneo, partidos);
    calendario = {
      formato: torneo.formato, idaVuelta: Boolean(config.idaVuelta), clasificados: Number(config.clasificados) || 0,
      programa: config.programa || null, pendiente: config.pendiente || null,
      siguiente: {
        tipo: sig.tipo, fase: sig.fase || (sig.ronda ? sig.ronda.fase : null),
        cruces: sig.tipo === 'generar' ? sig.cruces.map((c) => ({ ...c, local: nombres.get(c.idLocal), visitante: nombres.get(c.idVisitante) })) : null
      },
      cuadro: conNombres(K.cuadroVista(config, partidos, clasificacion.general), nombres),
      campeon: campeon ? { idEquipo: campeon, nombre: nombres.get(campeon) || '' } : null,
      deshacer: deshacer ? { fase: deshacer.fase, primera: deshacer.primera, total: deshacer.total, puede: deshacer.puede, motivo: deshacer.motivo } : null
    };
  }
  return {
    torneo: publico(torneo), ahora: t.texto, inscritos, partidos, clasificacion,
    resumen: resumir(torneo, inscritos, partidos, clasificacion.general),
    formato: textoFormato(torneo, equipos, partidos),
    calendario
  };
}

router.get('/:id', asincrono(async (req, res) => {
  res.json(await detalle(idValido(req.params.id)));
}));

/* ------------------------------------------------------------------ */
/*  Editar                                                             */
/* ------------------------------------------------------------------ */
router.put('/:id', contexto('TORNEO_EDITADO', MODULO, 'Torneo'), soloCampos(CAMPOS_TORNEO), asincrono(async (req, res) => {
  const id = idValido(req.params.id);
  const v = V.validarTorneo(req.body, { nuevo: false });
  if (!v.ok) throw validacionEvadida(v.errores);
  const d = v.datos;
  if (req.body.equipos === undefined) throw validacionEvadida({ equipos: 'Falta la lista de equipos.' });

  const r = await transaccion(async (cx) => {
    const antes = await torneoPorId(id, cx, { bloquear: true });
    if (!antes) throw new ErrorApp(404, 'El torneo no existe.');
    // Fechas que ya pasaron: solo si se cambiaron (un torneo en curso conserva su inicio)
    const pasadas = V.fechasPasadas(d, { hoy: hoyIso(), antes });
    if (Object.keys(pasadas).length) throw errorValidacion(pasadas);
    const { tipo, equipos: nombresNuevos } = await revisarDatos(d, cx, id);
    const inscritos = await inscritosDe(id, antes.costo, cx);
    const [j] = await consulta(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN Estado_Juego <> 'Cancelado' THEN 1 ELSE 0 END) AS validos,
             SUM(CASE WHEN Estado_Juego = 'Finalizado' THEN 1 ELSE 0 END) AS jugados,
             SUM(CASE WHEN Estado_Juego = 'Programado' THEN 1 ELSE 0 END) AS programados,
             CONVERT(CHAR(10), MIN(CASE WHEN Estado_Juego <> 'Cancelado' THEN Fecha_Juego END), 23) AS primero,
             CONVERT(CHAR(10), MAX(CASE WHEN Estado_Juego <> 'Cancelado' THEN Fecha_Juego END), 23) AS ultimo
        FROM Juego WHERE idTorneo = @id`, { id }, cx);
    const partidos = { total: Number(j.total), validos: Number(j.validos || 0), jugados: Number(j.jugados || 0), programados: Number(j.programados || 0) };

    const errores = {};
    // Modalidad: los partidos ya están en canchas de la modalidad actual
    if (d.idTipo !== antes.idTipo && partidos.total) {
      errores.idTipo = `Ya tiene partidos en canchas de ${antes.tipo}; la modalidad ya no se puede cambiar.`;
    }
    // Fechas: deben abarcar todos los partidos
    if (j.primero && d.fechaInicio > j.primero) errores.fechaInicio = `Hay partidos desde el ${textoFecha(j.primero)}; el inicio no puede ser después.`;
    if (j.ultimo && d.fechaFin < j.ultimo) errores.fechaFin = `Hay partidos hasta el ${textoFecha(j.ultimo)}; el fin no puede ser antes.`;
    // Costo: ya hay pagos con el costo anterior
    const conPago = inscritos.filter((i) => i.idPago);
    if (d.costo !== antes.costo && conPago.length) {
      errores.costo = `${conPago.length} equipo(s) ya pagaron ${dinero(antes.costo)}; el costo ya no se puede cambiar.`;
    }
    // Equipos que salen / entran
    const actuales = new Set(inscritos.map((i) => i.idEquipo));
    const nuevos = new Set(d.equipos);
    const salen = inscritos.filter((i) => !nuevos.has(i.idEquipo));
    const entran = d.equipos.filter((e) => !actuales.has(e));
    const atorados = salen.filter((i) => i.bloqueado);
    if (antes.formato && (salen.length || entran.length)) {
      errores.equipos = 'Ya se hizo el sorteo del calendario: los equipos ya no se pueden cambiar. ' +
        'Si todavía no hay resultados, deshaz el sorteo (en Partidos) y vuelve a sortear.';
    } else if (atorados.length) {
      errores.equipos = `${atorados.map((i) => i.nombre).join(', ')} ya ${atorados.length === 1 ? 'tiene' : 'tienen'} pago o partidos en este torneo; no se puede${atorados.length === 1 ? '' : 'n'} quitar.`;
    } else if (entran.length && d.estado !== 'Abierto') {
      errores.equipos = 'Solo se pueden inscribir equipos mientras el torneo está Abierto.';
    }
    // Estado
    if (d.estado === 'Finalizado' && antes.estado !== 'Finalizado') {
      if (partidos.programados) {
        errores.estado = `Faltan ${partidos.programados} partido(s) sin resultado o por jugar. Registra sus resultados (o elimínalos en Árbitros) antes de finalizar.`;
      } else if (!partidos.jugados) {
        errores.estado = 'No se puede finalizar un torneo sin resultados. Si ya no se jugará, márcalo como Cancelado.';
      }
    }
    // Formato y horario del sorteo: solo mientras no haya partidos (si no viene, se queda como estaba)
    const cambiaPlan = req.body.formato !== undefined;
    if (cambiaPlan && (antes.formato || partidos.total)) {
      errores.formato = antes.formato ? 'Ya se hizo el sorteo: el formato ya no cambia. Si todavía no hay resultados, deshaz el sorteo en Partidos.'
        : 'Este torneo ya tiene partidos programados a mano; el sorteo es para torneos sin partidos.';
    }
    if (Object.keys(errores).length) throw errorValidacion(errores);
    let plan = antes.plan, canchas = [];
    if (cambiaPlan) ({ plan, canchas } = await revisarPlan(req.body, d, cx, { desdeAnterior: antes.plan ? antes.plan.desde : null }));
    else if (antes.plan && d.idTipo !== antes.idTipo) plan = null;   // las canchas elegidas eran de la otra modalidad

    await consulta(`
      UPDATE Torneo SET idTipo_Cancha = @idTipo, Torneo = @nombre, Fecha_Inicio = @fechaInicio, Fecha_Fin = @fechaFin,
                        Costo = @costo, Estado_Torneo = @estado, Plan_Calendario = @plan
       WHERE idTorneo = @id`, { ...d, id, plan: plan ? JSON.stringify(plan) : null }, cx);
    for (const i of salen) {
      await consulta('DELETE FROM Inscripcion_Torneo WHERE idTorneo = @id AND idEquipo = @idEquipo AND idPago IS NULL', { id, idEquipo: i.idEquipo }, cx);
    }
    for (const idEquipo of entran) {
      await consulta(`INSERT INTO Inscripcion_Torneo (idTorneo, idEquipo, idPago, Fecha_Inscripcion, Estado_Inscripcion)
                      VALUES (@id, @idEquipo, NULL, GETDATE(), 'Pendiente')`, { id, idEquipo }, cx);
    }
    await sincronizarInscripciones(id, cx);

    // Si cambió el nombre, las reservas de sus partidos lo muestran ya corregido
    if (d.nombre !== antes.nombre) {
      await consulta(`
        UPDATE Reserva
           SET Descripcion = LEFT(CONCAT(@nombre, ' · ',
                 (SELECT IIF(j.Fase = 'Regular', CONCAT('Jornada ', j.Jornada), j.Fase) FROM Juego j WHERE j.idReserva = Reserva.idReserva), ' · ',
                 (SELECT el.Equipo FROM Juego j JOIN Equipo el ON el.idEquipo = j.idEquipo_Local WHERE j.idReserva = Reserva.idReserva), ' vs ',
                 (SELECT ev.Equipo FROM Juego j JOIN Equipo ev ON ev.idEquipo = j.idEquipo_Visitante WHERE j.idReserva = Reserva.idReserva)), 255)
         WHERE idReserva IN (SELECT j.idReserva FROM Juego j WHERE j.idTorneo = @id AND j.idReserva IS NOT NULL)`,
      { nombre: d.nombre, id }, cx);
    }

    // Al cancelar: los partidos sin resultado se cancelan y las canchas de los que no se han jugado quedan libres
    let cancelados = 0, liberadas = 0;
    if (d.estado === 'Cancelado' && antes.estado !== 'Cancelado' && partidos.programados) {
      const estados = await idsEstados(cx);
      const lib = await consulta(`
        UPDATE Reserva SET idEstado_Reserva = @cancelada
         WHERE idEstado_Reserva IN (@activos)
           AND idReserva IN (SELECT idReserva FROM Juego
                              WHERE idTorneo = @id AND Estado_Juego = 'Programado' AND Fecha_Juego > GETDATE() AND idReserva IS NOT NULL)`,
      { id, cancelada: estados.Cancelada, activos: [estados.Pendiente, estados.Confirmada] }, cx);
      liberadas = lib.affectedRows;
      const can = await consulta("UPDATE Juego SET Estado_Juego = 'Cancelado' WHERE idTorneo = @id AND Estado_Juego = 'Programado'", { id }, cx);
      cancelados = can.affectedRows;
    }
    const despues = await torneoPorId(id, cx);
    if (!canchas.length && (antes.plan || despues.plan)) canchas = await canchasDe(d.idTipo, cx);
    return { antes, despues, tipo, salen, entran: entran.map((e) => nombresNuevos.get(e)), cancelados, liberadas, canchas };
  });

  const { antes, despues } = r;
  const resumen = (t, tipoTexto) => ({
    nombre: t.nombre, modalidad: tipoTexto, inicio: t.inicio, fin: t.fin, costo: dinero(t.costo), estado: t.estado
  });
  const dif = bitacora.diferencias(resumen(antes, antes.tipo), resumen(despues, r.tipo));
  const partes = dif.campos.map((c) => `${c}: "${dif.antes[c]}" → "${dif.despues[c]}"`);
  const planAntes = textoPlan(antes.plan, r.canchas), planDespues = textoPlan(despues.plan, r.canchas);
  if (planAntes !== planDespues) partes.push(`formato: "${planAntes}" → "${planDespues}"`);
  if (r.entran.length) partes.push(`inscribió a ${r.entran.join(', ')}`);
  if (r.salen.length) partes.push(`quitó a ${r.salen.map((i) => i.nombre).join(', ')}`);
  if (r.cancelados) partes.push(`${r.cancelados} partido(s) cancelado(s)${r.liberadas ? ` y ${r.liberadas} cancha(s) liberada(s)` : ''}`);
  if (partes.length) {
    await bitacora.registrar(req, {
      accion: 'TORNEO_EDITADO', modulo: MODULO, tabla: 'Torneo', idRegistro: id,
      descripcion: `Editó el torneo "${despues.nombre}". ${partes.join('; ')}`.slice(0, 500),
      antes: { ...dif.antes, ...(r.salen.length ? { equiposQuitados: r.salen.map((i) => i.nombre) } : {}), ...(planAntes !== planDespues ? { plan: antes.plan } : {}) },
      despues: { ...dif.despues, ...(r.entran.length ? { equiposInscritos: r.entran } : {}), ...(r.cancelados ? { partidosCancelados: r.cancelados } : {}),
        ...(planAntes !== planDespues ? { plan: despues.plan } : {}) }
    });
  }
  let mensaje = partes.length ? 'Torneo actualizado.' : 'No había cambios que guardar.';
  if (r.cancelados) mensaje = `Torneo cancelado. ${r.cancelados} partido(s) se cancelaron${r.liberadas ? ` y ${r.liberadas} cancha(s) quedaron libres` : ''}.`;
  res.json({ mensaje });
}));

/* ------------------------------------------------------------------ */
/*  Eliminar                                                           */
/* ------------------------------------------------------------------ */
router.delete('/:id', contexto('TORNEO_ELIMINADO', MODULO, 'Torneo'), soloCampos([]), asincrono(async (req, res) => {
  const id = idValido(req.params.id);
  const { torneo, quitados } = await transaccion(async (cx) => {
    const torneo = await torneoPorId(id, cx, { bloquear: true });
    if (!torneo) throw new ErrorApp(404, 'El torneo no existe.');
    const [c] = await consulta(`
      SELECT (SELECT COUNT(*) FROM Juego WHERE idTorneo = @id) AS partidos,
             (SELECT COUNT(*) FROM Inscripcion_Torneo WHERE idTorneo = @id AND idPago IS NOT NULL) AS pagos`, { id }, cx);
    if (Number(c.partidos)) {
      throw new ErrorApp(409, `"${torneo.nombre}" tiene ${c.partidos} partido(s) registrados y se conserva como historial. ` +
        'Si ya no se jugará, edítalo y márcalo como Cancelado.');
    }
    if (Number(c.pagos)) {
      throw new ErrorApp(409, `"${torneo.nombre}" tiene ${c.pagos} pago(s) de inscripción registrados. Márcalo como Cancelado en su lugar.`);
    }
    const quitados = await inscritosDe(id, torneo.costo, cx);
    await consulta('DELETE FROM Inscripcion_Torneo WHERE idTorneo = @id', { id }, cx);
    await consulta('DELETE FROM Torneo WHERE idTorneo = @id', { id }, cx);
    return { torneo, quitados };
  });
  await bitacora.registrar(req, {
    accion: 'TORNEO_ELIMINADO', modulo: MODULO, tabla: 'Torneo', idRegistro: id,
    descripcion: `Eliminó el torneo "${torneo.nombre}" (${torneo.tipo}, ${textoFecha(torneo.inicio)} – ${textoFecha(torneo.fin)})` +
      (quitados.length ? ` y sus ${quitados.length} inscripción(es) sin pago` : ''),
    antes: { torneo: torneo.nombre, modalidad: torneo.tipo, inicio: torneo.inicio, fin: torneo.fin, costo: torneo.costo, equipos: quitados.map((q) => q.nombre) }
  });
  res.json({ mensaje: `Torneo "${torneo.nombre}" eliminado.` });
}));

/* ------------------------------------------------------------------ */
/*  Calendario por sorteo                                              */
/* ------------------------------------------------------------------ */
const CAMPOS_PROGRAMA = ['desde', 'dias', 'horaInicio', 'horaFin', 'duracion', 'canchas', 'alargar', 'arbitros'];

/** Reintenta si dos operaciones toman el mismo folio de reserva al mismo tiempo. */
async function conFolios(fn) {
  for (let intento = 1; ; intento++) {
    try { return await transaccion(fn); } catch (err) {
      if (err && err.errno === 1062 && /folio/i.test(err.message) && intento < 3) continue;
      throw err;
    }
  }
}

/** Canchas activas de la modalidad del torneo (las únicas que puede usar el sorteo). */
async function canchasDe(idTipo, cx) {
  return (await consulta("SELECT idCancha AS id, Cancha AS nombre FROM Cancha WHERE Estado_Cancha = 'Activa' AND idTipo_Cancha = @idTipo ORDER BY Cancha",
    { idTipo }, cx)).map((c) => ({ id: Number(c.id), nombre: c.nombre }));
}

/** El sorteo solo se hace en torneos abiertos, sin sorteo previo y sin partidos programados a mano. */
async function revisarSorteable(torneo, cx) {
  if (!torneo) throw new ErrorApp(404, 'El torneo no existe.');
  if (torneo.estado !== 'Abierto') throw new ErrorApp(409, `El torneo está ${torneo.estado.toLowerCase()}; ya no se sortea su calendario.`);
  if (torneo.formato) throw new ErrorApp(409, 'Este torneo ya tiene su calendario sorteado. Para volver a sortearlo, primero deshaz el sorteo (en Partidos).');
  const [c] = await consulta("SELECT COUNT(*) AS n FROM Juego WHERE idTorneo = @id AND Estado_Juego <> 'Cancelado'", { id: torneo.idTorneo }, cx);
  if (Number(c.n)) {
    throw new ErrorApp(409, 'Este torneo ya tiene partidos programados a mano. El sorteo es para torneos sin partidos; ' +
      'sigue programándolos con "Programar partido".');
  }
}

/** Campo del formulario de Editar torneo donde se corrige cada problema del plan. */
const DONDE = {
  formato: 'el formato', clasificados: 'la liguilla', desde: 'el primer día de juego', dias: 'los días de juego',
  duracion: 'la duración de los partidos', horaInicio: 'el horario', horaFin: 'el horario', canchas: 'las canchas', alargar: 'la fecha de fin'
};

/**
 * El sorteo es de un clic: usa el formato y el horario que se guardaron al crear o editar el torneo.
 * Si el primer día ya pasó (el torneo se creó hace días), se empieza hoy.
 * Los problemas se devuelven como un mensaje claro (aquí no hay formulario donde marcarlos).
 */
async function datosDelSorteo(torneo, cx) {
  const plan = torneo.plan;
  if (!plan) {
    throw new ErrorApp(409, 'Este torneo todavía no tiene formato. Abre "Editar torneo", elige Liga o Eliminación directa y cuándo se juega; después el sorteo es de un clic.');
  }
  const hoy = hoyIso();
  const equipos = await S.equiposDe(torneo.idTorneo, cx);
  const canchas = await canchasDe(torneo.idTipo, cx);
  const ctx = { hoy, inicio: torneo.inicio, fin: torneo.fin, canchas: canchas.map((c) => c.id), equipos: equipos.length };
  const v = K.validarSorteo({ ...plan, desde: plan.desde < hoy ? hoy : plan.desde }, ctx);
  if (!v.ok) {
    const [campo, texto] = Object.entries(v.errores)[0];
    const arreglo = equipos.length < 2 || campo === 'formato' && /equipos/.test(texto) ? 'Inscribe más equipos en Editar torneo.'
      : `Corrige ${DONDE[campo] || 'el formato'} en Editar torneo.`;
    throw new ErrorApp(409, `Todavía no se puede sortear: ${texto} ${arreglo}`);
  }
  return { d: v.datos, equipos, canchas };
}

/** Si el calendario no cabe, el mismo aviso pero como mensaje (con lo que hay que cambiar en Editar torneo). */
function noCabe(torneo, d, plan) {
  const err = S.errorNoCabe(torneo, d, plan);
  const texto = Object.values((err.extra && err.extra.errores) || {})[0] || err.message;
  return new ErrorApp(409, texto
    .replace('Marca "Alargar la fecha de fin"', 'En Editar torneo marca "Si no alcanza el tiempo, alargar la fecha de fin"')
    .replace('Elige más días de juego, más canchas', 'En Editar torneo elige más días de juego, más canchas'));
}

router.get('/:id/calendario/previa', asincrono(async (req, res) => {
  const id = idValido(req.params.id);
  const torneo = await torneoPorId(id);
  try {
    await revisarSorteable(torneo);
    const { d, equipos } = await datosDelSorteo(torneo);
    const plan = await S.planear(undefined, torneo, d, equipos);
    if (!plan.r.ok) throw noCabe(torneo, d, plan);
    res.json({ puede: true, resumen: S.resumenPlan(torneo, d, plan) });
  } catch (err) {
    // Algo del formato no deja sortear: es información para la página, no un error de la solicitud
    if (err instanceof ErrorApp && err.estado === 409) return res.json({ puede: false, mensaje: err.message });
    throw err;
  }
}));

router.post('/:id/calendario', contexto('CALENDARIO_GENERADO', MODULO, 'Torneo'), soloCampos([]), asincrono(async (req, res) => {
  const id = idValido(req.params.id);
  const r = await conFolios(async (cx) => {
    const torneo = await torneoPorId(id, cx, { bloquear: true });
    await revisarSorteable(torneo, cx);
    const { d, equipos, canchas } = await datosDelSorteo(torneo, cx);
    const plan = await S.planear(cx, torneo, d, equipos);
    if (!plan.r.ok) throw noCabe(torneo, d, plan);
    const alta = await S.crearPartidos(cx, torneo, plan.r.partidos, { arbitros: d.arbitros });
    const config = {
      v: 1, formato: d.formato, idaVuelta: d.idaVuelta, clasificados: d.clasificados,
      sorteo: plan.sorteados,
      cuadro: d.formato === K.COPA ? K.cuadroEliminacion(plan.sorteados) : null,
      programa: { dias: d.dias, horaInicio: d.horaInicio, horaFin: d.horaFin, duracion: d.duracion, canchas: d.canchas, alargar: d.alargar, arbitros: d.arbitros },
      pendiente: null, sorteadoEl: S.ahora().texto
    };
    const nuevaFin = plan.r.ultima > torneo.fin ? plan.r.ultima : null;
    await consulta(`UPDATE Torneo SET Formato = @formato, Calendario = @calendario${nuevaFin ? ', Fecha_Fin = @nuevaFin' : ''} WHERE idTorneo = @id`,
      { formato: d.formato, calendario: JSON.stringify(config), nuevaFin, id }, cx);
    const nombres = new Map(equipos.map((q) => [q.idEquipo, q.nombre]));
    return { torneo, d, plan, alta, nuevaFin, nombres, canchas };
  });

  const { torneo, d, plan, alta, nuevaFin } = r;
  const resumen = S.resumenPlan(torneo, d, plan);
  const formatoTexto = d.formato === K.LIGA
    ? `liga ${d.idaVuelta ? 'ida y vuelta' : 'a una vuelta'} con ${plan.rondas.length} jornadas${d.clasificados ? ` y liguilla de ${d.clasificados}` : ''}`
    : `eliminación directa empezando por ${conArticulo(plan.rondas[0].fase)}`;
  const diasTexto = d.dias.map((x) => K.DIAS_SEMANA[x].toLowerCase()).join(', ');
  const canchasTexto = r.canchas.filter((c) => d.canchas.includes(c.id)).map((c) => c.nombre).join(', ');
  await bitacora.registrar(req, {
    accion: 'CALENDARIO_GENERADO', modulo: MODULO, tabla: 'Torneo', idRegistro: id,
    descripcion: (`Sorteó el calendario de "${torneo.nombre}": ${formatoTexto}. ${alta.total} partidos del ${textoFecha(plan.r.primera)} ` +
      `al ${textoFecha(plan.r.ultima)} (${diasTexto} de ${d.horaInicio} a ${d.horaFin} en ${canchasTexto}). ` +
      `Reservas ${alta.primerFolio} a ${alta.ultimoFolio}` +
      (d.arbitros ? `; árbitros asignados${alta.sinArbitro ? ` (${alta.sinArbitro} partido(s) sin árbitro libre)` : ''}` : '') +
      (nuevaFin ? `. El fin del torneo pasó del ${textoFecha(torneo.fin)} al ${textoFecha(nuevaFin)}` : '')).slice(0, 500),
    despues: {
      formato: d.formato, idaVuelta: d.idaVuelta, clasificados: d.clasificados, partidos: alta.total, jornadas: plan.rondas.length,
      primera: plan.r.primera, ultima: plan.r.ultima, orden: plan.sorteados.map((x) => r.nombres.get(x)), nuevaFin
    }
  });
  const msg = d.formato === K.LIGA
    ? `¡Sorteo listo! Se programaron ${alta.total} partidos en ${plan.rondas.length} jornadas, del ${textoFecha(plan.r.primera)} al ${textoFecha(plan.r.ultima)}.`
    : `¡Sorteo listo! ${plan.rondas[0].fase}: ${alta.total} partido${alta.total === 1 ? '' : 's'} ` +
      `${plan.r.primera === plan.r.ultima ? `el ${textoFecha(plan.r.primera)}` : `del ${textoFecha(plan.r.primera)} al ${textoFecha(plan.r.ultima)}`}. Las siguientes rondas se programan solas.`;
  res.status(201).json({
    mensaje: msg + (d.arbitros && alta.sinArbitro ? ` ${alta.sinArbitro} partido(s) quedaron sin árbitro (no había libres).` : '') +
      (nuevaFin ? ` El fin del torneo se movió al ${textoFecha(nuevaFin)}.` : ''),
    resumen
  });
}));

/** Texto para la bitácora de una ronda programada (automática o a mano). */
function textoRonda(torneo, g, auto) {
  const nombre = (id) => (g.alta.nombres && g.alta.nombres.get(Number(id))) || `#${id}`;
  const cruces = g.partidos.map((p) => `${nombre(p.idLocal)} vs ${nombre(p.idVisitante)}`);
  return (`${auto ? 'Se programó automáticamente' : 'Programó'} ${conArticulo(g.fase)} de "${torneo.nombre}": ` +
    `${g.alta.total} partido${g.alta.total === 1 ? '' : 's'} desde el ${textoFecha(g.fecha)}. ` +
    `Reservas ${g.alta.primerFolio} a ${g.alta.ultimoFolio}` + (g.nuevaFin ? `. El fin del torneo se movió al ${textoFecha(g.nuevaFin)}` : '') +
    `: ${cruces.join(', ')}`).slice(0, 500);
}

/** Mensaje para la persona cuando, al capturar un resultado, se completó una ronda. */
function mensajeRonda(g, nombres) {
  if (!g) return '';
  if (g.tipo === 'generada') {
    return ` ¡Ya ${esPlural(g.fase) ? 'quedaron' : 'quedó'} ${conArticulo(g.fase)}! ${seProgramaron(g.alta.total)} a partir del ${textoDia(g.fecha)}.` +
      (g.alta.sinArbitro ? ` ${g.alta.sinArbitro} sin árbitro libre.` : '') + (g.nuevaFin ? ` El fin del torneo se movió al ${textoFecha(g.nuevaFin)}.` : '');
  }
  if (g.tipo === 'pendiente') return ` Ya se puede jugar ${conArticulo(g.fase)}, pero no se pudo programar sola: ${g.motivo} Usa "Programar ${g.fase}".`;
  if (g.tipo === 'campeon') return ` ¡${nombres.get(g.idEquipo) || 'El ganador'} es campeón! Ya puedes finalizar el torneo (Editar torneo → Finalizado).`;
  return '';
}

router.post('/:id/calendario/siguiente', contexto('RONDA_PROGRAMADA', MODULO, 'Juego'), soloCampos(CAMPOS_PROGRAMA), asincrono(async (req, res) => {
  const id = idValido(req.params.id);
  const r = await conFolios(async (cx) => {
    const torneo = await torneoPorId(id, cx, { bloquear: true });
    if (!torneo) throw new ErrorApp(404, 'El torneo no existe.');
    if (!torneo.formato) throw new ErrorApp(409, 'Este torneo no tiene calendario por sorteo.');
    if (torneo.estado !== 'Abierto') throw new ErrorApp(409, `El torneo está ${torneo.estado.toLowerCase()}; ya no se programan partidos.`);
    const canchas = await canchasDe(torneo.idTipo, cx);
    const v = K.validarPrograma(req.body, { hoy: hoyIso(), inicio: torneo.inicio, fin: torneo.fin, canchas: canchas.map((c) => c.id) });
    if (!v.ok) throw validacionEvadida(v.errores);
    const d = v.datos;
    const programa = { dias: d.dias, horaInicio: d.horaInicio, horaFin: d.horaFin, duracion: d.duracion, canchas: d.canchas, alargar: d.alargar, arbitros: d.arbitros };
    const g = await S.programarSiguiente(cx, torneo, { programa, desde: d.desde });
    if (g.tipo === 'pendiente') throw errorValidacion({ desde: `No se pudo programar ${conArticulo(g.fase)}: ${g.motivo}` });
    if (g.tipo !== 'generada') {
      throw new ErrorApp(409, g.tipo === 'campeon' || g.tipo === 'terminado' ? 'El torneo ya tiene campeón; no hay más rondas.'
        : 'Todavía no se puede programar la siguiente ronda: faltan resultados de la ronda actual.');
    }
    return { torneo, g };
  });
  await bitacora.registrar(req, {
    accion: 'RONDA_PROGRAMADA', modulo: MODULO, tabla: 'Juego', idRegistro: r.g.alta.ids[0],
    descripcion: textoRonda(r.torneo, r.g, false),
    despues: { fase: r.g.fase, partidos: r.g.alta.total, fecha: r.g.fecha, nuevaFin: r.g.nuevaFin }
  });
  res.status(201).json({
    mensaje: `Listo: ${conArticulo(r.g.fase)} ${esPlural(r.g.fase) ? 'quedaron programados' : 'quedó programada'}. ` +
      `${r.g.alta.total} partido${r.g.alta.total === 1 ? '' : 's'} a partir del ${textoDia(r.g.fecha)}.` +
      (r.g.alta.sinArbitro ? ` ${r.g.alta.sinArbitro} sin árbitro libre.` : '') + (r.g.nuevaFin ? ` El fin del torneo se movió al ${textoFecha(r.g.nuevaFin)}.` : '')
  });
}));

router.delete('/:id/calendario/ultima', contexto('CALENDARIO_DESHECHO', MODULO, 'Torneo'), soloCampos([]), asincrono(async (req, res) => {
  const id = idValido(req.params.id);
  const r = await transaccion(async (cx) => {
    const torneo = await torneoPorId(id, cx, { bloquear: true });
    if (!torneo) throw new ErrorApp(404, 'El torneo no existe.');
    if (!torneo.formato) throw new ErrorApp(409, 'Este torneo no tiene calendario por sorteo.');
    if (torneo.estado !== 'Abierto') throw new ErrorApp(409, `El torneo está ${torneo.estado.toLowerCase()}; su calendario ya no se cambia.`);
    const partidos = await S.partidosDe(id, cx);
    const u = ultimaFase(torneo, partidos);
    if (u && !u.puede) {
      throw new ErrorApp(409, `No se puede deshacer ${u.primera ? 'el sorteo' : conArticulo(u.fase)}: ${u.motivo}. ` +
        (u.primera ? 'Los resultados ya capturados se conservan.' : 'Si un resultado está mal, corrígelo en su partido.'));
    }
    const ids = u ? u.partidos.map((p) => p.idJuego) : [];
    const reservas = u ? u.partidos.map((p) => p.idReserva).filter(Boolean) : [];
    if (ids.length) {
      await consulta('DELETE FROM Asignacion_Arbitro WHERE idJuego IN (@ids)', { ids }, cx);
      await consulta('DELETE FROM Juego WHERE idJuego IN (@ids)', { ids }, cx);
      if (reservas.length) await consulta('DELETE FROM Reserva WHERE idReserva IN (@reservas) AND idPago IS NULL', { reservas }, cx);
    }
    const primera = !u || u.primera;
    if (primera) await consulta('UPDATE Torneo SET Formato = NULL, Calendario = NULL WHERE idTorneo = @id', { id }, cx);
    else await S.guardarCalendario(cx, id, { ...torneo.config, pendiente: null });
    return { torneo, u, primera, total: ids.length };
  });
  const que = r.primera ? 'el sorteo del calendario' : conArticulo(r.u.fase);
  await bitacora.registrar(req, {
    accion: 'CALENDARIO_DESHECHO', modulo: MODULO, tabla: 'Torneo', idRegistro: id,
    descripcion: `Deshizo ${que} de "${r.torneo.nombre}": se quitaron ${r.total} partido(s) sin resultado y se liberaron sus canchas.`,
    antes: { formato: r.torneo.formato, fase: r.primera ? 'todo' : r.u.fase, partidos: r.total }
  });
  res.json({
    mensaje: r.primera
      ? `Se deshizo el sorteo: se quitaron ${r.total} partido(s) y sus canchas quedaron libres. Ya puedes volver a sortear.`
      : `Se ${esPlural(r.u.fase) ? 'deshicieron' : 'deshizo'} ${que}: se quitaron ${r.total} partido(s). Corrige lo que necesites: ` +
        'al guardar un resultado de la ronda anterior, la siguiente ronda se vuelve a programar sola.'
  });
}));

/* ------------------------------------------------------------------ */
/*  Horario exportado                                                  */
/* ------------------------------------------------------------------ */
/**
 * El horario (tipo horario escolar) se dibuja en la página con los partidos que ya trae el detalle
 * del torneo, y se descarga como PDF o JPG. Aquí solo se deja constancia en la bitácora (A09).
 */
router.post('/:id/horario', contexto('HORARIO_EXPORTADO', MODULO, 'Torneo'), soloCampos(['formato', 'paginas']), asincrono(async (req, res) => {
  const id = idValido(req.params.id);
  const formato = req.body.formato === 'pdf' || req.body.formato === 'jpg' ? req.body.formato : null;
  const paginas = Number(req.body.paginas);
  if (!formato || !Number.isInteger(paginas) || paginas < 1 || paginas > 60) {
    throw validacionEvadida({ formato: 'Formato o número de páginas no válido.' });
  }
  const torneo = await torneoPorId(id);
  if (!torneo) throw new ErrorApp(404, 'El torneo no existe.');
  await bitacora.registrar(req, {
    accion: 'HORARIO_EXPORTADO', modulo: MODULO, tabla: 'Torneo', idRegistro: id,
    descripcion: `Exportó el horario de partidos de "${torneo.nombre}" en ${formato.toUpperCase()} (${paginas} página${paginas === 1 ? '' : 's'})`,
    despues: { formato, paginas }
  });
  res.json({ mensaje: 'Listo.' });
}));

/* ------------------------------------------------------------------ */
/*  Resultados                                                         */
/* ------------------------------------------------------------------ */
/** Partido del torneo, listo para capturar su resultado (con candado). */
async function partidoParaResultado(idTorneo, idJuego, cx) {
  const torneo = await torneoPorId(idTorneo, cx, { bloquear: true });
  if (!torneo) throw new ErrorApp(404, 'El torneo no existe.');
  const [fila] = await consulta(`${S.SELECT_PARTIDOS_BLOQUEADO} WHERE j.idJuego = @idJuego`, { idJuego }, cx);
  if (!fila || Number(fila.idTorneo) !== idTorneo) throw new ErrorApp(404, 'El partido no existe en este torneo.');
  const p = S.normalizarPartido(fila);
  if (torneo.estado === 'Cancelado') throw new ErrorApp(409, 'El torneo está cancelado; ya no se capturan resultados.');
  if (torneo.estado === 'Finalizado') {
    throw new ErrorApp(409, 'El torneo ya está finalizado. Para corregir un resultado, primero edítalo y cámbialo a Abierto.');
  }
  if (p.estado === 'Cancelado') throw new ErrorApp(409, 'Este partido está cancelado.');
  if (!p.yaPaso) throw new ErrorApp(409, `Este partido aún no empieza (${textoDia(p.fecha, p.inicio)}). El resultado se puede registrar desde la hora de inicio.`);
  return { torneo, p };
}

/** La ronda que ya se programó después de la de este partido (si hay). */
function rondaPosterior(partidos, p) {
  const rondas = K.rondasDe(partidos);
  return K.esEliminatoria(p.fase) ? rondas.find((r) => r.jornada > p.jornada) : rondas.find((r) => K.esEliminatoria(r.fase));
}

/**
 * Si ya se programó la ronda siguiente, solo se acepta un marcador que no cambie quién la juega
 * (por ejemplo, corregir 2-1 por 3-1). Si cambiaría, primero hay que deshacer esa ronda.
 */
async function revisarRondaSiguiente(cx, torneo, p, d, { quitar = false } = {}) {
  const [partidos, equipos] = await Promise.all([S.partidosDe(torneo.idTorneo, cx), S.equiposDe(torneo.idTorneo, cx)]);
  const sig = rondaPosterior(partidos, p);
  if (!sig) return;
  if (quitar) {
    throw new ErrorApp(409, `Ya se programó ${conArticulo(sig.fase)} con este resultado. Para quitarlo, primero deshaz ${conArticulo(sig.fase)} (botón "Deshacer" en Partidos).`);
  }
  const modificados = partidos.map((x) => (x.idJuego === p.idJuego
    ? { ...x, estado: 'Finalizado', golesLocal: d.golesLocal, golesVisitante: d.golesVisitante, penalesLocal: d.penalesLocal, penalesVisitante: d.penalesVisitante }
    : x));
  const hasta = modificados.filter((x) => (K.esEliminatoria(p.fase) ? x.jornada <= p.jornada : S.esRegular(x)));
  const esperado = K.siguiente(torneo.config, hasta, S.tablaRegular(equipos, modificados));
  if (esperado.tipo === 'generar' && K.mismosCruces(esperado.cruces, sig.partidos)) return;
  throw new ErrorApp(409, `Con ese marcador cambiaría quién juega ${conArticulo(sig.fase)}, que ya ${esPlural(sig.fase) ? 'están programados' : 'está programada'}. ` +
    `Si el resultado está mal, primero deshaz ${conArticulo(sig.fase)} (botón "Deshacer" en Partidos) y vuelve a capturarlo.`);
}

const marcador = (p, gl, gv, pl = null, pv = null) => `${p.local} ${gl} – ${gv} ${p.visitante}${pl !== null && pl !== undefined ? ` (penales ${pl}–${pv})` : ''}`;

/** Campos que acepta la captura de un resultado (aquí y en Mis partidos del árbitro). */
const CAMPOS_RESULTADO = ['golesLocal', 'golesVisitante', 'noSePresento', 'penalesLocal', 'penalesVisitante'];

/**
 * Guarda el resultado de un partido (lo usan Torneos y "Mis partidos" del árbitro central).
 * Con soloNuevo = true no se corrige un resultado que ya existe (el árbitro solo lo registra;
 * las correcciones las hace el administrador o el coordinador). Devuelve { mensaje, ronda }.
 */
async function guardarResultado(req, idTorneo, idJuego, { soloNuevo = false } = {}) {
  const basico = V.validarResultado(req.body);
  if (!basico.ok) throw validacionEvadida(basico.errores);

  const { torneo, p, d, ronda, nombres } = await conFolios(async (cx) => {
    const r = await partidoParaResultado(idTorneo, idJuego, cx);
    if (soloNuevo && r.p.estado === 'Finalizado') {
      throw new ErrorApp(409, 'Este partido ya tiene resultado. Si hay un error, pide al administrador o al coordinador de árbitros que lo corrija.');
    }
    const desempate = r.torneo.formato ? K.desempateDe(r.torneo.formato, r.p.fase) : null;
    const v = V.validarResultado(req.body, { penales: desempate === 'penales' });
    if (!v.ok) throw validacionEvadida(v.errores);
    const d = v.datos;
    if (r.torneo.formato) await revisarRondaSiguiente(cx, r.torneo, r.p, d);
    const previo = r.torneo.formato ? await S.estadoCalendario(cx, r.torneo) : null;
    await consulta(`UPDATE Juego SET Goles_Local = @golesLocal, Goles_Visitante = @golesVisitante, Estado_Juego = 'Finalizado',
                           Por_Default = @porDefault, Penales_Local = @penalesLocal, Penales_Visitante = @penalesVisitante
                     WHERE idJuego = @idJuego`,
    { golesLocal: d.golesLocal, golesVisitante: d.golesVisitante, porDefault: d.noSePresento ? 1 : 0,
      penalesLocal: d.penalesLocal, penalesVisitante: d.penalesVisitante, idJuego }, cx);
    let ronda = null;
    let nombres = new Map();
    if (r.torneo.formato) {
      ronda = await S.programarSiguiente(cx, await torneoPorId(idTorneo, cx));
      // Si ya había campeón y sigue siendo el mismo (p. ej. se corrigió un partido de cuartos), no se vuelve a anunciar
      if (ronda.tipo === 'campeon' && previo && previo.tipo === 'campeon' && previo.idEquipo === ronda.idEquipo) ronda = null;
      if (ronda && ronda.tipo === 'campeon') nombres = new Map((await S.equiposDe(idTorneo, cx)).map((q) => [q.idEquipo, q.nombre]));
    }
    return { ...r, d, ronda, nombres };
  });

  const nuevo = p.estado !== 'Finalizado';
  const texto = marcador(p, d.golesLocal, d.golesVisitante, d.penalesLocal, d.penalesVisitante) +
    (d.noSePresento ? ` (por default: ${d.noSePresento === 'local' ? p.local : p.visitante} no se presentó)` : '');
  const antes = nuevo ? null : { marcador: marcador(p, p.golesLocal, p.golesVisitante, p.penalesLocal, p.penalesVisitante), porDefault: p.porDefault };
  const despues = { marcador: marcador(p, d.golesLocal, d.golesVisitante, d.penalesLocal, d.penalesVisitante), porDefault: Boolean(d.noSePresento) };
  const cambio = nuevo || antes.marcador !== despues.marcador || antes.porDefault !== despues.porDefault;
  const donde = V.etiquetaJornada(p.jornada, p.fase);
  if (cambio) {
    await bitacora.registrar(req, {
      accion: nuevo ? 'RESULTADO_REGISTRADO' : 'RESULTADO_EDITADO', modulo: MODULO, tabla: 'Juego', idRegistro: idJuego,
      descripcion: `${nuevo ? 'Registró' : 'Corrigió'} el resultado de ${torneo.nombre} · ${donde}: ${texto}` +
        (nuevo ? '' : `. Antes: ${antes.marcador}${antes.porDefault ? ' (por default)' : ''}`),
      antes, despues
    });
  }
  if (ronda && ronda.tipo === 'generada') {
    await bitacora.registrar(req, {
      accion: 'RONDA_PROGRAMADA', modulo: MODULO, tabla: 'Juego', idRegistro: ronda.alta.ids[0],
      descripcion: textoRonda(torneo, ronda, true),
      despues: { fase: ronda.fase, partidos: ronda.alta.total, fecha: ronda.fecha, nuevaFin: ronda.nuevaFin }
    });
  }
  const base = !cambio ? 'No había cambios que guardar.' : nuevo ? 'Resultado registrado.' : 'Resultado corregido.';
  return {
    mensaje: base + (cambio && K.esEliminatoria(p.fase) ? '' : cambio ? ' La tabla ya se actualizó.' : '') + mensajeRonda(ronda, nombres),
    ronda: ronda ? { tipo: ronda.tipo, fase: ronda.fase || null } : null
  };
}

router.put('/:id/partidos/:idJuego/resultado', contexto('RESULTADO_REGISTRADO', MODULO, 'Juego'), soloCampos(CAMPOS_RESULTADO),
  asincrono(async (req, res) => {
    res.json(await guardarResultado(req, idValido(req.params.id), idValido(req.params.idJuego, 'partido')));
  }));

router.delete('/:id/partidos/:idJuego/resultado', contexto('RESULTADO_ELIMINADO', MODULO, 'Juego'), soloCampos([]),
  asincrono(async (req, res) => {
    const idTorneo = idValido(req.params.id);
    const idJuego = idValido(req.params.idJuego, 'partido');
    const { torneo, p } = await transaccion(async (cx) => {
      const r = await partidoParaResultado(idTorneo, idJuego, cx);
      if (r.p.estado !== 'Finalizado') throw new ErrorApp(409, 'Este partido todavía no tiene resultado.');
      if (r.torneo.formato) await revisarRondaSiguiente(cx, r.torneo, r.p, null, { quitar: true });
      await consulta(`UPDATE Juego SET Goles_Local = 0, Goles_Visitante = 0, Estado_Juego = 'Programado', Por_Default = 0,
                             Penales_Local = NULL, Penales_Visitante = NULL
                       WHERE idJuego = @idJuego`, { idJuego }, cx);
      // Si había una ronda esperando lugar en el calendario, ya no está lista
      if (r.torneo.formato && r.torneo.config && r.torneo.config.pendiente) {
        await S.guardarCalendario(cx, idTorneo, { ...r.torneo.config, pendiente: null });
      }
      return r;
    });
    await bitacora.registrar(req, {
      accion: 'RESULTADO_ELIMINADO', modulo: MODULO, tabla: 'Juego', idRegistro: idJuego,
      descripcion: `Quitó el resultado de ${torneo.nombre} · ${V.etiquetaJornada(p.jornada, p.fase)}: ` +
        `${marcador(p, p.golesLocal, p.golesVisitante, p.penalesLocal, p.penalesVisitante)}` +
        `${p.porDefault ? ' (por default)' : ''}. El partido vuelve a "Falta resultado".`,
      antes: { marcador: marcador(p, p.golesLocal, p.golesVisitante, p.penalesLocal, p.penalesVisitante), porDefault: p.porDefault }
    });
    res.json({ mensaje: 'Resultado quitado. El partido vuelve a quedar sin resultado.' });
  }));

module.exports = router;
module.exports.guardarResultado = guardarResultado;
module.exports.CAMPOS_RESULTADO = CAMPOS_RESULTADO;
module.exports.detalle = detalle;
module.exports.sincronizarInscripciones = sincronizarInscripciones;

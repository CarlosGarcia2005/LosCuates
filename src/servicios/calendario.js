// =====================================================================
//  Calendario por sorteo de los torneos
//   - Ocupación de canchas, equipos y árbitros (para no chocar con nada)
//   - Alta de los partidos: cada uno aparta su cancha con una reserva
//     y, si se pidió, se le asigna un árbitro libre (repartidos parejo)
//   - Primera fase (sorteo), siguiente ronda automática y "deshacer"
//  La lógica pura (cruces, liguilla, cuadro y fechas) está en
//  public/js/calendario.js; también la usa la página.
// =====================================================================
const crypto = require('crypto');

const { consulta } = require('../../config/db');
const V = require('../../public/js/validacion');
const C = require('../../public/js/clasificacion');
const K = require('../../public/js/calendario');
const { idsEstados } = require('./pagos');
const { SQL_ROL } = require('../funciones');
const { errorValidacion } = require('../errores');

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dos = (n) => String(n).padStart(2, '0');
const fechaIso = (f) => `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`;
/** "sáb 28 nov 2026" */
function textoFecha(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return `${DIAS[new Date(a, m - 1, d).getDay()]} ${d} ${MESES[m - 1]} ${a}`;
}
/** Fecha y hora del servidor (la misma zona que usa la base: ver ZONA_HORARIA en .env). */
function ahora() {
  const f = new Date();
  return { fecha: fechaIso(f), minutos: f.getHours() * 60 + f.getMinutes(), texto: `${fechaIso(f)} ${dos(f.getHours())}:${dos(f.getMinutes())}` };
}
/** Azar del sorteo: generador criptográfico (nadie puede predecir los cruces). */
const azar = () => crypto.randomInt(0, 2 ** 40) / 2 ** 40;

/** Torneo.Calendario y Plan_Calendario se guardan como texto JSON (NVARCHAR(MAX)). */
function leerJson(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

const esRegular = (p) => !K.esEliminatoria(p.fase);
const choca = (lista, ini, fin) => (lista || []).some((x) => x.inicio < fin && x.fin > ini);
const minutos = (h) => V.aMinutos(String(h).slice(0, 5));

/* ------------------------------------------------------------------ */
/*  Partidos de un torneo (lo comparten Torneos y el calendario)       */
/* ------------------------------------------------------------------ */
const SELECT_PARTIDOS = `
  SELECT j.idJuego, j.idTorneo, j.Jornada AS jornada, j.Fase AS fase, j.Llave AS llave,
         j.Estado_Juego AS estado, j.Por_Default AS porDefault,
         j.Goles_Local AS golesLocal, j.Goles_Visitante AS golesVisitante,
         j.Penales_Local AS penalesLocal, j.Penales_Visitante AS penalesVisitante,
         CONVERT(CHAR(10), j.Fecha_Juego, 23) AS fecha, REPLACE(LEFT(CONVERT(CHAR(8), j.Fecha_Juego, 108), 5), ':', '.') AS horaJuego,
         LEFT(CONVERT(CHAR(8), r.Hora_Inicio, 108), 5) AS inicio, LEFT(CONVERT(CHAR(8), r.Hora_Fin, 108), 5) AS fin,
         r.idReserva, r.Folio AS folio, r.idPago, c.idCancha, c.Cancha AS cancha, tc.Tipo_Cancha AS superficie,
         j.idEquipo_Local AS idLocal, el.Equipo AS local, j.idEquipo_Visitante AS idVisitante, ev.Equipo AS visitante,
         CASE WHEN j.Fecha_Juego <= GETDATE() THEN 1 ELSE 0 END AS yaPaso
    FROM Juego j
    JOIN Cancha c       ON c.idCancha = j.idCancha
    JOIN Tipo_Cancha tc ON tc.idTipo_Cancha = c.idTipo_Cancha
    JOIN Equipo el      ON el.idEquipo = j.idEquipo_Local
    JOIN Equipo ev      ON ev.idEquipo = j.idEquipo_Visitante
    LEFT JOIN Reserva r ON r.idReserva = j.idReserva`;
// Igual, con candado sobre el partido (para capturar su resultado sin choques)
const SELECT_PARTIDOS_BLOQUEADO = SELECT_PARTIDOS.replace('FROM Juego j\n', 'FROM Juego j WITH (UPDLOCK, ROWLOCK)\n');

function normalizarPartido(p) {
  const inicio = p.inicio || String(p.horaJuego || '').replace('.', ':');
  let fin = p.fin;
  if (!fin && /^\d{2}:\d{2}$/.test(inicio)) {
    const m = V.aMinutos(inicio) + (V.esFutbol11(p.superficie) ? 120 : 60);
    fin = `${dos(Math.floor(m / 60) % 24)}:${dos(m % 60)}`;
  }
  const finalizado = p.estado === 'Finalizado';
  const numero = (v) => (v === null || v === undefined ? null : Number(v));
  return {
    idJuego: Number(p.idJuego), idTorneo: Number(p.idTorneo), jornada: Number(p.jornada),
    fase: p.fase || K.REGULAR, llave: numero(p.llave), estado: p.estado,
    porDefault: Number(p.porDefault) === 1,
    golesLocal: finalizado ? Number(p.golesLocal) : null,
    golesVisitante: finalizado ? Number(p.golesVisitante) : null,
    penalesLocal: finalizado ? numero(p.penalesLocal) : null,
    penalesVisitante: finalizado ? numero(p.penalesVisitante) : null,
    fecha: p.fecha, inicio, fin, folio: p.folio || null, idReserva: numero(p.idReserva), pagado: Boolean(p.idPago),
    idCancha: Number(p.idCancha), cancha: p.cancha, superficie: p.superficie,
    idLocal: Number(p.idLocal), local: p.local, idVisitante: Number(p.idVisitante), visitante: p.visitante,
    yaPaso: Number(p.yaPaso) === 1
  };
}

async function partidosDe(idTorneo, cx) {
  return (await consulta(`${SELECT_PARTIDOS} WHERE j.idTorneo = @idTorneo ORDER BY j.Jornada, j.Llave, j.Fecha_Juego, c.Cancha`,
    { idTorneo }, cx)).map(normalizarPartido);
}

async function equiposDe(idTorneo, cx) {
  return (await consulta(`
    SELECT i.idEquipo, q.Equipo AS nombre FROM Inscripcion_Torneo i JOIN Equipo q ON q.idEquipo = i.idEquipo
     WHERE i.idTorneo = @idTorneo ORDER BY q.Equipo`, { idTorneo }, cx)).map((q) => ({ idEquipo: Number(q.idEquipo), nombre: q.nombre }));
}

/** Tabla con solo la fase regular (la liguilla no suma puntos). */
const tablaRegular = (equipos, partidos, vista = 'general') => C.calcular(equipos, partidos.filter(esRegular), vista);

/* ------------------------------------------------------------------ */
/*  Ocupación                                                          */
/* ------------------------------------------------------------------ */
/** Canchas (reservas activas) y equipos (partidos activos) por fecha, en minutos. */
async function ocupacion(cx, { desde, hasta, canchas, equipos }) {
  const salida = { canchas: {}, equipos: {} };
  const meter = (obj, fecha, clave, inicio, fin) => {
    ((obj[fecha] = obj[fecha] || {})[clave] = obj[fecha][clave] || []).push({ inicio: minutos(inicio), fin: minutos(fin) });
  };
  if (canchas.length) {
    const filas = await consulta(`
      SELECT r.idCancha, CONVERT(CHAR(10), r.Fecha_Reserva, 23) AS fecha,
             LEFT(CONVERT(CHAR(8), r.Hora_Inicio, 108), 5) AS inicio, LEFT(CONVERT(CHAR(8), r.Hora_Fin, 108), 5) AS fin
        FROM Reserva r JOIN Estado_Reserva e ON e.idEstado_Reserva = r.idEstado_Reserva
       WHERE e.Estado_Reserva <> 'Cancelada' AND r.Fecha_Reserva >= @desde AND r.Fecha_Reserva <= @hasta
         AND r.idCancha IN (@canchas)`, { desde, hasta, canchas }, cx);
    for (const f of filas) meter(salida.canchas, f.fecha, Number(f.idCancha), f.inicio, f.fin);
  }
  if (equipos.length) {
    const filas = await consulta(`
      SELECT j.idEquipo_Local AS a, j.idEquipo_Visitante AS b, CONVERT(CHAR(10), r.Fecha_Reserva, 23) AS fecha,
             LEFT(CONVERT(CHAR(8), r.Hora_Inicio, 108), 5) AS inicio, LEFT(CONVERT(CHAR(8), r.Hora_Fin, 108), 5) AS fin
        FROM Juego j
        JOIN Reserva r ON r.idReserva = j.idReserva
        JOIN Estado_Reserva e ON e.idEstado_Reserva = r.idEstado_Reserva
       WHERE j.Estado_Juego <> 'Cancelado' AND e.Estado_Reserva <> 'Cancelada'
         AND r.Fecha_Reserva >= @desde AND r.Fecha_Reserva <= @hasta
         AND (j.idEquipo_Local IN (@equipos) OR j.idEquipo_Visitante IN (@equipos))`, { desde, hasta, equipos }, cx);
    for (const f of filas) {
      meter(salida.equipos, f.fecha, Number(f.a), f.inicio, f.fin);
      meter(salida.equipos, f.fecha, Number(f.b), f.inicio, f.fin);
    }
  }
  return salida;
}

/** Árbitros activos y sus partidos (no rechazados) entre dos fechas. */
async function arbitrosLibres(cx, { desde, hasta }) {
  const activos = (await consulta(`
    SELECT u.idUsuario AS id, CONCAT(u.Nombre, ' ', u.Apellido_Paterno) AS nombre
      FROM Usuario u JOIN Rol r ON r.idRol = u.idRol
     WHERE u.Estado = 'Activo' AND ${SQL_ROL.arbitro}
     ORDER BY u.Nombre, u.Apellido_Paterno`, {}, cx)).map((a) => ({ id: Number(a.id), nombre: a.nombre }));
  const ocupado = new Map();
  if (activos.length) {
    const filas = await consulta(`
      SELECT a.idUsuario, CONVERT(CHAR(10), r.Fecha_Reserva, 23) AS fecha,
             LEFT(CONVERT(CHAR(8), r.Hora_Inicio, 108), 5) AS inicio, LEFT(CONVERT(CHAR(8), r.Hora_Fin, 108), 5) AS fin
        FROM Asignacion_Arbitro a
        JOIN Juego j ON j.idJuego = a.idJuego
        JOIN Reserva r ON r.idReserva = j.idReserva
        JOIN Estado_Reserva e ON e.idEstado_Reserva = r.idEstado_Reserva
       WHERE a.Estado_Asignacion <> 'Rechazado' AND j.Estado_Juego <> 'Cancelado' AND e.Estado_Reserva <> 'Cancelada'
         AND r.Fecha_Reserva >= @desde AND r.Fecha_Reserva <= @hasta`, { desde, hasta }, cx);
    for (const f of filas) {
      const id = Number(f.idUsuario);
      if (!ocupado.has(id)) ocupado.set(id, {});
      const m = ocupado.get(id);
      (m[f.fecha] = m[f.fecha] || []).push({ inicio: minutos(f.inicio), fin: minutos(f.fin) });
    }
  }
  return { activos: K.barajar(activos, azar), ocupado };
}

async function siguienteFolio(cx) {
  const [sig] = await consulta(`
    SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(Folio, 5, 20) AS INT)), 0) + 1 AS siguiente
      FROM Reserva WITH (UPDLOCK, HOLDLOCK) WHERE Folio LIKE 'RES-%'`, {}, cx);
  return Number(sig.siguiente);
}

/* ------------------------------------------------------------------ */
/*  Alta de partidos                                                   */
/* ------------------------------------------------------------------ */
/**
 * Da de alta partidos ya acomodados ({jornada, fase, llave, idLocal, idVisitante, fecha, inicio, fin, idCancha}).
 * Cada uno con su reserva (folio) a nombre del responsable del equipo local y, si se pide,
 * con árbitro(s) libres a esa hora (el que menos partidos lleva en este sorteo primero).
 */
async function crearPartidos(cx, torneo, partidos, { arbitros = false } = {}) {
  const salida = { total: 0, primerFolio: null, ultimoFolio: null, sinArbitro: 0, ids: [], nombres: new Map() };
  if (!partidos.length) return salida;
  const estados = await idsEstados(cx);
  const ids = [...new Set(partidos.flatMap((p) => [p.idLocal, p.idVisitante]))];
  const equipos = new Map((await consulta('SELECT idEquipo, Equipo AS nombre, idUsuario FROM Equipo WHERE idEquipo IN (@ids)', { ids }, cx))
    .map((q) => [Number(q.idEquipo), q]));
  for (const [id, q] of equipos) salida.nombres.set(id, q.nombre);
  const puestos = V.puestosDe(torneo.tipo);
  let arb = null;
  const carga = new Map();
  if (arbitros) {
    const fechas = partidos.map((p) => p.fecha).sort();
    arb = await arbitrosLibres(cx, { desde: fechas[0], hasta: fechas[fechas.length - 1] });
  }
  let numero = await siguienteFolio(cx);
  for (const p of partidos) {
    const local = equipos.get(Number(p.idLocal)), visitante = equipos.get(Number(p.idVisitante));
    const folio = `RES-${String(numero++).padStart(5, '0')}`;
    const descripcion = `${torneo.nombre} · ${V.etiquetaJornada(p.jornada, p.fase)} · ${local.nombre} vs ${visitante.nombre}`.slice(0, 255);
    const rv = await consulta(`
      INSERT INTO Reserva (idUsuario, idEquipo, idPago, idCancha, idEstado_Reserva, Folio, Fecha_Reserva, Hora_Inicio, Hora_Fin, Descripcion)
      VALUES (@idUsuario, @idEquipo, NULL, @idCancha, @idEstado, @folio, @fecha, @inicio, @fin, @descripcion)`, {
      idUsuario: local.idUsuario, idEquipo: local.idEquipo, idCancha: p.idCancha, idEstado: estados.Pendiente, folio,
      fecha: p.fecha, inicio: `${p.inicio}:00`, fin: `${p.fin}:00`, descripcion
    }, cx);
    const jg = await consulta(`
      INSERT INTO Juego (idCancha, idEquipo_Visitante, idEquipo_Local, idTorneo, idReserva, Jornada, Fase, Llave, Estado_Juego, Fecha_Juego)
      VALUES (@idCancha, @idVisitante, @idLocal, @idTorneo, @idReserva, @jornada, @fase, @llave, 'Programado', @fechaJuego)`, {
      idCancha: p.idCancha, idVisitante: p.idVisitante, idLocal: p.idLocal, idTorneo: torneo.idTorneo, idReserva: rv.insertId,
      jornada: p.jornada, fase: p.fase, llave: p.llave || null, fechaJuego: `${p.fecha} ${p.inicio}:00`
    }, cx);
    salida.total += 1;
    salida.ids.push(Number(jg.insertId));
    if (!salida.primerFolio) salida.primerFolio = folio;
    salida.ultimoFolio = folio;

    if (arb) {
      const ini = V.aMinutos(p.inicio), fin = V.aMinutos(p.fin);
      const usados = new Set();
      let completos = true;
      for (const puesto of puestos) {
        const libres = arb.activos.filter((a) => !usados.has(a.id) && !choca((arb.ocupado.get(a.id) || {})[p.fecha], ini, fin));
        if (!libres.length) { completos = false; continue; }
        libres.sort((a, b) => (carga.get(a.id) || 0) - (carga.get(b.id) || 0));
        const elegido = libres[0];
        await consulta(`INSERT INTO Asignacion_Arbitro (idJuego, idUsuario, Rol_Arbitro, Estado_Asignacion)
                        VALUES (@idJuego, @idUsuario, @puesto, 'Pendiente')`, { idJuego: jg.insertId, idUsuario: elegido.id, puesto }, cx);
        usados.add(elegido.id);
        carga.set(elegido.id, (carga.get(elegido.id) || 0) + 1);
        if (!arb.ocupado.has(elegido.id)) arb.ocupado.set(elegido.id, {});
        const m = arb.ocupado.get(elegido.id);
        (m[p.fecha] = m[p.fecha] || []).push({ inicio: ini, fin });
      }
      if (!completos) salida.sinArbitro += 1;
    }
  }
  return salida;
}

async function guardarCalendario(cx, idTorneo, config, nuevaFin = null) {
  await consulta(`UPDATE Torneo SET Calendario = @calendario${nuevaFin ? ', Fecha_Fin = @nuevaFin' : ''} WHERE idTorneo = @idTorneo`,
    { calendario: JSON.stringify(config), nuevaFin, idTorneo }, cx);
}

/* ------------------------------------------------------------------ */
/*  Sorteo de la primera fase                                          */
/* ------------------------------------------------------------------ */
/**
 * Acomoda la primera fase en el calendario (sin guardar nada).
 * @returns {{ rondas, sorteados, r (resultado de programar), hasta, limite, despues }}
 */
async function planear(cx, torneo, datos, equipos) {
  const t = ahora();
  const sorteados = K.barajar(equipos.map((q) => q.idEquipo), azar);
  const rondas = K.primeraFase(datos, sorteados);
  const porRonda = Math.max(...rondas.map((r) => r.cruces.length));
  const capacidad = K.capacidadPorDia(datos);
  const limite = K.sumarDias(torneo.inicio, 365);
  const hasta = datos.alargar ? limite : torneo.fin;
  const ocupado = await ocupacion(cx, { desde: datos.desde, hasta: limite, canchas: datos.canchas, equipos: sorteados });
  const op = { ...datos, desde: datos.desde, ahora: t };
  let r = K.programar(rondas, { ...op, hasta }, ocupado);
  let necesita = null;
  if (!r.ok && !datos.alargar) {
    const largo = K.programar(rondas, { ...op, hasta: limite }, ocupado);
    if (largo.ok) necesita = largo.ultima;
  }
  // Fechas aproximadas de las rondas que vienen después (liguilla o siguientes rondas)
  const despues = [];
  if (r.ok) {
    const futuras = K.rondasPorVenir(datos, sorteados.length);
    let desde = K.sumarDias(r.ultima, 1);
    let falsos = -1;
    for (const f of futuras) {
      const cruces = [];
      for (let i = 0; i < f.partidos; i++) cruces.push({ idLocal: falsos--, idVisitante: falsos-- });
      const x = K.programar([{ jornada: 0, fase: f.fase, cruces }], { ...op, desde, hasta: limite }, ocupado);
      if (!x.ok) { despues.push({ fase: f.fase, fecha: null }); continue; }
      despues.push({ fase: f.fase, fecha: x.primera });
      desde = K.sumarDias(x.ultima, 1);
    }
  }
  return { rondas, sorteados, r, hasta, limite, necesita, despues, capacidad, porRonda };
}

/** Resumen que ve el administrador antes de sortear (y después, en la bitácora). */
function resumenPlan(torneo, datos, plan) {
  const { r, rondas } = plan;
  const partidos = rondas.reduce((s, x) => s + x.cruces.length, 0);
  const ultimaEstimada = plan.despues.length && plan.despues[plan.despues.length - 1].fecha;
  return {
    formato: datos.formato,
    rondas: rondas.length, partidos, porRonda: plan.porRonda, capacidad: plan.capacidad,
    diasPorRonda: r.diasPorRonda && r.diasPorRonda.length ? Math.max(...r.diasPorRonda) : K.diasParaRonda(plan.porRonda, datos),
    primeraFase: rondas[0].fase,
    primera: r.primera, ultima: r.ultima,
    alarga: Boolean(r.ok && r.ultima > torneo.fin),
    nuevaFin: r.ok && r.ultima > torneo.fin ? r.ultima : null,
    saltados: r.saltados.map((s) => s.fecha).filter((f, i, a) => a.indexOf(f) === i),
    despues: plan.despues,
    finalEstimada: ultimaEstimada || r.ultima,
    finalDespuesDelFin: Boolean(ultimaEstimada && ultimaEstimada > (r.ok && r.ultima > torneo.fin ? r.ultima : torneo.fin) && !datos.alargar)
  };
}

/** Error claro cuando la primera fase no cabe en el calendario. */
function errorNoCabe(torneo, datos, plan) {
  const { r } = plan;
  const liga = datos.formato === K.LIGA;
  const fase = plan.rondas[0].fase.toLowerCase();
  const plural = /^(cuartos|octavos|dieciseisavos|treintaidosavos)/.test(fase);
  // "las 17 jornadas terminarían" · "la semifinal terminaría" · "los octavos de final terminarían"
  const sujeto = liga ? `las ${plan.rondas.length} jornadas` : `${plural ? 'los' : 'la'} ${fase}`;
  const varias = liga || plural;
  if (!datos.alargar && plan.necesita) {
    return errorValidacion({
      alargar: `No alcanza el tiempo: ${sujeto} terminaría${varias ? 'n' : ''} el ${textoFecha(plan.necesita)} y el torneo acaba el ${textoFecha(torneo.fin)}. ` +
        'Marca "Alargar la fecha de fin" o elige más días de juego.'
    });
  }
  const acomodadas = plan.rondas.length - r.faltan;
  return errorValidacion({
    dias: `No cabe${varias ? 'n' : ''} ${sujeto} ni en un año` + (liga ? `: solo se acomodaron ${acomodadas}` : '') +
      '. Elige más días de juego, más canchas o un horario más amplio.'
  });
}

/* ------------------------------------------------------------------ */
/*  Siguiente ronda (automática al completar una ronda)                */
/* ------------------------------------------------------------------ */
/**
 * Si ya se puede, programa la siguiente ronda (liguilla o eliminación).
 * programa / desde: los que eligió el administrador (si no, los del sorteo).
 * @returns {{tipo:'generada'|'pendiente'|'campeon'|'esperando'|'terminado'|'nada', fase?, motivo?, partidos?, alta?, nuevaFin?, idEquipo?}}
 */
/** Cómo va el calendario ahora mismo (sin programar nada): esperando, generar, campeón… */
async function estadoCalendario(cx, torneo) {
  if (!torneo.config) return { tipo: 'nada' };
  const [partidos, equipos] = await Promise.all([partidosDe(torneo.idTorneo, cx), equiposDe(torneo.idTorneo, cx)]);
  return K.siguiente(torneo.config, partidos, tablaRegular(equipos, partidos));
}

async function programarSiguiente(cx, torneo, { programa = null, desde = null } = {}) {
  const config = torneo.config;
  if (!config) return { tipo: 'nada' };
  const [partidos, equipos] = await Promise.all([partidosDe(torneo.idTorneo, cx), equiposDe(torneo.idTorneo, cx)]);
  const s = K.siguiente(config, partidos, tablaRegular(equipos, partidos));
  if (s.tipo !== 'generar') return s;

  const prog = programa || config.programa;
  const t = ahora();
  const fechas = partidos.filter((p) => p.estado !== 'Cancelado').map((p) => p.fecha).sort();
  let inicio = desde;
  if (!inicio) {
    inicio = K.sumarDias(t.fecha, 1);
    const tras = fechas.length ? K.sumarDias(fechas[fechas.length - 1], 1) : null;
    if (tras && tras > inicio) inicio = tras;
  }
  const limite = K.sumarDias(torneo.inicio, 365);
  const hasta = prog.alargar ? limite : torneo.fin;
  const ids = [...new Set(s.cruces.flatMap((c) => [c.idLocal, c.idVisitante]))];
  const ocupado = await ocupacion(cx, { desde: inicio, hasta: limite > hasta ? limite : hasta, canchas: prog.canchas, equipos: ids });
  const r = K.programar([{ jornada: s.jornada, fase: s.fase, cruces: s.cruces }], { ...prog, desde: inicio, hasta, ahora: t }, ocupado);
  const nueva = { ...config, programa: prog };
  if (!r.ok) {
    let motivo;
    if (!prog.alargar) motivo = `no hay lugar en los días y horarios del calendario antes del fin del torneo (${textoFecha(torneo.fin)}).`;
    else motivo = 'no hay lugar en los días y horarios del calendario dentro del año del torneo.';
    nueva.pendiente = { fase: s.fase, motivo };
    await guardarCalendario(cx, torneo.idTorneo, nueva);
    return { tipo: 'pendiente', fase: s.fase, motivo };
  }
  const alta = await crearPartidos(cx, torneo, r.partidos, { arbitros: prog.arbitros });
  nueva.pendiente = null;
  const nuevaFin = r.ultima > torneo.fin ? r.ultima : null;
  await guardarCalendario(cx, torneo.idTorneo, nueva, nuevaFin);
  return { tipo: 'generada', fase: s.fase, jornada: s.jornada, partidos: r.partidos, alta, nuevaFin, fecha: r.primera };
}

module.exports = {
  SELECT_PARTIDOS, SELECT_PARTIDOS_BLOQUEADO, normalizarPartido, partidosDe, equiposDe, tablaRegular, esRegular,
  ocupacion, crearPartidos, guardarCalendario, planear, resumenPlan, errorNoCabe, estadoCalendario, programarSiguiente,
  leerJson, ahora, textoFecha
};

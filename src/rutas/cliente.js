// =====================================================================
//  API para usuarios con rol Cliente (desde Mi perfil)
//  GET  /reservas                    · sus reservas con su pago
//  PUT  /reservas/:id/comprobante    · sube el comprobante de SU pago (PNG, JPG o PDF, 5 MB)
//  GET  /reservas/:id/comprobante    · ve el comprobante que subió
//  GET  /equipos                     · sus equipos y los torneos donde están inscritos
//  GET  /torneos/:id                 · calendario y tabla de un torneo donde juega su equipo
//
//  [OWASP A01] Todo se filtra con el id de la sesión (r.idUsuario = @yo,
//  q.idUsuario = @yo). Si alguien pide la reserva de otro cliente armando la
//  petición a mano, se le expulsa igual que en el resto del sistema.
// =====================================================================
const express = require('express');

const { consulta } = require('../../config/db');
const V = require('../../public/js/validacion');
const bitacora = require('../bitacora');
const { contexto } = require('../autenticacion');
const { expulsar } = require('../seguridad/expulsion');
const { ErrorApp, asincrono } = require('../errores');
const P = require('../servicios/pagos');
const S = require('../servicios/calendario');

const router = express.Router();
const TAMANO_MAXIMO = 5 * 1024 * 1024;
const recibirArchivo = express.raw({ type: Object.values(P.TIPOS).map((t) => t.mime), limit: TAMANO_MAXIMO });

const idValido = (valor, que = 'reserva') => {
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > 4294967295) throw new ErrorApp(400, `Identificador de ${que} no válido.`);
  return n;
};
const numero = (v) => (v === null || v === undefined ? null : Number(v));

/* ------------------------------------------------------------------ */
/*  Mis reservas y pagos                                               */
/* ------------------------------------------------------------------ */
const SELECT_MIS_RESERVAS = `
  SELECT r.idReserva, r.idUsuario, r.Folio AS folio, CONVERT(CHAR(10), r.Fecha_Reserva, 23) AS fecha,
         LEFT(CONVERT(CHAR(8), r.Hora_Inicio, 108), 5) AS inicio, LEFT(CONVERT(CHAR(8), r.Hora_Fin, 108), 5) AS fin,
         c.Cancha AS cancha, q.Equipo AS equipo, e.Estado_Reserva AS estado,
         r.idPago, p.Monto AS monto, m.Metodo_Pago AS metodo, p.Estado_Pago AS estadoPago, p.Nota_Revision AS notaPago,
         p.Comprobante AS archivo, t.Torneo AS torneo
    FROM Reserva r
    JOIN Cancha c ON c.idCancha = r.idCancha
    JOIN Estado_Reserva e ON e.idEstado_Reserva = r.idEstado_Reserva
    LEFT JOIN Equipo q ON q.idEquipo = r.idEquipo
    LEFT JOIN Pago p ON p.idPago = r.idPago
    LEFT JOIN Metodo_Pago m ON m.idMetodo_Pago = p.idMetodo_Pago
    LEFT JOIN Juego jg ON jg.idReserva = r.idReserva
    LEFT JOIN Torneo t ON t.idTorneo = jg.idTorneo`;

/** Lo que ve el cliente (mismos estados que Reservas del administrador). */
function vistaReserva(f) {
  let estadoVista = 'pendiente';
  if (f.estado === 'Cancelada') estadoVista = 'cancelada';
  else if (f.estado === 'Finalizada') estadoVista = 'finalizada';
  else if (f.estado === 'Confirmada') estadoVista = f.idPago ? 'pagada' : 'confirmada';
  else if (f.idPago) estadoVista = f.estadoPago === 'Con discrepancia' ? 'discrepancia' : 'por_validar';
  const activa = !['Cancelada', 'Finalizada'].includes(f.estado);
  return {
    idReserva: Number(f.idReserva), folio: f.folio, fecha: f.fecha, inicio: f.inicio, fin: f.fin,
    cancha: f.cancha, equipo: f.equipo, torneo: f.torneo, estado: f.estado, estadoVista,
    pago: f.idPago ? {
      monto: Number(f.monto), metodo: f.metodo, estado: f.estadoPago,
      nota: f.estadoPago === 'Con discrepancia' ? f.notaPago : null,
      tieneComprobante: Boolean(f.archivo)
    } : null,
    // Solo se sube comprobante a un pago que todavía no se aprueba (transferencia o tarjeta)
    puedeSubir: Boolean(f.idPago) && activa && ['Pendiente', 'Con discrepancia'].includes(f.estadoPago)
  };
}

router.get('/reservas', asincrono(async (req, res) => {
  const filas = await consulta(`
    SELECT TOP (200) * FROM (${SELECT_MIS_RESERVAS} WHERE r.idUsuario = @yo) x
     ORDER BY x.fecha DESC, x.inicio DESC`, { yo: req.usuario.id });
  const reservas = filas.map(vistaReserva);
  const hoy = S.ahora().fecha;
  res.json({
    reservas,
    resumen: {
      proximas: reservas.filter((r) => r.fecha >= hoy && !['cancelada', 'finalizada'].includes(r.estadoVista)).length,
      sinPago: reservas.filter((r) => r.estadoVista === 'pendiente').length,
      porValidar: reservas.filter((r) => ['por_validar', 'discrepancia'].includes(r.estadoVista)).length
    }
  });
}));

/** Reserva propia (o expulsa si es de otro cliente). Devuelve null si ya respondió. */
async function reservaPropia(req, res, id) {
  const [f] = await consulta(`${SELECT_MIS_RESERVAS} WHERE r.idReserva = @id`, { id });
  if (!f) throw new ErrorApp(404, 'La reserva no existe.');
  if (Number(f.idUsuario) !== req.usuario.id) {
    await expulsar(req, res, {
      motivo: `Intentó usar la reserva ${f.folio}, que pertenece a otro cliente`,
      datos: { reserva: id }
    });
    return null;
  }
  return f;
}

router.put('/reservas/:id/comprobante', contexto('COMPROBANTE_SUBIDO', 'Reservas', 'Pago'), recibirArchivo,
  asincrono(async (req, res) => {
    const id = idValido(req.params.id);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new ErrorApp(415, 'El comprobante debe ser una imagen PNG o JPG, o un PDF.');
    }
    // [A08] Se revisa el contenido real del archivo, no solo la extensión
    const ext = P.tipoReal(req.body);
    if (!ext || P.TIPOS[ext].mime !== String(req.headers['content-type']).split(';')[0].trim()) {
      throw new ErrorApp(415, 'El archivo no es un PNG, JPG o PDF válido.');
    }
    const f = await reservaPropia(req, res, id);
    if (!f) return;
    const r = vistaReserva(f);
    if (!r.pago) throw new ErrorApp(409, 'Esta reserva todavía no tiene un pago registrado. Paga en recepción o pide al administrador que lo registre.');
    if (!r.puedeSubir) {
      throw new ErrorApp(409, ['Cancelada', 'Finalizada'].includes(f.estado)
        ? `La reserva está ${f.estado.toLowerCase()}; ya no se suben comprobantes.`
        : 'Ese pago ya está aprobado; no hace falta subir comprobante.');
    }
    const g = await P.guardarComprobante(f.idPago, req.body, ext);
    await bitacora.registrar(req, {
      accion: 'COMPROBANTE_SUBIDO', modulo: 'Reservas', tabla: 'Pago', idRegistro: f.idPago,
      descripcion: `El cliente ${g.reemplazo ? 'reemplazó' : 'subió'} el comprobante de pago de ${f.folio} ` +
        `(${ext.toUpperCase()}, ${(req.body.length / 1024).toFixed(0)} KB)` +
        (g.reabierto ? '. El pago vuelve a quedar pendiente de validar.' : ''),
      despues: { folio: f.folio, tipo: ext, tamanoKB: Math.round(req.body.length / 1024), sha256: g.sha256 }
    });
    res.json({ mensaje: g.reabierto ? 'Comprobante guardado. El administrador lo volverá a revisar.' : 'Comprobante guardado. El administrador lo revisará.' });
  }));

router.get('/reservas/:id/comprobante', asincrono(async (req, res, next) => {
  const id = idValido(req.params.id);
  const f = await reservaPropia(req, res, id);
  if (!f) return;
  if (!f.archivo) throw new ErrorApp(404, 'Esta reserva no tiene comprobante.');
  await P.enviarComprobante(res, next, f.archivo, `comprobante_${f.folio}`);
}));

/* ------------------------------------------------------------------ */
/*  Mis equipos y torneos (solo consulta)                              */
/* ------------------------------------------------------------------ */
/** Mismo texto que usa Torneos para el pago de la inscripción. */
function pagoInscripcion(f) {
  if (Number(f.costo) === 0) return 'Sin costo';
  if (!f.idPago) return 'Sin pagar';
  if (['Pagado', 'Validado'].includes(f.estadoPago)) return 'Pagado';
  return f.estadoPago === 'Con discrepancia' ? 'Con discrepancia' : 'Por validar';
}

router.get('/equipos', asincrono(async (req, res) => {
  const [equipos, inscripciones] = await consulta(`
    SELECT q.idEquipo, q.Equipo AS nombre FROM Equipo q WHERE q.idUsuario = @yo ORDER BY q.Equipo;
    SELECT i.idEquipo, t.idTorneo, t.Torneo AS torneo, t.Estado_Torneo AS estado, t.Formato AS formato,
           CONVERT(CHAR(10), t.Fecha_Inicio, 23) AS inicio, CONVERT(CHAR(10), t.Fecha_Fin, 23) AS fin,
           t.Costo AS costo, tc.Tipo_Cancha AS modalidad, i.idPago, p.Estado_Pago AS estadoPago, p.Monto AS monto
      FROM Inscripcion_Torneo i
      JOIN Equipo q ON q.idEquipo = i.idEquipo
      JOIN Torneo t ON t.idTorneo = i.idTorneo
      JOIN Tipo_Cancha tc ON tc.idTipo_Cancha = t.idTipo_Cancha
      LEFT JOIN Pago p ON p.idPago = i.idPago
     WHERE q.idUsuario = @yo
     ORDER BY t.Fecha_Inicio DESC, t.Torneo;`, { yo: req.usuario.id });
  const hoy = S.ahora().fecha;
  res.json({
    equipos: equipos.map((q) => ({
      idEquipo: Number(q.idEquipo), nombre: q.nombre,
      torneos: inscripciones.filter((i) => Number(i.idEquipo) === Number(q.idEquipo)).map((i) => ({
        idTorneo: Number(i.idTorneo), nombre: i.torneo, estado: i.estado, formato: i.formato, modalidad: i.modalidad,
        inicio: i.inicio, fin: i.fin, costo: Number(i.costo),
        fase: V.faseTorneo(i.estado, i.inicio, i.fin, hoy),
        pago: pagoInscripcion(i)
      }))
    }))
  });
}));

router.get('/torneos/:id', asincrono(async (req, res) => {
  const idTorneo = idValido(req.params.id, 'torneo');
  const [torneo] = await consulta(`
    SELECT t.idTorneo, t.Torneo AS nombre, t.Estado_Torneo AS estado, t.Formato AS formato, tc.Tipo_Cancha AS modalidad,
           CONVERT(CHAR(10), t.Fecha_Inicio, 23) AS inicio, CONVERT(CHAR(10), t.Fecha_Fin, 23) AS fin
      FROM Torneo t JOIN Tipo_Cancha tc ON tc.idTipo_Cancha = t.idTipo_Cancha
     WHERE t.idTorneo = @idTorneo
       AND EXISTS (SELECT 1 FROM Inscripcion_Torneo i JOIN Equipo q ON q.idEquipo = i.idEquipo
                    WHERE i.idTorneo = t.idTorneo AND q.idUsuario = @yo)`, { idTorneo, yo: req.usuario.id });
  // Solo torneos donde juega uno de sus equipos
  if (!torneo) throw new ErrorApp(404, 'No tienes equipos inscritos en ese torneo.');
  const [equipos, partidos, mios] = await Promise.all([
    S.equiposDe(idTorneo),
    S.partidosDe(idTorneo),
    consulta('SELECT idEquipo FROM Equipo WHERE idUsuario = @yo', { yo: req.usuario.id })
  ]);
  const misEquipos = mios.map((q) => Number(q.idEquipo));
  // Al cliente no se le muestran folios ni datos de pago de los demás equipos
  const publicos = partidos.map((p) => ({
    idJuego: p.idJuego, jornada: p.jornada, fase: p.fase, estado: p.estado, fecha: p.fecha, inicio: p.inicio, fin: p.fin,
    cancha: p.cancha, idLocal: p.idLocal, local: p.local, idVisitante: p.idVisitante, visitante: p.visitante,
    golesLocal: p.golesLocal, golesVisitante: p.golesVisitante, penalesLocal: p.penalesLocal, penalesVisitante: p.penalesVisitante,
    porDefault: p.porDefault, yaPaso: p.yaPaso, mio: misEquipos.includes(p.idLocal) || misEquipos.includes(p.idVisitante)
  }));
  const conTabla = torneo.formato !== 'Eliminación directa';
  res.json({
    torneo: { ...torneo, idTorneo: Number(torneo.idTorneo) },
    misEquipos,
    tabla: conTabla ? S.tablaRegular(equipos, partidos) : null,
    partidos: publicos
  });
}));

module.exports = router;

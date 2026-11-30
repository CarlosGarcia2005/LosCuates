/* Pruebas de Torneos (tabla de posiciones, validaciones) y del color de las canchas.
   No necesitan base de datos. Ejecuta: npm test */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/validacion');
const C = require('../public/js/clasificacion');

/* ------------------------------------------------------------------ */
/*  Color de la cancha según su nombre                                 */
/* ------------------------------------------------------------------ */
test('Canchas: el ícono toma el color que dice el nombre', () => {
  assert.strictEqual(V.colorDeCancha('Cancha Azul').clave, 'azul');
  assert.strictEqual(V.colorDeCancha('Cancha Roja').clave, 'rojo');
  assert.strictEqual(V.colorDeCancha('Cancha Lila').clave, 'lila');
  assert.strictEqual(V.colorDeCancha('CANCHA LILA').clave, 'lila');
  assert.strictEqual(V.colorDeCancha('Cancha Morada').clave, 'morado');
  assert.strictEqual(V.colorDeCancha('Cancha Verde').clave, 'verde');
  assert.strictEqual(V.colorDeCancha('Cancha Amarilla').clave, 'amarillo');
  assert.strictEqual(V.colorDeCancha('Cancha Naranja').clave, 'naranja');
  assert.strictEqual(V.colorDeCancha('Cancha Rosa').clave, 'rosa');
  assert.strictEqual(V.colorDeCancha('Cancha Café').clave, 'cafe');
  assert.strictEqual(V.colorDeCancha('Cancha Cafe').clave, 'cafe');
  assert.strictEqual(V.colorDeCancha('Cancha Púrpura').clave, 'morado');
  assert.strictEqual(V.colorDeCancha('Cancha Gris').clave, 'gris');
  // Si menciona dos colores, gana el primero que aparece
  assert.strictEqual(V.colorDeCancha('Rojo y Negro').clave, 'rojo');
});

test('Canchas: sin color en el nombre el ícono va en blanco (sin color interior)', () => {
  assert.strictEqual(V.colorDeCancha('Completa'), null);
  assert.strictEqual(V.colorDeCancha('Cancha Norte'), null);
  assert.strictEqual(V.colorDeCancha('Cancha 1'), null);
  assert.strictEqual(V.colorDeCancha(''), null);
  // "Rosalía" o "Azulejo" no son colores: se compara la palabra completa
  assert.strictEqual(V.colorDeCancha('Cancha Rosalía'), null);
  assert.strictEqual(V.colorDeCancha('Azulejos'), null);
  assert.strictEqual(V.claseColorCancha('Completa'), 'cc cc-ninguno');
  assert.strictEqual(V.claseColorCancha('Cancha Lila'), 'cc cc-lila');
});

/* ------------------------------------------------------------------ */
/*  Validación de torneos y resultados                                 */
/* ------------------------------------------------------------------ */
const torneo = { nombre: 'Copa Navideña Futbol 7', idTipo: 1, fechaInicio: '2026-12-12', fechaFin: '2026-12-20', costo: '1,800.00', equipos: [1, 2, 3] };

test('Torneos: datos válidos, costo con comas y equipos sin repetir', () => {
  const v = V.validarTorneo({ ...torneo, equipos: ['3', 3, 1] });
  assert.ok(v.ok);
  assert.strictEqual(v.datos.costo, 1800);
  assert.strictEqual(v.datos.estado, 'Abierto');
  assert.deepStrictEqual(v.datos.equipos, [3, 1]);
  assert.ok(V.validarTorneo({ ...torneo, costo: '0' }).ok, 'un torneo puede ser gratis');
});

test('Torneos: errores de nombre, modalidad, fechas, costo, estado y equipos', () => {
  assert.ok(V.validarTorneo({ ...torneo, nombre: 'AB' }).errores.nombre);
  assert.ok(V.validarTorneo({ ...torneo, nombre: 'Copa <script>' }).errores.nombre);
  assert.ok(V.validarTorneo({ ...torneo, nombre: 'x'.repeat(51) }).errores.nombre);
  assert.ok(V.validarTorneo({ ...torneo, idTipo: '' }).errores.idTipo);
  assert.ok(V.validarTorneo({ ...torneo, fechaFin: '2026-12-01' }).errores.fechaFin);
  assert.ok(V.validarTorneo({ ...torneo, fechaInicio: '2026-02-30' }).errores.fechaInicio);
  assert.ok(V.validarTorneo({ ...torneo, fechaFin: '2028-01-01' }).errores.fechaFin, 'máximo un año');
  assert.ok(V.validarTorneo({ ...torneo, costo: '' }).errores.costo);
  assert.ok(V.validarTorneo({ ...torneo, costo: '12.345' }).errores.costo);
  assert.ok(V.validarTorneo({ ...torneo, costo: '200000' }).errores.costo);
  assert.ok(V.validarTorneo({ ...torneo, equipos: 'todos' }).errores.equipos);
  assert.ok(V.validarTorneo({ ...torneo, equipos: [1, -2] }).errores.equipos);
  assert.ok(V.validarTorneo({ ...torneo, equipos: Array.from({ length: 65 }, (_, i) => i + 1) }).errores.equipos);
  // Al editar el estado es obligatorio y solo Abierto / Finalizado / Cancelado
  assert.ok(V.validarTorneo({ ...torneo, estado: 'En curso' }, { nuevo: false }).errores.estado);
  assert.ok(V.validarTorneo({ ...torneo, estado: 'Cancelado' }, { nuevo: false }).ok);
  // Al crear, el estado siempre es Abierto aunque manden otro
  assert.strictEqual(V.validarTorneo({ ...torneo, estado: 'Finalizado' }).datos.estado, 'Abierto');
});

test('Torneos: fase según estado y fechas', () => {
  assert.strictEqual(V.faseTorneo('Abierto', '2026-12-05', '2026-12-27', '2026-11-24'), 'Próximo');
  assert.strictEqual(V.faseTorneo('Abierto', '2026-11-04', '2026-12-08', '2026-11-24'), 'En curso');
  assert.strictEqual(V.faseTorneo('Abierto', '2026-11-24', '2026-11-24', '2026-11-24'), 'En curso');
  assert.strictEqual(V.faseTorneo('Abierto', '2026-09-01', '2026-10-27', '2026-11-24'), 'Por cerrar');
  assert.strictEqual(V.faseTorneo('Finalizado', '2026-09-01', '2026-10-27', '2026-11-24'), 'Finalizado');
  assert.strictEqual(V.faseTorneo('Cancelado', '2027-06-05', '2027-07-10', '2026-11-24'), 'Cancelado');
  assert.strictEqual(V.diasEntre('2026-11-04', '2026-12-08'), 35);
  assert.strictEqual(V.diasEntre('2026-12-19', '2026-12-20'), 2);
});

test('Resultados: goles de 0 a 99 y "no se presentó" = 3–0 para el otro', () => {
  const sinPenales = { penalesLocal: null, penalesVisitante: null };
  assert.deepStrictEqual(V.validarResultado({ golesLocal: '2', golesVisitante: 1 }).datos, { golesLocal: 2, golesVisitante: 1, noSePresento: '', ...sinPenales });
  assert.ok(V.validarResultado({ golesLocal: '0', golesVisitante: '0' }).ok);
  assert.ok(V.validarResultado({ golesLocal: '100', golesVisitante: '0' }).errores.golesLocal);
  assert.ok(V.validarResultado({ golesLocal: '-1', golesVisitante: '0' }).errores.golesLocal);
  assert.ok(V.validarResultado({ golesLocal: '1.5', golesVisitante: '0' }).errores.golesLocal);
  assert.ok(V.validarResultado({ golesLocal: '', golesVisitante: '0' }).errores.golesLocal);
  assert.ok(V.validarResultado({ golesLocal: 1, golesVisitante: 0, noSePresento: 'nadie' }).errores.noSePresento);
  assert.deepStrictEqual(V.validarResultado({ golesLocal: '7', golesVisitante: '7', noSePresento: 'local' }).datos,
    { golesLocal: 0, golesVisitante: 3, noSePresento: 'local', ...sinPenales });
  assert.deepStrictEqual(V.validarResultado({ noSePresento: 'visitante' }).datos,
    { golesLocal: 3, golesVisitante: 0, noSePresento: 'visitante', ...sinPenales });
});

test('Resultados en eliminación: empate se define en penales (0 a 30, nunca iguales)', () => {
  const pen = { penales: true };
  // Sin empate no se piden (y si llegan se ignoran)
  assert.deepStrictEqual(V.validarResultado({ golesLocal: 2, golesVisitante: 1, penalesLocal: 4, penalesVisitante: 2 }, pen).datos,
    { golesLocal: 2, golesVisitante: 1, noSePresento: '', penalesLocal: null, penalesVisitante: null });
  // Empate: obligatorios y con ganador
  assert.ok(V.validarResultado({ golesLocal: 1, golesVisitante: 1 }, pen).errores.penalesLocal);
  assert.ok(V.validarResultado({ golesLocal: 1, golesVisitante: 1, penalesLocal: 3, penalesVisitante: 3 }, pen).errores.penalesVisitante);
  assert.ok(V.validarResultado({ golesLocal: 1, golesVisitante: 1, penalesLocal: 31, penalesVisitante: 3 }, pen).errores.penalesLocal);
  assert.deepStrictEqual(V.validarResultado({ golesLocal: '1', golesVisitante: '1', penalesLocal: '5', penalesVisitante: '4' }, pen).datos,
    { golesLocal: 1, golesVisitante: 1, noSePresento: '', penalesLocal: 5, penalesVisitante: 4 });
  // Por default no hay penales
  assert.deepStrictEqual(V.validarResultado({ noSePresento: 'local' }, pen).datos,
    { golesLocal: 0, golesVisitante: 3, noSePresento: 'local', penalesLocal: null, penalesVisitante: null });
  // Fuera de eliminación los penales se ignoran
  assert.strictEqual(V.validarResultado({ golesLocal: 1, golesVisitante: 1, penalesLocal: 5, penalesVisitante: 4 }).datos.penalesLocal, null);
});

test('Pagos: inscripción de un equipo a un torneo', () => {
  assert.ok(V.validarPagoInscripcion({ idTorneo: 1, idEquipo: 2, monto: '2,500.00', idMetodoPago: 1 }).ok);
  assert.ok(V.validarPagoInscripcion({ idTorneo: 1, monto: '2500', idMetodoPago: 1 }).errores.idEquipo);
  assert.ok(V.validarPagoInscripcion({ idTorneo: 1, idEquipo: 2, monto: '0', idMetodoPago: 1 }).errores.monto);
  assert.ok(V.validarPagoInscripcion({ idTorneo: 1, idEquipo: 2, monto: '2500', idMetodoPago: 1, referencia: "1' OR 1=1" }).errores.referencia);
});

/* ------------------------------------------------------------------ */
/*  Tabla de posiciones                                                */
/* ------------------------------------------------------------------ */
const EQ = [
  { idEquipo: 1, nombre: 'Halcones FC' }, { idEquipo: 2, nombre: 'Leonas Saltillo' },
  { idEquipo: 3, nombre: 'Real Coahuila' }, { idEquipo: 4, nombre: 'Deportivo Norte' },
  { idEquipo: 5, nombre: 'Golden Boys' }, { idEquipo: 6, nombre: 'Atlético Saltillo' }
];
const nombre = (id) => EQ.find((e) => e.idEquipo === id).nombre;
let n = 0;
const juego = (fecha, l, v, gl, gv, estado = 'Finalizado') => ({
  idJuego: ++n, fecha, idLocal: l, local: nombre(l), idVisitante: v, visitante: nombre(v),
  golesLocal: estado === 'Finalizado' ? gl : null, golesVisitante: estado === 'Finalizado' ? gv : null, estado
});
// Las 3 primeras jornadas de la Liga Futbol 7 Invierno 2026 (la del diseño)
const PARTIDOS = [
  juego('2026-11-07', 1, 2, 2, 1), juego('2026-11-07', 3, 4, 1, 1), juego('2026-11-07', 5, 6, 0, 3),
  juego('2026-11-14', 6, 1, 2, 2), juego('2026-11-14', 2, 3, 3, 1), juego('2026-11-14', 4, 5, 2, 0),
  juego('2026-11-21', 1, 3, 4, 1), juego('2026-11-21', 5, 2, 2, 3), juego('2026-11-21', 6, 4, 0, 0, 'Programado'),
  juego('2026-11-28', 4, 1, 0, 0, 'Programado')
];

test('Clasificación: puntos, goles y orden (Pts → DG → GF)', () => {
  const t = C.calcular(EQ, PARTIDOS);
  assert.deepStrictEqual(t.map((f) => f.nombre),
    ['Halcones FC', 'Leonas Saltillo', 'Atlético Saltillo', 'Deportivo Norte', 'Real Coahuila', 'Golden Boys']);
  const hf = t[0];
  assert.deepStrictEqual({ pj: hf.pj, v: hf.v, e: hf.e, d: hf.d, gf: hf.gf, gc: hf.gc, dg: hf.dg, pts: hf.pts, pos: hf.pos },
    { pj: 3, v: 2, e: 1, d: 0, gf: 8, gc: 4, dg: 4, pts: 7, pos: 1 });
  // Atlético (4 pts, DG +3) va antes que Deportivo Norte (4 pts, DG +2)
  assert.deepStrictEqual(t.slice(2, 4).map((f) => [f.pts, f.dg]), [[4, 3], [4, 2]]);
  // Los partidos sin resultado no cuentan
  assert.strictEqual(t.reduce((s, f) => s + f.pj, 0), 16);
  assert.strictEqual(C.lider(t).nombre, 'Halcones FC');
});

test('Clasificación: últimos 5 resultados en orden (el más reciente al final)', () => {
  const t = C.calcular(EQ, PARTIDOS);
  assert.deepStrictEqual(t.find((f) => f.idEquipo === 1).forma, ['V', 'E', 'V']);
  assert.deepStrictEqual(t.find((f) => f.idEquipo === 2).forma, ['D', 'V', 'V']);
  // Solo se guardan los últimos 5
  const muchos = Array.from({ length: 7 }, (_, i) => juego(`2026-10-0${i + 1}`, 1, 2, i % 2, 0));
  // 7 partidos: E V E V E V E → quedan los últimos 5
  assert.deepStrictEqual(C.calcular(EQ, muchos).find((f) => f.idEquipo === 1).forma, ['E', 'V', 'E', 'V', 'E']);
});

test('Clasificación: vistas Local y Visita y equipos sin partidos', () => {
  const local = C.calcular(EQ, PARTIDOS, 'local');
  const visita = C.calcular(EQ, PARTIDOS, 'visita');
  const hfL = local.find((f) => f.idEquipo === 1), hfV = visita.find((f) => f.idEquipo === 1);
  assert.deepStrictEqual([hfL.pj, hfL.pts, hfV.pj, hfV.pts], [2, 6, 1, 1]);
  // Todos los inscritos aparecen aunque no hayan jugado
  const solo = C.calcular(EQ, []);
  assert.strictEqual(solo.length, 6);
  assert.ok(solo.every((f) => f.pts === 0 && f.pj === 0));
  assert.strictEqual(C.lider(solo), null, 'sin resultados no hay líder');
  // Un equipo con partidos que no está inscrito también aparece
  const conExtra = C.calcular(EQ.slice(0, 2), [juego('2026-11-01', 1, 5, 1, 0)]);
  assert.ok(conExtra.some((f) => f.nombre === 'Golden Boys'));
  // Los partidos cancelados no agregan equipos ni puntos
  const cancelado = C.calcular([], [juego('2026-11-01', 1, 2, 0, 0, 'Cancelado')]);
  assert.strictEqual(cancelado.length, 0);
});

test('Clasificación: vista previa al registrar un resultado (quién sube y quién baja)', () => {
  const antes = C.calcular(EQ, PARTIDOS);
  const despues = C.calcular(EQ, PARTIDOS.map((p) => (p.idJuego === PARTIDOS[8].idJuego
    ? { ...p, estado: 'Finalizado', golesLocal: 1, golesVisitante: 2 } : p)));
  assert.deepStrictEqual(despues.slice(0, 4).map((f) => f.nombre), ['Halcones FC', 'Deportivo Norte', 'Leonas Saltillo', 'Atlético Saltillo']);
  const mov = C.movimientos(antes, despues);
  assert.strictEqual(mov[4], 2, 'Deportivo Norte sube 2');
  assert.strictEqual(mov[2], -1, 'Leonas baja 1');
  assert.strictEqual(mov[6], -1, 'Atlético baja 1');
  assert.strictEqual(mov[1], 0);
});

test('Clasificación: formato del calendario (todos contra todos / ida y vuelta)', () => {
  const cuatro = EQ.slice(0, 4);
  const pares = [[1, 2], [3, 4], [1, 3], [2, 4], [1, 4], [2, 3]];
  const ida = pares.map(([a, b]) => juego('2026-11-01', a, b, 0, 0, 'Programado'));
  assert.strictEqual(C.formato(cuatro, ida), 'todos contra todos');
  const vuelta = pares.map(([a, b]) => juego('2026-12-01', b, a, 0, 0, 'Programado'));
  assert.strictEqual(C.formato(cuatro, [...ida, ...vuelta]), 'ida y vuelta');
  assert.strictEqual(C.formato(cuatro, ida.slice(0, 5)), null);
  assert.strictEqual(C.formato(cuatro, []), null);
});

test('Fechas del torneo: no se eligen días que ya pasaron (al editar solo si se cambian)', () => {
  const hoy = '2026-11-27';
  assert.deepStrictEqual(V.fechasPasadas({ fechaInicio: '2026-11-27', fechaFin: '2026-12-20' }, { hoy }), {});
  const e = V.fechasPasadas({ fechaInicio: '2026-11-20', fechaFin: '2026-11-26' }, { hoy });
  assert.ok(e.fechaInicio && e.fechaFin);
  // Torneo en curso: conserva su inicio, pero no se puede mover a otro día pasado
  const antes = { inicio: '2026-11-04', fin: '2026-12-08' };
  assert.deepStrictEqual(V.fechasPasadas({ fechaInicio: '2026-11-04', fechaFin: '2026-12-15' }, { hoy, antes }), {});
  assert.ok(V.fechasPasadas({ fechaInicio: '2026-11-05', fechaFin: '2026-12-08' }, { hoy, antes }).fechaInicio);
  assert.ok(V.fechasPasadas({ fechaInicio: '2026-11-04', fechaFin: '2026-11-20' }, { hoy, antes }).fechaFin);
  // Sin "hoy" no revisa nada (lo usan las pruebas de validación pura)
  assert.deepStrictEqual(V.fechasPasadas({ fechaInicio: '2000-01-01', fechaFin: '2000-01-02' }), {});
});

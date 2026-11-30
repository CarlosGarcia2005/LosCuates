/* Pruebas del sorteo y del calendario (liga, liguilla, eliminación directa y programación).
   No necesitan base de datos. Ejecuta: npm test */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/validacion');
const C = require('../public/js/clasificacion');
const K = require('../public/js/calendario');

const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);
/** Generador pseudoaleatorio con semilla (para que las pruebas se repitan igual). */
function azarCon(semilla) {
  let s = semilla >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/* ------------------------------------------------------------------ */
/*  Liga: todos contra todos                                           */
/* ------------------------------------------------------------------ */
test('Liga: cada par se enfrenta una vez y nadie juega dos veces en la misma jornada', () => {
  for (let n = 2; n <= 24; n++) {
    const jornadas = K.todosContraTodos(ids(n));
    assert.strictEqual(jornadas.length, n % 2 ? n : n - 1, `jornadas con ${n} equipos`);
    const pares = new Set();
    const descansos = new Map();
    for (const j of jornadas) {
      const hoy = new Set();
      for (const p of j.partidos) {
        assert.notStrictEqual(p.idLocal, p.idVisitante);
        for (const e of [p.idLocal, p.idVisitante]) { assert.ok(!hoy.has(e), `equipo ${e} repetido`); hoy.add(e); }
        const clave = Math.min(p.idLocal, p.idVisitante) + '-' + Math.max(p.idLocal, p.idVisitante);
        assert.ok(!pares.has(clave), `par repetido ${clave}`);
        pares.add(clave);
      }
      if (n % 2) { assert.ok(j.descansa); descansos.set(j.descansa, (descansos.get(j.descansa) || 0) + 1); }
      else assert.strictEqual(j.descansa, null);
    }
    assert.strictEqual(pares.size, (n * (n - 1)) / 2);
    if (n % 2) for (const e of ids(n)) assert.strictEqual(descansos.get(e), 1, `cada equipo descansa una vez (n=${n})`);
  }
});

test('Liga: la localía queda pareja (diferencia máxima de 2 entre local y visita)', () => {
  for (let n = 3; n <= 24; n++) {
    const local = new Map(), visita = new Map();
    for (const j of K.todosContraTodos(ids(n))) for (const p of j.partidos) {
      local.set(p.idLocal, (local.get(p.idLocal) || 0) + 1);
      visita.set(p.idVisitante, (visita.get(p.idVisitante) || 0) + 1);
    }
    for (const e of ids(n)) assert.ok(Math.abs((local.get(e) || 0) - (visita.get(e) || 0)) <= 2, `n=${n} equipo ${e}`);
  }
});

test('Liga: ida y vuelta repite cada cruce con la localía invertida', () => {
  const jornadas = K.todosContraTodos(ids(6), { idaVuelta: true });
  assert.strictEqual(jornadas.length, 10);
  const veces = new Map();
  for (const j of jornadas) for (const p of j.partidos) veces.set(`${p.idLocal}-${p.idVisitante}`, (veces.get(`${p.idLocal}-${p.idVisitante}`) || 0) + 1);
  for (const [clave, v] of veces) {
    assert.strictEqual(v, 1, clave);
    const [a, b] = clave.split('-');
    assert.ok(veces.has(`${b}-${a}`), `falta la vuelta de ${clave}`);
  }
});

test('Sorteo: barajar conserva a todos los equipos y cambia el orden', () => {
  const lista = ids(18);
  const b = K.barajar(lista, azarCon(7));
  assert.deepStrictEqual([...b].sort((x, y) => x - y), lista);
  assert.notDeepStrictEqual(b, lista);
});

/* ------------------------------------------------------------------ */
/*  Eliminación directa: cuadro y ronda previa                         */
/* ------------------------------------------------------------------ */
test('Eliminación: cuadro con ronda previa cuando no son 2, 4, 8, 16…', () => {
  for (let n = 2; n <= 64; n++) {
    const c = K.cuadroEliminacion(ids(n));
    const P = K.potenciaMenor(n);
    assert.strictEqual(c.tamano, P);
    assert.strictEqual(c.previa.length, n - P);
    assert.strictEqual(c.plazas.length, P);
    const vistos = new Set();
    for (const pl of c.plazas) if (pl.equipo) vistos.add(pl.equipo);
    for (const [a, b] of c.previa) { vistos.add(a); vistos.add(b); }
    assert.strictEqual(vistos.size, n, `todos los equipos en el cuadro (n=${n})`);
    const previas = c.plazas.filter((pl) => pl.previa).map((pl) => pl.previa).sort((a, b) => a - b);
    assert.deepStrictEqual(previas, c.previa.map((_, k) => k + 1));
    if (c.previa.length <= P / 2) {
      // cada llave de la ronda de P tiene a lo más un ganador de previa
      for (let i = 0; i < P; i += 2) assert.ok(!(c.plazas[i].previa && c.plazas[i + 1].previa), `n=${n} llave ${i / 2 + 1}`);
    }
  }
  const r18 = K.primeraRondaCopa(K.cuadroEliminacion(ids(18)));
  assert.strictEqual(r18.fase, 'Ronda previa');
  assert.strictEqual(r18.cruces.length, 2);
  const r16 = K.primeraRondaCopa(K.cuadroEliminacion(ids(16)));
  assert.strictEqual(r16.fase, 'Octavos de final');
  assert.strictEqual(r16.cruces.length, 8);
});

/** Juega una ronda con resultados al azar (con penales si hace falta). */
function jugar(cruces, jornada, fase, azar, partidos, empates = true) {
  for (const c of cruces) {
    let gl = Math.floor(azar() * 4), gv = Math.floor(azar() * 4);
    if (!empates && gl === gv) gl += 1;
    const p = { idJuego: partidos.length + 1, jornada, fase, llave: c.llave, idLocal: c.idLocal, idVisitante: c.idVisitante,
      estado: 'Finalizado', golesLocal: gl, golesVisitante: gv, penalesLocal: null, penalesVisitante: null, fecha: `2026-12-${String(jornada).padStart(2, '0')}` };
    if (gl === gv && K.desempateDe(fase === 'Regular' ? K.LIGA : K.COPA, fase) === 'penales') { p.penalesLocal = 5; p.penalesVisitante = 4; }
    partidos.push(p);
  }
}

test('Eliminación: se juega completa hasta el campeón con los nombres de cada ronda', () => {
  for (const n of [2, 3, 5, 8, 12, 18, 33]) {
    const azar = azarCon(n);
    const config = { formato: K.COPA, cuadro: K.cuadroEliminacion(K.barajar(ids(n), azar)) };
    const partidos = [];
    const fases = [];
    for (let vuelta = 0; vuelta < 10; vuelta++) {
      const s = K.siguiente(config, partidos, []);
      if (s.tipo === 'campeon') { assert.ok(ids(n).includes(s.idEquipo)); break; }
      assert.strictEqual(s.tipo, 'generar');
      fases.push(s.fase);
      jugar(s.cruces, s.jornada, s.fase, azar, partidos);
    }
    assert.strictEqual(fases[fases.length - 1], 'Final', `n=${n}: ${fases.join(' → ')}`);
    assert.strictEqual(fases.length, K.rondasCopa(n), `n=${n}`);
    if (n === 18) assert.deepStrictEqual(fases, ['Ronda previa', 'Octavos de final', 'Cuartos de final', 'Semifinal', 'Final']);
    // Ningún equipo eliminado vuelve a jugar
    const fuera = new Set();
    for (const r of K.rondasDe(partidos)) {
      for (const p of r.partidos) {
        assert.ok(!fuera.has(p.idLocal) && !fuera.has(p.idVisitante));
        const g = K.ganador(p);
        fuera.add(g === p.idLocal ? p.idVisitante : p.idLocal);
      }
    }
  }
});

test('Eliminación: el empate se define en penales; sin penales la ronda queda esperando', () => {
  const config = { formato: K.COPA, cuadro: K.cuadroEliminacion([1, 2, 3, 4]) };
  const s1 = K.siguiente(config, [], []);
  assert.strictEqual(s1.fase, 'Semifinal');
  const partidos = s1.cruces.map((c, i) => ({ idJuego: i + 1, jornada: 1, fase: 'Semifinal', llave: c.llave, idLocal: c.idLocal, idVisitante: c.idVisitante, estado: 'Finalizado', golesLocal: 1, golesVisitante: 1, penalesLocal: null, penalesVisitante: null }));
  assert.strictEqual(K.siguiente(config, partidos, []).tipo, 'esperando');
  partidos[0].penalesLocal = 3; partidos[0].penalesVisitante = 4;
  partidos[1].penalesLocal = 5; partidos[1].penalesVisitante = 4;
  const s2 = K.siguiente(config, partidos, []);
  assert.strictEqual(s2.fase, 'Final');
  assert.deepStrictEqual(s2.cruces, [{ llave: 1, idLocal: 2, idVisitante: 3 }]);
});

/* ------------------------------------------------------------------ */
/*  Liga + liguilla (como la Liga MX)                                  */
/* ------------------------------------------------------------------ */
test('Liguilla: 1° vs 8°, 2° vs 7°…; en cuartos y semis el empate lo gana el mejor ubicado; se reacomoda', () => {
  const equipos = ids(18).map((id) => ({ idEquipo: id, nombre: `Equipo ${String(id).padStart(2, '0')}` }));
  const config = { formato: K.LIGA, clasificados: 8 };
  const partidos = [];
  const jornadas = K.todosContraTodos(ids(18));
  // Fase regular: gana siempre el de número menor (así la tabla queda 1, 2, 3, …)
  jornadas.forEach((j, i) => j.partidos.forEach((c) => {
    const a = Math.min(c.idLocal, c.idVisitante);
    partidos.push({ idJuego: partidos.length + 1, jornada: i + 1, fase: 'Regular', idLocal: c.idLocal, idVisitante: c.idVisitante,
      local: '', visitante: '', estado: i === 16 ? 'Programado' : 'Finalizado',
      golesLocal: c.idLocal === a ? 2 : 0, golesVisitante: c.idVisitante === a ? 2 : 0, fecha: `2027-01-${String(i + 1).padStart(2, '0')}` });
  }));
  const tabla = () => C.calcular(equipos, partidos.filter((p) => p.fase === 'Regular'));
  assert.strictEqual(K.siguiente(config, partidos, tabla()).tipo, 'esperando');
  partidos.forEach((p) => { p.estado = 'Finalizado'; });
  const s = K.siguiente(config, partidos, tabla());
  assert.strictEqual(s.tipo, 'generar');
  assert.strictEqual(s.fase, 'Cuartos de final');
  assert.strictEqual(s.jornada, 18);
  assert.deepStrictEqual(s.cruces.map((c) => [c.idLocal, c.idVisitante]), [[1, 8], [2, 7], [3, 6], [4, 5]]);

  // Cuartos: 1–1 (pasa el 1), 7 le gana al 2, 3–3 (pasa el 3), 5 le gana al 4
  const marcador = { 1: [1, 1], 2: [0, 1], 3: [3, 3], 4: [0, 2] };
  s.cruces.forEach((c) => partidos.push({ idJuego: partidos.length + 1, jornada: 18, fase: s.fase, llave: c.llave, idLocal: c.idLocal, idVisitante: c.idVisitante,
    estado: 'Finalizado', golesLocal: marcador[c.llave][0], golesVisitante: marcador[c.llave][1], fecha: '2027-02-01' }));
  const semis = K.siguiente(config, partidos, tabla());
  assert.strictEqual(semis.fase, 'Semifinal');
  // Vivos: 1, 7, 3, 5 → se reacomodan: 1 vs 7 y 3 vs 5
  assert.deepStrictEqual(semis.cruces.map((c) => [c.idLocal, c.idVisitante]), [[1, 7], [3, 5]]);

  semis.cruces.forEach((c) => partidos.push({ idJuego: partidos.length + 1, jornada: 19, fase: 'Semifinal', llave: c.llave, idLocal: c.idLocal, idVisitante: c.idVisitante,
    estado: 'Finalizado', golesLocal: 0, golesVisitante: c.llave === 1 ? 0 : 1, fecha: '2027-02-08' }));
  const final = K.siguiente(config, partidos, tabla());
  assert.strictEqual(final.fase, 'Final');
  assert.deepStrictEqual(final.cruces.map((c) => [c.idLocal, c.idVisitante]), [[1, 5]]);

  // Final empatada: se define en penales
  partidos.push({ idJuego: partidos.length + 1, jornada: 20, fase: 'Final', llave: 1, idLocal: 1, idVisitante: 5, estado: 'Finalizado', golesLocal: 2, golesVisitante: 2, penalesLocal: null, penalesVisitante: null, fecha: '2027-02-15' });
  assert.strictEqual(K.siguiente(config, partidos, tabla()).tipo, 'esperando');
  partidos[partidos.length - 1].penalesLocal = 3;
  partidos[partidos.length - 1].penalesVisitante = 5;
  const fin = K.siguiente(config, partidos, tabla());
  assert.deepStrictEqual(fin, { tipo: 'campeon', idEquipo: 5 });
  assert.strictEqual(K.campeon(config, partidos, tabla()), 5);
});

test('Liga sin liguilla: al terminar la fase regular el campeón es el líder', () => {
  const equipos = ids(4).map((id) => ({ idEquipo: id, nombre: `E${id}` }));
  const config = { formato: K.LIGA, clasificados: 0 };
  const partidos = [];
  K.todosContraTodos(ids(4)).forEach((j, i) => j.partidos.forEach((c) => partidos.push({ idJuego: partidos.length + 1, jornada: i + 1, fase: 'Regular',
    idLocal: c.idLocal, idVisitante: c.idVisitante, estado: 'Finalizado', golesLocal: c.idLocal === 3 || c.idVisitante === 3 ? (c.idLocal === 3 ? 1 : 0) : 0, golesVisitante: c.idVisitante === 3 ? 1 : 0, fecha: `2027-01-0${i + 1}` })));
  const tabla = C.calcular(equipos, partidos);
  assert.strictEqual(K.siguiente(config, partidos, tabla).tipo, 'terminado');
  assert.strictEqual(K.campeon(config, partidos, tabla), 3);
});

test('Cuadro para dibujar: proyección de la liguilla y lugares por definir', () => {
  const equipos = ids(10).map((id) => ({ idEquipo: id, nombre: `E${id}` }));
  const tabla = C.calcular(equipos, []);
  const v = K.cuadroVista({ formato: K.LIGA, clasificados: 8 }, [], tabla);
  assert.ok(v.proyeccion);
  assert.deepStrictEqual(v.rondas.map((r) => r.fase), ['Cuartos de final', 'Semifinal', 'Final']);
  assert.strictEqual(v.rondas[0].llaves.length, 4);
  assert.strictEqual(v.rondas[0].llaves[0].local.semilla, 1);
  assert.strictEqual(v.rondas[0].llaves[0].visitante.semilla, 8);
  const copa = K.cuadroVista({ formato: K.COPA, cuadro: K.cuadroEliminacion(ids(6)) }, [], []);
  assert.deepStrictEqual(copa.rondas.map((r) => r.fase), ['Ronda previa', 'Semifinal', 'Final']);
  assert.ok(copa.rondas[1].llaves.some((l) => /Ganador Previa/.test(l.local.texto || l.visitante.texto || '')));
});

/* ------------------------------------------------------------------ */
/*  Programación de fechas, horarios y canchas                          */
/* ------------------------------------------------------------------ */
const OP = { desde: '2026-11-28', hasta: '2027-03-31', dias: [6], horaInicio: '09:00', horaFin: '14:00', duracion: 60, canchas: [1, 2] };

test('Programación: una jornada por día de juego, sin choques de cancha ni de equipo', () => {
  const fase = K.primeraFase({ formato: K.LIGA, idaVuelta: false }, ids(18));
  assert.strictEqual(fase.length, 17);
  assert.strictEqual(K.capacidadPorDia(OP), 10);
  const r = K.programar(fase, OP);
  assert.ok(r.ok);
  assert.strictEqual(r.partidos.length, 153);
  assert.strictEqual(r.primera, '2026-11-28');
  const porFecha = new Map();
  for (const p of r.partidos) {
    assert.strictEqual(K.diaSemana(p.fecha), 6, 'solo sábados');
    assert.ok(p.inicio >= '09:00' && p.fin <= '14:00');
    if (!porFecha.has(p.fecha)) porFecha.set(p.fecha, []);
    porFecha.get(p.fecha).push(p);
  }
  assert.strictEqual(porFecha.size, 17, 'una jornada por sábado');
  for (const lista of porFecha.values()) {
    assert.strictEqual(new Set(lista.map((p) => p.jornada)).size, 1);
    const lugar = new Set(lista.map((p) => `${p.idCancha}@${p.inicio}`));
    assert.strictEqual(lugar.size, lista.length, 'dos partidos en la misma cancha y hora');
  }
});

test('Programación: se salta el día si las canchas ya están ocupadas y avisa cuando no alcanza', () => {
  const fase = K.primeraFase({ formato: K.LIGA, idaVuelta: false }, ids(4));
  // El 28 nov las dos canchas están ocupadas todo el horario
  const ocupado = { canchas: { '2026-11-28': { 1: [{ inicio: 540, fin: 840 }], 2: [{ inicio: 540, fin: 840 }] } } };
  const r = K.programar(fase, OP, ocupado);
  assert.ok(r.ok);
  assert.strictEqual(r.primera, '2026-12-05');
  assert.deepStrictEqual(r.saltados.map((s) => s.fecha), ['2026-11-28']);
  // Un equipo con otro partido a las 9 juega más tarde ese día
  const otro = { equipos: { '2026-12-05': { [fase[0].cruces[0].idLocal]: [{ inicio: 540, fin: 600 }] } } };
  const r2 = K.programar(fase, { ...OP, desde: '2026-12-05' }, otro);
  const primero = r2.partidos.find((p) => p.idLocal === fase[0].cruces[0].idLocal && p.jornada === 1);
  assert.ok(primero.inicio >= '10:00');
  // Sin fechas suficientes
  const corto = K.programar(K.primeraFase({ formato: K.LIGA }, ids(10)), { ...OP, hasta: '2026-12-31' });
  assert.ok(!corto.ok);
  assert.strictEqual(corto.faltan, 9 - 5);
  // Hoy no se usan horarios que ya pasaron
  const hoy = K.programar([{ jornada: 1, fase: 'Regular', cruces: [{ idLocal: 1, idVisitante: 2 }] }],
    { ...OP, desde: '2026-11-28', ahora: { fecha: '2026-11-28', minutos: 10 * 60 + 30 } });
  assert.strictEqual(hoy.partidos[0].inicio, '11:00');
});

test('Programación: si una jornada no cabe en un día, sigue el siguiente día de juego (Fútbol 11 con una cancha)', () => {
  // Una cancha, 09:00 a 15:00, partidos de 2 horas: caben 3 por día
  const F11 = { desde: '2026-12-05', hasta: '2027-12-31', dias: [6, 0], horaInicio: '09:00', horaFin: '15:00', duracion: 120, canchas: [7] };
  assert.strictEqual(K.capacidadPorDia(F11), 3);
  assert.strictEqual(K.diasParaRonda(9, F11), 3);
  assert.strictEqual(K.diasParaRonda(2, F11), 1);
  const fase = K.primeraFase({ formato: K.LIGA, idaVuelta: false }, ids(18));
  const r = K.programar(fase, F11);
  assert.ok(r.ok);
  assert.strictEqual(r.partidos.length, 153);
  assert.deepStrictEqual([...new Set(r.diasPorRonda)], [3], 'cada jornada de 9 partidos ocupa 3 días');
  // J1: sáb 5, dom 6 y sáb 12; J2 empieza el dom 13
  const dias = (j) => [...new Set(r.partidos.filter((p) => p.jornada === j).map((p) => p.fecha))];
  assert.deepStrictEqual(dias(1), ['2026-12-05', '2026-12-06', '2026-12-12']);
  assert.strictEqual(dias(2)[0], '2026-12-13');
  // Las jornadas no comparten día y nadie juega dos veces el mismo día
  const jornadaDelDia = new Map();
  const equipoDia = new Set();
  for (const p of r.partidos) {
    if (jornadaDelDia.has(p.fecha)) assert.strictEqual(jornadaDelDia.get(p.fecha), p.jornada);
    jornadaDelDia.set(p.fecha, p.jornada);
    for (const id of [p.idLocal, p.idVisitante]) {
      assert.ok(!equipoDia.has(`${id}@${p.fecha}`), 'un equipo jugó dos veces el mismo día');
      equipoDia.add(`${id}@${p.fecha}`);
    }
    assert.strictEqual(new Set(r.partidos.filter((q) => q.fecha === p.fecha).map((q) => q.inicio)).size,
      r.partidos.filter((q) => q.fecha === p.fecha).length, 'misma cancha y hora');
  }
  // Octavos de una copa (8 partidos) también se reparten en 3 días
  const octavos = K.programar([{ jornada: 2, fase: 'Octavos de final', cruces: ids(16).reduce((a, x, i) => (i % 2 ? a : [...a, { idLocal: x, idVisitante: x + 1 }]), []) }], F11);
  assert.ok(octavos.ok);
  assert.deepStrictEqual(octavos.diasPorRonda, [3]);
  // Un día con la cancha medio ocupada: se juega lo que cabe y el resto pasa al siguiente día
  const medio = K.programar([{ jornada: 1, fase: 'Regular', cruces: [{ idLocal: 1, idVisitante: 2 }, { idLocal: 3, idVisitante: 4 }] }],
    F11, { canchas: { '2026-12-05': { 7: [{ inicio: 540, fin: 780 }] } } });
  assert.deepStrictEqual(medio.partidos.map((p) => `${p.fecha} ${p.inicio}`), ['2026-12-05 13:00', '2026-12-06 09:00']);
});

/* ------------------------------------------------------------------ */
/*  Validaciones                                                       */
/* ------------------------------------------------------------------ */
test('Validación del sorteo y de los penales', () => {
  const ctx = { hoy: '2026-11-25', inicio: '2026-11-04', fin: '2026-12-08', canchas: [1, 2], equipos: 18 };
  const bueno = { formato: 'Liga', idaVuelta: false, clasificados: 8, desde: '2026-11-28', dias: [6], horaInicio: '09:00', horaFin: '14:00', duracion: 60, canchas: [1, 2], alargar: true, arbitros: true };
  const ok = K.validarSorteo(bueno, ctx);
  assert.ok(ok.ok, JSON.stringify(ok.errores));
  assert.strictEqual(ok.datos.clasificados, 8);
  const e = K.validarSorteo({ ...bueno, formato: 'Grupos', dias: [], horaInicio: '09:30', canchas: [9], desde: '2026-11-01' }, ctx).errores;
  assert.ok(e.formato && e.dias && e.horaInicio && e.canchas && e.desde);
  assert.ok(K.validarSorteo({ ...bueno, clasificados: 16 }, { ...ctx, equipos: 10 }).errores.clasificados);
  assert.ok(K.validarSorteo({ ...bueno, horaInicio: '13:00', horaFin: '14:00', duracion: 120 }, ctx).errores.horaFin);
  assert.ok(K.validarSorteo({ ...bueno, desde: '2026-12-20', alargar: false }, ctx).errores.desde);
  assert.ok(K.validarSorteo({ ...bueno, desde: '2026-12-20', alargar: true }, ctx).ok);
  assert.ok(K.validarSorteo({ ...bueno, idaVuelta: true }, { ...ctx, equipos: 64 }).errores.formato, '126 jornadas no caben');
  assert.ok(K.validarSorteo({ ...bueno }, { ...ctx, equipos: 1 }).errores.formato);

  const pen = (d) => V.validarResultado(d, { penales: true });
  assert.ok(pen({ golesLocal: 1, golesVisitante: 1 }).errores.penalesLocal);
  assert.ok(pen({ golesLocal: 1, golesVisitante: 1, penalesLocal: 4, penalesVisitante: 4 }).errores.penalesVisitante);
  assert.deepStrictEqual(pen({ golesLocal: 1, golesVisitante: 1, penalesLocal: 4, penalesVisitante: 3 }).datos.penalesLocal, 4);
  assert.strictEqual(pen({ golesLocal: 2, golesVisitante: 1, penalesLocal: 4, penalesVisitante: 3 }).datos.penalesLocal, null, 'sin empate no hay penales');
  assert.ok(pen({ noSePresento: 'local' }).ok, 'por default no hay penales');
  assert.ok(V.validarResultado({ golesLocal: 1, golesVisitante: 1 }).ok, 'fase regular: el empate vale');
  assert.strictEqual(V.etiquetaJornada(4, 'Regular'), 'Jornada 4');
  assert.strictEqual(V.etiquetaJornada(18, 'Cuartos de final'), 'Cuartos de final');
});

test('Plan del calendario (se elige al crear el torneo): opcional, mismas reglas que el sorteo', () => {
  const ctx = { inicio: '2026-12-01', fin: '2027-03-31' };
  const bueno = { formato: 'Liga', idaVuelta: 'true', clasificados: 4, desde: '2026-12-05', dias: [6, 0], horaInicio: '09:00', horaFin: '14:00', duracion: 60, canchas: [1, 2], alargar: true, arbitros: false };
  // Sin formato = sin plan
  assert.deepStrictEqual(K.validarPlan({ formato: '' }, ctx), { ok: true, errores: {}, datos: null });
  assert.strictEqual(K.validarPlan({}, ctx).datos, null);
  const v = K.validarPlan(bueno, ctx);
  assert.ok(v.ok, JSON.stringify(v.errores));
  assert.strictEqual(v.datos.idaVuelta, true);
  assert.deepStrictEqual(v.datos.dias, [0, 6]);
  // Eliminación directa no lleva vueltas ni liguilla
  const copa = K.validarPlan({ ...bueno, formato: 'Eliminación directa', idaVuelta: true, clasificados: 8 }, ctx).datos;
  assert.strictEqual(copa.idaVuelta, false);
  assert.strictEqual(copa.clasificados, 0);
  // Errores
  const e = K.validarPlan({ ...bueno, formato: 'Grupos', clasificados: 6, dias: [], canchas: [] }, ctx).errores;
  assert.ok(e.formato && e.dias && e.canchas);
  assert.ok(K.validarPlan({ ...bueno, clasificados: 6 }, ctx).errores.clasificados);
  assert.ok(K.validarPlan({ ...bueno, desde: '2026-11-30' }, ctx).errores.desde, 'antes del inicio del torneo');
  assert.ok(K.validarPlan({ ...bueno, desde: '2027-04-05', alargar: false }, ctx).errores.desde, 'después del fin sin alargar');
  assert.ok(K.validarPlan({ ...bueno, canchas: [9] }, { ...ctx, canchas: [1, 2] }).errores.canchas, 'cancha de otra modalidad');
  // Los equipos se revisan hasta el sorteo
  assert.ok(K.validarPlan({ ...bueno, clasificados: 16 }, ctx).ok);
  assert.ok(K.validarSorteo({ ...bueno, clasificados: 16 }, { ...ctx, equipos: 10 }).errores.clasificados);
  assert.strictEqual(K.jornadasLiga(18, false, 8), 17 + 3);
  assert.strictEqual(K.jornadasLiga(5, true, 0), 10);
});

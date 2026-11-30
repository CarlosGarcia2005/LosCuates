/* =====================================================================
   Sorteo y calendario de torneos (lo usan el servidor y la página)

   Formatos:
   - "Liga" (como la Liga MX): todos contra todos por jornadas, a una
     vuelta o ida y vuelta. Al terminar la fase regular, los mejores de la
     tabla juegan la liguilla: 1° vs 8°, 2° vs 7°, 3° vs 6°, 4° vs 5°. En
     cada ronda se reacomodan (el mejor que siga vivo contra el peor).
     Empate en cuartos o semifinal: avanza el mejor ubicado en la tabla.
     Empate en la final: penales.
   - "Eliminación directa" (como la fase final del Mundial): sorteo de
     llaves; el que gana avanza y el que pierde queda fuera. Si el número de
     equipos no es 2, 4, 8, 16…, primero se juega una ronda previa. Los
     empates se definen por penales.

   Cada ronda es una jornada (Juego.Jornada) y su nombre va en Juego.Fase:
   "Regular", "Ronda previa", "Octavos de final", "Cuartos de final"…
   ===================================================================== */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica(require('./validacion'), require('./clasificacion'));
  else raiz.Calendario = fabrica(raiz.Validacion, raiz.Clasificacion);
}(typeof self !== 'undefined' ? self : this, function (V, C) {
  'use strict';

  const LIGA = 'Liga';
  const COPA = 'Eliminación directa';
  const FORMATOS = [LIGA, COPA];
  const REGULAR = 'Regular';
  const PREVIA = 'Ronda previa';
  const NOMBRES_RONDA = {
    2: 'Final', 4: 'Semifinal', 8: 'Cuartos de final', 16: 'Octavos de final',
    32: 'Dieciseisavos de final', 64: 'Treintaidosavos de final'
  };
  const FASES = [REGULAR, PREVIA, NOMBRES_RONDA[64], NOMBRES_RONDA[32], NOMBRES_RONDA[16], NOMBRES_RONDA[8], NOMBRES_RONDA[4], NOMBRES_RONDA[2]];
  const CORTOS = {
    [PREVIA]: 'Previa', [NOMBRES_RONDA[64]]: '32avos', [NOMBRES_RONDA[32]]: '16avos', [NOMBRES_RONDA[16]]: 'Octavos',
    [NOMBRES_RONDA[8]]: 'Cuartos', [NOMBRES_RONDA[4]]: 'Semis', [NOMBRES_RONDA[2]]: 'Final'
  };
  /** Cuántos pasan a la liguilla: 0 = sin liguilla (gana el líder), 2 = final directa, 4 = semis, 8 = cuartos, 16 = octavos. */
  const CLASIFICADOS = [0, 2, 4, 8, 16];
  const MAX_JORNADAS = 99;
  const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

  const dos = (n) => String(n).padStart(2, '0');
  const aFecha = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d); };
  const iso = (f) => `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`;
  const sumarDias = (fecha, n) => { const f = aFecha(fecha); f.setDate(f.getDate() + n); return iso(f); };
  const diaSemana = (fecha) => aFecha(fecha).getDay();
  const aHora = (m) => `${dos(Math.floor(m / 60))}:${dos(m % 60)}`;

  /* ------------------------------------------------------------------ */
  /*  Nombres                                                            */
  /* ------------------------------------------------------------------ */
  const nombreRonda = (equipos) => NOMBRES_RONDA[equipos] || `Ronda de ${equipos}`;
  const esEliminatoria = (fase) => Boolean(fase) && fase !== REGULAR;
  /** "Jornada 3" o el nombre de la ronda ("Cuartos de final"). */
  const etiqueta = (jornada, fase) => (esEliminatoria(fase) ? fase : `Jornada ${jornada}`);
  /** "J3" o "Cuartos". */
  const etiquetaCorta = (jornada, fase) => (esEliminatoria(fase) ? (CORTOS[fase] || fase) : `J${jornada}`);

  /* ------------------------------------------------------------------ */
  /*  Sorteo                                                             */
  /* ------------------------------------------------------------------ */
  /** Revuelve una copia de la lista (Fisher–Yates). azar() devuelve un número en [0, 1). */
  function barajar(lista, azar = Math.random) {
    const a = lista.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(azar() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /**
   * Todos contra todos por el método del círculo: cada equipo juega una vez por jornada
   * (si son impares, uno descansa) y la localía se reparte pareja.
   * @returns {Array<{partidos: Array<{idLocal, idVisitante}>, descansa: number|null}>}
   */
  function todosContraTodos(ids, { idaVuelta = false } = {}) {
    const lista = ids.slice();
    if (lista.length < 2) return [];
    if (lista.length % 2) lista.push(null);
    const n = lista.length;
    const fijo = lista[0];
    let giran = lista.slice(1);
    const jornadas = [];
    for (let r = 0; r < n - 1; r++) {
      const orden = [fijo, ...giran];
      const partidos = [];
      let descansa = null;
      for (let i = 0; i < n / 2; i++) {
        const a = orden[i], b = orden[n - 1 - i];
        if (a === null || b === null) { descansa = a === null ? b : a; continue; }
        // El fijo alterna local/visita cada jornada; los demás según su lugar en el círculo
        const voltear = i === 0 ? r % 2 === 1 : i % 2 === 1;
        partidos.push(voltear ? { idLocal: b, idVisitante: a } : { idLocal: a, idVisitante: b });
      }
      jornadas.push({ partidos, descansa });
      giran = [giran[giran.length - 1], ...giran.slice(0, -1)];
    }
    if (!idaVuelta) return jornadas;
    const vuelta = jornadas.map((j) => ({
      partidos: j.partidos.map((p) => ({ idLocal: p.idVisitante, idVisitante: p.idLocal })), descansa: j.descansa
    }));
    return [...jornadas, ...vuelta];
  }

  const potenciaMenor = (n) => { let p = 1; while (p * 2 <= n) p *= 2; return p; };

  /**
   * Cuadro de eliminación directa a partir del orden del sorteo.
   * Si no son 2, 4, 8, 16… equipos, los últimos del sorteo juegan una ronda previa
   * y los demás pasan directo. Cada ganador de la previa entra a un lugar del cuadro.
   * @returns {{tamano:number, previa:Array<[number,number]>, plazas:Array<{equipo:number}|{previa:number}>}}
   */
  function cuadroEliminacion(sorteados) {
    const n = sorteados.length;
    const P = potenciaMenor(n);
    const extra = n - P;
    if (!extra) return { tamano: P, previa: [], plazas: sorteados.map((id) => ({ equipo: id })) };
    const directos = sorteados.slice(0, n - 2 * extra);
    const enPrevia = sorteados.slice(n - 2 * extra);
    const previa = [];
    for (let k = 0; k < extra; k++) previa.push([enPrevia[2 * k], enPrevia[2 * k + 1]]);
    // Los ganadores de la previa ocupan primero los lugares pares (2, 4, 6…) para que,
    // si se puede, cada uno enfrente a un equipo que pasó directo.
    const plazas = new Array(P).fill(null);
    const lugares = [];
    for (let i = 1; i < P && lugares.length < extra; i += 2) lugares.push(i);
    for (let i = 0; i < P && lugares.length < extra; i += 2) lugares.push(i);
    lugares.forEach((pos, k) => { plazas[pos] = { previa: k + 1 }; });
    let j = 0;
    for (let i = 0; i < P; i++) if (!plazas[i]) plazas[i] = { equipo: directos[j++] };
    return { tamano: P, previa, plazas };
  }

  /** Primera ronda de un cuadro: la previa o la ronda completa. */
  function primeraRondaCopa(cuadro) {
    if (cuadro.previa.length) {
      return { fase: PREVIA, cruces: cuadro.previa.map(([a, b], k) => ({ llave: k + 1, idLocal: a, idVisitante: b })) };
    }
    const cruces = [];
    for (let i = 0; i < cuadro.plazas.length; i += 2) {
      cruces.push({ llave: i / 2 + 1, idLocal: cuadro.plazas[i].equipo, idVisitante: cuadro.plazas[i + 1].equipo });
    }
    return { fase: nombreRonda(cuadro.tamano), cruces };
  }

  /** Jornadas de la fase regular y cuántas rondas de liguilla vienen después. */
  function rondasLiguilla(clasificados) {
    let n = 0;
    for (let k = clasificados; k >= 2; k /= 2) n += 1;
    return n;
  }
  function rondasCopa(equipos) {
    const P = potenciaMenor(equipos);
    let n = equipos > P ? 1 : 0;
    for (let k = P; k >= 2; k /= 2) n += 1;
    return n;
  }

  /* ------------------------------------------------------------------ */
  /*  Ganadores y siguiente ronda                                        */
  /* ------------------------------------------------------------------ */
  /**
   * Cómo se rompe un empate en un partido de eliminación:
   *  'posicion' = avanza el mejor ubicado en la tabla (liguilla, salvo la final)
   *  'penales'  = tanda de penales
   *  null       = no aplica (fase regular: el empate vale 1 punto)
   */
  function desempateDe(formato, fase) {
    if (!esEliminatoria(fase)) return null;
    return formato === LIGA && fase !== NOMBRES_RONDA[2] ? 'posicion' : 'penales';
  }

  /** Equipo que gana (o avanza) en un partido con resultado; null si no hay. */
  function ganador(p, { desempate = 'penales', semillas = null } = {}) {
    if (!p || p.estado !== 'Finalizado') return null;
    const gl = Number(p.golesLocal), gv = Number(p.golesVisitante);
    if (gl > gv) return Number(p.idLocal);
    if (gv > gl) return Number(p.idVisitante);
    if (desempate === 'posicion' && semillas) {
      const a = semillas.get(Number(p.idLocal)) || 99, b = semillas.get(Number(p.idVisitante)) || 99;
      return a <= b ? Number(p.idLocal) : Number(p.idVisitante);
    }
    const pl = p.penalesLocal, pv = p.penalesVisitante;
    if (pl === null || pl === undefined || pv === null || pv === undefined || Number(pl) === Number(pv)) return null;
    return Number(pl) > Number(pv) ? Number(p.idLocal) : Number(p.idVisitante);
  }

  /** Partidos agrupados por jornada (sin los cancelados), en orden. */
  function rondasDe(partidos) {
    const mapa = new Map();
    for (const p of partidos || []) {
      if (p.estado === 'Cancelado') continue;
      const j = Number(p.jornada);
      if (!mapa.has(j)) mapa.set(j, { jornada: j, fase: p.fase || REGULAR, partidos: [] });
      mapa.get(j).partidos.push(p);
    }
    const rondas = [...mapa.values()].sort((a, b) => a.jornada - b.jornada);
    for (const r of rondas) r.partidos.sort((a, b) => (Number(a.llave) || 0) - (Number(b.llave) || 0) || Number(a.idJuego || 0) - Number(b.idJuego || 0));
    return rondas;
  }
  const completa = (r) => r.partidos.length > 0 && r.partidos.every((p) => p.estado === 'Finalizado');

  /** Lugar en la tabla de los que pasan a la liguilla: Map idEquipo → 1..N */
  function semillasDe(tablaRegular, clasificados) {
    return new Map((tablaRegular || []).slice(0, clasificados).map((f, i) => [Number(f.idEquipo), i + 1]));
  }

  /** Cruces por lugar: el mejor contra el peor (1 vs N, 2 vs N-1…); el mejor ubicado es local. */
  function crucesPorLugar(ids, semillas) {
    const orden = ids.slice().sort((a, b) => (semillas.get(a) || 99) - (semillas.get(b) || 99));
    const cruces = [];
    for (let i = 0; i < orden.length / 2; i++) {
      cruces.push({ llave: i + 1, idLocal: orden[i], idVisitante: orden[orden.length - 1 - i] });
    }
    return cruces;
  }

  /**
   * Lo que sigue en un torneo con sorteo.
   * @param config  Torneo.Calendario ({ formato, clasificados, cuadro, … })
   * @param partidos  partidos del torneo (con fase, llave, penales)
   * @param tablaRegular  clasificación con solo la fase regular
   * @returns {{tipo:'esperando'|'generar'|'campeon'|'terminado'|'nada', fase?, cruces?, jornada?, idEquipo?, ronda?}}
   */
  function siguiente(config, partidos, tablaRegular) {
    if (!config || !FORMATOS.includes(config.formato)) return { tipo: 'nada' };
    const rondas = rondasDe(partidos);
    const jornada = rondas.length ? rondas[rondas.length - 1].jornada + 1 : 1;
    if (config.formato === LIGA) {
      const regulares = rondas.filter((r) => r.fase === REGULAR);
      const elim = rondas.filter((r) => r.fase !== REGULAR);
      const N = Number(config.clasificados) || 0;
      if (!elim.length) {
        if (!regulares.length) return { tipo: 'nada' };
        if (!regulares.every(completa)) return N ? { tipo: 'esperando', fase: nombreRonda(N), despuesDe: REGULAR } : { tipo: 'esperando' };
        if (!N) return { tipo: 'terminado' };
        const semillas = semillasDe(tablaRegular, N);
        return { tipo: 'generar', fase: nombreRonda(N), jornada, cruces: crucesPorLugar([...semillas.keys()], semillas) };
      }
      const ultima = elim[elim.length - 1];
      if (!completa(ultima)) return { tipo: 'esperando', ronda: ultima };
      const semillas = semillasDe(tablaRegular, N);
      const ganadores = ultima.partidos.map((p) => ganador(p, { desempate: desempateDe(LIGA, ultima.fase), semillas }));
      if (ganadores.some((g) => g === null)) return { tipo: 'esperando', ronda: ultima };
      if (ganadores.length === 1) return { tipo: 'campeon', idEquipo: ganadores[0] };
      return { tipo: 'generar', fase: nombreRonda(ganadores.length), jornada, cruces: crucesPorLugar(ganadores, semillas) };
    }

    // Eliminación directa
    const cuadro = config.cuadro;
    if (!cuadro) return { tipo: 'nada' };
    if (!rondas.length) return { tipo: 'generar', jornada: 1, ...primeraRondaCopa(cuadro) };
    const ultima = rondas[rondas.length - 1];
    if (!completa(ultima)) return { tipo: 'esperando', ronda: ultima };
    const ganadores = new Map(ultima.partidos.map((p) => [Number(p.llave), ganador(p, { desempate: 'penales' })]));
    if ([...ganadores.values()].some((g) => g === null)) return { tipo: 'esperando', ronda: ultima };
    if (ultima.fase === PREVIA) {
      const plazas = cuadro.plazas.map((pl) => (pl.equipo ? pl.equipo : ganadores.get(pl.previa)));
      const cruces = [];
      for (let i = 0; i < plazas.length; i += 2) cruces.push({ llave: i / 2 + 1, idLocal: plazas[i], idVisitante: plazas[i + 1] });
      return { tipo: 'generar', fase: nombreRonda(cuadro.tamano), jornada, cruces };
    }
    if (ganadores.size === 1) return { tipo: 'campeon', idEquipo: [...ganadores.values()][0] };
    const cruces = [];
    for (let k = 1; k * 2 <= ganadores.size; k++) {
      cruces.push({ llave: k, idLocal: ganadores.get(2 * k - 1), idVisitante: ganadores.get(2 * k) });
    }
    return { tipo: 'generar', fase: nombreRonda(ganadores.size), jornada, cruces };
  }

  /** Mismos cruces (sin importar el orden de las llaves). */
  function mismosCruces(a, b) {
    const clave = (c) => `${Number(c.idLocal)}-${Number(c.idVisitante)}`;
    const x = a.map(clave).sort(), y = b.map(clave).sort();
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }

  /** Campeón del torneo con sorteo (null si aún no hay). */
  function campeon(config, partidos, tablaRegular) {
    const s = siguiente(config, partidos, tablaRegular);
    if (s.tipo === 'campeon') return s.idEquipo;
    if (s.tipo === 'terminado') { const l = C.lider(tablaRegular); return l ? l.idEquipo : null; }
    return null;
  }

  /**
   * Cuadro para dibujar: rondas de eliminación con sus llaves. Las que aún no se juegan
   * aparecen con lugares "por definir".
   * @returns {{proyeccion:boolean, rondas:Array<{fase, corto, jornada|null, llaves:Array<{llave, local, visitante, partido|null}>}>}}
   *   local/visitante = { idEquipo, semilla? } | { texto }
   */
  function cuadroVista(config, partidos, tablaRegular) {
    if (!config || !FORMATOS.includes(config.formato)) return null;
    const rondas = rondasDe(partidos).filter((r) => r.fase !== REGULAR);
    const salida = [];
    let proyeccion = false;
    let semillas = null;
    let tamanos = [];

    if (config.formato === LIGA) {
      const N = Number(config.clasificados) || 0;
      if (!N) return null;
      semillas = semillasDe(tablaRegular, N);
      for (let k = N; k >= 2; k /= 2) tamanos.push(k);
      if (!rondas.length) {
        proyeccion = true;
        const lugares = [];
        for (let i = 1; i <= N; i++) lugares.push(i);
        const ids = (tablaRegular || []).slice(0, N).map((f) => Number(f.idEquipo));
        const primera = [];
        for (let i = 0; i < N / 2; i++) {
          primera.push({
            llave: i + 1,
            local: ids[i] ? { idEquipo: ids[i], semilla: i + 1 } : { texto: `${i + 1}° lugar` },
            visitante: ids[N - 1 - i] ? { idEquipo: ids[N - 1 - i], semilla: N - i } : { texto: `${N - i}° lugar` },
            partido: null
          });
        }
        salida.push({ fase: nombreRonda(N), corto: CORTOS[nombreRonda(N)], jornada: null, llaves: primera });
      }
    } else {
      const cuadro = config.cuadro;
      if (!cuadro) return null;
      if (cuadro.previa.length) tamanos.push('previa');
      for (let k = cuadro.tamano; k >= 2; k /= 2) tamanos.push(k);
    }

    const conSemilla = (id) => ({ idEquipo: Number(id), semilla: semillas ? semillas.get(Number(id)) || null : null });
    for (const r of rondas) {
      salida.push({
        fase: r.fase, corto: CORTOS[r.fase] || r.fase, jornada: r.jornada,
        llaves: r.partidos.map((p) => ({ llave: Number(p.llave) || 0, local: conSemilla(p.idLocal), visitante: conSemilla(p.idVisitante), partido: p }))
      });
    }

    // Rondas que faltan: lugares por definir
    const hechas = new Set(salida.map((r) => r.fase));
    for (const t of tamanos) {
      const fase = t === 'previa' ? PREVIA : nombreRonda(t);
      if (hechas.has(fase)) continue;
      const anterior = salida[salida.length - 1];
      const llaves = [];
      if (config.formato === COPA && fase === nombreRonda(config.cuadro.tamano) && config.cuadro.previa.length) {
        const pl = config.cuadro.plazas;
        for (let i = 0; i < pl.length; i += 2) {
          const lado = (x) => (x.equipo ? conSemilla(x.equipo) : { texto: `Ganador Previa ${x.previa}` });
          llaves.push({ llave: i / 2 + 1, local: lado(pl[i]), visitante: lado(pl[i + 1]), partido: null });
        }
      } else {
        const n = t === 'previa' ? 0 : t / 2;
        for (let k = 1; k <= n; k++) {
          if (config.formato === COPA && anterior) {
            llaves.push({ llave: k, local: { texto: `Ganador ${anterior.corto} ${2 * k - 1}` }, visitante: { texto: `Ganador ${anterior.corto} ${2 * k}` }, partido: null });
          } else {
            llaves.push({ llave: k, local: { texto: 'Mejor ubicado' }, visitante: { texto: 'Peor ubicado' }, partido: null });
          }
        }
      }
      salida.push({ fase, corto: CORTOS[fase] || fase, jornada: null, llaves });
    }
    return { proyeccion, rondas: salida };
  }

  /* ------------------------------------------------------------------ */
  /*  Programación: fecha, hora y cancha de cada partido                 */
  /* ------------------------------------------------------------------ */
  /** Lugares de un día: cada horario × cada cancha, en orden de hora. */
  function lugaresDelDia(op) {
    const lugares = [];
    const ini = V.aMinutos(op.horaInicio), fin = V.aMinutos(op.horaFin);
    for (let t = ini; t + op.duracion <= fin; t += op.duracion) {
      for (const c of op.canchas) lugares.push({ inicio: t, fin: t + op.duracion, idCancha: Number(c) });
    }
    return lugares;
  }
  const capacidadPorDia = (op) => lugaresDelDia(op).length;
  const choca = (lista, ini, fin) => (lista || []).some((x) => x.inicio < fin && x.fin > ini);

  /**
   * Acomoda las rondas (jornadas) en los días de juego elegidos, dentro de los horarios y canchas,
   * sin chocar con reservas existentes ni con otros partidos de los equipos.
   * Una ronda se juega en un día si cabe; si no cabe completa (pocas canchas u horarios ocupados),
   * los partidos que faltan pasan al siguiente día de juego (como en la Liga MX, donde una jornada
   * se reparte de viernes a domingo). La siguiente ronda empieza el día de juego que sigue.
   * @param rondas  [{ jornada, fase, cruces: [{idLocal, idVisitante, llave?}] }]
   * @param op  { desde, hasta, dias:[0-6], horaInicio, horaFin, duracion, canchas:[id], ahora:{fecha, minutos} }
   * @param ocupado  { canchas: { 'YYYY-MM-DD': { idCancha: [{inicio, fin}] } }, equipos: { 'YYYY-MM-DD': { idEquipo: [{inicio, fin}] } } }  (minutos)
   * @returns {{ok, partidos, saltados, primera, ultima, faltan, diasPorRonda}}
   */
  function programar(rondas, op, ocupado = {}) {
    const canchas = JSON.parse(JSON.stringify(ocupado.canchas || {}));
    const equipos = JSON.parse(JSON.stringify(ocupado.equipos || {}));
    const lugaresBase = lugaresDelDia(op);
    const partidos = [];
    const saltados = [];
    const diasPorRonda = [];
    const apartar = (obj, fecha, id, ini, fin) => ((obj[fecha] = obj[fecha] || {})[id] = obj[fecha][id] || []).push({ inicio: ini, fin });
    let fecha = op.desde;
    let primera = null, ultima = null;
    for (let idx = 0; idx < rondas.length; idx++) {
      const ronda = rondas[idx];
      let pendientes = ronda.cruces.slice();
      let dias = 0;
      while (pendientes.length) {
        while (fecha <= op.hasta && !op.dias.includes(diaSemana(fecha))) fecha = sumarDias(fecha, 1);
        if (fecha > op.hasta) {
          return { ok: false, partidos, saltados, primera, ultima, faltan: rondas.length - idx, rondaFaltante: ronda, diasPorRonda };
        }
        const usados = new Set();
        const quedan = [];
        let hoy = 0;
        for (const cruce of pendientes) {
          const delDia = { canchas: canchas[fecha] || {}, equipos: equipos[fecha] || {} };
          const i = lugaresBase.findIndex((l, k) => !usados.has(k)
            && !(op.ahora && fecha === op.ahora.fecha && l.inicio <= op.ahora.minutos)
            && !choca(delDia.canchas[l.idCancha], l.inicio, l.fin)
            && !choca(delDia.equipos[cruce.idLocal], l.inicio, l.fin)
            && !choca(delDia.equipos[cruce.idVisitante], l.inicio, l.fin));
          if (i < 0) { quedan.push(cruce); continue; }
          const l = lugaresBase[i];
          usados.add(i);
          apartar(canchas, fecha, l.idCancha, l.inicio, l.fin);
          apartar(equipos, fecha, cruce.idLocal, l.inicio, l.fin);
          apartar(equipos, fecha, cruce.idVisitante, l.inicio, l.fin);
          partidos.push({ ...cruce, jornada: ronda.jornada, fase: ronda.fase, fecha, inicio: aHora(l.inicio), fin: aHora(l.fin), idCancha: l.idCancha });
          hoy++;
        }
        if (hoy) {
          dias++;
          if (!primera) primera = fecha;
          ultima = fecha;
        } else {
          saltados.push({ fecha, jornada: ronda.jornada, fase: ronda.fase });
        }
        pendientes = quedan;
        fecha = sumarDias(fecha, 1);
      }
      diasPorRonda.push(dias);
    }
    return { ok: true, partidos, saltados, primera, ultima, faltan: 0, diasPorRonda };
  }

  /** Cuántos días de juego necesita una ronda de n partidos (sin contar canchas ocupadas). */
  const diasParaRonda = (n, op) => Math.max(1, Math.ceil(n / Math.max(1, capacidadPorDia(op))));

  /* ------------------------------------------------------------------ */
  /*  Validación del panel "Sortear calendario"                          */
  /* ------------------------------------------------------------------ */
  const HORA_EXACTA = /^([01]\d|2[0-3]):00$/;

  /**
   * Días, horario, canchas y duración para acomodar los partidos.
   * ctx: { hoy, inicio, fin } del torneo; canchas = ids de canchas activas de la modalidad.
   */
  function validarPrograma(d = {}, ctx = {}) {
    const e = {};
    const datos = {};
    const desde = typeof d.desde === 'string' ? d.desde.trim() : '';
    const alargar = d.alargar === true || d.alargar === 'true' || d.alargar === 1 || d.alargar === '1';
    datos.alargar = alargar;
    datos.arbitros = d.arbitros === true || d.arbitros === 'true' || d.arbitros === 1 || d.arbitros === '1';
    datos.desde = desde;
    const limite = ctx.inicio ? sumarDias(ctx.inicio, 365) : '2099-12-31';
    if (!V.fechaReal(desde)) e.desde = 'Elige la fecha del primer partido.';
    else if (ctx.hoy && desde < ctx.hoy) e.desde = 'Esa fecha ya pasó.';
    else if (ctx.inicio && desde < ctx.inicio) e.desde = 'El torneo todavía no empieza ese día.';
    else if (ctx.fin && desde > ctx.fin && !alargar) e.desde = 'Esa fecha es después del fin del torneo.';
    else if (desde > limite) e.desde = 'Un torneo puede durar como máximo un año.';

    const dias = Array.isArray(d.dias) ? [...new Set(d.dias.map(Number))] : null;
    if (!dias || !dias.length) e.dias = 'Elige al menos un día de juego.';
    else if (dias.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) e.dias = 'Día de juego no válido.';
    datos.dias = dias ? dias.sort((a, b) => a - b) : [];

    const duracion = Number(d.duracion);
    if (!V.DURACIONES.includes(duracion)) e.duracion = 'Elige cuánto dura cada partido.';
    datos.duracion = duracion;
    const hi = typeof d.horaInicio === 'string' ? d.horaInicio.trim() : '';
    const hf = typeof d.horaFin === 'string' ? d.horaFin.trim() : '';
    datos.horaInicio = hi;
    datos.horaFin = hf;
    if (!HORA_EXACTA.test(hi)) e.horaInicio = 'Elige la hora del primer partido del día.';
    if (!HORA_EXACTA.test(hf)) e.horaFin = 'Elige hasta qué hora se juega.';
    if (!e.horaInicio && !e.horaFin) {
      if (V.aMinutos(hi) < V.aMinutos(V.HORA_APERTURA) || V.aMinutos(hf) > V.aMinutos(V.HORA_CIERRE)) {
        e.horaFin = `El horario debe estar entre ${V.HORA_APERTURA} y ${V.HORA_CIERRE}.`;
      } else if (!e.duracion && V.aMinutos(hf) - V.aMinutos(hi) < duracion) {
        e.horaFin = `En ese horario no cabe ni un partido de ${duracion} minutos.`;
      }
    }

    const canchas = Array.isArray(d.canchas) ? [...new Set(d.canchas.map(Number))] : null;
    if (!canchas || !canchas.length) e.canchas = 'Elige al menos una cancha.';
    else if (canchas.some((x) => !Number.isInteger(x) || x < 1 || x > 255)) e.canchas = 'Cancha no válida.';
    else if (ctx.canchas && canchas.some((x) => !ctx.canchas.includes(x))) e.canchas = 'Una de las canchas ya no está disponible para esta modalidad.';
    datos.canchas = canchas || [];
    return { ok: Object.keys(e).length === 0, errores: e, datos };
  }

  /** Panel completo: formato + programación. ctx agrega equipos (cuántos inscritos). */
  function validarSorteo(d = {}, ctx = {}) {
    const r = validarPrograma(d, ctx);
    const e = r.errores;
    const datos = r.datos;
    const n = Number(ctx.equipos) || 0;
    datos.formato = FORMATOS.includes(d.formato) ? d.formato : null;
    if (!datos.formato) e.formato = 'Elige el formato del torneo.';
    datos.idaVuelta = false;
    datos.clasificados = 0;
    if (n < 2) e.formato = 'Inscribe al menos 2 equipos para hacer el sorteo.';
    if (datos.formato === LIGA) {
      datos.idaVuelta = d.idaVuelta === true || d.idaVuelta === 'true' || d.idaVuelta === 1 || d.idaVuelta === '1';
      const k = Number(d.clasificados);
      if (!CLASIFICADOS.includes(k)) e.clasificados = 'Elige cuántos equipos pasan a la liguilla.';
      else if (k > n) e.clasificados = `Solo hay ${n} equipos inscritos.`;
      datos.clasificados = CLASIFICADOS.includes(k) ? k : 0;
      if (n >= 2) {
        const jornadas = (n % 2 ? n : n - 1) * (datos.idaVuelta ? 2 : 1) + rondasLiguilla(datos.clasificados);
        if (jornadas > MAX_JORNADAS) {
          e.formato = `Con ${n} equipos la liga tendría ${jornadas} jornadas (máximo ${MAX_JORNADAS}). Usa solo ida o eliminación directa.`;
        }
      }
    }
    return { ok: Object.keys(e).length === 0, errores: e, datos };
  }

  /**
   * Formato y horario que se eligen al crear o editar el torneo (se guardan para sortear después con un clic).
   * Sin formato ('' / null) = el torneo no tiene plan. Los equipos se revisan hasta el momento del sorteo.
   * ctx: { hoy (solo si cambió el primer día), inicio, fin, canchas }
   */
  function validarPlan(d = {}, ctx = {}) {
    if (d.formato === undefined || d.formato === null || d.formato === '') return { ok: true, errores: {}, datos: null };
    const r = validarPrograma(d, ctx);
    const e = r.errores;
    const datos = r.datos;
    datos.formato = FORMATOS.includes(d.formato) ? d.formato : null;
    if (!datos.formato) e.formato = 'Elige Liga o Eliminación directa.';
    datos.idaVuelta = false;
    datos.clasificados = 0;
    if (datos.formato === LIGA) {
      datos.idaVuelta = d.idaVuelta === true || d.idaVuelta === 'true' || d.idaVuelta === 1 || d.idaVuelta === '1';
      const k = Number(d.clasificados);
      if (!CLASIFICADOS.includes(k)) e.clasificados = 'Elige cuántos equipos pasan a la liguilla.';
      else datos.clasificados = k;
    }
    return { ok: Object.keys(e).length === 0, errores: e, datos };
  }

  /** Cuántas jornadas tendría una liga de n equipos (fase regular + liguilla). */
  const jornadasLiga = (n, idaVuelta, clasificados) => (n % 2 ? n : n - 1) * (idaVuelta ? 2 : 1) + rondasLiguilla(clasificados);

  /** Rondas (con sus cruces) de la primera fase que se sortea ahora. */
  function primeraFase(datos, sorteados) {
    if (datos.formato === LIGA) {
      return todosContraTodos(sorteados, { idaVuelta: datos.idaVuelta }).map((j, i) => ({
        jornada: i + 1, fase: REGULAR, descansa: j.descansa,
        cruces: j.partidos.map((p) => ({ ...p, llave: null }))
      }));
    }
    const cuadro = cuadroEliminacion(sorteados);
    const r = primeraRondaCopa(cuadro);
    return [{ jornada: 1, fase: r.fase, cruces: r.cruces }];
  }

  /** Rondas que vienen después (para estimar fechas): [{fase, partidos}] */
  function rondasPorVenir(datos, n) {
    const lista = [];
    if (datos.formato === LIGA) {
      for (let k = datos.clasificados; k >= 2; k /= 2) lista.push({ fase: nombreRonda(k), partidos: k / 2 });
    } else {
      // La primera ronda (la previa o la ronda completa) ya se sorteó; aquí van las siguientes
      const P = potenciaMenor(n);
      for (let k = n > P ? P : P / 2; k >= 2; k /= 2) lista.push({ fase: nombreRonda(k), partidos: k / 2 });
    }
    return lista;
  }

  return {
    LIGA, COPA, FORMATOS, REGULAR, PREVIA, FASES, CORTOS, CLASIFICADOS, MAX_JORNADAS, DIAS_SEMANA, NOMBRES_RONDA,
    nombreRonda, esEliminatoria, etiqueta, etiquetaCorta,
    barajar, todosContraTodos, cuadroEliminacion, primeraRondaCopa, potenciaMenor, rondasLiguilla, rondasCopa,
    desempateDe, ganador, rondasDe, completa, semillasDe, crucesPorLugar, siguiente, mismosCruces, campeon, cuadroVista,
    lugaresDelDia, capacidadPorDia, diasParaRonda, programar, validarPrograma, validarSorteo, validarPlan, jornadasLiga, primeraFase, rondasPorVenir,
    sumarDias, diaSemana
  };
}));

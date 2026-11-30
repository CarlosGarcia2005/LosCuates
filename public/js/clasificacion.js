/* =====================================================================
   Tabla de posiciones de un torneo (la usan el servidor y la página)
   Una sola función para que la tabla, el líder, el campeón y la vista
   previa de "Registrar resultado" siempre coincidan.

   - Solo cuentan los partidos con Estado_Juego = 'Finalizado'.
   - Victoria 3 pts, empate 1, derrota 0.
   - Desempate: puntos → diferencia de goles → goles a favor → nombre.
   ===================================================================== */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Clasificacion = fabrica();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PUNTOS = { V: 3, E: 1, D: 0 };
  const VISTAS = ['general', 'local', 'visita'];

  /** Orden de los partidos jugados: por fecha y, si empatan, por id. */
  const cronologico = (a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : Number(a.idJuego) - Number(b.idJuego));

  /**
   * @param {Array<{idEquipo:number, nombre:string}>} equipos  inscritos
   * @param {Array<{idJuego, idLocal, local, idVisitante, visitante, golesLocal, golesVisitante, estado, fecha}>} partidos
   * @param {'general'|'local'|'visita'} vista
   * @returns {Array<{pos, idEquipo, nombre, pj, v, e, d, gf, gc, dg, pts, forma:string[]}>}
   */
  function calcular(equipos, partidos, vista = 'general') {
    if (!VISTAS.includes(vista)) vista = 'general';
    const filas = new Map();
    const fila = (id, nombre) => {
      const clave = Number(id);
      if (!filas.has(clave)) {
        filas.set(clave, { idEquipo: clave, nombre: nombre || '', pj: 0, v: 0, e: 0, d: 0, gf: 0, gc: 0, dg: 0, pts: 0, forma: [] });
      }
      const f = filas.get(clave);
      if (!f.nombre && nombre) f.nombre = nombre;
      return f;
    };
    for (const q of equipos || []) fila(q.idEquipo, q.nombre);
    // También aparecen los equipos que tienen partidos aunque no estén inscritos
    for (const p of partidos || []) {
      if (p.estado === 'Cancelado') continue;
      fila(p.idLocal, p.local);
      fila(p.idVisitante, p.visitante);
    }

    const jugados = (partidos || []).filter((p) => p.estado === 'Finalizado').slice().sort(cronologico);
    for (const p of jugados) {
      const gl = Number(p.golesLocal) || 0, gv = Number(p.golesVisitante) || 0;
      const lados = [];
      if (vista !== 'visita') lados.push([p.idLocal, p.local, gl, gv]);
      if (vista !== 'local') lados.push([p.idVisitante, p.visitante, gv, gl]);
      for (const [id, nombre, aFavor, enContra] of lados) {
        const f = fila(id, nombre);
        const r = aFavor > enContra ? 'V' : aFavor === enContra ? 'E' : 'D';
        f.pj += 1;
        f.gf += aFavor;
        f.gc += enContra;
        f[r.toLowerCase()] += 1;
        f.pts += PUNTOS[r];
        f.forma.push(r);
      }
    }

    const tabla = [...filas.values()].map((f) => ({ ...f, dg: f.gf - f.gc, forma: f.forma.slice(-5) }));
    tabla.sort((a, b) => b.pts - a.pts || b.dg - a.dg || b.gf - a.gf
      || String(a.nombre).localeCompare(String(b.nombre), 'es', { sensitivity: 'base' }) || a.idEquipo - b.idEquipo);
    tabla.forEach((f, i) => { f.pos = i + 1; });
    return tabla;
  }

  /** Primer lugar si ya hay al menos un partido con resultado; si no, null. */
  function lider(tabla) {
    return tabla.length && tabla[0].pj > 0 ? tabla[0] : null;
  }

  /** Cambio de lugar de cada equipo: { idEquipo: +2 (subió) | -1 (bajó) | 0 } */
  function movimientos(antes, despues) {
    const previo = new Map(antes.map((f) => [f.idEquipo, f.pos]));
    return Object.fromEntries(despues.map((f) => [f.idEquipo, previo.has(f.idEquipo) ? previo.get(f.idEquipo) - f.pos : 0]));
  }

  /**
   * Formato del calendario: "todos contra todos" (cada par se enfrenta 1 vez),
   * "ida y vuelta" (2 veces, una en cada cancha) o null si no es ninguno.
   */
  function formato(equipos, partidos) {
    const ids = new Set((equipos || []).map((q) => Number(q.idEquipo)));
    const validos = (partidos || []).filter((p) => p.estado !== 'Cancelado');
    const n = ids.size;
    if (n < 2 || !validos.length) return null;
    const veces = new Map();
    for (const p of validos) {
      const a = Number(p.idLocal), b = Number(p.idVisitante);
      if (!ids.has(a) || !ids.has(b)) return null;
      const clave = a < b ? `${a}-${b}` : `${b}-${a}`;
      veces.set(clave, (veces.get(clave) || 0) + 1);
    }
    const pares = (n * (n - 1)) / 2;
    if (veces.size !== pares) return null;
    const cuentas = new Set(veces.values());
    if (cuentas.size !== 1) return null;
    const v = [...cuentas][0];
    return v === 1 ? 'todos contra todos' : v === 2 ? 'ida y vuelta' : null;
  }

  return { PUNTOS, VISTAS, calcular, lider, movimientos, formato };
}));

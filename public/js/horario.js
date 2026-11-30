/* =====================================================================
   Horario de partidos de un torneo (como el horario de clases de una escuela)
   - Columnas: los días en que hay partidos (con su fecha y su jornada o ronda)
   - Filas: los horarios (09:00 – 10:00, 10:00 – 11:00…)
   - En cada celda: los partidos de ese día y hora, con su cancha y su árbitro
   Se dibuja en un <canvas> del tamaño de una hoja carta horizontal y se
   descarga como JPG (la página que se ve) o PDF (todas las páginas).
   El PDF se arma aquí mismo con las imágenes de cada página: no se manda
   nada al servidor más que el aviso para la bitácora (OWASP A09).
   ===================================================================== */
(function () {
  'use strict';
  const { api, h, aviso, ocupado } = window.App;
  const { F } = window.UI;
  const V = window.Validacion;
  const K = window.Calendario;
  const $ = (id) => document.getElementById(id);

  // Hoja carta horizontal (11 × 8.5 pulgadas) a 200 puntos por pulgada
  const ANCHO = 2200, ALTO = 1700;
  const MARGEN = 64;
  const PDF_ANCHO = 792, PDF_ALTO = 612;          // puntos PDF (1/72 de pulgada)
  const MAX_COLUMNAS = 6;
  const ESCALA_MINIMA = 0.62;
  const FUENTE = '"Inter", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
  const DIAS = K.DIAS_SEMANA;                        // Domingo, Lunes…
  const MESES = F.MESES_CORTOS;
  const TROFEO = ['M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z', 'M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3'];
  const RESPALDO = [                                 // canchas cuyo nombre no dice un color
    ['#16a34a', '#f0fdf4', '#bbf7d0'], ['#2563eb', '#eff6ff', '#bfdbfe'], ['#ea580c', '#fff7ed', '#fed7aa'],
    ['#7c3aed', '#f5f3ff', '#ddd6fe'], ['#0ea5e9', '#f0f9ff', '#bae6fd'], ['#db2777', '#fdf2f8', '#fbcfe8']
  ];

  const estado = { detalle: null, paginas: [], pagina: 0, alcance: 'todos', arbitros: true, colores: new Map() };

  /* ---------------------------------------------------------------- */
  /*  Datos: días, horarios y partidos por celda                       */
  /* ---------------------------------------------------------------- */
  const fechaCorta = (iso) => { const f = F.aFecha(iso); return `${f.getDate()} ${MESES[f.getMonth()]} ${f.getFullYear()}`; };
  const diaMes = (iso) => { const f = F.aFecha(iso); return `${f.getDate()} ${MESES[f.getMonth()]}`; };

  /** Color de cada cancha (el mismo de la página: se lee del CSS). */
  function colorDe(nombre, idCancha) {
    if (estado.colores.has(idCancha)) return estado.colores.get(idCancha);
    const c = V.colorDeCancha(nombre);
    let color;
    if (c && !['blanco', 'negro', 'gris'].includes(c.clave)) {
      const prueba = h('span', { class: `cc cc-${c.clave}`, style: 'position:absolute;visibility:hidden' });
      document.body.append(prueba);
      const css = getComputedStyle(prueba);
      color = { fuerte: css.getPropertyValue('--cc').trim() || '#64748b', fondo: css.getPropertyValue('--cc-fondo').trim() || '#f8fafc',
        borde: css.getPropertyValue('--cc-borde').trim() || '#e2e8f0' };
      prueba.remove();
    } else {
      const [fuerte, fondo, borde] = RESPALDO[estado.colores.size % RESPALDO.length];
      color = { fuerte, fondo, borde };
    }
    estado.colores.set(idCancha, color);
    return color;
  }

  /** Días con partidos y, por cada uno, sus partidos ordenados por hora y cancha. */
  function diasDelTorneo(d) {
    const hoy = (d.ahora || '').slice(0, 10);
    const partidos = d.partidos
      .filter((p) => p.estado !== 'Cancelado' && (estado.alcance === 'todos' || p.fecha >= hoy))
      .sort((a, b) => (a.fecha + a.inicio + a.cancha < b.fecha + b.inicio + b.cancha ? -1 : 1));
    const porDia = new Map();
    for (const p of partidos) {
      if (!porDia.has(p.fecha)) porDia.set(p.fecha, []);
      porDia.get(p.fecha).push(p);
    }
    return [...porDia.entries()].map(([fecha, lista]) => ({
      fecha, partidos: lista,
      etiquetas: [...new Set(lista.map((p) => K.etiqueta(p.jornada, p.fase)))]
    }));
  }

  /** Filas (horarios) de un grupo de días y cuántos partidos caben en cada celda. */
  function filasDe(dias) {
    const franjas = new Map();
    for (const dia of dias) {
      for (const p of dia.partidos) {
        const clave = `${p.inicio}-${p.fin}`;
        if (!franjas.has(clave)) franjas.set(clave, { inicio: p.inicio, fin: p.fin, max: 0 });
      }
    }
    const filas = [...franjas.values()].sort((a, b) => (a.inicio + a.fin < b.inicio + b.fin ? -1 : 1));
    for (const f of filas) {
      f.max = Math.max(1, ...dias.map((dia) => dia.partidos.filter((p) => p.inicio === f.inicio && p.fin === f.fin).length));
    }
    return filas;
  }

  /* Medidas a escala 1 (se encogen si no caben) */
  const MEDIDAS = { cabeza: 176, encabezadoColumna: 112, pie: 74, tarjeta: 104, separacion: 10, rellenoCelda: 14, columnaHora: 168 };
  const altoFila = (f, s) => (f.max * MEDIDAS.tarjeta + (f.max - 1) * MEDIDAS.separacion + 2 * MEDIDAS.rellenoCelda) * s;
  const altoDisponible = () => ALTO - 2 * MARGEN - MEDIDAS.cabeza - 26 - MEDIDAS.encabezadoColumna - MEDIDAS.pie;

  /** Escala para que las filas quepan en la hoja (1 = tamaño normal). */
  function escalaPara(dias) {
    const total = filasDe(dias).reduce((suma, f) => suma + altoFila(f, 1), 0);
    return Math.min(1, altoDisponible() / total);
  }

  /** Reparte los días en hojas: hasta 6 columnas por hoja, encogiendo un poco las tarjetas si hace falta. */
  function paginar(dias) {
    const paginas = [];
    let actual = [];
    for (const dia of dias) {
      const prueba = [...actual, dia];
      if (actual.length && (prueba.length > MAX_COLUMNAS || escalaPara(prueba) < ESCALA_MINIMA)) {
        paginas.push(actual);
        actual = [dia];
      } else actual = prueba;
    }
    if (actual.length) paginas.push(actual);
    return paginas;
  }

  /* ---------------------------------------------------------------- */
  /*  Dibujo                                                           */
  /* ---------------------------------------------------------------- */
  const fuente = (peso, tam) => `${peso} ${Math.round(tam)}px ${FUENTE}`;

  function rectRedondo(ctx, x, y, w, alto, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + alto, r);
    ctx.arcTo(x + w, y + alto, x, y + alto, r);
    ctx.arcTo(x, y + alto, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** Recorta el texto con "…" para que quepa en el ancho. */
  function ajustar(ctx, texto, max) {
    if (ctx.measureText(texto).width <= max) return texto;
    let t = texto;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }

  function trofeo(ctx, x, y, tam, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(tam / 24, tam / 24);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const d of TROFEO) ctx.stroke(new Path2D(d));
    ctx.restore();
  }

  function marcador(p) {
    if (p.estado !== 'Finalizado') return null;
    let texto = `${p.golesLocal} – ${p.golesVisitante}`;
    if (p.penalesLocal !== null && p.penalesLocal !== undefined) texto += ` (${p.penalesLocal}-${p.penalesVisitante} pen)`;
    else if (p.porDefault) texto += ' def.';
    return texto;
  }

  function dibujarTarjeta(ctx, p, x, y, w, s) {
    const alto = MEDIDAS.tarjeta * s;
    const c = colorDe(p.cancha, p.idCancha);
    rectRedondo(ctx, x, y, w, alto, 12 * s);
    ctx.fillStyle = c.fondo;
    ctx.fill();
    ctx.strokeStyle = c.borde;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Franja con el color de la cancha
    ctx.save();
    rectRedondo(ctx, x, y, w, alto, 12 * s);
    ctx.clip();
    ctx.fillStyle = c.fuerte;
    ctx.fillRect(x, y, 9 * s, alto);
    ctx.restore();

    const izq = x + 22 * s;
    const ancho = w - 34 * s;
    const res = marcador(p);
    ctx.textBaseline = 'alphabetic';
    // Marcador (si ya se jugó)
    let anchoRes = 0;
    if (res) {
      ctx.font = fuente(800, 19 * s);
      anchoRes = ctx.measureText(res).width + 18 * s;
      const rx = x + w - anchoRes - 10 * s;
      rectRedondo(ctx, rx, y + 10 * s, anchoRes, 30 * s, 8 * s);
      ctx.fillStyle = '#0d3b1c';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(res, rx + 9 * s, y + 31 * s);
    }
    ctx.fillStyle = '#111827';
    ctx.font = fuente(700, 23 * s);
    ctx.fillText(ajustar(ctx, p.local, ancho - anchoRes - 6 * s), izq, y + 32 * s);
    ctx.font = fuente(600, 19 * s);
    ctx.fillStyle = '#7a857f';
    ctx.fillText('vs', izq, y + 61 * s);
    const vs = ctx.measureText('vs ').width;
    ctx.font = fuente(700, 23 * s);
    ctx.fillStyle = '#111827';
    ctx.fillText(ajustar(ctx, p.visitante, ancho - vs), izq + vs, y + 61 * s);
    ctx.font = fuente(500, 17.5 * s);
    ctx.fillStyle = '#4b5650';
    const arbitro = estado.arbitros && p.arbitro ? ` · Árb. ${p.arbitro.nombre}` : '';
    ctx.fillText(ajustar(ctx, `${p.cancha}${arbitro}`, ancho), izq, y + 89 * s);
  }

  /** Dibuja una hoja completa del horario. */
  function dibujarPagina(ctx, d, numero) {
    const t = d.torneo;
    const dias = estado.paginas[numero];
    const total = estado.paginas.length;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ANCHO, ALTO);

    // ---------- Encabezado ----------
    const cx = MARGEN, cy = MARGEN, cw = ANCHO - 2 * MARGEN, ch = MEDIDAS.cabeza;
    rectRedondo(ctx, cx, cy, cw, ch, 26);
    const degradado = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
    degradado.addColorStop(0, '#0b3219');
    degradado.addColorStop(1, '#155228');
    ctx.fillStyle = degradado;
    ctx.fill();
    // Logo
    rectRedondo(ctx, cx + 30, cy + 34, 108, 108, 22);
    ctx.fillStyle = 'rgba(255,255,255,.12)';
    ctx.fill();
    trofeo(ctx, cx + 48, cy + 52, 72, '#bbf7d0');
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#86efac';
    ctx.font = fuente(800, 21);
    ctx.fillText('GESTIÓN DEPORTIVA RANCHO SECO  ·  HORARIO DE PARTIDOS', cx + 168, cy + 58);
    ctx.fillStyle = '#ffffff';
    ctx.font = fuente(800, 50);
    ctx.fillText(ajustar(ctx, t.nombre, cw - 168 - 560), cx + 168, cy + 114);
    ctx.fillStyle = 'rgba(255,255,255,.78)';
    ctx.font = fuente(500, 23);
    const formato = d.formato ? ` · ${d.formato}` : '';
    ctx.fillText(ajustar(ctx, `${t.tipo}${formato} · del ${fechaCorta(t.inicio)} al ${fechaCorta(t.fin)}`, cw - 168 - 560), cx + 168, cy + 150);
    // Derecha: qué días abarca la hoja y número de página
    ctx.textAlign = 'right';
    const primero = dias[0].fecha, ultimo = dias[dias.length - 1].fecha;
    ctx.fillStyle = '#ffffff';
    ctx.font = fuente(800, 30);
    ctx.fillText(primero === ultimo ? fechaCorta(primero) : `${diaMes(primero)} – ${fechaCorta(ultimo)}`, cx + cw - 34, cy + 72);
    ctx.font = fuente(500, 22);
    ctx.fillStyle = 'rgba(255,255,255,.78)';
    const etiquetas = [...new Set(dias.flatMap((x) => x.etiquetas))];
    const rangoJ = etiquetas.length > 2 ? `${etiquetas[0]} a ${etiquetas[etiquetas.length - 1]}` : etiquetas.join(' y ');
    ctx.fillText(ajustar(ctx, rangoJ, 520), cx + cw - 34, cy + 110);
    ctx.fillText(`Hoja ${numero + 1} de ${total}`, cx + cw - 34, cy + 146);
    ctx.textAlign = 'left';

    // ---------- Rejilla ----------
    const filas = filasDe(dias);
    const s = escalaPara(dias);
    const gx = MARGEN, gy = cy + ch + 26;
    const anchoHora = MEDIDAS.columnaHora;
    const anchoCol = (ANCHO - 2 * MARGEN - anchoHora) / dias.length;
    const altoCabeza = MEDIDAS.encabezadoColumna;
    const altoFilas = filas.map((f) => altoFila(f, s));
    const altoRejilla = altoCabeza + altoFilas.reduce((a, b) => a + b, 0);

    // Marco y fondo
    rectRedondo(ctx, gx, gy, ANCHO - 2 * MARGEN, altoRejilla, 20);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.save();
    rectRedondo(ctx, gx, gy, ANCHO - 2 * MARGEN, altoRejilla, 20);
    ctx.clip();
    // Encabezado de columnas
    ctx.fillStyle = '#f1faf3';
    ctx.fillRect(gx, gy, ANCHO - 2 * MARGEN, altoCabeza);
    // Filas alternadas
    let y = gy + altoCabeza;
    filas.forEach((f, i) => {
      if (i % 2) { ctx.fillStyle = '#fafcfb'; ctx.fillRect(gx, y, ANCHO - 2 * MARGEN, altoFilas[i]); }
      y += altoFilas[i];
    });
    // Columna de horas
    ctx.fillStyle = 'rgba(21,82,40,.05)';
    ctx.fillRect(gx, gy + altoCabeza, anchoHora, altoRejilla - altoCabeza);
    ctx.restore();

    // Líneas
    ctx.strokeStyle = '#dfe6e1';
    ctx.lineWidth = 2;
    y = gy + altoCabeza;
    ctx.beginPath();
    ctx.moveTo(gx, y); ctx.lineTo(gx + ANCHO - 2 * MARGEN, y);
    for (const alto of altoFilas.slice(0, -1)) { y += alto; ctx.moveTo(gx, y); ctx.lineTo(gx + ANCHO - 2 * MARGEN, y); }
    for (let k = 0; k <= dias.length - 1; k++) {
      const x = gx + anchoHora + k * anchoCol;
      ctx.moveTo(x, gy); ctx.lineTo(x, gy + altoRejilla);
    }
    ctx.stroke();
    rectRedondo(ctx, gx, gy, ANCHO - 2 * MARGEN, altoRejilla, 20);
    ctx.strokeStyle = '#cdd6d0';
    ctx.stroke();

    // Encabezado: "HORA" y cada día
    ctx.fillStyle = '#155228';
    ctx.font = fuente(800, 20);
    ctx.fillText('HORA', gx + 34, gy + 64);
    dias.forEach((dia, k) => {
      const x = gx + anchoHora + k * anchoCol + 22;
      const ancho = anchoCol - 44;
      const f = F.aFecha(dia.fecha);
      ctx.fillStyle = '#0d3b1c';
      ctx.font = fuente(800, 25);
      ctx.fillText(ajustar(ctx, DIAS[f.getDay()].toUpperCase(), ancho), x, gy + 42);
      ctx.fillStyle = '#4b5650';
      ctx.font = fuente(500, 20);
      ctx.fillText(fechaCorta(dia.fecha), x, gy + 70);
      // Jornada o ronda
      ctx.font = fuente(700, 17);
      const texto = ajustar(ctx, dia.etiquetas.join(' · '), ancho - 20);
      const w = ctx.measureText(texto).width + 20;
      rectRedondo(ctx, x, gy + 80, w, 24, 12);
      ctx.fillStyle = '#dcfce7';
      ctx.fill();
      ctx.fillStyle = '#166534';
      ctx.fillText(texto, x + 10, gy + 98);
    });

    // Horarios y partidos
    y = gy + altoCabeza;
    filas.forEach((fila, i) => {
      const alto = altoFilas[i];
      ctx.fillStyle = '#0d3b1c';
      ctx.font = fuente(800, 30 * Math.max(s, 0.8));
      ctx.fillText(fila.inicio, gx + 32, y + 46 * Math.max(s, 0.8));
      ctx.fillStyle = '#7a857f';
      ctx.font = fuente(500, 19 * Math.max(s, 0.8));
      ctx.fillText(`a ${fila.fin}`, gx + 34, y + 74 * Math.max(s, 0.8));
      dias.forEach((dia, k) => {
        const ps = dia.partidos.filter((p) => p.inicio === fila.inicio && p.fin === fila.fin);
        const x = gx + anchoHora + k * anchoCol + 12;
        let ty = y + MEDIDAS.rellenoCelda * s;
        if (!ps.length) {
          ctx.strokeStyle = '#e3e8e5';
          ctx.lineWidth = 2;
          ctx.beginPath();
          const cxm = x + (anchoCol - 24) / 2, cym = y + alto / 2;
          ctx.moveTo(cxm - 14, cym); ctx.lineTo(cxm + 14, cym);
          ctx.stroke();
        }
        for (const p of ps) {
          dibujarTarjeta(ctx, p, x, ty, anchoCol - 24, s);
          ty += (MEDIDAS.tarjeta + MEDIDAS.separacion) * s;
        }
      });
      y += alto;
    });

    // ---------- Pie: canchas y fecha de generación ----------
    const py = ALTO - MARGEN - 18;
    ctx.font = fuente(600, 20);
    let lx = MARGEN;
    const canchas = new Map();
    for (const dia of dias) for (const p of dia.partidos) canchas.set(p.idCancha, p.cancha);
    for (const [id, nombre] of [...canchas.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'))) {
      const c = colorDe(nombre, id);
      rectRedondo(ctx, lx, py - 18, 22, 22, 6);
      ctx.fillStyle = c.fuerte;
      ctx.fill();
      ctx.fillStyle = '#4b5650';
      ctx.fillText(nombre, lx + 32, py);
      lx += 32 + ctx.measureText(nombre).width + 34;
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7a857f';
    ctx.font = fuente(500, 19);
    const ahora = d.ahora ? `${fechaCorta(d.ahora.slice(0, 10))}, ${d.ahora.slice(11, 16)}` : '';
    ctx.fillText(`Generado el ${ahora} · Gestión Deportiva Rancho Seco`, ANCHO - MARGEN, py);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  /* ---------------------------------------------------------------- */
  /*  Exportar                                                         */
  /* ---------------------------------------------------------------- */
  const lienzoNuevo = () => { const c = document.createElement('canvas'); c.width = ANCHO; c.height = ALTO; return c; };
  const aJpeg = (lienzo) => new Promise((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo crear la imagen.'))), 'image/jpeg', 0.92));

  function bajar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: nombre, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  const nombreArchivo = (t) => `horario_${V.sinAcentos(t.nombre).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'torneo'}`;

  /** Texto para el diccionario /Info del PDF (UTF-16BE en hexadecimal, admite acentos). */
  function textoPdf(texto) {
    let hex = 'FEFF';
    for (const ch of String(texto)) {
      const cp = ch.codePointAt(0);
      if (cp > 0xffff) { hex += 'FFFD'; continue; }
      hex += cp.toString(16).toUpperCase().padStart(4, '0');
    }
    return `<${hex}>`;
  }

  /**
   * PDF mínimo (versión 1.4) con una imagen JPEG por página, a hoja carta horizontal.
   * imagenes: [{ bytes: Uint8Array, ancho, alto }]
   */
  function armarPdf(imagenes, titulo) {
    const enc = new TextEncoder();
    const trozos = [];
    const posiciones = [];
    let largo = 0;
    const poner = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; trozos.push(b); largo += b.length; };
    const objeto = (num, cuerpo) => { posiciones[num] = largo; poner(`${num} 0 obj\n${cuerpo}\nendobj\n`); };

    poner('%PDF-1.4\n');
    poner(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));   // marca de archivo binario
    const n = imagenes.length;
    const pagina = (k) => 4 + 3 * k;
    objeto(1, '<< /Type /Catalog /Pages 2 0 R >>');
    objeto(2, `<< /Type /Pages /Kids [${imagenes.map((_, k) => `${pagina(k)} 0 R`).join(' ')}] /Count ${n} >>`);
    const f = new Date();
    const dd = (x) => String(x).padStart(2, '0');
    const zona = -f.getTimezoneOffset();
    const fecha = `D:${f.getFullYear()}${dd(f.getMonth() + 1)}${dd(f.getDate())}${dd(f.getHours())}${dd(f.getMinutes())}${dd(f.getSeconds())}` +
      `${zona >= 0 ? '+' : '-'}${dd(Math.floor(Math.abs(zona) / 60))}'${dd(Math.abs(zona) % 60)}'`;
    objeto(3, `<< /Title ${textoPdf(titulo)} /Producer ${textoPdf('Gestión Deportiva Rancho Seco')} /CreationDate (${fecha}) >>`);
    imagenes.forEach((img, k) => {
      const p = pagina(k), contenido = p + 1, imagen = p + 2;
      objeto(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_ANCHO} ${PDF_ALTO}] ` +
        `/Resources << /XObject << /Im0 ${imagen} 0 R >> >> /Contents ${contenido} 0 R >>`);
      const dibujo = `q ${PDF_ANCHO} 0 0 ${PDF_ALTO} 0 0 cm /Im0 Do Q`;
      objeto(contenido, `<< /Length ${dibujo.length} >>\nstream\n${dibujo}\nendstream`);
      posiciones[imagen] = largo;
      poner(`${imagen} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.ancho} /Height ${img.alto} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
      poner(img.bytes);
      poner('\nendstream\nendobj\n');
    });
    const total = 3 + 3 * n;
    const inicioXref = largo;
    let xref = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= total; i++) xref += `${String(posiciones[i]).padStart(10, '0')} 00000 n \n`;
    poner(xref);
    poner(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`);
    return new Blob(trozos, { type: 'application/pdf' });
  }

  /** Deja constancia en la bitácora (si falla, la descarga ya se hizo). */
  function registrar(formato, paginas) {
    api('POST', `/api/admin/torneos/${estado.detalle.torneo.idTorneo}/horario`, { formato, paginas }).catch(() => {});
  }

  async function descargarJpg() {
    const boton = $('hoJpg');
    ocupado(boton, true, 'Preparando…');
    try {
      const blob = await aJpeg($('hoLienzo'));
      const extra = estado.paginas.length > 1 ? `_hoja${estado.pagina + 1}` : '';
      bajar(blob, `${nombreArchivo(estado.detalle.torneo)}${extra}.jpg`);
      registrar('jpg', 1);
    } catch (err) {
      aviso(err.message || 'No se pudo crear la imagen.', 'error');
    } finally {
      ocupado(boton, false);
    }
  }

  async function descargarPdf() {
    const boton = $('hoPdf');
    ocupado(boton, true, 'Preparando…');
    try {
      const lienzo = lienzoNuevo();
      const ctx = lienzo.getContext('2d');
      const imagenes = [];
      for (let k = 0; k < estado.paginas.length; k++) {
        dibujarPagina(ctx, estado.detalle, k);
        const blob = await aJpeg(lienzo);
        imagenes.push({ bytes: new Uint8Array(await blob.arrayBuffer()), ancho: ANCHO, alto: ALTO });
      }
      bajar(armarPdf(imagenes, `Horario de partidos · ${estado.detalle.torneo.nombre}`), `${nombreArchivo(estado.detalle.torneo)}.pdf`);
      registrar('pdf', imagenes.length);
    } catch (err) {
      aviso(err.message || 'No se pudo crear el PDF.', 'error');
    } finally {
      ocupado(boton, false);
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Ventana                                                          */
  /* ---------------------------------------------------------------- */
  function pintar() {
    const d = estado.detalle;
    const dias = diasDelTorneo(d);
    estado.paginas = paginar(dias);
    if (estado.pagina >= estado.paginas.length) estado.pagina = Math.max(0, estado.paginas.length - 1);
    const hay = estado.paginas.length > 0;
    $('hoVacio').hidden = hay;
    $('hoVacio').textContent = estado.alcance === 'todos' ? 'Este torneo no tiene partidos programados.' : 'No hay partidos por jugar de hoy en adelante.';
    $('hoLienzo').hidden = !hay;
    $('hoJpg').disabled = !hay;
    $('hoPdf').disabled = !hay;
    const varias = estado.paginas.length > 1;
    $('hoPaginas').hidden = !varias;
    $('hoPagina').textContent = `Hoja ${estado.pagina + 1} de ${estado.paginas.length}`;
    $('hoAnterior').disabled = estado.pagina === 0;
    $('hoSiguiente').disabled = estado.pagina >= estado.paginas.length - 1;
    $('hoJpgTexto').textContent = varias ? 'JPG (esta hoja)' : 'Descargar JPG';
    $('hoPdfTexto').textContent = varias ? `PDF (${estado.paginas.length} hojas)` : 'Descargar PDF';
    const total = dias.reduce((s, x) => s + x.partidos.length, 0);
    $('hoResumen').textContent = hay ? `${total} partido${total === 1 ? '' : 's'} en ${dias.length} día${dias.length === 1 ? '' : 's'} de juego · hoja carta horizontal` : '';
    if (!hay) return;
    const lienzo = $('hoLienzo');
    const ctx = lienzo.getContext('2d');
    dibujarPagina(ctx, d, estado.pagina);
    const pag = estado.paginas[estado.pagina];
    lienzo.setAttribute('aria-label', `Horario de ${d.torneo.nombre}, del ${fechaCorta(pag[0].fecha)} al ${fechaCorta(pag[pag.length - 1].fecha)}`);
  }

  async function abrir(detalle) {
    estado.detalle = detalle;
    estado.pagina = 0;
    estado.colores = new Map();
    $('dlgHorarioSub').textContent = `${detalle.torneo.nombre} · ${detalle.torneo.tipo}`;
    $('hoAlcance').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.alcance === estado.alcance)));
    $('hoArbitros').checked = estado.arbitros;
    $('dlgHorario').showModal();
    // Espera a que la letra de la página esté lista para que el dibujo use la misma
    if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch { /* sin fuentes web */ } }
    pintar();
  }

  $('hoAlcance').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-alcance]');
    if (!b) return;
    estado.alcance = b.dataset.alcance;
    estado.pagina = 0;
    $('hoAlcance').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    pintar();
  });
  $('hoArbitros').addEventListener('change', (e) => { estado.arbitros = e.target.checked; pintar(); });
  $('hoAnterior').addEventListener('click', () => { if (estado.pagina > 0) { estado.pagina -= 1; pintar(); } });
  $('hoSiguiente').addEventListener('click', () => { if (estado.pagina < estado.paginas.length - 1) { estado.pagina += 1; pintar(); } });
  $('hoJpg').addEventListener('click', descargarJpg);
  $('hoPdf').addEventListener('click', descargarPdf);

  window.Horario = { abrir, armarPdf };
})();

# Gestor Deportivo Rancho Seco — v9.2 (SQL Server / Azure SQL)

Login con **MFA (JWT)**, **panel de Administrador** (dashboard, reservas, pagos, canchas, torneos, equipos,
árbitros, limpieza, usuarios, roles, reportes, Seguridad OWASP y bitácora) y **Mi perfil** para
cada usuario (datos, seguridad personal y, según su rol, *Mis partidos* o *Limpieza*).

## Estructura

```
rancho-seco-app/
├── server.js                    ← arranque, cabeceras, rutas y manejo de errores (en Vercel solo exporta la app)
├── api/index.js, vercel.json    ← publicación en Vercel (toda petición que no sea de public/ va a Express)
├── config/db.js                 ← conexión a SQL Server / Azure SQL (paquete mssql, parámetros @nombre, hora de México)
├── sql/02_seguridad_y_bitacora.sql  ← columnas MFA, tabla Bitacora y triggers
├── sql/03_canchas_y_reservas.sql    ← catálogos, equipo en Reserva, comprobante en Pago, canchas de ejemplo
├── sql/04_integridad_y_monitoreo.sql← bitácora encadenada y monitoreo (OWASP A08/A09)
├── sql/05_modulos_deportivos.sql    ← Equipos, Árbitros, Pagos, Limpieza, Reportes y comprobantes en la base
├── sql/06_torneos_y_roles.sql       ← Torneos (resultados por default), roles principales y estados (v7)
├── sql/07_calendario_y_eliminatorias.sql ← Sorteo de calendario, liguilla, eliminación directa y penales (v8)
├── sql/08_plan_del_calendario.sql ← Formato y horario del sorteo elegidos al crear el torneo (v9)
├── sql/09_limpiar_datos_de_prueba.sql ← OPCIONAL: borra los datos de prueba (conserva catálogos y administradores)
├── src/
│   ├── seguridad/               ← scrypt, TOTP, AES-256-GCM, JWT, cabeceras, límites, monitoreo…
│   ├── servicios/pagos.js       ← reglas de pago compartidas por Reservas y Pagos
│   ├── servicios/calendario.js  ← sorteo, programación automática de jornadas/rondas y árbitros (v8)
│   ├── reportes/pdf.js, xlsx.js ← generadores de PDF y Excel (sin librerías externas)
│   ├── funciones.js             ← qué puede hacer cada rol (Coordinador de Árbitros, Árbitro, Cliente, Limpieza)
│   ├── rutas/auth.js            ← /api/auth  (login, mfa, sesion, logout)
│   ├── rutas/admin.js           ← /api/admin (dashboard, usuarios, roles, bitácora)
│   ├── rutas/canchas.js         ← /api/admin/canchas
│   ├── rutas/reservas.js        ← /api/admin/reservas (reservas, pagos, comprobantes, CSV)
│   ├── rutas/pagos.js           ← /api/admin/pagos (pagos de partidos e inscripciones, validación, discrepancias, CSV)
│   ├── rutas/torneos.js         ← /api/admin/torneos (torneos, inscripciones, resultados y clasificación)
│   ├── rutas/equipos.js         ← /api/admin/equipos
│   ├── rutas/arbitros.js        ← /api/admin/arbitros (partidos, asignación, historial, reasignar)
│   ├── rutas/arbitraje.js       ← /api/arbitraje (el árbitro confirma o rechaza sus partidos y registra el marcador)
│   ├── rutas/cliente.js         ← /api/cliente (sus reservas, pagos, comprobantes, equipos y torneos)
│   ├── rutas/limpieza.js        ← /api/limpieza (tareas y reportes de condición)
│   ├── rutas/reportes.js        ← /api/admin/reportes (gráficas, movimientos, auditoría, PDF/Excel)
│   ├── rutas/seguridad.js       ← /api/admin/seguridad (panel Seguridad OWASP)
│   ├── rutas/perfil.js          ← /api/perfil (ver/editar datos, cambiar contraseña)
│   ├── autenticacion.js         ← requiereSesion / requiereAdmin / requiereFuncion
│   ├── bitacora.js              ← registro de movimientos (firmado en cadena)
│   └── errores.js               ← manejo controlado de errores
├── public/
│   ├── js/validacion.js         ← reglas de validación (las usan navegador Y servidor)
│   ├── js/clasificacion.js      ← tabla de posiciones (la usan navegador Y servidor)
│   ├── js/calendario.js         ← sorteo, todos contra todos, liguilla y llaves (la usan navegador Y servidor) (v8)
│   ├── js/horario.js            ← horario de partidos tipo escolar, exportable a PDF y JPG (v9)
│   ├── js/ui.js                 ← piezas comunes de los módulos nuevos (iconos, fechas, paginación)
│   ├── js/torneos.js, equipos.js, arbitros.js, pagos.js, limpieza.js, reportes.js, mis-partidos.js, cliente.js
│   └── css/app.css, modulos.css, torneos.css
├── views/                       ← admin.html, perfil.html, 404.html, 500.html
└── test/                        ← pruebas: npm test
```

## Arranque rápido (instalación nueva)

1. En SSMS, conectado a la base del proyecto (en Azure: clic derecho en la base → *Nueva consulta*),
   ejecutar en orden `02`, `03`, `04`, `05`, `06`, `07` y `08` de la carpeta `sql` (cada uno completo con **F5**).
   Se pueden volver a correr: no borran datos. Si vuelves a correr `06` o `07`, corre después también los que siguen
   (recrean los triggers de auditoría con todas las columnas).
2. `npm install`
3. `copy .env.example .env` y llenar los datos (`npm run generar-claves` para JWT_SECRET y MFA_CLAVE).
   Con Azure SQL: `DB_HOST=tuservidor.database.windows.net`, `DB_PORT=1433` y `DB_CIFRADO=1`.
4. `npm run firmar-codigo`
5. `npm start` → http://localhost:3000

## Actualizar desde la versión anterior (v6 en SQL Server)

1. Reemplaza los archivos de la app por los de este .zip (conserva tu `.env` y `node_modules`).
2. En SSMS, sobre la base del proyecto, ejecuta en orden **06**, **07** y **08**. Cada uno termina con un mensaje *Listo: …*.
3. Agrega a tu `.env` (y a las variables de Vercel) las dos líneas de hora que vienen en `.env.example`:
   `ZONA_HORARIA=America/Mexico_City` y `DB_ZONA_HORARIA=Central Standard Time (Mexico)`.
   Si no las pones, se usan esos mismos valores.
4. `npm install`, `npm run firmar-codigo` y `npm start`; en el navegador **Ctrl + F5**.
5. Prueba en tu PC y luego `git push` para que Vercel publique.

## Publicar en Vercel

- Framework Preset: **Other**. Node 24 (lo fija `package.json`).
- Variables de entorno: las mismas del `.env` con `NODE_ENV=production`, `TRUST_PROXY=1` y `DB_CIFRADO=1` (sin `PORT`).
- Cada `git push` a `main` publica solo. Los comprobantes de pago se guardan en la tabla `Comprobante_Archivo`
  (Vercel no conserva archivos en disco).

## Hora de México

Vercel y Azure SQL trabajan en hora UTC (6 horas adelante). La app fija la hora de Node con `ZONA_HORARIA`
y cambia cada `GETDATE()` de sus consultas por la hora de `DB_ZONA_HORARIA`, así que fechas de reservas,
"ya pasó", bitácora y torneos usan la hora de Saltillo en tu PC y en Vercel por igual. Los cambios hechos
directo en SSMS (triggers de auditoría) siguen guardando la hora del servidor.

## Novedades de la v9.2: qué ve cada rol

| Rol | Dónde entra | Qué puede hacer |
|---|---|---|
| **Administrador** | Panel de administración | Todo. |
| **Coordinador de Árbitros** | Panel, solo con **Torneos** y **Árbitros** | Crear y editar torneos, sortear el calendario, capturar y corregir resultados, generar el horario, programar partidos y asignar o reasignar árbitros. No ve Pagos, Reservas, Usuarios, Roles, Reportes, Seguridad ni Bitácora (en Torneos no aparecen los botones de cobro). Desde *Mi perfil* tiene el enlace **Torneos y árbitros**. |
| **Árbitro** | Mi perfil → **Mis partidos** | Confirmar o rechazar sus partidos y, si es el **árbitro central** y ya confirmó, **registrar el marcador** desde la hora de inicio (con default y penales). Solo lo registra una vez: si se equivoca, lo corrige el administrador o el coordinador. |
| **Cliente** | Mi perfil → **Mis reservas y pagos** y **Mis equipos y torneos** | Ver sus reservas con folio, estado y pago, y **subir o reemplazar el comprobante** de un pago por validar o con discrepancia. Ver sus equipos, los torneos donde están inscritos (con el pago de la inscripción), el calendario con resultados y la tabla de posiciones. Todo es solo de sus propios datos. |
| **Personal de limpieza** | Mi perfil → **Limpieza** | Igual que antes: partidos del día, tareas y reportes de condición de cancha. |
| Otros roles | Mi perfil | Solo sus datos y su seguridad. |

Los permisos están en un solo archivo, `src/funciones.js`. El rol se reconoce por su **nombre** (sin importar
acentos ni mayúsculas), así que *Coordinador de Árbitros*, *Árbitro*, *Cliente* y *Personal de limpieza* no se
pueden renombrar desde Roles. No hace falta correr ningún script nuevo de SQL.

## Novedades de la v9

| Qué | Cómo funciona |
|---|---|
| **Nombre repetido mientras escribes** | En *Añadir torneo* (y *Editar torneo*), en cuanto el nombre ya existe en otro torneo aparece abajo el aviso en rojo *Ya existe un torneo llamado "…"* y el botón **Añadir torneo** se apaga (se ve pero no hace nada) hasta que escribas otro nombre. Se compara sin distinguir mayúsculas ni acentos. El servidor lo vuelve a revisar al guardar. |
| **Sin fechas pasadas** | El calendario de *Fecha de inicio*, *Fecha de fin* y *Primer día de juego* no deja elegir días que ya pasaron, y la fecha de fin no puede ser antes del inicio. El servidor también lo rechaza. Un torneo que ya empezó conserva su fecha de inicio. |
| **Formato al crear el torneo** | *Añadir torneo* tiene el apartado **Formato y calendario**: eliges **Liga** o **Eliminación directa** y aparecen sus opciones (vueltas, liguilla, primer día, duración, días, horario, canchas, alargar y árbitros) con un resumen aproximado de jornadas y fechas. Es opcional: también se puede elegir después en *Editar torneo*. |
| **Sortear calendario de un clic** | Dentro del torneo, el aviso *Listo para sortear* muestra las fechas exactas que va a usar y el botón **Sortear calendario** arma todos los partidos con un solo clic, sin volver a llenar nada. Si al torneo le falta el formato, el botón te lleva a *Editar torneo* directo a ese apartado. Después del sorteo el formato ya no cambia (salvo con *Deshacer sorteo*). |
| **Jornadas que no caben en un día** | Si una jornada o ronda tiene más partidos de los que caben en un día (por ejemplo Fútbol 11 con una sola cancha), los que faltan pasan al siguiente día de juego, como la Liga MX que reparte la jornada de viernes a domingo. Antes eso salía como *sin lugar*. |
| **Árbitros en cada partido (v9.1)** | Cada tarjeta de partido muestra su **cuerpo arbitral**: en Fútbol 7 el árbitro central y en Fútbol 11 los cuatro puestos (central, asistente lateral, asistente contralateral y cuarto árbitro), con sus iniciales, si ya **confirmó** o está **por confirmar**, y los puestos *Sin asignar*. En partidos por jugar, el botón **Asignar / Cambiar** abre la edición del partido. |
| **Generar horario (PDF o JPG)** | Junto a *Editar torneo*. Arma un horario como el de las materias de una escuela: arriba los días con su fecha y jornada, a la izquierda las horas y en cada cuadro los partidos con su cancha (por color) y su árbitro; si ya se jugó, el marcador. Puedes ver todo el torneo o solo de hoy en adelante. **JPG** descarga la hoja que estás viendo y **PDF** todas las hojas (tamaño carta horizontal). Queda registrado en la Bitácora. |

## Novedades de la v8

| Qué | Cómo funciona |
|---|---|
| **Sortear calendario** | *(Desde la v9 el formato se elige al crear el torneo y el sorteo es de un clic; ver arriba.)* En un torneo sin partidos, el botón de arriba ahora es **Sortear calendario**. Eliges el formato y cuándo se juega (primer día, días de la semana, horario, duración, canchas) y el sistema acomoda a los equipos **al azar** (como un sorteo) y crea todos los partidos con su cancha apartada, su folio de reserva y, si quieres, su árbitro. Antes de confirmar ves el resumen: jornadas, fechas, días que se saltan porque la cancha ya está ocupada y si hace falta alargar la fecha de fin. |
| **Formato Liga (como la Liga MX)** | Todos contra todos por jornadas, a una vuelta o ida y vuelta (con número impar de equipos, a uno le toca descansar cada jornada). Al terminar la última jornada se juega la **liguilla** con los mejores de la tabla: Final (2), Semis (4), Cuartos (8) u Octavos (16). Como en la Liga MX 2026: 1° vs 8°, 2° vs 7°, 3° vs 6°, 4° vs 5°; en cada ronda **se reacomodan** (el mejor que siga vivo contra el peor); si empatan en cuartos o semis **avanza el mejor ubicado** de la tabla y en la final se tiran **penales**. Aquí cada ronda es a partido único. |
| **Formato Eliminación directa (como el Mundial)** | Sorteo de llaves: el que gana avanza y el que pierde queda fuera. Si el número de equipos no es 2, 4, 8, 16…, primero se juega una **ronda previa** con los equipos sorteados. Los empates se definen en penales. |
| **Las rondas se programan solas** | Al registrar el último resultado de una jornada o ronda, la siguiente fase (cuartos, semifinal, final…) se crea sola con los mismos días, horario y canchas. Si no cabe, aparece el botón **Programar {fase}**. El cuadro (o la proyección de la liguilla) se ve en el detalle del torneo. **Deshacer** quita la última fase si todavía no tiene resultados ni pagos. |
| **Resultado desde que empieza el partido** | El resultado se puede capturar **desde la hora de inicio** (no hay que esperar a que termine): el partido aparece como **En juego**, arriba sale el aviso *En juego ahora* con el botón **Registrar resultado** y, si un equipo no llegó, se marca *Un equipo no se presentó* (3–0 por default). La página se actualiza sola cuando un partido empieza o termina. |
| **Penales** | En eliminación, si el marcador queda empatado se piden los penales (0 a 30, nunca iguales). En la liguilla (excepto la final) el empate lo gana el mejor ubicado y no se piden. |
| **Torneos que ya tenían partidos** | Los torneos con partidos programados a mano antes de la v8 siguen igual, con **Programar partido**. En un torneo con sorteo ya no se programan partidos a mano (ni desde Árbitros) ni se cambian los equipos inscritos: así el calendario no se descuadra. Para empezar de nuevo, usa **Deshacer sorteo** mientras no haya resultados ni pagos. |
| **Corregir un resultado** | Se puede corregir siempre que no cambie quién juega la siguiente ronda ya programada; si la cambiaría, el sistema pide deshacer primero esa ronda. |

## Novedades de la v7

| Qué | Cómo funciona |
|---|---|
| **Torneos** (menú lateral) | Listado con filtros (En curso, Próximos, Finalizados, Cancelados), búsqueda y avance de cada torneo. **Nuevo torneo** abre el panel con modalidad (y sus canchas), fechas, costo de inscripción y equipos participantes. Al dar clic en un torneo se abre su detalle: indicadores, **clasificación automática** (General / Local / Visita, últimos 5, desempate Pts → DG → GF), partidos por jornada y equipos inscritos con su pago. |
| **Resultados** | En cada partido que ya empezó aparece **Registrar resultado**: marcador con + y −, vista previa de cómo queda la tabla y opción *Un equipo no se presentó* (gana el otro 3–0 por default). Al guardar el partido pasa a *Finalizado* y la tabla se recalcula sola. Se puede **Editar** o **Quitar** un resultado; todo queda en la bitácora. |
| **Estados del torneo** | *Abierto* (se muestra como Próximo, En curso o Por cerrar según las fechas), *Finalizado* (solo cuando todos los partidos tienen resultado; el primer lugar es el campeón) y *Cancelado* (los partidos sin resultado se cancelan y sus canchas quedan libres). |
| **Inscripciones** | Solo los equipos inscritos pueden jugar los partidos del torneo (Programar partido muestra solo esos). El pago de la inscripción se registra en **Pagos → Registrar pago → Inscripción a torneo** o desde el detalle del torneo, y cuenta como ingreso. |
| **Canchas** | El ícono toma el color que dice el nombre (Cancha Azul, Cancha Lila, Cancha Roja…). Sin color en el nombre (por ejemplo *Completa*) el ícono va en blanco con sus líneas. El mismo color se usa en Árbitros, Torneos y Mis partidos. |
| **Usuarios** | Botón de basura para eliminar. Si el usuario no tiene historial se borra por completo; si tiene historial (reservas, partidos, bitácora…) se **da de baja**: ya no puede entrar, desaparece de las listas y su correo queda libre, pero su historial se conserva (la bitácora no se puede borrar, OWASP A09). No deja eliminar a quien tiene equipos, reservas o partidos próximos, ni a ti mismo ni al último administrador. |
| **Roles** | Los roles que ya existían al ejecutar `06` son **principales** (candado, no se eliminan). Los que agregues después tienen basura y se eliminan si ningún usuario los tiene. |

## Módulos (v6)

| Módulo | Quién lo usa | Qué hace |
|---|---|---|
| **Equipos** | Administrador | Alta, edición y eliminación de equipos con su usuario responsable (rol Cliente). No deja borrar equipos con historial. |
| **Árbitros** | Administrador | Programar partidos (aparta la cancha con una reserva y folio automático), asignar el cuerpo arbitral (Fútbol 7: 1 central; Fútbol 11: central, 2 abanderados y cuarto árbitro), **Editar/Eliminar** partidos, **Ver historial** y **Reasignar árbitro** cuando alguien rechaza. |
| **Mis partidos** | Rol *Árbitro* (Mi perfil) | Confirmar o rechazar (con motivo) cada partido asignado. |
| **Pagos** | Administrador | Pagos del día, indicadores, validación de comprobantes, discrepancias y exportación CSV. **Registrar pago** abre una ventana para cobrar partidos de torneo (la reserva del partido se toma sola) o inscripciones a torneos. |
| **Limpieza** | Administrador y rol *Personal de limpieza* (Mi perfil) | Partidos del día, tareas de limpieza (ventana *Nueva tarea*), reportes de condición de cancha (el tipo de problema es texto libre) y alertas urgentes. |
| **Reportes** | Administrador | Ingresos por día/semana/mes, ingresos por cancha, movimientos y bitácora de auditoría; exporta PDF y Excel. |

Todo sale de los mismos datos: un pago cuenta como ingreso si está *Pagado* o *Validado* y su reserva no está
cancelada, y esa regla es la misma en Dashboard, Reservas, Pagos y Reportes. La tabla de posiciones también es
una sola (`public/js/clasificacion.js`): la usan el detalle del torneo, el campeón del listado y la vista previa
de *Registrar resultado*.

## Las dos "Seguridad"

- **Panel → Seguridad OWASP** (solo administradores): estado de los 10 riesgos del OWASP Top 10 para **todo el sistema** y alertas de ataques.
- **Mi perfil → Seguridad** (todos): **tu** contraseña y tus sesiones abiertas.

## Seguridad OWASP Top 10 (A01 a A10)

- `npm run prueba-owasp` ataca tu servidor y comprueba que todo se rechace.
- `npm run auditoria` revisa los paquetes con npm audit.
- `npm run firmar-codigo` firma el código (A08); `npm run verificar-bitacora` revisa la cadena de la bitácora (A09).
- Explicación completa, modelo de amenazas y pruebas a mano: **GUIA_OWASP.md**.

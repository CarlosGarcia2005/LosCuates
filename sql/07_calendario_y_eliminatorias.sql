-- =====================================================================
--  Gestor Deportivo Rancho Seco  (SQL Server / Azure SQL)
--  07 - Sorteo de calendario, liguilla y eliminación directa
-- ---------------------------------------------------------------------
--  * Abre este archivo en SSMS, elige la base del proyecto y ejecútalo con F5.
--  * Requiere haber ejecutado antes 02, 03, 04, 05 y 06.
--  * Se puede ejecutar más de una vez. NO borra datos.
--
--  Qué hace:
--   1. Torneo.Formato: 'Liga' o 'Eliminación directa' (NULL = partidos programados a mano).
--   2. Torneo.Calendario (texto JSON): opciones del sorteo (días, horario, canchas,
--      liguilla) y el cuadro de eliminación.
--   3. Juego.Fase: 'Regular' o el nombre de la ronda (Cuartos de final, Final…).
--      Los partidos que ya existen quedan como 'Regular'.
--   4. Juego.Llave: lugar del partido dentro de su ronda (para armar el cuadro).
--   5. Juego.Penales_Local / Penales_Visitante: tanda de penales en eliminatorias.
--   6. Recrea los triggers de auditoría de Juego y Torneo con las columnas nuevas.
-- =====================================================================
SET NOCOUNT ON;
GO

-- ---------------------------------------------------------------------
-- 1 y 2. Torneo
-- ---------------------------------------------------------------------
IF COL_LENGTH('dbo.Torneo', 'Formato') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Torneo ADD Formato NVARCHAR(20) NULL');
  PRINT 'Torneo.Formato agregada.';
END
ELSE PRINT 'Torneo.Formato ya existe.';
GO
IF COL_LENGTH('dbo.Torneo', 'Calendario') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Torneo ADD Calendario NVARCHAR(MAX) NULL');
  PRINT 'Torneo.Calendario agregada.';
END
ELSE PRINT 'Torneo.Calendario ya existe.';
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'ck_torneo_formato')
  ALTER TABLE dbo.Torneo ADD CONSTRAINT ck_torneo_formato CHECK (Formato IS NULL OR Formato IN (N'Liga', N'Eliminación directa'));
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'ck_torneo_calendario')
  ALTER TABLE dbo.Torneo ADD CONSTRAINT ck_torneo_calendario CHECK (Calendario IS NULL OR ISJSON(Calendario) = 1);
GO

-- ---------------------------------------------------------------------
-- 3, 4 y 5. Juego
-- ---------------------------------------------------------------------
IF COL_LENGTH('dbo.Juego', 'Fase') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Juego ADD Fase NVARCHAR(30) NOT NULL CONSTRAINT df_juego_fase DEFAULT (N''Regular'')');
  PRINT 'Juego.Fase agregada.';
END
ELSE PRINT 'Juego.Fase ya existe.';
GO
IF COL_LENGTH('dbo.Juego', 'Llave') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Juego ADD Llave TINYINT NULL');
  PRINT 'Juego.Llave agregada.';
END
ELSE PRINT 'Juego.Llave ya existe.';
GO
IF COL_LENGTH('dbo.Juego', 'Penales_Local') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Juego ADD Penales_Local TINYINT NULL');
  PRINT 'Juego.Penales_Local agregada.';
END
ELSE PRINT 'Juego.Penales_Local ya existe.';
GO
IF COL_LENGTH('dbo.Juego', 'Penales_Visitante') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Juego ADD Penales_Visitante TINYINT NULL');
  PRINT 'Juego.Penales_Visitante agregada.';
END
ELSE PRINT 'Juego.Penales_Visitante ya existe.';
GO

UPDATE dbo.Juego SET Fase = N'Regular' WHERE Fase IS NULL OR Fase = N'';
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'ck_juego_fase')
  ALTER TABLE dbo.Juego ADD CONSTRAINT ck_juego_fase CHECK (Fase IN (N'Regular', N'Ronda previa', N'Treintaidosavos de final',
    N'Dieciseisavos de final', N'Octavos de final', N'Cuartos de final', N'Semifinal', N'Final'));
GO

-- ---------------------------------------------------------------------
-- 6. Triggers de auditoría (cambios hechos por FUERA de la aplicación)
-- ---------------------------------------------------------------------
-- ---------- Juego (INSERT) ----------
CREATE OR ALTER TRIGGER tr_auditoria_juego_ins ON dbo.Juego AFTER INSERT
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_INSERCION', N'Base de datos', N'Juego',
         LEFT(CAST(i.idJuego AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Juego (INSERT) hecho por ' + SUSER_SNAME(), 500),
         NULL,
         (SELECT x.idJuego AS idJuego, x.idCancha AS idCancha, x.idEquipo_Visitante AS idEquipo_Visitante, x.idEquipo_Local AS idEquipo_Local, x.idTorneo AS idTorneo, x.idReserva AS idReserva, x.Jornada AS Jornada, x.Fase AS Fase, x.Llave AS Llave, x.Goles_Local AS Goles_Local, x.Goles_Visitante AS Goles_Visitante, x.Estado_Juego AS Estado_Juego, x.Por_Default AS Por_Default, x.Penales_Local AS Penales_Local, x.Penales_Visitante AS Penales_Visitante, x.Fecha_Juego AS Fecha_Juego FROM inserted x WHERE x.idJuego = i.idJuego
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM inserted i;
END
GO

-- ---------- Juego (UPDATE) ----------
CREATE OR ALTER TRIGGER tr_auditoria_juego_upd ON dbo.Juego AFTER UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_ACTUALIZACION', N'Base de datos', N'Juego',
         LEFT(CAST(i.idJuego AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Juego (UPDATE) hecho por ' + SUSER_SNAME(), 500),
         (SELECT x.idJuego AS idJuego, x.idCancha AS idCancha, x.idEquipo_Visitante AS idEquipo_Visitante, x.idEquipo_Local AS idEquipo_Local, x.idTorneo AS idTorneo, x.idReserva AS idReserva, x.Jornada AS Jornada, x.Fase AS Fase, x.Llave AS Llave, x.Goles_Local AS Goles_Local, x.Goles_Visitante AS Goles_Visitante, x.Estado_Juego AS Estado_Juego, x.Por_Default AS Por_Default, x.Penales_Local AS Penales_Local, x.Penales_Visitante AS Penales_Visitante, x.Fecha_Juego AS Fecha_Juego FROM deleted x WHERE x.idJuego = i.idJuego
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         (SELECT x.idJuego AS idJuego, x.idCancha AS idCancha, x.idEquipo_Visitante AS idEquipo_Visitante, x.idEquipo_Local AS idEquipo_Local, x.idTorneo AS idTorneo, x.idReserva AS idReserva, x.Jornada AS Jornada, x.Fase AS Fase, x.Llave AS Llave, x.Goles_Local AS Goles_Local, x.Goles_Visitante AS Goles_Visitante, x.Estado_Juego AS Estado_Juego, x.Por_Default AS Por_Default, x.Penales_Local AS Penales_Local, x.Penales_Visitante AS Penales_Visitante, x.Fecha_Juego AS Fecha_Juego FROM inserted x WHERE x.idJuego = i.idJuego
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM inserted i JOIN deleted d ON d.idJuego = i.idJuego;
END
GO

-- ---------- Juego (DELETE) ----------
CREATE OR ALTER TRIGGER tr_auditoria_juego_del ON dbo.Juego AFTER DELETE
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_ELIMINACION', N'Base de datos', N'Juego',
         LEFT(CAST(d.idJuego AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Juego (DELETE) hecho por ' + SUSER_SNAME(), 500),
         (SELECT x.idJuego AS idJuego, x.idCancha AS idCancha, x.idEquipo_Visitante AS idEquipo_Visitante, x.idEquipo_Local AS idEquipo_Local, x.idTorneo AS idTorneo, x.idReserva AS idReserva, x.Jornada AS Jornada, x.Fase AS Fase, x.Llave AS Llave, x.Goles_Local AS Goles_Local, x.Goles_Visitante AS Goles_Visitante, x.Estado_Juego AS Estado_Juego, x.Por_Default AS Por_Default, x.Penales_Local AS Penales_Local, x.Penales_Visitante AS Penales_Visitante, x.Fecha_Juego AS Fecha_Juego FROM deleted x WHERE x.idJuego = d.idJuego
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         NULL,
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM deleted d;
END
GO

-- ---------- Torneo (INSERT) ----------
CREATE OR ALTER TRIGGER tr_auditoria_torneo_ins ON dbo.Torneo AFTER INSERT
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_INSERCION', N'Base de datos', N'Torneo',
         LEFT(CAST(i.idTorneo AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Torneo (INSERT) hecho por ' + SUSER_SNAME(), 500),
         NULL,
         (SELECT x.idTorneo AS idTorneo, x.idTipo_Cancha AS idTipo_Cancha, x.Torneo AS Torneo, x.Fecha_Inicio AS Fecha_Inicio, x.Fecha_Fin AS Fecha_Fin, x.Costo AS Costo, x.Estado_Torneo AS Estado_Torneo, x.Formato AS Formato, x.Calendario AS Calendario FROM inserted x WHERE x.idTorneo = i.idTorneo
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM inserted i;
END
GO

-- ---------- Torneo (UPDATE) ----------
CREATE OR ALTER TRIGGER tr_auditoria_torneo_upd ON dbo.Torneo AFTER UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_ACTUALIZACION', N'Base de datos', N'Torneo',
         LEFT(CAST(i.idTorneo AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Torneo (UPDATE) hecho por ' + SUSER_SNAME(), 500),
         (SELECT x.idTorneo AS idTorneo, x.idTipo_Cancha AS idTipo_Cancha, x.Torneo AS Torneo, x.Fecha_Inicio AS Fecha_Inicio, x.Fecha_Fin AS Fecha_Fin, x.Costo AS Costo, x.Estado_Torneo AS Estado_Torneo, x.Formato AS Formato, x.Calendario AS Calendario FROM deleted x WHERE x.idTorneo = i.idTorneo
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         (SELECT x.idTorneo AS idTorneo, x.idTipo_Cancha AS idTipo_Cancha, x.Torneo AS Torneo, x.Fecha_Inicio AS Fecha_Inicio, x.Fecha_Fin AS Fecha_Fin, x.Costo AS Costo, x.Estado_Torneo AS Estado_Torneo, x.Formato AS Formato, x.Calendario AS Calendario FROM inserted x WHERE x.idTorneo = i.idTorneo
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM inserted i JOIN deleted d ON d.idTorneo = i.idTorneo;
END
GO

-- ---------- Torneo (DELETE) ----------
CREATE OR ALTER TRIGGER tr_auditoria_torneo_del ON dbo.Torneo AFTER DELETE
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_ELIMINACION', N'Base de datos', N'Torneo',
         LEFT(CAST(d.idTorneo AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Torneo (DELETE) hecho por ' + SUSER_SNAME(), 500),
         (SELECT x.idTorneo AS idTorneo, x.idTipo_Cancha AS idTipo_Cancha, x.Torneo AS Torneo, x.Fecha_Inicio AS Fecha_Inicio, x.Fecha_Fin AS Fecha_Fin, x.Costo AS Costo, x.Estado_Torneo AS Estado_Torneo, x.Formato AS Formato, x.Calendario AS Calendario FROM deleted x WHERE x.idTorneo = d.idTorneo
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         NULL,
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM deleted d;
END
GO

-- =====================================================================
-- 7. VERIFICACIÓN
-- =====================================================================
SELECT TABLE_NAME AS Tabla, COLUMN_NAME AS Columna, DATA_TYPE AS Tipo
  FROM INFORMATION_SCHEMA.COLUMNS
 WHERE (TABLE_NAME = 'Torneo' AND COLUMN_NAME IN ('Formato', 'Calendario'))
    OR (TABLE_NAME = 'Juego' AND COLUMN_NAME IN ('Fase', 'Llave', 'Penales_Local', 'Penales_Visitante'))
 ORDER BY TABLE_NAME, ORDINAL_POSITION;
SELECT Fase, COUNT(*) AS Partidos FROM dbo.Juego GROUP BY Fase;
SELECT N'Listo: sorteo de calendario, liguilla y eliminación directa' AS resultado;
GO

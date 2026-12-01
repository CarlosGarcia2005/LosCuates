-- =====================================================================
--  Gestor Deportivo Rancho Seco  (SQL Server / Azure SQL)
--  06 - Torneos, roles principales, resultados y bajas de usuarios
-- ---------------------------------------------------------------------
--  * Abre este archivo en SSMS, elige la base del proyecto (en Azure:
--    clic derecho en la base → Nueva consulta) y ejecútalo completo con F5.
--  * Requiere haber ejecutado antes 02, 03, 04 y 05.
--  * Se puede ejecutar más de una vez. NO borra datos.
--
--  Qué hace:
--   1. Rol.Rol_Base: los roles que YA EXISTEN quedan como "principales"
--      (no se pueden eliminar). Los que se agreguen después sí se pueden
--      eliminar desde Roles mientras ningún usuario los tenga.
--   2. Juego.Por_Default: marca los partidos ganados por default
--      (un equipo no se presentó → 3-0).
--   3. Deja los estados con valores conocidos y agrega sus CHECK:
--        Torneo:      Abierto · Finalizado · Cancelado
--        Juego:       Programado · Finalizado · Cancelado
--        Inscripción: Pendiente · Pagada
--   4. Nombre de torneo único (si todavía no hay nombres repetidos).
--   5. Usuario.Telefono acepta vacío (al dar de baja a un usuario con
--      historial se borra su teléfono y queda con Estado = 'Eliminado').
--   6. Recrea los triggers de auditoría de Juego y Rol con sus columnas nuevas.
-- =====================================================================
SET NOCOUNT ON;
GO

-- ---------------------------------------------------------------------
-- 1. Roles principales
-- ---------------------------------------------------------------------
IF COL_LENGTH('dbo.Rol', 'Rol_Base') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Rol ADD Rol_Base TINYINT NOT NULL CONSTRAINT df_rol_base DEFAULT (0)');
  -- Solo la primera vez: todos los roles que ya existen son los principales
  EXEC('UPDATE dbo.Rol SET Rol_Base = 1');
  PRINT 'Rol.Rol_Base agregada: los roles actuales quedaron como principales.';
END
ELSE PRINT 'Rol.Rol_Base ya existe.';
GO

-- Los roles que el sistema reconoce por su nombre siempre son principales
UPDATE dbo.Rol SET Rol_Base = 1
 WHERE Rol_Base = 0 AND Rol IN (N'Administrador', N'Cliente', N'Árbitro', N'Arbitro', N'Personal de limpieza');
GO

-- ---------------------------------------------------------------------
-- 2. Juego.Por_Default
-- ---------------------------------------------------------------------
IF COL_LENGTH('dbo.Juego', 'Por_Default') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Juego ADD Por_Default TINYINT NOT NULL CONSTRAINT df_juego_por_default DEFAULT (0)');
  PRINT 'Juego.Por_Default agregada.';
END
ELSE PRINT 'Juego.Por_Default ya existe.';
GO

-- ---------------------------------------------------------------------
-- 3. Estados con valores conocidos (solo corrige los que no lo están)
--    Primero se quitan las reglas (CHECK) viejas de esas columnas, si las hay.
-- ---------------------------------------------------------------------
DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql += N'ALTER TABLE dbo.Torneo DROP CONSTRAINT ' + QUOTENAME(cc.name) + N'; '
  FROM sys.check_constraints cc
 WHERE cc.parent_object_id = OBJECT_ID('dbo.Torneo')
   AND cc.name <> 'ck_torneo_estado'
   AND cc.definition LIKE '%Estado_Torneo%';
IF @sql <> N'' BEGIN EXEC sys.sp_executesql @sql; PRINT 'Se quitaron reglas viejas de Torneo.Estado_Torneo.'; END
GO
DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql += N'ALTER TABLE dbo.Juego DROP CONSTRAINT ' + QUOTENAME(cc.name) + N'; '
  FROM sys.check_constraints cc
 WHERE cc.parent_object_id = OBJECT_ID('dbo.Juego')
   AND cc.name <> 'ck_juego_estado'
   AND cc.definition LIKE '%Estado_Juego%';
IF @sql <> N'' BEGIN EXEC sys.sp_executesql @sql; PRINT 'Se quitaron reglas viejas de Juego.Estado_Juego.'; END
GO
DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql += N'ALTER TABLE dbo.Inscripcion_Torneo DROP CONSTRAINT ' + QUOTENAME(cc.name) + N'; '
  FROM sys.check_constraints cc
 WHERE cc.parent_object_id = OBJECT_ID('dbo.Inscripcion_Torneo')
   AND cc.name <> 'ck_inscripcion_estado'
   AND cc.definition LIKE '%Estado_Inscripcion%';
IF @sql <> N'' BEGIN EXEC sys.sp_executesql @sql; PRINT 'Se quitaron reglas viejas de Inscripcion_Torneo.Estado_Inscripcion.'; END
GO

UPDATE dbo.Torneo
   SET Estado_Torneo = CASE
         WHEN Estado_Torneo LIKE '%cancel%' THEN 'Cancelado'
         WHEN Estado_Torneo LIKE '%finaliz%' OR Estado_Torneo LIKE '%cerrad%'
           OR Estado_Torneo LIKE '%termin%' OR Estado_Torneo LIKE '%conclu%' THEN 'Finalizado'
         ELSE 'Abierto' END
 WHERE Estado_Torneo COLLATE Latin1_General_BIN NOT IN ('Abierto', 'Finalizado', 'Cancelado');

UPDATE dbo.Juego
   SET Estado_Juego = CASE
         WHEN Estado_Juego LIKE '%cancel%' OR Estado_Juego LIKE '%suspend%' THEN 'Cancelado'
         WHEN Estado_Juego LIKE '%finaliz%' OR Estado_Juego LIKE '%jugad%' OR Estado_Juego LIKE '%termin%' THEN 'Finalizado'
         ELSE 'Programado' END
 WHERE Estado_Juego COLLATE Latin1_General_BIN NOT IN ('Programado', 'Finalizado', 'Cancelado');

-- Inscripción "Pagada" = ya no debe nada (pago aprobado o torneo sin costo)
UPDATE i
   SET Estado_Inscripcion = x.nuevo
  FROM dbo.Inscripcion_Torneo i
  JOIN dbo.Torneo t    ON t.idTorneo = i.idTorneo
  LEFT JOIN dbo.Pago p ON p.idPago = i.idPago
 CROSS APPLY (SELECT CASE WHEN t.Costo = 0 OR p.Estado_Pago IN ('Pagado', 'Validado')
                          THEN 'Pagada' ELSE 'Pendiente' END AS nuevo) x
 WHERE i.Estado_Inscripcion IS NULL OR i.Estado_Inscripcion COLLATE Latin1_General_BIN <> x.nuevo;
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'ck_torneo_estado')
  ALTER TABLE dbo.Torneo ADD CONSTRAINT ck_torneo_estado CHECK (Estado_Torneo IN ('Abierto', 'Finalizado', 'Cancelado'));
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'ck_juego_estado')
  ALTER TABLE dbo.Juego ADD CONSTRAINT ck_juego_estado CHECK (Estado_Juego IN ('Programado', 'Finalizado', 'Cancelado'));
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'ck_inscripcion_estado')
  ALTER TABLE dbo.Inscripcion_Torneo ADD CONSTRAINT ck_inscripcion_estado CHECK (Estado_Inscripcion IN ('Pendiente', 'Pagada'));
GO

-- ---------------------------------------------------------------------
-- 4. Torneo: nombre único (solo si todavía no hay nombres repetidos)
-- ---------------------------------------------------------------------
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'uq_torneo_nombre' AND object_id = OBJECT_ID('dbo.Torneo'))
BEGIN
  IF NOT EXISTS (SELECT 1 FROM dbo.Torneo GROUP BY Torneo HAVING COUNT(*) > 1)
  BEGIN
    CREATE UNIQUE INDEX uq_torneo_nombre ON dbo.Torneo (Torneo);
    PRINT 'Índice único de nombre de torneo creado.';
  END
  ELSE PRINT 'OJO: hay nombres de torneo repetidos; no se creó el índice único.';
END
ELSE PRINT 'El índice uq_torneo_nombre ya existe.';
GO

-- ---------------------------------------------------------------------
-- 5. Usuario.Telefono acepta NULL (para las bajas)
-- ---------------------------------------------------------------------
IF COLUMNPROPERTY(OBJECT_ID('dbo.Usuario'), 'Telefono', 'AllowsNull') = 0
BEGIN
  DECLARE @tipo NVARCHAR(200) = (
    SELECT ty.name + CASE
             WHEN ty.name IN ('varchar', 'char', 'varbinary', 'binary')
               THEN '(' + IIF(c.max_length = -1, 'MAX', CAST(c.max_length AS VARCHAR(10))) + ')'
             WHEN ty.name IN ('nvarchar', 'nchar')
               THEN '(' + IIF(c.max_length = -1, 'MAX', CAST(c.max_length / 2 AS VARCHAR(10))) + ')'
             WHEN ty.name IN ('decimal', 'numeric')
               THEN '(' + CAST(c.precision AS VARCHAR(5)) + ',' + CAST(c.scale AS VARCHAR(5)) + ')'
             ELSE '' END
      FROM sys.columns c JOIN sys.types ty ON ty.user_type_id = c.user_type_id
     WHERE c.object_id = OBJECT_ID('dbo.Usuario') AND c.name = 'Telefono');
  BEGIN TRY
    EXEC('ALTER TABLE dbo.Usuario ALTER COLUMN Telefono ' + @tipo + ' NULL');
    PRINT 'Usuario.Telefono ahora acepta vacío.';
  END TRY
  BEGIN CATCH
    PRINT 'OJO: no se pudo hacer que Usuario.Telefono acepte vacío: ' + ERROR_MESSAGE();
  END CATCH
END
ELSE PRINT 'Usuario.Telefono ya acepta vacío.';
GO

-- ---------------------------------------------------------------------
-- 6. Triggers de auditoría (cambios hechos por FUERA de la aplicación)
--    Se recrean los de Juego y Rol para que incluyan Por_Default y Rol_Base.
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
         (SELECT x.idJuego AS idJuego, x.idCancha AS idCancha, x.idEquipo_Visitante AS idEquipo_Visitante, x.idEquipo_Local AS idEquipo_Local, x.idTorneo AS idTorneo, x.idReserva AS idReserva, x.Jornada AS Jornada, x.Goles_Local AS Goles_Local, x.Goles_Visitante AS Goles_Visitante, x.Estado_Juego AS Estado_Juego, x.Por_Default AS Por_Default, x.Fecha_Juego AS Fecha_Juego FROM inserted x WHERE x.idJuego = i.idJuego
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
         (SELECT x.idJuego AS idJuego, x.idCancha AS idCancha, x.idEquipo_Visitante AS idEquipo_Visitante, x.idEquipo_Local AS idEquipo_Local, x.idTorneo AS idTorneo, x.idReserva AS idReserva, x.Jornada AS Jornada, x.Goles_Local AS Goles_Local, x.Goles_Visitante AS Goles_Visitante, x.Estado_Juego AS Estado_Juego, x.Por_Default AS Por_Default, x.Fecha_Juego AS Fecha_Juego FROM deleted x WHERE x.idJuego = i.idJuego
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         (SELECT x.idJuego AS idJuego, x.idCancha AS idCancha, x.idEquipo_Visitante AS idEquipo_Visitante, x.idEquipo_Local AS idEquipo_Local, x.idTorneo AS idTorneo, x.idReserva AS idReserva, x.Jornada AS Jornada, x.Goles_Local AS Goles_Local, x.Goles_Visitante AS Goles_Visitante, x.Estado_Juego AS Estado_Juego, x.Por_Default AS Por_Default, x.Fecha_Juego AS Fecha_Juego FROM inserted x WHERE x.idJuego = i.idJuego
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
         (SELECT x.idJuego AS idJuego, x.idCancha AS idCancha, x.idEquipo_Visitante AS idEquipo_Visitante, x.idEquipo_Local AS idEquipo_Local, x.idTorneo AS idTorneo, x.idReserva AS idReserva, x.Jornada AS Jornada, x.Goles_Local AS Goles_Local, x.Goles_Visitante AS Goles_Visitante, x.Estado_Juego AS Estado_Juego, x.Por_Default AS Por_Default, x.Fecha_Juego AS Fecha_Juego FROM deleted x WHERE x.idJuego = d.idJuego
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         NULL,
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM deleted d;
END
GO

-- ---------- Rol (INSERT) ----------
CREATE OR ALTER TRIGGER tr_auditoria_rol_ins ON dbo.Rol AFTER INSERT
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_INSERCION', N'Base de datos', N'Rol',
         LEFT(CAST(i.idRol AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Rol (INSERT) hecho por ' + SUSER_SNAME(), 500),
         NULL,
         (SELECT x.idRol AS idRol, x.Rol AS Rol, x.Nivel_Acceso AS Nivel_Acceso, x.Rol_Base AS Rol_Base FROM inserted x WHERE x.idRol = i.idRol
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM inserted i;
END
GO

-- ---------- Rol (UPDATE) ----------
CREATE OR ALTER TRIGGER tr_auditoria_rol_upd ON dbo.Rol AFTER UPDATE
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_ACTUALIZACION', N'Base de datos', N'Rol',
         LEFT(CAST(i.idRol AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Rol (UPDATE) hecho por ' + SUSER_SNAME(), 500),
         (SELECT x.idRol AS idRol, x.Rol AS Rol, x.Nivel_Acceso AS Nivel_Acceso, x.Rol_Base AS Rol_Base FROM deleted x WHERE x.idRol = i.idRol
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         (SELECT x.idRol AS idRol, x.Rol AS Rol, x.Nivel_Acceso AS Nivel_Acceso, x.Rol_Base AS Rol_Base FROM inserted x WHERE x.idRol = i.idRol
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM inserted i JOIN deleted d ON d.idRol = i.idRol;
END
GO

-- ---------- Rol (DELETE) ----------
CREATE OR ALTER TRIGGER tr_auditoria_rol_del ON dbo.Rol AFTER DELETE
AS
BEGIN
  SET NOCOUNT ON;
  IF APP_NAME() = N'RanchoSecoApp' RETURN;   -- los cambios de la app ya se registran desde Node

  INSERT INTO dbo.Bitacora (Correo_Usuario, Rol_Usuario, Accion, Modulo, Tabla_Afectada, idRegistro,
                            Descripcion, Datos_Anteriores, Datos_Nuevos, IP, Navegador, Resultado, Origen)
  SELECT LEFT(SUSER_SNAME(), 100), N'Acceso directo a BD', N'BD_ELIMINACION', N'Base de datos', N'Rol',
         LEFT(CAST(d.idRol AS NVARCHAR(20)), 40),
         LEFT(N'Cambio directo en la tabla Rol (DELETE) hecho por ' + SUSER_SNAME(), 500),
         (SELECT x.idRol AS idRol, x.Rol AS Rol, x.Nivel_Acceso AS Nivel_Acceso, x.Rol_Base AS Rol_Base FROM deleted x WHERE x.idRol = d.idRol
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
SELECT idRol, Rol, Nivel_Acceso,
       IIF(Rol_Base = 1, N'Principal (no se elimina)', N'Agregado (se puede eliminar)') AS Tipo
  FROM dbo.Rol ORDER BY Rol_Base DESC, Rol;
SELECT COUNT(*) AS Roles_principales FROM dbo.Rol WHERE Rol_Base = 1;
SELECT Estado_Torneo, COUNT(*) AS Torneos FROM dbo.Torneo GROUP BY Estado_Torneo;
SELECT Estado_Juego, COUNT(*) AS Partidos FROM dbo.Juego GROUP BY Estado_Juego;
SELECT N'Listo: Torneos, roles principales y resultados' AS resultado;
GO

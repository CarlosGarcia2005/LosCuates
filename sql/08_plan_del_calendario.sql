-- =====================================================================
--  Gestor Deportivo Rancho Seco  (SQL Server / Azure SQL)
--  08 - Formato y horario del sorteo elegidos al crear el torneo
-- ---------------------------------------------------------------------
--  * Abre este archivo en SSMS, elige la base del proyecto y ejecútalo con F5.
--  * Requiere haber ejecutado antes 02 a 07.
--  * Se puede ejecutar más de una vez. NO borra datos.
--
--  Qué hace:
--   1. Torneo.Plan_Calendario (texto JSON): el formato (Liga o Eliminación directa) y
--      cuándo se juega (primer día, días, horario, canchas…) que se eligen en
--      "Añadir torneo" / "Editar torneo". Con eso, "Sortear calendario" es de un clic.
--      NULL = el torneo todavía no tiene formato elegido.
--   2. Revisa que sea JSON válido.
--   3. Recrea los triggers de auditoría de Torneo con la columna nueva.
-- =====================================================================
SET NOCOUNT ON;
GO

-- ---------------------------------------------------------------------
-- 1 y 2. Torneo.Plan_Calendario
-- ---------------------------------------------------------------------
IF COL_LENGTH('dbo.Torneo', 'Plan_Calendario') IS NULL
BEGIN
  EXEC('ALTER TABLE dbo.Torneo ADD Plan_Calendario NVARCHAR(MAX) NULL');
  PRINT 'Torneo.Plan_Calendario agregada.';
END
ELSE PRINT 'Torneo.Plan_Calendario ya existe.';
GO

IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'ck_torneo_plan')
  ALTER TABLE dbo.Torneo ADD CONSTRAINT ck_torneo_plan CHECK (Plan_Calendario IS NULL OR ISJSON(Plan_Calendario) = 1);
GO

-- ---------------------------------------------------------------------
-- 3. Triggers de auditoría de Torneo (cambios hechos directo en SQL Server)
-- ---------------------------------------------------------------------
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
         (SELECT x.idTorneo AS idTorneo, x.idTipo_Cancha AS idTipo_Cancha, x.Torneo AS Torneo, x.Fecha_Inicio AS Fecha_Inicio, x.Fecha_Fin AS Fecha_Fin, x.Costo AS Costo, x.Estado_Torneo AS Estado_Torneo, x.Formato AS Formato, x.Calendario AS Calendario, x.Plan_Calendario AS Plan_Calendario FROM inserted x WHERE x.idTorneo = i.idTorneo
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
         (SELECT x.idTorneo AS idTorneo, x.idTipo_Cancha AS idTipo_Cancha, x.Torneo AS Torneo, x.Fecha_Inicio AS Fecha_Inicio, x.Fecha_Fin AS Fecha_Fin, x.Costo AS Costo, x.Estado_Torneo AS Estado_Torneo, x.Formato AS Formato, x.Calendario AS Calendario, x.Plan_Calendario AS Plan_Calendario FROM deleted x WHERE x.idTorneo = i.idTorneo
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         (SELECT x.idTorneo AS idTorneo, x.idTipo_Cancha AS idTipo_Cancha, x.Torneo AS Torneo, x.Fecha_Inicio AS Fecha_Inicio, x.Fecha_Fin AS Fecha_Fin, x.Costo AS Costo, x.Estado_Torneo AS Estado_Torneo, x.Formato AS Formato, x.Calendario AS Calendario, x.Plan_Calendario AS Plan_Calendario FROM inserted x WHERE x.idTorneo = i.idTorneo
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
         (SELECT x.idTorneo AS idTorneo, x.idTipo_Cancha AS idTipo_Cancha, x.Torneo AS Torneo, x.Fecha_Inicio AS Fecha_Inicio, x.Fecha_Fin AS Fecha_Fin, x.Costo AS Costo, x.Estado_Torneo AS Estado_Torneo, x.Formato AS Formato, x.Calendario AS Calendario, x.Plan_Calendario AS Plan_Calendario FROM deleted x WHERE x.idTorneo = d.idTorneo
           FOR JSON PATH, WITHOUT_ARRAY_WRAPPER, INCLUDE_NULL_VALUES),
         NULL,
         LEFT(ISNULL(CONVERT(NVARCHAR(45), CONNECTIONPROPERTY('client_net_address')), N'local'), 45),
         LEFT(N'SQL Server: ' + ISNULL(APP_NAME(), N'conexión directa'), 300),
         N'Éxito', N'Base de datos'
    FROM deleted d;
END
GO

-- =====================================================================
-- VERIFICACIÓN
-- =====================================================================
SELECT COLUMN_NAME AS Columna, DATA_TYPE AS Tipo
  FROM INFORMATION_SCHEMA.COLUMNS
 WHERE TABLE_NAME = 'Torneo' AND COLUMN_NAME IN ('Formato', 'Calendario', 'Plan_Calendario')
 ORDER BY ORDINAL_POSITION;
SELECT name AS Trigger_Auditoria FROM sys.triggers WHERE name LIKE 'tr_auditoria_torneo_%';
SELECT N'Listo: formato y horario del sorteo al crear el torneo' AS resultado;
GO

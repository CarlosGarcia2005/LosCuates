-- =====================================================================
--  Gestor Deportivo Rancho Seco  (SQL Server / Azure SQL)
--  09 - Borrar los datos de prueba y empezar desde cero
-- ---------------------------------------------------------------------
--  * Abre este archivo en SSMS, elige la base del proyecto (en Azure:
--    clic derecho en la base → Nueva consulta) y ejecútalo con F5.
--  * Se ejecuta en DOS pasos:
--      1) Con @confirmar = 0 (como viene): NO borra nada, solo muestra
--         qué tablas se van a vaciar, cuáles se conservan y qué
--         administradores se quedan.
--      2) Si estás de acuerdo, cambia @confirmar a 1 y vuelve a darle F5.
--  * Se conserva:
--      - Catálogos: Rol, Genero, Tipo_*, Estado_*, Metodo_*
--      - Los usuarios con rol de nivel "Administrador" (con su
--        contraseña y su MFA), para que puedas volver a entrar.
--  * Se borra todo lo demás: canchas, reservas, pagos, comprobantes,
--    equipos, torneos, juegos, árbitros asignados, limpieza, reportes,
--    los demás usuarios y la bitácora (su cadena de firmas se reinicia).
--  * Todo va en una transacción: si algo falla, no se borra nada.
--  * NO se puede deshacer. Úsalo solo en la base de pruebas.
-- =====================================================================
SET NOCOUNT ON;
SET XACT_ABORT OFF;   -- para poder reintentar cuando una llave foránea estorba

DECLARE @confirmar BIT = 0;   -- 0 = solo ver qué pasaría   |   1 = BORRAR

-- ---------------------------------------------------------------------
-- 1. Qué tablas se vacían y cuáles se conservan
-- ---------------------------------------------------------------------
IF OBJECT_ID('tempdb..#tablas') IS NOT NULL DROP TABLE #tablas;
CREATE TABLE #tablas (
  objeto   INT     NOT NULL PRIMARY KEY,
  nombre   SYSNAME NOT NULL,
  filas    BIGINT  NULL,
  tipo     VARCHAR(10) NOT NULL   -- 'catalogo', 'usuarios', 'cadena', 'borrar'
);

INSERT INTO #tablas (objeto, nombre, filas, tipo)
SELECT t.object_id, t.name,
       (SELECT SUM(p.row_count) FROM sys.dm_db_partition_stats p
         WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)),
       CASE
         WHEN t.name = 'Usuario'         THEN 'usuarios'
         WHEN t.name = 'Bitacora_Cadena' THEN 'cadena'
         WHEN t.name IN ('Rol', 'Genero')
           OR t.name LIKE 'Tipo[_]%'
           OR t.name LIKE 'Estado[_]%'
           OR t.name LIKE 'Metodo[_]%'   THEN 'catalogo'
         ELSE 'borrar'
       END
  FROM sys.tables t
 WHERE t.is_ms_shipped = 0
   AND t.name <> 'sysdiagrams'
   AND SCHEMA_NAME(t.schema_id) = 'dbo';

-- Administradores que se conservan
IF OBJECT_ID('tempdb..#admins') IS NOT NULL DROP TABLE #admins;
CREATE TABLE #admins (idUsuario INT NOT NULL PRIMARY KEY);
INSERT INTO #admins (idUsuario)
SELECT u.idUsuario
  FROM dbo.Usuario u
  JOIN dbo.Rol r ON r.idRol = u.idRol
 WHERE r.Nivel_Acceso = 'Administrador';

-- ---------------------------------------------------------------------
-- 2. Vista previa (siempre se muestra)
-- ---------------------------------------------------------------------
SELECT nombre AS tabla, ISNULL(filas, 0) AS filas_actuales,
       CASE tipo
         WHEN 'catalogo' THEN N'Se conserva (catálogo)'
         WHEN 'usuarios' THEN N'Se borran todos menos los administradores'
         WHEN 'cadena'   THEN N'Se reinicia la cadena de firmas'
         ELSE                 N'SE BORRA TODO'
       END AS que_pasara
  FROM #tablas
 ORDER BY CASE tipo WHEN 'borrar' THEN 0 WHEN 'usuarios' THEN 1 WHEN 'cadena' THEN 2 ELSE 3 END, nombre;

SELECT u.idUsuario, u.Nombre, u.Apellido_Paterno, u.Correo, r.Rol, u.Estado
  FROM dbo.Usuario u
  JOIN dbo.Rol r ON r.idRol = u.idRol
 WHERE u.idUsuario IN (SELECT idUsuario FROM #admins);

IF NOT EXISTS (SELECT 1 FROM #admins)
BEGIN
  RAISERROR(N'No hay ningún usuario administrador. No se borró nada (te quedarías sin poder entrar).', 16, 1);
  RETURN;
END

IF @confirmar = 0
BEGIN
  SELECT N'VISTA PREVIA: no se borró nada. Revisa las dos tablas de arriba; si estás de acuerdo, '
       + N'cambia @confirmar a 1 y vuelve a ejecutar con F5.' AS aviso;
  RETURN;
END

-- ---------------------------------------------------------------------
-- 3. Borrado (solo con @confirmar = 1)
-- ---------------------------------------------------------------------
DECLARE @sql NVARCHAR(MAX), @tabla SYSNAME, @pasada INT = 0, @pendientes INT = 1, @ultimoError NVARCHAR(4000);

BEGIN TRANSACTION;

-- 3.1 Apagar los triggers de las tablas que se tocan:
--     - los de auditoría escribirían en la bitácora un registro por cada fila borrada
--     - los de protección no dejan borrar la bitácora
SET @sql = N'';
SELECT @sql += N'DISABLE TRIGGER ALL ON dbo.' + QUOTENAME(nombre) + N';' + CHAR(10)
  FROM #tablas WHERE tipo IN ('borrar', 'usuarios', 'cadena');
EXEC sys.sp_executesql @sql;

-- 3.2 Borrar. Como no sabemos el orden de las llaves foráneas, se intenta
--     tabla por tabla y se repite hasta que todas queden vacías.
WHILE @pendientes > 0 AND @pasada < 20
BEGIN
  SET @pasada += 1;

  DECLARE c CURSOR LOCAL FAST_FORWARD FOR
    SELECT nombre FROM #tablas WHERE tipo IN ('borrar', 'usuarios') ORDER BY nombre;
  OPEN c;
  FETCH NEXT FROM c INTO @tabla;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    SET @sql = CASE WHEN @tabla = 'Usuario'
                    THEN N'DELETE FROM dbo.Usuario WHERE idUsuario NOT IN (SELECT idUsuario FROM #admins);'
                    ELSE N'DELETE FROM dbo.' + QUOTENAME(@tabla) + N';' END;
    BEGIN TRY
      EXEC sys.sp_executesql @sql;
    END TRY
    BEGIN CATCH
      IF ERROR_NUMBER() <> 547 OR XACT_STATE() <> 1   -- 547 = otra tabla todavía depende de esta
      BEGIN
        SET @ultimoError = ERROR_MESSAGE();
        CLOSE c; DEALLOCATE c;
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        RAISERROR(N'Error inesperado; no se borró nada: %s', 16, 1, @ultimoError);
        RETURN;
      END
      SET @ultimoError = ERROR_MESSAGE();
    END CATCH
    FETCH NEXT FROM c INTO @tabla;
  END
  CLOSE c; DEALLOCATE c;

  -- ¿Quedan filas por borrar?
  SET @sql = N'SELECT @n = 0';
  SELECT @sql += N' + (SELECT COUNT_BIG(*) FROM dbo.' + QUOTENAME(nombre) + N')'
    FROM #tablas WHERE tipo = 'borrar';
  SET @sql += N' + (SELECT COUNT_BIG(*) FROM dbo.Usuario WHERE idUsuario NOT IN (SELECT idUsuario FROM #admins))';
  EXEC sys.sp_executesql @sql, N'@n INT OUTPUT', @n = @pendientes OUTPUT;
END

IF @pendientes > 0
BEGIN
  ROLLBACK TRANSACTION;
  RAISERROR(N'No se pudo vaciar todo (quedaban %d filas). No se borró nada. Último error: %s',
            16, 1, @pendientes, @ultimoError);
  RETURN;
END

-- 3.3 Reiniciar la cadena de firmas de la bitácora (queda como recién creada)
UPDATE dbo.Bitacora_Cadena
   SET Ultimo_Hash = REPLICATE('0', 64), Total = 0, Ultimo_id = NULL, Actualizado = GETDATE()
 WHERE id = 1;

-- 3.4 Volver a prender todos los triggers
SET @sql = N'';
SELECT @sql += N'ENABLE TRIGGER ALL ON dbo.' + QUOTENAME(nombre) + N';' + CHAR(10)
  FROM #tablas WHERE tipo IN ('borrar', 'usuarios', 'cadena');
EXEC sys.sp_executesql @sql;

-- 3.5 Que los nuevos registros empiecen otra vez en 1
--     (solo tablas vacías que ya habían tenido filas; Usuario no se toca)
SET @sql = N'';
SELECT @sql += N'DBCC CHECKIDENT (''dbo.' + REPLACE(t.nombre, '''', '''''') + N''', RESEED, 0) WITH NO_INFOMSGS;' + CHAR(10)
  FROM #tablas t
  JOIN sys.identity_columns ic ON ic.object_id = t.objeto
 WHERE t.tipo = 'borrar' AND ic.last_value IS NOT NULL;
EXEC sys.sp_executesql @sql;

COMMIT TRANSACTION;

-- 3.6 Dejar constancia en la bitácora (registro sin firma, origen "Base de datos")
INSERT INTO dbo.Bitacora (Correo_Usuario, Accion, Modulo, Descripcion, Origen)
VALUES (LEFT(SUSER_SNAME(), 100), N'SISTEMA', N'Sistema',
        N'Se borraron los datos de prueba (sql/09). Se conservaron catálogos y administradores.', N'Base de datos');

-- ---------------------------------------------------------------------
-- 4. Verificación
-- ---------------------------------------------------------------------
SELECT t.name AS tabla,
       (SELECT SUM(p.row_count) FROM sys.dm_db_partition_stats p
         WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)) AS filas
  FROM sys.tables t
 WHERE t.is_ms_shipped = 0 AND SCHEMA_NAME(t.schema_id) = 'dbo' AND t.name <> 'sysdiagrams'
 ORDER BY t.name;

SELECT name AS trigger_apagado FROM sys.triggers WHERE is_disabled = 1;   -- debe salir vacío

SELECT N'Listo: datos de prueba borrados. Entra a la app con tu cuenta de administrador.' AS resultado;
GO

// Permisos por rol: qué módulos del panel abre cada uno y a dónde entra al iniciar sesión.
const test = require('node:test');
const assert = require('node:assert/strict');
const { funcionesDe, modulosPanel, puedeUsarModulo, destinoDe, esRolDelSistema } = require('../src/funciones');

const admin = { nivel: 'Administrador', rol: 'Administrador' };
const coordinador = { nivel: 'Usuario', rol: 'Coordinador de Árbitros' };
const arbitro = { nivel: 'Usuario', rol: 'Árbitro' };
const cliente = { nivel: 'Usuario', rol: 'Cliente' };
const limpieza = { nivel: 'Usuario', rol: 'Personal de limpieza' };
const otro = { nivel: 'Usuario', rol: 'Encargado de comunicación' };

test('Roles: funciones especiales por nombre (sin acentos ni mayúsculas)', () => {
  assert.deepEqual(funcionesDe('Coordinador de Árbitros'), ['coordinador']);
  assert.deepEqual(funcionesDe('coordinador de arbitros'), ['coordinador']);
  assert.deepEqual(funcionesDe('Árbitro'), ['arbitro']);
  assert.deepEqual(funcionesDe('Cliente'), ['cliente']);
  assert.deepEqual(funcionesDe('Personal de limpieza'), ['limpieza']);
  assert.deepEqual(funcionesDe('Encargado de comunicación'), []);
  assert.ok(esRolDelSistema('Coordinador de Árbitros'), 'no se puede renombrar porque el sistema lo reconoce por su nombre');
});

test('Roles: módulos del panel (el coordinador solo Torneos y Árbitros)', () => {
  assert.deepEqual(modulosPanel(admin), ['*']);
  assert.deepEqual(modulosPanel(coordinador).sort(), ['arbitros', 'torneos']);
  for (const u of [arbitro, cliente, limpieza, otro]) assert.deepEqual(modulosPanel(u), []);

  assert.ok(puedeUsarModulo(coordinador, 'torneos'));
  assert.ok(puedeUsarModulo(coordinador, 'arbitros'));
  assert.ok(puedeUsarModulo(coordinador, 'panel'));
  for (const m of ['pagos', 'reservas', 'usuarios', 'roles', 'bitacora', 'seguridad', 'dashboard', 'reportes', 'canchas']) {
    assert.ok(!puedeUsarModulo(coordinador, m), `el coordinador no debe abrir ${m}`);
  }
  assert.ok(puedeUsarModulo(admin, 'pagos'));
  assert.ok(!puedeUsarModulo(cliente, 'panel'));
  assert.ok(!puedeUsarModulo(null, 'torneos'));
});

test('Roles: a dónde entra cada uno al iniciar sesión', () => {
  assert.equal(destinoDe(admin), '/admin');
  assert.equal(destinoDe(coordinador), '/admin');
  for (const u of [arbitro, cliente, limpieza, otro]) assert.equal(destinoDe(u), '/perfil');
});

// =====================================================================
//  Funciones especiales de algunos roles
//  Los módulos reconocen estos roles por su nombre:
//    "Cliente"                 → responsable de equipos; en Mi perfil ve sus reservas,
//                                pagos, equipos y torneos
//    "Árbitro"                 → confirma o rechaza sus partidos y captura su resultado
//    "Personal de limpieza"    → tareas y reportes de condición de canchas
//    "Coordinador de Árbitros" → entra al panel solo con los módulos Árbitros y Torneos
//  El nombre se compara sin acentos ni mayúsculas ("Arbitro" = "Árbitro").
// =====================================================================

const sinAcentos = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const ROLES_DEL_SISTEMA = {
  cliente: 'Cliente',
  arbitro: 'Árbitro',
  'personal de limpieza': 'Personal de limpieza',
  'coordinador de arbitros': 'Coordinador de Árbitros'
};

/** Módulos del panel de administración que puede usar cada función (el Administrador, todos). */
const MODULOS_POR_FUNCION = { coordinador: ['torneos', 'arbitros'] };

/** ['arbitro'] | ['limpieza'] | ['cliente'] | ['coordinador'] | [] */
function funcionesDe(rol) {
  const r = sinAcentos(rol);
  const f = [];
  if (r === 'arbitro') f.push('arbitro');
  if (r === 'personal de limpieza') f.push('limpieza');
  if (r === 'cliente') f.push('cliente');
  if (r === 'coordinador de arbitros') f.push('coordinador');
  return f;
}

/** Módulos del panel que puede abrir el usuario: ['*'] = todos (Administrador); [] = ninguno. */
function modulosPanel(usuario) {
  if (!usuario) return [];
  if (usuario.nivel === 'Administrador') return ['*'];
  return [...new Set(funcionesDe(usuario.rol).flatMap((f) => MODULOS_POR_FUNCION[f] || []))];
}

/** ¿Puede usar ese módulo del panel? 'panel' = ¿puede entrar al panel (al menos un módulo)? */
function puedeUsarModulo(usuario, modulo) {
  const m = modulosPanel(usuario);
  if (m.includes('*')) return true;
  return modulo === 'panel' ? m.length > 0 : m.includes(modulo);
}

/** A dónde va el usuario al iniciar sesión. */
const destinoDe = (usuario) => (puedeUsarModulo(usuario, 'panel') ? '/admin' : '/perfil');

/** ¿El rol lo usa el sistema? (no se puede renombrar) */
const esRolDelSistema = (rol) => Object.prototype.hasOwnProperty.call(ROLES_DEL_SISTEMA, sinAcentos(rol)) || sinAcentos(rol) === 'administrador';

/** Condición SQL para los usuarios de un rol especial (r = alias de Rol). */
const SQL_ROL = {
  cliente: "r.Rol IN ('Cliente')",
  arbitro: "r.Rol IN ('Árbitro', 'Arbitro')",
  limpieza: "r.Rol IN ('Personal de limpieza')"
};

module.exports = { funcionesDe, esRolDelSistema, sinAcentos, ROLES_DEL_SISTEMA, SQL_ROL, modulosPanel, puedeUsarModulo, destinoDe };

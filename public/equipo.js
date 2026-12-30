// Tableros en equipo: cuentas, invitaciones y sincronización con el backend de Amplify.
// index.html lo inicia con las funciones del tablero que necesita (ver "equipo({" allí).
window.equipo = app => {
const { $, esc, I, idb, show, top, toast, render, snaps, dlg } = app;
const NUBE = window.VB_NUBE || {}, activo = !!(NUBE.url && NUBE.key);
const abierto = v => { try { if (v === undefined) return localStorage.getItem('vb-abierto'); v ? localStorage.setItem('vb-abierto', v) : localStorage.removeItem('vb-abierto') } catch { return null } };

// ---- Conexión y cuenta
let cli;
const nube = () => cli ??= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = 'amplify-backend.js'; s.onerror = () => { cli = null; s.remove(); no(Error('red')) };
  s.onload = () => ok(window.amplifygen3.createClient(NUBE.url, NUBE.key, { auth: { locale: 'es' } })); document.head.append(s);
});
const sesion = async () => { const { data, error } = await (await nube()).auth.getSession(); if (error) throw error; return data?.session || null };
const rpc = async (f, a) => { const { data, error } = await (await nube()).rpc(f, a); if (error) throw error; return data };
const TEXTO = {
  bad_invite: 'Esa invitación ya no es válida. Pide un enlace nuevo.', board_full: 'Ese tablero ya tiene 30 personas, el máximo.',
  too_many_boards: 'Llegaste al máximo de 30 tableros en equipo.', too_many_items: 'Este tablero llegó al máximo de 400 piezas.',
  too_many_images: 'Este tablero llegó al máximo de 150 fotos.', not_allowed: 'Solo quien creó el tablero puede hacer eso.',
  INVALID_EMAIL_OR_PASSWORD: 'El correo o la contraseña no coinciden.', PASSWORD_TOO_SHORT: 'La contraseña necesita al menos 8 caracteres.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Ese correo ya tiene cuenta. Entra con tu contraseña.', INVALID_EMAIL: 'Revisa el correo.',
  INVALID_TOKEN: 'El enlace para cambiar la contraseña ya no sirve. Pide otro.', over_request_rate_limit: 'Demasiados intentos. Espera un minuto.'
};
const motivo = e => TEXTO[e?.message] || TEXTO[e?.code] || (sinRed(e) ? 'No hay conexión con el servidor. Inténtalo otra vez.' : 'Algo falló. Inténtalo otra vez.');
const sinRed = e => !e?.status && !e?.code || e?.message === 'red';

// ---- Datos que llegan de otras personas: solo se aceptan formas conocidas
const num = (v, a, b, d) => typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : d, txt = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const limpia = (id, d) => {
  if (!d || !['photo', 'frase', 'palabra', 'meta'].includes(d.k)) return null;
  const i = { id, k: d.k, x: num(d.x, 0, 100, 50), y: num(d.y, 0, 100, 50), w: num(d.w, 10, 95, 38), r: num(d.r, -180, 180, 0), z: num(d.z, 0, 1e9, 0), text: txt(d.text, 200), area: app.areas[d.area] ? d.area : '' };
  if (/^#[0-9a-f]{3,8}$/i.test(d.color)) i.color = d.color;
  if (d.k === 'photo') { if (d.art) { if (!Object.hasOwn(app.pic, d.art)) return null; i.art = d.art } else { i.img = txt(d.img, 40); i.ar = num(d.ar, .5, 2, 1.25) } }
  if (d.k === 'meta') {
    if (/^\d{4}-\d\d-\d\d$/.test(d.date)) i.date = d.date;
    if (d.quien) i.quien = txt(d.quien, 80);
    if (d.done) i.done = true;
    i.steps = (Array.isArray(d.steps) ? d.steps : []).slice(0, 60).map(s => ({ t: txt(s?.t, 200), d: !!s?.d }));
  }
  return i;
};
const orden = v => Array.isArray(v) ? v.map(orden) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, orden(v[k])])) : v;
const igual = (a, b) => JSON.stringify(orden(a ?? null)) === JSON.stringify(orden(b ?? null));
// Lo que se guarda de una pieza, siempre con la misma forma
const dato = i => { const c = limpia(i.id, i); if (c) delete c.id; return c };

// ---- Tablero abierto
let T = null; // {id, rev, base:Map(id→{rev,data}), head:{title,theme}, people, owner, invite, subidas:Set, yo}
let ocupado = false, otra = false, reloj, ultima = Date.now(), avisoRed = false;
const cambios = () => {
  const st = app.st(), items = [], vistos = new Set(); let prev = -1;
  for (const i of st.items) {
    if (!(i.z > prev)) i.z = prev + 1; prev = i.z; vistos.add(i.id);
    const d = dato(i), b = T.base.get(i.id);
    if (d && !(b && igual(b.data, d))) items.push({ id: i.id, rev: b?.rev || 0, data: d });
  }
  for (const [id, b] of T.base) if (b.data && !vistos.has(id)) items.push({ id, rev: b.rev, data: null });
  const c = { items: items.slice(0, 400) };
  if (st.title.trim() && st.title !== T.head.title) c.title = st.title;
  if (st.theme !== T.head.theme) c.theme = st.theme;
  return c;
};
const pasos = (b = [], l = [], r = []) => {
  const nombres = x => x.map(s => s.t).join('\n'), lista = nombres(l) !== nombres(b) ? l : r, busca = (x, t) => x.find(s => s.t === t);
  return lista.map(({ t }) => { const B = busca(b, t), L = busca(l, t), R = busca(r, t); return { t, d: L && L.d !== !!B?.d ? L.d : (R ?? L).d } });
};
// Junta mi versión con la de otra persona: gana lo que cada quien cambió
const junta = (b, l, r) => {
  const o = {};
  for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) { const v = k === 'steps' ? pasos(b?.steps, l.steps, r.steps) : igual(l[k], b?.[k]) ? r[k] : l[k]; if (v !== undefined) o[k] = v }
  return o;
};
const poner = (i, d) => { for (const k in i) if (k !== 'id' && !(k in d)) delete i[k]; return Object.assign(i, structuredClone(d)) };
function aplicar(res, env) {
  const st = app.st(); let nuevo = false; const enSnaps = f => snaps().forEach(f);
  if (res.head) {
    const h = res.head;
    for (const k of ['title', 'theme']) {
      if (env[k] !== h[k] && T.head[k] !== h[k]) { if (st[k] === T.head[k]) st[k] = h[k]; enSnaps(s => s[k] = h[k]); nuevo = true }
      T.head[k] = h[k];
    }
    if (!igual(T.people, h.people)) nuevo = true;
    Object.assign(T, { people: h.people || [], owner: h.owner, invite: h.invite });
  }
  for (const r of res.items) {
    const c = r.data && limpia(r.id, r.data); if (c) delete c.id;
    const b = T.base.get(r.id), e = env.items?.find(x => x.id === r.id), l = st.items.find(i => i.id === r.id);
    T.base.set(r.id, { rev: r.rev, data: c });
    if (e && igual(e.data, c)) continue; // es mi propio cambio, ya guardado
    if (b && igual(b.data, c)) continue;
    nuevo = true;
    if (!c) { st.items = st.items.filter(i => i !== l); enSnaps(s => s.items = s.items.filter(i => i.id !== r.id)); continue }
    if (l) poner(l, junta(b?.data, dato(l), c)); else st.items.push({ id: r.id, ...structuredClone(c) });
    enSnaps(s => { const i = s.items.find(i => i.id === r.id); i ? poner(i, c) : s.items.push({ id: r.id, ...structuredClone(c) }) });
  }
  T.rev = res.rev;
  if (nuevo) st.items.sort((a, b) => (a.z ?? 1e9) - (b.z ?? 1e9) || (a.id < b.id ? -1 : 1));
  return nuevo;
}
const copia = () => T && idb('readwrite', s => s.put({ st: app.st(), yo: T.yo, rev: T.rev, base: [...T.base], head: T.head, people: T.people, owner: T.owner, invite: T.invite, subidas: [...T.subidas] }, 'eq-' + T.id)).catch(() => {});
async function fotos() {
  const st = app.st(), t = T; let hay = false;
  for (const i of [...st.items]) if (i.img && !st.imgs[i.img] && T === t) {
    try { const src = await rpc('get_image', { p_board: t.id, p_id: i.img }); if (src) { st.imgs[i.img] = src; t.subidas.add(i.img); hay = true; if (T === t) pinta() } } catch { break }
  }
  if (hay && T === t) copia();
}
const pinta = () => { const f = document.activeElement?.closest?.('#gl') && document.activeElement.id; render(); if (f) document.getElementById(f)?.focus({ preventScroll: true }) };
async function sincronizar() {
  if (!T) return; if (ocupado) { otra = true; return } if (app.arrastrando()) return;
  ocupado = true; const t = T; let falla = null, repite = false;
  try {
    const st = app.st();
    for (const i of st.items) if (i.img && st.imgs[i.img] && !t.subidas.has(i.img)) { await rpc('put_image', { p_board: t.id, p_id: i.img, p_src: st.imgs[i.img] }); t.subidas.add(i.img) }
    if (T !== t) return;
    const env = cambios(), hay = env.items.length || 'title' in env || 'theme' in env;
    const res = await rpc('sync_board', { p_board: t.id, p_since: t.rev, p_changes: hay ? env : null });
    if (T !== t) return;
    if (app.arrastrando()) { repite = true; return } // se pide otra vez al soltar la pieza
    const nuevo = aplicar(res, hay ? env : {}); if (nuevo) pinta(); if (nuevo || hay) copia();
    etiqueta(); fotos(); avisoRed = false;
    const queda = cambios(); repite = hay && !!(queda.items.length || 'title' in queda || 'theme' in queda);
  } catch (e) { falla = e } finally { ocupado = false }
  if (falla && T === t) {
    if (falla.message === 'no_member') { await cerrar(true); return toast('Ya no formas parte de ese tablero') }
    if (falla.code === '42501' || falla.status === 401) { if (!avisoRed) { avisoRed = true; pedirCuenta(async () => { dlg.close(); await sincronizar() }, 'Entra otra vez para seguir en el tablero en equipo.') } return }
    if (!avisoRed) { avisoRed = true; toast(sinRed(falla) ? 'Sin conexión. Tus cambios quedan en este dispositivo y se envían al volver.' : motivo(falla)) }
    return;
  }
  if (otra || repite) { otra = false; setTimeout(sincronizar, repite ? 400 : 0) }
}
// Consulta cada 4 s mientras alguien usa el tablero; tras 3 minutos sin uso se detiene para no gastar horas del plan
const latido = () => { clearInterval(reloj); reloj = T && setInterval(() => { if (!document.hidden && Date.now() - ultima < 18e4) sincronizar() }, 4000) };
const uso = () => { const dormido = Date.now() - ultima > 18e4; ultima = Date.now(); if (dormido) sincronizar() };
for (const e of ['pointerdown', 'keydown', 'pointermove']) addEventListener(e, uso, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { ultima = Date.now(); sincronizar() } });
addEventListener('online', () => sincronizar());

async function abrir(id) {
  await app.guardarYa(); if (T) await sincronizar(); const yo = (await sesion().catch(() => null))?.user;
  const c = await idb('readonly', s => s.get('eq-' + id)).catch(() => null), usa = c && (!yo || c.yo === yo.id);
  const t = usa ? { id, yo: c.yo, rev: c.rev, base: new Map(c.base), head: c.head, people: c.people, owner: c.owner, invite: c.invite, subidas: new Set(c.subidas) }
    : { id, yo: yo?.id, rev: 0, base: new Map(), head: { title: '', theme: 'machu' }, people: [], subidas: new Set() };
  let s = usa ? c.st : { v: 1, bgv: 2, title: '', theme: 'machu', items: [], imgs: {}, eq: id };
  if (!usa) { // la primera vez hace falta la versión del servidor antes de mostrarlo
    const res = await rpc('sync_board', { p_board: id, p_since: 0, p_changes: null });
    const antes = T; T = t; const st0 = app.st(); app.cambiar(s, false); try { aplicar(res, {}) } catch (e) { T = antes; app.cambiar(st0, false); throw e }
  }
  T = t; ultima = Date.now(); avisoRed = false; abierto(id); app.cambiar(s, true); etiqueta(); latido(); copia(); usa ? sincronizar() : fotos();
}
async function cerrar(borrar) {
  const id = T?.id; if (!borrar) { await app.guardarYa(); await sincronizar() }
  if (T?.id !== id) return;
  T = null; clearInterval(reloj); abierto(''); await app.personal(); etiqueta();
  if (borrar && id) idb('readwrite', s => s.delete('eq-' + id)).catch(() => {});
}

// ---- Ventanas
const gente = n => n === 1 ? '1 persona' : n + ' personas';
const etiqueta = () => document.querySelectorAll('[data-tableros]').forEach(b => b.innerHTML = I('gente') + `<span>${T ? `En equipo, ${gente(T.people.length || 1)}` : 'Solo para mí'}</span>`);
const enlace = () => `${location.origin}${location.pathname}#unirse=${T.invite}`;
const ventana = (h, on = {}) => { show(`<div class="in">${h}</div>`); dlg.querySelectorAll('[data-eq]').forEach(b => b.onclick = async () => { b.disabled = true; try { await on[b.dataset.eq](b.dataset.v, b) } catch (e) { toast(motivo(e)) } finally { b.disabled = false } }) };
// Un formulario propio: el tablero solo maneja el suyo (#fm)
const formulario = (h, enviar) => { show(`<form data-eqf>${h}<p class="err" role="alert" hidden></p></form>`); const f = dlg.querySelector('form'), er = f.querySelector('.err');
  f.addEventListener('submit', async e => { e.preventDefault(); e.stopPropagation(); const b = f.querySelector('.go'); b.disabled = true; er.hidden = true;
    try { await enviar(Object.fromEntries(new FormData(f)), f) } catch (x) { er.textContent = motivo(x); er.hidden = false } finally { b.disabled = false } }); return f };
const nombreMio = s => s.user.name || s.user.email.split('@')[0];

function pedirCuenta(sigue, aviso, modo = 'crear') {
  const crear = modo === 'crear';
  const f = formulario(`${top(crear ? 'Crea tu cuenta' : 'Entra a tu cuenta')}<p class="nota">${esc(aviso || 'La necesitas para que el equipo vea quién participa y para abrir el tablero desde cualquier dispositivo.')}</p>
  ${crear ? '<label class="f">Tu nombre<input name="name" maxlength="40" required autocomplete="name"></label>' : ''}
  <label class="f">Correo<input name="email" type="email" required autocomplete="email"></label>
  <label class="f">Contraseña${crear ? ' (8 caracteres o más)' : ''}<input name="password" type="password" required ${crear ? 'minlength="8"' : ''} maxlength="128" autocomplete="${crear ? 'new' : 'current'}-password"></label>
  <button class="go">${crear ? 'Crear cuenta' : 'Entrar'}</button>
  <button type="button" class="txt" data-otro>${crear ? 'Ya tengo cuenta' : 'Crear una cuenta nueva'}</button>${crear ? '' : '<button type="button" class="txt" data-olvido>Olvidé mi contraseña</button>'}`,
  async d => {
    const a = (await nube()).auth, { error } = crear ? await a.signUp.email({ email: d.email, password: d.password, name: d.name.trim() || d.email.split('@')[0] }) : await a.signIn.email({ email: d.email, password: d.password });
    if (error) throw error; avisoRed = false; await sigue();
  });
  f.querySelector('[data-otro]').onclick = () => pedirCuenta(sigue, aviso, crear ? 'entrar' : 'crear');
  if (!crear) f.querySelector('[data-olvido]').onclick = () => formulario(`${top('Cambiar contraseña')}<p class="nota">Te enviaremos un enlace para elegir una contraseña nueva.</p><label class="f">Correo<input name="email" type="email" required autocomplete="email" value="${esc(f.elements.email.value)}"></label><button class="go">Enviar enlace</button>`, async d => {
    const { error } = await (await nube()).auth.requestPasswordReset({ email: d.email, redirectTo: `${location.origin}${location.pathname}?clave=1` }); if (error) throw error;
    show(`<div class="in">${top('Revisa tu correo')}<p class="nota">Si ${esc(d.email)} tiene cuenta, el enlace llegará en unos minutos. Mira también en no deseados.</p></div>`) });
}
const conCuenta = async (f, aviso, modo) => { if (await sesion()) return f(); pedirCuenta(f, aviso, modo) };

const nuevoEquipo = () => conCuenta(async () => {
  const h = new Date(), y = h.getFullYear() + (h.getMonth() > 8 ? 1 : 0);
  formulario(`${top('Tablero en equipo')}<label class="f">Nombre del tablero<input name="title" maxlength="40" required value="Nuestra visión ${y}" autocomplete="off"></label><p class="nota">Después recibirás un enlace para invitar a las demás personas.</p><button class="go">Crear tablero</button>`, async d => {
    const id = await rpc('create_board', { p_title: d.title.trim() || 'Nuestra visión', p_name: nombreMio(await sesion()) }); await abrir(id); await panel() });
});
const NOTA_NO = '<p class="nota">Los tableros en equipo todavía no están activados en este sitio. Por ahora puedes usar el tuyo.</p>';
const elegir = () => ventana(`${top('¿Para quién es el tablero?')}<div class="kinds">
  <button data-eq="solo"><span class="ic" style="--v:#fff3a6">${I('uno')}</span><span><b>Solo para mí</b><small>Se guarda en este dispositivo, sin cuenta</small></span></button>
  <button data-eq="equipo" ${activo ? '' : 'aria-disabled="true"'}><span class="ic" style="--v:#c5ecdf">${I('gente')}</span><span><b>En equipo</b><small>Pareja, familia, amistades o trabajo. Cada persona participa desde su dispositivo</small></span></button></div>${activo ? '' : NOTA_NO}`,
  { solo: async () => { if (T) await cerrar(); dlg.close(); if (app.st().demo) app.vaciar() }, equipo: () => activo && nuevoEquipo() });

async function panel() {
  if (!activo) return elegir();
  let lista = null, s = null, fallo = '';
  const dibuja = () => {
    const mio = T && T.owner === T.yo;
    ventana(`${top('Tableros')}${T ? `<div class="eq"><b>${esc(app.st().title)}</b>
      <ul class="gente">${T.people.map(p => `<li><span class="av" style="--v:${color(p.id)}">${esc([...p.name][0]?.toUpperCase())}</span><span>${esc(p.name)}${p.id === T.yo ? ' (tú)' : ''}${p.id === T.owner ? '<small>Creó el tablero</small>' : ''}</span>${mio && p.id !== T.yo ? `<button data-eq="quitar" data-v="${esc(p.id)}" aria-label="Quitar a ${esc(p.name)}">${I('x')}</button>` : ''}</li>`).join('')}</ul>
      <button class="go" data-eq="invitar">Invitar personas</button>
      <button class="txt" data-eq="${mio ? 'borrar' : 'salir'}">${mio ? 'Eliminar este tablero' : 'Salir de este tablero'}</button></div>` : ''}
    <div class="kinds"><button data-eq="solo" ${T ? '' : 'aria-current="true"'}><span class="ic" style="--v:#fff3a6">${I('uno')}</span><span><b>Mi tablero</b><small>Solo para mí, en este dispositivo</small></span></button>
    ${(lista || []).filter(b => b.id !== T?.id).map(b => `<button data-eq="ir" data-v="${esc(b.id)}"><span class="ic" style="--v:#c5ecdf">${I('gente')}</span><span><b>${esc(b.title)}</b><small>En equipo, ${gente(b.people)}</small></span></button>`).join('')}</div>
    ${fallo ? `<p class="nota">${esc(fallo)}</p>` : lista || !s ? '' : '<p class="nota">Buscando tus tableros en equipo…</p>'}
    <button class="yes" data-eq="nuevo">Crear otro tablero</button>
    <button class="txt" data-eq="${s ? 'fuera' : 'entrar'}">${s ? `Cerrar sesión de ${esc(s.user.email)}` : 'Entrar a mi cuenta'}</button>`, {
      invitar, nuevo: elegir, solo: async () => { if (T) await cerrar(); dlg.close() }, ir: async v => { await abrir(v); dlg.close() },
      entrar: () => pedirCuenta(panel, 'Entra para ver tus tableros en equipo.', 'entrar'),
      fuera: async () => { if (T) await cerrar(); const { error } = await (await nube()).auth.signOut(); if (error) throw error;
        const ks = await idb('readonly', x => x.getAllKeys()).catch(() => []); for (const k of ks) if (String(k).startsWith('eq-')) await idb('readwrite', x => x.delete(k)); dlg.close(); toast('Cerraste tu sesión') },
      quitar: v => seguro(`¿Quitar a ${T.people.find(p => p.id === v)?.name}?`, 'Dejará de ver el tablero. El enlace de invitación también cambiará.', 'Quitar', async () => { await rpc('remove_member', { p_board: T.id, p_user: v }); await sincronizar(); await panel() }),
      salir: () => seguro('¿Salir de este tablero?', 'Las piezas que agregaste se quedan. Para volver necesitarás el enlace.', 'Salir', async () => { await app.guardarYa(); await sincronizar(); await rpc('remove_member', { p_board: T.id, p_user: T.yo }); await cerrar(true); dlg.close(); toast('Saliste del tablero') }),
      borrar: () => seguro('¿Eliminar este tablero?', 'Se borra para todas las personas y no se puede recuperar.', 'Eliminar para siempre', async () => { await rpc('delete_board', { p_board: T.id }); await cerrar(true); dlg.close(); toast('Tablero eliminado') })
    });
  };
  dibuja(); const marca = dlg.firstChild, vigente = () => dlg.open && dlg.firstChild === marca;
  try { s = await sesion(); if (s) lista = await rpc('my_boards') } catch (e) { fallo = motivo(e) }
  if (vigente()) dibuja();
}
const seguro = (t, d, b, f) => ventana(`${top(esc(t))}<p class="nota">${esc(d)}</p><button class="go" data-eq="si">${b}</button><button class="txt" data-eq="no">Cancelar</button>`, { si: f, no: panel });
const color = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return ['#ffc4d9', '#c5ecdf', '#fff3a6', '#dccbfa', '#ffd2b5', '#bfe6f2'][h % 6] };
const invitar = () => { const u = enlace(), puede = !!navigator.share;
  ventana(`${top('Invitar personas')}<p class="nota">Quien abra este enlace podrá unirse, ver y editar el tablero. Compártelo solo con tu equipo.</p><label class="f">Enlace<input readonly value="${esc(u)}" id="enl"></label>${puede ? '<button class="go" data-eq="mandar">Compartir enlace</button>' : ''}<button class="${puede ? 'yes' : 'go'}" data-eq="copiar">Copiar enlace</button>`, {
    mandar: () => navigator.share({ title: app.st().title, text: `Te invito a nuestro tablero de visión "${app.st().title}"`, url: u }).catch(() => {}),
    copiar: async (_, b) => { try { await navigator.clipboard.writeText(u) } catch { $('#enl').select(); document.execCommand('copy') } b.textContent = 'Enlace copiado' } }) };

async function unirse(codigo) {
  if (!activo) return ventana(top('Tableros en equipo') + NOTA_NO);
  await conCuenta(async () => { const id = await rpc('join_board', { p_invite: codigo, p_name: nombreMio(await sesion()) }); await abrir(id); dlg.close(); toast('Ya estás en el tablero del equipo') }, 'Te invitaron a un tablero en equipo. Crea tu cuenta para unirte.');
}
const claveNueva = token => formulario(`${top('Contraseña nueva')}<label class="f">Contraseña (8 caracteres o más)<input name="password" type="password" minlength="8" maxlength="128" required autocomplete="new-password"></label><button class="go">Guardar contraseña</button>`, async d => {
  const { error } = await (await nube()).auth.resetPassword({ token, newPassword: d.password }); if (error) throw error; pedirCuenta(panel, 'Listo. Entra con tu contraseña nueva.', 'entrar') });

document.addEventListener('click', e => { if (e.target.closest('[data-tableros]')) panel() });
const enlaceInvitacion = async () => {
  const m = location.hash.match(/^#unirse=([0-9a-f]{32})$/); if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  try { await unirse(m[1]) } catch (e) { toast(motivo(e)) } return true };
addEventListener('hashchange', enlaceInvitacion);
etiqueta();
return {
  activo, elegir,
  // Lo llama write() cuando el tablero abierto es de equipo
  guardar: async () => { await copia(); sincronizar() },
  personas: () => T?.people || [], persona: id => T?.people.find(p => p.id === id)?.name || '',
  iniciar: async () => {
    const q = new URLSearchParams(location.search), id = abierto();
    if (id && activo) try { await abrir(id) } catch (e) { if (e.message === 'no_member') abierto(''); else toast(motivo(e)) }
    if (q.has('clave')) { history.replaceState(null, '', location.pathname); if (activo && q.get('token')) claveNueva(q.get('token')); return }
    await enlaceInvitacion();
  }
};
};

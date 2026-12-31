export const $ = (selector, root = document) => root.querySelector(selector);
export const main = $('main');
export const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const paths = {
  arrow: 'M5 19 19 5M5 5h14v14',
  close: 'M6 6l12 12M6 18 18 6',
  right: 'm9 6 6 6-6 6',
  left: 'm15 6-6 6 6 6',
  down: 'm6 9 6 6 6-6',
  search: 'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Zm-2 6 5 5',
  exit: 'M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5',
  mail: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm-2 2 10 7L22 6',
  history: 'M3 4v6h6M3.5 10a9 9 0 1 1 1 7M12 7v5l3 2',
  more: 'M12 5h.01M12 12h.01M12 19h.01',
  check: 'm5 12 4 4 10-10',
  filter: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5v4h4V5zM13 15v4h4v-4z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  paperclip: 'M20 11 11 20A6 6 0 0 1 3 12L13 2a4 4 0 0 1 6 6L9 18a2 2 0 0 1-3-3l9-9',
  eye: 'M2 12Q12 -3 22 12 12 27 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  cancel: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM6 6l12 12',
};
export const icon = (name) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="${name === 'more' ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
export let csrf = '';
export function setToken(value) {
  csrf = value;
}
export async function api(path, body) {
  const options = { cache: 'no-store' };
  if (body) {
    options.method = 'POST';
    options.headers = { 'X-CSRF-Token': csrf };
    if (body instanceof FormData) options.body = body;
    else {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
  }
  const response = await fetch(path, options);
  if (response.status === 401) location.replace('/admin');
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'No se pudo completar la operación.');
  return result;
}
export function feedback(text, node = $('.feedback')) {
  node.textContent = text;
  node.hidden = !text;
  if (text) node.scrollIntoView({ block: 'nearest' });
}
export function onSubmit(form, action) {
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = $('[type=submit]', form);
    if (button.disabled) return;
    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    try {
      await action(new FormData(form));
    } catch (error) {
      feedback(error.message, $('.feedback', form) || $('.feedback'));
    } finally {
      button.disabled = false;
      form.removeAttribute('aria-busy');
    }
  };
}
const options = (values) =>
  '<option value="">Seleccionar</option>' +
  values.map((val) => `<option>${escape(val)}</option>`).join('');
function register({ countries, levels, professions }) {
  main.className = 'registration';
  document.title = 'Registro de postulantes | Spirit – by rama';
  const list = countries
    .map((c) => `<option value="${escape(c.name)}" data-prefix="${escape(c.prefix)}"></option>`)
    .join('');
  main.innerHTML = `<h1>Registro de postulantes</h1><p>Completá tus datos para participar en futuras búsquedas laborales.</p>
 <form class="paper" id="register">
 <h2>Datos personales</h2><div class="fields">
 <label>Apellido y nombre<input name="name" maxlength="150" autocomplete="name" required></label>
 <label>Correo electrónico<input type="email" name="email" maxlength="254" autocomplete="email" required></label>
 <label>Nacionalidad<input name="nationality" list="countries" autocomplete="off" placeholder="Escribí o elegí un país" required></label>
 <label>País de residencia<input name="residence" list="countries" autocomplete="off" placeholder="Escribí o elegí un país" required></label>
 <label>WhatsApp<span class="phone"><span id="prefix">—</span><input name="whatsapp" type="tel" maxlength="24" inputmode="tel" placeholder="Sin código de país" required></span></label>
 <fieldset><legend>¿Tenés pasaporte de la Unión Europea?</legend><div class="radios"><label><input type="radio" name="passport" value="Sí" required>Sí</label><label><input type="radio" name="passport" value="No" required>No</label></div></fieldset>
 </div><datalist id="countries">${list}</datalist>
 <h2>Perfil profesional</h2>
 <div class="fields"><label>Profesión<select name="profession" required>${options(professions)}</select></label>
 <label>Nivel de alemán<select name="german" required>${options(levels)}</select></label>
 <label class="wide">Título obtenido <span class="muted">(opcional)</span><input name="title" maxlength="180"></label></div>
 <h2>Documentación</h2>
 <div class="fields"><label>Currículum (CV)<span class="upload"><input name="cv" type="file" required accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"><span>Elegir archivo</span><span class="chosen">Sin archivo</span></span></label>
 <label>Título <span class="muted">(opcional)</span><span class="upload"><input name="degree" type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"><span>Elegir archivo</span><span class="chosen">Sin archivo</span></span></label></div>
 <p class="muted">PDF, Word, JPG o PNG. Hasta 8 MB por archivo.</p>
 <label class="consent"><input required type="checkbox" name="consent" value="yes">Acepto que Spirit International Solutions almacene y utilice mis datos y documentos para la gestión de oportunidades laborales, incluida su remisión al equipo responsable. Puedo cancelar mi registro.</label>
 <div class="feedback" role="alert" hidden></div><button type="submit">Registrarse ${icon('right')}</button></form>`;
  const form = $('#register');
  form.querySelectorAll('.upload input').forEach((input) => {
    input.onchange = () => {
      $('.chosen', input.parentElement).textContent = input.files[0]?.name || 'Sin archivo';
    };
  });
  const prefix = () =>
    ($('#prefix').textContent =
      countries.find((c) => c.name === form.elements.residence.value)?.prefix || '—');
  form.elements.residence.oninput = prefix;
  form.elements.residence.onchange = prefix;
  prefix();
  onSubmit(form, async (body) => {
    const { state, link } = await api('/register', body);
    const text =
      state === 'sent'
        ? 'Te enviamos un correo de bienvenida.'
        : state === 'demo'
          ? 'El correo de bienvenida se guardó localmente en modo de prueba.'
          : 'Tu registro se guardó, pero no se pudo enviar el correo. Contactá al administrador.';
    main.innerHTML = `<section class="paper"><h1>¡Registro realizado!</h1><p>${text}</p><div class="tools"><a class="button" href="/registro">Volver al inicio</a><a href="${escape(link)}">Cancelar registro</a></div></section>`;
    window.scrollTo(0, 0);
  });
}
async function cancel() {
  main.className = 'compact';
  const token = new URLSearchParams(location.search).get('token');
  if (!token || !(await api('/registration/status?token=' + encodeURIComponent(token))).active) {
    main.innerHTML =
      '<section class="paper"><h1>Registro no disponible</h1><p>El registro no existe o ya fue cancelado.</p><a href="/">Volver al inicio</a></section>';
    return;
  }
  main.innerHTML = `<form class="paper"><h1>Cancelar registro</h1><p>Al confirmar se eliminarán tu registro y tus archivos de la base activa. Esta acción es definitiva.</p><div role="alert" class="feedback" hidden></div><div class="tools"><a class="button outline" href="/">Volver</a><button type="submit" class="danger">Confirmar cancelación</button></div></form>`;
  onSubmit($('form'), async () => {
    await api('/cancel', { token });
    main.innerHTML =
      '<section class="paper"><h1>Registro cancelado</h1><p>Tu registro ya no está en la base activa.</p><a href="/">Volver al inicio</a></section>';
  });
}
async function start() {
  const config = await api('/options');
  const web = $('#web');
  web.insertAdjacentHTML('beforeend', icon('arrow'));
  if (config.web) web.href = config.web;
  else {
    web.setAttribute('aria-disabled', 'true');
    web.title = 'Enlace a la web de Spirit pendiente de configuración';
  }
  if (location.pathname === '/admin') {
    const { admin } = await import('./admin.js');
    await admin(config);
  } else if (location.pathname === '/cancel') await cancel();
  else register(config);
}
start().catch((error) => {
  main.textContent = error.message;
});

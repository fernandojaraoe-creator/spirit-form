import { $, main, escape as esc, icon, api, feedback, onSubmit, setToken } from './app.js';
const dialog = $('dialog');
const selected = new Map();
let session,
  rows = [],
  filters = new URLSearchParams(),
  page = 1,
  request = 0;
const historyView = new URLSearchParams(location.search).get('view') === 'sent';
const alertBox = '<div role="alert" class="feedback" hidden></div>';
const key = (r) => ({ id: r.id, ref: r.ref });
const query = (r) => new URLSearchParams(key(r));
const date = (value) =>
  new Date(value).toLocaleString('es-AR', { timeZone: 'UTC', dateStyle: 'short', timeStyle: 'short' });
const status = () =>
  session.smtp ? 'Envío por SMTP' : 'Modo de prueba · Los correos se guardan en data/outbox.';
function modal(title, body, action) {
  dialog.innerHTML = `<form><div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="plain square" aria-label="Cerrar">${icon('close')}</button></div>${body}${alertBox}</form>`;
  if (!dialog.open) dialog.showModal();
  $('button[aria-label=Cerrar]', dialog).onclick = () => dialog.close();
  $('[data-back]', dialog)?.addEventListener('click', () => dialog.close());
  if (action)
    onSubmit($('form', dialog), async (data) => {
      const buttons = dialog.querySelectorAll('button[type=button]');
      buttons.forEach((button) => (button.disabled = true));
      try {
        await action(data);
      } finally {
        buttons.forEach((button) => (button.disabled = false));
      }
    });
}
dialog.oncancel = (e) => {
  if ($('[aria-busy]', dialog)) e.preventDefault();
};
dialog.onclick = (e) => {
  if (e.target === dialog && !$('[aria-busy]', dialog)) dialog.close();
};
const back = '<button type="button" class="outline" data-back>Volver</button>';
function login() {
  main.className = 'compact';
  main.innerHTML = `<form class="paper"><h1>Acceso administrativo</h1><input type="hidden" name="username" autocomplete="username" value="Administrador"><label>Contraseña<input type="password" name="password" maxlength="256" required autocomplete="current-password"></label>${alertBox}<button type="submit">Ingresar ${icon('right')}</button></form>`;
  onSubmit($('form'), async (data) => {
    await api('/login', Object.fromEntries(data));
    location.replace('/admin');
  });
}
function multi(name, title, values, all = 'Todos') {
  return `<div class="multi"><span id="label-${name}">${title}</span>
 <details><summary aria-labelledby="label-${name} current-${name}"><span id="current-${name}" data-all="${all}">${all}</span>${icon('down')}</summary>
 <div class="popup">${values.length > 10 ? `<input class="find" type="search" placeholder="Buscar…" aria-label="Buscar en ${title}">` : ''}
 <div class="choices">${values.map((v) => `<label><input type="checkbox" name="${name}" value="${esc(v)}">${esc(v)}</label>`).join('')}</div>
 <button type="button" class="plain reset">Limpiar selección</button></div></details></div>`;
}
function filterForm(cfg) {
  return `<button id="toggle" class="outline" aria-expanded="false" aria-controls="filters">${icon('filter')} Filtros</button>
 <form id="filters">
 <label>Apellido y nombre<input type="search" name="name" maxlength="150" placeholder="Buscar por nombre"></label>
 ${multi('profession', 'Profesión', cfg.professions, 'Todas')}
 ${multi('german', 'Nivel de alemán', cfg.levels)}
 ${multi(
   'residence',
   'País de residencia',
   cfg.countries.map((c) => c.name),
 )}
 <fieldset><legend>Pasaporte UE</legend><div class="radios">${['Todos', 'Sí', 'No'].map((v, i) => `<label><input type="radio" name="passport" value="${i ? v : ''}" ${i ? '' : 'checked'}>${v}</label>`).join('')}</div></fieldset>
 <div class="filter-buttons"><button type="submit">${icon('search')}Buscar</button><button class="plain" id="clear-filters" type="button">Limpiar</button></div></form>`;
}
function summary(details) {
  const output = $('summary span', details);
  const list = Array.from(details.querySelectorAll('input:checked'), (el) => el.value);
  output.textContent = list.length > 1 ? list.length + ' opciones' : list[0] || output.dataset.all;
  output.title = list.join(', ');
  details.classList.toggle('active', !!list.length);
}
function closeMenus(except) {
  document.querySelectorAll('details[open]').forEach((d) => {
    if (d !== except) d.open = false;
  });
}
document.addEventListener('click', (event) => closeMenus(event.target.closest('details')));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !dialog.open) {
    $('details[open] summary')?.focus();
    closeMenus();
  }
});
document.addEventListener(
  'toggle',
  (event) => {
    const el = event.target;
    if (el.tagName !== 'DETAILS' || !el.open) return;
    closeMenus(el);
    const menu = $('.menu', el);
    if (menu) menu.classList.toggle('up', el.getBoundingClientRect().bottom + 125 > innerHeight);
  },
  true,
);
function bindFilters() {
  const form = $('#filters');
  const toggle = $('#toggle');
  toggle.onclick = () => toggle.setAttribute('aria-expanded', form.classList.toggle('expanded'));
  form.querySelectorAll('details').forEach((d) => {
    const search = $('.find', d);
    function clearSearch() {
      if (search) search.value = '';
      d.querySelectorAll('label').forEach((label) => (label.hidden = false));
    }
    d.ontoggle = () => {
      if (!d.open) clearSearch();
    };
    d.onchange = () => summary(d);
    $('.reset', d).onclick = () => {
      d.querySelectorAll('input:checked').forEach((i) => (i.checked = false));
      clearSearch();
      summary(d);
    };
    if (search) {
      search.oninput = () =>
        d
          .querySelectorAll('label')
          .forEach(
            (label) =>
              (label.hidden = !label.textContent
                .toLowerCase()
                .includes(search.value.trim().toLowerCase())),
          );
      search.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          d.open = false;
        }
      };
    }
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    closeMenus();
    if (form.classList.contains('expanded')) toggle.click();
    filters = new URLSearchParams(new FormData(form));
    if (!filters.get('passport')) filters.delete('passport');
    if (!filters.get('name')?.trim()) filters.delete('name');
    selected.clear();
    load(1);
  };
  $('#clear-filters').onclick = () => {
    resetFilters();
    form.requestSubmit();
  };
}
function documents(r, full = false) {
  return ['cv', 'degree']
    .filter((k) => r[k + '_name'])
    .map((k) => {
      const label = k === 'cv' ? 'CV' : 'Título';
      const file = r[k + '_name'];
      return `<a class="file" href="/attachment?${query(r)}&amp;kind=${k}" download title="${esc(file)}" aria-label="Descargar ${label} de ${esc(r.name)}">${icon(full ? 'download' : 'paperclip')}${full ? esc(file) : label}</a>`;
    })
    .join('');
}
function candidate(r, i) {
  const initials = r.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0])
    .join('')
    .toUpperCase();
  const hue = Array.from(r.name).reduce((sum, c) => sum + c.charCodeAt(0), 0) % 5;
  return `<tr data-index="${i}">
 <td class="select"><input type="checkbox" data-row="${i}" aria-label="Seleccionar a ${esc(r.name)}"></td>
 <td class="name"><button class="person" data-view="${i}"><span aria-hidden="true" class="avatar color-${hue}">${esc(initials)}</span><span>${esc(r.name)}</span></button></td>
 <td class="job">${esc(r.profession)}</td>
 <td data-label="Nivel de alemán"><span class="level level-${esc(r.german[0])}">${esc(r.german)}</span></td>
 <td data-label="Título">${esc(r.title) || '<span class="muted">—</span>'}</td>
 <td data-label="Pasaporte UE"><span class="passport">${r.passport === 'Sí' ? icon('check') : ''}${esc(r.passport)}</span></td>
 <td data-label="Adjuntos"><div class="files">${documents(r)}</div></td>
 <td class="actions"><details><summary aria-label="Acciones de ${esc(r.name)}">${icon('more')}</summary><div class="menu">
 <button data-view="${i}">${icon('eye')}Ver detalles</button>
 <button class="red" data-delete="${i}">${icon('cancel')}Cancelar registro</button></div></details></td></tr>`;
}
function table() {
  return `<table class="people"><thead><tr><th class="select"><input type="checkbox" id="all" aria-label="Seleccionar página"><span>Seleccionar página</span></th>
 <th>Apellido y nombre</th><th>Profesión</th><th>Nivel de alemán</th><th>Título</th><th>Pasaporte UE</th><th>Adjuntos</th><th class="actions">Acciones</th></tr></thead>
 <tbody>${rows.map(candidate).join('')}</tbody></table>`;
}
function sync() {
  let count = 0;
  document.querySelectorAll('[data-row]').forEach((box) => {
    box.checked = selected.has(rows[box.dataset.row].ref);
    if (box.checked) count++;
  });
  if ($('#all')) {
    $('#all').checked = count === rows.length;
    $('#all').indeterminate = count > 0 && count < rows.length;
  }
  $('#send').disabled = !selected.size;
  $('#send span').textContent = selected.size ? 'Enviar (' + selected.size + ')' : 'Enviar por correo';
  $('#clear-selection').hidden = !selected.size;
}
function select(r, checked) {
  if (checked) selected.set(r.ref, r);
  else selected.delete(r.ref);
}
function bindRows() {
  if ($('#all'))
    $('#all').onchange = (e) => {
      rows.forEach((r) => select(r, e.target.checked));
      sync();
    };
  document.querySelectorAll('[data-row]').forEach(
    (el) =>
      (el.onchange = () => {
        select(rows[el.dataset.row], el.checked);
        sync();
      }),
  );
  document
    .querySelectorAll('[data-view]')
    .forEach((el) => (el.onclick = () => detail(rows[el.dataset.view])));
  document
    .querySelectorAll('[data-delete]')
    .forEach((el) => (el.onclick = () => confirmDelete(rows[el.dataset.delete])));
  sync();
}
async function detail(r) {
  closeMenus();
  try {
    const data = await api('/admin/detail?' + query(r));
    const fields = Object.entries(session.labels)
      .filter(([k]) => k !== 'name')
      .map(
        ([k, label]) =>
          `<div><dt>${esc(label)}</dt><dd>${esc(k === 'created' ? date(data[k]) : data[k]) || '—'}</dd></div>`,
      )
      .join('');
    modal(
      r.name,
      `<dl>${fields}</dl><h3>Adjuntos</h3><div class="documents">${documents({ ...data, ...key(r) }, true)}</div><div class="buttons"><button type="button" id="send-one">${icon('mail')}Enviar por correo electrónico</button></div>`,
    );
    $('#send-one').onclick = () => send([r]);
  } catch (e) {
    feedback(e.message);
  }
}
function confirmDelete(r) {
  closeMenus();
  modal(
    '¿Cancelar registro?',
    `<p>Se eliminarán los datos y adjuntos de <strong>${esc(r.name)}</strong>. Esta acción es definitiva.</p><div class="buttons">${back}<button type="submit" class="danger">Sí, cancelar registro</button></div>`,
    async () => {
      await api('/admin/delete', { ...key(r), confirm: 'yes' });
      dialog.close();
      selected.delete(r.ref);
      await load(page, 'Registro cancelado.');
    },
  );
}
function send(list) {
  modal(
    'Enviar por correo electrónico',
    `<p>${list.length === 1 ? esc(list[0].name) : list.length + ' candidatos seleccionados'}</p>
 <label>Destinatarios<input type="text" name="recipients" autocomplete="off" required maxlength="500" value="${esc(session.defaultTo)}"></label>
 <p class="muted">Separá las direcciones con comas. Se genera un correo por candidato con sus adjuntos.</p>
 <p class="mode">${status()}</p><div class="buttons">${back}<button type="submit">${icon('mail')}${session.smtp ? 'Enviar' : 'Generar correos'}</button></div>`,
    async (data) => {
      const result = await api('/admin/send', {
        items: list.map(key),
        recipients: data.get('recipients'),
      });
      dialog.close();
      if ($('#filters').classList.contains('expanded')) $('#toggle').click();
      resetFilters();
      selected.clear();
      filters = new URLSearchParams();
      await load(
        1,
        `${session.smtp ? 'Correos enviados' : 'Correos guardados en data/outbox'}: ${result.ok}.${result.failed ? ' No procesados: ' + result.failed + '.' : ''}`,
      );
    },
  );
}
function resetFilters() {
  const form = $('#filters');
  form.reset();
  form.querySelectorAll('details').forEach(summary);
}
function historyTable() {
  return `<table class="history"><thead><tr><th>Apellido y nombre</th><th>Profesión</th><th>Fecha (UTC)</th><th>Destinatarios</th><th>Estado</th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${esc(r.name ?? 'Registro cancelado o no vinculado')}</b></td><td>${esc(r.profession)}</td><td data-label="Fecha (UTC)">${date(r.sent_at)}</td><td data-label="Destinatarios">${esc(r.sent_to)}</td><td data-label="Estado">${esc(r.mode)}</td></tr>`).join('')}</tbody></table>`;
}
function clearHistory() {
  modal(
    '¿Vaciar historial de envíos?',
    `<p>Se eliminará todo el historial. Los registros, documentos y correos guardados se conservarán. Esta acción es definitiva.</p><div class="buttons">${back}<button type="submit" class="danger">Sí, vaciar envíos</button></div>`,
    async () => {
      const { removed } = await api('/admin/history/clear', { confirm: 'yes' });
      dialog.close();
      await load(1, 'Envíos eliminados del historial: ' + removed + '.');
    },
  );
}
function pager(data) {
  const buttons = [];
  const add = (n, text, label, disabled = false) =>
    buttons.push(
      `<button class="plain square" data-page="${n}" aria-label="${label}" ${disabled ? 'disabled' : ''} ${n === page ? 'aria-current="page"' : ''}>${text}</button>`,
    );
  add(page - 1, icon('left'), 'Página anterior', page === 1);
  let previous = 0;
  for (const n of [...new Set([1, page - 1, page, page + 1, data.pages])].sort((a, b) => a - b)) {
    if (n < 1 || n > data.pages) continue;
    if (previous + 1 < n) buttons.push('<span>…</span>');
    add(n, n, 'Página ' + n);
    previous = n;
  }
  add(page + 1, icon('right'), 'Página siguiente', page === data.pages);
  return `<nav class="pagination" aria-label="Páginas"><span>${data.offset + 1}–${data.offset + rows.length} de ${data.total}</span><div>${buttons.join('')}</div></nav>`;
}
async function load(next, message = '') {
  const id = ++request;
  const q = new URLSearchParams(filters);
  q.set('page', next);
  try {
    const data = await api((historyView ? '/admin/history?' : '/admin/list?') + q);
    if (id !== request) return;
    rows = data.rows;
    page = data.page;
    $('#count').textContent = historyView ? data.total : data.count;
    $('#matches').textContent = filters.size ? data.total + ' resultados' : '';
    $('#results').innerHTML = rows.length
      ? (historyView ? historyTable() : table()) + pager(data)
      : `<div class="empty">${historyView ? 'No hay envíos registrados.' : filters.size ? 'No se encontraron candidatos con estos filtros.' : 'Todavía no hay candidatos registrados.'}</div>`;
    if (historyView) $('#clear').disabled = !data.total;
    else bindRows();
    document.querySelectorAll('[data-page]').forEach(
      (el) =>
        (el.onclick = () => {
          load(Number(el.dataset.page));
          window.scrollTo(0, 0);
        }),
    );
    feedback(message);
  } catch (e) {
    feedback(e.message);
  }
}
export async function admin(config) {
  document.title = (historyView ? 'Historial de envíos' : 'Candidatos') + ' | Spirit – by rama';
  $('footer').innerHTML =
    'Spirit – by rama <span>·</span> <a href="/registro">Registro de postulantes</a>';
  session = await api('/admin/session');
  if (!session.csrf) return login();
  setToken(session.csrf);
  $('#header-actions').insertAdjacentHTML(
    'afterbegin',
    `<button class="plain" id="logout" aria-label="Cerrar sesión">${icon('exit')}<span>Cerrar sesión</span></button>`,
  );
  $('#logout').onclick = async () => {
    await api('/logout', {});
    location.replace('/admin');
  };
  main.className = 'dashboard';
  const tools = historyView
    ? `<a class="button outline" href="/admin/history/export">${icon('download')}Listar envíos (Excel)</a><button id="clear" class="plain red" disabled>Vaciar envíos</button>`
    : `<a href="/admin?view=sent" class="button outline">${icon('history')}Historial de envíos</a>
 <button id="clear-selection" class="plain" hidden>Deseleccionar</button><button id="send" disabled>${icon('mail')}<span>Enviar por correo</span></button>`;
  main.innerHTML = `${historyView ? `<a class="back" href="/admin">${icon('left')}Candidatos</a>` : ''}
 <div class="toolbar"><h1>${historyView ? 'Historial de envíos' : 'Candidatos'} <span id="count"></span></h1><div class="tools">${tools}</div></div>
 ${historyView ? '' : filterForm(config)}${alertBox}<p id="matches"></p><section id="results" aria-label="Resultados"></section>
 <p class="muted mode">${status()}</p>`;
  if (historyView) $('#clear').onclick = clearHistory;
  else {
    bindFilters();
    $('#send').onclick = () => send([...selected.values()]);
    $('#clear-selection').onclick = () => {
      selected.clear();
      sync();
    };
  }
  await load(1);
  setInterval(async () => {
    try {
      const { count } = await api('/admin/count');
      if (!historyView) $('#count').textContent = count;
    } catch {}
  }, 5000);
}

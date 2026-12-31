import Fastify, { type FastifyRequest, type FastifyReply } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import {
  mkdirSync,
  chmodSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from 'node:fs';
import { join, basename } from 'node:path';
import { randomBytes, pbkdf2, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { isIPv4 } from 'node:net';
import {
  openStore,
  secret,
  now,
  digest,
  levels,
  professions,
  labels,
  audit,
  transaction,
  remove,
  candidates,
  total,
  history,
} from './store.ts';
import {
  type Attachment,
  validFile,
  fileLimit,
  validEmail,
  mailer,
  exportHistory,
  mime,
} from './files.ts';

const root = join(import.meta.dirname, '..');
const countries = JSON.parse(readFileSync(join(root, 'countries.json'), 'utf8')) as {
  name: string;
  prefix: string;
}[];
const prefixes = new Map(countries.map((c) => [c.name, c.prefix]));
const derive = promisify(pbkdf2);
const iterationCount = 600000;
const maxBody = 17 * 1024 * 1024;
const query = (req: FastifyRequest) => new URL(req.url, 'http://localhost').searchParams;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const fail = (res: FastifyReply, status: number, error: string) => res.code(status).send({ error });
const equal = (a: string, b: string) =>
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
function limiter() {
  const limited = new Map<string, number[]>();
  function allow(key: string, max: number, seconds: number) {
    const t = Date.now();
    const events = (limited.get(key) || []).filter((v) => v > t - seconds * 1000);
    if (events.length >= max) return false;
    if (limited.size >= 4096) {
      for (const [k, times] of limited) if (times[times.length - 1] <= t - 600000) limited.delete(k);
      if (!limited.has(key) && limited.size >= 4096) return false;
    }
    limited.set(key, [...events, t]);
    return true;
  }
  return { allow, limited };
}
function prepareData(data: string) {
  mkdirSync(data, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') chmodSync(data, 0o700);
}
export async function resetPassword(data: string) {
  prepareData(data);
  const password = randomBytes(20).toString('base64url'),
    salt = randomBytes(16);
  const hash = await derive(password, salt, iterationCount, 32, 'sha256');
  const path = join(data, 'admin_auth.json');
  const tmp = path + '.' + secret();
  writeFileSync(
    tmp,
    JSON.stringify({
      salt: salt.toString('hex'),
      hash: hash.toString('hex'),
      iterations: iterationCount,
    }),
    { mode: 0o600, flag: 'wx' },
  );
  renameSync(tmp, path);
  const old = join(data, 'admin_password.txt');
  if (existsSync(old)) unlinkSync(old);
  return password;
}
function webUrl(value?: string) {
  if (value) {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
    throw Error('SPIRIT_WEB_URL requiere una dirección web HTTP o HTTPS.');
  }
  return '';
}
export function createApp(data: string, env: NodeJS.ProcessEnv) {
  const { allow, limited } = limiter();
  const app = Fastify({ logger: false, bodyLimit: maxBody });
  const port = Number(env.SPIRIT_PORT || 8000);
  const base = (env.SPIRIT_PUBLIC_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, '');
  const origin = new URL(base);
  const allowed = new Set([`localhost:${port}`, `127.0.0.1:${port}`, origin.host]);
  const config = JSON.parse(readFileSync(join(root, 'config.json'), 'utf8'));
  const web = webUrl(env.SPIRIT_WEB_URL ?? config.webUrl);
  const mail = mailer(data, env);
  const db = openStore(join(data, 'spirit.sqlite3'));
  app.addHook('onClose', async () => {
    db.close();
  });
  app.register(cookie);
  app.register(multipart, {
    limits: { fileSize: fileLimit, files: 2, fields: 12, parts: 14, fieldSize: 4096 },
  });
  const cookieName = 'spirit_session';
  const opts = {
    path: '/',
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: origin.protocol === 'https:',
  };
  let session: { token: string; csrf: string; expiry: number } | undefined;
  function loggedIn(req: FastifyRequest) {
    return (
      !!session && session.expiry > Date.now() && equal(req.cookies[cookieName] || '', session.token)
    );
  }
  app.addHook('onRequest', async (req, res) => {
    res.headers({
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      'x-robots-tag': 'noindex, nofollow',
      'x-frame-options': 'DENY',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'content-security-policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    const host = (req.headers.host || '').toLowerCase();
    if (!allowed.has(host)) return fail(res, 403, 'Dirección no autorizada.');
    if (req.method === 'POST') {
      const source = req.headers.origin || req.headers.referer;
      if (
        req.headers['sec-fetch-site'] === 'cross-site' ||
        (source && URL.parse(source)?.origin !== origin.protocol + '//' + host)
      )
        return fail(res, 403, 'Origen no autorizado.');
      if (
        req.headers['transfer-encoding'] ||
        !req.headers['content-length'] ||
        Number(req.headers['content-length']) > maxBody
      )
        return fail(res, 413, 'Solicitud inválida o demasiado grande.');
    }
    const route = req.routeOptions.url || '';
    if (
      route.startsWith('/admin/') ||
      route === '/admin' ||
      ['/login', '/logout', '/attachment'].includes(route)
    ) {
      if (req.ip !== '127.0.0.1')
        return fail(res, 403, 'Administración disponible solo en la PC principal.');
      if (route !== '/admin' && route !== '/login' && route !== '/admin/session') {
        if (!loggedIn(req)) return fail(res, 401, 'La sesión venció. Volvé a ingresar.');
        if (req.method === 'POST' && !equal(str(req.headers['x-csrf-token']), session!.csrf))
          return fail(res, 403, 'Acceso no autorizado.');
      }
    }
  });
  app.setErrorHandler((err, req, res) => {
    const status = Number((err as { statusCode?: number }).statusCode) || 500;
    if (status >= 500) console.error('Error interno', req.routeOptions.url, (err as Error).name);
    return fail(
      res,
      status,
      status === 413
        ? 'El tamaño máximo es de 8 MB por archivo.'
        : status >= 500
          ? 'No se pudo procesar la solicitud.'
          : 'Solicitud inválida.',
    );
  });
  const assets: Record<string, string> = {
    'index.html': 'text/html; charset=utf-8',
    'style.css': 'text/css; charset=utf-8',
    'app.js': 'text/javascript; charset=utf-8',
    'admin.js': 'text/javascript; charset=utf-8',
    'Inter.woff2': 'font/woff2',
    'brand.png': 'image/png',
  };
  for (const [file, type] of Object.entries(assets)) {
    const bytes = readFileSync(join(root, 'public', file));
    for (const path of file === 'index.html' ? ['/', '/registro', '/cancel', '/admin'] : ['/' + file]) {
      app.get(path, async (_, res) => res.type(type).send(bytes));
    }
  }
  app.get('/favicon.ico', async (_, res) => res.code(204).send());
  app.get('/options', async () => ({ web, countries, professions, levels }));
  app.post('/register', async (req, res) => {
    if (!allow('register:' + req.ip, 15, 600) || !allow('register-total', 60, 600))
      return fail(res, 429, 'Demasiados registros. Probá más tarde.');
    const fields: Record<string, string> = Object.create(null),
      files: Record<string, Attachment> = Object.create(null);
    if (!req.isMultipart()) return fail(res, 400, 'Formulario inválido.');
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        const content = await part.toBuffer();
        if (part.filename)
          files[part.fieldname] = { filename: basename(part.filename.replaceAll('\\', '/')), content };
      } else {
        if (part.valueTruncated) return fail(res, 400, 'Un campo excede el tamaño permitido.');
        fields[part.fieldname] = str(part.value);
      }
    }
    const {
      name,
      nationality,
      residence,
      email = '',
      whatsapp,
      passport,
      german,
      profession,
      title = '',
    } = fields;
    if (
      !name ||
      name.length > 150 ||
      !prefixes.has(nationality) ||
      !prefixes.has(residence) ||
      !validEmail(email) ||
      !['Sí', 'No'].includes(passport) ||
      !levels.includes(german) ||
      !professions.includes(profession) ||
      title.length > 180 ||
      fields.consent !== 'yes'
    )
      return fail(res, 400, 'Revisá los datos obligatorios y seleccioná países de la lista.');
    const prefix = prefixes.get(residence),
      digits = (whatsapp || '').replace(/[\s().-]/g, '');
    if (!prefix || !/^\d{5,15}$/.test(digits) || prefix.length - 1 + digits.length > 15)
      return fail(res, 400, 'Ingresá un número válido sin prefijo internacional.');
    if (!files.cv || !validFile(files.cv)) return fail(res, 400, 'Adjuntá un CV válido de hasta 8 MB.');
    if (files.degree && !validFile(files.degree))
      return fail(res, 400, 'Adjuntá un título válido de hasta 8 MB.');
    const token = secret();
    const inserted = db
      .prepare(
        `INSERT INTO applicants(name,nationality,residence,email,whatsapp,passport,german,profession,title,cv_name,cv,degree_name,degree,token,created)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(lower(email)) DO NOTHING`,
      )
      .run(
        name,
        nationality,
        residence,
        email,
        prefix + ' ' + digits,
        passport,
        german,
        profession,
        title,
        files.cv.filename,
        files.cv.content,
        files.degree?.filename || '',
        files.degree?.content || Buffer.alloc(0),
        digest(token),
        now(),
      );
    if (!inserted.changes)
      return fail(res, 409, 'Ya existe un registro activo para ese correo electrónico.');
    const link = '/cancel?token=' + token;
    let state;
    try {
      state = await mail.send(
        [email],
        'Bienvenida a Spirit International Solutions',
        `Hola ${name}:\n\n¡Bienvenido/a a Spirit International Solutions! Tu registro se ha realizado correctamente.\n\nSi deseás cancelar tu registro, abrí este enlace y confirmá la cancelación:\n${base}${link}\n\nSpirit International Solutions`,
      );
    } catch {
      state = 'failed';
    }
    return { link, state };
  });
  app.get('/registration/status', async (req, res) => {
    if (!allow('status:' + req.ip, 60, 600))
      return fail(res, 429, 'Demasiados intentos. Probá más tarde.');
    const token = query(req).get('token');
    return {
      active: !!token && !!db.prepare('SELECT 1 FROM applicants WHERE token=?').get(digest(token)),
    };
  });
  app.post('/cancel', async (req, res) => {
    if (!allow('cancel:' + req.ip, 30, 600))
      return fail(res, 429, 'Demasiados intentos. Probá más tarde.');
    const token = str((req.body as { token?: string })?.token);
    if (!token || !remove(db, 'token=?', [digest(token)], 'cancelación postulante'))
      return fail(res, 404, 'El registro no existe o ya fue cancelado.');
    return { ok: true };
  });
  app.get('/admin/session', async (req) =>
    loggedIn(req) ? { csrf: session!.csrf, defaultTo: mail.defaultTo, smtp: mail.active, labels } : {},
  );
  app.post('/login', async (req, res) => {
    if (!allow('login', 5, 300))
      return fail(res.header('Retry-After', '300'), 429, 'Demasiados intentos. Esperá cinco minutos.');
    const record = JSON.parse(readFileSync(join(data, 'admin_auth.json'), 'utf8'));
    const password = str((req.body as { password?: string })?.password);
    const hash = await derive(
      password.slice(0, 256),
      Buffer.from(record.salt, 'hex'),
      record.iterations,
      32,
      'sha256',
    );
    if (password.length > 256 || !equal(hash.toString('hex'), record.hash))
      return fail(res, 403, 'Contraseña incorrecta.');
    limited.delete('login');
    audit(db, 'inicio sesión');
    session = { token: secret(), csrf: secret(), expiry: Date.now() + 1800000 };
    res.setCookie(cookieName, session.token, { ...opts, maxAge: 1800 });
    return { ok: true };
  });
  app.post('/logout', async (_, res) => {
    session = undefined;
    res.clearCookie(cookieName, opts);
    return { ok: true };
  });
  app.get('/admin/count', async () => ({ count: total(db) }));
  app.get('/admin/list', async (req) => candidates(db, query(req)));
  app.get('/admin/detail', async (req, res) => {
    const q = query(req);
    return (
      db
        .prepare(
          `SELECT ${Object.keys(labels).join(',')},cv_name,degree_name FROM applicants WHERE id=? AND record_key(token)=?`,
        )
        .get(q.get('id'), q.get('ref')) || fail(res, 404, 'Registro no disponible.')
    );
  });
  app.get('/attachment', async (req, res) => {
    const q = query(req),
      kind = q.get('kind');
    if (kind !== 'cv' && kind !== 'degree') return fail(res, 404, 'Documento no disponible.');
    const file = db
      .prepare(
        `SELECT ${kind}_name AS name,${kind} AS bytes FROM applicants WHERE id=? AND record_key(token)=?`,
      )
      .get(q.get('id'), q.get('ref'));
    if (!file?.name) return fail(res, 404, 'Documento no disponible.');
    return res
      .type(mime(String(file.name)))
      .headers({
        'content-disposition':
          "attachment; filename*=UTF-8''" + encodeURIComponent(String(file.name)).replaceAll("'", '%27'),
        'content-security-policy': "sandbox; default-src 'none'",
      })
      .send(Buffer.from(file.bytes as Uint8Array));
  });
  app.post('/admin/delete', async (req, res) => {
    const { id, ref, confirm } = (req.body || {}) as Record<string, string>;
    if (confirm !== 'yes') return fail(res, 400, 'Confirmá la cancelación.');
    if (!remove(db, 'id=? AND record_key(token)=?', [String(id), str(ref)], 'cancelación administrador'))
      return fail(res, 404, 'Registro no disponible.');
    return { ok: true };
  });
  app.get('/admin/history', async (req) => history(db, query(req)));
  app.get('/admin/history/export', async (_, res) =>
    res
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header(
        'Content-Disposition',
        'attachment; filename="Spirit_Historial_Envios_' +
          now().slice(0, 19).replace(/[-:]/g, '') +
          '.xlsx"',
      )
      .send(exportHistory(db)),
  );
  app.post('/admin/history/clear', async (req, res) => {
    if ((req.body as { confirm?: string })?.confirm !== 'yes')
      return fail(res, 400, 'Confirmá el vaciado.');
    return transaction(db, () => {
      const result = db.prepare('DELETE FROM send_history').run();
      audit(db, 'vaciado historial de envíos');
      return { removed: result.changes };
    });
  });
  app.post('/admin/send', async (req, res) => {
    const { items, recipients } = (req.body || {}) as {
      items: { id: number; ref: string }[];
      recipients: string;
    };
    const to = [
      ...new Set(
        str(recipients)
          .toLowerCase()
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    if (!to.length || recipients.length > 500 || !to.every(validEmail))
      return fail(res, 400, 'Ingresá uno o más correos de destino válidos.');
    if (
      !Array.isArray(items) ||
      !items.length ||
      !items.every((i) => Number.isSafeInteger(i?.id) && str(i.ref))
    )
      return fail(res, 400, 'Seleccioná al menos un candidato.');
    let ok = 0,
      failed = 0;
    const load = db.prepare('SELECT * FROM applicants WHERE id=? AND record_key(token)=?');
    for (const [id, ref] of new Map(items.map((i) => [i.id, i.ref]))) {
      const row = load.get(id, ref);
      if (!row) {
        failed++;
        continue;
      }
      const text = Object.entries(labels)
        .map(([k, v]) => v + ': ' + row[k])
        .join('\n');
      const files = ['cv', 'degree']
        .filter((key) => row[key + '_name'])
        .map((key) => ({
          filename: String(row[key + '_name']),
          content: Buffer.from(row[key] as Uint8Array),
        }));
      let state;
      try {
        state = await mail.send(to, 'Postulante seleccionado: ' + row.name, text, files);
      } catch {
        failed++;
        continue;
      }
      transaction(db, () => {
        db.prepare(
          'INSERT INTO send_history(applicant_token,sent_at,sent_to,mode) VALUES((SELECT token FROM applicants WHERE token=?),?,?,?)',
        ).run(row.token, now(), to.join(', '), state);
        audit(db, 'envío ' + (mail.active ? 'SMTP' : 'prueba'), id);
      });
      ok++;
    }
    return { ok, failed };
  });
  return app;
}
if (import.meta.main) {
  const data = join(root, 'data');
  const env = process.env,
    host = env.SPIRIT_HOST || '127.0.0.1',
    port = Number(env.SPIRIT_PORT || 8000);
  const base = new URL(env.SPIRIT_PUBLIC_URL || `http://127.0.0.1:${port}`);
  if (!['127.0.0.1', '0.0.0.0'].includes(host)) throw Error('Host no admitido.');
  if (
    host === '0.0.0.0' &&
    (!isIPv4(base.hostname) ||
      !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(base.hostname) ||
      base.protocol !== 'http:' ||
      Number(base.port) !== port)
  )
    throw Error('Configurá SPIRIT_PUBLIC_URL con la IP privada de la PC y el puerto correcto.');
  prepareData(data);
  const reset = process.argv.includes('--reset-password');
  if (reset || !existsSync(join(data, 'admin_auth.json')))
    console.log('NUEVA CONTRASEÑA DE ADMINISTRADOR (guardar en privado):', await resetPassword(data));
  if (!reset) {
    const old = join(data, 'admin_password.txt');
    if (existsSync(old)) unlinkSync(old);
    const app = createApp(data, env);
    await app.listen({ host, port });
    console.log(
      `Spirit – by rama · 0.7.0\nRegistro: ${base.origin}/registro\nAdministración (solo PC principal): http://127.0.0.1:${port}/admin\nCorreo: ${env.SPIRIT_ENABLE_SMTP === '1' && env.SMTP_HOST ? 'SMTP' : 'prueba local en data/outbox'}\nSolo para pruebas locales. No publicar en Internet.`,
    );
  }
}

import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash } from 'node:crypto';

export const secret = () => randomBytes(32).toString('base64url');
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export const now = () => new Date().toISOString().slice(0, 19) + '+00:00';
export const professions = [
  'Construcción',
  'Electricista',
  'Gastronomía',
  'Ingeniería',
  'Camioneros',
  'Medicina',
  'Enfermería',
  'Odontólogos',
  'Programador/a',
  'Analista de sistemas',
  'Ciencias de la computación',
  'Otros',
];
export const levels = ['Ninguno', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const pageSize = 20;
export const modes: Record<string, string> = {
  sent: 'Aceptado por el servidor de correo',
  demo: 'Prueba local (sin envío real)',
  legacy: 'Versión anterior (estado no verificado)',
};
export const labels = {
  name: 'Apellido y nombre',
  nationality: 'Nacionalidad',
  residence: 'País de residencia',
  email: 'Correo electrónico',
  whatsapp: 'WhatsApp',
  passport: 'Pasaporte UE',
  german: 'Nivel de alemán',
  profession: 'Profesión',
  title: 'Título',
  created: 'Fecha de registro (UTC)',
};
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = fn();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
export function openStore(path: string) {
  const db = new DatabaseSync(path);
  db.function('matches_name', (name, terms) =>
    Number(
      String(terms)
        .split(/\s+/)
        .every((term) => fold(String(name)).includes(term)),
    ),
  );
  db.function('record_key', (token) => digest(String(token)));
  db.exec(`PRAGMA busy_timeout=15000; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS applicants (id INTEGER PRIMARY KEY, name TEXT NOT NULL, nationality TEXT NOT NULL, residence TEXT NOT NULL, email TEXT NOT NULL, whatsapp TEXT NOT NULL, passport TEXT NOT NULL, german TEXT NOT NULL, profession TEXT NOT NULL, title TEXT NOT NULL, cv_name TEXT NOT NULL, cv BLOB NOT NULL, degree_name TEXT NOT NULL, degree BLOB NOT NULL, token TEXT NOT NULL UNIQUE, created TEXT NOT NULL);
 CREATE UNIQUE INDEX IF NOT EXISTS unique_email ON applicants(lower(email));
 CREATE TABLE IF NOT EXISTS send_history (id INTEGER PRIMARY KEY, applicant_token TEXT, sent_at TEXT NOT NULL, sent_to TEXT NOT NULL, mode TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS history_token ON send_history(applicant_token);
 CREATE TABLE IF NOT EXISTS audit (created TEXT NOT NULL, action TEXT NOT NULL, applicant_id INTEGER);
 CREATE INDEX IF NOT EXISTS candidate_filters ON applicants(profession,german,residence,passport,name);
 `);
  // Preserve the recovery path of 0.6.1 for databases last opened with 0.4.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sent_records'").get()) {
    transaction(db, () => {
      const columns =
        'name,nationality,residence,email,whatsapp,passport,german,profession,title,cv_name,cv,degree_name,degree,created';
      const restore = db.prepare(
        `INSERT INTO applicants(${columns},token) SELECT ${columns},? FROM sent_records WHERE id=?`,
      );
      const history = db.prepare(
        'INSERT INTO send_history(applicant_token,sent_at,sent_to,mode) VALUES(?,?,?,?)',
      );
      const existing = db.prepare('SELECT token,created FROM applicants WHERE lower(email)=lower(?)');
      for (const row of db
        .prepare(
          'SELECT id,email,created,sent_at,sent_to FROM sent_records ORDER BY sent_at DESC,id DESC',
        )
        .iterate()) {
        const current = existing.get(row.email);
        const key = current
          ? current.created === row.created
            ? current.token
            : null
          : digest(secret());
        if (!current) restore.run(key, row.id);
        history.run(key, row.sent_at, row.sent_to, 'legacy');
      }
      db.exec('DROP TABLE sent_records');
    });
  }
  return db;
}
export function audit(db: DatabaseSync, action: string, id: number | null = null) {
  db.prepare('INSERT INTO audit VALUES(?,?,?)').run(now(), action, id);
}
export function remove(
  db: DatabaseSync,
  where: 'token=?' | 'id=? AND record_key(token)=?',
  args: string[],
  action: string,
) {
  return transaction(db, () => {
    const row = db.prepare('SELECT id,token FROM applicants WHERE ' + where).get(...args);
    if (!row) return false;
    db.prepare('UPDATE send_history SET applicant_token=NULL WHERE applicant_token=?').run(row.token);
    db.prepare('DELETE FROM applicants WHERE id=?').run(row.id);
    audit(db, action, Number(row.id));
    return true;
  });
}
export function total(db: DatabaseSync) {
  return Number(db.prepare('SELECT count(*) AS n FROM applicants').get()!.n);
}
function pagination(n: number, q: URLSearchParams) {
  const pages = Math.max(1, Math.ceil(n / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(q.get('page'))) || 1));
  return { page, pages, offset: (page - 1) * pageSize, total: n };
}
export function candidates(db: DatabaseSync, q: URLSearchParams) {
  const where: string[] = [],
    args: string[] = [];
  for (const key of ['profession', 'german', 'residence', 'passport']) {
    const values = [...new Set(q.getAll(key).filter(Boolean))].slice(0, 300);
    if (values.length) {
      where.push(key + ' IN (' + values.map(() => '?').join(',') + ')');
      args.push(...values);
    }
  }
  const name = q.get('name')?.trim().slice(0, 150);
  if (name) {
    where.push('matches_name(name,?)');
    args.push(fold(name));
  }
  const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const count = total(db);
  const n = clause
    ? Number(db.prepare('SELECT count(*) AS n FROM applicants' + clause).get(...args)!.n)
    : count;
  const page = pagination(n, q);
  const rows = db
    .prepare(
      `SELECT id,record_key(token) AS ref,name,profession,german,title,passport,cv_name,degree_name
 FROM applicants${clause} ORDER BY id DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, pageSize, page.offset);
  return { ...page, count, rows };
}
export const historySQL = `SELECT h.id,h.sent_at,h.sent_to,h.mode,a.name,a.profession
 FROM send_history h LEFT JOIN applicants a ON a.token=h.applicant_token ORDER BY h.id DESC`;
export function history(db: DatabaseSync, q: URLSearchParams) {
  const page = pagination(Number(db.prepare('SELECT count(*) AS n FROM send_history').get()!.n), q);
  const rows = db.prepare(historySQL + ' LIMIT ? OFFSET ?').all(pageSize, page.offset);
  return { ...page, rows: rows.map((row) => ({ ...row, mode: modes[String(row.mode)] || row.mode })) };
}

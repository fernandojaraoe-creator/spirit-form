import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, zipSync } from 'fflate';
import { fixture } from './fixture.ts';
import { fileLimit, validFile } from '../src/files.ts';
import { openStore } from '../src/store.ts';
import { join } from 'node:path';
import { readdirSync } from 'node:fs';

test('Acceso local, CSRF, filtros, vigencia del registro y exportación', async (t) => {
  const { app, host, password, data, close } = await fixture();
  t.after(close);
  const headers: Record<string, string> = { host };
  const get = (url: string) => app.inject({ url, headers });
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload });
  assert.equal((await get('/admin/list')).statusCode, 401);
  assert.equal((await get('/attachment?id=1&kind=cv')).statusCode, 401);
  assert.equal(
    (await app.inject({ url: '/registro', headers: { host: 'example.invalid' } })).statusCode,
    403,
  );
  for (const path of [
    '/admin',
    '/admin/list',
    '/admin/session',
    '/attachment',
    '/admin/history/export',
  ]) {
    assert.equal(
      (await app.inject({ url: path, headers, remoteAddress: '192.168.1.5' })).statusCode,
      403,
    );
  }
  assert.equal(
    (await app.inject({ url: '/registro', headers, remoteAddress: '192.168.1.5' })).statusCode,
    200,
  );
  assert.equal(
    (
      await app.inject({
        method: 'POST',
        url: '/login',
        headers: { host, origin: 'https://example.invalid' },
        payload: { password },
      })
    ).statusCode,
    403,
  );
  assert.equal((await post('/login', { password: 'incorrecta' })).statusCode, 403);
  const login = await post('/login', { password });
  assert.equal(login.statusCode, 200);
  assert(login.cookies[0].httpOnly);
  assert.equal(login.cookies[0].sameSite, 'Strict');
  headers.cookie = 'spirit_session=' + login.cookies[0].value;
  assert.equal((await post('/admin/delete', { id: 1, confirm: 'yes' })).statusCode, 403);
  headers['x-csrf-token'] = (await get('/admin/session')).json().csrf;
  const first = (await get('/admin/list')).json();
  assert.equal(first.total, 47);
  assert.equal(first.rows.length, 20);
  const { id, ref } = first.rows[0];
  for (const key of ['token', 'cv', 'degree', 'whatsapp', 'email']) assert(!(key in first.rows[0]));
  const result = (await get('/admin/list?name=prueba+perez&profession=Programador%2Fa&page=2')).json();
  assert.equal(result.rows.length, 11);
  assert.equal(result.total, 31);
  assert.equal((await get('/admin/list?passport=No')).json().total, 0);
  assert.equal((await get('/admin/list?german=B1&residence=Argentina')).json().total, 23);
  assert.equal((await get('/attachment?kind=degree&id=' + id + '&ref=' + ref)).body, '%PDF-title');
  assert.equal(
    (await post('/admin/send', { items: [{ id, ref }], recipients: 'inválido' })).statusCode,
    400,
  );
  const delivery = await post('/admin/send', {
    items: [
      { id, ref },
      { id, ref },
    ],
    recipients: 'prueba@example.invalid; prueba@example.invalid',
  });
  assert.deepEqual(delivery.json(), { ok: 1, failed: 0 });
  assert.equal(readdirSync(join(data, 'outbox')).length, 1);
  assert.equal((await get('/admin/count')).json().count, 47);
  const exported = await get('/admin/history/export');
  assert.match(
    Buffer.from(unzipSync(exported.rawPayload)['xl/worksheets/sheet1.xml']).toString(),
    /Pérez, Prueba 46/,
  );
  assert.equal((await post('/admin/delete', { id, ref })).statusCode, 400);
  assert.equal((await post('/admin/delete', { id, ref, confirm: 'yes' })).statusCode, 200);
  assert.equal((await get('/admin/history')).json().rows[0].name, null);
  const db = openStore(join(data, 'spirit.sqlite3'));
  db.exec(
    `INSERT INTO applicants SELECT NULL,name,nationality,residence,'nuevo@example.invalid',whatsapp,passport,german,profession,title,cv_name,cv,degree_name,degree,'otro',created FROM applicants LIMIT 1`,
  );
  db.close();
  assert.equal((await post('/admin/delete', { id, ref, confirm: 'yes' })).statusCode, 404);
  assert.equal((await get('/attachment?kind=cv&id=' + id + '&ref=' + ref)).statusCode, 404);
  assert.equal((await post('/admin/history/clear', {})).statusCode, 400);
  assert.equal((await post('/admin/history/clear', { confirm: 'yes' })).json().removed, 1);
  assert.equal((await get('/admin/count')).json().count, 47);
  assert.equal((await post('/logout', {})).statusCode, 200);
  assert.equal((await get('/admin/history/export')).statusCode, 401);
});
test('Firmas y límites de archivos', () => {
  const check = (filename: string, content: Uint8Array) =>
    validFile({ filename, content: Buffer.from(content) });
  assert(!check('cv.pdf', Buffer.from('abc')));
  assert(!check('cv.pdf', Buffer.alloc(fileLimit + 1)));
  const entries = {
    '[Content_Types].xml': Buffer.from('xml'),
    'word/document.xml': Buffer.from('document'),
  };
  assert(check('cv.docx', zipSync(entries)));
  assert(!check('cv.docx', zipSync({ ...entries, 'word/embeddings/file': Buffer.from('file') })));
  assert(!check('cv.exe', Buffer.from('%PDF-')));
});
test('Recuperación de archivos 0.4 sin duplicar postulantes', async (t) => {
  const { data, close } = await fixture();
  t.after(close);
  const path = join(data, 'archive.sqlite3');
  const source = openStore(path);
  source.exec(`CREATE TABLE sent_records AS SELECT *,created AS sent_at, email AS sent_to FROM applicants;
 INSERT INTO sent_records VALUES(1,'Prueba','Argentina','Argentina','old@example.invalid','+54 0000000','Sí','B1','Otros','','cv.pdf',X'25','',X'','abc','2024','2026','test@example.invalid');
 INSERT INTO sent_records SELECT 2,name,nationality,residence,email,whatsapp,passport,german,profession,title,cv_name,cv,degree_name,degree,token,created,sent_at,sent_to FROM sent_records;`);
  source.close();
  const db = openStore(path);
  assert.equal(db.prepare('SELECT count(*) AS n FROM applicants').get()?.n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM send_history').get()?.n, 2);
  db.close();
});

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, resetPassword } from '../src/server.ts';
import { openStore, now, digest } from '../src/store.ts';
import { createServer } from 'node:net';

// The test process creates its own folder and never uses the application's data directory.
export async function fixture() {
  const data = mkdtempSync(join(tmpdir(), 'spirit-test-'));
  const password = await resetPassword(data);
  const db = openStore(join(data, 'spirit.sqlite3'));
  const insert = db.prepare('INSERT INTO applicants VALUES(NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for (let i = 0; i < 47; i++) {
    insert.run(
      'Pérez, Prueba ' + i,
      'Argentina',
      i % 2 ? 'Argentina' : 'Uruguay',
      'persona' + i + '@example.invalid',
      '+54 000000',
      'Sí',
      i % 2 ? 'B1' : 'A1',
      i % 3 ? 'Programador/a' : 'Analista de sistemas',
      'Técnico',
      'CV.pdf',
      Buffer.from('%PDF-test'),
      'Título.pdf',
      Buffer.from('%PDF-title'),
      digest('token' + i),
      now(),
    );
  }
  db.close();
  const server = createServer();
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((ok) => server.close(() => ok()));
  const host = '127.0.0.1:' + port;
  const app = createApp(data, {
    SPIRIT_PORT: String(port),
    SPIRIT_RECIPIENT: 'destino@example.invalid',
    SPIRIT_WEB_URL: 'https://example.invalid/spirit',
  });
  return {
    app,
    data,
    password,
    port,
    host,
    close: async () => {
      await app.close();
      rmSync(data, { recursive: true, force: true });
    },
  };
}

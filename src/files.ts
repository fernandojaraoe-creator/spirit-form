import { extname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import nodemailer from 'nodemailer';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import type { DatabaseSync } from 'node:sqlite';
import { secret, historySQL, modes } from './store.ts';

export const fileLimit = 8 * 1024 * 1024;
export type Attachment = { filename: string; content: Buffer };
const types: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};
export const mime = (name: string) => types[extname(name).toLowerCase()] || 'application/octet-stream';
export function validFile({ filename, content }: Attachment) {
  if (
    !content.length ||
    content.length > fileLimit ||
    filename.length > 200 ||
    /[\x00-\x1f\x7f]/.test(filename)
  )
    return false;
  const ext = extname(filename).toLowerCase();
  if (ext === '.docx') {
    try {
      const names = new Set<string>();
      let size = 0,
        count = 0;
      unzipSync(content, {
        filter: (entry) => {
          size += entry.originalSize;
          if (
            ++count > 2000 ||
            size > 64 * 1024 * 1024 ||
            /vbaproject|^word\/embeddings\//i.test(entry.name)
          )
            throw Error();
          names.add(entry.name);
          return false;
        },
      });
      return names.has('[Content_Types].xml') && names.has('word/document.xml');
    } catch {
      return false;
    }
  }
  const signatures: Record<string, string> = {
    '.pdf': '255044462d',
    '.jpg': 'ffd8ff',
    '.jpeg': 'ffd8ff',
    '.png': '89504e470d0a1a0a',
    '.doc': 'd0cf11e0a1b11ae1',
  };
  return (
    !!signatures[ext] &&
    content.subarray(0, signatures[ext].length / 2).equals(Buffer.from(signatures[ext], 'hex'))
  );
}
export const validEmail = (s: string) =>
  s.length <= 254 && /^[^\s@<>,;:"\\()[\]]+@[^\s@<>,;:"\\()[\]]+\.[^\s@<>,;:"\\()[\]]+$/.test(s);
export function mailer(data: string, env: NodeJS.ProcessEnv) {
  const active = env.SPIRIT_ENABLE_SMTP === '1' && !!env.SMTP_HOST;
  const port = Number(env.SMTP_PORT || 465);
  const transport = active
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: true,
        connectionTimeout: 20000,
        socketTimeout: 20000,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      })
    : nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
  async function send(to: string[], subject: string, text: string, attachments: Attachment[] = []) {
    const result = await transport.sendMail({
      from: env.SMTP_FROM || env.SMTP_USER || 'spirit@example.invalid',
      to,
      subject,
      text,
      attachments,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    if (!active) {
      const out = join(data, 'outbox');
      mkdirSync(out, { recursive: true, mode: 0o700 });
      await writeFile(join(out, Date.now() + '-' + secret() + '.eml'), result.message as Buffer, {
        mode: 0o600,
        flag: 'wx',
      });
    }
    return active ? 'sent' : 'demo';
  }
  return {
    active,
    send,
    defaultTo: env.SPIRIT_RECIPIENTS || env.SPIRIT_RECIPIENT || 'spiritaudiovisual25@gmail.com',
  };
}

// Use explicit text cells, including for names that start with a spreadsheet formula.
export function exportHistory(db: DatabaseSync) {
  const ns = 'http://schemas.openxmlformats.org/';
  const rel = ns + 'officeDocument/2006/relationships';
  const xml = (s: unknown) =>
    String(s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  let n = 0;
  function row(values: unknown[]) {
    n++;
    return `<row r="${n}">${values.map((v, i) => `<c r="${String.fromCharCode(65 + i)}${n}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`).join('')}</row>`;
  }
  let rows = row([
    'N.º de envío',
    'Apellido y nombre',
    'Profesión',
    'Fecha y hora (UTC)',
    'Destinatarios',
    'Estado',
  ]);
  for (const r of db.prepare(historySQL).iterate()) {
    rows += row([
      r.id,
      r.name ?? 'Registro cancelado o no vinculado',
      r.profession ?? '',
      r.sent_at,
      r.sent_to,
      modes[String(r.mode)] ?? r.mode,
    ]);
  }
  const link = (type: string, path: string) =>
    strToU8(
      `<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${path}"/></Relationships>`,
    );
  const cols = [16, 38, 26, 30, 58, 48]
    .map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`)
    .join('');
  return Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        `<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
      ),
      '_rels/.rels': link('officeDocument', 'xl/workbook.xml'),
      'xl/workbook.xml': strToU8(
        `<workbook xmlns="${ns}spreadsheetml/2006/main" xmlns:r="${rel}"><sheets><sheet name="Historial de envíos" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
      'xl/_rels/workbook.xml.rels': link('worksheet', 'worksheets/sheet1.xml'),
      'xl/worksheets/sheet1.xml': strToU8(
        `<worksheet xmlns="${ns}spreadsheetml/2006/main"><dimension ref="A1:F${n}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows}</sheetData><autoFilter ref="A1:F${n}"/></worksheet>`,
      ),
    }),
  );
}

import { chromium } from 'playwright';
import { fixture } from './fixture.ts';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';

const { app, host, port, data, password, close } = await fixture();
const url = 'http://' + host;
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
});
try {
  await app.listen({ host: '127.0.0.1', port });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.goto(url + '/registro');
  await page.waitForSelector('#register');
  assert.equal(await page.getAttribute('#web', 'href'), 'https://example.invalid/spirit');
  for (const [k, v] of Object.entries({
    name: 'García, Elena',
    nationality: 'Argentina',
    residence: 'Argentina',
    email: 'elena@example.invalid',
    whatsapp: '1100000000',
  }))
    await page.fill('[name=' + k + ']', v);
  assert.equal(await page.textContent('#prefix'), '+54');
  await page.check('[name=passport][value=No]');
  await page.selectOption('[name=profession]', 'Ciencias de la computación');
  await page.selectOption('[name=german]', 'C1');
  await page.setInputFiles('[name=cv]', {
    name: 'Mi CV.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-CV'),
  });
  await page.check('[name=consent]');
  await page.click('[type=submit]');
  await page.waitForSelector('text=¡Registro realizado!');
  const selfLink = await page.getAttribute('a[href^="/cancel"]', 'href');
  assert(selfLink);
  await page.goto(url + '/admin');
  await page.fill('[name=password]', password);
  await page.click('[type=submit]');
  await page.waitForSelector('#all');
  assert.equal(await page.textContent('#count'), '48');
  assert.equal(await page.locator('[data-row]').count(), 20);
  for (const width of [320, 390, 700, 768, 960, 961, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 840 });
    const metrics = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      display: getComputedStyle(document.querySelector('tbody')!).display,
      controls: Array.from(
        document.querySelectorAll(
          '#filters>label>input,#filters summary,#filters button[type=submit],#filters .radios',
        ),
        (e) => e.getBoundingClientRect().y,
      ),
    }));
    assert.equal(metrics.width, width);
    assert.equal(metrics.display, width <= 960 ? 'grid' : 'table-row-group');
    if (width > 960) assert.equal(new Set(metrics.controls).size, 1);
  }
  console.log('Registro móvil, inicio de sesión, encabezado y 10 anchos verificados.');
  await page.check('#all');
  assert.equal(await page.locator('[data-row]:checked').count(), 20);
  await page.click('[aria-label="Página siguiente"]');
  await page.waitForSelector('[data-page="2"][aria-current]');
  assert.equal(await page.locator('[data-row]:checked').count(), 0);
  await page.check('[data-row="0"]');
  assert.match(await page.innerText('#send'), /21/);
  await page.click('#clear-selection');
  for (const [key, items] of Object.entries({
    profession: ['Programador/a', 'Analista de sistemas'],
    residence: ['Uruguay', 'Argentina'],
    german: ['A1', 'B1'],
  })) {
    await page.click('#current-' + key);
    for (const item of items) await page.check(`[name="${key}"][value="${item}"]`);
  }
  await page.click('#filters [type=submit]');
  await page.waitForSelector('text=47 resultados');
  await page.click('[data-page="3"]');
  await page.waitForSelector('[data-page="3"][aria-current]');
  assert.equal(await page.locator('tbody tr').count(), 7);
  await page.click('#clear-filters');
  await page.waitForSelector('[data-page="1"][aria-current]');
  assert.match(await page.innerText('tbody'), /García/);
  const first = page.locator('tbody tr').first();
  const dl = page.waitForEvent('download');
  await first.locator('.file').first().click();
  assert.equal(readFileSync(await (await dl).path(), 'utf8'), '%PDF-CV');
  await first.locator('summary').click();
  await first.locator('.menu [data-view]').click();
  await page.waitForSelector('dialog[open] #send-one');
  assert.match(await page.innerText('dialog'), /elena@example.invalid/);
  await page.click('#send-one');
  await page.fill('[name=recipients]', 'destino@example.invalid, otro@example.invalid');
  await page.click('dialog [type=submit]');
  await page.waitForSelector('text=Correos guardados en data/outbox: 1');
  console.log('Filtros múltiples, páginas, descarga, ficha y envío individual verificados.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#toggle');
  await page.fill('[name=name]', 'perez');
  await page.click('#filters [type=submit]');
  await page.waitForSelector('text=47 resultados');
  await page.check('[data-row="0"]');
  await page.check('[data-row="1"]');
  await page.click('#send');
  await page.click('dialog [type=submit]');
  await page.waitForSelector('text=Correos guardados en data/outbox: 2');
  const dir = join(data, 'outbox');
  const emails = readdirSync(dir).map((path) => readFileSync(join(dir, path), 'utf8'));
  assert.equal(emails.length, 4);
  assert.equal(emails.filter((m) => m.includes('Content-Disposition: attachment')).length, 3);
  assert.equal(emails.filter((m) => m.includes('otro@example.invalid')).length, 1);
  await page.locator('tbody tr').nth(1).locator('summary').click();
  await page.click('[data-delete="1"]');
  await page.click('dialog [data-back]');
  assert.equal(await page.textContent('#count'), '48');
  await page.locator('tbody tr').nth(1).locator('summary').click();
  await page.click('[data-delete="1"]');
  await page.click('dialog [type=submit]');
  await page.waitForSelector('text=Registro cancelado.');
  assert.equal(await page.textContent('#count'), '47');
  await page.click('a[href*="view=sent"]');
  await page.waitForSelector('.history');
  assert.equal(await page.locator('tbody tr').count(), 3);
  assert.match(await page.innerText('tbody'), /Registro cancelado/);
  await page.click('#clear');
  await page.click('dialog [type=submit]');
  await page.waitForSelector('text=No hay envíos registrados.');
  await page.click('#logout');
  await page.waitForSelector('[name=password]');
  await page.goto(url + selfLink);
  await page.click('[type=submit]');
  await page.waitForSelector('text=Tu registro ya no está en la base activa.');
  assert.deepEqual(errors, []);
  console.log(
    'Selección y envío múltiple, historial, cancelación, salida y autocancelación verificados.',
  );
} finally {
  await browser.close();
  await close();
}

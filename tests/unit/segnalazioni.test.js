// Segnalazioni: controlli del servizio Cloudflare, lettura nell'editor, completezza schede
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, issueBody } from '../../worker/segnalazioni/worker.js';
import { parseReport, alertFromReport, captionFromReport, reportPhotoFileName } from '../../src/admin/lib/reports.js';
import { completeness } from '../../src/lib/completeness.js';

const JPEG = '/9j/4AAQSkZJRgABAQ==';
const ok = { v: 1, route: 'via-austeri', routeName: 'Via Austeri', type: 'chiodi', where: 'L2 · 6a', text: 'Manca la piastrina del secondo spit', name: 'Anna', photos: [JPEG], page: 'https://esempio.github.io/guida/via/via-austeri/' };

test('servizio: accetta una segnalazione valida', () => {
  const { error, report } = validate(ok, ['https://esempio.github.io']);
  assert.equal(error, undefined);
  assert.equal(report.route, 'via-austeri');
  assert.equal(report.photos.length, 1);
  assert.equal(report.page, ok.page);
});

test('servizio: rifiuta dati sbagliati o pericolosi', () => {
  assert.equal(validate({ ...ok, v: 2 }).error, 'formato');
  assert.equal(validate({ ...ok, route: '../main' }).error, 'via');
  assert.equal(validate({ ...ok, text: 'ciao' }).error, 'testo');
  assert.equal(validate({ ...ok, photos: [JPEG, JPEG, JPEG, JPEG] }).error, 'foto');
  assert.equal(validate({ ...ok, photos: ['iVBORw0KGgo='] }).error, 'foto');           // non JPEG
  assert.equal(validate({ ...ok, photos: ['/9j/<script>'] }).error, 'foto');
  assert.equal(validate({ ...ok, type: 'boh' }).report.type, 'altro');
  // pagina di un altro sito: non si riporta
  assert.equal(validate({ ...ok, page: 'https://altro.example/x' }, ['https://esempio.github.io']).report.page, '');
  assert.equal(validate({ ...ok, text: 'x'.repeat(5000) }).report.text.length, 2000);
  // permesso per le foto: solo un «true» vero e solo se ci sono foto
  assert.equal(validate(ok).report.photoOk, false);
  assert.equal(validate({ ...ok, photoOk: 'si' }).report.photoOk, false);
  assert.equal(validate({ ...ok, photoOk: true }).report.photoOk, true);
  assert.equal(validate({ ...ok, photoOk: true, photos: [] }).report.photoOk, false);
});

test('servizio ed editor: la issue si rilegge uguale', () => {
  const { report } = validate({ ...ok, text: 'Riga uno <b>\n@qualcuno guarda #12' });
  const body = issueBody(report, ['foto/2026-12-07-via-austeri-abc-1.jpg'], 'utente/guida', new Date('2026-12-07T10:00:00Z'));
  // niente menzioni né riferimenti a issue
  assert.ok(!/@qualcuno/.test(body));
  assert.ok(!/#12/.test(body));
  assert.ok(!body.includes('<b>'));
  const r = parseReport({ number: 7, html_url: 'https://github.com/utente/guida/issues/7', title: 't', body, created_at: '2026-12-07T10:00:01Z' }, 'utente/guida');
  assert.equal(r.route, 'via-austeri');
  assert.equal(r.type, 'chiodi');
  assert.equal(r.typeLabel, 'Chiodi o soste');
  assert.equal(r.where, 'L2 · 6a');
  assert.equal(r.text, 'Riga uno <b>\n@qualcuno guarda #12');
  assert.deepEqual(r.photos, ['https://raw.githubusercontent.com/utente/guida/segnalazioni/foto/2026-12-07-via-austeri-abc-1.jpg']);
  // una issue scritta a mano non è una segnalazione del modulo
  assert.equal(parseReport({ number: 8, body: 'Ciao' }, 'utente/guida'), null);
  const a = alertFromReport(r, '2026-12-07');
  assert.equal(a.level, 'attenzione');
  assert.equal(a.date, '2026-12-07');
  assert.match(a.text, /^Chiodi o soste \(L2 · 6a\): Riga uno/);
  // foto da usare nella scheda e da cancellare archiviando
  assert.deepEqual(r.photoPaths, ['foto/2026-12-07-via-austeri-abc-1.jpg']);
  assert.equal(r.photoOk, false);
  assert.match(body, /\*\*Foto nella guida:\*\* no/);
  assert.equal(captionFromReport(r), 'Chiodi o soste (L2 · 6a) · foto di Anna');
  assert.equal(captionFromReport({ ...r, where: '', name: '' }), 'Chiodi o soste');
  const yes = validate({ ...ok, photoOk: true }).report;
  const bodyYes = issueBody(yes, ['foto/a-1.jpg'], 'utente/guida');
  assert.match(bodyYes, /\*\*Foto nella guida:\*\* sì/);
  assert.equal(parseReport({ number: 9, body: bodyYes }, 'utente/guida').photoOk, true);
  assert.equal(reportPhotoFileName(r, 0), 'segnalazione-via-austeri-2026-12-07-1.jpg');
});

test('completezza: conta le 10 voci, diverse per vie lunghe e falesie', () => {
  const empty = completeness({ type: 'multipitch', gps: {} });
  assert.equal(empty.total, 10);
  assert.equal(empty.done, 0);
  assert.ok(empty.missing.some(m => m.key === 'sketch'));
  const crag = completeness({
    type: 'falesia', photo: { src: 'x.jpg' }, gps: { lat: 42.7, lng: 12.7 }, parking: 'p1', approachTrack: [[1, 2], [1, 3]],
    approachTime: '10 min', exposure: 'Sud', season: 'Inverno', beauty: 3, checkedOn: '2026-11-01', cragRoutes: [{ name: 'a', grade: '6a' }],
  });
  assert.equal(crag.done, 10);
  assert.deepEqual(crag.missing, []);
  assert.ok(crag.items.some(i => i.key === 'cragRoutes'));
});

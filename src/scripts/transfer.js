// «Passa a un altro dispositivo» (pagina «Le mie salite», components/TransferSheets.astro):
//  - «Manda con un link»: sul telefono il menu Condividi, sul computer il link si copia; se le
//    salite sono troppe per un link si manda (o si salva) il file della copia di sicurezza;
//  - «Mostra il codice QR»: uno o più QR che cambiano da soli;
//  - «Ricevi con la fotocamera»: legge i QR dell'altro dispositivo;
//  - aprendo il link (…/salite/#salite=…) o trascinando il file sulla pagina si apre la
//    finestra con cosa cambia e «Unisci le salite».
// Niente account né server: le salite viaggiano nel link, nei QR o nel file (lib/transfer.js).
import qrcode from 'qrcode-generator';
import { progress, showToast, copyToClipboard, loadStored, storeJSON, BASE } from './app.js';
import { backCloses } from './back-close.js';
import { storeKey } from '../lib/store.js';
import { backupFile, backupFileName } from '../lib/backup.js';
import {
  TRANSFER_KEY, MAX_LINK_CODE, QR_PART, MAX_QR_PARTS, transferData, encodeTransfer, decodeTransfer,
  transferCodeFrom, transferCodeFromText, readTransferFile, qrParts, addQrPart, qrCode, transferPlan, applyTransfer,
} from '../lib/transfer.js';

const LAST = storeKey('ultimo_passaggio');
const QR_EVERY = 900; // ms fra un QR e il successivo quando sono più di uno

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const pageUrl = () => new URL(`${BASE}salite/`, location.origin).href;
const dayText = ms => new Date(ms).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
const HOW = { link: 'con un link', qr: 'con il QR', file: 'con un file' };

// Finestra dal basso: si chiude con ✕, con «indietro» e toccando lo sfondo scuro
function sheet(dialog, onClose) {
  const back = backCloses(() => dialog.close());
  dialog.addEventListener('close', () => { back.closed(); onClose?.(); });
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  dialog.querySelectorAll('[data-transfer-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
  return () => { if (!dialog.open) { dialog.showModal(); back.opened(); } };
}

/** Il QR come SVG (moduli neri su fondo bianco, con il margine richiesto dallo standard) */
export function qrSvg(text) {
  const qr = qrcode(0, 'L');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount(), m = 4;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + m} ${y + m}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" aria-hidden="true"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

const local = () => ({ completed: progress.completed, pitches: progress.pitches, ascents: progress.ascents, changes: progress.changes });

export function initTransfer(climbs) {
  const card = document.getElementById('passa');
  if (!card) return;
  const names = new Map(climbs.map(c => [c.id, c.name]));
  const known = id => names.has(id);
  const $ = sel => card.querySelector(sel);

  // Sul telefono si apre il menu «Condividi»; sul computer il link si copia
  let canShare = false;
  try { canShare = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches; } catch { /* no */ }
  $('[data-transfer-link-label]').textContent = canShare ? 'Manda con un link' : 'Copia il link';
  $('[data-transfer-hint]').textContent = canShare
    ? 'Il link si manda a te stesso (WhatsApp, mail, AirDrop…) e si apre sull’altro dispositivo. Con i due dispositivi vicini c’è anche il codice QR.'
    : 'Il link si copia: mandalo a te stesso (mail, WhatsApp Web…) e aprilo sull’altro dispositivo. Con il telefono vicino c’è anche il codice QR. Puoi anche trascinare qui un file di salite.';

  function renderCard() {
    const done = progress.completed.filter(known);
    const days = new Set(done.map(id => progress.ascents[id]?.date).filter(Boolean));
    $('[data-transfer-stats]').innerHTML = [count(done.length, 'via', 'vie'), count(days.size, 'giornata', 'giornate')]
      .map(t => `<span class="transfer-pill">${esc(t)}</span>`).join('');
    const last = loadStored(LAST, null);
    const el = $('[data-transfer-last]');
    el.hidden = !last?.at;
    if (last?.at) el.textContent = `Ultimo passaggio: ${dayText(last.at)}, ${last.dir === 'in' ? 'ricevute' : 'mandate'} ${HOW[last.how] || ''}.`;
  }
  const remember = (dir, how) => { storeJSON(LAST, { at: Date.now(), dir, how }); renderCard(); };
  // Il codice si prepara prima del tocco: Safari apre il menu Condividi e copia negli appunti
  // solo subito dopo il tocco, senza attese in mezzo
  let ready = null;
  const prepare = () => {
    const p = encodeTransfer(transferData(local()));
    ready = { code: null, promise: p };
    p.then(code => { if (ready?.promise === p) ready.code = code; }, () => {});
  };
  const currentCode = async () => ready?.code ?? (ready ? await ready.promise : await encodeTransfer(transferData(local())));
  document.addEventListener('progress-changed', () => { renderCard(); prepare(); });
  renderCard();
  prepare();

  const summary = () => {
    const n = progress.completed.filter(known).length;
    return `Le mie salite: ${count(n, 'via', 'vie')}. Apri il link sull’altro dispositivo per unirle.`;
  };

  // --- Manda con un link (o con il file, se sono troppe) ----------------------------
  async function sendFile() {
    const now = new Date();
    const name = backupFileName(now);
    const text = JSON.stringify(backupFile(local(), now), null, 2);
    const file = typeof File === 'function' ? new File([text], name, { type: 'application/json' }) : null;
    try {
      if (canShare && file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Le mie salite' });
        remember('out', 'file');
        return;
      }
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    remember('out', 'file');
    showToast(`Sono tante salite per un link: ho salvato il file ${name}. Mandalo all’altro dispositivo e aprilo in «Le mie salite».`);
  }

  $('[data-transfer-link]').addEventListener('click', async () => {
    const code = ready?.code ?? await currentCode();
    if (code.length > MAX_LINK_CODE) { await sendFile(); return; }
    const link = `${pageUrl()}#${TRANSFER_KEY}=${code}`;
    if (canShare) {
      try {
        await navigator.share({ title: 'Le mie salite', text: summary(), url: link });
        remember('out', 'link');
      } catch (e) {
        if (e?.name !== 'AbortError') copyToClipboard(link, 'Link copiato: incollalo nell’app ✓');
      }
      return;
    }
    copyToClipboard(link, 'Link copiato: mandalo a te stesso e aprilo sull’altro dispositivo ✓');
    remember('out', 'link');
  });

  // --- Mostra il codice QR ----------------------------------------------------------
  const qrDialog = document.getElementById('transfer-qr-sheet');
  let timer = null;
  const openQr = sheet(qrDialog, () => { clearInterval(timer); timer = null; });
  $('[data-transfer-qr]').addEventListener('click', async () => {
    const code = await currentCode();
    const parts = qrParts(code, QR_PART);
    if (parts.length > MAX_QR_PARTS) {
      showToast('Sono troppe salite per i codici QR: usa il link o il file');
      return;
    }
    const svgs = parts.map(qrSvg);
    const box = qrDialog.querySelector('[data-qr-box]');
    const dots = qrDialog.querySelector('[data-qr-dots]');
    const n = svgs.length;
    dots.hidden = n === 1;
    dots.innerHTML = n > 1 ? svgs.map(() => '<i></i>').join('') : '';
    qrDialog.querySelector('[data-qr-note]').textContent = n > 1
      ? `Sono ${n} codici che cambiano da soli: tieni fermo il telefono finché l’altro dispositivo non li ha letti tutti.`
      : 'Alza la luminosità dello schermo se l’altro dispositivo fa fatica a leggerlo.';
    let i = 0;
    const show = () => {
      box.innerHTML = svgs[i];
      box.dataset.qrPart = String(i + 1);
      dots.querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', k === i));
      i = (i + 1) % n;
    };
    show();
    clearInterval(timer);
    if (n > 1) timer = setInterval(show, QR_EVERY);
    // Per i test: tutti i testi dei QR mostrati
    qrDialog.dataset.qrCount = String(n);
    openQr();
    remember('out', 'qr');
  });

  // --- Ricevi con la fotocamera -----------------------------------------------------
  const scanDialog = document.getElementById('transfer-scan-sheet');
  const video = scanDialog.querySelector('[data-scan-video]');
  const status = scanDialog.querySelector('[data-scan-status]');
  const bar = scanDialog.querySelector('[data-scan-bar]');
  let stream = null, raf = 0, collected = null, decoder = null;
  const stopCamera = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
    video.srcObject = null;
  };
  const openScan = sheet(scanDialog, stopCamera);

  async function getDecoder() {
    if ('BarcodeDetector' in window) {
      try {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        if (formats.includes('qr_code')) {
          const det = new window.BarcodeDetector({ formats: ['qr_code'] });
          return async source => (await det.detect(source)).map(r => r.rawValue);
        }
      } catch { /* sotto */ }
    }
    const { default: jsQR } = await import('jsqr');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return async source => {
      const w = source.videoWidth, h = source.videoHeight;
      if (!w || !h) return [];
      const s = Math.min(1, 720 / Math.max(w, h));
      canvas.width = Math.round(w * s);
      canvas.height = Math.round(h * s);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      return r ? [r.data] : [];
    };
  }

  const setStatus = (text, pct = 0) => { status.textContent = text; bar.style.width = `${pct}%`; };
  $('[data-transfer-scan]').addEventListener('click', async () => {
    collected = null;
    setStatus('Accendo la fotocamera…');
    openScan();
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('Questo browser non può usare la fotocamera: usa il link o il file.');
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (e) {
      setStatus(e?.name === 'NotAllowedError'
        ? 'La fotocamera non è permessa: consentila nelle impostazioni del browser, oppure usa il link.'
        : 'Non trovo una fotocamera: usa il link o il file.');
      return;
    }
    if (!scanDialog.open) { stopCamera(); return; }
    video.srcObject = stream;
    try { await video.play(); } catch { /* parte da sola */ }
    setStatus('Inquadra il codice QR dell’altro dispositivo.');
    decoder = decoder || await getDecoder();
    let busy = false, lastTry = 0;
    const tick = async now => {
      if (!stream) return;
      raf = requestAnimationFrame(tick);
      if (busy || now - lastTry < 150 || video.readyState < 2) return;
      busy = true;
      lastTry = now;
      try {
        for (const text of await decoder(video)) {
          const s = addQrPart(collected, text);
          if (!s) continue;
          collected = s;
          const code = qrCode(s);
          if (code) {
            stopCamera();
            scanDialog.close();
            await receiveCode(code, 'qr');
            return;
          }
          setStatus(`Letti ${s.parts.size} codici su ${s.total}…`, (s.parts.size / s.total) * 100);
        }
      } catch { /* fotogramma non leggibile: si riprova */ }
      busy = false;
    };
    raf = requestAnimationFrame(tick);
  });

  // --- Salite ricevute: cosa cambia e «Unisci» ----------------------------------------
  const inDialog = document.getElementById('transfer-in-sheet');
  let pending = null;
  const openIn = sheet(inDialog, () => {
    if (pending && inDialog.returnValue === 'merge') {
      const removals = inDialog.querySelector('[data-in-remove]').checked;
      const m = applyTransfer(local(), pending.data, pending.plan, { removals });
      progress.replaceAll(m.completed, m.pitches, m.ascents, m.changes);
      remember('in', pending.how);
      const added = pending.plan.add.filter(known).length;
      showToast(added ? `Salite unite: ${count(added, 'via nuova', 'vie nuove')} ✓` : 'Salite unite ✓');
    }
    pending = null;
  });

  const listNames = ids => {
    const shown = ids.filter(known).map(id => names.get(id));
    const head = shown.slice(0, 3).join(', ');
    return shown.length > 3 ? `${head} e altre ${shown.length - 3}` : head;
  };

  function openReceived(data, how) {
    const plan = transferPlan(local(), data);
    pending = { data, plan, how };
    const q = sel => inDialog.querySelector(sel);
    q('[data-in-title]').textContent = how === 'file' ? 'Salite dal file' : 'Salite da un altro dispositivo';
    const total = data.completed.filter(known).length;
    q('[data-in-meta]').textContent = [data.at ? `Mandate il ${dayText(data.at)} alle ${new Date(data.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : '', count(total, 'via', 'vie')].filter(Boolean).join(' · ');
    const add = plan.add.filter(known), upd = plan.update.filter(known), rem = plan.remove.filter(known);
    const pitches = plan.pitchOn.length + plan.pitchOff.length;
    const rows = [];
    if (add.length) rows.push(['add', '+', count(add.length, 'via nuova', 'vie nuove'), listNames(add)]);
    if (upd.length) rows.push(['upd', '↻', `${count(upd.length, 'via', 'vie')} con data o compagni più recenti`, listNames(upd)]);
    if (rem.length) rows.push(['del', '−', `${count(rem.length, 'via tolta', 'vie tolte')} sull’altro dispositivo`, listNames(rem)]);
    if (pitches) rows.push(['upd', '↻', `${count(pitches, 'tiro aggiornato', 'tiri aggiornati')}`, '']);
    q('[data-in-rows]').innerHTML = rows.map(([cls, icon, title, sub]) =>
      `<li class="${cls}"><i aria-hidden="true">${icon}</i><div><strong>${esc(title)}</strong>${sub ? `<span>${esc(sub)}</span>` : ''}</div></li>`).join('');
    const nothing = !rows.length;
    q('[data-in-rows]').hidden = nothing;
    q('[data-in-same]').hidden = !nothing;
    q('[data-in-remove-box]').hidden = !rem.length;
    q('[data-in-remove]').checked = true;
    q('[data-in-remove-label]').textContent = rem.length === 1 ? 'Togli anche qui la via tolta sull’altro dispositivo' : `Togli anche qui le ${rem.length} vie tolte sull’altro dispositivo`;
    q('[data-in-merge]').hidden = nothing;
    q('[data-in-cancel]').textContent = nothing ? 'Chiudi' : 'Non ora';
    inDialog.returnValue = '';
    openIn();
  }

  async function receiveCode(code, how) {
    try {
      openReceived(await decodeTransfer(code), how);
    } catch (e) {
      showToast(e.message || 'Link non valido');
    }
  }

  // Link aperto: …/salite/#salite=…  (il codice si toglie dall'indirizzo)
  const fromAddress = () => {
    const code = transferCodeFrom(location.hash);
    if (!code) return;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* no */ }
    receiveCode(code, 'link');
  };
  fromAddress();
  window.addEventListener('hashchange', fromAddress);
  // Link incollato (guida installata sulla Home: il link si apre nel browser, non qui)
  const pasteForm = card.querySelector('[data-transfer-paste]');
  pasteForm?.addEventListener('submit', e => {
    e.preventDefault();
    const input = pasteForm.querySelector('input');
    const code = transferCodeFromText(input.value);
    if (!code) { showToast('Non è un link delle salite: copialo di nuovo per intero'); return; }
    input.value = '';
    receiveCode(code, 'link');
  });

  // --- File trascinato sulla pagina ---------------------------------------------------
  const drop = document.querySelector('[data-transfer-drop]');
  let depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragenter', e => { if (!hasFiles(e)) return; depth++; drop.hidden = false; });
  document.addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) drop.hidden = true; });
  document.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  document.addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    drop.hidden = true;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    try {
      openReceived(readTransferFile(await file.text()), 'file');
    } catch (err) {
      showToast(err.message || 'File non valido');
    }
  });
}

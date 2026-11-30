// Pagina "Come si usa": scheda del dispositivo giusto, installazione con un tocco
import { isStandalone, isIOS, canPromptInstall, installApp } from './app.js';

export function initHelpPage() {
  const tabs = [...document.querySelectorAll('[data-install-tab]')];
  const panels = [...document.querySelectorAll('[data-install-panel]')];
  if (!tabs.length) return;

  function select(name) {
    tabs.forEach(t => t.setAttribute('aria-selected', String(t.dataset.installTab === name)));
    panels.forEach(p => { p.hidden = p.dataset.installPanel !== name; });
  }
  tabs.forEach(t => t.addEventListener('click', () => select(t.dataset.installTab)));
  // Frecce sinistra/destra tra le schede (tastiera)
  tabs.forEach((t, i) => t.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    select(next.dataset.installTab);
  }));

  const ua = navigator.userAgent;
  select(isIOS() ? 'iphone' : /android/i.test(ua) ? 'android' : /mobile/i.test(ua) ? 'iphone' : 'computer');

  const done = document.querySelector('[data-install-done]');
  const now = document.querySelector('[data-install-now]');
  const refresh = () => {
    const installed = isStandalone();
    done.hidden = !installed;
    now.hidden = installed || !canPromptInstall();
  };
  now.addEventListener('click', installApp);
  document.addEventListener('install-changed', refresh);
  refresh();

  // Link diretto a una sezione (es. aiuto/#salite): aprila
  const open = () => {
    const el = location.hash && document.getElementById(location.hash.slice(1));
    if (el && el.tagName === 'DETAILS') { el.open = true; el.scrollIntoView(); }
  };
  window.addEventListener('hashchange', open);
  open();
}

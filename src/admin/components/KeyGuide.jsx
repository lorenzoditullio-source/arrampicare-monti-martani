// «Chiave scaduta o password dimenticata?»: i passi per rinnovare la chiave GitHub.
// Sta nella pagina di ingresso (chi ha la chiave scaduta non può andare oltre) e in
// «Accesso e sicurezza».
import { useEffect, useState } from 'preact/hooks';
import { Button, Icon, icons } from './ui.jsx';

const KEYS_URL = 'https://github.com/settings/personal-access-tokens';

function Step({ n, title, children }) {
  return (
    <li class="flex gap-3">
      <span aria-hidden="true" class="shrink-0 w-7 h-7 rounded-full bg-stone-900 text-white text-sm font-extrabold flex items-center justify-center">{n}</span>
      <div class="min-w-0 flex-1 pt-0.5">
        <div class="font-extrabold text-stone-900">{title}</div>
        <div class="mt-1 flex flex-col gap-2">{children}</div>
      </div>
    </li>
  );
}

/** @param {{ open?: boolean, onReconfigure: () => void }} props */
export function KeyGuide({ open = false, onReconfigure }) {
  const [shown, setShown] = useState(open);
  // Si apre da sola quando si scopre che la chiave è scaduta
  useEffect(() => { if (open) setShown(true); }, [open]);
  return (
    <details data-key-guide open={shown} onToggle={e => setShown(e.currentTarget.open)} class="group rounded-2xl border border-stone-200 bg-stone-50 text-sm text-stone-700 leading-relaxed">
      <summary class="flex items-center gap-2 px-4 min-h-[48px] py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden font-bold text-stone-900">
        <Icon d={icons.info} size={18} class="shrink-0 text-orange-800" />
        <span class="flex-1">Chiave scaduta o password dimenticata?</span>
        <Icon d={icons.chevron} size={16} class="shrink-0 transition-transform group-open:rotate-90" />
      </summary>
      <div class="px-4 pb-4 flex flex-col gap-4">
        <p>
          La password non scade mai. Scade la <strong>chiave GitHub</strong>, che l'editor usa per salvare: GitHub ti avvisa
          con un'email una settimana prima. Il sito resta online, ma finché non la rinnovi non puoi salvare.
          Se hai dimenticato la password i passi sono gli stessi. Bastano 5 minuti, meglio dal computer.
        </p>
        <ol class="flex flex-col gap-4">
          <Step n={1} title="Rinnova la chiave su GitHub">
            <p>Apri <a href={KEYS_URL} target="_blank" rel="noopener noreferrer" class="font-bold text-orange-800 underline">le tue chiavi su GitHub</a> e scegli quella dell'editor (di solito il nome comincia con «Editor»).</p>
            <p>Premi <strong>Regenerate token</strong> e come scadenza scegli <strong>un anno</strong>. I permessi restano gli stessi.</p>
          </Step>
          <Step n={2} title="Copia la chiave nuova">
            <p>Comincia con <code>github_pat_</code>. GitHub la mostra <strong>una volta sola</strong>: non chiudere la pagina finché non hai finito. Non mandarla a nessuno, nemmeno per email o in chat.</p>
          </Step>
          <Step n={3} title="Mettila subito nell'editor">
            <p>Quella vecchia smette di funzionare appena la rinnovi. Premi il pulsante, incolla la chiave e scrivi due volte la password: puoi tenere quella di prima o sceglierne una nuova. Poi <strong>Salva e entra</strong>.</p>
            <div><Button variant="dark" onClick={onReconfigure}>Inserisci la chiave nuova</Button></div>
          </Step>
          <Step n={4} title="Controlla">
            <p>In «Personalizza la guida» → «Accesso e sicurezza» la scadenza deve essere tra circa un anno. Sugli altri dispositivi aspetta qualche minuto, poi entra con la password scelta.</p>
          </Step>
        </ol>
        <p class="border-t border-stone-200 pt-3 text-xs text-stone-600">
          Non trovi più la chiave su GitHub? Premi lo stesso «Inserisci la chiave nuova»: lì c'è il link per crearne una da zero.
          Il modulo «Segnala un problema», se lo usi, ha una chiave tutta sua, che scade per conto suo e si cambia su Cloudflare.
        </p>
      </div>
    </details>
  );
}

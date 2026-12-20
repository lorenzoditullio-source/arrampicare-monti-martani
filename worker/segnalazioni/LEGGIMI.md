# Servizio delle segnalazioni

Il pulsante **«Segnala un problema»** nelle schede manda quello che scrive chi arrampica
(testo, punto della via, fino a 3 foto) a questo piccolo servizio. Il servizio lo trasforma in
una *issue* di GitHub con l'etichetta `segnalazione`. Nell'editor (`/admin/`), alla voce
**Segnalazioni**, le leggi e decidi:

- **Pubblica come avviso**: si apre la scheda con un avviso già scritto. Lo rileggi e lo salvi.
- **Correggi la scheda**: per sistemare un dato sbagliato.
- **Metti nella galleria della scheda** (sotto ogni foto): la foto si copia tra le foto della guida
  e si aggiunge in fondo alla galleria della via, con una didascalia già scritta (con il nome di chi
  l'ha scattata, se l'ha indicato). Entra nella guida solo quando salvi la scheda. Il pulsante c'è
  solo se chi ha inviato la segnalazione ha spuntato **«Puoi usare le mie foto nella guida»**.
- **Archivia**: la segnalazione sparisce dall'elenco. Se ha foto, puoi cancellarle insieme
  (la casella è già spuntata). Le foto già messe in una scheda restano, perché sono una copia.

Sul sito non compare niente finché non lo pubblichi tu.

Il servizio gira su **Cloudflare Workers**. Il piano gratuito basta: comprende 100.000
richieste al giorno. Si mette in funzione una volta sola, in circa 15 minuti, tutto dal browser.
Finché non è pronto, il modulo resta nascosto e sul sito c'è solo il pulsante per l'email.

## 1. La chiave GitHub del servizio

Al servizio serve una chiave tutta sua, diversa da quella dell'editor.

1. Su GitHub apri **Settings → Developer settings → Personal access tokens → Fine-grained tokens**
   e premi **Generate new token**.
2. **Token name**: `segnalazioni guida`. **Expiration**: un anno.
3. **Repository access**: *Only select repositories*, poi scegli solo il repository della guida.
4. **Permissions → Repository permissions**:
   - **Issues**: *Read and write* (per aprire le segnalazioni);
   - **Contents**: *Read and write* (per salvare le foto nel ramo `segnalazioni`).
5. Premi **Generate token** e copia la chiave (comincia con `github_pat_`). Non la vedrai più.

> La chiave resta solo dentro Cloudflare, tra i segreti: non va scritta nel repository, né nel
> codice, né nei messaggi.

## 2. Il servizio su Cloudflare

1. Crea un account gratuito su <https://dash.cloudflare.com/sign-up> (basta un'email).
2. Nel menu a sinistra scegli **Compute (Workers) → Workers & Pages**, poi **Create** →
   **Create Worker** (il modello «Hello World» va bene).
3. Nome: `segnalazioni-guida`. Premi **Deploy**.
4. Premi **Edit code**. Cancella tutto il codice che c'è e incolla il contenuto del file
   `worker.js` di questa cartella. Premi **Deploy**.
5. Torna alla pagina del Worker → **Settings → Variables and Secrets** e aggiungi:

   | Tipo   | Nome             | Valore |
   |--------|------------------|--------|
   | Text   | `REPO`           | `utente/nome-repository`, es. `lorenzoditullio-source/arrampicare-monti-martani` |
   | Text   | `ALLOWED_ORIGIN` | l'indirizzo del sito senza percorso, es. `https://lorenzoditullio-source.github.io` |
   | Secret | `GITHUB_TOKEN`   | la chiave del punto 1 |

   Premi **Deploy** (o **Save**).
6. Copia l'indirizzo del Worker, quello che finisce con `.workers.dev`. Aprendolo nel browser
   deve comparire «Servizio segnalazioni attivo.».

Chi preferisce il terminale può fare tutto da questa cartella: modifica `wrangler.toml` e lancia
`npx wrangler deploy`, poi `npx wrangler secret put GITHUB_TOKEN`.

## 3. Accendere il modulo sul sito

1. Nell'editor apri **Personalizza la guida → 5 · Crediti, contatti e statistiche**.
2. Incolla l'indirizzo del Worker in **Indirizzo del servizio segnalazioni** e salva.
3. Dopo la pubblicazione, che richiede pochi minuti, in fondo a ogni scheda compare
   **«Segnala un problema su questa via»**. Nelle «Novità» compare anche la voce del modulo.

## 4. La chiave dell'editor

Per **archiviare** le segnalazioni dall'editor, la chiave GitHub dell'editor deve avere anche
il permesso **Issues: Read and write**. Per aggiungerlo:

1. Su GitHub apri la chiave (Fine-grained tokens) e premi **Edit**.
2. Aggiungi il permesso e salva. La chiave resta la stessa: non serve configurarla di nuovo.

Per leggere le segnalazioni non serve, perché il repository è pubblico.

## 5. Email per ogni segnalazione

Non serve nessuna configurazione: a ogni nuova segnalazione il workflow
`.github/workflows/avviso-segnalazioni.yml` aggiunge alla issue un commento che ti menziona, e
GitHub ti manda un'email con il testo, le foto e il link all'editor.

Se l'email non arriva, su GitHub apri **Settings → Notifications** (dalla tua foto in alto a
destra) e in **Participating, @mentions and custom** spunta **Email**. Controlla anche lo spam la
prima volta. Con l'app GitHub sul telefono ricevi anche la notifica.

(Serve perché la issue viene aperta con la tua chiave: per GitHub l'autore sei tu, e per le
proprie azioni GitHub non manda avvisi.)

## Aggiornare il servizio

Quando cambia il file `worker.js` (lo dice la descrizione dell'aggiornamento), va ricopiato su
Cloudflare: pagina del Worker → **Edit code** → cancella tutto, incolla il nuovo `worker.js` →
**Deploy**. Le variabili e la chiave restano come sono.

> **Versione con «Com'era la roccia?»** (dicembre 2026): da questa versione il servizio salva le
> risposte sulla roccia nell'archivio descritto qui sotto. Finché non lo aggiorni, quelle
> risposte arrivano lo stesso, come segnalazioni normali di tipo «Condizioni», ma non entrano
> nel confronto dell'editor.

> **Versione con il radar** (dicembre 2026): da questa versione il servizio risponde anche alla
> Home, che chiede se sta piovendo sulle pareti (radar della Protezione Civile). Finché non lo
> aggiorni, la Home funziona lo stesso: il radar compare quando le stazioni meteo dicono che sta
> piovendo, ma senza la scritta «Piove su N pareti».

## Come funziona, in breve

- **Foto**: si preparano sul telefono prima di partire: lato lungo fino a 2048 px, circa 1 MB
  ciascuna. Chi le invia può dare il permesso di usarle nella guida (casella facoltativa, non
  spuntata in partenza). Il servizio
  le salva nel ramo `segnalazioni`, cartella `foto/`. Quel ramo non pubblica il sito. Sono
  visibili a chiunque abbia il link, perché il repository è pubblico: archiviando si possono
  cancellare.
- **Senza rete**: la segnalazione resta sul telefono e parte da sola appena torna il campo.
- **«Com'era la roccia?»**: le risposte (asciutta, umida, bagnata, colate; giorno e ora scelti
  da chi risponde, fino a 15 giorni prima) non diventano issue. Il servizio le aggiunge, una per
  riga, al file `roccia/osservazioni-AAAA.jsonl` del ramo `segnalazioni`: è l'**archivio** del
  confronto. Ogni riga ha la falesia, il giorno e l'ora, la risposta, la nota facoltativa e il
  **calcolo della guida per quell'ora** (giudizio, roccia asciutta/umida/bagnata, temperatura
  della roccia e dell'aria, umidità, vento, pioggia nelle 24 e 72 ore prima, avviso delle colate,
  correzione della pioggia). Nell'editor, **Segnalazioni → Roccia osservata**, le vedi messe a
  confronto e le scarichi in un file CSV (senza note) da mandare a Grip Conditions. Da lì puoi
  anche togliere una risposta sbagliata. Un file può arrivare a circa 3000 risposte l'anno.
- **Radar «Piove sulle pareti?»**: la Home chiede al servizio, all'indirizzo
  `/radar?p=lat,lng;lat,lng…`, la pioggia del radar della Protezione Civile (l'immagine più
  recente, in mm all'ora) sopra le pareti della guida. Il sito non può chiederla direttamente al
  radar, che non risponde ai browser. Il servizio accetta al massimo 12 punti, solo in Italia, e
  ripete la stessa risposta per 4 minuti. Non serve nessuna chiave: i dati del radar sono
  pubblici (Radar-DPC – Protezione Civile, CC BY-SA).
- **Protezioni contro i programmi automatici**:
  - accetta solo richieste dal sito della guida (`ALLOWED_ORIGIN`);
  - c'è un campo trappola invisibile;
  - accetta al massimo 6 segnalazioni ogni 10 minuti dallo stesso indirizzo;
  - controlla la lunghezza del testo e il numero e la dimensione delle foto.
- **Privacy**: il nome è facoltativo. Le issue di un repository pubblico sono visibili a tutti,
  quindi il modulo non chiede email né altri dati personali.

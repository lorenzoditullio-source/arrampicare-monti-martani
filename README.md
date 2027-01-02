# Arrampicare nei Monti Martani — Guida Interattiva

Guida open source (CC0) all'arrampicata nei Monti Martani (Terni / Cesi): vie multipitch,
falesie, capitoli introduttivi illustrati e mappa degli accessi.

È un **sito statico generato con [Astro](https://astro.build)** e una **web app installabile
(PWA)**: si consulta da desktop e smartphone, si aggiunge alla schermata Home con la sua icona e
**funziona anche senza connessione**.

🌐 **https://lorenzoditullio-source.github.io/arrampicare-monti-martani/**

---

## Editor della guida

🔒 **https://lorenzoditullio-source.github.io/arrampicare-monti-martani/admin/**

Un pannello web, protetto da password, per modificare la guida da computer o da smartphone:

- **Vie e falesie**: tutti i campi della scheda, tiri, vie della falesia, foto (anche scattate
  dal telefono, anche in HEIC come quelle di iPhone: si convertono in JPG nel browser), coordinate GPS scelte sulla mappa; controlli in tempo reale prima del salvataggio.
- **Settori delle falesie**: posizione sulla mappa, esposizione, sole, tempo dal parcheggio,
  indicazioni e foto di ogni settore; i settori scritti nelle vie compaiono da soli, cambiare
  il nome di un settore lo cambia nelle sue vie. Nella guida ogni settore ha un segnaposto
  numerato sulla mappa e le sue vie sono numerate da sinistra a destra. Sulla foto del settore
  si disegnano le vie (si sceglie la via e si tocca la foto dal piede alla catena): nella guida
  la foto mostra le vie numerate e colorate per grado, collegate all'elenco.
- **Schizzo della via**: linea della via, varianti (con nome, grado, lunghezza, sosta di partenza e
  descrizione facoltativi: bollino V1, V2… ed elenco «Varianti» nella scheda), discesa e via di fuga disegnate a mano libera,
  poi correggibili aggiungendo, spostando e togliendo punti; la linea si aggancia alle soste
  (passa esattamente dal pallino e lo segue quando lo sposti), con una verifica a vista;
  soste collegate ai tiri (una sosta nuova crea il tiro nella relazione), calate in corda doppia,
  simboli (fix, clessidre, tetti, cengie…), passi chiave; foto della parete spostabile e
  ingrandibile (anche intera nella cornice); spessore, tratteggio e colore della linea, dimensione
  del testo, dei pallini delle soste e dei simboli (sette misure), tiri colorati per difficoltà;
  etichette e bollini delle varianti («V1») che si mettono da soli sul lato libero, oppure su un lato scelto o trascinati a mano;
  più parti per le vie lunghe; legenda e sviluppo calcolati da soli. Al computer lo schizzo
  resta grande e fermo a sinistra e a destra ci sono le schede «Tiri», «Calate», «Aspetto» e
  «Foto e parete»; si ingrandisce (rotellina, + e −, due dita sul telefono) con la mappa della
  vista e una lente mentre si trascina un punto; aprendo un tiro il suo tratto si illumina e
  toccando la linea si apre il tiro, con grado, lunghezza e protezioni modificabili anche nel
  riquadro della sosta selezionata. «Annulla», «Ripeti» ed elenco delle ultime modifiche; prima
  di togliere la foto, sostituire il disegno della parete o ridisegnare la via l'editor chiede
  conferma (la via si può continuare, tenere come variante o sostituire). Una riga di aiuto sullo
  schizzo, i passi completi con «?», e una lettera da tastiera per ogni strumento.
- **Disegno della parete dalla foto**: l'editor ricava dalla foto (inquadrata come nello
  schizzo) profilo della parete contro il cielo (anche con le nuvole), roccia al sole e in ombra
  (l'ombra si distingue dalla vegetazione dal colore: azzurrognola la roccia, verde-gialla le
  foglie e non rossicce, anche con il calcare arancio e le foto velate), vegetazione, cespugli
  isolati come piccoli ciuffi e i tratti principali della roccia
  (cenge, fessure lunghe, diedri: linee lunghe e continue, non la grana o i graffi corti),
  in stile classico (come le relazioni stampate), scuro o «china» (bianco e nero come le vecchie
  guide disegnate a mano: profilo spesso contro il cielo, tante linee sottili nel verso della
  roccia, tratteggio nell'ombra profonda, alberelli nel bosco messi dal disegno dentro le zone di
  vegetazione, primo piano che sfuma in basso e ai lati), con tre livelli di dettaglio della
  roccia, quanti cespugli o alberi (anche nessuno) e i tracciati già disegnati sulla foto ignorati.
  Prima di usarlo, il calcolo si corregge sull'anteprima: pennelli «È roccia», «È bosco» ed
  «È cielo» (il disegno si rifà rispettando la pennellata), «Ricalcola qui» (in un riquadro le
  linee col dettaglio più alto), «Linea calamitata» (si aggancia alla parte più scura della foto),
  «Bosco a spruzzo», «Gomma tratto», con la foto sotto e «Annulla». Il disegno prende il posto della foto nella guida,
  nel «Tutto schermo» e nella scheda da stampare; con la modalità «Parete» si corregge a mano
  (tipo di zona, punti del contorno) e si aggiungono zone, linee, alberi, ghiaioni e scritte
  (es. «LA ROCCA»); si ritocca con la Gomma, si ricalca con la foto sotto (solo nell'editor) e
  con «Mostra la foto» si torna alla foto. Il calcolo
  (`src/lib/wall-trace.js`, correzioni in `src/lib/wall-tools.js`) avviene nel browser: la foto non esce dal dispositivo.
- **Avvicinamento e discesa sulla mappa**: parcheggio, sentiero di accesso, punto di attacco e,
  per le vie lunghe, sentiero di discesa (azzurro); si disegnano toccando la mappa o si importano
  da un GPX registrato; sul sito diventano la mappa della scheda, la traccia GPX e il link a Mapy.cz.
- **Tracce GPX da ricalcare**: importando un GPX registrato camminando (es. con Mapy.cz) l'editor
  chiede se usarlo tutto o ricalcarlo. Per ricalcarlo la traccia compare in viola sulla mappa: con
  «Prendi un tratto» si tocca sulla linea viola dove inizia e dove finisce il pezzo che serve (es.
  dal parcheggio all'attacco) e l'editor lo copia come sentiero di accesso o di discesa, con
  l'attacco alla fine se serve; su un anello «Prendi l'altra strada» passa dall'altra parte. I punti
  messi a mano vicino alla linea viola si agganciano a lei. Le tracce entrano nel **catalogo**
  (anche più file insieme, con il nome modificabile e in cima quelle vicine alla scheda) e servono
  per tutte le schede e da ogni dispositivo: ognuna è un file GPX nella cartella `tracce/` del
  repository, fuori dalla guida (salvarle non ripubblica il sito). Il repository è pubblico, quindi
  nel file vanno solo il percorso, il nome e il giorno della registrazione, **senza gli orari**;
  nella scheda si salva solo il tratto scelto, semplificato.
- **Punti della mappa**: tutti i pin su una mappa topografica o satellitare, spostabili
  trascinandoli, toccando la mappa o con la posizione GPS del telefono.
- **Personalizza la guida**: in un solo pannello (con anteprima sul telefono) nome della guida,
  nome dell'app sul telefono, testo del pulsante «Condividi», descrizione per Google; **colore
  principale** (sei tavolozze: prende il posto dell'arancio in tutto il sito), **barra in alto**
  scura o chiara, **icona dell'app** (un'immagine quadrata: tutte le misure si creano durante la
  pubblicazione; è anche il logo del PDF del diario); centro della mappa scelto sulla mappa;
  **parti del sito** da spegnere (mappa della home, «Dove vado oggi?» in home, avvisi in home,
  «Le mie salite» e spunte, «Scarica tutto per l'offline», «Segnala un errore», «Sostieni la
  guida», contatore delle visite); crediti, statistiche e bibliografia; in fondo **accesso e sicurezza** (password, chiave
  GitHub, uscita), un tempo in «Impostazioni».
- **Capitoli**, **settori**, **libreria delle foto** con la
  **pulizia** delle foto non usate da nessuna scheda, capitolo, settore o copertina (si sceglie
  quali togliere; restano recuperabili dalla cronologia di GitHub).

Le modifiche non ancora salvate restano come **bozza** sul dispositivo: se il browser si chiude,
alla riapertura l'editor propone di riprenderle; le bozze più vecchie di 30 giorni si tolgono da
sole. Gli **avvisi sulle condizioni** (con data di
fine facoltativa) compaiono sulla scheda, nell'elenco e nella home. Trenta giorni prima della
scadenza della chiave GitHub l'editor mostra un avviso.

**Schede nascoste**: in cima a ogni scheda, in «Nella guida», si sceglie **Visibile** oppure
**Nascosta**. Una scheda nascosta è salvata come le altre, ma nella guida non c'è: niente pagina,
elenco, mappa, ricerca, PDF, «Dove vado oggi?» né copia per l'uso senza rete. Nell'editor ha
l'etichetta «Nascosta» (l'elenco delle schede ha il filtro «Nascoste»), si controlla con
**Anteprima** e, quando è pronta, si pubblica con **Pubblica nella guida**. Serve a preparare una
scheda con calma o a ritirarne una per un po'. Finché è nascosta, nessun altro testo della guida
deve avere un collegamento alla sua pagina, che non c'è: l'editor lo segnala quando si salva la
scheda o un capitolo. Il suo nome scritto a mano in altri testi (per esempio nel sottotitolo di un
punto della mappa) resta invece com'è. Il repository è pubblico: il file della scheda si legge
comunque su GitHub.

Prima di salvare, **Anteprima** mostra la scheda o il capitolo come appariranno sul sito
(vista telefono o computer). **Versioni precedenti**, in fondo a ogni scheda e capitolo, elenca
tutti i salvataggi: «Cosa cambia» indica i campi diversi e «Ripristina nel modulo» ricarica una
versione vecchia, che diventa definitiva solo premendo Salva.

Ogni salvataggio diventa un commit su GitHub e il sito si aggiorna in circa 2 minuti; in alto
a destra l'editor mostra lo stato della pubblicazione. Se un file è stato modificato altrove
dopo averlo aperto, l'editor non lo sovrascrive e chiede di ricaricare.

### Primo accesso (una volta sola)

1. Apri `/admin/`: compare **Configura l'accesso**.
2. Crea su GitHub una chiave *fine-grained* (il link nella pagina precompila i campi):
   - *Repository access*: solo `arrampicare-monti-martani`
   - *Permissions*: **Contents → Read and write**, **Actions → Read-only**
   - scadenza: fino a un anno (per rinnovarla segui «Chiave scaduta o password dimenticata?»,
     nella pagina di ingresso dell'editor e in Accesso e sicurezza)
3. Incolla la chiave, scegli la password dell'editor (almeno 12 caratteri) e premi **Salva e entra**.

### Come è protetto

- La chiave GitHub viene **cifrata con la password** (PBKDF2-SHA256 con 600.000 iterazioni +
  AES-256-GCM) direttamente nel browser e salvata in `public/admin/accesso.json`.
  Il file è pubblico, ma senza password è inutilizzabile: scegli una password lunga.
- La chiave in chiaro esiste solo nella memoria della scheda del browser durante la sessione
  e sparisce chiudendola.
- La chiave può solo leggere/scrivere i file di questo repository e leggere lo stato delle
  pubblicazioni: nessun altro accesso al tuo account GitHub.
- Se pensi che la password sia stata scoperta: **revoca la chiave** su GitHub
  (Settings → Developer settings → Personal access tokens) e ripeti la configurazione.
- La password si cambia da **Personalizza la guida → Accesso e sicurezza** nell'editor.

## Segnalazioni, donazioni, statistiche e Google

Si configurano dall'editor in **Personalizza la guida → Crediti, contatti e statistiche**.
Ogni campo vuoto disattiva la funzione corrispondente (si possono anche spegnere in **Sezioni del sito**).

- **Segnala un errore**: il pulsante in fondo a ogni pagina apre l'email dell'utente con
  oggetto e link alla scheda già compilati. Le segnalazioni arrivano all'indirizzo indicato.
- **Segnala un problema** (modulo nella scheda, con foto e coda senza rete): serve un piccolo
  servizio gratuito su Cloudflare che apre una issue GitHub per ogni segnalazione. Istruzioni
  passo passo in [`worker/segnalazioni/LEGGIMI.md`](worker/segnalazioni/LEGGIMI.md); poi
  incolla il suo indirizzo in **Indirizzo del servizio segnalazioni**. Le segnalazioni si
  gestiscono nell'editor, voce **Segnalazioni**: pubblica come avviso, metti una foto nella
  galleria della scheda, correggi, archivia (cancellando anche le foto).
  Per ogni segnalazione arriva un'**email** da GitHub (vedi il punto 5 di `LEGGIMI.md`).
  Finché il campo è vuoto il modulo resta nascosto.
- **Sostieni la guida**: incolla il tuo link PayPal.me (es. `https://paypal.me/tuonome`),
  Satispay, Ko-fi o simili; compare un pulsante in fondo alle pagine.
- **Statistiche anonime** con [GoatCounter](https://www.goatcounter.com) (gratuito per progetti
  non commerciali, senza cookie, nessun banner necessario):
  1. registrati su goatcounter.com e scegli un codice, es. `monti-martani` (se GoatCounter
     manda un'email di conferma, aprila);
  2. nell'editor incolla il codice, oppure l'indirizzo delle statistiche
     (`https://monti-martani.goatcounter.com`) o il codice `<script>` che GoatCounter
     suggerisce: l'editor tiene solo il codice. Poi **Salva e pubblica**;
  3. dopo la pubblicazione apri il sito da un altro dispositivo: entro un minuto la visita
     compare su `https://<codice>.goatcounter.com` (pagine più viste, paesi, dispositivi,
     provenienza). Le visite da browser con blocco della pubblicità (es. Brave, uBlock)
     possono non essere contate;
  4. per mostrare sul sito il **contatore** (icona con l'occhio: visite di tutta la guida in
     fondo a ogni pagina, visite della scheda accanto al grado) attiva su GoatCounter
     *Settings → «Allow adding visitor counts on your website»*. I numeri arrivano da
     `https://<codice>.goatcounter.com/counter/…json` e si aggiornano ogni qualche ora; senza
     la spunta, senza rete o con zero visite l'icona resta nascosta.
- **Google**: il sito pubblica `sitemap-index.xml` e dati strutturati per ogni via. Per essere
  indicizzati più in fretta:
  1. apri [Google Search Console](https://search.google.com/search-console), aggiungi una
     proprietà **Prefisso URL** con l'indirizzo del sito;
  2. scegli la verifica **Tag HTML**, copia solo il valore di `content="…"` nel campo
     dell'editor e salva; dopo la pubblicazione premi **Verifica**;
  3. in **Sitemap** invia `sitemap-index.xml`.

## Novità per gli utenti

Ogni aggiornamento importante ha un file in `src/content/novita/` (es. `2026-12-v2-3.yaml`):
versione, data, titolo e un elenco di frasi brevi (`**grassetto**` permesso). Chi aveva già
usato la guida vede il riassunto **una volta sola** alla prima apertura dopo l'aggiornamento;
tutte le novità sono nella pagina `/novita/`. Una voce con `requires: segnalazioni` compare solo
quando il modulo delle segnalazioni è attivo; con `requires: salite` solo se «Le mie salite» è
attiva; con `requires: dove` solo se in home c'è «Dove vado oggi?». Ricorda di aggiornare anche l'**Edizione** in
`src/content/guida/info.yaml`.

## Benvenuto e «Come si usa»

Alla prima apertura della Home un riquadro dice che cosa contiene la guida; si chiude una volta
per tutte (`src/components/IntroDialog.astro`). Per farlo rivedere a tutti, per esempio se ne
cambi il testo, alza `INTRO_VERSION` in `src/lib/intro.js`. La prima parte di «Come si usa»
(`src/components/HowToStart.astro`) presenta i settori e spiega come si leggono le schede: numeri,
foto ed esempi vengono dai contenuti e si aggiornano da soli.

## Aggiornare la guida senza editor

Tutti i contenuti sono file di testo in `src/content/`. Si possono modificare anche direttamente
da GitHub (icona ✏️ sul file → **Commit changes**): dopo circa 2 minuti il sito si aggiorna da solo.

| Cosa | Dove | Formato |
|---|---|---|
| Vie e falesie | `src/content/vie/<id>.yaml` | un file per scheda; il nome del file è l'indirizzo (`/via/<id>/`) |
| Capitoli introduttivi | `src/content/capitoli/<id>.md` | intestazione YAML + testo Markdown |
| Settori | `src/content/settori/<id>.yaml` | nome, esposizione, avvicinamento |
| Pin della mappa | `src/content/punti/<id>.yaml` | settori e parcheggi con coordinate |
| Copertina, autore, bibliografia, personalizzazione (nome dell'app, colore, barra, icona, parti del sito) | `src/content/guida/info.yaml` | icona dell'app: immagine in `src/content/guida/` |
| Foto | `src/assets/foto/` | JPG/PNG a piena risoluzione: le versioni leggere vengono create in automatico |

### Aggiungere una nuova via

1. Copia un file esistente in `src/content/vie/` (es. `assalto-rocca.yaml`) con un nuovo nome,
   per esempio `nuova-via.yaml` (minuscole e trattini).
2. Modifica i campi. I principali:
   - `type`: `multipitch` oppure `falesia`
   - `sector`: `penna-rocca`, `colle-zannuto` oppure `monte-eolo`
   - `difficultyLevel`: `facile`, `medio` oppure `difficile`
   - `protectionCategory`: `sport` oppure `trad`
   - `ordine`: posizione nell'elenco (le vie esistenti usano 10, 20, 30…)
   - `hidden: true` (facoltativo): scheda nascosta, salvata ma fuori dalla guida finché non si
     toglie la riga (vedi «Schede nascoste» nella parte sull'editor)
   - `gps`: `lat` e `lng` in gradi decimali, `note` facoltativa
   - per le multipitch: `pitches` (tiri) e lo schizzo in `sketchParts`, una o più parti con
     coordinate `x` 0–240 e `y` 0–230: `photo` (foto di sfondo con `zoom` e spostamento `ox`/`oy`
     in %), `route` (linea della via, punti `[x, y]` dal basso), `lines` (varianti, discesa, via di
     fuga), `stations` (attacco, soste con `pitchIndex` = tiro che chiudono, calate con `rappel`),
     `marks` (simboli), `crux` (passi chiave) e `wall` (disegno della parete: `zones` di roccia,
     ombra, vegetazione e ghiaione, `lines` e `labels` con le scritte); `sketchStyle` per l'aspetto della linea;
     `descentTrack` per il sentiero di discesa sulla mappa (punti `[lat, lng]`).
     Conviene usare l'editor
   - per le falesie: `season`, `altitude` e `cragRoutes` (con `sectorTag`, il settore della via,
     e `topo`, la linea della via sulla foto del settore: vedi `src/lib/topo.js`);
     `cragSectors` facoltativo per i dati dei settori (`name`, `gps`, `exposure`, `sun`,
     `approachTime`, `approach`, `photo`): vedi `src/lib/crag-sectors.js`
3. Per una foto: caricala in `src/assets/foto/` e scrivi
   `photo: { src: ../../assets/foto/nome-file.jpg, caption: Didascalia }`.

### Se qualcosa è sbagliato

Prima di pubblicare, ogni modifica viene **controllata automaticamente**: campi obbligatori,
valori ammessi, foto esistenti, settori validi, link interni. Se c'è un errore la pubblicazione
si ferma, **il sito resta alla versione precedente** e nella scheda **Actions** del repository
compare il messaggio con il file e il campo da correggere, ad esempio:

```
vie → assalto-rocca: difficultyLevel: Invalid enum value. Expected 'facile' | 'medio' | 'difficile', received 'semplice'
vie/assalto-rocca.yaml: il settore "penna-rocka" non esiste (settori validi: colle-zannuto, monte-eolo, penna-rocca)
```

Per modifiche più grandi conviene lavorare su un ramo e aprire una pull request: i controlli
girano anche lì, senza pubblicare nulla.

---

## Indirizzi del sito

- `/` — Home e mappa
- `/introduzione/` (ancore `#premessa`, `#storia`, …)
- `/vie/` — elenco, filtrabile con `?settore=<id>` e `?q=<testo>`
- `/via/<id>/` — scheda di una via
- `/via/<id>/stampa/` — scheda da stampare (A4; non indicizzata da Google)
- `/via/<id>/scheda-<id>.pdf` — la stessa scheda in PDF, creata dopo la build da
  `tools/make-pdfs.mjs` (vedi «Per sviluppatori»)
- I vecchi link della versione 2.2 (`#/via/<id>`) vengono reindirizzati automaticamente.

## Funzionamento offline

- Alla prima visita il service worker salva sul dispositivo **tutte le pagine**, la grafica e i font.
- Le foto si salvano man mano che si guardano, oppure tutte insieme con il pulsante
  **"Scarica foto per l'offline"** nella home.
- A ogni pubblicazione il service worker cambia versione da solo e gli utenti ricevono gli
  aggiornamenti alla prima apertura con connessione.
- I progressi (vie salite con data, compagni e ruolo, tiri spuntati) restano nel browser
  dell'utente; «Esporta le mie salite» ne fa una copia (file JSON, versione 2).

---

## Per sviluppatori

Richiede Node.js 20+ (consigliato 22).

```bash
npm install
```

```bash
npm run dev       # server di sviluppo su http://localhost:4321/arrampicare-monti-martani/
```

```bash
npm run build     # genera dist/, le schede in PDF e controlla link e file della PWA
```

Le **schede in PDF** (`dist/via/<id>/scheda-<id>.pdf`) le crea `tools/make-pdfs.mjs`: apre ogni
scheda da stampare in un browser senza finestra (quello dei test, oppure Google Chrome, già
presente su GitHub Actions) e la salva in A4. I PDF già fatti si riusano finché la scheda non
cambia (`node_modules/.cache/schede-pdf`, conservata anche tra le pubblicazioni): di solito se
ne rifà solo uno. `SKIP_PDF=1 npm run build` salta i PDF (build più veloce in locale).
Sul telefono la pagina di stampa passa il PDF al menu di condivisione del sistema (Web Share
con file: «Salva su File», «Stampa», WhatsApp…); altrove il pulsante lo scarica. Il service
worker chiede il PDF sempre alla rete (senza rete usa l'ultima copia scaricata).

```bash
npm run preview   # serve dist/ in locale (il service worker funziona su localhost)
```

```bash
npm run build:icons   # rigenera le icone da tools/build-icons.mjs
```

### Test

```bash
npm test              # test unitari + test nel browser (richiede una build: npm run build)
```

- `tests/unit/` (node:test): geometria dello schizzo, lettura/scrittura dei file, controlli
  dell'editor su tutti i contenuti reali, cifratura dell'accesso.
- `tests/e2e/` (Playwright): sito pubblico da smartphone (filtri, schede, lightbox, offline) ed
  editor completo con un **GitHub simulato** (`tests/e2e/github-mock.js`): nessuna chiamata a
  GitHub, il file di accesso vero non viene usato.
- I test leggono numeri e nomi dai file di contenuto: aggiungere o modificare vie con l'editor
  non li rompe.
- In GitHub Actions girano dopo la build e **prima della pubblicazione**: se uno fallisce il sito
  non viene aggiornato e il rapporto si scarica dalla pagina dell'esecuzione (*rapporto-test*).
- I salvataggi dell'editor che cambiano solo dati (`src/content/`, `src/assets/foto/`) saltano i
  test nel browser per pubblicare in circa un minuto: restano la build con lo schema dei dati, il
  controllo dei link e i test unitari che verificano tutte le schede. Le pull request e una corsa
  ogni notte fanno sempre tutti i test.
- Prima esecuzione in locale: `npx playwright install chromium`.

### Struttura

| Percorso | Contenuto |
|---|---|
| `src/content.config.ts` | Schema e controlli dei contenuti |
| `src/content/`, `src/assets/foto/` | Contenuti e foto |
| `src/pages/` | Pagine: home, introduzione, elenco, scheda via, 404 |
| `src/layouts/`, `src/components/` | Layout comune, scheda nell'elenco, foto ottimizzata |
| `src/scripts/` | JavaScript lato browser: progressi, filtri, mappa, PWA |
| `src/admin/`, `src/pages/admin/` | Editor (Preact): accesso cifrato, client GitHub, moduli, mappa, schizzo |
| `src/lib/sketch.js`, `src/lib/sketch-render.js` | Geometria e disegno SVG dello schizzo, gli stessi per guida ed editor |
| `src/lib/data.js` | Lettura dei contenuti e controlli incrociati; `getRoutes()` lascia fuori le schede nascoste (`hidden: true`) e tutte le pagine del sito lo usano |
| `src/lib/sun.js`, `src/lib/weather.js`, `src/lib/sorting.js` | Sole sulla parete, meteo Open-Meteo, ordinamento dell'elenco |
| `src/lib/horizon.js`, `src/admin/components/HorizonField.jsx` | Montagne intorno alla parete: nell'editor il pulsante «Calcola l'orizzonte» scarica le quote [TINITALY](https://tinitaly.pi.ingv.it/) (INGV, celle di 10 m, CC BY 4.0, solo Italia) e salva nella scheda 72 angoli (`horizon`); sole, «Dove vado oggi?» e condizioni della roccia contano il sole solo sopra quel profilo. Nelle vie lunghe due profili: attacco e uscita |
| `src/lib/completeness.js` | Lista di controllo «scheda completa» dell'editor |
| `src/lib/ascents.js`, `src/lib/backup.js` | Salite con data, compagni e ruolo; diario; copia di sicurezza |
| `src/lib/pdf.js`, `src/lib/diary-pdf.js` | PDF scritto nel browser senza librerie (testo, linee, logo in JPEG); PDF del diario delle salite con il logo della guida |
| `src/lib/where-places.js`, `src/lib/where-today.js` | «Dove vado oggi?»: i posti della guida e il giudizio del giorno (sole sulla parete, meteo, pioggia dei giorni prima, stagione, avvisi) e le vie adatte a chi guarda (niente vie già spuntate, il suo grado o poco più, prima le più belle) |
| `src/lib/rock-conditions.js`, `src/scripts/rock-weather.js`, `src/scripts/rock-strip.js`, `src/scripts/rock-page.js` | Condizioni della roccia ora per ora (asciutta o bagnata, condensa, temperatura della roccia, aderenza, ore migliori) in «Dove vado oggi?» e nella pagina della via. Calcolo delle condizioni con il metodo di [Grip Conditions](https://www.gripconditions.com/progetto), usato con il permesso dell'autore, Giorgio Pesenti, solo senza scopo di lucro. In più l'avviso delle colate sul calcare e la correzione della pioggia (Personalizza la guida → Zona e mappa) |
| `src/lib/method-doc.js`, `public/docs/metodologia-condizioni-roccia.pdf`, `tools/metodologia/` | Documento del metodo delle condizioni della roccia (PDF, rifatto con gli strumenti di `tools/metodologia/`). La guida lo collega da sola nella finestra del perché di «Dove vado oggi?» («Come è calcolato»), in fondo al riquadro «Condizioni della roccia» delle schede e in «Come si usa», con pagine e peso letti dal file. Si apre a parte; senza rete, se non è mai stato aperto, compare un avviso (e il service worker risponde con una pagina «Senza rete» invece della pagina bianca). Senza il file, nessun collegamento |
| `src/lib/rock-observations.js`, `src/components/RockAsk.astro`, `src/components/RockObsForm.astro`, `src/scripts/rock-obs.js`, `src/admin/components/RockObs.jsx` | «Com'era la roccia?»: chi è stato in falesia dice com'era la roccia, con giorno e ora (anche dopo, fino a 14 giorni prima). Il telefono manda anche il calcolo della guida per quell'ora; il servizio delle segnalazioni salva tutto nell'archivio `roccia/osservazioni-AAAA.jsonl` del ramo `segnalazioni`. Nell'editor, Segnalazioni → Roccia osservata, il confronto tra previsto e osservato e il file CSV per Grip Conditions. Solo con il servizio delle segnalazioni attivo; sul sito le risposte non compaiono |
| `src/lib/stations.js`, `tools/stazioni-meteo.mjs`, `.github/workflows/stazioni-meteo.yml`, `src/admin/components/Stations.jsx` | Stazioni meteo vere a confronto con il modello e dentro il calcolo della roccia. Ogni 3 ore il workflow «Stazioni meteo» scarica da [MeteoHub](https://meteohub.agenziaitaliameteo.it) (Agenzia ItaliaMeteo, dati aperti CC BY) le misure degli ultimi giorni delle stazioni vicine al centro della mappa e, per gli stessi punti e ore, il modello di Open-Meteo usato dalla guida; salva tutto nel ramo `stazioni-meteo` (un file per mese più `riepilogo.json`; il sito non viene ripubblicato). Scrive anche `recenti.json`: le ultime 3 settimane ora per ora di ogni stazione e la **correzione automatica della pioggia** (misurata ÷ modello sugli ultimi 60 giorni, partendo dalla correzione scelta come se valesse 20 mm di pioggia, al massimo 0,1 al giorno, solo fra ×1 e ×2,5 e con almeno 15 mm e 8 ore di pioggia). Il telefono (`src/scripts/rock-weather.js`) scarica quel file, ci aggiunge le ultime ore in diretta e con `mixStations` porta le misure sul punto del meteo: media pesata con 1 ÷ distanza² delle stazioni entro 15 km (il modello conta come una stazione a 8 km), temperatura portata alla quota (−0,65 °C ogni 100 m), umidità dal punto di rugiada; il vento delle ore passate è quello del modello moltiplicato per il rapporto misurato ÷ modello delle stazioni che lo misurano (nelle 3 ore prima e dopo, fra ×0,4 e ×2,5, con la stessa media pesata: le stazioni in valle non dicono quanto soffia sulla parete, ma se il modello sbaglia); sole e previsione restano di Open-Meteo. Con «Correzione della pioggia: Automatica» (`rainAuto`) la pioggia prevista usa la correzione calcolata. Nell'editor, Personalizza la guida → Zona e mappa, il confronto della pioggia e la correzione suggerita, da applicare con un tocco. Serve solo la rete di stazioni («Stazioni meteo per il confronto», es. `dpcn-umbria`): vuota = nessuna raccolta. Per lanciarlo subito: Actions → Stazioni meteo → Run workflow |
| `src/scripts/stations-live.js`, `src/pages/stazioni.astro` | Pioggia misurata in diretta: il telefono chiede a MeteoHub (che risponde anche ai browser) gli ultimi 3 giorni delle stazioni vicine, in una sola richiesta al massimo ogni 20 minuti, e la tiene in memoria per l'uso senza rete. In Home il riquadro «Pioggia misurata» (24 ore / 3 giorni), nella pagina della falesia le due stazioni più vicine, in `/stazioni/` la mappa con un bollino per stazione. Compare solo con la rete di stazioni impostata. Nell'editor, sotto il confronto, la mappa «Dove sbaglia di più» e la tabella con la spunta «Usa»: le stazioni tolte vanno in `stationExclude` e non contano per la correzione suggerita |
| `src/lib/radar.js`, `src/scripts/radar.js` | Radar della pioggia nella mappa delle stazioni (pulsante «Radar»): tessere della [Protezione Civile](https://radar.protezionecivile.it/) (piattaforma Radar-DPC, licenza CC BY-SA, citare «Radar-DPC») chieste direttamente dal telefono, senza chiavi. Linguetta «Radar»: prodotto SRI (intensità della pioggia), parametro `TIME` per l'ora, un'immagine ogni 10 minuti sulle ultime 24 ore o su un giorno fino a ~10 giorni fa, ▶ per le 2 ore prima. Linguetta «Pioggia caduta»: prodotti `srt1`…`srt24` (totale di 1–24 ore). Dettaglio circa 1 km. Le tessere non passano dalla copia offline: senza rete il pulsante non c'è |
| `src/scripts/home-radar.js`, `src/scripts/radar-boost.js` | Radar in Home: il pulsante «Radar» sulla mappa in alto lo accende e lo spegne (SRI), con una barra sotto la mappa; quando piove sulle pareti compare la scritta «Piove su N pareti su M», che lo accende se la tocchi (▶ sulle 2 ore prima, «Ultime 24 ore» → `stazioni/#radar`, ✕). Chi decide se piove: il servizio delle segnalazioni (`worker/segnalazioni`, indirizzo `/radar?p=lat,lng;…`) legge il radar sopra i settori, perché il telefono non può chiederlo alla Protezione Civile (niente CORS); senza servizio resta solo il pulsante. `radar-boost.js`: filtro SVG che rende visibile la pioggia debole, quasi trasparente nelle immagini originali |
| `tools/radar-pareti.mjs` | Registro della pioggia del radar: nel workflow «Stazioni meteo» chiede al servizio WMS della Protezione Civile (GetFeatureInfo, prodotto SRT1) la pioggia di ogni ora sopra i settori della guida e sopra le stazioni e la salva nel ramo `stazioni-meteo`, cartella `radar/` (un file per mese). Il server la tiene solo una settimana e il telefono non può chiederla (niente CORS): servirà a confrontarla con le stazioni e poi a usarla nel calcolo della roccia |
| `src/lib/share-day.js` | Giornata da mandare ai compagni: tutta dentro il link (`…/salite/#giornata=…`), senza server |
| `src/lib/transfer.js`, `src/scripts/transfer.js` | «Passa a un altro dispositivo»: le salite in un link (`…/salite/#salite=…`, compresso), in più codici QR letti con la fotocamera o nel file della copia; unione che tiene conto di quando è cambiata ogni via (le vie tolte restano tolte) |
| `src/lib/postcard.js` | Cartolina della salita: testi e disegno su canvas (storia 1080×1920 o quadrata), JPEG creato nel browser |
| `tracce/` | Tracce GPX del catalogo dell'editor (senza orari): non fanno parte del sito |
| `worker/segnalazioni/` | Servizio Cloudflare delle segnalazioni (non fa parte del sito) |
| `integrations/` | Generazione del service worker (`sw.js`) a fine build |
| `public/` | Icone predefinite dell'app (il manifest lo crea `src/pages/manifest.webmanifest.ts`) |
| `tools/` | Generatore di icone, controllo del sito |
| `tests/`, `playwright.config.js` | Test unitari e nel browser |
| `.github/workflows/deploy.yml` | Build, controlli e pubblicazione su GitHub Pages |
| `.github/workflows/stazioni-meteo.yml` | Raccolta delle stazioni meteo per il calcolo della roccia e il confronto della pioggia (ogni 3 ore; vedi sopra) |

### Pubblicazione

Il workflow pubblica su GitHub Pages a ogni push su `main`.
Impostazione richiesta (una volta): **Settings → Pages → Build and deployment → Source: GitHub Actions**.
Con un dominio personalizzato indirizzo e percorso vengono ricavati automaticamente.

### Usare il codice per un'altra guida

Indirizzo del sito, repository dell'editor e nomi dei dati salvati sul telefono si ricavano da
soli dal repository (`site-config.mjs`): una copia in un altro repository funziona senza
cambiare il codice.

- **`guida.config.json`** → `storageId`: il prefisso dei dati sul telefono (spunte, tema, copie
  offline). Due guide pubblicate dallo stesso indirizzo `utente.github.io` devono averne uno
  diverso, perché lì il telefono tiene i dati insieme. Se il file manca si usa il nome del
  repository. Questa guida usa `martani`, il nome di sempre.
  **Non cambiarlo dopo la pubblicazione**: chi usa la guida perderebbe spunte e preferenze.

## Licenza

- **Codice** (sito, editor, strumenti): Creative Commons CC0 1.0 Universal, pubblico dominio —
  vedi `LICENSE`.
- **Testi della guida** (cartella `src/content/`): Creative Commons Attribuzione – Non
  commerciale 4.0 (CC BY-NC 4.0) — vedi `LICENSE-CONTENUTI.md`.
- **Foto** (`src/assets/foto/`): dei rispettivi autori, indicati nelle didascalie.
- **Librerie usate**: ognuna con la sua licenza (vedi `package.json`). Il convertitore delle foto
  HEIC (`heic-to`, con libheif) è LGPL-3.0: si scarica a parte, solo quando serve.
  I codici QR si creano con `qrcode-generator` (MIT) e si leggono con `jsqr` (Apache-2.0),
  scaricato solo quando il browser non sa leggerli da solo.

# Arrampicare nei Monti Martani — Guida Interattiva

Guida open source (CC0) all'arrampicata nei Monti Martani (Terni / Cesi): 22 vie multipitch,
7 falesie, capitoli introduttivi illustrati e mappa degli accessi.

È una **web app installabile (PWA)**: si consulta da desktop e smartphone, si aggiunge alla
schermata Home con la sua icona e **funziona anche senza connessione**.

## Contenuto del repository

| Percorso | Cosa contiene |
|---|---|
| `index.html` | La guida: dati (`introChapters`, `routesData`, `sectorsData`, `defaultMapLocations`) e interfaccia |
| `edit.html` | Editor visuale: modifica capitoli, schede e immagini ed esporta un nuovo `index.html` |
| `images/` | Foto, mappe di accesso e tracciati delle vie |
| `manifest.webmanifest` | Nome, colori e icone dell'app installata |
| `sw.js` | Service worker: salva la guida sul dispositivo per l'uso offline |
| `assets/css/app.css` | CSS generato da Tailwind (non modificare a mano: vedi sotto) |
| `assets/js/pwa.js` | Stato offline, pulsante "Installa", download delle foto per l'offline |
| `assets/icons/` | Favicon e icone per iPhone/Android, generate da `tools/build-icons.mjs` |
| `assets/vendor/`, `assets/fonts/` | Leaflet e font ospitati localmente (nessun CDN esterno) |
| `src/tailwind.css`, `tailwind.config.js` | Sorgenti del CSS |
| `tools/` | Script di build (icone, copia librerie) |

## Indirizzi delle schermate

Ogni schermata ha un link proprio, condivisibile, e il tasto "indietro" funziona:

- `#/` — Home e mappa
- `#/introduzione` oppure `#/introduzione/<id-capitolo>`
- `#/vie` oppure `#/vie?settore=penna-rocca` (`colle-zannuto`, `monte-eolo`)
- `#/via/<id-via>` — es. `#/via/assalto-rocca`

Lo strumento per spostare i pin della mappa è nascosto agli utenti: si attiva aprendo
`index.html?calibra`.

## Pubblicazione

Il sito è statico: basta pubblicare i file così come sono, ad esempio con **GitHub Pages**
(Settings → Pages → Branch `main`, cartella `/`). Il service worker e l'installazione come app
richiedono HTTPS (GitHub Pages lo fornisce) oppure `localhost`.

Per provarlo in locale:

```bash
npm run serve
```

e apri http://localhost:8080.

## Aggiornare la guida

1. **Testi, vie e immagini**: usa `edit.html` (o modifica direttamente gli array in `index.html`),
   metti le nuove foto in `images/` e fai il commit.
2. **Rilascio**: se hai cambiato `index.html`, gli utenti ricevono la nuova versione alla prima
   apertura con connessione. Se hai cambiato CSS, JS, icone o librerie, incrementa `VERSION`
   in `sw.js`.
3. **Classi Tailwind nuove** in `index.html`/`edit.html`: rigenera il CSS (vedi sotto).

## Build (solo per chi modifica grafica, icone o librerie)

Richiede Node.js 18+.

```bash
npm install
```

```bash
npm run build:css     # rigenera assets/css/app.css dopo modifiche alle classi Tailwind
```

```bash
npm run build:icons   # rigenera tutte le icone da tools/build-icons.mjs
```

```bash
npm run build:vendor  # ricopia Leaflet e font da node_modules
```

I file generati sono inclusi nel repository, così il sito funziona senza dover eseguire la build.

## Licenza

Creative Commons CC0 1.0 Universal — vedi `LICENSE`.

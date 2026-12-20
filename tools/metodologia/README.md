# Metodologia delle condizioni della roccia

Questa cartella serve a rifare il documento
**`public/docs/metodologia-condizioni-roccia.pdf`** (35 pagine, A4), che spiega tutto il calcolo delle
condizioni della roccia della guida: da dove vengono i dati meteo, come entrano le misure delle stazioni,
le formule ora per ora, il giudizio dei giorni ed esempi veri del dicembre 2026. Il documento basta a un
terzo per rifare il calcolo da solo.

Dopo la pubblicazione il PDF si apre a
`https://lorenzoditullio-source.github.io/arrampicare-monti-martani/docs/metodologia-condizioni-roccia.pdf`.
Non entra nel pacchetto per l'uso senza rete (il service worker salta i `.pdf`), quindi non pesa sul telefono
di chi non lo apre.

Calcolo delle condizioni con il metodo di [Grip Conditions](https://www.gripconditions.com/progetto)
(Giorgio Pesenti), usato con il permesso dell'autore in una guida senza scopo di lucro.

## Che cosa c'è

| File | A che cosa serve |
| --- | --- |
| `pagine/*.html`, `pagine/stile.css` | Il testo del documento, in sette parti. I numeri non sono scritti a mano: sono segnaposto `{{...}}` che `build.cjs` riempie. |
| `dati/storico.json` | Il meteo del modello (Open-Meteo, archivio delle previsioni) dal 25/11 al 15/12/2026 nel punto centrale della guida: 504 ore, le stesse 15 grandezze che chiede l'app, più alba e tramonto. |
| `dati/recenti.json`, `dati/riepilogo.json` | Le misure delle stazioni e il confronto modello/stazioni come li scrive il workflow «Stazioni meteo», al giro del 16/12/2026 alle 10:04 UTC (vedi «Il giro del 16 dicembre» più sotto). |
| `figure/orizzonte-*.svg` | I cinque disegni dell'orizzonte del §8.4 (sezione, riquadri di quote, linea, 72 direzioni, panorama con il sole). Sono disegni fissi, non dipendono dai dati. |
| `replica.cjs` | Il calcolo riscritto da zero seguendo **solo** le formule del documento. |
| `esempi.cjs` | Calcola tutti i numeri degli esempi con il codice vero della guida (`src/lib/`) e li confronta con `replica.cjs`. Scrive `dati/esempi.json`. |
| `partenza.cjs` | Prova quanto conta il punto di partenza inventato del calcolo (acqua e temperatura della roccia 21 giorni prima). Scrive `dati/partenza.json`. |
| `build.cjs` | Monta il documento, disegna le figure, controlla i fatti scritti nel testo, calcola l'indice con le pagine vere e stampa il PDF. |
| `rifinitura.py` | Segnalibri e dati del PDF (autore, argomento, parole chiave). |
| `rifai-recenti.cjs` | Rifà `dati/recenti.json` e `dati/riepilogo.json`. Di solito non serve (vedi più sotto). |
| `out/` | File di lavoro (`metodologia.html`, `indice.json`, `prova.pdf`). Non è salvata in git. |

## Che cosa serve

- **Node.js** e le dipendenze del repository (`npm ci` nella cartella del repository): `build.cjs` stampa
  con il Chromium di Playwright.
- **Python 3** con **pypdf** (`pip install pypdf`).
- **poppler** (`pdftotext` e `pdfinfo`): servono per controllare l'indice e il PDF finito.
- Il carattere **Inter** installato nel sistema. Senza, Chromium ne usa un altro e le pagine cambiano: il
  documento esce lo stesso, ma diverso da quello pubblicato. Per il codice usa JetBrains Mono, se c'è, oppure
  il carattere a spaziatura fissa del sistema.

## Come si rifà il PDF

I comandi si lanciano dalla cartella del repository, uno dopo l'altro.

1. I numeri degli esempi, con il codice della guida:

   ```bash
   node tools/metodologia/esempi.cjs
   ```

2. La prova del punto di partenza:

   ```bash
   node tools/metodologia/partenza.cjs
   ```

3. Il documento:

   ```bash
   node tools/metodologia/build.cjs
   ```

Alla fine `build.cjs` scrive `indice controllato: … voci alle pagine giuste`, il numero di segnalibri e di
pagine, e l'indice con le pagine.

### I controlli

Il PDF esce solo se tutto torna. `build.cjs` si ferma con `Controllo fallito: …` quando:

- il calcolo della guida e la replica del documento danno risultati diversi (meteo delle ore, simulazione
  delle due pareti, giudizio dei giorni, correzione della pioggia). Vuol dire che il codice è cambiato e il
  documento non lo descrive più: vanno aggiornate le formule nelle pagine e in `replica.cjs`;
- un fatto scritto nel testo non corrisponde più ai numeri: per esempio le ore di pioggia dell'11 dicembre,
  la finestra buona della parete sud il 12 dicembre o le ore del grafico;
- una voce dell'indice non è alla pagina giusta.

Il PDF va rifatto ogni volta che cambia il calcolo (`src/lib/rock-conditions.js`, `src/lib/stations.js`,
`src/lib/where-today.js`) o il testo delle pagine. Quando cambia anche il numero della versione della guida,
va aggiornato a mano in `pagine/00-copertina.html`.

## Il giro del 16 dicembre

Gli esempi usano le misure delle stazioni come erano al giro del workflow «Stazioni meteo» del 16/12/2026
alle 10:04 UTC (commit `f291b56` del ramo `stazioni-meteo`), ma rielaborate con le regole della v. 2.13:

- la stazione di San Gemini, che MeteoHub pubblica due volte con coordinate quasi uguali, conta una volta sola;
- la pioggia di un'ora a cui mancano pochi minuti di misure non va più persa (San Gemini, 11/12/2026,
  dalle 7 alle 8 ora italiana: 4,6 mm).

Così il documento mostra i numeri come li calcola la guida adesso. Per rifare questi due file:

```bash
git fetch origin stazioni-meteo
```

```bash
node tools/metodologia/rifai-recenti.cjs /percorso/dei/blocchi
```

Lo script usa i commit `f291b56` e `334e292` del ramo `stazioni-meteo` e i blocchi grezzi di MeteoHub
scaricati il 16/12/2026 (un file per blocco di 12 ore). I blocchi non sono salvati in git: vanno messi in
`tools/metodologia/grezzi/` oppure indicati come nel comando sopra.

## Da dove vengono i dati

- `dati/storico.json`: [Open-Meteo.com](https://open-meteo.com), licenza CC BY 4.0. È la risposta di
  `https://historical-forecast-api.open-meteo.com/v1/forecast` con `latitude=42.608`, `longitude=12.607`,
  `timezone=Europe/Rome`, `timeformat=unixtime`, `start_date=2026-11-25`, `end_date=2026-12-15`, le grandezze
  orarie `temperature_2m, relative_humidity_2m, dew_point_2m, precipitation, precipitation_probability,
  snowfall, snow_depth, wind_speed_10m, wind_gusts_10m, wind_direction_10m, cloud_cover, shortwave_radiation,
  direct_normal_irradiance, diffuse_radiation, freezing_level_height` e quelle giornaliere `sunrise, sunset`.
- `dati/recenti.json` e `dati/riepilogo.json`: Dati: MeteoHub – Agenzia ItaliaMeteo (CC BY).

## Licenze

- Il documento (testo e figure) è sotto CC BY-NC 4.0, come i contenuti della guida
  (vedi `LICENSE-CONTENUTI.md`).
- Gli script sono sotto CC0 1.0, come il resto del codice (vedi `LICENSE`).
- I dati meteo restano sotto le loro licenze, scritte qui sopra.

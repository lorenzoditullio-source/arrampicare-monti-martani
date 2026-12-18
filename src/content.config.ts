// =====================================================================
// SCHEMA DEI CONTENUTI
// Ogni file in src/content/ viene controllato qui durante la build:
// se manca un campo obbligatorio, un valore non è tra quelli ammessi,
// una foto non esiste o un settore non è definito, la build si ferma
// con un messaggio che indica file e campo da correggere.
// =====================================================================
import { defineCollection, reference, z } from 'astro:content';
import { glob } from 'astro/loaders';
import { ACCENT_NAMES } from './lib/theme.js';
import { PHOTO_SHIFT_MAX } from './lib/sketch.js';
import { OVERALL_GRADES, COMMITMENT, BOLT_SCALES } from './lib/route-info.js';

// Profilo dell'orizzonte (src/lib/horizon.js): 72 angoli, scritti «12,12.5,…» o come elenco
const profiloOrizzonte = z.preprocess(v => (typeof v === 'string' ? v.split(',').map(Number) : v), z.array(z.number().min(0).max(90)).length(72));
const testo = z.string().trim().min(1);

// Una foto con didascalia. `src` è il percorso relativo al file, es.
// ../../assets/foto/penna-rocca-profilo.jpg
const foto = (image: () => z.ZodTypeAny) =>
  z.object({
    src: image(),
    caption: z.string().default(''),
  });

const settori = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/settori' }),
  schema: z.object({
    ordine: z.number(),
    code: testo,
    name: testo,
    shortName: testo,
    exposure: testo,
    approachTime: testo,
    parkingName: testo,
    // Presentazione del settore in cima all'elenco vie (paragrafi separati da una riga vuota;
    // **grassetto** e *corsivo*) e avvertenza facoltativa nel riquadro giallo
    description: z.string().default(''),
    warning: z.string().default(''),
  }),
});

const punti = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/punti' }),
  schema: z.object({
    ordine: z.number(),
    kind: z.enum(['settore', 'parcheggio']),
    code: testo,
    title: testo,
    subtitle: z.string().default(''),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    sector: reference('settori').optional(),
    filterQuery: z.string().optional(),
  }),
});

const tiro = z.object({
  num: testo,
  grade: testo,
  length: z.string().default(''),
  bolts: z.string().default(''),
  desc: z.string().default(''),
});

const viaFalesia = z.object({
  name: testo,
  grade: testo,
  meters: z.string().default('-'),
  stars: z.string().default(''),
  sectorTag: z.string().optional(),
  // Linea della via sulla foto del suo settore: punti [x, y] in millesimi della foto,
  // dal piede alla catena (vedi src/lib/topo.js)
  topo: z.array(z.tuple([z.number().min(0).max(1000), z.number().min(0).max(1000)])).min(2).optional(),
});

const puntoSchizzo = z.object({
  x: z.number().min(0).max(240),
  y: z.number().min(0).max(230),
  label: z.string().default(''),
  pitchIndex: z.number().int().min(0).optional(),
});

// --- Schizzo della via (formato a parti) --------------------------------------
// Coordinate nello schizzo: x 0–240, y 0–230. Con la foto spostata o ingrandita
// il disegno può uscire dalla cornice (resta agganciato alla parete): lo si accetta
// entro tre volte la cornice e la parte fuori non si vede.
const cx = z.number().min(-480).max(720);
const cy = z.number().min(-460).max(690);
const punto = z.tuple([cx, cy]);
const fotoSchizzo = (image: () => z.ZodTypeAny) => z.object({
  src: image(),
  // 1 = la foto riempie la cornice; meno di 1 = foto intera con bande ai lati
  zoom: z.number().min(0.1).max(6).default(1),
  // spostamento in % della cornice (nuovo) oppure "punto fermo" in % (schede precedenti).
  // Con lo zoom al massimo su una foto molto larga lo spostamento arriva oltre il 1000%
  ox: z.number().min(-PHOTO_SHIFT_MAX).max(PHOTO_SHIFT_MAX).optional(),
  oy: z.number().min(-PHOTO_SHIFT_MAX).max(PHOTO_SHIFT_MAX).optional(),
  x: z.number().min(0).max(100).optional(),
  y: z.number().min(0).max(100).optional(),
});
const LATI = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'] as const;
// punti del disegno della parete: "x,y x,y …" (unità dello schizzo)
const puntiParete = z.string().regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?( -?\d+(\.\d+)?,-?\d+(\.\d+)?)*$/, 'punti del disegno della parete non validi');
const offsetEtichetta = z.tuple([z.number().min(-240).max(240), z.number().min(-230).max(230)]);
// Devono coincidere con MARK_TYPES e LINE_KINDS di src/lib/sketch.js (lo controlla un test)
const MARCHE = ['fix', 'espansione', 'chiodo', 'staz', 'albsosta', 'friend', 'clessidra', 'cuneo', 'spuntone', 'blocco', 'fessura', 'tetto', 'strapiombo', 'nicchia', 'forcella', 'albero', 'mugo', 'erba'] as const;
const LINEE = ['variante', 'discesa', 'fuga', 'nascosto', 'ferrata', 'canale', 'camino', 'diedro', 'colatoio', 'colata', 'cengia', 'placca'] as const;
const parteSchizzo = (image: () => z.ZodTypeAny) => z.object({
  label: z.string().default(''),
  photo: fotoSchizzo(image).optional(),
  // linea della via, dal basso verso l'alto
  route: z.array(punto).default([]),
  // varianti, discesa, via di fuga
  lines: z.array(z.object({
    kind: z.enum(LINEE),
    points: z.array(punto).min(2),
    // solo varianti, tutti facoltativi: con il nome hanno il bollino V1, V2… e compaiono
    // nell'elenco «Varianti» della scheda (from = sosta da cui parte, es. «S2»)
    name: z.string().optional(),
    grade: z.string().optional(),
    length: z.string().optional(),
    from: z.string().optional(),
    desc: z.string().optional(),
    // bollino «V1» sistemato a mano: lato (badgePos) o posizione rispetto a metà linea (badgeAt)
    badgePos: z.enum(LATI).optional(),
    badgeAt: offsetEtichetta.optional(),
  })).default([]),
  // attacco, soste (ognuna chiude il tiro pitchIndex, contando da 0) e calate in doppia
  stations: z.array(z.object({
    x: cx, y: cy,
    label: z.string().default(''),
    kind: z.enum(['attacco', 'sosta', 'calata']).default('sosta'),
    pitchIndex: z.number().int().min(0).optional(),
    rappel: z.string().optional(),
    anchor: z.string().optional(),
    // etichetta sistemata a mano: lato scelto, oppure posizione esatta (centro del testo
    // rispetto al pallino); senza nessuno dei due la guida sceglie il lato libero
    labelPos: z.enum(LATI).optional(),
    labelAt: offsetEtichetta.optional(),
  })).default([]),
  // n: quanti chiodi (solo per il chiodo normale: «P8»)
  marks: z.array(z.object({ x: cx, y: cy, type: z.enum(MARCHE), n: z.number().int().min(1).max(99).optional() })).default([]),
  crux: z.array(z.object({ x: cx, y: cy, grade: z.string().default('') })).default([]),
  // disegno della parete ricavato dalla foto: al posto della foto (normale), nascosto (off: true)
  // oppure insieme alla foto con un tasto per passare dall'una all'altro (show: entrambi;
  // start: disegno = la scheda si apre sul disegno invece che sulla foto)
  wall: z.object({
    // china: linee nel verso della roccia, tratteggio nell'ombra, alberelli nel bosco
    style: z.enum(['classico', 'scuro', 'china']).default('classico'),
    detail: z.number().int().min(1).max(3).default(2),
    // cespugli isolati sulla roccia: 0 nessuno, 1 pochi, 2 medi, 3 molti (senza: come detail)
    trees: z.number().int().min(0).max(3).optional(),
    off: z.boolean().optional(),
    show: z.enum(['entrambi']).optional(),
    start: z.enum(['disegno']).optional(),
    zones: z.array(z.object({ kind: z.enum(['veg', 'rock', 'mid', 'dark', 'scree']), pts: puntiParete })).default([]),
    lines: z.array(puntiParete).default([]),
    labels: z.array(z.object({ x: z.number(), y: z.number(), text: testo })).default([]),
    // solo china: profilo spesso contro il cielo e primo piano che sfuma sui bordi
    ridge: z.array(puntiParete).optional(),
    fade: z.boolean().optional(),
  }).optional(),
  // scritte dei tiri ("L2 · V+ · 25 m") sistemate a mano
  segLabels: z.array(z.object({
    pitchIndex: z.number().int().min(0),
    pos: z.enum(LATI).optional(),
    at: offsetEtichetta.optional(),
  })).default([]),
});
const aspettoSchizzo = z.object({
  width: z.number().int().min(1).max(5).default(3),
  dashed: z.boolean().default(true),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colore non valido').default('#f97316'),
  byGrade: z.boolean().default(false),
  labels: z.boolean().default(false),
  // barra dei tiri di corda a lato dello schizzo (tratti alterni neri e bianchi)
  pitchBar: z.boolean().default(false),
  // dimensione delle scritte e dei pallini delle soste (3 = normale; -1 e 0 = più piccole)
  textSize: z.number().int().min(-1).max(5).default(3),
  dotSize: z.number().int().min(-1).max(5).default(3),
  // dimensione dei simboli (fix, clessidre, tetti…)
  markSize: z.number().int().min(-1).max(5).default(3),
});

// Avviso sulle condizioni di una via (chiodatura rifatta, sentiero franato, divieti…)
const avviso = z.object({
  date: z.coerce.date(),
  level: z.enum(['info', 'attenzione', 'chiusa']).default('info'),
  text: testo,
  until: z.coerce.date().optional(),
});

const vie = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/vie' }),
  schema: ({ image }) => {
    const comuni = {
      ordine: z.number(),
      sector: reference('settori'),
      sectorLabel: testo,
      name: testo,
      openers: z.string().default(''),
      difficultyLevel: z.enum(['facile', 'medio', 'difficile']),
      length: z.string().default(''),
      pitchesCount: z.number().int().min(0).default(1),
      protectionType: z.string().default(''),
      protectionCategory: z.enum(['sport', 'trad']),
      exposure: z.string().default(''),
      gear: z.string().default(''),
      gps: z.object({
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
        note: z.string().optional(),
      }).default({}),
      photo: foto(image).optional(),
      gallery: z.array(foto(image)).default([]),
      summary: z.string().default(''),
      approach: z.string().default(''),
      descent: z.string().default(''),
      alerts: z.array(avviso).default([]),
      // Avvicinamento sulla mappa: parcheggio di partenza (id di un punto mappa di tipo
      // parcheggio), sentiero disegnato nell'editor ([lat, lng] dal parcheggio verso
      // l'attacco, che è il punto gps), tempo e dislivello scritti a mano.
      parking: z.string().optional(),
      approachTrack: z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).default([]),
      approachTime: z.string().default(''),
      approachGain: z.string().default(''),
      // Dati in più (tutti facoltativi: vuoti, nella scheda non si vedono)
      season: z.string().default(''), // periodo consigliato
      altitude: z.string().default(''), // quota (dell'attacco, per le vie lunghe)
      beauty: z.number().int().min(1).max(5).optional(), // bellezza, da 1 a 5 stelle
      rock: z.string().default(''), // tipo e qualità della roccia
      // inclinazione della parete, per il calcolo delle condizioni della roccia (vuota = verticale)
      inclination: z.enum(['placca', 'verticale', 'strapiombo']).optional(),
      // Orizzonte intorno alla parete, per il sole (src/lib/horizon.js): 72 angoli in gradi,
      // uno ogni 5° da nord in senso orario, calcolati nell'editor dalle quote TINITALY.
      // base = all'attacco; top = in uscita (vie lunghe, rise metri più in alto);
      // scale = correzione a mano in percento; quota = quota TINITALY del punto;
      // lat/lng = il punto usato nel calcolo (se le coordinate cambiano, l'editor avvisa).
      // Nel file i profili sono scritti su una riga: «12,12.5,…».
      horizon: z.object({
        base: profiloOrizzonte,
        top: profiloOrizzonte.optional(),
        rise: z.number().positive().optional(),
        scale: z.number().min(50).max(150).optional(),
        quota: z.number().optional(),
        lat: z.number().optional(),
        lng: z.number().optional(),
      }).optional(),
      checkedOn: z.coerce.date().optional(), // informazioni verificate il
      // Scheda nascosta (bozza): salvata, ma fuori dalla guida. Niente pagina, elenco,
      // mappa, ricerca, PDF, «Dove vado oggi?» né uso senza rete (vedi getRoutes in
      // src/lib/data.js). Si pubblica dall'editor con «Pubblica nella guida».
      hidden: z.boolean().default(false),
    };
    return z.discriminatedUnion('type', [
      z.object({
        type: z.literal('multipitch'),
        ...comuni,
        gradeMax: testo,
        gradeObbl: z.string().default(''),
        overallGrade: z.enum(OVERALL_GRADES as [string, ...string[]]).optional(), // F, PD, AD, D, TD, ED
        commitment: z.enum(COMMITMENT as [string, ...string[]]).optional(), // impegno complessivo I–VII
        boltScale: z.enum(BOLT_SCALES as [string, ...string[]]).optional(), // S1–S6, R1–R5
        wallHeight: z.string().default(''), // dislivello della parete
        firstAscentYear: z.number().int().min(1800).max(2100).optional(),
        rope: z.string().default(''), // corda consigliata
        belays: z.string().default(''), // come sono attrezzate le soste
        retreat: z.string().default(''), // ritirata a metà via
        climbTime: z.string().default(''),
        descentTime: z.string().default(''),
        // Sentiero di discesa disegnato sulla mappa ([lat, lng] dall'uscita della via in giù)
        descentTrack: z.array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])).default([]),
        // Schizzo: una o più parti (per le vie lunghe) e il suo aspetto.
        // Se una parte non ha la linea disegnata, lo schizzo unisce le soste.
        sketchParts: z.array(parteSchizzo(image)).default([]),
        sketchStyle: aspettoSchizzo.optional(),
        // Formato precedente (una sola parte): ancora letto, l'editor salva sketchParts
        svgPath: z.array(puntoSchizzo).default([]),
        route: z.array(z.tuple([z.number().min(0).max(240), z.number().min(0).max(230)])).default([]),
        sketchPhoto: fotoSchizzo(image).optional(),
        pitches: z.array(tiro).min(1, 'Una via multipitch deve avere almeno un tiro'),
      }),
      z.object({
        type: z.literal('falesia'),
        ...comuni,
        // Il grado minimo e massimo si calcolano dall'elenco vie (cragRoutes).
        // gradeMax serve solo se l'elenco è vuoto (es. "N.D." per una falesia dismessa).
        gradeMax: z.string().default(''),
        cragRoutes: z.array(viaFalesia).default([]),
        // Settori della falesia (facoltativi): posizione, esposizione, sole, tempo dal
        // parcheggio, indicazioni e foto. Le vie li indicano con sectorTag (stesso nome).
        // I settori scritti solo nelle vie compaiono lo stesso (vedi src/lib/crag-sectors.js).
        cragSectors: z.array(z.object({
          name: testo,
          gps: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
          exposure: z.string().default(''),
          sun: z.string().default(''), // ore di sole, es. «fino alle 13»
          approachTime: z.string().default(''), // dal parcheggio, es. «12 min»
          approach: z.string().default(''), // come arrivare al settore
          photo: foto(image).optional(),
        })).default([]).refine(
          list => new Set(list.map(s => s.name.trim().toLowerCase())).size === list.length,
          'Due settori della falesia hanno lo stesso nome',
        ),
      }),
    ]);
  },
});

const capitoli = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/capitoli' }),
  schema: ({ image }) =>
    z.object({
      ordine: z.number(),
      icon: z.string().default('📍'),
      title: testo,
      subtitle: z.string().default(''),
      images: z.array(foto(image)).default([]),
    }),
});

const guida = defineCollection({
  loader: glob({ pattern: 'info.yaml', base: './src/content/guida' }),
  schema: z.object({
    title: testo,
    shortTitle: testo,
    edition: testo,
    license: testo,
    author: testo,
    area: testo,
    tagline: testo,
    mapCenter: z.object({ lat: z.number(), lng: z.number(), zoom: z.number().int().min(1).max(18) }),
    bibliography: z.array(z.string()).default([]),
    // Indirizzo del servizio che riceve le segnalazioni dal modulo «Segnala un problema»
    // (vedi worker/segnalazioni/LEGGIMI.md): vuoto = modulo nascosto, resta l'email
    reportsUrl: z.union([z.string().url().startsWith('https://'), z.literal('')]).default(''),
    // Indirizzo a cui arrivano le segnalazioni degli utenti (pulsante "Segnala un errore")
    contactEmail: z.union([z.string().email(), z.literal('')]).default(''),
    // Link per le donazioni (es. https://paypal.me/nome): vuoto = pulsante nascosto
    donationUrl: z.union([z.string().url(), z.literal('')]).default(''),
    // Codice GoatCounter per le statistiche anonime (es. "monti-martani"): vuoto = disattivate
    goatcounter: z.string().regex(/^[a-z0-9-]*$/, 'solo lettere minuscole, numeri e trattini').default(''),
    // Codice di verifica di Google Search Console (meta google-site-verification)
    googleSiteVerification: z.string().default(''),
    // --- Personalizzazione (editor: «Personalizza la guida») ---
    // Nome dell'app sul telefono (sotto l'icona): vuoto = "Guida <titolo breve>"
    appName: z.string().default(''),
    // Messaggio pronto del pulsante «Condividi la guida»: vuoto = testo generico con l'area
    shareText: z.string().default(''),
    // Avvertenze: riga breve in ogni scheda e testo della pagina «Avvertenze» (vuoti = testi predefiniti)
    disclaimerShort: z.string().default(''),
    disclaimer: z.string().default(''),
    // Descrizione breve per Google e per la scheda dell'app: vuoto = testo generico con l'area
    description: z.string().default(''),
    // Colore principale (pulsanti, richiami) e barra in alto
    accent: z.enum(ACCENT_NAMES).default('arancio'),
    header: z.enum(['scuro', 'chiaro']).default('scuro'),
    // roccia della zona, per le condizioni della roccia in «Dove vado oggi?» (una scheda può
    // dire la sua nel campo «Roccia»: «Granito», «Arenaria»…)
    rockType: z.enum(['granito', 'gneiss', 'calcare', 'conglomerato', 'arenaria']).default('calcare'),
    // correzione della pioggia del modello meteo per le condizioni della roccia (1 = nessuna;
    // nei Martani il modello stimava circa metà della pioggia misurata dalle stazioni)
    // (anche un valore fissato dalla correzione automatica, es. 1.72)
    rainFactor: z.number().min(0.5, 'almeno 0,5').max(3, 'al massimo 3').default(1),
    // correzione automatica: la calcola il workflow «Stazioni meteo» confrontando la pioggia
    // misurata con quella del modello (serve stationNetwork); rainFactor resta il valore di
    // partenza e quello usato se il calcolo non è disponibile
    rainAuto: z.boolean().default(false),
    // rete di stazioni meteo di MeteoHub (es. «dpcn-umbria») da confrontare con il modello per
    // scegliere la correzione della pioggia (workflow «Stazioni meteo»): vuoto = nessuna raccolta
    stationNetwork: z.string().regex(/^[a-z0-9_-]*$/, 'solo lettere minuscole, numeri e trattini').default(''),
    // stazioni lasciate fuori dal confronto della pioggia (nomi come nel riepilogo)
    stationExclude: z.array(z.string().min(1)).default([]),
    // Icona dell'app: immagine quadrata in src/content/guida/ (vuoto = icona della guida)
    icon: z.string().regex(/^[\w.-]*\.(png|jpe?g|webp)$|^$/i, 'immagine png, jpg o webp').default(''),
    // Parti del sito da mostrare
    sections: z.object({
      map: z.boolean().default(true),        // mappa della home
      whereToday: z.boolean().default(true), // «Dove vado oggi?» in home (proposte con sole e meteo)
      alerts: z.boolean().default(true),     // avvisi sulle condizioni in home
      climbs: z.boolean().default(true),     // «Le mie salite» e spunte
      offline: z.boolean().default(true),    // «Scarica tutto per l'offline»
      report: z.boolean().default(true),     // «Segnala un errore» (serve anche l'email)
      donations: z.boolean().default(true),  // «Sostieni la guida» (serve anche il link)
      visits: z.boolean().default(true),     // contatore delle visite (servono le statistiche)
    }).default({}),
  }),
});

// Novità della guida: una scheda per ogni aggiornamento, mostrata una volta a chi torna
// a usare la guida e nella pagina «Novità». Una voce con `requires: segnalazioni` compare
// solo se il modulo delle segnalazioni è attivo (indirizzo nella guida); con
// `requires: salite` solo se è attiva la parte «Le mie salite»; con `requires: dove`
// solo se in Home c'è «Dove vado oggi?».
const novita = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/novita' }),
  schema: z.object({
    version: testo,
    date: z.coerce.date(),
    title: testo,
    items: z.array(z.union([testo, z.object({ text: testo, requires: z.enum(['segnalazioni', 'salite', 'dove']) })])).min(1),
  }),
});

export const collections = { settori, punti, vie, capitoli, guida, novita };

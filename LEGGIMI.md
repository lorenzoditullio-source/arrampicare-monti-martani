# Stazioni meteo a confronto con il modello

Dati raccolti dal workflow «Stazioni meteo» (tools/stazioni-meteo.mjs) e mostrati nell'editor,
in Personalizza la guida → Zona e mappa → Correzione della pioggia.

- Misure: MeteoHub, Agenzia ItaliaMeteo (dati aperti CC BY), rete `dpcn-umbria`.
- Modello: Open-Meteo (archivio delle previsioni, lo stesso modello usato dalla guida).

Un file per mese (`AAAA-MM.jsonl`), una riga per stazione e ora (UTC, ora che finisce):

| campo | significato |
| --- | --- |
| h | ora UTC («2026-12-14T09» = dalle 08 alle 09) |
| s, la, lo | stazione: nome, latitudine, longitudine |
| po, pm | pioggia dell'ora in mm: misurata, modello |
| to, tm | temperatura in °C alle ore esatte: misurata, modello |
| uo, um | umidità relativa in %: misurata, modello |
| z | quota del terreno nel punto della stazione (m, dal modello) |

`riepilogo.json`: confronto degli ultimi 60 giorni e correzione della pioggia suggerita.

`recenti.json`: le ultime 3 settimane ora per ora di ogni stazione usata (po, to, uo: una lista
per stazione, dalla prima ora `from`), la quota (z) e la correzione automatica della pioggia
(factor: valore, stima, dati usati e storia giorno per giorno). Lo scarica il telefono per
calcolare le condizioni della roccia con le misure al posto del modello.

# Pioggia del radar sopra pareti e stazioni

Registrata dal workflow «Stazioni meteo» (tools/radar-pareti.mjs) con il servizio WMS della
Protezione Civile: prodotto SRT1, pioggia caduta in un'ora stimata dal radar, dettaglio 1 km.
Dati: «Radar-DPC – Protezione Civile» (CC BY-SA 4.0). Il server la tiene circa una settimana,
per questo si salva qui.

Un file per mese (`AAAA-MM.jsonl`), una riga per punto e ora:

| campo | significato |
| --- | --- |
| h | ora UTC («2026-12-19T09» = dalle 08 alle 09, come le stazioni) |
| s, la, lo | punto: nome del settore o della stazione, latitudine, longitudine |
| r | pioggia dell'ora in mm stimata dal radar (null = il radar non ha il dato) |

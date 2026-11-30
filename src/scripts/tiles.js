// Mappe di base usate dal sito (Home e avvicinamenti): sentieri e satellite.
// crossOrigin: i server rispondono con CORS, così le copie salvate per l'offline
// occupano il loro peso reale (le risposte "opache" contano circa 100 volte di più).
export const LAYERS = {
  topo: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    options: {
      maxZoom: 17,
      crossOrigin: true,
      // Dicitura richiesta da OpenTopoMap (opentopomap.org/about, "Verwendung")
      attribution: 'Dati: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | Mappa: © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    },
  },
  sat: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { maxZoom: 18, crossOrigin: true, attribution: '© Esri, Maxar, Earthstar Geographics' },
  },
};

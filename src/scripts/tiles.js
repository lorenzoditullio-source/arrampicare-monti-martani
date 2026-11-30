// Mappe di base usate dal sito (Home e avvicinamenti): sentieri e satellite
export const LAYERS = {
  topo: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    options: { maxZoom: 17, attribution: '© OpenStreetMap, SRTM | OpenTopoMap' },
  },
  sat: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { maxZoom: 18, attribution: '© Esri, Maxar, Earthstar Geographics' },
  },
};

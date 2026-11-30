// Scelta di coordinate su una mappa (Leaflet), con posizione del telefono.
import { useEffect, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import { Button, Icon, icons } from './ui.jsx';

export const TILE_LAYERS = {
  topo: { url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', options: { maxZoom: 17, attribution: '© OpenStreetMap, SRTM | OpenTopoMap' } },
  sat: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', options: { maxZoom: 18, attribution: '© Esri, Maxar, Earthstar Geographics' } },
};

const r4 = n => Math.round(n * 10000) / 10000;

export function useGeolocation() {
  const [state, setState] = useState({ busy: false, error: '' });
  const locate = onPos => {
    if (!navigator.geolocation) { setState({ busy: false, error: 'Il dispositivo non fornisce la posizione' }); return; }
    setState({ busy: true, error: '' });
    navigator.geolocation.getCurrentPosition(
      p => { setState({ busy: false, error: '', accuracy: Math.round(p.coords.accuracy) }); onPos(r4(p.coords.latitude), r4(p.coords.longitude), p.coords.accuracy); },
      err => setState({ busy: false, error: err.code === 1 ? 'Permesso di posizione negato' : 'Posizione non disponibile' }),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };
  return [state, locate];
}

export function GpsPickerDialog({ lat, lng, center, onPick, onClose }) {
  const el = useRef(null);
  const map = useRef(null);
  const marker = useRef(null);
  const [pos, setPos] = useState(typeof lat === 'number' && typeof lng === 'number' ? [lat, lng] : null);
  const [geo, locate] = useGeolocation();

  useEffect(() => {
    const start = pos || [center.lat, center.lng];
    map.current = L.map(el.current, { center: start, zoom: pos ? 16 : center.zoom });
    L.tileLayer(TILE_LAYERS.topo.url, TILE_LAYERS.topo.options).addTo(map.current);
    const icon = L.divIcon({ className: '', html: '<div style="width:28px;height:28px;border-radius:999px;background:#c2410c;border:3px solid #fff;box-shadow:0 0 0 4px rgba(194,65,12,.35),0 3px 10px rgba(0,0,0,.4)"></div>', iconSize: [28, 28], iconAnchor: [14, 14] });
    marker.current = L.marker(start, { icon, draggable: true });
    if (pos) marker.current.addTo(map.current);
    marker.current.on('dragend', e => { const p = e.target.getLatLng(); setPos([r4(p.lat), r4(p.lng)]); });
    map.current.on('click', e => {
      const p = [r4(e.latlng.lat), r4(e.latlng.lng)];
      marker.current.setLatLng(p).addTo(map.current);
      setPos(p);
    });
    setTimeout(() => map.current && map.current.invalidateSize(), 50);
    return () => { map.current.remove(); map.current = null; };
  }, []);

  const useMine = () => locate((la, ln) => {
    marker.current.setLatLng([la, ln]).addTo(map.current);
    map.current.setView([la, ln], 17);
    setPos([la, ln]);
  });

  return (
    <div role="dialog" aria-modal="true" aria-label="Scegli il punto sulla mappa" class="fixed inset-0 z-[1200] bg-stone-950/70 flex items-end sm:items-center justify-center sm:p-6">
      <div class="bg-white w-full sm:max-w-3xl h-[92vh] sm:h-[80vh] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden">
        <div class="flex items-center justify-between gap-3 p-4 border-b border-stone-200">
          <div>
            <h2 class="text-base font-extrabold">Scegli il punto sulla mappa</h2>
            <p class="text-xs text-stone-500">Tocca la mappa o trascina il segnaposto</p>
          </div>
          <Button onClick={onClose} aria-label="Chiudi"><Icon d={icons.x} size={16} /></Button>
        </div>
        <div ref={el} class="flex-1 bg-[#efeae1]" />
        <div class="p-4 border-t border-stone-200 flex flex-wrap gap-2 items-center justify-between">
          <span class="font-mono text-sm">{pos ? `${pos[0].toFixed(4)}, ${pos[1].toFixed(4)}` : 'Nessun punto scelto'}</span>
          <div class="flex flex-wrap gap-2">
            <Button variant="blue" onClick={useMine} disabled={geo.busy}><Icon d={icons.locate} size={16} />{geo.busy ? 'Cerco…' : 'La mia posizione'}</Button>
            <Button variant="primary" disabled={!pos} onClick={() => onPick(pos[0], pos[1])}>Usa questo punto</Button>
          </div>
          {geo.error && <p role="alert" class="w-full text-sm text-rose-800">{geo.error}</p>}
        </div>
      </div>
    </div>
  );
}

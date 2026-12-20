// Il radar della Protezione Civile disegna la pioggia debole quasi trasparente (2–3 mm all'ora
// hanno un'opacità del 10–15%): sulla mappa non si vedrebbe. Un filtro SVG rende più coprenti
// i colori deboli; dove non piove resta trasparente, la pioggia forte non cambia.
// Si usa con la classe .rb-layer (vedi global.css).
export function radarBoost() {
  if (document.getElementById('rb-boost')) return;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  svg.innerHTML = '<filter id="rb-boost" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncA type="linear" slope="4" intercept="-0.04"/></feComponentTransfer></filter>';
  document.body.appendChild(svg);
}

import type { Map as MapLibreMap } from 'maplibre-gl';
import { DARK_MAP, LIGHT_MAP, type MapPaint } from './radar-map-style';

// Small repeat tiles follow the actual water and woodland polygons. No extra tile service.
function texture(map: MapLibreMap, kind: 'water' | 'wood') {
  const id = 'ep-' + kind;
  if (map.hasImage(id)) return id;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 128;
  const ctx = tile.getContext('2d')!;
  ctx.scale(2, 2);
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  if (kind === 'water') {
    ctx.strokeStyle = 'rgba(245,253,255,.55)';
    for (const [x, y] of [[8, 9], [39, 28], [17, 47]]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 4, y - 2, x + 8, y);
      ctx.quadraticCurveTo(x + 12, y + 2, x + 16, y);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = 'rgba(46,125,92,.38)';
    for (const [x, y] of [[9, 7], [42, 18], [22, 43], [55, 49]]) {
      for (const [dx, dy, radius] of [[0, 0, 2], [4, 4, 1.4], [-3, 5, 1]]) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  map.addImage(id, ctx.getImageData(0, 0, 128, 128), { pixelRatio: 2 });
  return id;
}

export function addGeography(map: MapLibreMap, paint: MapPaint[]) {
  if (!map.getSource('openmaptiles')) return;
  const before = map.getStyle().layers.find(l => l.type === 'line' && l['source-layer'] === 'transportation')?.id;
  map.addLayer({ id: 'ep-shore', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: { 'line-color': LIGHT_MAP.waterOutline, 'line-opacity': .7,
      'line-width': ['interpolate', ['linear'], ['zoom'], 9, .6, 15, 2.4] },
  }, before);
  paint.push({ layer: 'ep-shore', property: 'line-color', day: LIGHT_MAP.waterOutline, night: DARK_MAP.waterOutline });
  for (const kind of ['water', 'wood'] as const) {
    map.addLayer({ id: 'ep-grain-' + kind, type: 'fill', source: 'openmaptiles',
      'source-layer': kind === 'water' ? 'water' : 'landcover',
      filter: kind === 'wood' ? ['==', ['get', 'class'], 'wood'] : ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-pattern': texture(map, kind),
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 9, .18, 12, .56, 15, .34, 17, 0] },
    }, before);
  }
}

/** Use route codes from the actual network. MapLibre reserves space for station labels first. */
export function addRouteShields(map: MapLibreMap, codes: string[], colors: Record<string, string>) {
  for (const code of codes) {
    const id = 'ep-line-' + code;
    if (map.hasImage(id) || !colors[code]) continue;
    const tile = document.createElement('canvas');
    tile.width = 84;
    tile.height = 60;
    const ctx = tile.getContext('2d')!;
    ctx.scale(3, 3);
    ctx.beginPath();
    ctx.roundRect(1, 1, 26, 18, 6);
    ctx.fillStyle = colors[code];
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = ['BR', 'Y', 'O'].includes(code) ? '#251b0b' : '#ffffff';
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, 14, 10.5);
    map.addImage(id, ctx.getImageData(0, 0, 84, 60), { pixelRatio: 3 });
  }
  map.addLayer({ id: 'metro-codes', type: 'symbol', source: 'metro-network', minzoom: 10,
    filter: ['in', ['get', 'lineId'], ['literal', codes]],
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 520,
      'icon-image': ['concat', 'ep-line-', ['get', 'lineId']], 'icon-rotation-alignment': 'viewport',
      'icon-pitch-alignment': 'viewport', 'icon-padding': 43,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 10, .85, 13, 1] },
  });
}

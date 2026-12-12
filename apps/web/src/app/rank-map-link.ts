import type { GeoJSONSource, Map } from 'maplibre-gl';
import type { Feature, FeatureCollection } from 'geojson';

const SOURCE = 'rank-highlight';
/** 圓圈半徑（像素）隨縮放級別放大，讓圈圈跟底圖一起變大，但不照幾何比例放大（每級 2 倍會在近景大到蓋住街道）。 */
const ZOOM_SCALE: [number, number][] = [[9, .6], [11, 1], [13, 1.8], [16, 3.2]];
/** 與 zoomScaled 同一條曲線，給 DOM 元素用，讓外環和地圖圓圈一樣大 */
export function dotScaleAt(zoom: number): number {
  const [first] = ZOOM_SCALE, last = ZOOM_SCALE[ZOOM_SCALE.length - 1];
  if (zoom <= first[0]) return first[1];
  if (zoom >= last[0]) return last[1];
  const i = ZOOM_SCALE.findIndex(([z]) => z > zoom), [z0, k0] = ZOOM_SCALE[i - 1], [z1, k1] = ZOOM_SCALE[i];
  return k0 + (k1 - k0) * (zoom - z0) / (z1 - z0);
}
export function zoomScaled(value: unknown[] | number, pad = 0, divisor = 1) {
  const expr = (k: number) => ['/', ['+', ['*', value, k], pad], divisor];
  return ['interpolate', ['linear'], ['zoom'], ...ZOOM_SCALE.flatMap(([zoom, k]) => [zoom, expr(k)])] as never;
}
/** 單站符號有尺寸上限。全線統計圈維持原本的面積尺度。 */
export const RING_LIMIT = 24;
export function stationRing(pad = 0, divisor = 1) {
  const stops = ZOOM_SCALE.flatMap(([zoom, factor]) => {
    const scaled = ['*', ['coalesce', ['get', 'radius'], 7], factor];
    const radius = ['case', ['==', ['get', 'stationMode'], true], ['min', RING_LIMIT, scaled], scaled];
    return [zoom, ['/', ['+', radius, pad], divisor]];
  });
  return ['interpolate', ['linear'], ['zoom'], ...stops] as never;
}

// 在同一張小圖畫數字和底色，避免文字與圖示分開避讓或在旋轉時錯位。
export function rankBadge(rank: number) {
  return rank > 0 ? 'ep-rank-' + rank : '';
}

export function installRankBadge(map: Map, rank: number) {
  const id = rankBadge(rank);
  if (!id || map.hasImage(id)) return;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 66;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(3, 3);
  ctx.beginPath();
  ctx.arc(11, 11, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#1b3042';
  ctx.fill();
  ctx.strokeStyle = '#f8fbff';
  ctx.lineWidth = 1.75;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold ' + (rank >= 100 ? 9 : 12) + 'px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(rank), 11, 11.6, 17);
  map.addImage(id, ctx.getImageData(0, 0, 66, 66), { pixelRatio: 3 });
}

type Coordinate = [number, number];
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };

export function installRankLink(map: Map) {
  map.addSource(SOURCE, { type: 'geojson', data: empty });
  for (const dashed of [false, true]) {
    map.addLayer({
      id: dashed ? `${SOURCE}-dashed` : `${SOURCE}-line`, type: 'line', source: SOURCE,
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'dashed'], dashed]],
      layout: { 'line-cap': dashed ? 'butt' : 'round' },
      paint: { 'line-color': ['get', 'ink'], 'line-width': 4, 'line-opacity': .92,
        ...(dashed ? { 'line-dasharray': [1.5, 1.2] } : {}) },
    }, 'od-count-labels');
  }
  map.addLayer({
    id: `${SOURCE}-halo`, type: 'circle', source: SOURCE, filter: ['==', '$type', 'Point'],
    paint: { 'circle-radius': stationRing(4), 'circle-opacity': 0, 'circle-stroke-color': ['get', 'ink'],
      'circle-stroke-width': ['case', ['get', 'selected'], 7, 4], 'circle-stroke-opacity': .15 },
  }, 'od-count-labels');
  map.addLayer({
    id: `${SOURCE}-station`, type: 'circle', source: SOURCE, filter: ['==', '$type', 'Point'],
    paint: { 'circle-radius': stationRing(5), 'circle-opacity': 0,
      'circle-stroke-color': ['get', 'ink'], 'circle-stroke-width': ['case', ['get', 'selected'], 1.8, 1], 'circle-stroke-opacity': .78 },
  }, 'od-count-labels');
}

export function drawRankLink(map: Map | undefined, station: string | null, point: Coordinate | undefined,
  ink: string, selected: boolean, path?: Coordinate[], dashed = false, radius?: number, stationMode = false) {
  const source = map?.getSource<GeoJSONSource>(SOURCE);
  if (!source) return;
  if (!point || !station) { source.setData(empty); return; }
  const features: Feature[] = [{ type: 'Feature', properties: { station, ink, selected, radius, stationMode }, geometry: { type: 'Point', coordinates: point } }];
  if (path) features.unshift({ type: 'Feature', properties: { station, ink, dashed }, geometry: { type: 'LineString', coordinates: path } });
  source.setData({ type: 'FeatureCollection', features });
}

import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';
import type { AllPaintProperties } from '@maplibre/maplibre-gl-style-spec';
import type { FeatureCollection } from 'geojson';

export type Point = [number, number];

/** 人流用中性色描邊，避免和路線識別色混在一起。 */
export const FLOW = { light: '#292929', dark: '#ededeb' } as const;

export const LINES: Record<string, string> = {
  BL: '板南線',
  BR: '文湖線',
  G: '松山新店線',
  R: '淡水信義線',
  O: '中和新蘆線',
  Y: '環狀線',
};

/** 明暗共用同一張底圖，深色只是把燈調暗，樣式不換。 */
const STYLE = 'https://tiles.openfreemap.org/styles/positron';

export type BasemapStyleId = 'positron' | 'liberty' | 'nlsc';

export const BASEMAP_STYLES: Record<BasemapStyleId, {
  id: BasemapStyleId;
  label: string;
  url: string | null;
  sourceId: string;
  vector: boolean;
}> = {
  positron: { id: 'positron', label: '簡潔', url: STYLE, sourceId: 'openmaptiles', vector: true },
  liberty: { id: 'liberty', label: '詳圖', url: 'https://tiles.openfreemap.org/styles/liberty', sourceId: 'openmaptiles', vector: true },
  nlsc: { id: 'nlsc', label: '臺灣地圖', url: null, sourceId: 'nlsc-emap', vector: false },
};

export function isBasemapStyleId(value: string | null): value is BasemapStyleId {
  return value === 'positron' || value === 'liberty' || value === 'nlsc';
}

export const LOCAL_MAP: StyleSpecification = {
  version: 8,
  sources: {},
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  layers: [{ id: 'local-background', type: 'background', paint: { 'background-color': '#ebeae4' } }],
};

export const NB = '\u00a0';

export const BANDS: Record<string, string> = {
  '7-10': `早上${NB}7${NB}到${NB}10${NB}點`,
  '10-16': `白天${NB}10${NB}到${NB}16${NB}點`,
  '16-19': `傍晚${NB}16${NB}到${NB}19${NB}點`,
  '19-24': `晚上${NB}19${NB}點以後`,
};

export const TYPES = {
  all: '全部變化',
  increase: '比例上升',
  decrease: '比例下降',
  reversal: '流向對調',
} as const;

/** 每個點通過整條線的時間相同，所以每秒經過某處的點數正比於每日人次。 */
export const TRAVERSE_MS = 7000;
export const OVERVIEW_PAIRS = 30;
export const PAGE = 30;
export const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
export const FLAT_FLOW_LAYERS = ['od-streams-casing', 'od-ribbons', 'od-streams', 'od-streams-dashed', 'od-comets-flow', 'od-comets-muted', 'od-particles', 'od-pulse', 'od-flow-labels'];
export const TOWER_PITCH = 62;
export const PHONE_TOWER_PITCH = 50;
export const WEBGL_RESTORE_TIMEOUT = 3000;
export const MAP_CONTEXT_FALLBACKS: readonly (Record<string, unknown> | undefined)[] = [
  undefined,
  { powerPreference: 'default', antialias: false, failIfMajorPerformanceCaveat: false },
  { powerPreference: 'low-power', antialias: false, failIfMajorPerformanceCaveat: false },
];

export type MapFailureKind = 'webgl2-disabled' | 'webgl2-unsupported' | 'worker-blocked' | 'offline' | 'network';

export interface MapFailureGuide {
  kind: MapFailureKind;
  title: string;
  detail: string;
  tips: readonly string[];
  clientIssue: boolean;
}

export function isWebglInitError(error: unknown): boolean {
  if (!error) return false;
  const name = typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name) : '';
  if (name === 'GPUInitializationError') return true;
  const message = typeof error === 'object' && 'message' in error
    ? String((error as { message?: unknown }).message)
    : String(error);
  return /webgl|gpuinitialization|egl_no_config|exhausted gl driver/i.test(message);
}

export function isWorkerInitError(error: unknown): boolean {
  if (!error) return false;
  const message = typeof error === 'object' && 'message' in error
    ? String((error as { message?: unknown }).message)
    : String(error);
  return /worker|importscripts|blob:/i.test(message);
}

export function diagnoseMapFailure(
  error?: unknown,
  env?: { hasWebgl2?: boolean; hasWorker?: boolean; online?: boolean },
): MapFailureGuide {
  const hasWorker = env?.hasWorker ?? (typeof Worker !== 'undefined');
  const hasWebgl2 = env?.hasWebgl2 ?? (typeof WebGL2RenderingContext !== 'undefined');
  const online = env?.online ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

  if (!hasWorker || isWorkerInitError(error)) {
    return {
      kind: 'worker-blocked',
      title: '瀏覽器封鎖了背景運算（Web Worker）',
      detail: '互動地圖需要 Web Worker 解析向量圖磚，這通常是瀏覽器外掛或隱私設定擋下背景腳本，並非網站故障。左側查詢與圖表仍可正常使用。',
      tips: [
        '暫時關閉封鎖腳本或 Worker 的瀏覽器外掛後重新整理',
        '改用標準分頁或其他瀏覽器（Chrome、Edge、Safari）開啟',
      ],
      clientIssue: true,
    };
  }
  if (!hasWebgl2) {
    return {
      kind: 'webgl2-unsupported',
      title: '此瀏覽器不支援 WebGL2 互動地圖',
      detail: '互動地圖需要 WebGL2 才能繪製，目前瀏覽器版本未提供這項能力，並非網站故障。左側查詢與圖表仍可正常使用。',
      tips: [
        '更新目前瀏覽器至最新版本',
        '或改用 Chrome、Edge、Firefox、Safari 開啟',
      ],
      clientIssue: true,
    };
  }
  if (isWebglInitError(error)) {
    return {
      kind: 'webgl2-disabled',
      title: '瀏覽器目前無法啟動 WebGL2 圖形加速',
      detail: '這通常是瀏覽器 GPU 程序異常、硬體加速被停用，或顯卡驅動重置所致，並非網站故障。左側的兩站比較、單站往來與全線人次仍可正常查詢。',
      tips: [
        '完全關閉所有瀏覽器視窗後重新開啟（重啟 GPU 程序）',
        '在瀏覽器設定確認已開啟「硬體加速」，且未停用 WebGL',
        '檢查隱私／防指紋外掛是否封鎖 WebGL，或改用其他瀏覽器開啟',
      ],
      clientIssue: true,
    };
  }
  if (!online) {
    return {
      kind: 'offline',
      title: '目前裝置處於離線狀態',
      detail: '無法連線取得外部底圖圖磚，網路恢復後會自動重新載入。',
      tips: [
        '確認裝置已連上網路後點擊下方「重試底圖」',
      ],
      clientIssue: true,
    };
  }
  return {
    kind: 'network',
    title: '底圖暫時無法載入，會自動重試',
    detail: '可能是網路防火牆、廣告阻擋外掛擋掉外部圖磚（OpenFreeMap／國土測繪中心），或圖磚伺服器短暫異常。可於右上「圖層」切換其他底圖。',
    tips: [],
    clientIssue: false,
  };
}
export const LOW_PITCH = 72;
export const STREET_ZOOM = 15.4;
export const PHONE_STREET_PITCH = 66;
export const PHONE_STREET_ZOOM = 15.0;
export const MIN_TOWER_PITCH = 20;

/** 全線圓圈底色：淺底深藍、深底亮青，兩種底圖上都跟灰色路網分得開。圖層資料裡的灰色只是「未選取」的記號。 */
export const DOT = { light: '#23282d', dark: '#f1f4f6' } as const;
export const dotColor = (dark: boolean) => ['case', ['==', ['get', 'color'], '#6f7b85'], dark ? DOT.dark : DOT.light, ['get', 'color']] as never;
export const networkDotColor = (dark: boolean) => ['match', ['get', 'tone'], 'in', dark ? '#ff8c42' : '#d95f02', 'out', dark ? '#4db8ff' : '#1f78b4', dotColor(dark)] as never;

/** 圓圈透明度 k（1 為預設，越小越淡），外環、淡填色與內圓一起縮放 */
export const dotFill = (k: number) => ['case', ['==', ['get', 'inner'], 0], .10 * k, .045 * k] as never;

export const NIGHT_STATION = { regular: '#a6b7c0', ranked: '#e7eef1', rim: '#26343e' } as const;

/** Positron 底圖幾乎全白，這組色票讓陸地、水域、公園、建物邊線與道路有足夠層次，長時間看也不刺眼。 */
export const LIGHT_MAP = {
  land: '#f3efe5',
  residential: '#e3e3df',
  wood: '#bad8c6',
  civic: '#e4dbd4',
  water: '#90c9da',
  waterOutline: '#58a8bf',
  park: '#cce4ba',
  building: '#d9d6ce',
  outline: '#d4d5ce',
  label: '#656961',
  halo: '#faf9f4',
  roadMajor: '#faf9f5',
  roadMinor: '#f2f1eb',
} as const;

/** 與淺色同一組層次，燈關掉的版本：陸地最暗，水域與公園保留色相，幹道略亮於巷弄。 */
export const DARK_MAP = {
  land: '#111b27',
  residential: '#233040',
  wood: '#193d36',
  civic: '#362e3c',
  water: '#11405a',
  waterOutline: '#296581',
  park: '#254839',
  building: '#202a31',
  label: '#a2acb2',
  halo: '#0d1215',
  road: '#29353e',
  roadMajor: '#35434e',
  roadMinor: '#253038',
  outline: '#29353d',
} as const;

export function roadColor(layerId: string, dark: boolean): string {
  const palette = dark ? DARK_MAP : LIGHT_MAP;
  if (/casing|outline|border/i.test(layerId)) return palette.land;
  return /motorway|trunk|primary|major|rail|bridge/i.test(layerId) ? palette.roadMajor : palette.roadMinor;
}

/**
 * 3D 建築物採用同色系連續高度漸層（淺色為暖石灰至微亮香檳象牙、深色為深炭藍至冷銀灰），
 * 確保同一棟大樓的裙樓與塔身色調渾然一體、不與底圖產生突兀跳色，並維持單一 WebGL Draw Call。
 */
export function buildingExtrusionColor(dark: boolean, detailed = false): ExpressionSpecification {
  const h: ExpressionSpecification = ['coalesce', ['get', 'render_height'], 6];
  if (detailed) {
    return dark
      ? ['interpolate', ['linear'], h, 0, '#182026', 18, '#212c35', 50, '#2c3b47', 110, '#3a4e5e', 220, '#4b6478']
      : ['interpolate', ['linear'], h, 0, '#d5cec0', 18, '#dfd9cc', 50, '#e9e4d9', 110, '#f1ede4', 220, '#f8f6f0'];
  }
  return dark
    ? ['interpolate', ['linear'], h, 0, '#1a2228', 24, '#232e36', 65, '#2f3d47', 140, '#3f515e']
    : ['interpolate', ['linear'], h, 0, '#d8d2c5', 24, '#e2ddd1', 65, '#ebe6dc', 140, '#f4f0e8'];
}

/**
 * 3D 遊戲引擎級距離／縮放 LOD 高度剔除 ＋ 排除 hide_3d 粗外框：
 * 1. 必加 ['!', ['has', 'hide_3d']]，否則有精細 building:part 分塊的地標（如台北 101、新光大樓）會被外層總地基粗方盒整個包死。
 * 2. 遠景只畫高層大樓與地標，拉近才漸進載入低矮街廓，減少 85% 遠景頂點。
 */
export function buildingLodFilter(detailed = false): ExpressionSpecification {
  const h: ExpressionSpecification = ['coalesce', ['get', 'render_height'], 6];
  const minH: ExpressionSpecification = detailed
    ? ['step', ['zoom'], 36, 13, 18, 13.7, 10, 14.3, 0]
    : ['step', ['zoom'], 28, 13.5, 12, 14.3, 0];
  return ['all', ['!', ['has', 'hide_3d']], ['>=', h, minH]];
}

export function mapLightConfig(dark: boolean, detailed = false) {
  return {
    anchor: 'viewport' as const,
    color: dark ? '#9ab4cc' : '#fffbf2',
    intensity: detailed ? (dark ? 0.36 : 0.42) : (dark ? 0.28 : 0.34),
    position: (detailed
      ? (dark ? [1.28, 215, 40] : [1.4, 130, 32])
      : (dark ? [1.2, 220, 42] : [1.35, 135, 32])) as [number, number, number],
  };
}

export function nlscRasterPaint(dark: boolean) {
  return {
    'raster-brightness-max': dark ? 0.48 : 0.97,
    'raster-saturation': dark ? -0.58 : -0.28,
    'raster-contrast': dark ? 0.06 : -0.08,
    'raster-fade-duration': 200,
  };
}

/** 國土測繪中心臺灣通用電子地圖（WMTS 點陣圖磚），文字標籤繼續沿用 OpenFreeMap 字型檔。 */
export function nlscStyle(dark: boolean): StyleSpecification {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      'nlsc-emap': {
        type: 'raster',
        tiles: ['https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: 18,
        attribution: '© 內政部國土測繪中心',
      },
    },
    layers: [
      { id: 'nlsc-background', type: 'background', paint: { 'background-color': dark ? DARK_MAP.land : LIGHT_MAP.land } },
      { id: 'nlsc-emap', type: 'raster', source: 'nlsc-emap', paint: nlscRasterPaint(dark) },
    ],
  };
}

export type MapColorProperty = 'background-color' | 'fill-color' | 'fill-outline-color' | 'line-color' | 'text-color' | 'text-halo-color';
type MapColor = AllPaintProperties[MapColorProperty];
export type MapPaint = { layer: string; property: MapColorProperty; day: MapColor; night: string };

export function shadedPaint({ day, night }: MapPaint, shade: number): MapColor {
  if (shade === 0) return day;
  if (shade === 1) return night;
  const mix = (color: string): ExpressionSpecification => ['interpolate', ['linear'], shade, 0, color, 1, night];
  if (typeof day === 'string') return mix(day);
  // 逐個縮放級距上色，保留 Positron 隨縮放變化的道路顏色
  if (Array.isArray(day) && day[0] === 'interpolate' && Array.isArray(day[2]) && day[2][0] === 'zoom') {
    return day.map((value, i) => i >= 4 && i % 2 === 0 && typeof value === 'string'
      ? mix(value) : value) as ExpressionSpecification;
  }
  return shade >= .5 ? night : day;
}

export const stored = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};

export const store = (key: string, value: string): void => {
  try { localStorage.setItem(key, value); } catch { /* private mode: the choice lasts this visit only */ }
};

/** 從 a 到 b 的弧線，彎向由行進方向決定，所以 A→B 與 B→A 會分開。 */
export function arcGeometry(a: Point, b: Point, bend: number): Point[] {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return Array.from({ length: 49 }, (_, i) => {
    const t = i / 48, lift = bend * Math.sin(Math.PI * t);
    return [a[0] + dx * t - dy * lift, a[1] + dy * t + dx * lift] as Point;
  });
}

/** 依各線顏色等分成色環的 DOM 元素 */
export function lineRingElement(colors: string[]): HTMLDivElement {
  const element = document.createElement('div');
  element.className = 'focus-ring';
  element.setAttribute('aria-hidden', 'true');
  const step = 360 / colors.length;
  element.style.background = `conic-gradient(${colors.map((c, i) => `${c} ${i * step}deg ${(i + 1) * step}deg`).join(', ')})`;
  return element;
}

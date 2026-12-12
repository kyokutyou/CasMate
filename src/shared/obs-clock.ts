import { defaultCommonDesign, parseApplicationCommonDesign, type CommonDesign } from './obs-style';

export interface ClockOptions {
  mode: 'both' | 'date' | 'time';
  dateFormat: 'ymd' | 'japanese' | 'md';
  showWeekday: boolean;
  showSeconds: boolean;
  hourFormat: '12' | '24';
}

const motionPresets = [
  { id: 'astral', label: '星図儀', summary: '真鍮の環と星が巡る星図盤' },
  { id: 'flip', label: 'パタパタ時計', summary: '数字の札が一枚ずつめくれる機械式時計' },
  { id: 'tide', label: '潮の硝子', summary: 'ゆらめく波とクラゲを閉じ込めた海の時計' },
  { id: 'botanical', label: '花ごよみ', summary: '桜の花びらが舞う和紙の暦' },
  { id: 'rail', label: '深夜の発車標', summary: '駅の電光掲示板に浮かぶ琥珀色のドット文字' },
] as const;
export type ClockAnimation = (typeof motionPresets)[number]['id'];

export interface ClockDesign {
  animation?: ClockAnimation;
  style: CommonDesign;
  dateFontSize: number;
  dateColor: string;
  layout: 'row' | 'column';
}

export interface ClockSourceSize {
  width: number;
  height: number;
  animated?: true;
  /** Distance from the canvas edge to the compact viewport, accounting for painted effects. */
  top: number;
  right: number;
}

/** Stored verbatim in inputs registered before high-resolution clocks. */
export const compactClockCss = `.obs-clock {
  top: var(--clock-top) !important;
  right: var(--clock-right) !important;
  transform: scale(var(--clock-scale));
  transform-origin: top right;
}`;

export const clockDensities = [4, 2, 1] as const;
export const motionClockRasterLimit = { width: 1200, height: 560 } as const;
export function clockSourceCss(density: number) {
  return `.obs-clock {
  zoom: min(${density}, var(--clock-fit, ${density}));
  top: var(--clock-ink-top) !important;
  right: var(--clock-ink-right) !important;
}`;
}

/** Recover the original placement scale only from a stylesheet generated for a compact clock. */
export function storedClockDensity(stylesheet: string): number | undefined {
  for (const match of stylesheet.matchAll(/\.obs-clock \{\n {2}zoom: min\((\d+(?:\.\d+)?),/g)) {
    const density = Number(match[1]);
    if (density > 0 && density <= 4 && stylesheet.includes(clockSourceCss(density))) return density;
  }
}

export const defaultClockOptions: ClockOptions = {
  mode: 'both', dateFormat: 'ymd', showWeekday: true, showSeconds: false, hourFormat: '24',
};
const common = defaultCommonDesign();
export const defaultClockDesign: ClockDesign = {
  layout: 'column', dateFontSize: 24, dateColor: '#ffffff',
  style: { ...common, fontSize: 56, fontWeight: 600, backgroundOpacity: 0, edge: 24,
    paddingX: 4, paddingY: 4, radius: 0, lineHeight: 1.15, border: { ...common.border, enabled: false },
    textShadow: { ...common.textShadow, opacity: 70, blur: 4 } },
};

const base = defaultClockDesign.style;
const noShadow = { ...base.textShadow, enabled: false };
export const clockPresets: ReadonlyArray<{ id: string; label: string; summary: string; design: ClockDesign }> = [
  { id: 'simple', label: 'シンプル', summary: '透明背景に白い文字と黒い影', design: defaultClockDesign },
  { id: 'broadcast', label: '放送風', summary: '濃紺の横帯と水色の細枠', design: {
    layout: 'row', dateFontSize: 24, dateColor: '#bbebff',
    style: { ...base, fontSize: 44, backgroundColor: '#11283f', backgroundOpacity: 96, paddingX: 18, paddingY: 8,
      border: { enabled: true, width: 2, color: '#73c9e9', opacity: 100 }, textShadow: noShadow },
  } },
  { id: 'digital', label: 'デジタル', summary: '暗いパネルに緑の等幅数字', design: {
    layout: 'column', dateFontSize: 22, dateColor: '#a6f3bc',
    style: { ...base, fontFamily: 'Consolas', fontWeight: 400, textColor: '#85f39c', backgroundColor: '#101a15',
      backgroundOpacity: 96, radius: 6, paddingX: 16, paddingY: 10, textShadow: noShadow },
  } },
  { id: 'journal', label: '手帳風', summary: '生成りのカードにえんじ色の日付', design: {
    layout: 'column', dateFontSize: 24, dateColor: '#893d4c',
    style: { ...base, fontFamily: 'Yu Mincho', fontSize: 48, textColor: '#342c2a', backgroundColor: '#fff2da',
      backgroundOpacity: 98, radius: 16, paddingX: 20, paddingY: 12, textShadow: noShadow },
  } },
  ...motionPresets.map(preset => ({ ...preset, design: { ...defaultClockDesign, animation: preset.id } })),
];

function record(value: unknown, keys: string[], name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length ||
      keys.some(key => !Object.hasOwn(value, key))) throw new Error(`${name}の項目が正しくありません。`);
  return value as Record<string, unknown>;
}

export function validateClockOptions(value: unknown): ClockOptions {
  const { mode, dateFormat, showWeekday, showSeconds, hourFormat } = record(value, Object.keys(defaultClockOptions), '日時書式');
  if ((mode !== 'both' && mode !== 'date' && mode !== 'time') ||
      (dateFormat !== 'ymd' && dateFormat !== 'japanese' && dateFormat !== 'md') ||
      typeof showWeekday !== 'boolean' || typeof showSeconds !== 'boolean' || (hourFormat !== '12' && hourFormat !== '24')) {
    throw new Error('日付・時刻の表示形式が正しくありません。');
  }
  return { mode, dateFormat, showWeekday, showSeconds, hourFormat };
}

export function validateClockDesign(value: unknown): ClockDesign {
  const keys = Object.keys(defaultClockDesign);
  const hasAnimation = value !== null && typeof value === 'object' && Object.hasOwn(value, 'animation');
  if (hasAnimation) keys.push('animation');
  const { style, dateFontSize, dateColor, layout, animation } = record(value, keys, '日時のデザイン');
  const preset = hasAnimation ? motionPresets.find(item => item.id === animation) : undefined;
  if (hasAnimation && !preset) throw new Error('日時のアニメーションの種類が正しくありません。');
  if ((layout !== 'row' && layout !== 'column') || typeof dateFontSize !== 'number' ||
      !Number.isFinite(dateFontSize) || dateFontSize < 8 || dateFontSize > 200 ||
      typeof dateColor !== 'string' || !/^#[a-f0-9]{6}$/i.test(dateColor)) throw new Error('日時の配置・文字の設定が正しくありません。');
  return { layout, dateFontSize, dateColor, style: parseApplicationCommonDesign(style, '日時の外観'),
    ...(preset && { animation: preset.id }) };
}

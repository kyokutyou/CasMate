import { defaultClockDesign, type ClockDesign, type ClockSourceSize } from '../../shared/obs-clock';

export const motionFaceSize = { width: 600, height: 280 };

export function motionClockSize(fontSize: number) {
  const scale = fontSize / defaultClockDesign.style.fontSize;
  return { width: Math.ceil(motionFaceSize.width * scale), height: Math.ceil(motionFaceSize.height * scale) };
}

/** Measure the same flex layout, font fallback and line boxes used by the visible clock. */
export function measureClock(clock: HTMLElement, design: ClockDesign) {
  if (design.animation) {
    const edge = design.style.edge;
    const size: ClockSourceSize = { ...motionClockSize(design.style.fontSize), top: edge, right: edge, animated: true };
    return { size, top: 0, right: 0 };
  }
  const probe = clock.cloneNode(true) as HTMLElement;
  Object.assign(probe.style, { visibility: 'hidden', width: 'max-content', transform: 'none', zoom: '1' });
  clock.after(probe);
  try {
    const { style } = design;
    const ink = (axis: 'x' | 'y', direction: number) => {
      const stroke = style.outline.enabled ? style.outline.width / 2 : 0;
      const shadowExtent = (shadow: typeof style.cardShadow) => shadow.enabled && shadow.opacity > 0
        ? Math.max(0, shadow.blur * 1.5 + direction * shadow[axis]) : 0;
      return Math.ceil(Math.max(shadowExtent(style.cardShadow), stroke + shadowExtent(style.textShadow))) + 1;
    };
    const box = probe.getBoundingClientRect();
    const top = ink('y', -1), right = ink('x', 1);
    const size: ClockSourceSize = {
      width: Math.ceil(box.width) + right + ink('x', -1),
      height: Math.ceil(box.height) + top + ink('y', 1),
      top: Math.max(0, style.edge - top), right: Math.max(0, style.edge - right),
    };
    return { size, top, right };
  } finally { probe.remove(); }
}

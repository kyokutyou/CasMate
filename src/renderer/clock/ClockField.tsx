import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { ClockDesign } from '../../shared/obs-clock';

const weekdays = '日月火水木金土';
const samples = { digit: [...'0123456789'], weekday: [...weekdays], period: ['AM', 'PM'] };

export function ClockField({ part, value, design }: { part: 'date' | 'time'; value: string; design: ClockDesign }) {
  const field = useRef<HTMLSpanElement>(null);
  const fontSize = part === 'date' ? design.dateFontSize : design.style.fontSize;
  useLayoutEffect(() => {
    const node = field.current!;
    const probe = document.createElement('span');
    const font = getComputedStyle(node);
    Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre',
      fontFamily: font.fontFamily, fontSize: font.fontSize, fontWeight: font.fontWeight,
      fontVariantNumeric: font.fontVariantNumeric, fontSynthesis: font.fontSynthesis, letterSpacing: font.letterSpacing });
    const groups = Object.entries(samples).map(([group, values]) => {
      const stack = document.createElement('span');
      stack.style.display = 'inline-grid';
      for (const text of values) {
        const span = document.createElement('span');
        span.style.gridArea = '1 / 1';
        span.textContent = text;
        stack.append(span);
      }
      probe.append(stack);
      return { group, stack };
    });
    // Preset thumbnails can mount inside a hidden tab, where layout widths are unavailable.
    document.body.append(probe);
    try {
      // Computed widths are local CSS pixels, including inside a scaled editor preview.
      for (const { group, stack } of groups) {
        const width = parseFloat(getComputedStyle(stack).width);
        if (width > 0) node.style.setProperty('--clock-' + group, width + 'px');
      }
    } finally { probe.remove(); }
  }, [fontSize, design.style.fontFamily, design.style.fontWeight]);

  const slots: Array<{ text: string; width?: string }> = [];
  for (const token of value.match(/\d+|[AP]M|./gu) ?? []) {
    if (/^\d/.test(token)) {
      // Preserve the unpadded spelling while reserving the tens position.
      for (const digit of token.padStart(2, ' ')) slots.push({ text: digit.trim(), width: 'var(--clock-digit, 1ch)' });
    } else if (token === 'AM' || token === 'PM') slots.push({ text: token, width: 'var(--clock-period, 2em)' });
    else if (token.length === 1 && weekdays.includes(token) && slots.at(-1)?.text === '（') {
      slots.push({ text: token, width: 'var(--clock-weekday, 1em)' });
    } else slots.push({ text: token });
  }
  const style: CSSProperties = { fontSize, whiteSpace: 'pre', color: part === 'date' ? design.dateColor : undefined };
  return <span ref={field} className={'obs-clock-' + part} style={style}>{slots.map(({ text, width }, i) =>
    <span key={i} style={{ display: 'inline-block', width, verticalAlign: 'top', textAlign: 'center' }}>{text}</span>)}</span>;
}

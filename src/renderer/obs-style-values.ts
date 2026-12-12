import type { Shadow } from '../shared/obs-style';

export function rgba(color: string, opacity: number): string {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16));
  return `rgba(${channels.join(', ')}, ${opacity / 100})`;
}

export function fontFamily(name: string): string {
  if (name === 'system-ui') return 'system-ui, sans-serif';
  if (name === 'Yu Gothic UI') return '"Yu Gothic UI", "Meiryo", sans-serif';
  if (name === 'Consolas') return '"Consolas", "Courier New", monospace';
  if (name === 'Yu Mincho') return '"Yu Mincho", "MS PMincho", serif';
  // Font names are a single CSS string, including punctuation, controls and HTML closing tags.
  const escaped = [...name].map((character) => {
    if (character === '\\' || character === '"') return `\\${character}`;
    const code = character.charCodeAt(0);
    if (code <= 31 || code === 127 || character === '<' || character === '>') return `\\${code === 0 ? 'fffd' : code.toString(16)} `;
    return character;
  }).join('');
  return `"${escaped}", sans-serif`;
}

export function shadow(shadow: Shadow): string {
  return shadow.enabled ? `${shadow.x}px ${shadow.y}px ${shadow.blur}px ${rgba(shadow.color, shadow.opacity)}` : 'none';
}

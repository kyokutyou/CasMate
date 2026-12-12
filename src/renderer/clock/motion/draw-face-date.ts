// Keep the separators fixed when digits have proportional widths or the day/month has a blank tens place.
export function drawFaceDate(ctx: CanvasRenderingContext2D, text: string, x: number, baseline: number, size: number) {
  ctx.save();
  ctx.textAlign = 'center';
  for (const character of text) {
    const isDigitSlot = /[0-9\u2007]/u.test(character);
    const width = isDigitSlot ? size * 0.62 : character === '/' ? size * 0.45 : size;
    if (character !== '\u2007') ctx.fillText(character, x + width / 2, baseline);
    x += width;
  }
  ctx.restore();
}

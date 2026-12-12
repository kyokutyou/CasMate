import type { ReactionInsets, ReactionRegion, ReactionWindow } from './listener-reactions';

export const MIN_REACTION_VIEWPORT = 8;
export const MAX_REACTION_CANVAS_SIDE = 16384;
export const MAX_REACTION_CANVAS_AREA = 33554432;
const REGION_TOLERANCE = 1e-6;

export function outsideCaptureEdges(outer: ReactionRegion, inner: ReactionRegion): Array<keyof ReactionInsets> {
  const edges: Array<keyof ReactionInsets> = [];
  if (inner.x < outer.x - REGION_TOLERANCE) edges.push('left');
  if (inner.y < outer.y - REGION_TOLERANCE) edges.push('top');
  if (inner.x + inner.width > outer.x + outer.width + REGION_TOLERANCE) edges.push('right');
  if (inner.y + inner.height > outer.y + outer.height + REGION_TOLERANCE) edges.push('bottom');
  return edges;
}

// Only internal mappings may extend outside the canvas. Saved/manual regions stay clipped.
export function validCaptureRegion(r: ReactionRegion) {
  return [r.x, r.y, r.width, r.height, r.x + r.width, r.y + r.height].every(Number.isFinite)
    && r.width > 0 && r.height > 0 && r.x < 1 && r.y < 1 && r.x + r.width > 0 && r.y + r.height > 0;
}

export function reactionViewport(target: ReactionWindow, insets: ReactionInsets, canvasWidth: number, canvasHeight: number, region: ReactionRegion) {
  if (!validCaptureRegion(region)) return null;
  const width = target.width - insets.left - insets.right, height = target.height - insets.top - insets.bottom;
  const sourceWidth = canvasWidth * region.width, sourceHeight = canvasHeight * region.height;
  if (width < MIN_REACTION_VIEWPORT || height < MIN_REACTION_VIEWPORT || sourceWidth <= 0 || sourceHeight <= 0) return null;
  const scale = Math.min(width / sourceWidth, height / sourceHeight), w = Math.min(width, sourceWidth * scale), h = Math.min(height, sourceHeight * scale);
  return { x: Math.round(target.x + insets.left + (width - w) / 2), y: Math.round(target.y + insets.top + (height - h) / 2), width: Math.round(w), height: Math.round(h) };
}

export function assessReactionViewport(target: ReactionWindow, insets: ReactionInsets, canvasWidth: number, canvasHeight: number, region: ReactionRegion) {
  const narrow = target.width - insets.left - insets.right < MIN_REACTION_VIEWPORT;
  const short = target.height - insets.top - insets.bottom < MIN_REACTION_VIEWPORT;
  if (narrow || short) return {kind:'insets' as const, narrow, short};
  const game = reactionViewport(target, insets, canvasWidth, canvasHeight, region);
  if (!game) return {kind:'invalid' as const};
  const width = game.width / region.width, height = game.height / region.height;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return {kind:'invalid' as const};
  if (width < 1 || height < 1) return {kind:'small' as const, narrow:width < 1, short:height < 1};
  const wide = width > MAX_REACTION_CANVAS_SIDE, tall = height > MAX_REACTION_CANVAS_SIDE;
  const area = width * height > MAX_REACTION_CANVAS_AREA;
  if (wide || tall || area) return {kind:'limit' as const, wide, tall, area};
  return {kind:'ready' as const, bounds:{x:Math.round(game.x - region.x * width),y:Math.round(game.y - region.y * height),
    width:Math.round(width),height:Math.round(height)}};
}
export function reactionCanvasViewport(target: ReactionWindow, insets: ReactionInsets, canvasWidth: number, canvasHeight: number, region: ReactionRegion) {
  const fit = assessReactionViewport(target, insets, canvasWidth, canvasHeight, region);
  return fit.kind === 'ready' ? fit.bounds : null;
}

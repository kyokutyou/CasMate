import { createHash } from 'node:crypto';
import { reactionRecord as record, isReactionDisplay, reactionDisplayGeometry, type ReactionBinding, type ReactionWindow, type ReactionWindowHint, type ReactionRegion, type ReactionCaptureChoices, type ReactionCapturePreference, type ReactionManualRange } from '../../shared/listener-reactions';
import type { ObsVisualReader } from '../obs/obs-visual';
import { intersectReactionRect, reactionItemGeometry } from './reaction-geometry';
import type { ReactionFrameReference } from './reaction-frames';
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export type ReactionWindowClass = Pick<ReactionWindow, 'processName' | 'className'>;
type ObservedCaptureScene = { name: string; group: boolean; signature: string; itemCount: number; itemIds: unknown[] };
type ObservedCaptureInput = { name: string; signature: string };
type ObservedGeometry = { scene: string; id: unknown; signature: string };
export type ReactionRangeRead = { kind:'read'; type:string; data:Record<string,unknown>; scenes?:ObservedCaptureScene[] };
type CaptureRecovery = { kind:'captures'; scenes:ObservedCaptureScene[]; inputs?:ObservedCaptureInput[]; geometry?:ObservedGeometry[]; filterSource?:string; itemLimit?:boolean };
export type ReactionRangeRecovery = CaptureRecovery | ReactionRangeRead;
export class ReactionRangeError extends Error {
  constructor(message: string, readonly retryable = false, readonly windowClasses?: ReactionWindowClass[],
    readonly recovery?: ReactionRangeRecovery) { super(message); }
}
export class ReactionEmptyCaptureError extends ReactionRangeError {
  constructor(readonly observation: Record<string, unknown>, classes: ReactionWindowClass[], recovery: ReactionRangeRecovery) {
    super('キャプチャ映像の準備を待っています。', true, classes, recovery);
  }
}
export class NoReactionCaptureError extends ReactionRangeError {
  constructor(readonly context: string, scenes: ObservedCaptureScene[]) {
    super('このシーンにPC表示に対応するキャプチャがありません。', true, undefined, { kind:'captures', scenes });
  }
}
export class ReactionMonitorSizeError extends ReactionRangeError {}
export interface ReactionDependencies {
  pathKey?: string;
  selectedPathOnly?: boolean;
  scenes: string[];
  sources: string[];
  candidateSources: string[];
  items: Array<{scene: string; id: number; transform: unknown}>;
  sceneItems?: Array<{scene: string; ids: unknown[]}>;
}
type RangeWatch = (dependencies: ReactionDependencies) => { valid(): boolean; close(): void };
export async function manualReactionBinding(read: ObsVisualReader, frame: ReactionFrameReference): Promise<ReactionBinding> {
  if (!read.valid()) throw new Error('OBS画面が変わりました。');
  return { context: frame.context, scene: frame.scene, item: null, input: null, fingerprint: null };
}
type Node = { scene: string; item: Record<string, unknown> };
type CapturePath = { path: Node[]; settings: Record<string, unknown> };
type CaptureCandidate = CapturePath & { target: ReactionWindow };
export function captureSceneKey(context: string) {
  const [collection, scene] = JSON.parse(context) as [string, string, number, number];
  return fingerprint([collection, scene]);
}
function itemPathKey(path: Node[]) {
  if (path.some(({ item }) => typeof item.sourceUuid !== 'string' || !item.sourceUuid || !Number.isSafeInteger(item.sceneItemId))) return null;
  return path.map(({ item }) => fingerprint([item.sourceUuid, item.sceneItemId])).join('.');
}
type RangeRequest = ObsVisualReader['request'];
const captureKinds = new Set(['window_capture','game_capture','monitor_capture']);
const MAX_SCENE_ITEMS = 64;
const captureSignature = (items: Record<string, unknown>[]) => JSON.stringify(items.filter(item => item.sceneItemEnabled &&
  (item.isGroup || item.sourceType === 'OBS_SOURCE_TYPE_SCENE' || captureKinds.has(String(item.inputKind))))
  .map(item => {
    const transform = record(item.sceneItemTransform) ? item.sceneItemTransform : {};
    return JSON.stringify([item.sceneItemId, item.sourceName, item.sourceUuid, item.inputKind, item.isGroup,
      Number(transform.sourceWidth) > 0 && Number(transform.sourceHeight) > 0]);
  }).sort());
const geometrySignature = (transform: unknown) => JSON.stringify(reactionItemGeometry(transform));
const observeGeometry = (node: Node): ObservedGeometry => ({ scene:node.scene,id:node.item.sceneItemId,signature:geometrySignature(node.item.sceneItemTransform) });
const inputSignature = (value: unknown) => {
  const settings = record(value) ? value : {};
  return JSON.stringify([settings.window,settings.capture_mode,settings.capture_any_fullscreen,settings.monitor_id]);
};
const supportedFilter = (filter: Record<string, unknown>) => !filter.filterEnabled || ['color_filter','color_filter_v2'].includes(String(filter.filterKind));
export async function rangeRecoveryChanged(read: ObsVisualReader, recovery: ReactionRangeRecovery): Promise<'configuration' | 'ready' | false> {
  const watchingItemLimit = recovery.kind === 'captures' && recovery.itemLimit;
  for (const scene of recovery.scenes ?? []) {
    const { sceneItems } = await read.request(scene.group ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName:scene.name });
    if (!read.valid() || !Array.isArray(sceneItems)) return false;
    if (sceneItems.length > MAX_SCENE_ITEMS) {
      if (watchingItemLimit) continue;
      return false;
    }
    if (!sceneItems.every(record)) return false;
    if (watchingItemLimit && sceneItems.length < scene.itemCount) return 'configuration';
    if (captureSignature(sceneItems) !== scene.signature) return 'configuration';
    if (recovery.kind === 'captures' && recovery.geometry?.some(item => item.scene === scene.name &&
      geometrySignature(sceneItems.find(candidate => candidate.sceneItemId === item.id)?.sceneItemTransform) !== item.signature)) return 'configuration';
  }
  if (recovery.kind === 'read') {
    await read.request(recovery.type, recovery.data);
    return read.valid() && 'ready';
  }
  for (const input of recovery.inputs ?? []) {
    const { inputSettings } = await read.request('GetInputSettings', { inputName:input.name });
    if (!read.valid()) return false;
    if (inputSignature(inputSettings) !== input.signature) return 'configuration';
  }
  if (recovery.filterSource) {
    const { filters } = await read.request('GetSourceFilterList', { sourceName:recovery.filterSource });
    if (read.valid() && Array.isArray(filters) && filters.every(filter => record(filter) && supportedFilter(filter))) return 'configuration';
  }
  return false;
}

async function observeContext(request: RangeRequest) {
  const scene = await request('GetCurrentProgramScene');
  const collection = await request('GetSceneCollectionList');
  const video = await request('GetVideoSettings');
  return {
    name: String(scene.currentProgramSceneName),
    key: JSON.stringify([collection.currentSceneCollectionName, scene.currentProgramSceneUuid ?? scene.currentProgramSceneName, video.baseWidth, video.baseHeight]),
  };
}

async function observeCapturePaths(request: RangeRequest, root: string, observedScenes: Map<string, ObservedCaptureScene>, listing = false, selectedKey?: string) {
  let count = 0;
  observedScenes.clear();
  const scenes = new Set<string>();
  const candidateSources = new Set<string>();
  const captureInputs = new Map<string, ObservedCaptureInput>();
  const captures: CapturePath[] = [];
  const walk = async (name: string, group: boolean, path: Node[], ancestors: string[]) => {
    if (ancestors.includes(name) || path.length > 8) {
      throw new ReactionRangeError('シーンの循環または入れ子の深さ上限を超えています。',
        false, undefined, { kind:'captures', scenes:[...observedScenes.values()] });
    }
    scenes.add(name);
    const { sceneItems } = await request(group ? 'GetGroupSceneItemList' : 'GetSceneItemList', { sceneName:name });
    if (!Array.isArray(sceneItems) || sceneItems.length <= MAX_SCENE_ITEMS && !sceneItems.every(record)) {
      throw new ReactionRangeError('自動判定の対象数を超えています。手動で指定してください。');
    }
    const itemCount = sceneItems.length;
    const signature = itemCount <= MAX_SCENE_ITEMS ? captureSignature(sceneItems) : '';
    const itemIds = itemCount <= MAX_SCENE_ITEMS ? sceneItems.map(item => item.sceneItemId) : [];
    observedScenes.set(JSON.stringify([group, name]), { name, group, signature, itemCount, itemIds });
    count += itemCount;
    if (count > MAX_SCENE_ITEMS) {
      throw new ReactionRangeError('自動判定の対象数を超えています。手動で指定してください。',
        false, undefined, { kind:'captures', scenes:[...observedScenes.values()], itemLimit:true });
    }
    for (const item of sceneItems) {
      if (!item.sceneItemEnabled) continue;
      const next = [...path, { scene:name, item }];
      if (selectedKey) {
        const key = itemPathKey(next);
        if (!key || selectedKey !== key && !selectedKey.startsWith(key + '.')) continue;
      }
      if (item.isGroup || item.sourceType === 'OBS_SOURCE_TYPE_SCENE') {
        await walk(String(item.sourceName), !!item.isGroup, next, [...ancestors, name]);
        continue;
      }
      if (!captureKinds.has(String(item.inputKind))) continue;
      candidateSources.add(String(item.sourceName));
      candidateSources.add(String(item.sourceUuid ?? item.sourceName));
      let settings;
      try { settings = await request('GetInputSettings', { inputName:item.sourceName }); }
      catch (error) {
        // The picker can still offer other readable inputs. A range check must verify its source.
        if (listing) continue;
        throw error;
      }
      if (typeof item.sourceName === 'string') {
        captureInputs.set(item.sourceName, { name:item.sourceName, signature:inputSignature(settings.inputSettings) });
      }
      captures.push({ path:next, settings });
    }
  };
  await walk(root, false, [], []);
  return { captures, scenes:[...scenes], candidateSources:[...candidateSources],
    captureScenes:[...observedScenes.values()], captureInputs:[...captureInputs.values()] };
}

function obsMonitorMatches(target: ReactionWindow, id: string) {
  return isReactionDisplay(target) && !!id && (target.title.toLowerCase() === id || target.displayName?.toLowerCase() === id);
}
function matchCapturePaths(captures: CapturePath[], windows: ReactionWindow[], target: ReactionWindow | null, manualDisplay: boolean, explicitWindows = false) {
  const candidates: CaptureCandidate[] = [];
  const windowClasses: ReactionWindowClass[] = [];
  let unsupportedMode = false, ambiguous = false, missingDisplay = false;
  for (const capture of captures) {
    const item = capture.path.at(-1)!.item;
    const settings = capture.settings.inputSettings;
    const raw = record(settings) ? settings : {};
    if (item.inputKind === 'monitor_capture') {
      windowClasses.push({ processName:'@display', className:'@display' });
      const id = typeof raw.monitor_id === 'string' ? raw.monitor_id.toLowerCase() : '';
      const matches = windows.filter(w => obsMonitorMatches(w, id));
      const legacy = !id || /^\d+$/u.test(id);
      if (!matches.length && legacy && manualDisplay && target && isReactionDisplay(target)) {
        candidates.push({ ...capture, target });
        continue;
      }
      if (matches.length > 1) ambiguous = true;
      if (matches.length === 1 && (!target || matches[0].id === target.id)) candidates.push({ ...capture, target:matches[0] });
      else if (!matches.length) missingDisplay = true;
      continue;
    }
    const mode = raw.capture_mode ?? (raw.capture_any_fullscreen === false ? 'window' : 'any_fullscreen');
    if (item.inputKind === 'game_capture' && mode !== 'window') { unsupportedMode = true; continue; }
    const parts = typeof raw.window === 'string' ? raw.window.split(':').map(x => x.replaceAll('#3A', ':').replaceAll('#22', '#')) : [];
    if (parts.length === 3) windowClasses.push({ processName:parts[2].toLowerCase(), className:parts[1] });
    const similar = parts.length === 3 ? windows.filter(w => w.processName.toLowerCase() === parts[2].toLowerCase() && w.className === parts[1]) : [];
    const exact = similar.filter(w => w.title === parts[0]);
    if (explicitWindows) {
      for (const choice of exact.length ? exact : similar) {
        if (!target || choice.id === target.id && choice.pid === target.pid) candidates.push({ ...capture, target:choice });
      }
      continue;
    }
    const matched = exact.length === 1 ? exact[0] : similar.length === 1 ? similar[0] : undefined;
    if (!matched && similar.length > 1) ambiguous = true;
    if (matched && (!target || matched.id === target.id && matched.pid === target.pid)) candidates.push({ ...capture, target:matched });
  }
  return { candidates, windowClasses, unsupportedMode, ambiguous, missingDisplay };
}

function candidateSignature(candidates: CaptureCandidate[]) {
  // Saved bindings depend on the order and serialization of these values.
  return JSON.stringify(candidates.map(({ path, settings, target }) => [
    path.map(({ scene, item }) => [scene, item.sceneItemId, item.sourceUuid, item.sourceName, item.inputKind, item.sceneItemTransform]),
    settings, target.id, target.pid, ...(isReactionDisplay(target) ? [reactionDisplayGeometry(target)] : []),
  ]));
}

function captureGuidance(reason: string, preference?: ReactionCapturePreference) {
  return preference ? `基準の「${preference.label}」：${reason} OBSの設定を確認するか、基準を選び直してください。` : reason + '手動で範囲を指定してください。';
}
async function observeFilters(request: RangeRequest, names: string[], recovery: CaptureRecovery, preference?: ReactionCapturePreference) {
  const values = [];
  for (const name of names) {
    const value = await request('GetSourceFilterList', { sourceName:name });
    if (!Array.isArray(value.filters) || value.filters.some(f => !record(f) || !supportedFilter(f))) {
      throw new ReactionRangeError(captureGuidance('位置・寸法が変わる、または未対応のフィルターがあります。', preference), false, undefined, { ...recovery, filterSource:name });
    }
    values.push(value);
  }
  return values;
}

function mapCapturePath(path: Node[], frame: ReactionFrameReference, windowClasses: ReactionWindowClass[], recovery: CaptureRecovery, geometryRecovery: CaptureRecovery, preference?: ReactionCapturePreference) {
  const canvas = { x:0, y:0, width:frame.metadata.canvasWidth, height:frame.metadata.canvasHeight };
  let mapping = { x:0, y:0, width:1, height:1 };
  let clip: ReactionRegion | null = canvas;
  let manualClip = canvas;
  for (const node of path) {
    const transform = node.item.sceneItemTransform;
    if (record(transform) && (transform.sourceWidth === 0 || transform.sourceHeight === 0)) {
      throw new ReactionEmptyCaptureError({sceneName:node.scene,sceneItemId:node.item.sceneItemId,sceneItemTransform:transform}, windowClasses, recovery);
    }
    const geometry = reactionItemGeometry(transform);
    if (!geometry) {
      throw new ReactionRangeError(captureGuidance('この切抜き・変形には未対応です。', preference), false, undefined, { ...recovery, geometry:[observeGeometry(node)] });
    }
    // The current mapping is in pixels per source pixel, starting with identity at the root.
    const map = (r: ReactionRegion) => ({ x:mapping.x + r.x * mapping.width, y:mapping.y + r.y * mapping.height,
      width:r.width * mapping.width, height:r.height * mapping.height });
    const full = map(geometry.full), visible = map(geometry.visible);
    // A window calibration may extend beyond the leaf. Only actual crop edges,
    // ancestor bounds and the canvas cut that calibrated window.
    if (clip && node === path.at(-1) && record(transform)) {
      const left = transform.cropLeft ? Math.max(clip.x, visible.x) : clip.x;
      const top = transform.cropTop ? Math.max(clip.y, visible.y) : clip.y;
      const right = Math.min(clip.x + clip.width, transform.cropRight ? visible.x + visible.width : Infinity);
      const bottom = Math.min(clip.y + clip.height, transform.cropBottom ? visible.y + visible.height : Infinity);
      manualClip = { x:left, y:top, width:right-left, height:bottom-top };
    }
    clip = clip && intersectReactionRect(clip, visible);
    mapping = { x:full.x, y:full.y, width:full.width / geometry.sourceWidth, height:full.height / geometry.sourceHeight };
  }
  if (!clip) throw new ReactionRangeError('キャプチャが画面内にありません。', false, undefined, geometryRecovery);
  const leaf = reactionItemGeometry(path.at(-1)!.item.sceneItemTransform)!;
  const full = { x:mapping.x, y:mapping.y, width:mapping.width * leaf.sourceWidth, height:mapping.height * leaf.sourceHeight };
  const normalize = (r: ReactionRegion) => ({ x:r.x / canvas.width, y:r.y / canvas.height, width:r.width / canvas.width, height:r.height / canvas.height });
  return { region:normalize(clip), captureRegion:normalize(full),
    manualClip:normalize(path.at(-1)!.item.inputKind === 'monitor_capture' ? clip : manualClip) };
}

export function relativeReactionRange(region: ReactionRegion, source: ReactionRegion): ReactionRegion {
  return { x:(region.x-source.x)/source.width, y:(region.y-source.y)/source.height,
    width:region.width/source.width, height:region.height/source.height };
}

export function projectReactionRange(saved: ReactionManualRange, mapping: { captureRegion: ReactionRegion; manualClip: ReactionRegion; layout: string }) {
  const source = mapping.captureRegion, anchor = saved.sourceRegion;
  if (!anchor && saved.layout !== mapping.layout) return null;
  const full = saved.layout === mapping.layout || !anchor ? saved.region : {
    x:source.x + anchor.x*source.width, y:source.y + anchor.y*source.height,
    width:anchor.width*source.width, height:anchor.height*source.height,
  };
  const clip = mapping.manualClip;
  const visible = full.x >= clip.x && full.y >= clip.y && full.x + full.width <= clip.x + clip.width && full.y + full.height <= clip.y + clip.height
    ? full : intersectReactionRect(full, clip);
  return { full, visible };
}

export function sameWindowHint(window: ReactionWindowHint, hint: ReactionWindowHint) {
  return window.title === hint.title && window.className === hint.className && window.processName.toLowerCase() === hint.processName.toLowerCase();
}
export function captureWindowOptionKey(pathKey: string, input: string, target: ReactionWindow) {
  return fingerprint([pathKey, input, target.id, target.pid, target.title, target.className, target.processName]);
}
type ManualPreview = { preference: ReactionCapturePreference; target: ReactionWindow; region: ReactionRegion | null; full?:ReactionRegion };
function monitorSizeMatches(geometry: ReturnType<typeof reactionItemGeometry>, monitor: ReactionWindow) {
  return geometry && Math.abs(geometry.sourceWidth - monitor.width) <= 1 && Math.abs(geometry.sourceHeight - monitor.height) <= 1;
}
export async function listReactionCaptureChoices(read: ObsVisualReader, frame: ReactionFrameReference, windows: ReactionWindow[], binding: ReactionBinding | null, signal: AbortSignal, preview?: ManualPreview, manualMonitor?: ReactionWindow): Promise<ReactionCaptureChoices> {
  const request: RangeRequest = async (type, data) => {
    signal.throwIfAborted();
    if (!read.valid()) throw new ReactionRangeError('OBS画面が変わりました。');
    return read.request(type, data);
  };
  const scan = await observeCapturePaths(request, frame.scene, new Map(), true);
  const context = await observeContext(request);
  if (!read.valid() || context.key !== frame.context || context.name !== frame.scene) throw new ReactionRangeError('最新画像を待ってください。');
  const { candidates } = matchCapturePaths(scan.captures, windows, null, false, true);
  const options: Array<{ key: string; pathKey?: string; input?: string; sourceLabel?: string; name: string; ids: string; targetId: string; region: ReactionRegion | null; captureRegion?: ReactionRegion }> = [];
  let manualMonitorGuide: ReactionCaptureChoices['manualMonitorGuide'];
  const manual = manualMonitor && matchCapturePaths(scan.captures,windows,manualMonitor,true);
  const legacy = manual && !manual.ambiguous && manual.candidates.length === 1 && !candidates.some(c => c.path === manual.candidates[0].path)
    ? manual.candidates[0] : undefined;
  if (legacy) candidates.push(legacy);
  const filters = new Map<string,ReturnType<RangeRequest>>();
  const cachedFilter: RangeRequest = (type,data) => {
    const name = String(data?.sourceName);
    const result = filters.get(name) ?? request(type,data);
    filters.set(name,result);
    return result;
  };
  const suggestions: string[] = [];
  for (const candidate of candidates) {
    const pathKey = itemPathKey(candidate.path);
    if (!pathKey && candidate !== legacy) continue;
    const target = candidate.target;
    const input = !isReactionDisplay(target) ? fingerprint(inputSignature(candidate.settings.inputSettings)) : undefined;
    const key = input && pathKey ? captureWindowOptionKey(pathKey, input, target) : pathKey;
    const { path } = candidate, leaf = path.at(-1)!.item;
    const sourceLabel = path.map(node => String(node.item.sourceName)).join(' › ');
    let name = sourceLabel;
    if (input) {
      name += ' → ' + (target.title || target.processName);
      if (windows.filter(w => sameWindowHint(w, target)).length > 1) {
        name += ` (${target.x}, ${target.y} · ${target.width}×${target.height} · #${target.id})`;
      }
    }
    let region: ReactionRegion | null = null, captureRegion: ReactionRegion | undefined;
    try {
      const recovery: CaptureRecovery = { kind:'captures', scenes:scan.captureScenes };
      const mapping = mapCapturePath(path, frame, [], recovery, recovery);
      region = mapping.region;
      const pref = preview?.preference;
      const monitor = isReactionDisplay(target);
      if (!monitor || monitorSizeMatches(reactionItemGeometry(leaf.sceneItemTransform),target)) {
        const calibrated = preview && pref?.manualRange && pathKey === pref.key && preview.target.id === target.id && preview.target.pid === target.pid && input === pref.input;
        if (monitor || calibrated) await observeFilters(cachedFilter,[frame.scene,...path.map(node => String(node.item.sourceName))],recovery,pref);
        captureRegion = mapping.captureRegion;
        if (calibrated && pref.manualRange) {
          const projected = projectReactionRange(pref.manualRange,{...mapping,layout:captureLayout(frame,mapping)});
          preview.region = projected?.visible ?? null;
          preview.full = projected?.full;
        }
      }
    } catch (error) {
      if (signal.aborted || !read.valid()) throw error;
      if (!isReactionDisplay(target) && !(error instanceof ReactionRangeError)) throw error;
    }
    if (candidate === legacy) {
      if (captureRegion && region) manualMonitorGuide = {targetId:target.id,region,captureRegion};
      continue;
    }
    if (!key) continue;
    if (binding?.scene === frame.scene && binding.input === leaf.sourceUuid && binding.item === leaf.sceneItemId) suggestions.push(key);
    options.push({ key, ...(input && pathKey && { pathKey, input, sourceLabel }), name, ids:path.map(node => node.item.sceneItemId).join('/'), targetId:candidate.target.id, region, ...(captureRegion && {captureRegion}) });
  }
  return { sceneKey:captureSceneKey(frame.context), ...(manualMonitorGuide && {manualMonitorGuide}), suggested:suggestions.length === 1 ? suggestions[0] : undefined,
    options:options.map(({ name, ids, ...option }) => ({ ...option,
      label:options.filter(other => other.name === name).length > 1 ? `${name} (#${ids})` : name })) };
}

function captureLayout(frame: ReactionFrameReference, mapping: { region: ReactionRegion; captureRegion: ReactionRegion }) {
  return fingerprint([frame.metadata.canvasWidth / frame.metadata.canvasHeight, mapping.region, mapping.captureRegion]);
}

export async function detectReactionRange(read: ObsVisualReader, target: ReactionWindow | null, windows: ReactionWindow[], frame: ReactionFrameReference, signal: AbortSignal, watch?: RangeWatch, manualDisplay = false, onRead?: (request: ReactionRangeRead, pending: boolean) => void, preference?: ReactionCapturePreference, instance?: Pick<ReactionWindow, 'id' | 'pid'> | null, previousPath?: string) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const observedScenes = new Map<string, ObservedCaptureScene>();
  let pendingRead: ReactionRangeRead | undefined;
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(new ReactionRangeError('自動判定を取り消しました。', true, undefined, signal.aborted ? undefined : pendingRead));
    deadline.addEventListener('abort', abort, { once: true });
  });
  let observer: ReturnType<RangeWatch> | undefined;
  const request = async (type: string, data: Record<string, unknown> = {}) => {
    deadline.throwIfAborted();
    if (!read.valid()) throw new ReactionRangeError('OBS画面が変わりました。', true);
    const requestState: ReactionRangeRead = { kind:'read',type,data,scenes:[...observedScenes.values()] };
    pendingRead = requestState;
    onRead?.(requestState,true);
    try {
      const value = await read.request(type, data);
      deadline.throwIfAborted();
      if (!read.valid()) throw new ReactionRangeError('OBS画面が変わりました。', true);
      return value;
    } catch (error) {
      if (!deadline.aborted && error instanceof Error) {
        if (error.message === 'OBS_CAPTURE_CHANGED') throw new ReactionRangeError('OBS画面が変わりました。', true);
        if (['OBS_VISUAL_UNAVAILABLE','OBS_UNAVAILABLE','OBS_WEBSOCKET_TIMEOUT','OBS_WEBSOCKET_ERROR','OBS_WEBSOCKET_UNAVAILABLE','BUSY'].includes(error.message)) {
          throw new ReactionRangeError('OBSの構成と接続を再確認しています。', true, undefined, pendingRead);
        }
      }
      throw error;
    } finally { pendingRead = undefined; onRead?.(requestState,false); }
  };
  const changed = () => new ReactionRangeError('判定中にOBS画面が変わりました。もう一度確認しています。', true);
  const detect = async () => {
    const first = await observeContext(request);
    if (first.key !== frame.context || first.name !== frame.scene) throw new ReactionRangeError('最新画像を待ってください。', true);
    const preferred = preference && preference.sceneKey === captureSceneKey(frame.context) && (!target || (preference.window ? sameWindowHint(target, preference.window) : isReactionDisplay(target) && target.title === preference.monitor)) ? preference : undefined;
    const scan = () => observeCapturePaths(request, first.name, observedScenes, false, preferred?.key ?? previousPath);
    const before = await scan();
    const matches = (captures: CapturePath[]) => {
      const result = matchCapturePaths(captures, windows, target, manualDisplay && !preferred, !!preferred?.window);
      if (preferred?.window) {
        const hint = preferred.window;
        const peers = windows.filter(w => sameWindowHint(w, hint));
        result.candidates = result.candidates.filter(c => sameWindowHint(c.target, hint) &&
          fingerprint(inputSignature(c.settings.inputSettings)) === preferred.input &&
          (instance ? c.target.id === instance.id && c.target.pid === instance.pid : instance !== null && !preferred.instanceOnly && peers.length === 1));
      }
      return result;
    };
    if (!before.captures.length && !preferred) {
      observer = watch?.({ scenes:before.scenes, sources:[], candidateSources:[], items:[] });
      const confirmed = await scan();
      const after = await observeContext(request);
      if (observer?.valid() === false || confirmed.captures.length || JSON.stringify(confirmed.scenes) !== JSON.stringify(before.scenes) ||
          after.key !== first.key || after.name !== first.name) throw changed();
      throw new NoReactionCaptureError(frame.context, confirmed.captureScenes);
    }

    const { candidates, windowClasses, unsupportedMode, ambiguous, missingDisplay } = matches(before.captures);
    const recovery: CaptureRecovery = { kind:'captures', scenes:before.captureScenes, inputs:before.captureInputs };
    if (preferred && (!candidates.length || preferred.monitor !== undefined && candidates.some(c => !isReactionDisplay(c.target) || c.target.title !== preferred.monitor))) {
      throw new ReactionRangeError(`基準の「${preferred.label}」を確認できません。OBSの表示状態を確認するか、基準にするOBSソースを選び直してください。`, false, windowClasses, recovery);
    }
    if (ambiguous || candidates.length > 1) {
      throw new ReactionRangeError('対応するソース・ウィンドウが複数あります。手動で指定してください。', false, windowClasses, recovery);
    }
    if (!candidates.length && missingDisplay) {
      throw new ReactionRangeError('画面キャプチャの対象モニターを特定できません。接続を確認するか、モニターを選び手動で範囲を指定してください。', false, windowClasses, recovery);
    }
    if (!candidates.length) {
      const message = unsupportedMode ? 'ゲームキャプチャを「特定のウィンドウ」に設定するか、手動で範囲を指定してください。' :
        'キャプチャに対応する対象ウィンドウが不在です。起動と最新画像を待っています。';
      throw new ReactionRangeError(message, !unsupportedMode, windowClasses, recovery);
    }

    const { path, target:selected } = candidates[0];
    const leaf = path.at(-1)!;
    const geometryRecovery = { ...recovery, geometry:path.map(observeGeometry) };
    if (isReactionDisplay(selected)) {
      const geometry = reactionItemGeometry(leaf.item.sceneItemTransform);
      if (!geometry && record(leaf.item.sceneItemTransform) && Number(leaf.item.sceneItemTransform.sourceWidth) > 0 && Number(leaf.item.sceneItemTransform.sourceHeight) > 0) {
        throw new ReactionRangeError(captureGuidance('この変形には未対応です。', preferred), false, undefined, geometryRecovery);
      }
      if (!monitorSizeMatches(geometry, selected)) {
        throw new ReactionMonitorSizeError('モニターの解像度とOBS画像を再確認しています。', true, windowClasses, geometryRecovery);
      }
    }
    const dependencies: ReactionDependencies = {
      pathKey:itemPathKey(path) ?? undefined,
      ...(preferred ? { selectedPathOnly:true } : {}),
      scenes:before.scenes,
      sources:[first.name, ...path.flatMap(({ item }) => [String(item.sourceName), String(item.sourceUuid ?? item.sourceName)])],
      candidateSources:before.candidateSources,
      items:path.map(({ scene, item }) => ({ scene, id:Number(item.sceneItemId), transform:structuredClone(item.sceneItemTransform) })),
    };
    const signature = candidateSignature(candidates);
    // The second scan checks changes before registration. The observer checks changes during and after that scan.
    observer = watch?.(dependencies);
    const sources = [first.name, ...path.map(({ item }) => String(item.sourceName))];
    const filters = await observeFilters(request, sources, recovery, preferred);
    const mapping = mapCapturePath(path, frame, windowClasses, recovery, geometryRecovery, preferred);

    const after = await scan();
    const confirmed = matches(after.captures);
    const confirmedSignature = candidateSignature(confirmed.candidates);
    const lastFilters = await observeFilters(request, sources, recovery, preferred);
    const last = await observeContext(request);
    if (observer?.valid() === false || confirmed.ambiguous || !preferred && JSON.stringify([...after.scenes].sort()) !== JSON.stringify([...before.scenes].sort()) ||
        confirmedSignature !== signature || JSON.stringify(confirmed.windowClasses) !== JSON.stringify(windowClasses) ||
        !preferred && (JSON.stringify(after.candidateSources) !== JSON.stringify(before.candidateSources) ||
        JSON.stringify(after.captureInputs) !== JSON.stringify(before.captureInputs)) ||
        JSON.stringify(filters) !== JSON.stringify(lastFilters) || last.key !== first.key || last.name !== first.name) throw changed();

    const binding: ReactionBinding = {
      context:frame.context, scene:frame.scene, input:String(leaf.item.sourceUuid ?? leaf.item.sourceName),
      item:Number(leaf.item.sceneItemId), fingerprint:fingerprint([signature, filters]),
    };
    const sceneItems = after.captureScenes.map(({ name, itemIds }) => ({ scene:name, ids:itemIds }));
    const layout = captureLayout(frame, mapping);
    const input = candidates[0].settings.inputSettings;
    const monitorPath = record(input) && typeof input.monitor_id === 'string' && obsMonitorMatches(selected, input.monitor_id.toLowerCase()) ? itemPathKey(path) : null;
    const monitorPreference = monitorPath ? { key:monitorPath, sceneKey:captureSceneKey(frame.context), monitor:selected.title, label:String(leaf.item.sourceName) } : undefined;
    return { target:selected, windowClasses, ...mapping, preference:preferred, layout, monitorPreference, dependencies:{ ...dependencies, sceneItems }, recovery:geometryRecovery, binding };
  };
  try {
    return await Promise.race([cancelled, detect()]);
  } finally {
    observer?.close();
    deadline.removeEventListener('abort', abort);
  }
}

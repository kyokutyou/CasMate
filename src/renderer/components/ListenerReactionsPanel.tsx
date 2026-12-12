import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithRef, type PointerEvent } from 'react';
import QRCode from 'qrcode';
import { assessReactionViewport, outsideCaptureEdges, MIN_REACTION_VIEWPORT, MAX_REACTION_CANVAS_SIDE, MAX_REACTION_CANVAS_AREA } from '../../shared/reaction-viewport';
import { normalizeYouTubeInput } from '../../main/sources/source-inputs';
import { defaultReactionSettings, isReactionDisplay, reactionWindowChoiceKey, REACTION_MANAGEMENT_POLL_INTERVAL_MS, REACTION_MANAGEMENT_POLL_TIMEOUT_MS, REACTION_SIZE_GROUPS, validReactionSizePercent,
  type ReactionInsets, type ReactionRegion, type ReactionSettings, type ReactionManagementSnapshot, type ReactionPreviewSettings, type ReactionSizeGroup, type ReactionSizePercent, type ReactionWindowHint } from '../../shared/listener-reactions';
import { ManagementNavigation } from '../management-navigation';
import { SettingsCard } from './SettingsCard';
import { TestActionButton } from './TestActionButton';
import { ReactionTargetSelect } from './ReactionTargetSelect';
import type { ObsSourceRegistrationEntry } from './ObsSourceRegistrationDialog';
import { ObsSourceSettingsEntry } from './ObsSourceSettingsEntry';
import './listener-reactions-panel.css';
interface Props {
  request(action?: string, body?: unknown, signal?: AbortSignal, expectedInstance?: string): Promise<ReactionManagementSnapshot>;
  image(id: string, signal: AbortSignal): Promise<Blob>;
  onNotice(message: string, tone: 'success' | 'error'): void;
  onRegisterSource(request: ObsSourceRegistrationEntry): void;
}
type RequestedSnapshot = ReactionManagementSnapshot & { requestedInstance: string | undefined };
type EditPreparation = { instance: string | undefined; generation: number; result: Promise<ReactionManagementSnapshot | undefined> };
function Action({ disabled, onClick, ...props }: ComponentPropsWithRef<'button'>) {
  return <button type="button" {...props} aria-disabled={disabled || undefined} onClick={event => { if (!disabled) onClick?.(event); }}/>;
}
const edgeLabels = {left:'左',top:'上',right:'右',bottom:'下'} as const;
const regionStyle = (r: ReactionRegion) => ({left:`${r.x*100}%`,top:`${r.y*100}%`,width:`${r.width*100}%`,height:`${r.height*100}%`});
function viewportWarning(fit: ReturnType<typeof assessReactionViewport>, insets: ReactionInsets) {
  const edges: Array<keyof ReactionInsets> = [];
  const details: string[] = [];
  if (fit.kind === 'insets' || fit.kind === 'small') {
    const affected = (a: keyof ReactionInsets,b: keyof ReactionInsets) => {
      if (fit.kind === 'small' || insets[a] || !insets[b]) edges.push(a);
      if (fit.kind === 'small' || insets[b] || !insets[a]) edges.push(b);
    };
    if (fit.narrow) affected('left','right');
    if (fit.short) affected('top','bottom');
    if (fit.kind === 'insets') {
      if (fit.narrow) details.push(`幅${insets.left+insets.right+MIN_REACTION_VIEWPORT}px以上`);
      if (fit.short) details.push(`高さ${insets.top+insets.bottom+MIN_REACTION_VIEWPORT}px以上`);
      return {edges,message:`${edges.map(e=>edgeLabels[e]).join('・')}側の描画には窓の${details.join('、')}が必要です。`};
    }
    return {edges,message:'窓が小さく、赤枠の描画寸法が1px未満です。窓を広げてください。'};
  }
  if (fit.kind === 'limit') {
    if (fit.wide || !fit.tall) edges.push('left','right');
    if (fit.tall || !fit.wide) edges.push('top','bottom');
    if (fit.wide) details.push(`幅${MAX_REACTION_CANVAS_SIDE}px`);
    if (fit.tall) details.push(`高さ${MAX_REACTION_CANVAS_SIDE}px`);
    if (fit.area) details.push(`面積${MAX_REACTION_CANVAS_AREA.toLocaleString('ja-JP')}px²`);
    return {edges,message:`PC描画領域が上限（${details.join('、')}）を超えます。赤枠を広げるか窓を小さくしてください。`};
  }
}
function matchesTarget(target: ReactionWindowHint, hint: ReactionWindowHint | null | undefined) {
  return hint?.title === target.title && hint.className === target.className && hint.processName.toLowerCase() === target.processName.toLowerCase();
}
const restartedDuringOperation = 'アプリの再起動後に操作が反映されたか確認できません。現在の状態を確認してください。';
type PreviewDraft = { mode: ReactionPreviewSettings['mode']; twitchChannel: string; youtubeUrl: string };
type SizeDraft = Record<ReactionSizeGroup, string>;
const sizeGroups: Record<ReactionSizeGroup, { label: string; example: string }> = {
  point: { label: '場所指定', example: 'ここ見て！' }, area: { label: '丸・枠', example: '丸' },
  emotion: { label: 'ハート・拍手', example: 'ハート' }, cheer: { label: '長押し応援', example: 'がんばれ！' },
  sticker: { label: 'キャラクター', example: 'えっ！？' },
};
const sizeInput = (values: ReactionSizePercent): SizeDraft => ({ point: String(values.point), area: String(values.area), emotion: String(values.emotion), cheer: String(values.cheer), sticker: String(values.sticker) });
function sizeValues(draft: SizeDraft): ReactionSizePercent | null {
  if (!REACTION_SIZE_GROUPS.every(group => /^\d+$/u.test(draft[group]))) return null;
  const values = { point: Number(draft.point), area: Number(draft.area), emotion: Number(draft.emotion), cheer: Number(draft.cheer), sticker: Number(draft.sticker) };
  return validReactionSizePercent(values) ? values : null;
}
const previewInput = (settings: ReactionPreviewSettings): PreviewDraft => ({
  mode: settings.mode,
  twitchChannel: settings.twitchChannel,
  youtubeUrl: settings.youtubeTarget ?? (settings.youtubeVideoId ? `https://www.youtube.com/watch?v=${settings.youtubeVideoId}` : ''),
});
function twitchChannel(input: string): string | null {
  const value = input.trim();
  return !value || /^[A-Za-z0-9_]{1,25}$/u.test(value) ? value.toLowerCase() : null;
}
function youtubeVideoId(input: string): string | null {
  const value = input.trim();
  if (!value) return value;
  try { return normalizeYouTubeInput(value).target; } catch { return null; }
}
export function ListenerReactionsPanel({ request: requestSnapshot, image, onNotice, onRegisterSource }: Props) {
  const navigation = useContext(ManagementNavigation), active = !navigation || navigation.editor === 'listenerReactions';
  const [view, setView] = useState<ReactionManagementSnapshot | null>(null), [draft, setDraft] = useState(defaultReactionSettings);
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [src, setSrc] = useState('');
  const [previewDraft, setPreviewDraft] = useState<PreviewDraft | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false), [previewError, setPreviewError] = useState('');
  const [sizeDraft, setSizeDraft] = useState<SizeDraft | null>(null), [sizeBusy, setSizeBusy] = useState(false), [sizeError, setSizeError] = useState('');
  const sizePending = useRef(false), sizeVersion = useRef(0);
  const [testGroup, setTestGroup] = useState<ReactionSizeGroup>('point');
  const [captureDraft, setCaptureDraft] = useState<{ scope: string; key: string } | null>(null);
  const sizes = sizeDraft ?? sizeInput(view?.settings.sizePercent ?? draft.sizePercent);
  const sizeValidation = sizeDraft && !sizeValues(sizeDraft) ? '大きさは25〜200%の整数で入力してください。' : '';
  const previewPending = useRef(false), previewVersion = useRef(0);
  const preview = previewDraft ?? previewInput(view?.settings.preview ?? draft.preview);
  const previewValidation = preview.mode === 'twitch' && twitchChannel(preview.twitchChannel) === null ? 'Twitchのチャンネル名を半角英数字とアンダースコアで入力してください。'
    : preview.mode === 'youtube' && youtubeVideoId(preview.youtubeUrl) === null ? 'YouTube Liveの配信URL・LIVE ID・@ハンドルを入力してください。' : '';
  const [qr, setQr] = useState<{ url: string; src: string } | null>(null);
  const [qrExpanded, setQrExpanded] = useState(false);
  const publication = view?.publication;
  const namedShare = view?.namedShare;
  const [shareName, setShareName] = useState(''), [invite, setInvite] = useState(''), [shareBusy, setShareBusy] = useState(false);
  const [expiredShare, setExpiredShare] = useState<number>();
  const sharePending = useRef(false);
  const directShareUrl = publication?.status === 'online' ? publication.url : null;
  const shareUrl = directShareUrl && (expiredShare !== namedShare?.expiresAt && namedShare?.url || directShareUrl);
  const dirtyRef = useRef(false), version = useRef(0), current = useRef<ReactionManagementSnapshot | null>(null), mounted = useRef(true), pending = useRef(false);
  const [imageIdentity, setImageIdentity] = useState('');
  const [aspectRatio, setAspectRatio] = useState('16/9');
  const refreshPreview = useRef<(() => void) | null>(null);
  const desktopOperation = useRef(0);
  const editPreparation = useRef<EditPreparation | null>(null);
  const [rangeOrigin,setRangeOrigin] = useState<{ instance: string; generation: number } | null>(null);
  const drag = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const pan = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);
  const previewViewport = useRef<HTMLDivElement>(null), previewImage = useRef<HTMLDivElement>(null);
  const zoomCenter = useRef<{ x: number; y: number } | null>(null);
  const [zoom, setZoom] = useState<number | null>(null), [panning, setPanning] = useState(false);
  const [preparingDesktop, setPreparingDesktop] = useState(false), [stoppingDesktop, setStoppingDesktop] = useState(false);
  const notice = useRef(onNotice);
  const [dragRegion, setDragRegion] = useState<ReactionSettings['region'] | null>(null);
  const cancelDrag = useCallback(() => { drag.current = null; pan.current = null; setDragRegion(null); }, []);
  useEffect(() => { notice.current = onNotice; }, [onNotice]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const request = useCallback(async (...args: Parameters<Props['request']>): Promise<RequestedSnapshot> => {
    const requestedInstance = current.current?.instance;
    return { ...await requestSnapshot(...args), requestedInstance };
  }, [requestSnapshot]);
  const apply = useCallback((next: RequestedSnapshot, { fromPoll = false, savedSettings = false } = {}) => {
    const previous = current.current;
    if (!mounted.current) return null;
    if (previous && previous.instance !== next.instance && previous.instance !== next.requestedInstance) {
      if (fromPoll) return null;
      throw new Error(restartedDuringOperation);
    }
    if (savedSettings) { setRangeOrigin(null); dirtyRef.current = false; setDirty(false); }
    if (previous?.instance === next.instance && previous.revision > next.revision) return null;
    if (next.frame && !(next.frame.validForMs > 0)) next = { ...next, frame: null };
    if (current.current?.instance === next.instance && current.current.namedShare && next.namedShare && current.current.namedShare.revision > next.namedShare.revision) {
      next = { ...next, namedShare: current.current.namedShare };
    }
    const contextChanged = previous?.instance !== next.instance || previous.generation !== next.generation;
    if (contextChanged || !next.frame) { setImageIdentity(''); cancelDrag(); setSrc(''); }
    current.current = next; setView(next);
    if (!dirtyRef.current) setDraft(next.manualPreview ? { ...next.settings, region:next.manualPreview } : next.settings);
    else setDraft(old => old.autoStartOnPublish === next.settings.autoStartOnPublish && old.publishOnStartup === next.settings.publishOnStartup && JSON.stringify(old.preview) === JSON.stringify(next.settings.preview) && REACTION_SIZE_GROUPS.every(group => old.sizePercent[group] === next.settings.sizePercent[group]) ? old : { ...old, autoStartOnPublish: next.settings.autoStartOnPublish, publishOnStartup: next.settings.publishOnStartup, preview: next.settings.preview, sizePercent: next.settings.sizePercent });
    if (!fromPoll && (contextChanged || !!previous?.frame !== !!next.frame)) refreshPreview.current?.();
    return next;
  }, [cancelDrag]);
  const abandonDrag = useCallback(() => {
    if (!drag.current) return;
    cancelDrag();
    if (dirtyRef.current) return;
    const preparation = editPreparation.current;
    const operation = desktopOperation.current;
    void Promise.resolve(preparation?.result).then(snapshot => {
      if (preparation !== editPreparation.current || operation !== desktopOperation.current) return;
      const editToken = snapshot?.instance === current.current?.instance ? snapshot?.desktop.editToken : undefined;
      if (editToken) return request('edit-cancel', { editToken }).then(apply);
    }).catch(failure => { if (mounted.current && operation === desktopOperation.current && preparation === editPreparation.current) setError(failure instanceof Error ? failure.message : 'PC表示を再開できません。'); });
  }, [apply, cancelDrag, request]);
  useEffect(() => {
    if (!active) return;
    let stopped = false, inFlight = false, revision = 0, immediate = false, timer: ReturnType<typeof setTimeout>, abort: AbortController | undefined, url = '', frameId = '';
    let displayedIdentity = '', expiresAt = 0, expiryTimer: ReturnType<typeof setTimeout> | undefined;
    const clearImage = () => { clearTimeout(expiryTimer); if (url) URL.revokeObjectURL(url); url = ''; frameId = ''; displayedIdentity = ''; setImageIdentity(''); pan.current = null; abandonDrag(); setSrc(''); };
    const setExpiry = (deadline: number) => {
      clearTimeout(expiryTimer);
      expiresAt = deadline;
      expiryTimer = setTimeout(clearImage, Math.ceil(deadline - performance.now()));
    };
    const release = () => { revision++; abort?.abort(); clearImage(); };
    const load = async () => {
      if (stopped || document.hidden || inFlight) return;
      inFlight = true; const requestRevision = revision; immediate = false;
      const live = () => !stopped && !document.hidden && requestRevision === revision;
      const started = performance.now();
      let imageDeadline: ReturnType<typeof setTimeout> | undefined;
      try {
        const operation = new AbortController(); abort = operation;
        const signal = AbortSignal.any([operation.signal, AbortSignal.timeout(REACTION_MANAGEMENT_POLL_TIMEOUT_MS)]);
        const race = <T,>(work: Promise<T>) => new Promise<T>((resolve, reject) => { const fail = () => reject(new Error('取得を取り消しました。')); signal.addEventListener('abort', fail, { once: true }); if (signal.aborted) fail(); void work.then(resolve,reject).finally(() => signal.removeEventListener('abort', fail)); });
        const response = await race(request(undefined, undefined, signal));
        if (!live()) return;
        const next = apply(response, { fromPoll: true });
        if (!next) return;
        if (!next.frame) { release(); return; }
        const confirmedIdentity = `${next.instance}:${next.generation}`;
        if (url && confirmedIdentity !== displayedIdentity) clearImage();
        const deadline = started + next.frame.validForMs;
        if (next.frame.id === frameId) {
          // A faster metadata reply can narrow the original conservative estimate.
          if (deadline > expiresAt) setExpiry(deadline);
          return;
        }
        const remaining = deadline - performance.now();
        if (remaining <= 0 || signal.aborted) return;
        if (next.frame.validForMs < REACTION_MANAGEMENT_POLL_TIMEOUT_MS) {
          imageDeadline = setTimeout(() => operation.abort(), Math.ceil(remaining));
        }
        const blob = await race(image(next.frame.id, signal));
        if (!live() || signal.aborted) return;
        const candidate = URL.createObjectURL(blob); const decoded = new Image(); decoded.src = candidate;
        try { await race(decoded.decode()); } catch { URL.revokeObjectURL(candidate); throw new Error('画像を読み込めません。'); }
        const latest = current.current;
        if (!live() || signal.aborted || !latest?.frame || latest.instance !== next.instance || latest.generation !== next.generation) { URL.revokeObjectURL(candidate); return; }
        if (performance.now() >= deadline) { URL.revokeObjectURL(candidate); return; }
        if (url) URL.revokeObjectURL(url);
        url = candidate; frameId = next.frame.id; displayedIdentity = confirmedIdentity;
        setAspectRatio(`${next.frame.canvasWidth}/${next.frame.canvasHeight}`);
        setImageIdentity(displayedIdentity); setSrc(url);
        setExpiry(deadline);
      } catch (failure) {
        const status = failure instanceof Error && 'status' in failure ? failure.status : undefined;
        const temporary = typeof status !== 'number' || status === 429 || status >= 500;
        const latest = current.current;
        const identity = latest?.frame ? `${latest.instance}:${latest.generation}` : '';
        if (live() && !(temporary && url && identity === displayedIdentity && performance.now() < expiresAt)) release();
      }
      finally { clearTimeout(imageDeadline); inFlight = false; if (!stopped && !document.hidden) { if (immediate) void load(); else timer = setTimeout(() => void load(), REACTION_MANAGEMENT_POLL_INTERVAL_MS); } }
    };
    const refresh = () => {
      clearTimeout(timer);
      release();
      immediate = true;
      if (!inFlight) void load();
    };
    refreshPreview.current = refresh;
    const visible = () => { clearTimeout(timer); if (document.hidden) release(); else { immediate = true; if (!inFlight) void load(); } };
    document.addEventListener('visibilitychange', visible); void load();
    return () => { stopped = true; refreshPreview.current = null; clearTimeout(timer); document.removeEventListener('visibilitychange', visible); release(); };
  }, [active, request, image, apply, abandonDrag]);
  useEffect(() => {
    if (!namedShare?.url) return;
    const expiresAt = namedShare.expiresAt;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) { setExpiredShare(expiresAt); return; }
      timer = setTimeout(schedule, Math.min(remaining, 2_147_483_647));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [namedShare?.url, namedShare?.expiresAt]);
  useEffect(() => {
    if (!shareUrl) return;
    let cancelled = false;
    void QRCode.toDataURL(shareUrl, { width: 160, margin: 1 }).then(
      src => { if (!cancelled) setQr({ url: shareUrl, src }); },
      () => { if (!cancelled) setQr({ url: shareUrl, src: '' }); },
    );
    return () => { cancelled = true; };
  }, [shareUrl]);
  useLayoutEffect(() => {
    const viewport = previewViewport.current, preview = previewImage.current, center = zoomCenter.current;
    zoomCenter.current = null;
    if (!viewport || !preview) return;
    viewport.scrollLeft = center ? center.x * preview.offsetWidth - viewport.clientWidth / 2 : 0;
    viewport.scrollTop = center ? center.y * preview.offsetHeight - viewport.clientHeight / 2 : 0;
  }, [zoom]);
  const beginEdit = () => {
    const state = current.current;
    if (!state?.available) return;
    const operation = desktopOperation.current;
    const instance = state.instance;
    const result = Promise.resolve(editPreparation.current?.result).catch(() => undefined).then(async () => {
      if (!mounted.current || operation !== desktopOperation.current) return;
      if (instance !== current.current?.instance) throw new Error(restartedDuringOperation);
      const next = await request('edit', undefined, undefined, instance);
      apply(next);
      if (instance !== next.instance) throw new Error(restartedDuringOperation);
      return next;
    });
    const preparation = { instance, generation:state.generation, result };
    editPreparation.current = preparation;
    void result.catch(failure => { if (mounted.current && preparation === editPreparation.current && operation === desktopOperation.current) setError(failure instanceof Error ? failure.message : 'PC表示を一時停止できません。'); });
  };
  const edit = (next: ReactionSettings) => {
    if (!current.current?.available) return;
    const updated = { ...next, binding:null };
    if (next.region !== draft.region) {
      setRangeOrigin({ instance:current.current.instance, generation:current.current.generation });
      const preferences = current.current.settings.capturePreferences;
      if (preferences) updated.capturePreferences = preferences;
      else delete updated.capturePreferences;
    }
    const wasDragging = !!drag.current;
    cancelDrag();
    desktopOperation.current++;
    if (!wasDragging) beginEdit();
    version.current++; dirtyRef.current = true; setDirty(true); setDraft(updated); setError('');
  };
  const save = useCallback(async (candidate: ReactionSettings, revision: number) => {
    if (pending.current || !current.current?.available) return;
    pending.current = true; setBusy(true);
    try {
      const preparation = editPreparation.current;
      const prepared = await preparation?.result;
      if (!mounted.current || version.current !== revision) return;
      if (preparation && preparation.instance !== current.current?.instance) throw new Error(restartedDuringOperation);
      const origin = rangeOrigin;
      const sceneEdit = prepared && (candidate.capturePreferences?.length || prepared.settings.capturePreferences?.length);
      if (sceneEdit && origin && origin.instance !== current.current?.instance) throw new Error(restartedDuringOperation);
      const body = sceneEdit
        ? { settings:candidate, operationToken:prepared.desktop.operationToken, generation:origin?.generation ?? preparation?.generation, rangeEdited:!!origin }
        : candidate;
      const next = await request('settings', body, undefined, preparation?.instance);
      if (mounted.current && version.current === revision) {
        apply(next, { savedSettings: true });
        setError(''); notice.current('設定を保存しました。', 'success');
      }
    }
    catch (failure) { if (mounted.current && version.current === revision) setError(failure instanceof Error ? failure.message : '保存できません。'); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }, [request, apply, rangeOrigin]);
  useEffect(() => { if (!dirty || busy || error || dragRegion) return; const timer = setTimeout(() => void save(draft, version.current), 500); return () => clearTimeout(timer); }, [dirty, busy, error, draft, save, dragRegion]);
  const editPreview = (next: PreviewDraft) => {
    previewVersion.current++;
    setPreviewDraft(next);
    setPreviewError('');
  };
  const savePreview = useCallback(async (candidate: PreviewDraft, revision: number) => {
    const saved = current.current?.settings.preview;
    if (previewPending.current || !saved || previewVersion.current !== revision) return;
    const channel = twitchChannel(candidate.twitchChannel), videoId = youtubeVideoId(candidate.youtubeUrl);
    if (candidate.mode === 'twitch' && channel === null || candidate.mode === 'youtube' && videoId === null) return;
    previewPending.current = true;
    setPreviewBusy(true);
    setPreviewError('');
    try {
      const next = await request('preview-settings', {
        mode: candidate.mode, twitchChannel: channel ?? saved.twitchChannel, youtubeVideoId: videoId?.startsWith('@') || /^UC[\w-]{22}$/u.test(videoId ?? '') ? '' : videoId ?? saved.youtubeVideoId,
        ...(videoId === null && saved.youtubeTarget ? {youtubeTarget:saved.youtubeTarget} : videoId?.startsWith('@') || /^UC[\w-]{22}$/u.test(videoId ?? '') ? {youtubeTarget:videoId} : {}),
      });
      apply(next);
      if (mounted.current && previewVersion.current === revision) {
        setPreviewDraft(null);
        notice.current('設定を保存しました。', 'success');
      }
    } catch (failure) {
      if (mounted.current && previewVersion.current === revision) setPreviewError(failure instanceof Error ? failure.message : 'リスナーページの映像設定を保存できません。');
    } finally {
      previewPending.current = false;
      if (mounted.current) setPreviewBusy(false);
    }
  }, [request, apply]);
  useEffect(() => {
    if (!previewDraft || previewBusy || previewError || previewValidation) return;
    const revision = previewVersion.current;
    const timer = setTimeout(() => void savePreview(previewDraft, revision), 500);
    return () => clearTimeout(timer);
  }, [previewDraft, previewBusy, previewError, previewValidation, savePreview]);
  const editSizes = (next: SizeDraft) => {
    if (!current.current?.available) return;
    sizeVersion.current++;
    setSizeDraft(next);
    setSizeError('');
  };
  const saveSizes = useCallback(async (candidate: SizeDraft, revision: number) => {
    const state = current.current, values = sizeValues(candidate);
    if (sizePending.current || !state?.available || !values || sizeVersion.current !== revision) return;
    sizePending.current = true;
    setSizeBusy(true);
    setSizeError('');
    try {
      const next = await request('size-settings', values, undefined, state.instance);
      if (next.instance !== state.instance) throw new Error(restartedDuringOperation);
      apply(next);
      if (mounted.current && sizeVersion.current === revision) {
        setSizeDraft(null);
        notice.current('設定を保存しました。', 'success');
      }
    } catch (failure) {
      if (mounted.current && sizeVersion.current === revision) setSizeError(failure instanceof Error ? failure.message : 'リアクションの大きさを保存できません。');
    } finally {
      sizePending.current = false;
      if (mounted.current) setSizeBusy(false);
    }
  }, [request, apply]);
  useEffect(() => {
    if (!sizeDraft || sizeBusy || sizeError || sizeValidation) return;
    const revision = sizeVersion.current;
    const timer = setTimeout(() => void saveSizes(sizeDraft, revision), 500);
    return () => clearTimeout(timer);
  }, [sizeDraft, sizeBusy, sizeError, sizeValidation, saveSizes]);
  const action = async (name: string, body?: unknown) => {
    if (pending.current && name !== 'stop' && name !== 'unpublish') return;
    if (name === 'stop' && stoppingDesktop) return;
    if (name === 'stop' || name === 'unpublish') desktopOperation.current++;
    const desktopAction = ['detect','capture-choice','reselect-target','retry-preparation','start','test','auto-start'].includes(name), operation = desktopAction ? ++desktopOperation.current : 0;
    const currentOperation = () => !desktopAction || operation === desktopOperation.current;
    const serial = name !== 'stop' && name !== 'unpublish'; if (serial) { pending.current = true; setBusy(true); }
    const preparing = name === 'start' || name === 'retry-preparation' || name === 'detect' || name === 'capture-choice' || name === 'reselect-target';
    const before = preparing ? current.current : null;
    if (preparing) setPreparingDesktop(true);
    if (name === 'stop') setStoppingDesktop(true);
    try {
      const editResult = desktopAction && name !== 'test' ? await editPreparation.current?.result.catch(() => undefined) : undefined;
      if (!currentOperation()) return;
      const prepared = before && editResult?.instance === before.instance && editResult.revision > before.revision ? editResult : before;
      const operationToken = prepared?.desktop.operationToken;
      const requestBody = operationToken ? { ...(body && typeof body === 'object' ? body : {}), operationToken } : body;
      const next = name === 'capture-choice' || name === 'reselect-target' || name === 'retry-preparation' ? await request(name, requestBody, undefined, before?.instance) : await request(name, requestBody);
      if (!currentOperation()) return;
      apply(next, { savedSettings:name === 'reselect-target' });
      if (name === 'capture-choice') setCaptureDraft(null);
      if (name === 'stop') setPreparingDesktop(false);
      setError('');
      onNotice(name === 'test' ? 'テスト演出を送信しました。' : '操作を反映しました。', 'success');
    }
    catch (failure) { if (!currentOperation()) return; const message = failure instanceof Error ? failure.message : '操作できません。'; setError(message); onNotice(message, 'error'); }
    finally {
      if (serial) pending.current = false;
      if (mounted.current) {
        if (serial) setBusy(false);
        if (preparing) setPreparingDesktop(false);
        if (name === 'stop') setStoppingDesktop(false);
      }
    }
  };
  const imageReady = !!src && imageIdentity === `${view?.instance}:${view?.generation}`;
  const canEdit = !!view?.available;
  const unavailable = busy || dirty || !!dragRegion || !view?.available;
  const coordinate = (event: PointerEvent<HTMLDivElement>) => { const rect = event.currentTarget.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) }; };
  const rangeAt = (event: PointerEvent<HTMLDivElement>) => { const a = drag.current!, b = coordinate(event); return { x: Math.min(a.x,b.x), y: Math.min(a.y,b.y), width: Math.abs(a.x-b.x), height: Math.abs(a.y-b.y) }; };
  const changeZoom = (next: number | null) => {
    if (drag.current || pan.current || zoom === next) return;
    const viewport = previewViewport.current, preview = previewImage.current;
    if (next !== null && viewport && preview) {
      zoomCenter.current = zoom === null
        ? { x: draft.region.x + draft.region.width / 2, y: draft.region.y + draft.region.height / 2 }
        : { x: (viewport.scrollLeft + viewport.clientWidth / 2) / preview.offsetWidth, y: (viewport.scrollTop + viewport.clientHeight / 2) / preview.offsetHeight };
    }
    if (next === null) setPanning(false);
    setZoom(next);
  };
  const pressPreview = (event: PointerEvent<HTMLDivElement>) => {
    if (!imageReady || drag.current || pan.current || event.button !== 0) return;
    if (panning && previewViewport.current) {
      const { scrollLeft, scrollTop } = previewViewport.current;
      event.currentTarget.setPointerCapture(event.pointerId);
      pan.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: scrollLeft, top: scrollTop };
    } else if (!busy && canEdit) {
      event.currentTarget.setPointerCapture(event.pointerId);
      desktopOperation.current++;
      drag.current = { ...coordinate(event), pointerId: event.pointerId };
      setDragRegion(rangeAt(event));
      beginEdit();
    }
  };
  const movePreview = (event: PointerEvent<HTMLDivElement>) => {
    const moving = pan.current, viewport = previewViewport.current;
    if (moving && moving.pointerId === event.pointerId && viewport) {
      viewport.scrollLeft = moving.left + moving.x - event.clientX;
      viewport.scrollTop = moving.top + moving.y - event.clientY;
    } else if (drag.current && drag.current.pointerId === event.pointerId && imageReady) {
      setDragRegion(rangeAt(event));
    }
  };
  const cancelPreview = (event: PointerEvent<HTMLDivElement>) => {
    if (pan.current && pan.current.pointerId === event.pointerId) pan.current = null;
    if (drag.current && drag.current.pointerId === event.pointerId) abandonDrag();
  };
  const finishPreview = (event: PointerEvent<HTMLDivElement>) => {
    if (pan.current && pan.current.pointerId === event.pointerId) { pan.current = null; return; }
    if (!drag.current || event.pointerId !== drag.current.pointerId || !imageReady) return;
    const region = rangeAt(event);
    if (region.width > .005 && region.height > .005) edit({ ...draft, region });
    else abandonDrag();
  };
  const copyShareLink = async () => {
    const copyUrl = namedShare?.url && namedShare.expiresAt <= Date.now() ? directShareUrl : shareUrl;
    if (!copyUrl) return;
    try {
      await navigator.clipboard.writeText(copyUrl);
      onNotice('共有リンクをコピーしました。', 'success');
    } catch {
      onNotice('コピーできません。表示されている共有リンクを選択してコピーしてください。', 'error');
    }
  };
  const manageShareLink = async (claim: boolean) => {
    if (sharePending.current || !directShareUrl) return;
    sharePending.current = true;
    setShareBusy(true);
    try {
      const next = await request(claim ? 'share-claim' : 'share-refresh', claim ? { name: shareName, invite } : {});
      apply(next);
      if (claim && mounted.current) { setInvite(''); setShareName(''); }
      notice.current(claim ? '名前付きリンクを保存しました。' : '共有リンクを確認しました。', 'success');
    } catch (failure) {
      notice.current(failure instanceof Error ? failure.message : '名前付きリンクを確認できません。', 'error');
    } finally {
      sharePending.current = false;
      if (mounted.current) setShareBusy(false);
    }
  };
  const choices = view?.captureChoices;
  const preference = view?.settings.capturePreferences?.find(p => p.sceneKey === choices?.sceneKey);
  const showChoices = !!choices && (choices.options.length > 0 || !!preference);
  const captureScope = JSON.stringify([view?.instance, view?.generation, choices?.sceneKey, view?.selectedId]);
  const picking = captureDraft?.scope === captureScope && showChoices && !dirty ? captureDraft : null;
  const savedCaptureKey = choices?.selectedKey ?? preference?.key;
  const captureKey = picking?.key ?? savedCaptureKey ?? choices?.suggested ?? '';
  const captureOption = choices?.options.find(option => option.key === captureKey);
  const previewChoice = !!picking || showChoices && !preference && !dirty && !!choices.suggested;
  const shownRegion = dragRegion ?? (previewChoice ? captureOption?.region : null) ?? draft.region;
  const target = draft.target;
  const savedTargetMatches = target && matchesTarget(target, view?.settings.target);
  const draftMatches = target && !savedTargetMatches ? view?.windows.filter(window => matchesTarget(target, window)) : undefined;
  const targetId = savedTargetMatches ? view?.selectedId ?? '' : draftMatches?.length === 1 ? draftMatches[0].id : '';
  const guideTarget = imageReady ? view?.windows.find(w => w.id === (previewChoice && !dragRegion && captureOption ? captureOption.targetId : targetId)) : undefined;
  const targetOptions = choices?.options.filter(option => option.targetId === guideTarget?.id);
  const manualGuide = choices?.manualMonitorGuide;
  const guideOption = guideTarget && (captureOption?.targetId === guideTarget.id ? captureOption :
    preference?.monitor === guideTarget.title ? undefined : targetOptions?.length === 1 ? targetOptions[0] :
    manualGuide?.targetId === guideTarget.id ? manualGuide : undefined);
  const monitorGuide = guideTarget && isReactionDisplay(guideTarget) && guideOption?.captureRegion ? guideOption.region : null;
  const showRed = !!src && (view?.manualPreview !== null || dirty || !!dragRegion || previewChoice);
  const outside = monitorGuide && showRed ? outsideCaptureEdges(monitorGuide,shownRegion) : [];
  const drawnRange = !!dragRegion || !!rangeOrigin;
  const viewportRegion = isReactionDisplay(guideTarget) ? guideOption?.captureRegion :
    drawnRange ? shownRegion : (!picking && savedTargetMatches ? view?.viewportRegion : undefined) ??
    ((previewChoice || savedTargetMatches && view?.settings.binding?.fingerprint && !preference?.manualRange) && guideOption?.captureRegion || shownRegion);
  const effectiveInsets = isReactionDisplay(guideTarget) ? {left:0,top:0,right:0,bottom:0} : draft.insets;
  const fit = showRed && guideTarget && !guideTarget.minimized && view?.frame && viewportRegion
    ? assessReactionViewport(guideTarget,effectiveInsets,view.frame.canvasWidth,view.frame.canvasHeight,viewportRegion) : undefined;
  const warning = fit ? viewportWarning(fit,effectiveInsets) : undefined;
  const warningEdges = [...new Set([...outside,...(warning?.edges ?? [])])];
  const guideMessage = [outside.length ? `赤枠の${outside.map(e=>edgeLabels[e]).join('・')}が画面キャプチャの可視範囲（破線）から外れています。` : monitorGuide ? '破線は画面キャプチャの可視範囲です。' : '',warning?.message].filter(Boolean).join(' ');
  const targetPlaceholder = !view ? '表示先を確認しています…'
    : target && !targetId ? `${isReactionDisplay(target) ? '設定済みのモニター' : target.title}（確認待ち）` : null;
  const canPublish = !publication || publication.status === 'off' || publication.status === 'error';
  const autoStartUnavailable = busy || dirty || !view?.available || (!draft.autoStartOnPublish && !!draft.target && !draft.binding?.fingerprint && !imageReady);
  const desktop = view?.desktop;
  const canTestDesktop = !busy && !dirty && !previewDraft && !previewBusy && !sizeDraft && !sizeBusy && !dragRegion && !stoppingDesktop && !!desktop?.enabled;
  const waitingForDesktop = preparingDesktop || desktop?.preparing;
  const waitingForScene = desktop?.resume === 'scene';
  const chooseTarget = desktop?.resume === 'target';
  const retryPreparation = desktop?.resume === 'retry';
  const transferResumeFocus = useRef(false);
  const resumeControl = useCallback((node: HTMLButtonElement | HTMLSelectElement | null) => {
    if (!node) return;
    if (transferResumeFocus.current) node.focus({preventScroll:true});
    transferResumeFocus.current = false;
    return () => { transferResumeFocus.current = document.activeElement === node; };
  }, []);
  const canStopDesktop = stoppingDesktop || waitingForDesktop || waitingForScene || desktop?.enabled || desktop?.resume === 'editing';
  const desktopState = stoppingDesktop ? 'stopping' : waitingForDesktop ? 'preparing' : desktop?.showing ? 'showing' : desktop?.enabled || desktop?.resume === 'editing' || waitingForScene ? 'paused' : retryPreparation ? 'retry' : chooseTarget || desktop?.resume === 'confirmation' ? 'confirmation' : 'stopped';
  const desktopLabels = { stopping: '停止処理中', preparing: '準備中', showing: '表示中', paused: '一時停止中', confirmation: '確認待ち', retry:'再試行待ち', stopped: '停止中' };
  const sceneTargetReady = !!preference?.manualRange && view?.settings.manualTargetScene !== preference.sceneKey && choices?.options.some(option => option.key === savedCaptureKey && option.region);
  const startUnavailable = unavailable || !imageReady || !(draft.target && view?.selectedId || sceneTargetReady);
  const desktopMessage = desktop?.message === 'PC表示を停止しました。' ? '' : desktop?.message;
  const obsFrameMissing = !view?.frame;
  const startHint = !draft.target ? '手動で開始するには表示先を選んでください。' : !view?.selectedId ? '表示先のウィンドウやモニターを確認してください。' : obsFrameMissing ? 'OBSの最新画像を待っています。' : '';
  const minimized = view?.windows.some(window => window.id === view.selectedId && window.minimized);
  const foregroundOnly = !isReactionDisplay(draft.target) && draft.foregroundOnly;
  const pausedReason = obsFrameMissing ? 'OBSの最新画像を待っています。' : minimized ? '表示先が最小化されています。' : foregroundOnly ? '表示先を前面に出してください。' : '表示先のウィンドウやモニターを確認してください。';
  const desktopReason = desktopState === 'paused' ? desktop?.enabled ? pausedReason : desktop?.message
    : desktopState === 'retry' ? [startHint,desktopMessage].filter(Boolean).join(' ')
    : desktopState === 'confirmation' && chooseTarget ? desktopMessage : desktopState === 'confirmation' ? [startHint, desktopMessage || '赤枠を確認してください。'].filter(Boolean).join(' ')
    : desktopState === 'preparing' ? preparingDesktop ? '' : desktopMessage
    : desktopState === 'stopped' ? [view?.available ? startHint : '', desktopMessage].filter(Boolean).join(' ') : '';
  const previewModeName = { obs: 'OBS静止画', twitch: 'Twitch', youtube: 'YouTube Live' }[preview.mode];
  const previewEmpty = preview.mode === 'twitch' ? !preview.twitchChannel.trim() : preview.mode === 'youtube' ? !preview.youtubeUrl.trim() : false;
  const savedPreview = view?.settings.preview ?? draft.preview;
  const hasLivePreview = savedPreview.mode === 'twitch' ? !!savedPreview.twitchChannel
    : savedPreview.mode === 'youtube' && !!(savedPreview.youtubeTarget || savedPreview.youtubeVideoId);
  const testUnavailableReason = sizeValidation || sizeError ? '大きさの入力と保存状態を確認してください。'
    : previewValidation || previewError ? '映像設定の入力と保存状態を確認してください。'
    : dirty || dragRegion ? '範囲の設定を保存してからテストできます。'
    : previewDraft || previewBusy ? '映像設定を保存してからテストできます。'
    : sizeDraft || sizeBusy ? '大きさを保存してからテストできます。' : '';
  const desktopExplanation = desktopReason || testUnavailableReason || (desktopState === 'stopped' && view?.available ? 'PC表示を開始するとテストできます。' : '');
  return <SettingsCard cardId="listenerReactions" title="リスナーリアクション" eyebrow="LISTENER REACTIONS" navigationWarning={error || previewError || previewValidation || sizeError || sizeValidation || (dirty || previewDraft || sizeDraft ? '設定が未保存です。' : undefined)}>
    <div className="reaction-settings">
      <div className="reaction-workspace" data-expanded={zoom !== null}>
        <section className="reaction-section reaction-publication" aria-label="リスナーページ">
          <div className="reaction-section-heading">
            <div className="reaction-public-title"><h3>リスナーページ</h3><p className="reaction-public-status" role="status" data-online={publication?.status === 'online'}>{publication?.status === 'online' ? '公開中' : publication?.message || '未公開'}</p></div>
            <Action className={`reaction-publication-action${canPublish ? '' : ' secondary'}`} disabled={canPublish ? busy || dirty || !!previewDraft || !view?.available : !publication || publication.status === 'off'} onClick={() => void action(canPublish ? 'publish' : 'unpublish')}>{canPublish ? 'ページを公開' : '公開を停止'}</Action>
          </div>
          <p className="reaction-public-notice">{hasLivePreview ? 'ライブ動画と、位置指定用のOBS静止画を公開します。' : 'OBSの出力映像を静止画で公開します。'}</p>
          <div className="reaction-share">
            <div><strong>共有リンク</strong><div className="reaction-url-slot"><a href={shareUrl ?? undefined} target="_blank" rel="noreferrer" aria-disabled={!shareUrl || undefined} tabIndex={shareUrl ? undefined : -1}>{shareUrl ?? '公開後に表示'}</a></div></div>
            <div className="button-row reaction-share-actions">
              <Action className="secondary" disabled={!shareUrl} onClick={() => void copyShareLink()}>リンクをコピー</Action>
              <Action className="secondary" disabled={!shareUrl && !qrExpanded} aria-expanded={qrExpanded} aria-controls="reaction-share-qr" onClick={() => setQrExpanded(!qrExpanded)}>QRコード</Action>
            </div>
          </div>
          <div className="reaction-qr-slot" id="reaction-share-qr" hidden={!qrExpanded}>
            {!shareUrl && <p>公開後に表示されます。</p>}
            {shareUrl && qr?.url === shareUrl && (qr.src ? <img src={qr.src} width="160" height="160" alt="リスナーページのQRコード"/> : <p>QRコードを作成できません。共有リンクを使ってください。</p>)}
          </div>
          <div className="reaction-public-details">
            <details className="reaction-preview-settings"><summary>公開する映像：{previewModeName}{previewEmpty ? '（未入力）' : ''}</summary><div className="reaction-fields">
              <label>リスナーページの映像<select value={preview.mode} disabled={!view?.available} aria-describedby="reaction-preview-save-status" onChange={event => {
                const mode = event.target.value;
                if (mode === 'obs' || mode === 'twitch' || mode === 'youtube') editPreview({ ...preview, mode });
              }}><option value="obs">OBS静止画</option><option value="twitch">Twitch</option><option value="youtube">YouTube Live</option></select></label>
              {preview.mode === 'twitch' && <label>Twitchチャンネル名<input type="text" value={preview.twitchChannel} maxLength={25} autoComplete="off" spellCheck={false} disabled={!view?.available} aria-invalid={!!previewValidation || undefined} aria-describedby="reaction-preview-save-status" onChange={event => editPreview({ ...preview, twitchChannel: event.target.value })}/></label>}
              {preview.mode === 'youtube' && <><label>YouTube Liveの配信URL<input type="text" inputMode="url" placeholder="配信URL・LIVE ID・@ハンドル" value={preview.youtubeUrl} maxLength={2048} autoComplete="off" spellCheck={false} disabled={!view?.available} aria-invalid={!!previewValidation || undefined} aria-describedby="reaction-preview-save-status" onChange={event => editPreview({ ...preview, youtubeUrl: event.target.value })}/></label><p>@ハンドルは公開時に現在のライブを探します。</p></>}
              {preview.mode !== 'obs' && <p>未入力ならOBS静止画を表示します。</p>}
              <p>公開中の変更も自動で反映されます。</p>
            </div></details>
            {namedShare && <details><summary>名前付きリンク（テスト）</summary><div className="reaction-fields">
              <p>半角英数字・ハイフンで3〜40文字。30日間使われない名前は、ほかの配信者が取得できます。</p>
              <label>リンクの名前<input value={shareName} onChange={event => setShareName(event.target.value)} maxLength={40} placeholder={namedShare.name ?? 'yofukashi'} autoComplete="off" /></label>
              {!namedShare.enrolled && <label>テスト利用者用の招待コード<input type="password" value={invite} onChange={event => setInvite(event.target.value)} maxLength={64} autoComplete="off" /></label>}
              <div className="button-row"><Action disabled={shareBusy || !directShareUrl || !shareName.trim() || !namedShare.enrolled && !invite.trim()} onClick={() => void manageShareLink(true)}>{namedShare.name ? 'リンクの名前を変更' : '名前付きリンクを発行'}</Action><Action className="secondary" disabled={shareBusy || !directShareUrl} onClick={() => void manageShareLink(false)}>リンクを再確認</Action></div>
              <p className="reaction-url-slot" role="status">{namedShare.message || (namedShare.name ? `登録中の名前 ${namedShare.name}` : '公開後に発行できます。')}</p>
            </div></details>}
            <details><summary>自動公開・PC表示の連動</summary><div className="reaction-fields">
              <label className="check"><input type="checkbox" checked={draft.publishOnStartup} aria-disabled={busy || dirty || !view?.available || undefined} onChange={event => { if (busy || dirty || !view?.available) return; void action('startup-publication', { enabled: event.target.checked }); }}/>起動時に公開する</label>
              <p>次回起動から、OBS静止画を含むページを公開します。</p>
              <label className="check"><input type="checkbox" checked={draft.autoStartOnPublish} aria-disabled={autoStartUnavailable || undefined} onChange={event => { if (!autoStartUnavailable) void action('auto-start', { enabled: event.target.checked }); }}/>公開時にPC表示も開始する</label>
              <p>未設定の表示先はOBSから選びます。手動範囲は赤枠の確認が必要です。PC表示が始まらなくても公開は続きます。</p>
            </div></details>
          </div>
          <div className="reaction-save reaction-preview-save">
            <p className="reaction-save-status" id="reaction-preview-save-status" role="status">{previewValidation || previewError || (previewBusy ? '保存中です…' : previewDraft ? '保存を待っています…' : '')}</p>
            <Action className="secondary" disabled={previewBusy || !previewError || !!previewValidation || !view?.available} onClick={() => { if (previewDraft) void savePreview(previewDraft, previewVersion.current); }}>映像設定を再保存</Action>
          </div>
        </section>
        <div className="reaction-display-column">
          <section className="reaction-section reaction-desktop" aria-label="PC表示">
            <div className="reaction-section-heading">
              <h3>PC表示</h3><div className="reaction-test-controls">
                <div className="reaction-test-heading"><label htmlFor="reaction-test-group">PCテスト</label><span>PCのみ・公開不要</span></div>
                <div className="reaction-test-actions"><select id="reaction-test-group" aria-label="テストするリアクション" value={testGroup} disabled={busy} onChange={event => { const group = REACTION_SIZE_GROUPS.find(group => group === event.target.value); if (group) setTestGroup(group); }}>{REACTION_SIZE_GROUPS.map(group => <option key={group} value={group}>{sizeGroups[group].label}：{sizeGroups[group].example}</option>)}</select><TestActionButton aria-disabled={!canTestDesktop} onClick={() => { if (canTestDesktop) void action('test', { group: testGroup }); }}>テスト表示</TestActionButton></div>
              </div>
            </div>
            <div className="reaction-desktop-layout" data-expanded={zoom !== null}>
              <div className="reaction-fields">
                <ReactionTargetSelect targets={view?.windows ?? []} selectedId={targetId} placeholder={targetPlaceholder}
                  disabled={!canEdit} onSelect={target => edit({ ...draft, target: target && {
                    title: target.title, processName: target.processName, className: target.className,
                  } })}/>
                {showChoices && <div className="reaction-fields">
                  <label>基準にするOBSソース<select id="reaction-capture-choice" value={captureKey} disabled={unavailable || preparingDesktop} onChange={event => setCaptureDraft({ scope:captureScope, key:event.target.value })}>
                    {preference ? <option value="">指定を解除</option> : <option value="" disabled>キャプチャと表示先を選択</option>}
                    {preference && !choices.options.some(option => option.key === savedCaptureKey) && <option value={savedCaptureKey} disabled>{preference.label}（利用できません）</option>}
                    {choices.options.map(option => <option key={option.key} value={option.key} disabled={!option.region}>{option.label}</option>)}
                  </select></label>
                  <Action className="secondary" disabled={unavailable || !imageReady || !!desktop?.preparing || captureKey === savedCaptureKey || !(captureOption?.region || preference && captureKey === '')}
                    onClick={() => void action('capture-choice', { sceneKey:choices.sceneKey, key:captureKey || null, generation:view?.generation })}>{preference && !captureKey ? '基準の指定を解除' : 'このシーンの基準にする'}</Action>
                </div>}
                <div className="button-row reaction-range-actions">
                  <Action className="secondary" disabled={unavailable || !imageReady || !view?.selectedId} onClick={() => void action('detect', { targetId: view?.selectedId })}>OBSから自動判定</Action>
                  <Action className="secondary" disabled={busy || !canEdit} onClick={() => edit({ ...draft, region: { x: 0,y: 0,width: 1,height: 1 } })}>画像全体に戻す</Action>
                  <Action className="secondary reaction-expand-preview" aria-expanded={zoom !== null} aria-controls="reaction-preview-tools" disabled={!!dragRegion} onClick={() => changeZoom(zoom === null ? 150 : null)}>{zoom === null ? 'プレビューを拡大' : '元の表示に戻す'}</Action>
                </div>
                <p>画像をドラッグして、PCの表示先に対応する範囲を囲みます。</p>
              </div>
              <div className="reaction-fields reaction-preview-column">
                <div className="reaction-fields" id="reaction-preview-tools" hidden={zoom === null}>
                  <div className="button-row"><label className="reaction-zoom-label">倍率<select value={zoom ?? 150} disabled={!!dragRegion} onChange={event => changeZoom(Number(event.target.value))}><option value={100}>100%</option><option value={150}>150%</option><option value={200}>200%</option></select></label><Action className="secondary" disabled={!!dragRegion} onClick={() => { if (!pan.current) setPanning(!panning); }}>{panning ? '範囲指定に戻る' : '画像を移動'}</Action></div>
                  <p aria-live="polite">{panning ? 'ドラッグして画像を移動します。' : 'ドラッグして赤枠を描きます。'}</p>
                </div>
                <div ref={previewViewport} className="reaction-preview-viewport" data-expanded={zoom !== null} data-panning={panning} style={{ aspectRatio }}>
                  <div ref={previewImage} className="reaction-range-preview" style={{ aspectRatio, width: zoom ? `${zoom}%` : undefined }} onPointerDown={pressPreview} onPointerMove={movePreview} onPointerUp={finishPreview} onPointerCancel={cancelPreview} onLostPointerCapture={cancelPreview}>
                    {src ? <img src={src} alt="範囲を指定するOBS映像の静止画" draggable={false}/> : <span>OBSの最新画像を待っています</span>}
                    {monitorGuide && <div className="reaction-capture-guide" role="img" aria-label="画面キャプチャの可視範囲（破線）" style={regionStyle(monitorGuide)}/>}
                    <div className="reaction-range-border" data-problem-edges={warningEdges.join(' ') || undefined} hidden={!showRed} style={regionStyle(shownRegion)}/>
                  </div>
                </div>
                <div className="reaction-resume-panel" data-state={desktopState}>
                  <div className="reaction-resume-status" role="status"><div className="reaction-state-label"><span className="reaction-state-mark" aria-hidden="true"/><strong>{waitingForScene && desktopState === 'paused' ? '再判定待ち' : desktopLabels[desktopState]}</strong></div></div>
                  {chooseTarget && !canStopDesktop ? <select ref={resumeControl} aria-label="表示先を選び直す" value="" disabled={busy || !!dragRegion || !view?.available || !imageReady} onChange={event => {
                    void action('reselect-target', {key:event.currentTarget.value, generation:view?.generation});
                  }}>
                    <option value="" disabled>{dirty ? '保存済みの赤枠で表示先を選び直す' : '表示先を選び直す'}</option>
                    {view?.windows.filter(w => !isReactionDisplay(w)).map(w =>
                      <option key={reactionWindowChoiceKey(w)} value={reactionWindowChoiceKey(w)}>{w.title}（{w.processName}） {w.x}, {w.y} · {w.width}×{w.height} · #{w.id}</option>)}
                  </select> : <Action ref={resumeControl} className={canStopDesktop ? 'secondary' : undefined} disabled={stoppingDesktop || (!canStopDesktop && startUnavailable)} onClick={() => void action(canStopDesktop ? 'stop' : retryPreparation ? 'retry-preparation' : 'start')}>{canStopDesktop ? 'PC表示を停止' : retryPreparation ? 'PC表示の準備を再試行' : desktopState === 'confirmation' ? '範囲を確認して再開' : 'PC表示を開始'}</Action>}
                  <p className="reaction-resume-reason" id="reaction-range-guidance" role="status">{guideMessage && <strong>{guideMessage} </strong>}{desktopExplanation}</p>
                </div>
              </div>
            </div>
            <details className="reaction-details"><summary>数値・余白・表示条件</summary><div className="reaction-fields">
              <p>対象のキャプチャに含まれるコメント欄や上下の帯も含めて選びます。</p>
              <div className="reaction-number-grid">{(['x','y','width','height'] as const).map((key,i) => <label key={key}>{['左端','上端','幅','高さ'][i]}（%）<input type="number" min="0" max="100" step="0.1" disabled={!canEdit} value={Math.round(draft.region[key]*10000)/100} onChange={event => edit({ ...draft, region: { ...draft.region, [key]: Number(event.target.value)/100 } })}/></label>)}</div>
              <div className="reaction-number-grid">{(['left','top','right','bottom'] as const).map((key,i) => <label key={key}>ウィンドウ余白 {['左','上','右','下'][i]}（px）<input type="number" min="0" max="8192" disabled={!canEdit || isReactionDisplay(draft.target)} aria-invalid={fit?.kind === 'insets' && draft.insets[key] > 0 && warningEdges.includes(key) || undefined} aria-describedby={fit?.kind === 'insets' ? 'reaction-range-guidance' : undefined} value={isReactionDisplay(draft.target)?0:draft.insets[key]} onChange={event => edit({ ...draft, insets: { ...draft.insets, [key]: Number(event.target.value) } })}/></label>)}</div>
              <label className="check"><input type="checkbox" disabled={!canEdit || isReactionDisplay(draft.target)} checked={!isReactionDisplay(draft.target) && draft.foregroundOnly} onChange={event => edit({ ...draft, foregroundOnly: event.target.checked })}/>対象ウィンドウが前面のときだけ表示</label>
              <p>前面に限定しない場合、対象が背面でもほかのウィンドウに重なります。</p><p>モニターでは余白・前面限定は使いません。通常・ボーダーレス表示に対応し、OBSへの映り込みは取り込み方式によります。</p>
            </div></details>
            <div className="reaction-save"><div className="reaction-save-status" role="status">{error || view?.error || (busy ? '処理中です…' : dirty ? '未保存の設定があります' : '')}</div><Action className="secondary" disabled={busy || !dirty || !canEdit} onClick={() => { setError(''); beginEdit(); void save(draft, version.current); }}>設定を再保存</Action></div>
          </section>
        </div>
        <div className="reaction-adjust-column">
          <section className="reaction-section reaction-sizes" aria-label="リアクションの大きさ">
            <div className="reaction-section-heading"><h3>リアクションの大きさ</h3><Action className="secondary" disabled={!canEdit} onClick={() => editSizes({ point: '100', area: '100', emotion: '100', cheer: '100', sticker: '100' })}>すべて100%に戻す</Action></div>
            <p>25〜200%・PC/OBS共通。100%が標準です。</p>
            <div className="reaction-size-fields">{REACTION_SIZE_GROUPS.map(group => <div className="reaction-size-row" key={group}>
              <label htmlFor={`reaction-size-${group}`}>{sizeGroups[group].label}</label><input type="range" min="25" max="200" step="1" disabled={!canEdit} aria-label={`${sizeGroups[group].label}の大きさ（スライダー）`} aria-describedby="reaction-size-save-status" value={Math.max(25, Math.min(200, Number(sizes[group]) || 100))} onChange={event => editSizes({ ...sizes, [group]: event.target.value })}/>
              <div className="reaction-size-number"><input id={`reaction-size-${group}`} type="number" min="25" max="200" step="1" disabled={!canEdit} value={sizes[group]} aria-invalid={!!sizeValidation || undefined} aria-describedby="reaction-size-save-status" onChange={event => editSizes({ ...sizes, [group]: event.target.value })}/><span aria-hidden="true">%</span></div>
            </div>)}</div>
            <div className="reaction-save"><p className="reaction-save-status" id="reaction-size-save-status" role="status">{sizeValidation || sizeError || (sizeBusy ? '保存中です…' : sizeDraft ? '保存を待っています…' : '')}</p><Action className="secondary" disabled={sizeBusy || !sizeError || !!sizeValidation || !canEdit} onClick={() => { if (sizeDraft) void saveSizes(sizeDraft, sizeVersion.current); }}>大きさを再保存</Action></div>
          </section>
        </div>
      </div>
    </div>
    <ObsSourceSettingsEntry overlay="reactions" onOpen={onRegisterSource}/>
  </SettingsCard>;
}

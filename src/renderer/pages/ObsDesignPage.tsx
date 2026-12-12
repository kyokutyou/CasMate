import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { useApplicationState } from '../api';
import { commentDesignFromSettings, speechDesignFromSettings, createObsDesignPreset, validateObsDesign } from '../../shared/obs-design';
import type { ApplicationDesign, ObsCommentDesign, ObsSpeechDesign } from '../../shared/obs-design';
import { defaultClockOptions, defaultClockDesign, validateClockDesign, type ClockDesign } from '../../shared/obs-clock';
import { obsDesignTargets, isObsDesignTarget, type ObsDesignTarget } from '../../shared/obs-design-bridge';
import { ClockPreview, ClockPresetCards } from '../obs-style-editor/ClockPreview';
import type { AppSettings } from '../../shared/types';
import type { CommentDesign, SpeechDesign, PresetName, EditorDocument } from '../obs-style-editor/model';
import { createDefaultDocument } from '../obs-style-editor/model';
import { CommentControls, SpeechControls, AdvancedControls, SampleControls } from '../obs-style-editor/EditorControls';
import { ApplicationDesignControls } from '../obs-style-editor/ApplicationDesignControls';
import { Preview } from '../obs-style-editor/Preview';
import { PresetCards } from '../obs-style-editor/PresetCards';
import { SavedDesigns } from '../obs-style-editor/SavedDesigns';
import type { SavedDesignOperation } from '../obs-style-editor/SavedDesigns';
import { createHistory, historyReducer } from '../obs-style-editor/history';
import { useDesignSaving } from '../obs-style-editor/use-design-saving';
import { loadWindowsFonts } from '../windows-fonts';
import { managementThemeStyle } from '../management-themes';
import { managementTextSizeStyle } from '../management-text-sizes';
import '../obs-style-editor/editor.css';
import { ManagementToast } from '../components/ManagementToast';
import { ObsOverlayTestPanel } from '../components/ObsOverlayTestPanel';
import { useSuccessNoticeExpiry } from '../use-success-notice-expiry';
import './obs-design-page.css';

const names = { comments: 'コメント', speech: '音声認識', clock: '日時' };
const editingTabs = [{ id: 'adjust', label: '調整' }, { id: 'presets', label: 'プリセット' }, { id: 'saved', label: '保存済み' }] as const;
type EditingTab = typeof editingTabs[number]['id'];
type EditState = { design: ApplicationDesign; document: EditorDocument };

function tabIndexForKey(key: string, index: number, count: number): number | null {
  switch (key) {
    case 'Home': return 0;
    case 'End': return count - 1;
    case 'ArrowRight': return (index + 1) % count;
    case 'ArrowLeft': return (index + count - 1) % count;
    default: return null;
  }
}

function Editor({ target, active, settings, save, onPending, operateSaved, onNotice, renderObsTest }: { target: ObsDesignTarget; active: boolean; settings: AppSettings;
  save(value: ApplicationDesign): Promise<unknown>; onPending(target: ObsDesignTarget, pending: boolean): void;
  operateSaved(operation: SavedDesignOperation): Promise<unknown>; onNotice(message: string): void; renderObsTest(pending: boolean): ReactNode }) {
  const [editingTab, setEditingTab] = useState<EditingTab>('adjust');
  const clock = settings.application.obsClock;
  const savedCollection = (target === 'clock' ? clock?.saved : settings.application.obsSavedDesigns?.[target]) ?? { nextNumber: 1, items: [] };
  const [copyPending, setCopyPending] = useState(false);
  const [history, dispatch] = useReducer(historyReducer<EditState>, undefined, () => createHistory({
    design: target === 'clock' ? clock?.design ?? defaultClockDesign :
      target === 'comments' ? commentDesignFromSettings(settings.commentOverlay) : speechDesignFromSettings(settings.speechRecognitionOverlay),
    document: createDefaultDocument(),
  }));
  const [revision, setRevision] = useState(0);
  const [fonts, setFonts] = useState<string[]>([]);
  const [fontStatus, setFontStatus] = useState('');
  const [fontBusy, setFontBusy] = useState(false);
  const fontWorking = useRef(false);
  const refreshFonts = useCallback(async () => {
    if (fontWorking.current) return;
    fontWorking.current = true;
    setFontBusy(true);
    try { setFonts(await loadWindowsFonts()); setFontStatus(''); }
    catch { setFontStatus('フォント一覧を取得できませんでした。現在の値は保持しています。'); }
    finally { fontWorking.current = false; setFontBusy(false); }
  }, []);
  useEffect(() => { void refreshFonts(); }, [refreshFonts]);
  const { design } = history.present;
  const saving = useDesignSaving(design, save);
  const remote = target === 'clock' ? clock?.design : target === 'comments' ? settings.commentOverlay.design : settings.speechRecognitionOverlay.design;
  const adopt = saving.adopt;
  useEffect(() => {
    if (!remote || saving.pending || JSON.stringify(remote) === JSON.stringify(design) || documentHasInvalidInput(target)) return;
    adopt(remote);
    dispatch({ type: 'edit', transform: current => ({ ...current, design: remote }) });
    setRevision(value => value + 1);
  }, [remote, design, saving.pending, adopt, target]);
  useEffect(() => { onPending(target, saving.pending || copyPending); }, [target, saving.pending, copyPending, onPending]);
  const document = { ...history.present.document, designs: { ...history.present.document.designs, [target]: design.style } };
  const gesture = { revision, onBegin: () => dispatch({ type: 'begin' }), onEnd: () => dispatch({ type: 'end' }) };
  const patchDesign = (patch: Partial<CommentDesign & SpeechDesign>) => dispatch({ type: 'edit', transform: current => {
    const next = { ...current.design, style: { ...current.design.style, ...patch } };
    return { ...current, design: target === 'clock' ? validateClockDesign(next) : validateObsDesign(target, next) };
  } });
  const patchOuter = (patch: Partial<ObsCommentDesign & ObsSpeechDesign & ClockDesign>) => dispatch({ type: 'edit', transform: current => ({ ...current, design: { ...current.design, ...patch } }) });
  const applyDesign = (next: ApplicationDesign) => {
    dispatch({ type: 'end' });
    dispatch({ type: 'edit', transform: current => ({ ...current, design: next }) });
    setRevision(current => current + 1);
  };
  return <>
    <div className="design-toolbar">
    <div className="history-buttons"><button type="button" disabled={history.past.length === 0 && history.gestureStart === null} onClick={() => { dispatch({ type: 'undo' }); setRevision(value => value + 1); }}>取り消し</button><button type="button" disabled={history.future.length === 0} onClick={() => { dispatch({ type: 'redo' }); setRevision(value => value + 1); }}>やり直し</button></div>
    <div className="design-save-status" aria-live="polite"><span role="status">{saving.error || (saving.pending ? '保存待ち・保存中…' : '自動保存済み')}</span><button type="button" aria-disabled={!saving.error} onClick={() => { if (saving.error) void saving.retry(); }}>再保存</button></div>
    </div>
    <main className="editor-layout">
      <section className="preview-column" aria-label="プレビューと見本"><h2>プレビュー</h2>
        {'layout' in design && <ClockPreview options={clock?.options ?? defaultClockOptions} design={design} active={active}/>}
        {target !== 'clock' && <><Preview target={target} document={document} application={{ comments: { ...settings.commentOverlay, ...(target === 'comments' ? { design: design as ObsCommentDesign } : {}) }, speech: { ...settings.speechRecognitionOverlay, ...(target === 'speech' ? { design: design as ObsSpeechDesign } : {}) } }} />
        <SampleControls target={target} document={document} {...gesture} onPatch={patch => dispatch({ type: 'edit', transform: current => ({ ...current, document: { ...current.document, previews: { ...current.document.previews, [target]: { ...current.document.previews[target], ...patch } } } }) })} /></>}
      </section>
      <aside className="design-column" aria-label={`${names[target]}のデザイン編集`}>
        {renderObsTest(saving.pending || Boolean(saving.error))}
        <SavedDesigns target={target} design={design} collection={savedCollection} invalid={() => documentHasInvalidInput(target)} operate={operateSaved} onApply={applyDesign} onPending={setCopyPending} onNotice={onNotice} showSaved={editingTab === 'saved'} navigation={
          <div className="design-editor-tabs" role="tablist" aria-label="デザインの編集項目">{editingTabs.map((tab, index) => <button key={tab.id} type="button" id={`design-editor-tab-${target}-${tab.id}`} role="tab" aria-selected={editingTab === tab.id} aria-controls={`design-editor-panel-${target}-${tab.id}`} tabIndex={editingTab === tab.id ? 0 : -1} onClick={() => setEditingTab(tab.id)} onKeyDown={event => {
            const nextIndex = tabIndexForKey(event.key, index, editingTabs.length);
            if (nextIndex === null) return;
            event.preventDefault();
            const next = editingTabs[nextIndex].id;
            setEditingTab(next);
            window.document.getElementById(`design-editor-tab-${target}-${next}`)?.focus();
          }}>{tab.label}{tab.id === 'saved' && <span className="saved-design-count">{savedCollection.items.length}</span>}</button>)}</div>
        }/>
        <section className="preset-section" role="tabpanel" id={`design-editor-panel-${target}-presets`} aria-labelledby={`design-editor-tab-${target}-presets`} hidden={editingTab !== 'presets'}>{target === 'clock' ? <ClockPresetCards onSelect={applyDesign}/> : <PresetCards target={target} application onSelect={(name: PresetName) => applyDesign(createObsDesignPreset(target, name))}/>}</section>
        <div className="design-adjust-panel" role="tabpanel" id={`design-editor-panel-${target}-adjust`} aria-labelledby={`design-editor-tab-${target}-adjust`} hidden={editingTab !== 'adjust'}>
        <ApplicationDesignControls design={design} fonts={fonts.includes(design.style.fontFamily) ? fonts : [design.style.fontFamily, ...fonts]} fontBusy={fontBusy} fontStatus={fontStatus} onRefreshFonts={() => { void refreshFonts(); }} onPatchStyle={patchDesign} onPatchOuter={patchOuter} {...gesture}/>
        {target === 'comments' && <CommentControls application compact design={design.style as CommentDesign} onPatch={patchDesign} {...gesture} />}
        {target === 'speech' && <SpeechControls compact design={design.style as SpeechDesign} onPatch={patchDesign} {...gesture}/>}
        {(!('layout' in design) || !design.animation) && <AdvancedControls compact hideLineHeight source={design.style} onPatch={patchDesign} {...gesture}/>}
        </div>
      </aside>
    </main>
  </>;
}

function documentHasInvalidInput(target: ObsDesignTarget) { return !!window.document.querySelector(`#design-panel-${target} [aria-invalid="true"]`); }

export function ObsDesignPage() {
  const api = useApplicationState(true);
  const [target, setTarget] = useState<ObsDesignTarget>(() => {
    const requested = new URLSearchParams(location.search).get('target');
    return isObsDesignTarget(requested) ? requested : 'comments';
  });
  const [visitedClock, setVisitedClock] = useState(target === 'clock');
  useEffect(() => { if (target === 'clock') setVisitedClock(true); }, [target]);
  const [pending, setPending] = useState({ comments: false, speech: false, clock: false });
  const [closeMessage, setCloseMessage] = useState('');
  const [closing, setClosing] = useState(false);
  const [testError, setTestError] = useState('');
  const testNotice = useRef<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: 'success' } | null>(null);
  useSuccessNoticeExpiry(notice, setNotice);
  const testOperation = api.snapshot?.obsSourceTest?.current;
  useEffect(() => {
    if (!api.snapshot) return;
    const key = testOperation ? `${testOperation.id}:${testOperation.phase}` : '';
    if (testNotice.current === null) { testNotice.current = key; return; }
    if (key === testNotice.current) return;
    testNotice.current = key;
    if (testOperation?.needsAttention) { setNotice(null); setTestError(testOperation.message); }
    else if (testOperation?.phase === 'sending' || testOperation?.target.overlay === 'comments' && testOperation.phase === 'complete' && testOperation.message) { setTestError(''); setNotice({ message: testOperation.message, tone: 'success' }); }
  }, [api.snapshot, testOperation]);
  const onPending = useCallback((key: ObsDesignTarget, value: boolean) => setPending(current => current[key] === value ? current : { ...current, [key]: value }), []);
  const unsaved = Object.values(pending).some(Boolean);
  useEffect(() => window.casmateObsDesign?.onTarget(next => { setClosing(false); setCloseMessage(''); setTarget(next); }), []);
  useEffect(() => {
    const receive = (event: MessageEvent) => { if (event.origin === location.origin && event.source === window.opener && isObsDesignTarget(event.data?.target)) setTarget(event.data.target); };
    window.addEventListener('message', receive); return () => window.removeEventListener('message', receive);
  }, []);
  useEffect(() => {
    const blocked = () => unsaved || !!document.querySelector('.obs-design-page [aria-invalid="true"]');
    const unsubscribe = window.casmateObsDesign?.onCloseRequest(() => {
      if (blocked()) setCloseMessage('未保存の変更または入力エラーがあります。入力を修正し、保存完了後に閉じてください。');
      else { setClosing(true); window.casmateObsDesign?.closeReady(); }
    });
    const beforeUnload = (event: BeforeUnloadEvent) => { if (!window.casmateObsDesign && blocked()) event.preventDefault(); };
    window.addEventListener('beforeunload', beforeUnload);
    return () => { unsubscribe?.(); window.removeEventListener('beforeunload', beforeUnload); };
  }, [unsaved]);
  if (!api.snapshot) return <main className="center-message">{api.error || 'デザイン設定を読み込み中…'}</main>;
  const settings = api.snapshot.settings;
  return <div className="obs-design-page obs-style-editor" style={{ ...managementThemeStyle(settings.application.managementTheme), ...managementTextSizeStyle(settings.application.managementTextSize) }}>
    <header className="editor-header"><h1>OBSデザイン編集</h1><div className="design-notifications"><ManagementToast notice={notice}/></div></header>
    <details className="design-help"><summary>使い方・OBSへの反映について</summary><p className="design-css-note">文字や背景を、見本を見ながら調整します。OBSにカスタムCSSを設定している場合、変更が見えないことがあります。見本の文章や寸法は配信へ反映しません。</p></details>
    <fieldset disabled={closing} className="design-editing-fields">
    <nav className="editor-navigation" aria-label="編集対象"><div className="target-tabs" role="tablist" aria-label="編集対象">{obsDesignTargets.map((item, index) => <button key={item} id={`design-tab-${item}`} role="tab" aria-selected={target === item} aria-controls={`design-panel-${item}`} tabIndex={target === item ? 0 : -1} onClick={() => setTarget(item)} onKeyDown={event => {
      const nextIndex = tabIndexForKey(event.key, index, obsDesignTargets.length);
      if (nextIndex === null) return;
      const next = obsDesignTargets[nextIndex];
      setTarget(next); document.getElementById(`design-tab-${next}`)?.focus(); event.preventDefault();
    }}>{names[item]}</button>)}</div><p className="design-close-status" role="status">{closeMessage || testError || api.error || '変更は自動保存され、OBS表示へ反映されます。'}</p></nav>
    {obsDesignTargets.map(item => <section key={item} role="tabpanel" id={`design-panel-${item}`} aria-labelledby={`design-tab-${item}`} hidden={target !== item}>
      {(item !== 'clock' || target === 'clock' || visitedClock) && <Editor target={item} active={target === item && !closing} settings={settings} onPending={onPending} onNotice={message => setNotice({ message, tone: 'success' })}
        renderObsTest={saving => item !== 'clock' && <ObsOverlayTestPanel api={api} state={api.snapshot} target={item} active={target === item && !closing} unsaved={saving}
          invalidSelector={`#design-panel-${item} [aria-invalid="true"]`}
          notice={(message, error) => {
            if (error) { setTestError(message); setNotice(null); }
            else { setTestError(''); setNotice({ message, tone: 'success' }); }
          }}/>
        }
        operateSaved={operation => operation.kind === 'add' ? api.mutate(`/api/obs-design/${item}/saved`, 'POST', operation.body) : api.mutate(`/api/obs-design/${item}/saved/${operation.id}`, 'DELETE')} save={async value => { await api.mutate(`/api/obs-design/${item}`, 'PUT', value); setNotice({ message: `${names[item]}のデザインを保存しました。`, tone: 'success' }); }}/>}
    </section>)}
    </fieldset>
  </div>;
}

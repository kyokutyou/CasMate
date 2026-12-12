import { useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react';
import QRCode from 'qrcode';
import { defaultPollAppearance, defaultPollDraft, validPollAppearance, validPollDraft, type PollAppearance, type PollDraft, type PollManagementSnapshot } from '../../shared/listener-poll';
import { ManagementNavigation } from '../management-navigation';
import { SettingsCard } from './SettingsCard';
import type { ObsSourceRegistrationEntry } from './ObsSourceRegistrationDialog';
import { ObsSourceSettingsEntry } from './ObsSourceSettingsEntry';
import { PollDisplay } from '../poll/PollDisplay';
import './listener-poll-panel.css';

export interface ListenerPollPanelProps {
  request(action?: string, body?: unknown): Promise<PollManagementSnapshot>;
  baseUrl: string; onNotice(message: string, tone: 'success' | 'error'): void;
  onRegisterSource(request: ObsSourceRegistrationEntry): void;
}
type ErrorOwner = 'draft' | 'appearance' | 'action' | 'load' | 'copy';
const publicationLabels = { stopping: '公開を停止中', off: '公開停止中', starting: '公開を準備中', online: '公開中', reconnecting: '再接続中', error: '公開できませんでした' };
const reasons = { manual: '手動締切', deadline: '時間で締切', publicationStopped: '公開停止', interrupted: 'アプリ終了・中断' };
export function ListenerPollPanel({ request, baseUrl, onNotice, onRegisterSource }: ListenerPollPanelProps) {
  const navigation = useContext(ManagementNavigation), active = !navigation || navigation.editor === 'listenerPoll';
  const [view, setView] = useState<PollManagementSnapshot | null>(null);
  const [draft, setDraft] = useState<PollDraft>(() => structuredClone(defaultPollDraft));
  const [appearance, setAppearance] = useState<PollAppearance>({ ...defaultPollAppearance });
  const [draftVersion, setDraftVersion] = useState(0), [appearanceVersion, setAppearanceVersion] = useState(0);
  const [initialSections, setInitialSections] = useState({ publication: false, draft: false });
  const [busy, setBusy] = useState(false), [errors, setErrors] = useState<Partial<Record<ErrorOwner, string>>>({});
  const [qr, setQr] = useState('');
  const draftDirty = useRef(false), appearanceDirty = useRef(false), draftAttempt = useRef(0), appearanceAttempt = useRef(0);
  const pending = useRef(false), sequence = useRef(0), mounted = useRef(true), currentView = useRef(view), notice = useRef(onNotice);
  const [draftUnsaved, setDraftUnsaved] = useState(false), [appearanceUnsaved, setAppearanceUnsaved] = useState(false);
  useEffect(() => { notice.current = onNotice; }, [onNotice]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const apply = useCallback((next: PollManagementSnapshot) => {
    if (!mounted.current) return;
    if (currentView.current?.instance === next.instance && currentView.current.revision > next.revision) return;
    if (!currentView.current) setInitialSections({ publication: !['online', 'reconnecting'].includes(next.publication.status), draft: !next.current });
    currentView.current = next; setView(next);
    if (!draftDirty.current) setDraft(next.draft);
    if (!appearanceDirty.current) setAppearance(next.appearance);
  }, []);
  useEffect(() => {
    if (!active) return;
    let cancelled = false, timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      if (!pending.current) {
        const id = ++sequence.current;
        try { const next = await request(); if (!cancelled && id === sequence.current) { apply(next); setErrors(old => ({ ...old, load: undefined })); } }
        catch { if (!cancelled && id === sequence.current) setErrors(old => ({ ...old, load: '投票の状態を取得できません。再接続しています。' })); }
      }
      if (!cancelled) timer = setTimeout(() => { void load(); }, 1000);
    };
    void load(); return () => { cancelled = true; clearTimeout(timer); };
  }, [active, request, apply]);
  const run = useCallback(async (action: string, body?: unknown, owner: ErrorOwner = 'action', success?: string): Promise<PollManagementSnapshot | null> => {
    if (pending.current) return null;
    pending.current = true; ++sequence.current; setBusy(true);
    try {
      const next = await request(action, body); apply(next);
      if (mounted.current) { setErrors(old => ({ ...old, [owner]: undefined })); if (success) notice.current(success, 'success'); }
      return next;
    } catch (error) {
      const message = error instanceof Error ? error.message : '操作を完了できませんでした。';
      if (mounted.current) { setErrors(old => ({ ...old, [owner]: message })); notice.current(message, 'error'); }
      return null;
    } finally { pending.current = false; if (mounted.current) setBusy(false); }
  }, [request, apply]);
  const editDraft = (value: PollDraft) => { if (pending.current) return; draftDirty.current = true; setDraftUnsaved(true); setDraft(value); setDraftVersion(v => v + 1); };
  const editAppearance = (value: PollAppearance) => { if (pending.current) return; appearanceDirty.current = true; setAppearanceUnsaved(true); setAppearance(value); setAppearanceVersion(v => v + 1); };
  useEffect(() => {
    if (!draftDirty.current || busy || !view?.available || draftAttempt.current === draftVersion) return;
    return schedulePollSave(pending, () => {
      draftAttempt.current = draftVersion;
      if (!validPollDraft(draft)) { setErrors(old => ({ ...old, draft: 'お題は200文字、選択肢は各100文字、制限時間は1〜1440分の整数で入力してください。' })); return; }
      void run('draft', draft, 'draft').then(next => { if (next) { draftDirty.current = false; setDraftUnsaved(false); } });
    });
  }, [draft, draftVersion, busy, view?.available, run]);
  useEffect(() => {
    if (!appearanceDirty.current || busy || !view?.available || appearanceAttempt.current === appearanceVersion) return;
    return schedulePollSave(pending, () => {
      appearanceAttempt.current = appearanceVersion;
      if (!validPollAppearance(appearance)) { setErrors(old => ({ ...old, appearance: '文字サイズは12〜100、色は6桁のカラーコードで入力してください。' })); return; }
      void run('appearance', appearance, 'appearance').then(next => { if (next) { appearanceDirty.current = false; setAppearanceUnsaved(false); } });
    });
  }, [appearance, appearanceVersion, busy, view?.available, run]);
  const url = view?.publication.status === 'online' ? view.publication.url : null;
  useEffect(() => {
    let cancelled = false; setQr('');
    if (url) void QRCode.toDataURL(url, { width: 180, margin: 2, errorCorrectionLevel: 'M' }).then(image => { if (!cancelled) setQr(image); }).catch(() => { if (!cancelled) setErrors(old => ({ ...old, copy: 'QRを作成できませんでした。URLを選択してコピーしてください。' })); });
    return () => { cancelled = true; };
  }, [url]);
  const copy = async (value: string) => {
    if (pending.current) return; pending.current = true; setBusy(true);
    try { await navigator.clipboard.writeText(value); setErrors(old => ({ ...old, copy: undefined })); notice.current('URLをコピーしました。', 'success'); }
    catch { const message = 'コピーできませんでした。表示したURLを選択してコピーしてください。'; setErrors(old => ({ ...old, copy: message })); notice.current(message, 'error'); }
    finally { pending.current = false; setBusy(false); }
  };
  const [qrOpen, setQrOpen] = useState(false);
  const draftSection = useRef<HTMLDetailsElement>(null);
  const showSharing = Boolean(url) || view?.publication.status === 'reconnecting';
  const duplicate = async (id: string) => {
    if ((draft.question.trim() || draft.options.some(option => option.trim()) || draft.durationMinutes !== null) && !window.confirm('今の下書きをこの投票で置き換えますか？')) return;
    const next = await run('duplicate', { id }, 'action', '下書きにコピーしました。');
    if (next) { draftDirty.current = false; setDraftUnsaved(false); draftAttempt.current = draftVersion; setDraft(next.draft); setErrors(old => ({ ...old, draft: undefined }));
      if (draftSection.current) { draftSection.current.open = true;  }
    }
  };
  const warning = Object.values(errors).find(Boolean) || view?.error || (view?.publication.status === 'error' ? view.publication.message : undefined);
  const disabled = busy || !view?.available;
  const current = view?.current;
  const open = current?.closedAt === null;
  const sharingControls = showSharing && <><label><input readOnly value={url ?? ''} aria-label="リスナー用URL"/></label>
        <div className="button-row"><PollButton type="button" className="secondary" disabled={busy || !url} onClick={() => url && void copy(url)}><PollIcon name="copy"/>URLをコピー</PollButton>
        <button type="button" className="secondary" aria-expanded={qrOpen} onClick={() => setQrOpen(!qrOpen)}><PollIcon name="qr"/>QRコード</button></div>{qrOpen && <div className="poll-qr">{qr ? <img src={qr} alt="リスナー用投票ページのQRコード"/> : '準備中…'}</div>}</>;
  return <SettingsCard cardId="listenerPoll" title="リスナー投票" eyebrow="LISTENER POLL" className="listener-poll-panel" navigationWarning={warning}>
    <div className="poll-comparison">
      <section className="poll-console"><div className="poll-card-head"><h3><PollIcon name="chart"/>現在の投票</h3>
        {current && <span className="poll-state" data-open={open}>{open ? '受付中' : '受付終了'}</span>}</div>
        {current ? <><PollTally poll={current}/>
          <label className="poll-reveal"><PollCheckbox type="checkbox" disabled={disabled} checked={current.resultsVisible} onChange={event => void run('reveal', { visible: event.target.checked }, 'action', event.target.checked ? '結果を公開しました。' : '結果を非公開にしました。')} aria-label="投票ページとOBSに結果を公開"/><span>結果を公開<small>投票ページとOBSに表示</small></span><strong>{current.resultsVisible ? '公開中' : '非公開'}</strong></label>
          <div className="button-row poll-console-actions"><PollButton type="button" className="secondary" disabled={disabled || !open} onClick={() => void run('close', undefined, 'action', '投票を締め切りました。')}><PollIcon name="stop"/>投票を締め切る</PollButton><PollButton type="button" className="secondary" disabled={disabled} onClick={() => void duplicate(current.id)}>下書きにコピー</PollButton></div>
        </> : <p>{view ? 'まだ投票はありません。' : '読み込み中…'}</p>}
      </section>
      <section className="poll-preview" aria-label="リスナーからの見え方"><h3><PollIcon name="phone"/>リスナーからの見え方</h3>
        <div className="poll-phone"><div className="poll-phone-screen"><header>きゃすメイト <span>リスナー投票</span></header>
          {!url ? <p>{view ? publicationLabels[view.publication.status] : '読み込み中…'}</p> : current ? <ListenerPreview key={current.id} poll={current}/> : <p>投票の開始をお待ちください。</p>}
        </div></div>
      </section>
    <div className="poll-tools">
    <section className="poll-admin-section"><div className="poll-card-head"><h3><PollIcon name="link"/>投票ページ</h3>
      <span className="poll-public-state" data-online={Boolean(url)}>{view ? publicationLabels[view.publication.status] : '状態を取得中'}</span></div>

      {!initialSections.publication && sharingControls}
      <details open={initialSections.publication}><summary>公開設定</summary>
        <p>公開中はPCときゃすメイトを起動したままにしてください。投票はsrv.usを経由します。機密情報は入力しないでください。</p>
        <div className="button-row"><PollButton type="button" disabled={disabled || !['off', 'error'].includes(view?.publication.status ?? '')} onClick={() => void run('publish', undefined, 'action', '公開の準備を始めました。')}>公開を開始</PollButton>
        <PollButton type="button" className="secondary" disabled={busy || !view || view.publication.status === 'off'} onClick={() => { if (!open || window.confirm('公開を停止すると、受付中の投票も終了します。停止しますか？')) void run('unpublish', undefined, 'action', '公開を停止しました。'); }}>公開を停止</PollButton></div>
        <p className="poll-fixed-status" role="status" tabIndex={view?.publication.message ? 0 : -1}>{view?.publication.message}</p>
      </details>
      {initialSections.publication && sharingControls}
    </section>
    <section className="poll-admin-section"><details ref={draftSection} open={initialSections.draft}><summary><h3><PollIcon name="edit"/>{current ? '次の投票' : '投票を作成'}</h3></summary>
      <fieldset disabled={!view?.available} aria-disabled={busy} onBeforeInput={event => { if (pending.current) event.preventDefault(); }}><label>お題<textarea rows={2} maxLength={200} value={draft.question} onChange={event => editDraft({ ...draft, question: event.target.value })}/></label>
        <div className="poll-draft-options">{draft.options.map((option, index) => <div key={index}><label>選択肢 {index + 1}<input value={option} maxLength={100} onChange={event => editDraft({ ...draft, options: draft.options.map((x, i) => i === index ? event.target.value : x) })}/></label><PollButton type="button" className="secondary" disabled={disabled || draft.options.length <= 2} aria-label={`選択肢 ${index + 1}を削除`} onClick={() => editDraft({ ...draft, options: draft.options.filter((_, i) => i !== index) })}>削除</PollButton></div>)}</div>
        <PollButton type="button" className="secondary" disabled={disabled || draft.options.length >= 10} onClick={() => editDraft({ ...draft, options: [...draft.options, ''] })}>選択肢を追加</PollButton>
        <label className="poll-duration">制限時間（分・空欄なら手動締切）<input type="number" min={1} max={1440} step={1} value={draft.durationMinutes ?? ''} onChange={event => editDraft({ ...draft, durationMinutes: event.target.value === '' ? null : Number(event.target.value) })}/></label>
      </fieldset>
      <div className="poll-save-slot" role="status" tabIndex={errors.draft ? 0 : -1}><span>{errors.draft ?? (draftUnsaved ? busy ? '下書きを保存中…' : '下書きは未保存です。' : '下書きは自動保存されます。')}</span><PollButton type="button" className="secondary" disabled={!errors.draft || busy} onClick={() => { draftAttempt.current = -1; setDraftVersion(v => v + 1); }}>再保存</PollButton></div>
      <div className="button-row"><PollButton type="button" disabled={disabled || open || draftUnsaved || !validPollDraft(draft, true) || view?.publication.status !== 'online'} onClick={() => void run('start', undefined, 'action', '投票を開始しました。')}>投票を開始</PollButton></div>
      <p className="muted">{open ? '今の投票を締め切ると開始できます。' : !url ? '先に投票ページを公開してください。' : '開始後はお題と選択肢を変更できません。'}</p></details>
    </section>
    <section className="poll-admin-section"><details><summary><h3><PollIcon name="history"/>投票履歴</h3><span className="poll-history-count">{view?.history.length ?? 0}件</span></summary>{view?.history.length ? view.history.map(poll => <details key={poll.id} className="poll-history"><summary>{poll.question}</summary><p className="muted">開始 {new Date(poll.startedAt).toLocaleString('ja-JP')}<br/>終了 {new Date(poll.closedAt!).toLocaleString('ja-JP')}</p><PollDisplay poll={poll}/><p className="muted">{poll.closeReason ? reasons[poll.closeReason] : ''}</p><div className="button-row"><PollButton type="button" className="secondary" disabled={disabled} onClick={() => void duplicate(poll.id)}>下書きにコピー</PollButton><PollButton type="button" className="secondary" disabled={disabled} onClick={() => { if (window.confirm(`「${poll.question}」の履歴を削除しますか？`)) void run('delete', { id: poll.id }, 'action', '投票履歴を削除しました。'); }}>履歴を削除</PollButton></div></details>) : <p className="muted">終了した投票はありません。</p>}</details></section>
    <section className="poll-admin-section"><details><summary><h3><PollIcon name="monitor"/>OBSの表示</h3></summary><fieldset disabled={!view?.available} aria-disabled={busy} className="poll-appearance" onBeforeInput={event => { if (pending.current) event.preventDefault(); }}><label>文字サイズ（px）<input type="number" min={12} max={100} value={appearance.fontSize} onChange={event => editAppearance({ ...appearance, fontSize: Number(event.target.value) })}/></label><label>文字色<input type="color" value={appearance.color} onChange={event => editAppearance({ ...appearance, color: event.target.value })}/></label><label>背景色<input type="color" value={appearance.background} onChange={event => editAppearance({ ...appearance, background: event.target.value })}/></label></fieldset>
      <div className="poll-save-slot" role="status" tabIndex={errors.appearance ? 0 : -1}><span>{errors.appearance ?? (appearanceUnsaved ? busy ? '外観を保存中…' : '外観は未保存です。' : '外観は自動保存されます。')}</span><PollButton type="button" className="secondary" disabled={!errors.appearance || busy} onClick={() => { appearanceAttempt.current = -1; setAppearanceVersion(v => v + 1); }}>再保存</PollButton></div>
      <label>OBS用URL<input readOnly value={`${baseUrl}/overlay/poll`}/></label><div className="button-row"><PollButton type="button" className="secondary" disabled={busy} onClick={() => void copy(`${baseUrl}/overlay/poll`)}>OBS用URLをコピー</PollButton></div>
      </details>
    </section>
    </div></div>
    <p className="poll-fixed-status poll-operation-status" role="status" tabIndex={warning ? 0 : -1}>{warning ?? (busy ? '処理しています…' : '')}</p>
    <ObsSourceSettingsEntry overlay="poll" onOpen={onRegisterSource} disabled={busy}/>
  </SettingsCard>;
}

type CurrentPoll = NonNullable<PollManagementSnapshot['current']>;
const iconPaths = {
  chart: 'M4 20v-7m7 7V4m7 16v-9', phone: 'M6 2h12v20H6z', clock: 'M12 3a9 9 0 1 0 .1 0M12 6v6h5',
  stop: 'M6 6h12v12H6z', link: 'm10 14 4-4m-6 2-2 2a3 3 0 0 0 4 5l4-4m-4-6 4-4a3 3 0 0 1 5 4l-2 2',
  copy: 'M8 7h11v14H8zM15 3H4v14', qr: 'M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm12 0h3v3h-3zm6 3v3h-3',
  edit: 'M11 5H4v15h15v-8m-10 2 1-4 8-8 3 3-8 8z', history: 'M3 5v6h6M4 10a8 8 0 1 1 0 6m8-9v5l4 2',
  monitor: 'M2 4h20v13H2zM12 17v4m-5 0h10',
};
function PollIcon({ name }: { name: keyof typeof iconPaths }) {
  return <svg className="poll-icon" aria-hidden="true" viewBox="0 0 24 24"><path d={iconPaths[name]}/></svg>;
}
function PollTally({ poll }: { poll: CurrentPoll }) {
  const total = poll.counts.reduce((sum, votes) => sum + votes, 0);
  const deadline = poll.closedAt ?? poll.endsAt;
  return <>

    <div className="poll-question-row"><div><h4>{poll.question}</h4>
      <small title={deadline ? new Date(deadline).toLocaleString('ja-JP') : undefined}><PollIcon name="clock"/>{deadline ? new Date(deadline).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) + (poll.closedAt ? ' 終了' : ' 締切') : '手動で締切'}</small></div>
      <div className="poll-tally-total">合計<strong>{total}<small>票</small></strong></div>
    </div>
    <ol className="poll-options poll-tally">{poll.options.map((label, index) => {
      const votes = poll.counts[index];
      const percent = total ? Math.round(votes * 1000 / total) / 10 : 0;
      return <li key={index}><div className="poll-option-line"><span>{label}</span><strong>{votes}票 <small>{percent}%</small></strong></div>
        <span className="poll-bar-track" aria-hidden="true"><span style={{ width: percent + '%' }}/></span></li>;
    })}</ol>
  </>;
}

function schedulePollSave(pending: { current: boolean }, save: () => void) {
  let timer = setTimeout(attempt, 500);
  function attempt() {
    // Both timers can fire before React renders busy. Keep the unsent edit eligible to save.
    if (pending.current) timer = setTimeout(attempt, 500);
    else save();
  }
  return () => clearTimeout(timer);
}

function ListenerPreview({ poll }: { poll: CurrentPoll }) {
  const [selected, setSelected] = useState<number>();
  const open = poll.closedAt === null;
  const total = poll.counts.reduce((sum, votes) => sum + votes, 0);
  return <div className="poll-participant"><div className="poll-card-head"><span className="participant-state">{open ? '受付中' : '受付終了'}</span>
    {poll.resultsVisible && <small>合計 {total}票</small>}</div><h4>{poll.question}</h4>
    <ol className="poll-options">{poll.options.map((label, index) => {
      const percent = total ? Math.round(poll.counts[index] * 1000 / total) / 10 : 0;
      return <li key={index}><PollButton type="button" className="secondary" aria-pressed={selected === index} disabled={!open} onClick={() => setSelected(index)}>
        <span className="poll-choice-mark" aria-hidden="true">{selected === index ? '✓' : ''}</span>{label}
        {poll.resultsVisible && <><small>{poll.counts[index]}票（{percent}%）</small><span className="poll-bar-track" aria-hidden="true"><span style={{width: percent + '%'}}/></span></>}
      </PollButton></li>;
    })}</ol>
    {open ? <p>ここで選んでも票数は増えません。</p> : !poll.resultsVisible && <p>結果はまだ公開されていません。</p>}
  </div>;
}

// Keep the active control focusable while an asynchronous operation disables its action.
function PollButton({ disabled, onClick, onFocus, onBlur, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const [focused, setFocused] = useState(false);
  return <button {...props} disabled={disabled && !focused} aria-disabled={Boolean(disabled)}
    onFocus={event => { setFocused(true); onFocus?.(event); }} onBlur={event => { setFocused(false); onBlur?.(event); }}
    onClick={event => { if (disabled) { event.preventDefault(); return; } setFocused(document.activeElement === event.currentTarget); onClick?.(event); }}/>;
}
function PollCheckbox({ disabled, onChange, onFocus, onBlur, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const [focused, setFocused] = useState(false);
  return <input {...props} disabled={disabled && !focused} aria-disabled={Boolean(disabled)}
    onFocus={event => { setFocused(true); onFocus?.(event); }} onBlur={event => { setFocused(false); onBlur?.(event); }}
    onChange={event => { if (disabled) { event.preventDefault(); return; } setFocused(document.activeElement === event.currentTarget); onChange?.(event); }}/>;
}

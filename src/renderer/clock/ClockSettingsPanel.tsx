import { useEffect, useId, useRef, useState } from 'react';
import type { ClockOptions } from '../../shared/obs-clock';
import { CompactFeedback } from '../components/CompactFeedback';
import { ObsDesignButton } from '../components/ObsDesignButton';
import { ObsSourceSettingsEntry } from '../components/ObsSourceSettingsEntry';
import type { ObsSourceRegistrationEntry } from '../components/ObsSourceRegistrationDialog';
import { SettingsCard } from '../components/SettingsCard';
import { SlimSwitch } from '../components/SlimSwitch';
import { useDesignSaving } from '../obs-style-editor/use-design-saving';
import '../components/comment-overlay-panel.css';

interface Props {
  options: ClockOptions;
  onSave(value: ClockOptions): Promise<unknown>;
  onEditDesign(): Promise<unknown> | void;
  onRegisterSource?(request: ObsSourceRegistrationEntry): void;
}

export function ClockSettingsPanel({ options, onSave, onEditDesign, onRegisterSource }: Props) {
  const saveStatusId = useId();
  const [draft, setDraft] = useState(options);
  const { pending, error, retry, adopt } = useDesignSaving(draft, onSave, 0);
  const remote = JSON.stringify(options);
  const lastRemote = useRef(remote);
  useEffect(() => {
    if (pending || lastRemote.current === remote) return;
    lastRemote.current = remote;
    adopt(options);
    setDraft(options);
  }, [options, remote, pending, adopt]);

  const change = (patch: Partial<ClockOptions>) => setDraft(current => ({ ...current, ...patch }));
  const showDate = draft.mode !== 'time';
  const showTime = draft.mode !== 'date';
  return <SettingsCard cardId="obsClock" title="OBS日時表示" eyebrow="" className="comment-overlay-panel obs-clock-panel" navigationWarning={error}>
    <section className="overlay-setting-section" aria-labelledby="clock-options-title">
      <h3 id="clock-options-title">表示する日時</h3>
      <div className="overlay-field-grid">
        <div className="overlay-input"><label htmlFor="clock-mode">表示内容</label>
          <select id="clock-mode" value={draft.mode} onChange={event => change({ mode: event.target.value as ClockOptions['mode'] })}>
            <option value="both">日付と時刻</option><option value="date">日付のみ</option><option value="time">時刻のみ</option>
          </select>
        </div>
        <div className="overlay-input"><label htmlFor="clock-date-format">日付の書式</label>
          <select id="clock-date-format" disabled={!showDate} value={draft.dateFormat} onChange={event => change({ dateFormat: event.target.value as ClockOptions['dateFormat'] })}>
            <option value="ymd">2026/11/23</option><option value="japanese">2026年11月23日</option><option value="md">11/23</option>
          </select>
        </div>
        <div className="overlay-input"><label htmlFor="clock-hour-format">時刻の書式</label>
          <select id="clock-hour-format" disabled={!showTime} value={draft.hourFormat} onChange={event => change({ hourFormat: event.target.value as ClockOptions['hourFormat'] })}>
            <option value="24">24時間</option><option value="12">12時間（AM / PM）</option>
          </select>
        </div>
      </div>
      <div className="overlay-switch-row"><strong>曜日を表示</strong>
        <SlimSwitch label="曜日を表示" disabled={!showDate} checked={draft.showWeekday} onChange={showWeekday => change({ showWeekday })}/>
      </div>
      <div className="overlay-switch-row"><strong>秒を表示</strong>
        <SlimSwitch label="秒を表示" disabled={!showTime} checked={draft.showSeconds} onChange={showSeconds => change({ showSeconds })}/>
      </div>
      <div className="button-row">
        <button type="button" className="secondary small" aria-disabled={!error} onClick={() => { if (error) void retry(); }}>再保存</button>
        <CompactFeedback id={saveStatusId} className={error ? 'field-error' : 'muted'} role="status" reserve={['自動保存済み', '保存しています…', '設定を保存できませんでした。再保存してください。']}>
          {error || (pending ? '保存しています…' : '自動保存済み')}
        </CompactFeedback>
      </div>
    </section>
    <ObsDesignButton target="clock" onEdit={onEditDesign}/>
    {onRegisterSource && <ObsSourceSettingsEntry overlay="clock" onOpen={onRegisterSource} disabled={pending || Boolean(error)} statusId={saveStatusId}/>}
  </SettingsCard>;
}

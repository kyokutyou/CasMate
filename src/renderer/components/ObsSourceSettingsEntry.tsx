import { useId } from 'react';
import { obsOverlayDefinitions } from '../../shared/obs-source-registration';
import type { ObsSourceRegistrationEntry } from './ObsSourceRegistrationDialog';
import './obs-source-settings-entry.css';

interface Props {
  overlay: keyof typeof obsOverlayDefinitions;
  onOpen(request: ObsSourceRegistrationEntry): void;
  disabled?: boolean;
  statusId?: string;
}

export function ObsSourceSettingsEntry({ overlay, onOpen, disabled, statusId }: Props) {
  const id = useId();
  const headingId = `${id}-heading`;
  const descriptionId = `${id}-description`;
  return <section className="obs-settings-registration" aria-labelledby={headingId}>
    <div>
      <h2 id={headingId}>OBSへの追加</h2>
      <p id={descriptionId}>OBSで編集中のシーンに追加します。</p>
    </div>
    <button id={`obs-settings-register-${overlay}`} type="button" className="secondary" aria-haspopup="dialog" aria-controls="obs-source-registration-dialog"
      aria-describedby={disabled && statusId ? `${descriptionId} ${statusId}` : descriptionId}
      aria-disabled={disabled || undefined} onClick={event => {
        if (disabled) return;
        onOpen({ target: { kind: 'overlay', overlay }, title: obsOverlayDefinitions[overlay].title, entry: event.currentTarget });
      }}>
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4m0-14v6m-3-3h6"/>
      </svg>
      OBSに追加
    </button>
  </section>;
}

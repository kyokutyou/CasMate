import { isReactionDisplay, type ReactionWindow } from '../../shared/listener-reactions';

const appNames = new Map([
  ['chrome', 'Google Chrome'], ['msedge', 'Microsoft Edge'], ['firefox', 'Mozilla Firefox'],
  ['obs64', 'OBS Studio'], ['obs32', 'OBS Studio'], ['notepad', 'メモ帳'],
  ['windowsterminal', 'Windows Terminal'], ['explorer', 'エクスプローラー'],
]);

// React 19's DOM nesting checks still expect only options and groups inside a select.
// Let the browser mirror the selected option into a label that can shrink beside the arrow.
function attachSelectedContent(select: HTMLSelectElement | null) {
  if (!select || !('HTMLSelectedContentElement' in window)) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.append(document.createElement('selectedcontent'));
  select.prepend(button);
  return () => button.remove();
}

function monitorOption(monitor: ReactionWindow) {
  const display = monitor.displayName || monitor.label?.replace(/^モニター\s+/u, '').replace(/\s*·\s*\d+\s*×\s*\d+$/u, '') || monitor.title;
  const name = display.replace(/^\\\\\.\\/u, '');
  const orientation = monitor.width === monitor.height ? '正方形' : monitor.width > monitor.height ? '横' : '縦';
  return <option key={monitor.id} value={monitor.id} data-orientation={orientation}>
    {name}{'　'}{monitor.width} × {monitor.height}（{orientation}）
  </option>;
}

function windowOption(target: ReactionWindow) {
  const process = target.processName.replace(/\.exe$/iu, '');
  const app = appNames.get(process.toLowerCase()) ?? (process || target.title);
  const title = target.title && target.title !== app ? target.title : '';
  return <option key={target.id} value={target.id} className="reaction-window-option">
    {app}{title && '\n'}{title}
  </option>;
}

interface Props {
  targets: ReactionWindow[];
  selectedId: string;
  placeholder: string | null;
  disabled: boolean;
  onSelect(target: ReactionWindow | null): void;
}

export function ReactionTargetSelect({ targets, selectedId, placeholder, disabled, onSelect }: Props) {
  const monitors = targets.filter(isReactionDisplay);
  const windows = targets.filter(target => !isReactionDisplay(target));
  const value = placeholder ? '@unresolved-target' : selectedId;
  return <label>表示先<select ref={attachSelectedContent} className="reaction-target-select" value={value} disabled={disabled} onChange={event => {
    const id = event.currentTarget.value;
    if (id === value) return;
    if (!id) onSelect(null);
    else {
      const target = targets.find(candidate => candidate.id === id);
      if (target) onSelect(target);
    }
  }}>
    <option value="">OBSから自動選択（公開時）</option>
    {placeholder && <option value={value} disabled>{placeholder}</option>}
    {monitors.length > 0 && <optgroup label={`モニター ${monitors.length}台`}>{monitors.map(monitorOption)}</optgroup>}
    {windows.length > 0 && <optgroup label={`ウィンドウ ${windows.length}件`}>{windows.map(windowOption)}</optgroup>}
  </select></label>;
}

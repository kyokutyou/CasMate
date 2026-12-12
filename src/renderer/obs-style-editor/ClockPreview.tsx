import { memo, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clockPresets, defaultClockOptions, type ClockDesign, type ClockOptions } from '../../shared/obs-clock';
import { ClockDisplay } from '../clock/ClockDisplay';
import { SelectControl } from './controls';

const cardTime = new Date(2026, 10, 23, 21, 8, 36);
const cardOptions = { ...defaultClockOptions, showSeconds: true };

function ClockViewport({ options, design, thumbnail = false, active = true, background = 'checker' }: {
  options: ClockOptions; design: ClockDesign; thumbnail?: boolean; active?: boolean; background?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  const [size, setSize] = useState({ width: 640, height: 240, scale: 1 });
  useLayoutEffect(() => {
    const element = host.current!;
    setRoot(element.shadowRoot ?? element.attachShadow({ mode: 'open' }));
  }, []);
  useLayoutEffect(() => {
    const element = host.current;
    const box = surface.current?.firstElementChild;
    if (!root || !element || !(box instanceof HTMLElement)) return;
    const fit = () => {
      const margin = Math.max(8, design.style.edge);
      const width = Math.max(thumbnail ? 1 : 640, Math.max(box.offsetWidth, box.scrollWidth) + margin * 2);
      const height = Math.max(thumbnail ? 1 : 240, Math.max(box.offsetHeight, box.scrollHeight) + margin * 2);
      if (!element.clientWidth || !element.clientHeight) return;
      const scale = Math.min(1, element.clientWidth / width, element.clientHeight / height);
      setSize(current => current.width === width && current.height === height && current.scale === scale ? current : { width, height, scale });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    observer.observe(box, { box: 'border-box' });
    return () => observer.disconnect();
  }, [root, thumbnail, design.style.edge, design.animation]);
  return <>
    <div ref={host} className={thumbnail ? 'preset-thumbnail' : `editor-preview-stage background-${background}`}
      aria-hidden={thumbnail || undefined} inert={thumbnail || undefined}/>
    {root && createPortal(<div ref={surface} style={{ position: 'absolute', width: size.width, height: size.height, overflow: 'hidden',
      ...(thumbnail
        ? { left: '50%', top: '50%', transform: `translate(-50%, -50%) scale(${size.scale})` }
        : { right: 0, top: 0, transformOrigin: 'top right', transform: `scale(${size.scale})` }) }}>
      <ClockDisplay options={options} design={design} now={thumbnail ? cardTime : undefined} active={active}/>
    </div>, root)}
    {!thumbnail && <p className="editor-preview-caption">{size.width} × {size.height} px · 表示倍率 {(size.scale * 100).toFixed(1)}%</p>}
  </>;
}

export const ClockThumbnail = memo(function ClockThumbnail({ design }: { design: ClockDesign }) {
  return <ClockViewport options={cardOptions} design={design} thumbnail/>;
});

export function ClockPreview({ options, design, active }: { options: ClockOptions; design: ClockDesign; active: boolean }) {
  const [background, setBackground] = useState('checker');
  return <section className="editor-preview" aria-label="OBS表示プレビュー">
    <ClockViewport options={options} design={design} active={active} background={background}/>
    <SelectControl label="見本の背景" value={background} onChange={setBackground}>
      <option value="checker">市松</option><option value="white">白</option><option value="black">黒</option>
    </SelectControl>
  </section>;
}

export function ClockPresetCards({ onSelect }: { onSelect(design: ClockDesign): void }) {
  const id = useId();
  return <><p className="panel-note">適用後はプレビューで見え方を確認してください。</p>
    <div className="preset-buttons" role="group" aria-label="デザインのプリセット">
      {clockPresets.map(preset => <div className="preset-card" data-preset={preset.id} key={preset.id}>
        <button type="button" aria-label={preset.label} aria-describedby={`${id}-${preset.id}`} onClick={() => onSelect(structuredClone(preset.design))}>
          <span className="preset-name">{preset.label}</span><span className="preset-summary" id={`${id}-${preset.id}`}>{preset.summary}</span>
        </button>
        <ClockThumbnail design={preset.design}/>
      </div>)}
    </div></>;
}

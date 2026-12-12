import { useEffect, useState, type CSSProperties } from 'react';
import type { ClockDesign, ClockOptions } from '../../shared/obs-clock';
import { fontFamily, rgba, shadow } from '../obs-style-values';
import { formatClock } from './format-clock';
import { ClockField } from './ClockField';
import { MotionClock } from './MotionClock';

interface ClockDisplayProps {
  options: ClockOptions;
  design: ClockDesign;
  now?: Date;
  active?: boolean;
}

export function ClockDisplay(props: ClockDisplayProps) {
  return props.design.animation
    ? <MotionClock {...props} animation={props.design.animation}/>
    : <TextClock {...props}/>;
}

function TextClock({ options, design, now, active = true }: ClockDisplayProps) {
  const [current, setCurrent] = useState(() => new Date());
  const live = active && now === undefined;
  const interval = options.showSeconds && options.mode !== 'date' ? 1000 : 60_000;
  useEffect(() => {
    if (!live) return;
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      if (document.hidden) return;
      const instant = new Date();
      setCurrent(instant);
      timer = setTimeout(refresh, interval - instant.getTime() % interval);
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('obsSourceVisibleChanged', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('obsSourceVisibleChanged', refresh);
    };
  }, [live, interval]);

  const instant = now ?? current;
  const { date, time } = formatClock(instant, options);
  const { style } = design;
  const appearance: CSSProperties = {
    position: 'absolute', top: style.edge, right: style.edge, display: 'inline-flex', flexDirection: design.layout,
    alignItems: design.layout === 'row' ? 'baseline' : 'flex-end', columnGap: '0.3em', whiteSpace: 'nowrap',
    fontFamily: fontFamily(style.fontFamily), fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight,
    fontVariantNumeric: 'tabular-nums', color: style.textColor, backgroundColor: rgba(style.backgroundColor, style.backgroundOpacity),
    padding: `${style.paddingY}px ${style.paddingX}px`, borderRadius: style.radius,
    border: style.border.enabled ? `${style.border.width}px solid ${rgba(style.border.color, style.border.opacity)}` : 'none',
    boxShadow: shadow(style.cardShadow), textShadow: shadow(style.textShadow),
    WebkitTextStroke: style.outline.enabled ? `${style.outline.width}px ${style.outline.color}` : undefined,
    paintOrder: 'stroke fill',
  };
  return <time className="obs-clock" dateTime={instant.toISOString()} style={appearance}>
    {options.mode !== 'time' && <ClockField part="date" design={design} value={date}/>}
    {options.mode !== 'date' && <ClockField part="time" design={design} value={time}/>}
  </time>;
}

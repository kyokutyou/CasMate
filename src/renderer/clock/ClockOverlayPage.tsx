import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { validateClockDesign, validateClockOptions, type ClockDesign, type ClockOptions } from '../../shared/obs-clock';
import { measureClock } from './measure-clock';
import { useTransparentDocument } from '../use-transparent-document';
import { ClockDisplay } from './ClockDisplay';

export function ClockOverlayPage() {
  useTransparentDocument();
  const [appearance, setAppearance] = useState<{ options: ClockOptions; design: ClockDesign } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const clock = host.current?.querySelector('time');
    if (!clock || !appearance) return;
    const root = document.documentElement;
    const measuring = location.hash === '#measure-clock';
    const { size, top, right } = measureClock(clock, appearance.design);
    clock.style.setProperty('--clock-ink-top', top + 'px');
    clock.style.setProperty('--clock-ink-right', right + 'px');
    clock.style.top = size.top + top + 'px';
    clock.style.right = size.right + right + 'px';
    if (measuring) root.dataset.clockSize = JSON.stringify(size);
    const fit = () => {
      const width = Math.max(1, innerWidth), height = Math.max(1, innerHeight);
      const ratio = Math.min(width / size.width, height / size.height);
      const pageZoom = Math.min(1, width / (size.width + size.right), height / (size.height + size.top));
      clock.style.setProperty('--clock-page-zoom', String(pageZoom));
      clock.style.setProperty('--clock-fit', String(ratio));
      // Older registered sources use a transform. Account for the default page zoom in that transform.
      const legacyScale = Math.min(1, ratio) / pageZoom;
      clock.style.setProperty('--clock-top', top * legacyScale + 'px');
      clock.style.setProperty('--clock-right', right * legacyScale + 'px');
      clock.style.setProperty('--clock-scale', String(legacyScale));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => { window.removeEventListener('resize', fit); delete root.dataset.clockSize; };
  }, [appearance]);
  useEffect(() => {
    const events = new EventSource('/api/overlays/clock/events');
    events.onmessage = event => {
      try {
        const data = JSON.parse(event.data);
        setAppearance({ options: validateClockOptions(data.options), design: validateClockDesign(data.design) });
      } catch { /* Keep the last valid appearance while EventSource awaits an update. */ }
    };
    return () => { events.onmessage = null; events.close(); };
  }, []);
  return appearance && <div className="clock-overlay" ref={host}><ClockDisplay {...appearance} active={location.hash !== '#measure-clock'}/></div>;
}

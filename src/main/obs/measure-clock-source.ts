import { BrowserWindow } from 'electron';
import type { ClockSourceSize } from '../../shared/obs-clock';

/** Load the public clock on the streaming PC so its installed fonts and saved settings are used. */
export async function measureClockSource(url: string): Promise<ClockSourceSize> {
  const window = new BrowserWindow({ show: false, webPreferences: {
    sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false, spellcheck: false,
  } });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = async () => {
      await window.loadURL(url + '#measure-clock');
      const json: string = await window.webContents.executeJavaScript(`new Promise(resolve => {
        const root = document.documentElement;
        const ready = () => {
          if (root.dataset.clockSize) { observer.disconnect(); resolve(root.dataset.clockSize); }
        };
        const observer = new MutationObserver(ready);
        observer.observe(root, { attributes: true, attributeFilter: ['data-clock-size'] });
        ready();
      })`);
      return JSON.parse(json) as ClockSourceSize;
    };
    return await Promise.race([read(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Clock measurement timed out')), 8000);
    })]);
  } finally {
    clearTimeout(timer);
    if (!window.isDestroyed()) window.destroy();
  }
}

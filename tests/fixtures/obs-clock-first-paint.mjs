import assert from 'node:assert/strict';
import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';
import pngjs from 'pngjs';

const [file, directory] = process.argv.slice(2);
app.disableHardwareAcceleration();
app.setPath('userData', join(directory, 'profile'));
app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false, width: 280, height: 300, useContentSize: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: false, spellcheck: false } });
  try {
    await window.loadFile(file);
    const frames = await window.webContents.executeJavaScript(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      resolve([...document.querySelectorAll('iframe')].map(frame => {
        const root = frame.contentDocument.documentElement, body = frame.contentDocument.body, view = frame.contentWindow;
        const rect = frame.getBoundingClientRect(), css = view.getComputedStyle(root);
        return { color: css.backgroundColor, scheme: css.colorScheme, fill: view.getComputedStyle(body).backgroundImage,
          hydrated: !!frame.contentDocument.querySelector('#root')?.childElementCount, x: rect.x + 40, y: rect.y + 40 };
      }));
    })))`);
    const image = pngjs.PNG.sync.read((await window.webContents.capturePage(undefined, { stayHidden: true })).toPNG());
    for (const frame of frames) {
      assert.equal(frame.hydrated, false);
      assert.equal(frame.color, 'rgba(0, 0, 0, 0)');
      assert.equal(frame.fill, 'none');
      assert.match(frame.scheme, /light/);
      const offset = (Math.round(frame.y * image.height / 300) * image.width + Math.round(frame.x * image.width / 280)) * 4;
      assert.deepEqual([...image.data.subarray(offset, offset + 4)], [23, 91, 157, 255]);
    }
    console.log('PASS: transparent before clock hydration');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally { window.destroy(); app.exit(process.exitCode ?? 0); }
});

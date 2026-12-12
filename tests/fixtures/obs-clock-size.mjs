import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow } from 'electron';

const [moduleFile, directory, port] = process.argv.slice(2);
app.setPath('userData', join(directory, 'profile'));
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const { measureClockSource } = await import(pathToFileURL(moduleFile));
  const { presets, css, legacyCss, options } = JSON.parse(await readFile(join(directory, 'appearance.json'), 'utf8'));
  const origin = 'http://127.0.0.1:' + port, url = origin + '/overlay/clock';
  const first = await measureClockSource(url);
  assert.ok(first.width > 80 && first.width < 360 && first.height > 40 && first.height < 180);
  const view = new BrowserWindow({ show: false, frame: false, useContentSize: true, width: first.width * 4, height: first.height * 4,
    webPreferences: { sandbox: true, backgroundThrottling: false } });
  await view.loadURL(url);
  const compactStylesheet = await view.webContents.insertCSS(css);
  // Advance only the renderer's local clock. The Windows clock and its zone stay untouched.
  await view.webContents.executeJavaScript(`{
    const RealDate = Date;
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length || !window.testInstant ? args : [window.testInstant])); }
    };
    window.setClock = parts => { window.testInstant = +new RealDate(...parts); dispatchEvent(new Event('pageshow')); };
    void Object.defineProperty(document, 'hidden', { get: () => false });
  }`);
  const verify = async (preset, expectedScale) => {
    const layout = await view.webContents.executeJavaScript(`new Promise(resolve => {
      const check = () => {
        const el = document.querySelector('time');
        if (!el || el.style.fontSize !== '${preset.design.style.fontSize}px' || !el.style.getPropertyValue('--clock-scale')) return setTimeout(check, 10);
        const r = el.getBoundingClientRect();
        resolve({ top: r.top, right: innerWidth-r.right, left: r.left, bottom: innerHeight-r.bottom, scale: +getComputedStyle(el).zoom });
      }; check();
    })`);
    for (const edge of ['left', 'top', 'right', 'bottom']) assert.ok(layout[edge] >= -1, JSON.stringify(layout));
    if (expectedScale === 4) {
      assert.equal(layout.scale, 4);
      assert.equal(Math.round(layout.top / 4) + first.top, 24);
      assert.equal(Math.round(layout.right / 4) + first.right, 24);
    } else assert.ok(layout.scale > 0 && layout.scale < 4);
  };
  await verify(presets[0], 4);
  async function checkPositions() {
    const instants = [[2024,1,29,9,59,59], [2024,1,29,10,0,0], [2024,1,29,11,59,59], [2024,1,29,12,0,0],
      [2024,2,1,0,0,0], [2026,11,31,23,59,59], [2027,0,1,0,0,0], [2027,8,30,23,59,59], [2027,9,1,0,0,0],
      ...Array.from({ length: 7 }, (_, i) => [2027,9,8+i,10,10,10])];
    let previous;
    for (const instant of instants) {
      const layout = await view.webContents.executeJavaScript(`(async () => {
        setClock(${JSON.stringify(instant)});
        const clock = document.querySelector('time');
        if (+new Date(clock.dateTime) !== window.testInstant) await new Promise(resolve => {
          const observer = new MutationObserver(() => { observer.disconnect(); resolve(); });
          observer.observe(clock, { attributes: true, attributeFilter: ['datetime'] });
        });
        return { now: +new Date(clock.dateTime), expected: window.testInstant,
          boxes: [clock,...clock.querySelectorAll('span')].map(el => {
            const r = el.getBoundingClientRect();
            return el === clock || el.parentElement === clock ? [r.x,r.y,r.width,r.height] : [r.x,r.y,r.width];
          }) };
      })()`);
      assert.equal(layout.now, layout.expected);
      if (previous) assert.deepEqual(layout.boxes, previous);
      previous = layout.boxes;
    }
  }
  await checkPositions();
  const broadcast = presets[1].design;
  async function put(suffix, value) {
    const response = await fetch(origin + '/api/obs-design/clock' + suffix, { method: 'PUT',
      headers: { Origin: origin, 'X-CasMate-Token': 'size-fixture', 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    assert.equal(response.status, 200);
  }
  await put('/options', { ...options, dateFormat: 'japanese', hourFormat: '12', showSeconds: true });
  await put('', { ...broadcast, style: { ...broadcast.style, fontFamily: 'Georgia' } });
  await verify(presets[1]);
  await checkPositions();
  const second = await measureClockSource(url);
  assert.ok(second.width > first.width && second.height < first.height);
  const animated = presets.filter(preset => preset.design.animation);
  const pictures = new Set();
  view.setContentSize(1200, 560);
  for (const { design } of animated) {
    await put('', design);
    assert.deepEqual(await measureClockSource(url), { width: 600, height: 280, top: 24, right: 24, animated: true });
    // The injected date fixes the drawing, including every decorative layer, during each comparison.
    // Wait for the live document's SSE update and HiDPI backing store, then sample the full painted face.
    const previous = [...pictures].at(-1) ?? '';
    const picture = await view.webContents.executeJavaScript(`new Promise((resolve,reject) => {
      const end = performance.now() + 4000;
      const previous = ${JSON.stringify(previous)};
      function sample() {
        const canvas = document.querySelector('time canvas');
        if (canvas) {
          const box = canvas.getBoundingClientRect();
          const density = Math.min(devicePixelRatio, 1200 / box.width, 560 / box.height);
          if (box.width > 600 && box.width <= innerWidth + 1 && box.height <= innerHeight + 1 &&
              Math.abs(canvas.width - box.width * density) < 1 &&
              Math.abs(canvas.height - box.height * density) < 1) {
            const swatch = document.createElement('canvas');
            swatch.width = 32; swatch.height = 16;
            const ctx = swatch.getContext('2d');
            ctx.drawImage(canvas, 0, 0, 32, 16);
            const pixel = ctx.getImageData(3, 3, 1, 1).data;
            const image = swatch.toDataURL();
            if (pixel[3] === 255 && image !== previous) return resolve(image);
          }
        }
        if (performance.now() >= end) return reject(Error('animated clock was not painted at viewport density'));
        setTimeout(sample, 20);
      } sample();
    })`);
    assert.ok(!pictures.has(picture), design.animation);
    pictures.add(picture);
  }
  assert.equal(pictures.size, 5);
  // Reproduce the full 4× zoom of an already registered browser source without requiring a 2400px desktop.
  const oldZoom = await view.webContents.insertCSS('.obs-clock { zoom: 4 !important }');
  const legacy = await view.webContents.executeJavaScript(`(() => {
    dispatchEvent(new Event('resize'));
    const canvas = document.querySelector('time canvas'), rect = canvas.getBoundingClientRect();
    return [rect.width, rect.height, canvas.width, canvas.height];
  })()`);
  assert.deepEqual(legacy, [2400, 1120, 1200, 560]);
  await view.webContents.removeInsertedCSS(oldZoom);
  const larger = { ...animated[0].design, style: { ...animated[0].design.style, edge: 30, fontSize: 84 } };
  await put('', larger);
  assert.deepEqual(await measureClockSource(url), { width: 900, height: 420, top: 30, right: 30, animated: true });

  await view.webContents.removeInsertedCSS(compactStylesheet);
  view.setContentSize(1920, 1080);
  const oversized = { ...larger, style: { ...larger.style, fontSize: 200 } };
  await put('', oversized);
  const manual = await view.webContents.executeJavaScript(`new Promise((resolve, reject) => {
    const deadline = performance.now() + 4000;
    function check() {
      const face = document.querySelector('time');
      if (innerWidth === 1920 && face?.style.width === '2143px') {
        const box = face.getBoundingClientRect();
        return resolve({ left: box.left, top: box.top, right: box.right, bottom: box.bottom,
          viewportWidth: innerWidth, viewportHeight: innerHeight });
      }
      if (performance.now() >= deadline) return reject(Error('manual clock did not receive the larger design'));
      setTimeout(check, 20);
    }
    check();
  })`);
  assert.ok(manual.left >= -1 && manual.top > 0 && manual.right < manual.viewportWidth &&
    manual.bottom <= manual.viewportHeight, JSON.stringify(manual));
  const legacyStylesheet = await view.webContents.insertCSS(legacyCss);
  const legacyViewport = await view.webContents.executeJavaScript(`(() => {
    const box = document.querySelector('time').getBoundingClientRect();
    return [box.width, innerWidth, box.top, innerWidth - box.right];
  })()`);
  assert.ok(Math.abs(legacyViewport[0] - legacyViewport[1]) < 1 && Math.abs(legacyViewport[2]) < 1 &&
    Math.abs(legacyViewport[3]) < 1, JSON.stringify(legacyViewport));
  await view.webContents.removeInsertedCSS(legacyStylesheet);
  console.log('PASS compact clock');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });

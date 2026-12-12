import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { clockPresets, clockSourceCss, compactClockCss, defaultClockOptions } from '../src/shared/obs-clock';
import { runElectronFixture } from './helpers/electron-fixture';
import { AppState } from '../src/main/core/app-state';
import { createDefaultSettings } from '../src/main/core/settings';
import { createHttpApplication } from '../src/main/server/local-server';

it('登録用の実測、等倍表示、保存後の枠内への縮小をElectronで確認する', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'casmate-clock-size-'));
  await build({ logLevel: 'error', build: { outDir: dir, emptyOutDir: false } });
  await build({ configFile: false, logLevel: 'error', build: { outDir: dir, emptyOutDir: false,
    lib: { entry: resolve('src/main/obs/measure-clock-source.ts'), formats: ['es'], fileName: () => 'measure.mjs' },
    rolldownOptions: { external: ['electron'] } } });
  await writeFile(join(dir, 'appearance.json'), JSON.stringify({
    css: clockSourceCss(4), legacyCss: compactClockCss, options: defaultClockOptions, presets: clockPresets,
  }));
  const state = new AppState(createDefaultSettings());
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  server.on('request', createHttpApplication({ state, staticDirectory: dir, port, operationToken: 'size-fixture' }));
  try {
    const result = await runElectronFixture('tests/fixtures/obs-clock-size.mjs', join(dir, 'measure.mjs'), dir, [String(port)]);
    expect(result.stdout).toContain('PASS compact clock');
  } finally { server.closeAllConnections(); server.close(); state.dispose(); }
}, 60_000);

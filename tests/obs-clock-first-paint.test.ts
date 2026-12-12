import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { expect, it } from 'vitest';
import { AppState } from '../src/main/core/app-state';
import { createDefaultSettings } from '../src/main/core/settings';
import { createHttpApplication } from '../src/main/server/local-server';
import { runElectronFixture } from './helpers/electron-fixture';

it('時計の初回HTMLは管理認証を含まず、JS実行前・共通CSS適用後とも背後の映像を覆わない', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'casmate-clock-first-paint-'));
  const index = await readFile('index.html', 'utf8');
  const css = await readFile('src/renderer/styles.css', 'utf8');
  const state = new AppState(createDefaultSettings());
  const app = createHttpApplication({ state, staticDirectory: directory, port: 3000, operationToken: 'fixture-private' });
  try {
    for (const [name, stylesheet] of [['cold', ''], ['styled', '<link rel="stylesheet" href="shared.css">']]) {
      await writeFile(join(directory, 'index.html'), index.replace('</head>', stylesheet + '</head>'));
      const shell = await request(app).get('/overlay/clock').set('Host', '127.0.0.1:3000');
      expect(shell.status).toBe(200);
      expect(shell.text).not.toMatch(/fixture-private|casmate-management/);
      await writeFile(join(directory, name + '.html'), shell.text);
    }
    await writeFile(join(directory, 'shared.css'), css);
    const underlay = join(directory, 'underlay.html');
    await writeFile(underlay, '<style>body{margin:0;background:rgb(23,91,157)}iframe{display:block;border:0;width:240px;height:120px}</style>' +
      '<iframe sandbox="allow-same-origin" src="cold.html"></iframe><iframe sandbox="allow-same-origin" src="styled.html"></iframe>');
    const result = await runElectronFixture('tests/fixtures/obs-clock-first-paint.mjs', underlay, directory);
    expect(result.stdout).toContain('PASS: transparent before clock hydration');
  } finally { state.dispose(); }
}, 30_000);

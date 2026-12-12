import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { runElectronFixture } from './helpers/electron-fixture';

it('renders reactions management and preserves operation positions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'casmate-poll-layout-'));
  try {
    await build({ configFile: false, plugins: [react()], logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' }, oxc: { jsx: { development: false } }, build: { outDir: directory, emptyOutDir: false, cssCodeSplit: false, lib: { entry: resolve('tests/fixtures/listener-reactions-renderer.tsx'), name: 'PollLayout', formats: ['iife'], fileName: () => 'harness.js', cssFileName: 'harness' } } });
    const html = join(directory, 'index.html'); await writeFile(html, '<!doctype html><html lang="ja"><meta charset="utf-8"><link rel="stylesheet" href="harness.css"><div id="root"></div><script src="harness.js"></script></html>');
    const { stdout } = await runElectronFixture('tests/fixtures/listener-reactions-layout.mjs', html, directory, [resolve('tmp/listener-reactions-layout')], 240_000);
    expect(stdout).toContain('PASS: reactions layouts and stable action feedback');
    const browser = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
    expect(browser).toBeTruthy();
    const result = await promisify(execFile)(browser!, ['--headless', '--disable-gpu', '--window-size=1000,800',
      `--user-data-dir=${join(directory, 'browser-profile')}`, '--virtual-time-budget=15000', '--dump-dom', pathToFileURL(html).href + '#capture-choice'],
    { cwd:directory, timeout:30000, windowsHide:true, maxBuffer:2*1024*1024 });
    expect(result.stdout.match(/data-capture-choice="([^"]*)"/u)?.[1]).toBe('passed');
  } finally {
    const safe = resolve(directory).startsWith(resolve(tmpdir()) + '\\casmate-poll-layout-');
    expect(safe).toBe(true);
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}, 270_000);

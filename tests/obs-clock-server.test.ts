import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { get, type IncomingMessage } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import request from 'supertest';
import { expect, it, vi } from 'vitest';
import { AppState } from '../src/main/core/app-state';
import { createDefaultSettings, SettingsStore } from '../src/main/core/settings';
import { createHttpApplication, LocalServer } from '../src/main/server/local-server';
import { readOnlyEvent } from '../src/main/server/local-view-projections';
import { clockPresets, defaultClockDesign, defaultClockOptions } from '../src/shared/obs-clock';
import { defaultObsClockSettings } from '../src/shared/obs-clock-settings';
import { emptySavedObsDesigns } from '../src/shared/saved-obs-designs';
import type { RealtimeEvent } from '../src/shared/types';

it('既存の2対象の控えと採番を保持し、存在する壊れた時計設定を初期化しない', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'casmate-clock-')), 'settings.json');
  const original = createDefaultSettings();
  original.application.obsSavedDesigns = emptySavedObsDesigns();
  original.application.obsSavedDesigns.comments.nextNumber = 8;
  await writeFile(file, JSON.stringify(original));
  const store = new SettingsStore(file);
  const { settings } = await store.load();
  expect(settings.application.obsClock).toBeUndefined();
  settings.application.obsClock = defaultObsClockSettings();
  for (const { design } of clockPresets.filter(preset => preset.design.animation)) {
    const clock = settings.application.obsClock;
    clock.design = design;
    clock.saved.items.push({ number: clock.saved.nextNumber++, id: randomUUID(), design });
  }
  await store.save(settings);
  expect((await new SettingsStore(file).load()).settings).toEqual(settings);
  const invalid = JSON.stringify({ ...settings, application: { ...settings.application, obsClock: { design: null } } });
  await writeFile(file, invalid);
  await expect(store.load()).rejects.toThrow(/日時表示/);
  expect(await readFile(file, 'utf8')).toBe(invalid);
});

it('時計の部分更新、並行する一般設定、控えの再試行・削除・保存失敗を分離する', async () => {
  const saveSettings = vi.fn(async () => {});
  const initial = createDefaultSettings();
  const state = new AppState(initial, { saveSettings });
  const copy = { id: randomUUID(), design: clockPresets[3].design };
  try {
    await Promise.all([
      state.updateObsDesign('clock', { showSeconds: true }, true),
      state.updateSavedObsDesign('clock', 'add', copy),
      state.updateSettings('application', { ...initial.application, managementTheme: 'pearl', obsClock: {} }),
      state.updateObsDesign('clock', clockPresets[1].design),
      state.updateObsDesign('clock', { mode: 'time' }, true),
    ]);
    const before = state.snapshot().settings.application;
    expect(before.managementTheme).toBe('pearl');
    expect(before.obsClock).toEqual({
      options: { ...defaultClockOptions, showSeconds: true, mode: 'time' },
      design: clockPresets[1].design, saved: { nextNumber: 2, items: [{ ...copy, number: 1 }] },
    });
    const writes = saveSettings.mock.calls.length;
    await state.updateSavedObsDesign('clock', 'add', copy);
    expect(saveSettings).toHaveBeenCalledTimes(writes);
    await expect(state.updateSavedObsDesign('clock', 'add', { ...copy, design: defaultClockDesign })).rejects.toThrow();
    saveSettings.mockRejectedValueOnce(new Error('保存失敗'));
    await expect(state.updateSavedObsDesign('clock', 'remove', copy.id)).rejects.toThrow();
    expect(state.snapshot().settings.application).toEqual(before);
    await state.updateSavedObsDesign('clock', 'remove', copy.id);
    expect(state.snapshot().settings.application.obsClock?.saved).toEqual({ nextNumber: 2, items: [] });
  } finally { state.dispose(); }
});

it('管理操作を認証し、書式・外観・控えを汎用読取面から除外する', async () => {
  const state = new AppState(createDefaultSettings());
  const app = createHttpApplication({ state, operationToken: 'operation', port: 3000 });
  const headers = { Host: '127.0.0.1:3000', Origin: 'http://127.0.0.1:3000', 'X-CasMate-Token': 'operation' };
  try {
    expect((await request(app).put('/api/obs-design/clock/options').set('Host', headers.Host).send({ showSeconds: true })).status).toBe(403);
    expect((await request(app).put('/api/obs-design/clock/options').set(headers).send({ mode: 'bad' })).status).toBe(400);
    expect((await request(app).put('/api/obs-design/clock').set(headers).send({ ...defaultClockDesign, extra: 'unexpected' })).status).toBe(400);
    expect((await request(app).put('/api/obs-design/clock').set(headers).send({ ...defaultClockDesign, animation: 'other' })).status).toBe(400);
    const added = await request(app).post('/api/obs-design/clock/saved').set(headers).send({ id: randomUUID(), design: defaultClockDesign });
    expect(added.status).toBe(200);
    const id = added.body.snapshot.settings.application.obsClock.saved.items[0].id;
    const publicState = await request(app).get('/api/bootstrap').set('Host', headers.Host);
    expect(publicState.body.snapshot.settings.application).not.toHaveProperty('obsClock');
    const projected = readOnlyEvent({ type: 'settings.changed', revision: 4, payload: { section: 'application', value: state.snapshot().settings.application } });
    expect(projected?.payload).not.toHaveProperty('value.obsClock');
    expect((await request(app).delete(`/api/obs-design/clock/saved/${id}`).set(headers)).status).toBe(200);
    expect((await request(app).get('/api/overlays/clock/events').set({ ...headers, Origin: 'https://other.invalid' })).status).toBe(403);
    expect((await request(app).get('/api/overlays/clock/events').set('Host', 'other.invalid')).status).toBe(403);
    expect((await request(app).get('/api/overlays/obs-test/bootstrap?overlay=clock').set('Host', headers.Host)).status).toBe(400);
  } finally { state.dispose(); }
});

async function clockEvents(port: number) {
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    get(`http://127.0.0.1:${port}/api/overlays/clock/events`, resolve).once('error', reject);
  });
  expect(response.headers['content-type']).toMatch(/text\/event-stream/);
  const lines = createInterface({ input: response })[Symbol.asyncIterator]();
  return {
    close: () => response.destroy(),
    next: async () => {
      for (;;) {
        const line = await lines.next();
        if (line.done) return undefined;
        if (line.value.startsWith('data: ')) return JSON.parse(line.value.slice(6)) as unknown;
      }
    },
  };
}

it('終了通知で同期的に購読を解除し、closeに先行する遅延通知や重複停止を無視する', async () => {
  const state = new AppState(createDefaultSettings());
  const closing = new AbortController();
  const subscription = Promise.withResolvers<(event: RealtimeEvent) => void>();
  const unsubscribed = vi.fn();
  vi.spyOn(state, 'subscribe').mockImplementation(listener => {
    subscription.resolve(listener);
    return unsubscribed;
  });
  const app = createHttpApplication({ state, operationToken: 'operation', port: 3000, closing: closing.signal });
  const requestDone = request(app).get('/api/overlays/clock/events').set('Host', '127.0.0.1:3000')
    .buffer(true).then(response => response.status);
  try {
    const listener = await subscription.promise;
    listener({ type: 'application.stopping', payload: null, revision: 2 });
    expect(unsubscribed).toHaveBeenCalledOnce();
    const changed = { ...defaultObsClockSettings(), design: clockPresets[1].design };
    listener({ type: 'settings.changed', revision: 3, payload: { section: 'application', value: { obsClock: changed } } });
    closing.abort();
    listener({ type: 'application.stopping', payload: null, revision: 4 });
    expect(await requestDone).toBe(200);
    expect(unsubscribed).toHaveBeenCalledOnce();
  } finally { closing.abort(); state.dispose(); }
});

it('初回と再接続時に最新書式と外観だけを送信し、保存失敗・控え操作は表示を変えず、終了時に接続を閉じる', async () => {
  const listener = createServer();
  await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
  const address = listener.address();
  if (!address || typeof address === 'string') throw new Error('ポートを取得できません。');
  await new Promise<void>(resolve => listener.close(() => resolve()));
  const saveSettings = vi.fn(async () => {});
  const state = new AppState(createDefaultSettings(), { saveSettings });
  const server = new LocalServer({ state, port: address.port });
  await server.start();
  const first = await clockEvents(address.port);
  try {
    expect(await first.next()).toEqual({ options: defaultClockOptions, design: defaultClockDesign });
    await state.updateSavedObsDesign('clock', 'add', { id: randomUUID(), design: defaultClockDesign });
    saveSettings.mockRejectedValueOnce(new Error('保存失敗'));
    await expect(state.updateObsDesign('clock', clockPresets[1].design)).rejects.toThrow();
    await state.updateObsDesign('clock', { showSeconds: true }, true);
    const current = { options: { ...defaultClockOptions, showSeconds: true }, design: defaultClockDesign };
    expect(await first.next()).toEqual(current);
    first.close();
    const animated = clockPresets.find(preset => preset.id === 'rail')!.design;
    await state.updateObsDesign('clock', animated);
    const reconnected = await clockEvents(address.port);
    try {
      expect(await reconnected.next()).toEqual({ ...current, design: animated });
      await server.stop();
      expect(await reconnected.next()).toBeUndefined();
    } finally { reconnected.close(); }
  } finally { first.close(); await server.stop(); state.dispose(); }
});

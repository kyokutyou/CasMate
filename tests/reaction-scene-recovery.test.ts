import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { ObsControlController } from '../src/main/obs/obs-control-controller';
import { defaultObsControlSettings, type ObsControlRecord } from '../src/main/obs/obs-control-store';
import { ObsVisual } from '../src/main/obs/obs-visual';
import type { ObsWebsocketConnection, ObsWebsocketEvent } from '../src/main/obs/obs-websocket-client';
import { ReactionController, type ReactionDesktop } from '../src/main/reactions/reaction-controller';
import { ReactionFrames } from '../src/main/reactions/reaction-frames';
import { defaultReactionSettings, reactionWindowChoiceKey, type ReactionSettings, type ReactionWindow } from '../src/shared/listener-reactions';

const imageData = `data:image/jpeg;base64,${readFileSync(new URL('./fixtures/obs-program-black.jpg', import.meta.url)).toString('base64')}`;
const target: ReactionWindow = { id:'1', pid:123, title:'game', processName:'game.exe', className:'Game', x:100, y:200, width:640, height:360, minimized:false };
const transform = { positionX:0, positionY:0, sourceWidth:32, sourceHeight:18, scaleX:1, scaleY:1, rotation:0, alignment:5, cropLeft:0, cropTop:0, cropRight:0, cropBottom:0, cropToBounds:false, boundsType:'OBS_BOUNDS_NONE' };
const entireImage = { x:0,y:0,width:1,height:1 };
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  try { for (const close of cleanup.splice(0)) await close(); }
  finally { vi.restoreAllMocks(); vi.useRealTimers(); }
});

async function fixture(online = true, monitor = false, restored?: ReactionSettings) {
  vi.useFakeTimers();
  let now = 100000, scene = 'A', saved = restored ?? defaultReactionSettings();
  let wallOffset = 0;
  let listener: ((event: ObsWebsocketEvent) => void) | undefined;
  const state: {
    collection: string;
    shots: string[];
    blocked: boolean;
    intercept?: (type: string, data?: Record<string, unknown>) => Promise<Record<string, unknown>> | undefined;
  } = { collection:'original', shots:[], blocked:false };
  const emit = (eventType: string, eventData?: Record<string,unknown>) => listener?.({ eventType,eventData });
  const notify = (name?: string) => emit('CurrentProgramSceneChanged', name ? { sceneName:name, sceneUuid:`id-${name}` } : {});
  const change = (name: string, event = true) => { scene = name; if (event) notify(name); };
  const answer = async (type: string, data?: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const intercept = state.intercept?.(type, data);
    if (intercept) return intercept;
    switch (type) {
      case 'GetCurrentProgramScene': return { currentProgramSceneName:scene, currentProgramSceneUuid:`id-${scene}` };
      case 'GetSceneCollectionList': return { currentSceneCollectionName:state.collection };
      case 'GetVideoSettings': return { baseWidth:32, baseHeight:18 };
      case 'GetVersion': return { supportedImageFormats:['jpg'] };
      case 'GetSourceScreenshot':
        state.shots.push(scene);
        if (state.blocked) throw new Error('BUSY');
        return { imageData };
      case 'GetSceneItemList': return { sceneItems: data?.sceneName === 'B'
        ? [{ sourceName:'camera', sceneItemId:2, inputKind:'dshow_input', sceneItemEnabled:true }]
        : [{ sourceName:'game', sourceUuid:'game-id', sceneItemId:7, inputKind:monitor ? 'monitor_capture' : 'window_capture', sceneItemEnabled:true, sceneItemTransform:transform }] };
      case 'GetInputSettings': return { inputSettings:monitor ? { monitor_id:'one' } : { window:'game:Game:game.exe' } };
      case 'GetSourceFilterList': return { filters:[] };
      default: throw new Error(type);
    }
  };
  const ok = { requestStatus:{ result:true, code:100 } };
  const connection: ObsWebsocketConnection = {
    request: async (type,data) => ({ ...ok, responseData:await answer(type,data) }),
    subscribe: subscribe => { listener = subscribe; return () => { listener = undefined; }; },
    onDisconnect: () => () => undefined,
    close: async () => undefined,
    getStreamStatus: async () => ({ outputActive:false, outputState:'OBS_WEBSOCKET_OUTPUT_STOPPED' }),
    startStream: async () => ok,
    stopStream: async () => ok,
  };
  const record: ObsControlRecord = { version:1, settings:{ ...defaultObsControlSettings(), enabled:true }, registration:null };
  const obs = new ObsControlController({
    store:{ load:async () => record, save:async () => undefined, resetNotice:null }, transport:{ connect:async () => connection }, now:() => now + wallOffset, monotonicNow:() => now,
    onReactionContextChanged:(type,data) => controller.obsChanged(type,data),
  });
  const read = () => obs.visualReader('background','reaction');
  const display = { ...target, id:'display:one', pid:0, title:'one', processName:'@display', className:'@display', width:32, height:18 };
  const inventory: ReturnType<ReactionDesktop['inventory']> = { windows:[monitor ? display : { ...target }], foreground:target.id, observedAt:now };
  const desktop: ReactionDesktop = {
    inventory:() => inventory, demand:vi.fn(), prepare:vi.fn(async () => undefined), render:vi.fn(),
    marker:vi.fn(), reaction:vi.fn(), clear:vi.fn(), close:vi.fn(),
  };
  const store = { load:async () => saved, save:vi.fn(async (settings: ReactionSettings) => { saved = settings; }) };
  const frames = new ReactionFrames(read,() => now + wallOffset,() => now);
  const controller = new ReactionController(store,frames,read,desktop,() => now + wallOffset);
  cleanup.push(() => controller.shutdown(), () => obs.stop());
  await obs.start(); await obs.retry(); await controller.initialize();
  await frames.tick();
  const view = () => controller.view({ status:online ? 'online' : 'off', url:null, message:'' });
  const elapseWithoutTimers = (ms: number, freshInventory: boolean) => {
    now += ms;
    if (!freshInventory) return;
    inventory.observedAt = now + wallOffset;
    if (inventory.observedMonotonicAt !== undefined) inventory.observedMonotonicAt = now;
  };
  const changeWallTime = (offset: number) => {
    inventory.observedMonotonicAt ??= inventory.observedAt - wallOffset;
    wallOffset += offset;
  };
  const advance = async (ms: number, freshInventory = true) => {
    for (let remaining = ms; remaining > 0;) {
      const step = Math.min(remaining,250);
      remaining -= step;
      elapseWithoutTimers(step,freshInventory);
      await vi.advanceTimersByTimeAsync(step);
    }
  };
  if (online) {
    if (!restored) await controller.configurePublishStart(true);
    controller.setOnline(true); controller.preparePublishStart()();
    await vi.advanceTimersByTimeAsync(0);
  } else {
    await controller.detect(target.id); await controller.startDesktop();
  }
  if (!restored) expect(view().desktop).toMatchObject({ enabled:true, showing:true });
  const park = async () => {
    change('B'); await advance(2000);
    expect(view().desktop).toMatchObject({ enabled:false, preparing:false, resume:'scene' });
  };
  return { state, obs, frames, controller, view, advance, elapseWithoutTimers, changeWallTime, notify, emit, change, park, store, inventory, desktop };
}

type SceneFixture = Awaited<ReturnType<typeof fixture>>;
it.each([false,true])('keeps the saved red rectangle when explicitly reselecting one identical window (registered=%s)', async registered => {
  const f = await fixture();
  if (registered) await chooseSceneCapture(f);
  const region = {x:.1,y:.2,width:.5,height:.6};
  await rangeEdit(f,region)();
  const original = f.view().settings.capturePreferences?.[0].manualRange;
  f.controller.pauseEditing();
  const twin = {...target,id:'2',pid:234,x:700};
  f.inventory.windows = [{...target,pid:999},twin];
  await f.controller.cancelEditing(f.view().desktop.editToken);
  expect(f.view()).toMatchObject({desktop:{resume:'target',showing:false},selectedId:''});
  await expect(f.controller.startDesktop()).rejects.toThrow('選び直し');
  f.controller.preparePublishStart()(); await f.advance(500);
  expect(f.view().desktop.resume).toBe('target');
  await expect(f.controller.reselectEditTarget(reactionWindowChoiceKey({...twin,pid:777}),f.view().generation)).rejects.toThrow('選び直して');
  await expect(f.controller.reselectEditTarget(reactionWindowChoiceKey({...twin,title:'old title'}),f.view().generation)).rejects.toThrow('選び直して');
  f.inventory.foreground = twin.id;
  await f.controller.reselectEditTarget(reactionWindowChoiceKey(twin),f.view().generation);
  expect(f.view()).toMatchObject({desktop:{showing:true},selectedId:twin.id,settings:{region}});
  const saved = await f.store.load();
  expect(saved.capturePreferences?.[0].manualRange).toEqual(original);
  expect(JSON.stringify(saved)).not.toContain('"pid"');
  if (registered) expect(saved.capturePreferences?.[0].instanceOnly).toBe(true);
  f.controller.pauseEditing(); twin.minimized = true;
  await f.controller.cancelEditing(f.view().desktop.editToken);
  expect(f.view().desktop.message).toContain('復元');
  twin.minimized = false; await f.advance(1500);
  expect(f.view()).toMatchObject({desktop:{showing:true},selectedId:twin.id});
});
it.each(['minimized','stale','stop','scene','replacement','uncommitted'] as const)('resumes a settled window edit only when its original instance returns (%s)', async reason => {
  const f = await fixture();
  f.controller.pauseEditing();
  const region = {x:.125,y:.25,width:.5,height:.5};
  if (reason === 'stale') {
    f.elapseWithoutTimers(2000,false);
    f.inventory.windows = [];
  } else f.inventory.windows[0].minimized = true;
  if (reason !== 'uncommitted') await f.controller.update({...f.view().settings,region,binding:null});
  if (reason !== 'uncommitted') {
    expect(f.view().desktop).toMatchObject({enabled:false,resume:'editing',message:expect.stringContaining(reason === 'stale' ? '一覧' : '復元')});
    expect((await f.store.load()).region).toEqual(region);
  }
  await f.advance(17500,reason !== 'stale');
  if (reason === 'stop') f.controller.stopDesktop();
  if (reason === 'scene') { f.change('C'); await f.advance(1250); }
  f.inventory.windows = [{...target,pid:reason === 'replacement' ? 999 : target.pid}];
  await f.advance(3000);
  expect(f.view().desktop.showing).toBe(reason === 'minimized' || reason === 'stale');
  if (reason === 'replacement') expect(f.view().desktop.resume).toBe('target');
});
it.each(['before save','during write','minimized'] as const)('saves a registered red rectangle across window inventory changes (%s)', async reason => {
  const f = await fixture();
  await chooseSceneCapture(f);
  f.controller.pauseEditing();
  if (reason === 'before save') f.elapseWithoutTimers(1600,false);
  if (reason === 'during write') {
    const save = f.store.save.getMockImplementation()!;
    f.store.save.mockImplementationOnce(async settings => { await save(settings); f.elapseWithoutTimers(1600,false); });
  }
  if (reason === 'minimized') f.inventory.windows[0].minimized = true;
  const region = {x:.15,y:.15,width:.6,height:.6};
  const saving = rangeEdit(f,region)();
  await vi.advanceTimersByTimeAsync(0);
  if (reason !== 'minimized') expect(f.view().desktop.message).toContain('一覧');
  await f.advance(500); await saving;
  if (reason === 'minimized') {
    expect(f.view().desktop.message).toContain('復元');
    f.inventory.windows[0].minimized = false; await f.advance(1000);
  }
  expect(f.view()).toMatchObject({desktop:{showing:true}, settings:{region}});
  expect((await f.store.load()).capturePreferences?.[0].manualRange?.region).toEqual(region);
});

it.each(['inventory','minimized'] as const)('parks an in-flight native restart while waiting for %s', async reason => {
  const f = await fixture();
  await chooseSceneCapture(f);
  f.controller.pauseEditing();
  let release!: () => void;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const resume = f.controller.cancelEditing(f.view().desktop.editToken);
  await vi.advanceTimersByTimeAsync(0);
  expect(release).toBeTypeOf('function');
  if (reason === 'minimized') f.inventory.windows[0].minimized = true;
  await f.advance(18000,reason !== 'inventory');
  expect(f.view().desktop).toMatchObject({enabled:false,resume:'editing',message:expect.stringContaining(reason === 'inventory' ? '一覧' : '復元')});
  f.inventory.windows[0].minimized = false; await f.advance(1000);
  expect(f.view().desktop.showing).toBe(true);
  f.controller.stopDesktop(); release(); await resume; await f.advance(250);
  expect(f.view().desktop.enabled).toBe(false);
});

it.each(['notification','probe','layout change','stop'] as const)('handles the 0×0 OBS transform of a minimized capture (%s)', async outcome => {
  const f = await fixture();
  await chooseSceneCapture(f);
  const region = {x:.1,y:.1,width:.5,height:.5};
  const generation = f.view().generation;
  f.controller.pauseEditing();
  const empty = {...transform,sourceWidth:0,sourceHeight:0};
  let observed = empty;
  f.state.intercept = (type,data) => {
    if (type === 'GetSceneItemList' && data?.sceneName === 'A') return Promise.resolve({sceneItems:[
      {sourceName:'game',sourceUuid:'game-id',sceneItemId:7,inputKind:'window_capture',sceneItemEnabled:true,sceneItemTransform:observed}]});
    if (type === 'GetSceneItemTransform') return Promise.resolve({sceneItemTransform:observed});
  };
  const notice = () => f.emit('SceneItemTransformChanged',{sceneName:'A',sceneItemId:7,sceneItemTransform:observed});
  notice(); f.inventory.windows[0].minimized = true;
  const save = rangeEdit(f,region)();
  const result = save.then(() => true, () => false);
  await f.advance(17500);
  expect(f.view()).toMatchObject({generation,desktop:{resume:'editing',showing:false}});
  if (outcome === 'stop') f.controller.stopDesktop();
  observed = outcome === 'layout change' ? {...transform,positionX:10} : transform;
  if (outcome !== 'probe') notice();
  f.inventory.windows[0].minimized = false; await f.advance(3500);
  if (outcome === 'layout change' || outcome === 'stop') {
    expect(await result).toBe(false); expect(f.view().desktop.enabled).toBe(false);
  } else {
    expect(await result).toBe(true); expect(f.view()).toMatchObject({generation,desktop:{showing:true},settings:{region}});
  }
});

it.each(['scan','write','missed event'] as const)('retries a window calibration if OBS goes to 0×0 during the %s', async phase => {
  const f = await fixture(); await chooseSceneCapture(f); f.controller.pauseEditing();
  let empty = false;
  const minimize = () => {
    empty = true; f.inventory.windows[0].minimized = true;
    f.emit('SceneItemTransformChanged',{sceneName:'A',sceneItemId:7,sceneItemTransform:{...transform,sourceWidth:0,sourceHeight:0}});
  };
  if (phase === 'write') {
    const normal = f.store.save.getMockImplementation()!;
    f.store.save.mockImplementationOnce(async value => { await normal(value); minimize(); });
  }
  let scanned = false;
  f.state.intercept = (type,data) => {
    if (type !== 'GetSceneItemList' || data?.sceneName !== 'A') return;
    if (phase === 'scan' && !scanned) { scanned = true; minimize(); }
    if (phase === 'missed event' && !scanned) { scanned = true; empty = true; f.inventory.windows[0].minimized = true; }
    return Promise.resolve({sceneItems:[{sourceName:'game',sourceUuid:'game-id',sceneItemId:7,inputKind:'window_capture',sceneItemEnabled:true,
      sceneItemTransform:empty ? {...transform,sourceWidth:0,sourceHeight:0} : transform}]});
  };
  const region = {x:.1,y:.1,width:.6,height:.6};
  const saving = rangeEdit(f,region)();
  await f.advance(750);
  expect(f.view().desktop).toMatchObject({showing:false,resume:'editing',message:expect.stringContaining('復元')});
  empty = false; f.inventory.windows[0].minimized = false;
  f.emit('SceneItemTransformChanged',{sceneName:'A',sceneItemId:7,sceneItemTransform:transform});
  await f.advance(1000); await saving;
  expect(f.view()).toMatchObject({desktop:{showing:true},settings:{region}});
});

it('verifies an unregistered manual window after OBS temporarily reports an empty capture', async () => {
  const f = await fixture();
  const region = {x:.12,y:.15,width:.6,height:.6};
  await f.controller.update({...f.view().settings,region,binding:null});
  await f.advance(250);
  expect(f.view().settings.binding?.fingerprint).toBeNull();
  f.controller.pauseEditing();
  const generation = f.view().generation;
  f.emit('SceneItemTransformChanged',{sceneName:'A',sceneItemId:7,sceneItemTransform:{...transform,sourceWidth:0,sourceHeight:0}});
  f.inventory.windows[0].minimized = true;
  await f.controller.cancelEditing(f.view().desktop.editToken);
  expect(f.view()).toMatchObject({generation,desktop:{resume:'editing',showing:false}});
  f.emit('SceneItemTransformChanged',{sceneName:'A',sceneItemId:7,sceneItemTransform:transform});
  f.inventory.windows[0].minimized = false; await f.advance(750);
  expect(f.view()).toMatchObject({generation,desktop:{showing:true},settings:{region}});
});

it.each(['restore','stop','replacement','scene','edit'] as const)('waits for the original window to fit the settled insets (%s)', async outcome => {
  const f = await fixture();
  f.controller.pauseEditing();
  f.inventory.windows[0].width = 88;
  const insets = {left:80,right:8,top:0,bottom:0};
  await f.controller.update({...f.view().settings,insets});
  expect(f.view().desktop).toMatchObject({enabled:false,resume:'editing',message:expect.stringContaining('寸法')});
  expect((await f.store.load()).insets).toEqual(insets);
  await f.advance(18500);
  if (outcome === 'stop') f.controller.stopDesktop();
  if (outcome === 'scene') { f.change('C'); await f.advance(1000); }
  if (outcome === 'edit') f.controller.pauseEditing();
  f.inventory.windows = [{...target,pid:outcome === 'replacement' ? 999 : target.pid}];
  await f.advance(2000);
  expect(f.view().desktop.showing).toBe(outcome === 'restore');
  if (outcome === 'replacement') expect(f.view().desktop.resume).toBe('target');
});
it.each(['scan','write','cancel','layout'] as const)('rechecks the capture after Windows returns ahead of OBS (%s)', async phase => {
  const f = await fixture();
  await chooseSceneCapture(f);
  f.controller.pauseEditing();
  const region = {x:.1,y:.1,width:.5,height:.5};
  const generation = f.view().generation;
  let observed = transform;
  const shrink = () => { observed = {...transform,sourceWidth:16,sourceHeight:9}; f.inventory.windows[0].width = 160; };
  f.state.intercept = (type,data) => {
    if (type === 'GetSceneItemList' && data?.sceneName === 'A') return Promise.resolve({sceneItems:[{sourceName:'game',sourceUuid:'game-id',sceneItemId:7,inputKind:'window_capture',sceneItemEnabled:true,sceneItemTransform:observed}]});
    if (type === 'GetSceneItemTransform') return Promise.resolve({sceneItemTransform:observed});
  };
  if (phase === 'write') {
    const save = f.store.save.getMockImplementation()!;
    f.store.save.mockImplementationOnce(async value => { await save(value); shrink(); });
  } else shrink();
  const operation = phase === 'cancel' ? f.controller.cancelEditing(f.view().desktop.editToken) : rangeEdit(f,region)();
  const settled = operation.then(() => true, () => false);
  await f.advance(18500);
  expect(f.view()).toMatchObject({generation, desktop:{showing:false,resume:'editing'}});
  f.inventory.windows[0].width = target.width;
  await f.advance(2000);
  expect(f.view().desktop.resume).toBe('editing');
  observed = phase === 'layout' ? {...transform,positionX:15} : transform;
  await f.advance(2500);
  expect(await settled).toBe(phase !== 'layout');
  expect(f.view().desktop.showing).toBe(phase !== 'layout');
  if (phase === 'scan' || phase === 'write') expect((await f.store.load()).capturePreferences?.[0].manualRange?.region).toEqual(region);
});
it('remembers a drawable window size when starting behind another window', async () => {
  const f = await fixture();
  f.controller.stopDesktop();
  await f.controller.update({...f.view().settings,foregroundOnly:true});
  f.inventory.foreground = 'another';
  await f.controller.startDesktop();
  expect(f.view().desktop).toMatchObject({enabled:true,showing:false});
  f.controller.pauseEditing();
  f.inventory.windows[0].width = 50;
  await f.controller.update({...f.view().settings,insets:{left:60,right:0,top:0,bottom:0}});
  expect(f.view().desktop.resume).toBe('editing');
  f.inventory.windows[0].width = target.width;
  await f.advance(1000);
  expect(f.view().desktop).toMatchObject({enabled:true,showing:false});
  f.inventory.foreground = target.id; await f.advance(250);
  expect(f.view().desktop.showing).toBe(true);
});
it.each(['same','changed','removed','manual'] as const)('revalidates the previous capture path after ambiguous detection (%s)', async scenario => {
  const f = await fixture(false);
  if (scenario === 'manual') {
    await f.controller.update({...f.view().settings,binding:null,region:{x:.1,y:.1,width:.6,height:.6}});
    await f.advance(250);
  }
  const saved = await f.store.load(), before = f.view();
  const original = {sourceName:'game',sourceUuid:'game-id',sceneItemId:7,inputKind:'window_capture',sceneItemEnabled:true,
    sceneItemTransform:scenario === 'changed' ? {...transform,positionX:5} : transform};
  f.state.intercept = type => type === 'GetSceneItemList' ? Promise.resolve({sceneItems:[
    ...(scenario === 'removed' ? [] : [original]),{...original,sourceName:'other',sourceUuid:'other-id',sceneItemId:8},
    {...original,sourceName:'third',sourceUuid:'third-id',sceneItemId:9},
  ]}) : undefined;
  await expect(f.controller.detect(target.id)).rejects.toThrow('複数');
  const valid = scenario === 'same' || scenario === 'manual';
  expect(f.view().desktop.showing).toBe(valid);
  if (!valid) expect(f.view().desktop.resume).toBe('confirmation');
  expect((await f.store.load())).toEqual(saved);
  expect(f.view().settings.region).toEqual(before.settings.region);
});
it.each(['native','OBS','persistent','stop','scene','replacement'] as const)('retries only preparation of a settled edit (%s)',async mode => {
  const f=await fixture(false);
  f.controller.pauseEditing();
  const attempts=vi.mocked(f.desktop.prepare);
  if (mode === 'OBS') {
    let once=true;
    f.state.intercept = type => {
      if (type === 'GetSceneItemList' && once) { once=false; return Promise.reject(new Error('BUSY')); }
    };
  } else {
    attempts.mockRejectedValueOnce(new Error('native unavailable'));
    if (mode === 'persistent') attempts.mockRejectedValueOnce(new Error('native unavailable'));
  }
  const insets={left:6,right:2,top:0,bottom:0};
  await f.controller.update({...f.view().settings,insets});
  expect(f.view().desktop).toMatchObject({enabled:false,resume:'editing'});
  if (mode === 'stop') f.controller.stopDesktop();
  if (mode === 'replacement') f.inventory.windows=[{...target,pid:999}];
  if (mode === 'scene') f.change('C');
  await f.advance(2000);
  if (mode === 'persistent') {
    const current=f.view();
    expect(current.desktop.resume).toBe('retry');
    const count=attempts.mock.calls.length;
    await f.advance(2500);
    expect(attempts).toHaveBeenCalledTimes(count);
    await f.controller.retryPreparation(current.desktop.operationToken);
  }
  expect(f.view().desktop.showing).toBe(['native','OBS','persistent'].includes(mode));
  if (mode === 'replacement') expect(f.view().desktop.resume).toBe('target');
  expect((await f.store.load()).insets).toEqual(insets);
});
it('offers a new preparation after a stuck native load, even with a stale inventory, and rejects late work',async()=>{
  const f=await fixture(false);
  f.controller.pauseEditing();
  const prepare=vi.mocked(f.desktop.prepare);
  let release!:()=>void;
  prepare.mockImplementationOnce(()=>new Promise(r=>{release=r;}));
  const saving=f.controller.update({...f.view().settings,insets:{left:6,top:0,right:0,bottom:0}});
  await f.advance(16_250); await saving;
  expect(f.view().desktop.resume).toBe('editing');
  await f.advance(16_500,false);
  const retry=f.view();
  expect(retry.desktop.resume).toBe('retry');
  release(); await f.advance(1200);
  expect(f.view().desktop.resume).toBe('retry');
  await expect(f.controller.retryPreparation('retired')).rejects.toThrow();
  await f.controller.retryPreparation(retry.desktop.operationToken);
  await f.frames.tick(); await f.advance(1000);
  expect(f.view().desktop.showing).toBe(true);
});
it('treats a native completion after the monotonic deadline as a new attempt even before the timer fires',async()=>{
  const f=await fixture(); f.controller.pauseEditing();
  let finish!:()=>void;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const saving=f.controller.cancelEditing(f.view().desktop.editToken);
  await vi.advanceTimersByTimeAsync(0);
  f.elapseWithoutTimers(16_100,true);
  finish(); await saving;
  expect(f.view().desktop).toMatchObject({showing:false,resume:'editing',message:expect.stringContaining('時間切れ')});
  await f.advance(1500);
  expect(f.view().desktop.showing).toBe(true);
});
it.each(['waiting','retry'] as const)('preserves settled intent after another failed detection while %s',async kind=>{
  const f=await fixture(false); f.controller.pauseEditing();
  if (kind === 'retry') vi.mocked(f.desktop.prepare).mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error());
  else f.inventory.windows[0].width=20;
  await f.controller.update({...f.view().settings,insets:{left:35,top:0,right:0,bottom:0}});
  await f.advance(1000);
  f.state.intercept = type => type === 'GetSceneItemList' ? Promise.resolve({sceneItems:[]}) : undefined;
  await expect(f.controller.detect(target.id)).rejects.toThrow();
  f.state.intercept = undefined;
  f.inventory.windows=[{...target}];
  const current=f.view();
  if(kind === 'retry') {
    expect(current.desktop.resume).toBe('retry');
    await f.controller.retryPreparation(current.desktop.operationToken);
  }
  await f.advance(1000);
  expect(f.view().desktop.showing).toBe(true);
});
it.each(['ready','stale','minimized'] as const)('rechecks a known manual window after preparation fails and OBS silently moves (inventory=%s)',async state=>{
  const f=await fixture(false);
  await f.controller.update({...f.view().settings,region:{x:.2,y:.2,width:.5,height:.5},binding:null});
  await f.advance(250);
  f.controller.pauseEditing();
  vi.mocked(f.desktop.prepare).mockImplementationOnce(async()=>{
    if (state === 'stale') f.elapseWithoutTimers(2000,false);
    if (state === 'minimized') f.inventory.windows[0].minimized=true;
    throw Error('load failed');
  });
  await f.controller.cancelEditing(f.view().desktop.editToken);
  f.inventory.windows[0].minimized=false;
  f.state.intercept=type=>type==='GetSceneItemList' ? Promise.resolve({sceneItems:[{sourceName:'game',sourceUuid:'game-id',sceneItemId:7,
    inputKind:'window_capture',sceneItemEnabled:true,sceneItemTransform:{...transform,positionX:4}}]}) : undefined;
  await f.advance(1500);
  expect(f.view().desktop).toMatchObject({showing:false,resume:'confirmation'});
});
async function manualMonitorFixture() {
  const f = await fixture(true, true);
  const region = {x:.125, y:.25, width:.5, height:.5};
  await f.controller.update({...f.view().settings, binding:null, region});
  expect(f.view()).toMatchObject({desktop:{showing:true}, settings:{binding:{fingerprint:null}}});
  const monitor = f.inventory.windows[0];
  let capture = {...transform};
  let device = monitor.title;
  f.state.intercept = (type,data) => {
    if (type === 'GetSceneItemList' && data?.sceneName === 'A') return Promise.resolve({sceneItems:[{sourceName:'game', sourceUuid:'game-id',
      sceneItemId:7, inputKind:'monitor_capture', sceneItemEnabled:true, sceneItemTransform:capture}]});
    if (type === 'GetInputSettings') return Promise.resolve({inputSettings:{monitor_id:device}});
  };
  const setObs = (geometry: typeof transform, incomplete = false) => {
    capture = geometry;
    f.emit('SceneItemTransformChanged',{sceneName:'A',sceneItemId:7,...(!incomplete && {sceneItemTransform:capture})});
  };
  const resizeObs = (incomplete = false) => setObs({...transform, sourceWidth:64, sourceHeight:36, scaleX:.25, scaleY:.25}, incomplete);
  const resizeWindows = () => { f.inventory.windows = [{...monitor,x:-64,y:8,width:64,height:36}]; };
  return {...f, region, monitor, resizeObs, setObs, resizeWindows, setDevice:(id: string) => { device = id; }};
}
it.each(['Windows','OBS','incomplete OBS notice','consecutive OBS notices'])('reprojects a manual rectangle on the same monitor when %s resizes first', async first => {
  const f = await manualMonitorFixture();
  const oldImage = f.frames.metadata()!.id;
  if (first === 'Windows') f.resizeWindows();
  else {
    f.resizeObs(first !== 'OBS');
    if (first === 'consecutive OBS notices') f.resizeObs();
  }
  await f.advance(18500);
  expect(f.view().desktop.showing).toBe(false);
  expect(f.view().desktop.resume).toBe('scene');
  expect(f.frames.get(oldImage)).toBeNull();
  if (first === 'Windows') f.resizeObs(); else f.resizeWindows();
  await f.advance(4000);
  expect(f.view()).toMatchObject({desktop:{showing:true},selectedId:f.monitor.id,
    settings:{region:{x:.0625,y:.125,width:.25,height:.25},binding:{fingerprint:null}}});
  expect(f.view().settings.capturePreferences).toBeUndefined();
  expect(f.desktop.render).toHaveBeenLastCalledWith({x:-64,y:8,width:128,height:72});
  f.controller.testDesktop();
  expect(f.desktop.marker).toHaveBeenLastCalledWith(expect.objectContaining({x:.375,y:.5,region:{x:0,y:0,width:.5,height:.5}}));
  f.change('C'); await f.advance(3000);
  expect(f.view().desktop).toMatchObject({showing:false,resume:'confirmation'});
});
it('keeps the uncropped manual monitor rectangle through an automatic notice check and a second resize', async () => {
  const f = await manualMonitorFixture();
  f.resizeWindows(); await f.advance(500);
  f.setObs({...transform,sourceWidth:64,sourceHeight:36,scaleX:.25,scaleY:.25,cropLeft:16});
  await f.advance(3000);
  expect(f.view()).toMatchObject({desktop:{showing:true},settings:{region:{x:0,width:.1875}}});
  f.emit('SceneItemListReindexed',{sceneName:'A'}); await f.advance(3000);
  expect(f.view().desktop.showing).toBe(true);
  f.inventory.windows = [f.monitor]; await f.advance(500);
  f.setObs(transform); await f.advance(3000);
  expect(f.view()).toMatchObject({desktop:{showing:true},settings:{region:f.region}});
});
it('ends an unregistered monitor recovery on a verified scene change even without a new image', async () => {
  const f = await manualMonitorFixture();
  f.state.blocked = true;
  f.resizeWindows(); await f.advance(1000);
  f.change('B'); await f.advance(3000);
  expect(f.view().desktop.resume).toBe('confirmation');
  f.change('A'); f.state.blocked = false; f.resizeObs(); await f.advance(3500);
  expect(f.view().desktop).toMatchObject({showing:false,resume:'confirmation'});
});
it('discards a pending monitor recheck after a manual stop, including a late native completion', async () => {
  const f = await manualMonitorFixture();
  let ready!: () => void;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(() => new Promise<void>(resolve => { ready = resolve; }));
  f.inventory.windows = [{...f.monitor,x:-32}];
  await f.advance(1000);
  expect(ready).toBeTypeOf('function');
  f.controller.stopDesktop(); ready(); await f.advance(3000);
  expect(f.view().desktop).toMatchObject({enabled:false,showing:false});
  expect(f.view().desktop.resume).toBeUndefined();
});
it.each(['move','stop','replaced','reassigned','scene','editing'] as const)('pins monitor identity and the current display intent during a layout change (%s)', async action => {
  const f = await manualMonitorFixture();
  if (action === 'editing') f.controller.pauseEditing();
  f.inventory.windows = [{...f.monitor,x:-32,y:12,displayName:'DISPLAY7'}];
  if (action === 'reassigned') {
    f.inventory.windows.push({...f.monitor,id:'display:other',title:'other',displayName:'DISPLAY1'});
    f.setDevice('DISPLAY1');
  }
  if (action === 'scene') f.change('C');
  if (action === 'replaced') f.inventory.windows = [{...f.inventory.windows[0],id:'display:other',title:'other'}];
  await f.advance(250);
  if (action === 'stop') f.controller.stopDesktop();
  await f.advance(3500);
  expect(f.view().desktop.showing).toBe(action === 'move');
  if (action === 'move') {
    expect(f.view().settings.region).toEqual(f.region);
    expect(f.desktop.render).toHaveBeenLastCalledWith({x:-32,y:12,width:32,height:18});
  }
});
function rangeEdit(f: SceneFixture, region: ReactionSettings['region']) {
  const { settings, generation, desktop } = f.view();
  return () => f.controller.update({ ...settings, binding:null, region }, { generation, operationToken:desktop.operationToken!, rangeEdited:true });
}
async function chooseSceneCapture(f: SceneFixture) {
  f.controller.preview(); await vi.advanceTimersByTimeAsync(0);
  const { captureChoices, generation } = f.view();
  await f.controller.chooseCapture(captureChoices!.sceneKey, captureChoices!.options[0].key, generation);
  await f.advance(750);
}

it.each([false, true])('restores the calibrated red rectangle and PC mapping on A→B→C→A (monitor=%s)', async monitor => {
  const f = await fixture(true, monitor);
  await chooseSceneCapture(f);
  const a = { x:.125, y:.25, width:.5, height:.5 };
  const c = { x:.25, y:.125, width:.625, height:.75 };
  await rangeEdit(f, a)();
  expect(f.view()).toMatchObject({ desktop:{ showing:true }, settings:{ capturePreferences:[{ manualRange:{ region:a } }] } });
  f.controller.testDesktop();
  const mappingA = { region:monitor ? entireImage : a, x:monitor ? .375 : .5, y:.5 };
  expect(f.desktop.marker).toHaveBeenLastCalledWith(expect.objectContaining(mappingA));
  const boundsA = vi.mocked(f.desktop.render).mock.lastCall;
  await f.park();
  f.change('C'); await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:false, resume:'scene' }); // compatible, but not registered
  await chooseSceneCapture(f);
  await rangeEdit(f, c)();
  expect(f.view()).toMatchObject({ desktop:{ showing:true }, settings:{ region:c } });
  f.change('A'); await f.advance(2000);
  expect(f.view()).toMatchObject({ desktop:{ showing:true }, settings:{ region:a } });
  expect(vi.mocked(f.desktop.render).mock.lastCall).toEqual(boundsA);
  f.controller.testDesktop();
  expect(f.desktop.marker).toHaveBeenLastCalledWith(expect.objectContaining(mappingA));
  const saved = structuredClone(f.view().settings);
  f.change('C'); await f.advance(2000);
  expect(f.view()).toMatchObject({ desktop:{ showing:true }, settings:{ region:c } });
  f.controller.stopDesktop();
  f.change('A'); await f.advance(2000);
  expect(f.view().desktop.enabled).toBe(false);
  await f.controller.startDesktop();
  expect(f.view()).toMatchObject({ desktop:{ showing:true }, settings:{ region:a } });
  await f.controller.detect(f.view().selectedId); await f.advance(1000);
  expect(f.view().settings.region).toEqual(entireImage);
  expect(f.view().settings.capturePreferences?.filter(p => p.manualRange).map(p => p.manualRange?.region)).toEqual([c]);
  const restarted = await fixture(true, monitor, saved);
  expect(restarted.view()).toMatchObject({ desktop:{ showing:true }, settings:{ region:a } });
});

it.each(['cancel', 'reselect'] as const)('keeps the registered-scene restriction after an edit on an automatic range (%s)', async action => {
  const f = await fixture();
  await chooseSceneCapture(f);
  await rangeEdit(f, { x:.125, y:.25, width:.5, height:.5 })();
  f.change('C'); await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:false, resume:'scene' });
  await chooseSceneCapture(f);
  expect(f.view().desktop.showing).toBe(true);
  expect(f.view().settings.capturePreferences?.filter(preference => preference.manualRange)).toHaveLength(1);

  f.controller.pauseEditing();
  const reopened = { ...target, pid: 999 };
  if (action === 'reselect') f.inventory.windows = [reopened];
  await f.controller.cancelEditing(f.view().desktop.editToken);
  if (action === 'reselect') {
    expect(f.view().desktop).toMatchObject({ showing:false, resume:'target' });
    await f.controller.reselectEditTarget(reactionWindowChoiceKey(reopened), f.view().generation);
  }
  expect(f.view().desktop.showing).toBe(true);

  f.change('D'); await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:false, resume:'scene' });
});

it('starts the registered scene from its own window and range after a manual target on another scene', async () => {
  const f = await fixture();
  await chooseSceneCapture(f);
  const region = { x:.125, y:.25, width:.5, height:.5 };
  await rangeEdit(f, region)();
  f.controller.stopDesktop();
  f.change('B'); await f.advance(1000);
  const other = { ...target, title:'other', id:'2', pid:222 };
  f.inventory.windows.push(other);
  await f.controller.update({ ...f.view().settings, target:{ title:other.title, className:other.className, processName:other.processName }, region:entireImage });
  const savedB = structuredClone(f.view().settings);
  expect(savedB.binding).toBeNull();
  f.inventory.windows.pop();
  f.change('A'); await f.advance(1500);
  await f.controller.startDesktop();
  expect(f.view()).toMatchObject({ selectedId:target.id, desktop:{ showing:true }, settings:{ region } });
  const restarted = await fixture(true, false, savedB);
  expect(restarted.view()).toMatchObject({ selectedId:target.id, desktop:{ showing:true }, settings:{ region } });
});

it('preserves an explicit alternative target chosen on the calibrated scene after a restart', async () => {
  const f = await fixture();
  await chooseSceneCapture(f);
  const region = { x:.1, y:.1, width:.6, height:.6 };
  await rangeEdit(f, region)();
  f.controller.stopDesktop();
  const other = { ...target, title:'other', id:'2', pid:222 };
  const hint = { title:other.title, className:other.className, processName:other.processName };
  f.inventory.windows.push(other);
  const { settings, desktop, generation } = f.view();
  await f.controller.update({ ...settings, target:hint, region:entireImage }, { generation, operationToken:desktop.operationToken!, rangeEdited:true });
  const restarted = await fixture(true, false, structuredClone(f.view().settings));
  restarted.inventory.windows.push(other);
  restarted.inventory.foreground = other.id;
  await restarted.controller.startDesktop();
  expect(restarted.view()).toMatchObject({ selectedId:other.id, desktop:{ showing:true }, settings:{ region:entireImage, capturePreferences:[{manualRange:{region}}] } });
  restarted.controller.stopDesktop();
  const latest = restarted.view();
  await restarted.controller.update({ ...latest.settings, target:null }, { generation:latest.generation, operationToken:latest.desktop.operationToken!, rangeEdited:false });
  expect(restarted.view().settings.manualTargetScene).toBeUndefined();
  await restarted.controller.startDesktop();
  expect(restarted.view()).toMatchObject({ selectedId:target.id, settings:{region} });
});

it.each([false,true])('reprojects the source-relative rectangle and clips PC markers without stretching (monitor=%s)', async monitor => {
  const f = await fixture(true, monitor);
  await chooseSceneCapture(f);
  const region = { x:.125, y:.25, width:.5, height:.5 };
  await rangeEdit(f, region)();
  await f.park();
  let geometry = { ...transform, scaleX:.5, scaleY:.5, positionX:8, positionY:4.5 };
  const changed = async (next: typeof geometry) => {
    geometry = next;
    f.emit('SceneItemTransformChanged', { sceneName:'A', sceneItemId:7, sceneItemTransform:geometry });
    await f.advance(3500);
  };
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'A'
    ? Promise.resolve({ sceneItems:[{ sourceName:'game', sourceUuid:'game-id', sceneItemId:7, inputKind:monitor ? 'monitor_capture' : 'window_capture',
      sceneItemEnabled:true, sceneItemTransform:geometry }] }) : undefined;
  f.change('A'); await f.advance(2500);
  expect(f.view()).toMatchObject({ desktop:{ showing:true }, settings:{ region:{ x:.3125,y:.375,width:.25,height:.25 } } });
  await changed({ ...geometry, cropLeft:8 });
  expect(f.view()).toMatchObject({ desktop:{ showing:true }, settings:{ region:{ x:.25,y:.375,width:.1875,height:.25 } } });
  f.controller.testDesktop();
  expect(f.desktop.marker).toHaveBeenLastCalledWith(expect.objectContaining({
    region:monitor ? { x:.125, y:.25, width:.5, height:.5 } : { x:.1875,y:.375,width:.25,height:.25 },
    x:monitor ? .4375 : .625, y:.5,
  }));
  await changed({ ...geometry, cropLeft:24 });
  expect(f.view().desktop).toMatchObject({ showing:false, resume:'scene' });
  expect(f.view().settings.capturePreferences?.[0].manualRange?.sourceRegion).toEqual(region);
  await changed(transform);
  expect(f.view()).toMatchObject({ desktop:{ showing:true }, settings:{ region } });
  f.controller.stopDesktop();
  await changed({ ...transform, cropLeft:24 });
  f.controller.preview(); await vi.advanceTimersByTimeAsync(0);
  expect(f.view()).toMatchObject({ desktop:{ enabled:false }, manualPreview:null });
  await changed({ ...transform, positionX:4 });
  f.controller.preview(); await vi.advanceTimersByTimeAsync(0);
  expect(f.view()).toMatchObject({ desktop:{ enabled:false }, manualPreview:{ ...region,x:.25 } });
});

it('upgrades an old calibration only after verifying the saved layout', async () => {
  const f = await fixture(true,true);
  await chooseSceneCapture(f);
  const region = { x:.125, y:.25, width:.5, height:.5 };
  await rangeEdit(f, region)();
  const saved = structuredClone(f.view().settings);
  delete saved.capturePreferences![0].manualRange!.sourceRegion;
  saved.autoStartOnPublish = false;
  const restarted = await fixture(true,true,saved);
  restarted.state.intercept = type => type === 'GetSceneItemList' ? Promise.resolve({ sceneItems:[{ sourceName:'game', sourceUuid:'game-id',
    sceneItemId:7, inputKind:'monitor_capture', sceneItemEnabled:true, sceneItemTransform:{ ...transform, positionX:4 } }] }) : undefined;
  await expect(restarted.controller.startDesktop()).rejects.toThrow('配置');
  expect((await restarted.store.load()).capturePreferences?.[0].manualRange?.sourceRegion).toBeUndefined();
  restarted.state.intercept = undefined;
  await restarted.controller.startDesktop();
  expect((await restarted.store.load()).capturePreferences?.[0].manualRange?.sourceRegion).toEqual(region);
});

it('calibrates against the uncropped source when the first edit is already scaled and cropped', async () => {
  const f = await fixture(true,true);
  f.controller.stopDesktop();
  const placed = { ...transform, positionX:8, positionY:4.5, scaleX:.5, scaleY:.5, cropLeft:8 };
  f.state.intercept = type => type === 'GetSceneItemList' ? Promise.resolve({sceneItems:[{sourceName:'game', sourceUuid:'game-id',
    sceneItemId:7, inputKind:'monitor_capture', sceneItemEnabled:true, sceneItemTransform:placed}]}) : undefined;
  f.emit('SceneItemTransformChanged',{sceneName:'A',sceneItemId:7,sceneItemTransform:placed});
  await f.advance(3500);
  await chooseSceneCapture(f);
  await rangeEdit(f,{x:.3125,y:.375,width:.125,height:.25})();
  const relative = {x:.375,y:.25,width:.25,height:.5};
  const saved = await f.store.load();
  expect(saved.capturePreferences?.[0].manualRange?.sourceRegion).toEqual(relative);
  const restarted = await fixture(true,true,saved);
  expect(restarted.view()).toMatchObject({ desktop:{showing:true}, settings:{region:relative} });
});

it('previews the stopped scene’s own monitor and suppresses a mismatched or missing display', async () => {
  const f = await fixture(true,true);
  const first = f.inventory.windows[0];
  const second = { ...first, id:'display:two', title:'two' };
  f.inventory.windows.push(second);
  let device = first.title;
  f.state.intercept = type => type === 'GetInputSettings' ? Promise.resolve({ inputSettings:{ monitor_id:device } }) : undefined;
  await chooseSceneCapture(f);
  const a = {x:.125,y:.25,width:.5,height:.5};
  await rangeEdit(f,a)();
  f.controller.stopDesktop();
  device = second.title; f.change('C'); await f.advance(3500);
  await chooseSceneCapture(f);
  await rangeEdit(f,{x:0,y:0,width:.75,height:.5})();
  device = first.title; f.change('A'); await f.advance(3500);
  const refresh = async () => { f.controller.preview(); await vi.advanceTimersByTimeAsync(0); };
  await refresh();
  expect(f.view()).toMatchObject({ desktop:{enabled:false}, selectedId:first.id, manualPreview:a, settings:{target:{title:first.title}} });
  first.width += 10;
  await f.advance(3500); await refresh();
  expect(f.view().manualPreview).toBeNull();
  f.inventory.windows = [second];
  expect(f.view()).toMatchObject({ selectedId:'', manualPreview:null, desktop:{enabled:false} });
});

it('rejects a stale/manual-unscoped range and rolls a silent scene switch during its write back to disk', async () => {
  const f = await fixture(true, true);
  await chooseSceneCapture(f);
  const region = { x:.2, y:.2, width:.5, height:.5 };
  const fromA = rangeEdit(f, region);
  f.change('C'); await f.advance(2000);
  await chooseSceneCapture(f);
  const before = structuredClone(f.view().settings);
  await expect(fromA()).rejects.toThrow('編集元');
  await expect(f.controller.update({ ...before, region })).rejects.toThrow('編集元');
  expect(f.view().desktop.showing).toBe(true);
  const write = f.store.save.getMockImplementation()!;
  f.store.save.mockImplementationOnce(async settings => { await write(settings); f.change('A', false); });
  await expect(rangeEdit(f, region)()).rejects.toThrow();
  expect(f.view().settings).toEqual(before);
  expect(await f.store.load()).toEqual(before);
});

it('only saves a paused monitor calibration inside its visible capture and keeps PC display stopped', async () => {
  const f = await fixture(true, true);
  await chooseSceneCapture(f);
  f.controller.stopDesktop();
  const region = { x:.125, y:.25, width:.5, height:.5 };
  await rangeEdit(f, region)();
  expect(f.view().desktop.enabled).toBe(false);
  const binding = f.view().settings.binding;
  f.state.intercept = type => type === 'GetSceneItemList' ? Promise.resolve({ sceneItems:[
    { sourceName:'game', sourceUuid:'game-id', sceneItemId:7, inputKind:'monitor_capture', sceneItemEnabled:true, sceneItemTransform:{ ...transform, cropLeft:8 } }
  ] }) : undefined;
  await expect(rangeEdit(f, entireImage)()).rejects.toThrow('表示範囲内');
  expect(f.view().settings).toMatchObject({ binding, region, capturePreferences:[{manualRange:{ region }}] });
  expect(f.view().desktop.enabled).toBe(false);
});

it.each([false,true])('restores only a uniquely identified window after controller restart (identical titles=%s)', async duplicates => {
  const f = await fixture();
  if (duplicates) f.inventory.windows.push({ ...target, id:'twin', pid:456 });
  f.controller.preview(); await vi.advanceTimersByTimeAsync(0);
  const choices = f.view().captureChoices!;
  await f.controller.chooseCapture(choices.sceneKey, choices.options[0].key, f.view().generation);
  await f.advance(750);
  const saved = structuredClone(f.view().settings);
  if (!duplicates) {
    f.inventory.windows.push({ ...target, id:'twin', pid:456 });
    await f.advance(500);
    f.inventory.windows.shift();
    await f.advance(2000);
    expect(f.view().desktop.showing).toBe(false);
  }
  await f.controller.shutdown();
  const restarted = await fixture(true, false, saved);
  expect(restarted.view().desktop.showing).toBe(!duplicates);
});

it.each(['window_capture', 'game_capture'])('selects a source and one of two identical windows for %s', async inputKind => {
  const f = await fixture();
  const twin = { ...target, id:'22', pid:456, x:800 };
  f.inventory.windows.push(twin);
  const source = { sourceName:'capture', sourceUuid:'chosen', sceneItemId:8, inputKind, sceneItemEnabled:true, sceneItemTransform:transform };
  f.state.intercept = (type, data) => {
    if (type === 'GetSceneItemList' && data?.sceneName === 'A') return Promise.resolve({ sceneItems:[source, { ...source, sourceUuid:'other', sceneItemId:9, sourceName:'second' }] });
    if (type === 'GetInputSettings') return Promise.resolve({ inputSettings:{ window:'game:Game:game.exe', capture_mode:'window' } });
    return undefined;
  };
  f.emit('SceneItemCreated', { sceneName:'A', sceneItemId:8 });
  await f.advance(2000);
  f.controller.preview();
  await vi.advanceTimersByTimeAsync(0);
  const choices = f.view().captureChoices!;
  expect(choices.options).toHaveLength(4);
  const selected = choices.options.find(option => option.label.startsWith('capture →') && option.targetId === twin.id)!;
  await f.controller.chooseCapture(choices.sceneKey, selected.key, f.view().generation);
  await f.advance(750);
  expect(f.view()).toMatchObject({ selectedId:twin.id, desktop:{ showing:true }, settings:{ binding:{ item:8 }, capturePreferences:[{ instanceOnly:true, window:{ title:'game' } }] } });
  expect(f.view().settings.capturePreferences![0].label).toBe('capture');
  const first = choices.options.find(option => option.pathKey === selected.pathKey && option.targetId === target.id)!;
  await f.controller.chooseCapture(choices.sceneKey, first.key, f.view().generation);
  await f.advance(750);
  expect(f.view()).toMatchObject({ selectedId:target.id, desktop:{ showing:true } });
  await f.controller.chooseCapture(choices.sceneKey, selected.key, f.view().generation);
  await f.advance(750);
  await f.park();
  f.change('A'); await f.advance(2000);
  expect(f.view()).toMatchObject({ selectedId:twin.id, desktop:{ showing:true } });
  if (inputKind === 'game_capture') await f.advance(2000, false);
  else f.inventory.windows.splice(f.inventory.windows.indexOf(twin), 1);
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:false, resume:'scene' });
});

it.each([false, true])('remembers a different display capture for each program scene and resumes a waiting desktop with both captures visible (second monitor=%s)', async secondMonitor => {
  const f = await fixture(true, true);
  const full = { sourceName:'game', sourceUuid:'game-id', sceneItemId:7, inputKind:'monitor_capture', sceneItemEnabled:true, sceneItemTransform:transform };
  const crop = { ...full, sourceName:'cropped', sourceUuid:'crop-id', sceneItemId:12, sceneItemTransform:{ ...transform, cropBottom:6 } };
  if (secondMonitor) f.inventory.windows.push({ ...f.inventory.windows[0], id:'display:two', title:'two' });
  let unreadable = false;
  f.state.intercept = (type, data) => {
    if (type === 'GetSceneItemList') return Promise.resolve({ sceneItems:[full, crop] });
    if (type === 'GetInputSettings' && data?.inputName === 'game') {
      if (unreadable) return Promise.reject(new Error('OBS_UNAVAILABLE'));
      if (secondMonitor) return Promise.resolve({ inputSettings:{ monitor_id:'two' } });
    }
    return undefined;
  };
  f.emit('SceneItemCreated', { sceneName:'A', sceneItemId:12 });
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:false, resume:'scene', message:expect.stringContaining('複数') });
  async function choose(label: string) {
    f.controller.preview();
    await vi.advanceTimersByTimeAsync(0);
    const { captureChoices, generation } = f.view();
    const option = captureChoices!.options.find(item => item.label === label)!;
    await f.controller.chooseCapture(captureChoices!.sceneKey, option.key, generation);
    await f.advance(500);
    expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
    expect(f.view().settings.region).toEqual(option.region);
  }
  await choose('cropped');
  expect(f.view().settings.binding?.item).toBe(12);
  const sceneA = f.view().captureChoices!;
  f.change('B'); await f.advance(2500);
  await expect(f.controller.chooseCapture(sceneA.sceneKey, sceneA.options[0].key, f.frames.generation)).rejects.toThrow('シーン');
  await choose('game');
  expect(f.view().settings.binding?.item).toBe(7);
  expect(f.view().selectedId).toBe(secondMonitor ? 'display:two' : 'display:one');
  expect(f.view().settings.capturePreferences).toHaveLength(2);
  f.change('A'); await f.advance(2000);
  expect(f.view()).toMatchObject({ settings:{ binding:{ item:12 }, region:{ height:2/3 } }, desktop:{ showing:true } });
  full.sceneItemEnabled = false;
  f.emit('SceneItemEnableStateChanged', { sceneName:'A', sceneItemId:7, sceneItemEnabled:false });
  expect(f.view().desktop.showing).toBe(true);
  full.sceneItemEnabled = true; crop.sceneItemEnabled = false;
  f.emit('SceneItemEnableStateChanged', { sceneName:'A', sceneItemId:12, sceneItemEnabled:false });
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:false, resume:'scene', message:expect.stringContaining('cropped') });
  crop.sceneItemEnabled = true;
  await f.advance(4000);
  expect(f.view()).toMatchObject({ settings:{ binding:{ item:12 } }, desktop:{ showing:true } });
  expect(f.controller.publicView()).not.toHaveProperty('captureChoices');
  f.controller.stopDesktop();
  unreadable = true;
  await f.controller.startDesktop();
  expect(f.view().desktop.enabled).toBe(true);
  unreadable = false;
  f.controller.stopDesktop();
  f.controller.preview(); await vi.advanceTimersByTimeAsync(0);
  const {captureChoices, generation} = f.view();
  f.change('B', false);
  await expect(f.controller.chooseCapture(captureChoices!.sceneKey, null, generation)).rejects.toThrow('シーン');
  expect(f.view().settings.capturePreferences).toHaveLength(2);
  f.change('A', false);
  await f.controller.chooseCapture(captureChoices!.sceneKey, null, generation);
  expect(f.view().settings.capturePreferences).toHaveLength(1);
  expect(f.view().desktop.enabled).toBe(false);
  full.sceneItemEnabled = false;
  f.controller.preparePublishStart()(); await f.advance(500);
  expect(f.view().desktop.enabled).toBe(true);
});

it.each([true,false])('recovers from a camera-only scene after a missed return notification (published=%s)', async online => {
  const f = await fixture(online);
  await f.park();
  f.change('A',false);
  await f.advance(3000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('A');
  expect(f.controller.publicView().accepting).toBe(online);
});

it.each(['InputSettingsChanged', 'SourceFilterEnableStateChanged'] as const)('keeps the camera-only preview and public JPEG available during repeated %s events', async event => {
  const f = await fixture();
  await f.park();
  const first = f.view().frame!;
  for (let index = 0; index < 4; index++) {
    const frame = f.controller.publicView().frame!;
    f.emit(event, { inputName:'character', sourceName:'character', sourceUuid:'character-id' });
    expect(f.controller.publicView().frame).toMatchObject({ id:frame.id, generation:first.generation });
    expect(f.view().frame?.id).toBe(frame.id);
    expect(f.frames.get(frame.id)).not.toBeNull();
    await f.advance(1000);
  }
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().frame?.id).not.toBe(first.id);
});

it('keeps publishing the same scene through recovery probes and resumes when a compatible capture appears', async () => {
  const f = await fixture();
  await f.park();
  const generation = f.frames.generation;
  const camera = { sourceName:'camera', sceneItemId:2, inputKind:'dshow_input', sceneItemEnabled:true };
  const decoration = { sourceName:'decoration', sceneItemId:3, isGroup:true, sceneItemEnabled:true };
  let items = [camera, decoration];
  f.state.intercept = (type, data) => {
    if (type === 'GetSceneItemList' && data?.sceneName === 'B') return Promise.resolve({ sceneItems:items });
    if (type === 'GetGroupSceneItemList' && data?.sceneName === decoration.sourceName) return Promise.resolve({ sceneItems:[] });
    return undefined;
  };
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().frame?.generation).toBe(generation);
  expect(f.controller.publicView().frame?.generation).toBe(generation);

  items = [camera, { ...windowItem, isGroup:false }];
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('B');
  expect(f.controller.publicView().frame?.generation).toBe(generation);
});

it.each([false, true])('recovers without notification when the OBS item count returns to the limit (nested=%s)', async nested => {
  const f = await fixture(false);
  const capture = { sourceName:'game', sourceUuid:'game-id', sceneItemId:7, inputKind:'window_capture', sceneItemEnabled:true, sceneItemTransform:transform };
  const group = { sourceName:'extras', sceneItemId:8, isGroup:true, sceneItemEnabled:true };
  const decorations = Array.from({ length:nested ? 63 : 64 }, (_, index) => ({ sourceName:`text ${index}`, sceneItemId:100 + index, inputKind:'text_gdiplus', sceneItemEnabled:true }));
  f.state.intercept = (type, data) => {
    if (type === 'GetSceneItemList' && data?.sceneName === 'C') return Promise.resolve({ sceneItems:nested ? [capture, group] : [capture, ...decorations] });
    if (type === 'GetGroupSceneItemList' && data?.sceneName === 'extras') return Promise.resolve({ sceneItems:decorations });
    return undefined;
  };
  f.change('C', false);
  await f.advance(3000);
  expect(f.view().desktop).toMatchObject({ enabled:false, resume:'scene', message:expect.stringContaining('対象数') });

  decorations.pop();
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it('continues offline program checks and capture after the wall clock moves backwards', async () => {
  const f = await fixture(false);
  await f.advance(9000);
  const beforeClockChange = f.view().frame?.capturedAt;
  expect(beforeClockChange).toBe(108000);

  f.changeWallTime(-60000);
  await f.advance(250,false);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  f.change('C',false);
  await f.advance(3500);

  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
  expect(f.view().frame?.capturedAt).toBeLessThan(beforeClockChange!);
});

it.each([[7999,true],[8000,true],[8001,false]] as const)('checks initial publication inputs received at %dms against the inclusive input deadline', async (offset, starts) => {
  const f = await fixture();
  const attemptStartedAt = f.inventory.observedAt;
  f.controller.setOnline(false);
  f.inventory.observedAt = 0;
  f.controller.setOnline(true);
  f.controller.preparePublishStart()();
  expect(f.view().desktop).toMatchObject({ enabled:false,preparing:true });

  // Let the input-deadline check run before delivering the inventory at 8000ms.
  await f.advance(offset,false);
  f.inventory.observedAt = attemptStartedAt + offset;
  await f.advance(1000,false);

  expect(f.view().desktop).toMatchObject({ enabled:starts,showing:starts,preparing:false });
  expect(f.controller.publicView().accepting).toBe(true);
});

it('keeps timely image evidence when a newer image arrives before the input-deadline check', async () => {
  const f = await fixture();
  const attemptStartedAt = f.inventory.observedAt;
  f.controller.setOnline(false);
  f.inventory.observedAt = 0;
  f.controller.setOnline(true);
  f.controller.preparePublishStart()();

  await f.advance(8000,false);
  const atDeadline = f.controller.publicView().frame;
  expect(atDeadline?.capturedAt).toBe(attemptStartedAt + 8000);
  f.inventory.observedAt = attemptStartedAt + 8000;
  f.elapseWithoutTimers(100,false);
  await f.frames.tick();
  await vi.advanceTimersByTimeAsync(0);

  expect(f.controller.publicView().frame?.capturedAt).toBe(attemptStartedAt + 8100);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true,preparing:false });
});

const windowItem = { sourceName:'game',sourceUuid:'game-id',sceneItemId:7,inputKind:'window_capture',sceneItemEnabled:true,sceneItemTransform:transform };
const waiting = { enabled:false,showing:false,preparing:false,resume:'scene' } as const;

it.each(['resize','reopen'])('recovers when a window can fit the configured margins after %s', async recovery => {
  const f = await fixture();
  await f.controller.update({ ...f.view().settings, insets:{ left:12,right:12,top:0,bottom:0 } });
  f.inventory.windows[0].width = 20;
  f.change('C');
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ ...waiting,message:expect.stringContaining('範囲が不正') });
  f.inventory.windows[0].x++;
  await f.advance(3000);
  expect(f.view().desktop).toMatchObject(waiting);
  if (recovery === 'reopen') {
    f.inventory.windows = [{ ...target,id:'2',pid:456,title:'another window' }];
    await f.advance(1500);
    expect(f.view().desktop).toMatchObject(waiting);
    f.inventory.windows = [{ ...target,id:'3',pid:789 }];
  } else f.inventory.windows[0].width = target.width;
  await f.advance(3000);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it('recovers when only the OBS scale of an oversized desktop overlay is corrected', async () => {
  const f = await fixture(false);
  let scale = 1 / 64;
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'C'
    ? Promise.resolve({ sceneItems:[{ ...windowItem, sceneItemTransform:{ ...transform,scaleX:scale,scaleY:scale } }] })
    : undefined;
  f.change('C');
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ ...waiting,message:expect.stringContaining('大きすぎ') });
  expect(f.view().settings.binding?.scene).toBe('A');

  scale = 1;
  await f.advance(4500);

  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
  expect(f.view().settings.region).toEqual(entireImage);
});

it('recovers only the latest scene after two attempts time out behind a write', async () => {
  const f = await fixture();
  const save = f.store.save.getMockImplementation()!;
  let release!: () => void;
  f.store.save.mockImplementationOnce(async settings => {
    await new Promise<void>(resolve => { release = resolve; });
    await save(settings);
  });
  f.change('C');
  await f.advance(18500);
  expect(release).toBeTypeOf('function');
  expect(f.view().desktop).toMatchObject(waiting);
  f.change('D');
  await f.advance(18500);
  expect(f.view().desktop).toMatchObject(waiting);
  release();
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('D');
  expect(f.store.save.mock.calls.map(([settings]) => settings.binding?.scene).slice(-3)).toEqual(['C','A','D']);
});

it.each(['image','write'])('recovers after image expiry and a pending write when the %s returns first', async first => {
  const f = await fixture();
  const save = f.store.save.getMockImplementation()!;
  let release!: () => void;
  f.store.save.mockImplementationOnce(async settings => {
    await new Promise<void>(resolve => { release = resolve; });
    await save(settings);
  });
  f.change('C');
  await f.advance(2000);
  expect(release).toBeTypeOf('function');
  f.state.blocked = true;
  await f.advance(18000);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().frame).toBeNull();
  expect(f.view().settings.binding?.scene).toBe('A');

  if (first === 'image') f.state.blocked = false;
  else release();
  await f.advance(3000);
  expect(f.view().desktop).toMatchObject({ enabled:false,showing:false });
  expect(f.view().settings.binding?.scene).toBe('A');
  expect(f.view().frame !== null).toBe(first === 'image');

  if (first === 'image') release();
  else f.state.blocked = false;
  await f.advance(4500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
  expect(f.store.save.mock.calls.map(([settings]) => settings.binding?.scene).slice(-3)).toEqual(['C','A','C']);
});

it.each([
  ['native',15999], ['native',16000], ['native',16001],
  ['write',15999], ['write',16000], ['write',16001],
] as const)('checks %s completion at %dms even when the expiry timer has not run', async (operation, offset) => {
  const f = await fixture();
  const save = f.store.save.getMockImplementation()!;
  let release!: () => void;
  const hold = () => new Promise<void>(resolve => { release = resolve; });
  if (operation === 'native') vi.mocked(f.desktop.prepare).mockImplementationOnce(hold);
  else f.store.save.mockImplementationOnce(async settings => { await hold(); await save(settings); });
  f.store.save.mockClear();
  f.inventory.observedAt = 0;
  f.change('C',false);
  await f.frames.tick();
  // A fresh inventory near the input deadline leaves the selected image valid
  // at the total deadline, isolating the total deadline from image expiry.
  await f.advance(7000,false);
  await f.advance(250);
  expect(release).toBeTypeOf('function');
  await f.advance(7750);
  expect(f.view().settings.binding?.scene).toBe('A');

  f.elapseWithoutTimers(offset - 15000,true);
  release();
  await vi.advanceTimersByTimeAsync(0);

  const starts = offset < 16000;
  expect(f.view().desktop).toMatchObject({ enabled:starts,showing:starts });
  expect(f.view().settings.binding?.scene).toBe(starts ? 'C' : 'A');
  const writes = f.store.save.mock.calls.map(([settings]) => settings.binding?.scene);
  expect(writes).toEqual(starts ? ['C'] : operation === 'write' ? ['C','A'] : []);
});

it('rechecks OBS when the final pre-save read completes at the total deadline before the timer', async () => {
  const f = await fixture();
  let captureReady = false;
  let release!: () => void;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(async () => { captureReady = true; });
  f.state.intercept = type => {
    if (!captureReady || type !== 'GetVideoSettings') return undefined;
    captureReady = false;
    return new Promise(resolve => { release = () => resolve({ baseWidth:32,baseHeight:18 }); });
  };
  f.store.save.mockClear();
  f.inventory.observedAt = 0;
  f.change('C',false);
  await f.frames.tick();
  await f.advance(7000,false);
  await f.advance(250);
  expect(release).toBeTypeOf('function');
  await f.advance(7750);

  f.elapseWithoutTimers(1000,true);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.store.save).not.toHaveBeenCalled();

  await f.advance(4500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
  expect(f.store.save.mock.calls.map(([settings]) => settings.binding?.scene)).toEqual(['C']);
});

it('restores a stale automatic write before saving a confirmed manual range', async () => {
  const f = await fixture();
  const save = f.store.save.getMockImplementation()!;
  let release!: () => void;
  f.store.save.mockImplementationOnce(async settings => {
    await new Promise<void>(resolve => { release = resolve; });
    await save(settings);
  });
  f.store.save.mockClear();
  f.change('C');
  await f.advance(2000);
  expect(release).toBeTypeOf('function');
  const region = { x:.125,y:.125,width:.75,height:.75 };
  const editing = f.controller.update({ ...f.view().settings,region });
  release();
  await editing;

  const writes = f.store.save.mock.calls.map(([settings]) => [settings.binding?.scene,settings.region]);
  expect(writes).toEqual([['C',entireImage],['A',entireImage],[undefined,region]]);
  expect(f.view().settings).toMatchObject({ region,binding:null });
  expect(f.view().desktop).toMatchObject({ enabled:false,showing:false });
});

it('recovers when a cyclic scene reference is removed without switching scenes', async () => {
  const f = await fixture();
  let cyclic = true;
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'C' && cyclic
    ? Promise.resolve({ sceneItems:[windowItem,{ sourceName:'C',sceneItemId:8,sourceType:'OBS_SOURCE_TYPE_SCENE',sceneItemEnabled:true }] })
    : undefined;
  f.change('C');
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ ...waiting,message:expect.stringContaining('循環') });
  cyclic = false;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it('recovers the pinned monitor when its capture returns after only window capture remained', async () => {
  const f = await fixture(true,true);
  f.inventory.windows.push({ ...target });
  f.state.intercept = (type,data) => {
    if (type === 'GetSceneItemList' && data?.sceneName === 'A') return Promise.resolve({ sceneItems:[windowItem] });
    if (type === 'GetInputSettings') return Promise.resolve({ inputSettings:{ window:'game:Game:game.exe' } });
    return undefined;
  };
  f.emit('SceneItemEnableStateChanged', { sceneName:'A',sceneItemId:7,sceneItemEnabled:false });
  await f.advance(18500);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().settings.target?.title).toBe('one');
  f.state.intercept = undefined;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().selectedId).toBe('display:one');
});

it('recovers the pinned monitor when the window inventory expires during a range save', async () => {
  const f = await fixture(true,true);
  const save = f.store.save.getMockImplementation()!;
  let release!: () => void;
  f.store.save.mockImplementationOnce(async settings => {
    await new Promise<void>(resolve => { release = resolve; });
    await save(settings);
  });
  f.change('C');
  await f.advance(2000);
  expect(release).toBeTypeOf('function');

  const last = f.inventory.observedAt;
  vi.spyOn(f.desktop, 'inventory').mockImplementation(() => f.inventory.observedAt === last
    ? { ...f.inventory, windows:[], foreground:'' } : f.inventory);
  f.elapseWithoutTimers(1500,false);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.view().desktop.message).not.toContain('対象モニターが切断');
  expect(f.view().settings.binding?.scene).toBe('A');

  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().selectedId).toBe('display:one');
  expect(f.view().settings.binding?.scene).toBe('C');
});

it('keeps the original monitor pinned after following a window in another scene', async () => {
  const f = await fixture(true,true);
  const original = f.inventory.windows[0];
  f.inventory.windows.push({ ...target },{ ...original,id:'display:two',title:'two' });
  let monitorId = 'two';
  f.state.intercept = (type,data) => {
    if (type === 'GetSceneItemList' && data?.sceneName === 'B') {
      return Promise.resolve({ sceneItems:[{ ...windowItem,sourceName:'window',sourceUuid:'window-id' }] });
    }
    if (type === 'GetSceneItemList' && data?.sceneName === 'C') {
      return Promise.resolve({ sceneItems:[{ ...windowItem,sourceName:'monitor',sourceUuid:'monitor-id',inputKind:'monitor_capture' }] });
    }
    if (type === 'GetInputSettings' && data?.inputName === 'window') return Promise.resolve({ inputSettings:{ window:'game:Game:game.exe' } });
    if (type === 'GetInputSettings' && data?.inputName === 'monitor') return Promise.resolve({ inputSettings:{ monitor_id:monitorId } });
    return undefined;
  };
  f.change('B');
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().selectedId).toBe(target.id);

  f.change('C');
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().settings.binding?.scene).toBe('B');
  expect(f.store.save.mock.calls.map(([settings]) => settings.target?.title)).not.toContain('two');

  monitorId = 'one';
  await f.advance(4500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().selectedId).toBe(original.id);
  expect(f.view().settings.binding?.scene).toBe('C');
});

it('recovers after the pre-save OBS check repeatedly fails after native preparation', async () => {
  const f = await fixture();
  let failCheck = false;
  vi.mocked(f.desktop.prepare).mockImplementation(async () => { failCheck = true; });
  f.state.intercept = type => {
    if (type !== 'GetCurrentProgramScene' || !failCheck) return;
    failCheck = false;
    return Promise.reject(new Error('OBS_VISUAL_UNAVAILABLE'));
  };
  f.change('C');
  await f.advance(17000);
  expect(f.view().desktop).toMatchObject(waiting);
  f.state.intercept = undefined;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it.each([false,true])('rolls back a timed-out write before deciding whether to retry (stopped=%s)', async stopped => {
  const f = await fixture();
  const save = f.store.save.getMockImplementation()!;
  let release!: () => void;
  f.store.save.mockImplementationOnce(async settings => {
    await new Promise<void>(resolve => { release = resolve; });
    await save(settings);
  });
  f.change('C');
  await f.advance(18500);
  expect(release).toBeTypeOf('function');
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().settings.binding?.scene).toBe('A');
  if (stopped) f.controller.stopDesktop();
  release();
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:!stopped,showing:!stopped });
  const writes = stopped ? ['C','A'] : ['C','A','C'];
  expect(f.store.save.mock.calls.map(([settings]) => settings.binding?.scene).slice(-writes.length)).toEqual(writes);
});

it('does not retry an unchanged range when its timed-out disk write eventually fails', async () => {
  const f = await fixture();
  let rejectWrite!: (error: Error) => void;
  f.store.save.mockImplementationOnce(() => new Promise((_resolve,reject) => { rejectWrite = reject; }));
  f.store.save.mockClear();
  f.change('C');
  await f.advance(18500);
  expect(rejectWrite).toBeTypeOf('function');
  expect(f.view().desktop).toMatchObject(waiting);

  rejectWrite(new Error('disk write failed'));
  await f.advance(4500);

  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().settings.binding?.scene).toBe('A');
  expect(f.store.save.mock.calls.map(([settings]) => settings.binding?.scene)).toEqual(['C']);
  f.change('D');
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('D');
});

it('rolls back when capture placement changes silently during the write', async () => {
  const f = await fixture();
  const save = f.store.save.getMockImplementation()!;
  let moved = false;
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'C' && moved
    ? Promise.resolve({ sceneItems:[{ ...windowItem,sceneItemTransform:{ ...transform,positionX:8 } }] }) : undefined;
  f.store.save.mockImplementationOnce(async settings => { await save(settings); moved = true; });
  f.change('C');
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.region).toEqual({ x:.25,y:0,width:.75,height:1 });
  expect(f.store.save.mock.calls.map(([settings]) => settings.binding?.scene).slice(-3)).toEqual(['C','A','C']);
});
function fakeRangeTimeout() {
  const timeout = AbortSignal.timeout;
  vi.spyOn(AbortSignal,'timeout').mockImplementation(ms => {
    if (ms !== 8000) return timeout(ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
}

it('recovers in the same scene when the only compatible capture is added without a notification', async () => {
  const f = await fixture(false);
  await f.park();
  const shots = f.state.shots.length;
  await f.advance(6000);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.state.shots).toHaveLength(shots);
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'B' ? Promise.resolve({ sceneItems:[windowItem] }) : undefined;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('B');
});

it('recovers when an OBS capture warms up without a notification after the preparation deadline', async () => {
  const f = await fixture();
  let ready = false;
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'C'
    ? Promise.resolve({ sceneItems:[{ ...windowItem, sceneItemTransform:{ ...transform, sourceWidth:ready ? 32 : 0 } }] }) : undefined;
  f.change('C');
  await f.advance(18500);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().frame).not.toBeNull();
  const repeatedAttempt = vi.fn();
  const unsubscribe = f.controller.subscribe(() => {
    if (f.view().desktop.preparing) repeatedAttempt();
  });
  try {
    f.state.blocked = true;
    await f.advance(13000);
    expect(f.view().frame).toBeNull();
    f.state.blocked = false;
    await f.advance(3000);
    expect(f.view().frame).not.toBeNull();
    expect(f.view().desktop).toMatchObject(waiting);
    expect(repeatedAttempt).not.toHaveBeenCalled();
  } finally { unsubscribe(); }

  ready = true;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it('retains the capture readiness check when the window inventory expires during retries', async () => {
  const f = await fixture();
  let ready = false;
  f.state.intercept = (type, data) => type === 'GetSceneItemList' && data?.sceneName === 'C'
    ? Promise.resolve({ sceneItems:[{ ...windowItem, sceneItemTransform:{ ...transform, sourceWidth:ready ? 32 : 0 } }] }) : undefined;
  f.change('C');
  await f.advance(9000);
  expect(f.view().desktop.preparing).toBe(true);

  f.inventory.observedAt = 0;
  await f.advance(1000, false);
  expect(f.view().desktop).toMatchObject(waiting);

  await f.advance(2000);
  expect(f.view().desktop).toMatchObject(waiting);

  ready = true;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it.each([false, true])('recovers after an ambiguous capture target becomes unique without switching scenes (duplicate minimized=%s)', async minimized => {
  const f = await fixture();
  f.inventory.windows = [{ ...target,id:'2',pid:456,title:'same' }, { ...target,id:'3',pid:789,title:'same',minimized }];
  f.change('C');
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ ...waiting,message:expect.stringContaining('複数') });
  await f.advance(4000);
  expect(f.view().settings.binding?.scene).toBe('A');
  f.inventory.windows = [f.inventory.windows[0]];
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().selectedId).toBe('2');
});

it('recovers after the OBS range reader returns after its deadline while screenshots continued', async () => {
  const f = await fixture();
  f.state.intercept = type => type === 'GetInputSettings' ? Promise.reject(new Error('OBS_VISUAL_UNAVAILABLE')) : undefined;
  f.change('C');
  await f.advance(18500);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().frame).not.toBeNull();
  f.state.intercept = undefined;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it('recovers when a pending OBS request exceeded the range scan deadline instead of rejecting', async () => {
  const f = await fixture();
  fakeRangeTimeout();
  const pending: Array<(value: Record<string, unknown>) => void> = [];
  f.state.intercept = type => type === 'GetInputSettings' ? new Promise(resolve => { pending.push(resolve); }) : undefined;
  f.change('C');
  await f.advance(18500);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().frame).not.toBeNull();
  expect(pending.length).toBeGreaterThanOrEqual(2);
  f.state.intercept = undefined;
  for (const release of pending) release({ inputSettings:{ window:'game:Game:game.exe' } });
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it('keeps tracking the latest pending OBS read when an expired attempt replies late', async () => {
  const f = await fixture();
  fakeRangeTimeout();
  let secondAttempt = false;
  let releaseOld!: (value: Record<string, unknown>) => void;
  const pendingFilters: Array<(value: Record<string, unknown>) => void> = [];
  f.state.intercept = type => {
    if (!secondAttempt && type === 'GetInputSettings') return new Promise(resolve => { releaseOld = resolve; });
    if (secondAttempt && type === 'GetSourceFilterList') return new Promise(resolve => { pendingFilters.push(resolve); });
    return undefined;
  };
  f.change('C');
  await f.advance(8250);
  expect(releaseOld).toBeTypeOf('function');
  secondAttempt = true;
  await f.advance(1500);
  expect(pendingFilters).toHaveLength(1);
  releaseOld({ inputSettings:{ window:'game:Game:game.exe' } });
  await f.advance(10500);
  expect(f.view().desktop).toMatchObject(waiting);
  f.state.intercept = undefined;
  for (const release of pendingFilters) release({ filters:[] });
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it('recovers when OBS retargets an existing capture to an available window in the same scene', async () => {
  const f = await fixture();
  let corrected = false;
  f.state.intercept = type => type === 'GetInputSettings' ? Promise.resolve({
    inputSettings:{ window:corrected ? 'game:Game:game.exe' : 'missing:Other:other.exe' },
  }) : undefined;
  f.change('C');
  await f.advance(18500);
  expect(f.view().desktop).toMatchObject(waiting);
  corrected = true;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it('recovers when an unsupported filter is disabled on the same scene', async () => {
  const f = await fixture();
  let filterEnabled = true;
  f.state.intercept = type => type === 'GetSourceFilterList' ? Promise.resolve({ filters:[{ filterKind:'crop_filter',filterEnabled }] }) : undefined;
  f.change('C');
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ ...waiting,message:expect.stringContaining('フィルター') });
  filterEnabled = false;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it('recovers when an unsupported OBS transform is corrected on the same scene', async () => {
  const f = await fixture();
  let rotation = 90, positionX = 0;
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'C'
    ? Promise.resolve({ sceneItems:[{ ...windowItem,sceneItemTransform:{ ...transform,rotation,positionX } }] }) : undefined;
  f.change('C');
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ ...waiting,message:expect.stringContaining('未対応') });
  const generation = f.view().generation;
  for (let step = 0; step < 3; step++) {
    positionX++;
    await f.advance(2250);
    expect(f.view().generation).toBe(generation);
  }
  rotation = 0;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it('recovers when the OBS input whose reads fail is replaced on the same scene', async () => {
  const f = await fixture();
  let replaced = false;
  f.state.intercept = (type,data) => {
    if (type === 'GetInputSettings' && data?.inputName === 'broken') return Promise.reject(new Error('OBS_VISUAL_UNAVAILABLE'));
    if (type === 'GetSceneItemList' && data?.sceneName === 'C' && !replaced) return Promise.resolve({ sceneItems:[{ ...windowItem,sourceName:'broken' }] });
    return undefined;
  };
  f.change('C');
  await f.advance(18500);
  expect(f.view().desktop).toMatchObject(waiting);
  replaced = true;
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it.each(['native','inventory'] as const)('recovers after the %s becomes ready after a timed-out preparation', async recovery => {
  const f = await fixture();
  let release!: () => void;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  f.change('C');
  await f.advance(2000);
  expect(release).toBeTypeOf('function');
  await f.advance(16000,recovery !== 'inventory');
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.view().settings.binding?.scene).toBe('A');
  release();
  if (recovery === 'inventory') {
    await f.advance(500,false);
    expect(f.view().desktop).toMatchObject(waiting);
  }
  await f.advance(2500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it.each(['manual stop','another scene'] as const)('ignores a late native completion after %s', async interrupt => {
  const f = await fixture();
  let release!: () => void;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  f.change('C');
  await f.advance(18000);
  expect(f.view().desktop).toMatchObject(waiting);
  if (interrupt === 'manual stop') f.controller.stopDesktop();
  else await f.park();
  release();
  await f.advance(3500);
  expect(f.view().desktop).toMatchObject({ enabled:false,showing:false,preparing:false });
  expect(f.view().settings.binding?.scene).toBe('A');
});

it.each(['unrelated transform','unchanged capture transform','unrelated visibility','source selected','source locked','source reordered','input activity','old scene notification','failed screenshot'] as const)(
  'keeps displaying an edited range across repeated %s after saving', async interruption => {
    const f = await fixture();
    const region = { x:.1,y:.2,width:.7,height:.6 };
    let sceneItems = [
      { sourceName:'game', sourceUuid:'game-id', sceneItemId:7, inputKind:'window_capture', sceneItemEnabled:true, sceneItemTransform:transform },
      { sourceName:'text', sourceUuid:'text-id', sceneItemId:99, inputKind:'text_gdiplus', sceneItemEnabled:true, sceneItemTransform:transform },
    ];
    if (interruption === 'source reordered') f.state.intercept = (type, data) =>
      type === 'GetSceneItemList' && data?.sceneName === 'A' ? Promise.resolve({ sceneItems }) : undefined;
    await f.controller.update({ ...f.view().settings, binding:null, region });
    expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
    expect(f.view().settings.binding?.fingerprint).toBeNull();
    const generation = f.view().generation;
    for (let cycle = 0; cycle < 5; cycle++) {
      await f.advance(3000);
      if (interruption === 'unrelated transform') f.emit('SceneItemTransformChanged', { sceneName:'A',sceneItemId:999 });
      if (interruption === 'unchanged capture transform') {
        const sameTransform = Object.fromEntries(Object.entries(transform).reverse());
        f.emit('SceneItemTransformChanged', { sceneName:'A',sceneItemId:7,sceneItemTransform:sameTransform });
      }
      if (interruption === 'unrelated visibility') f.emit('SceneItemEnableStateChanged', { sceneName:'A',sceneItemId:999,sceneItemEnabled:cycle % 2 === 0 });
      if (interruption === 'source selected') f.emit('SceneItemSelected', { sceneName:'A',sceneItemId:7 });
      if (interruption === 'source locked') f.emit('SceneItemLockStateChanged', { sceneName:'A',sceneItemId:7,sceneItemLocked:cycle % 2 === 0 });
      if (interruption === 'source reordered') {
        sceneItems = [...sceneItems].reverse();
        f.emit('SceneItemListReindexed', {
          sceneName:'A', sceneItems:sceneItems.map(({ sceneItemId }, sceneItemIndex) => ({ sceneItemId, sceneItemIndex })),
        });
      }
      if (interruption === 'input activity') f.emit('InputActiveStateChanged', { inputName:'game',inputUuid:'game-id',videoActive:cycle % 2 === 0 });
      if (interruption === 'old scene notification') f.notify('B');
      if (interruption === 'failed screenshot') {
        f.state.intercept = type => type === 'GetSourceScreenshot' ? Promise.reject(new Error('OBS_VISUAL_UNAVAILABLE')) : undefined;
        await f.advance(500);
        f.state.intercept = undefined;
      }
      expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
      expect(f.view().desktop.resume).toBeUndefined();
      expect(f.view().generation).toBe(generation);
    }
    const before = f.view().frame?.id;
    await f.advance(1000);
    expect(f.view().frame?.id).not.toBe(before);
    await f.controller.update({ ...f.view().settings, binding:null, region:entireImage });
    f.emit('SceneItemTransformChanged', { sceneName:'A',sceneItemId:999 });
    await f.advance(3500);
    expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
    expect(f.view().settings.region).toEqual(entireImage);
  });

it.each([
  ['changed', { ...transform, positionX:8 }],
  ['partial', { positionX:transform.positionX }],
  ['missing', undefined],
] as const)('verifies incomplete or changed transform notices after editing the range (%s)', async (change, sceneItemTransform) => {
  const f = await fixture();
  await f.controller.update({ ...f.view().settings, binding:null, region:{ x:.1,y:.1,width:.8,height:.8 } });
  await f.advance(3000);
  f.emit('SceneItemTransformChanged', { sceneName:'A',sceneItemId:7,sceneItemTransform });
  await f.advance(3500);
  if (change === 'changed') expect(f.view().desktop).toMatchObject({ enabled:false, showing:false, resume:'confirmation' });
  else expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
});

it.each([
  ['missing capture', { sceneName:'A', sceneItems:[{ sceneItemId:99, sceneItemIndex:0 }] }],
  ['an added item', { sceneName:'A', sceneItems:[{ sceneItemId:7, sceneItemIndex:0 }, { sceneItemId:99, sceneItemIndex:1 }] }],
  ['missing scene', { sceneItems:[{ sceneItemId:7, sceneItemIndex:0 }] }],
  ['missing items', { sceneName:'A' }],
  ['invalid items', { sceneName:'A', sceneItems:[{ sceneItemId:7, sceneItemIndex:0 }, { sceneItemId:99, sceneItemIndex:0 }] }],
] as const)('checks the OBS path when the reorder notification has %s', async (_case, eventData) => {
  const f = await fixture();
  await f.controller.update({ ...f.view().settings, binding:null, region:{ x:.1,y:.1,width:.8,height:.8 } });
  const generation = f.frames.generation;
  f.emit('SceneItemListReindexed', eventData);
  expect(f.view().desktop.showing).toBe(false);
  await f.advance(1250);
  expect(f.view()).toMatchObject({ desktop:{ enabled:true, showing:true }, generation });
});

it.each(['unchanged','moved','source replaced','stopped'] as const)('reads the actual crop, path and display after an incomplete transform (%s)', async outcome => {
  const f = await fixture(true, true);
  const region = { x:.1,y:.1,width:.6,height:.6 };
  await f.controller.update({ ...f.view().settings, region });
  const source = { sourceName:'game', sourceUuid:outcome === 'source replaced' ? 'new-id' : 'game-id', sceneItemId:7, inputKind:'monitor_capture',
    sceneItemEnabled:true, sceneItemTransform:{ ...transform, cropRight:outcome === 'moved' ? 2 : 0 } };
  f.state.intercept = (type, data) => type === 'GetSceneItemList' && data?.sceneName === 'A' ? Promise.resolve({sceneItems:[source]}) : undefined;
  const gen = f.frames.generation;
  f.emit('SceneItemTransformChanged', { sceneName:'A', sceneItemId:outcome === 'moved' ? null : 7 });
  if (outcome === 'stopped') f.controller.stopDesktop();
  await f.advance(1250);
  expect(f.view().settings.region).toEqual(region);
  if (outcome === 'unchanged') expect(f.view()).toMatchObject({ generation:gen, desktop:{showing:true} });
  else if (outcome === 'stopped') expect(f.view().desktop.resume).toBeUndefined();
  else expect(f.view()).toMatchObject({ desktop:{ showing:false, resume:'confirmation' }, settings:{binding:{context:'invalid'}} });
});

it.each(['save','cancel','scene switch','stop','window replaced','uncommitted'] as const)('recovers an expired edit image only for the same settled edit (%s)', async action => {
  const f = await fixture();
  await chooseSceneCapture(f);
  f.controller.pauseEditing();
  f.state.blocked = true;
  await f.advance(12500);
  expect(f.frames.latest()).toBeNull();
  const region = { x:.15, y:.2, width:.6, height:.5 };
  if (action === 'cancel') await f.controller.cancelEditing(f.view().desktop.editToken);
  else if (action !== 'uncommitted') {
    await rangeEdit(f, region)();
    expect(f.view().settings.capturePreferences?.[0].manualRange?.region).toEqual(region);
  }
  expect(f.view().desktop).toMatchObject({ enabled:false, resume:'editing' });
  if (action === 'scene switch') f.change('C', false);
  if (action === 'stop') f.controller.stopDesktop();
  if (action === 'window replaced') f.inventory.windows = [{ ...target, pid:999 }];
  f.state.blocked = false; await f.advance(3000);
  expect(f.view().desktop.showing).toBe(action === 'save' || action === 'cancel');
  if (action === 'save') expect(f.view().settings.region).toEqual(region);
  if (action === 'uncommitted') expect(f.view().desktop.resume).toBe('editing');
});

it('requires a fresh redraw when a calibrated source silently moves while its edit image is expired', async () => {
  const f = await fixture();
  await chooseSceneCapture(f);
  f.controller.pauseEditing();
  f.state.blocked = true; await f.advance(12500);
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'A' ? Promise.resolve({sceneItems:[
    {sourceName:'game',sourceUuid:'game-id',sceneItemId:7,inputKind:'window_capture',sceneItemEnabled:true,sceneItemTransform:{...transform,cropRight:2}}
  ]}) : undefined;
  const region = { x:.1, y:.2, width:.5, height:.6 };
  await expect(rangeEdit(f, region)()).rejects.toThrow('編集元');
  expect(f.view().desktop.resume).toBe('confirmation');
  expect(f.view().settings.capturePreferences?.[0].manualRange).toBeUndefined();
  f.state.blocked = false; await f.advance(2000);
  await rangeEdit(f, region)();
  await f.controller.startDesktop();
  expect(f.view()).toMatchObject({desktop:{showing:true}, settings:{region}});
});

it('keeps an explicitly selected identical window pinned while editing without an image', async () => {
  const f = await fixture();
  const twin = { ...target, id:'2', pid:999 };
  f.inventory.windows.push(twin); f.inventory.foreground = twin.id;
  f.controller.preview(); await vi.advanceTimersByTimeAsync(0);
  const { captureChoices, generation } = f.view();
  const choice = captureChoices!.options.find(option => option.targetId === twin.id)!;
  await f.controller.chooseCapture(captureChoices!.sceneKey, choice.key, generation); await f.advance(750);
  expect(f.view()).toMatchObject({ selectedId:twin.id, desktop:{showing:true} });
  f.controller.pauseEditing(); f.state.blocked = true; await f.advance(12500);
  await f.controller.cancelEditing(f.view().desktop.editToken);
  expect(f.view().desktop.resume).toBe('editing');
  f.state.blocked = false; await f.advance(2500);
  expect(f.view()).toMatchObject({ selectedId:twin.id, desktop:{showing:true} });
});

it('keeps the original preparation budget when an image expires partway through a saved edit', async () => {
  const f = await fixture();
  await chooseSceneCapture(f);
  f.controller.pauseEditing(); f.state.blocked = true;
  let releaseFirst!: () => void, releaseSecond!: () => void;
  vi.mocked(f.desktop.prepare)
    .mockImplementationOnce(() => new Promise(r => { releaseFirst = r; }))
    .mockImplementationOnce(() => new Promise(r => { releaseSecond = r; }));
  const saving = f.controller.update({ ...f.view().settings, insets:{left:4, top:0, right:0, bottom:0} });
  await vi.advanceTimersByTimeAsync(0);
  await f.advance(13000); releaseFirst(); await saving;
  await f.advance(6000);
  expect(f.view().desktop.resume).toBe('editing');
  f.state.blocked = false; await f.frames.tick(); await vi.advanceTimersByTimeAsync(0);
  await f.advance(3000);
  expect(f.view().desktop).toMatchObject({enabled:false, resume:'editing', message:expect.stringContaining('時間切れ')});
  releaseSecond(); await f.advance(1000);
  expect(f.view().desktop.showing).toBe(true);
});

it.each([false,true])('revalidates when the image retires during native edit preparation (new frame already available=%s)', async alreadyFresh => {
  const f = await fixture();
  await chooseSceneCapture(f);
  f.controller.pauseEditing();
  f.state.blocked = true;
  let release!: () => void;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const saving = f.controller.update({ ...f.view().settings, insets:{ left:4, top:0, right:0, bottom:0 } });
  await vi.advanceTimersByTimeAsync(0);
  expect(release).toBeTypeOf('function');
  await f.advance(12500);
  if (alreadyFresh) { f.state.blocked = false; await f.frames.tick(); }
  release(); await saving; await vi.advanceTimersByTimeAsync(0);
  expect(f.view().desktop.enabled).toBe(alreadyFresh);
  f.state.blocked = false; await f.advance(1500);
  expect(f.view()).toMatchObject({ desktop:{showing:true}, settings:{insets:{left:4}} });
});

it('coalesces incomplete notifications arriving during a read and cancels that verification on a new edit', async () => {
  const f = await fixture();
  await f.controller.update({ ...f.view().settings, region:{x:.15,y:.2,width:.6,height:.5} });
  let release!: () => void;
  let hold = true;
  f.state.intercept = type => {
    if (type !== 'GetInputSettings' || !hold) return;
    hold = false;
    return new Promise(resolve => { release = () => resolve({ inputSettings:{window:'game:Game:game.exe'} }); });
  };
  const notice = () => f.emit('SceneItemTransformChanged',{sceneName:'A',sceneItemId:7});
  notice(); await vi.advanceTimersByTimeAsync(0);
  notice(); notice(); release(); await f.advance(500);
  expect(f.view().desktop.showing).toBe(true);
  hold = true;
  notice(); await vi.advanceTimersByTimeAsync(0);
  f.controller.pauseEditing();
  release(); await f.advance(500);
  expect(f.view().desktop).toMatchObject({showing:false, resume:'editing'});
  await f.controller.cancelEditing(f.view().desktop.editToken);
  expect(f.view().desktop.showing).toBe(true);
});

it.each([false,true])('distinguishes image expiry from an actual program switch while shooting fails (switched=%s)', async switched => {
  const f = await fixture();
  await f.controller.update({ ...f.view().settings, binding:null, region:{ x:.1,y:.1,width:.8,height:.8 } });
  const old = f.view().frame!;
  f.state.intercept = type => type === 'GetSourceScreenshot' ? Promise.reject(new Error('OBS_VISUAL_UNAVAILABLE')) : undefined;
  if (switched) f.change('B',false);
  await f.advance(switched ? 3000 : 13000);
  expect(f.frames.get(old.id)).toBeNull();
  expect(f.view().desktop).toMatchObject({ enabled:!switched, showing:false });
  expect(f.view().desktop.resume).toBe(switched ? 'confirmation' : undefined);
  f.state.intercept = undefined;
  await f.advance(1500);
  expect(f.view().frame).not.toBeNull();
  expect(f.view().desktop.showing).toBe(!switched);
});

it('keeps public images valid after a stale notification with PC display stopped', async () => {
  const f = await fixture();
  f.controller.stopDesktop();
  const original = f.controller.publicView().frame!;

  f.notify('B');
  expect(f.controller.publicView().frame?.id).toBe(original.id);
  expect(f.frames.get(original.id)).not.toBeNull();
  await f.advance(1500);

  expect(f.frames.get(original.id)?.scene).toBe('A');
  expect(f.controller.publicView()).toMatchObject({ accepting:true,frameGeneration:original.generation });
  expect(f.view().desktop).toMatchObject({ enabled:false,showing:false });
});

it('withdraws the old public image after a silent switch even with PC display stopped', async () => {
  const f = await fixture();
  f.controller.stopDesktop();
  const old = f.controller.publicView().frame!;
  f.state.intercept = type => type === 'GetSourceScreenshot' ? Promise.reject(new Error('OBS_VISUAL_UNAVAILABLE')) : undefined;
  f.change('B',false);
  await f.advance(3000);
  expect(f.frames.get(old.id)).toBeNull();
  expect(f.controller.publicView()).toMatchObject({ accepting:true, frame:null });
});

it.each([true,false])('retries the same scene when its first image arrives after the deadline (notified=%s)', async notified => {
  const f = await fixture();
  await f.park();
  f.state.blocked = true;
  f.change('A',notified);
  await f.advance(10500);
  expect(f.view().desktop).toMatchObject({ enabled:false, preparing:false, resume:'scene' });
  f.state.blocked = false;
  await f.advance(2000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('A');
});

it('rechecks the same scene when the window returns after an unobserved round trip', async () => {
  const f = await fixture();
  const windows = f.inventory.windows;
  f.change('B',false);
  f.inventory.windows = [];
  await f.advance(250);
  expect(f.view().desktop).toMatchObject({ enabled:false, preparing:false, resume:'scene' });
  f.change('A',false);
  f.inventory.windows = windows;
  await f.advance(2000);
  expect(f.state.shots).not.toContain('B');
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('A');
});

it('does not mistake a same-class sibling for the missing target window', async () => {
  const f = await fixture();
  f.inventory.windows = [{ ...target, id:'2', pid:456, title:'different window' }];
  await f.advance(1500);
  expect(f.view().desktop).toMatchObject({ enabled:false, showing:false, resume:'scene' });
  f.inventory.windows = [{ ...target, id:'3', pid:789 }];
  await f.advance(1500);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().selectedId).toBe('3');
});

it('rechecks after a window returns to the same scene even after the range scan timed out', async () => {
  const f = await fixture();
  const windows = f.inventory.windows;
  f.inventory.windows = [];
  f.change('C');
  await f.advance(18000);
  expect(f.view().desktop).toMatchObject({ enabled:false, preparing:false, resume:'scene' });
  expect(f.view().settings.binding?.scene).toBe('A');
  f.inventory.windows = [{ ...windows[0], id:'2', title:'unrelated', processName:'other.exe', className:'Other' }];
  await f.advance(1500);
  expect(f.view().desktop).toMatchObject({ enabled:false, preparing:false, resume:'scene' });
  f.inventory.windows = windows;
  await f.advance(2000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it('validates the range again after a running scene loses and regains its image', async () => {
  const f = await fixture();
  f.state.blocked = true;
  await f.advance(13000);
  expect(f.view().desktop).toMatchObject({ enabled:false, showing:false, resume:'scene' });
  f.state.blocked = false;
  await f.advance(1500);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.desktop.prepare).toHaveBeenCalledTimes(2);
});

it('resumes offline when a range attempt times out after the last image expires', async () => {
  const f = await fixture(false);
  let scans = 0;
  let release: ((value: Record<string, unknown>) => void) | undefined;
  f.state.intercept = type => {
    if (type !== 'GetInputSettings') return;
    if (++scans === 1) return Promise.reject(new Error('OBS_VISUAL_UNAVAILABLE'));
    return new Promise(resolve => { release = resolve; });
  };
  f.change('C');
  await f.advance(2000);
  expect(release).toBeTypeOf('function');
  f.state.blocked = true;
  await f.advance(16000);
  expect(f.view().frame).toBeNull();
  expect(f.view().desktop).toMatchObject({ enabled:false, preparing:false, resume:'scene' });
  f.state.intercept = undefined;
  f.state.blocked = false;
  release?.({ inputSettings:{ window:'game:Game:game.exe' } });
  await f.advance(3000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it('resumes offline when the image returns after native preparation times out on its first attempt', async () => {
  const f = await fixture(false);
  let release!: () => void;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  f.change('C');
  await f.advance(2000);
  expect(release).toBeTypeOf('function');
  f.state.blocked = true;
  await f.advance(16000);
  expect(f.view().frame).toBeNull();
  expect(f.view().desktop).toMatchObject({ enabled:false, preparing:false, resume:'scene' });
  f.state.blocked = false;
  release();
  await f.advance(3000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it('does not lose an unidentified return notification during an offline capture', async () => {
  const f = await fixture(false);
  await f.park();
  let release: ((value: Record<string, unknown>) => void) | undefined;
  f.state.intercept = type => type === 'GetSourceScreenshot' ? new Promise(resolve => { release = resolve; }) : undefined;
  const capturing = f.frames.tick();
  await vi.advanceTimersByTimeAsync(0);
  expect(release).toBeTypeOf('function');
  f.change('A',false);
  f.notify();
  await f.advance(1000);
  f.state.intercept = undefined;
  release?.({ imageData });
  await capturing;
  await f.advance(2000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('A');
});

it('recovers after A→B→C→A with the final notification missing and a stale B result', async () => {
  const f = await fixture();
  let release: ((value: Record<string, unknown>) => void) | undefined;
  f.state.intercept = (type,data) => type === 'GetSceneItemList' && data?.sceneName === 'B' ? new Promise(resolve => { release = resolve; }) : undefined;
  f.change('B');
  await f.advance(1000);
  expect(release).toBeTypeOf('function');
  f.change('C');
  f.change('A',false);
  await f.advance(2000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  release?.({ sceneItems:[] });
  await f.advance(1000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('A');
  expect(f.store.save.mock.calls.map(([settings]) => settings.binding?.scene)).not.toContain('B');
  expect(f.store.save.mock.calls.map(([settings]) => settings.binding?.scene)).not.toContain('C');
});

it('keeps the current image when an older verified screenshot returns after a silent round trip', async () => {
  const f = await fixture();
  const original = f.controller.publicView().frame;
  expect(original).not.toBeNull();
  let screenshotTaken = false;
  let release!: () => void;
  f.state.intercept = type => {
    if (type === 'GetSourceScreenshot') screenshotTaken = true;
    if (type !== 'GetSceneCollectionList' || !screenshotTaken) return undefined;
    return new Promise(resolve => { release = () => resolve({ currentSceneCollectionName:'original' }); });
  };
  f.change('B',false);
  const oldCapture = f.frames.tick();
  await vi.advanceTimersByTimeAsync(0);
  expect(release).toBeTypeOf('function');

  let currentSceneChecked = false;
  f.state.intercept = type => {
    if (type === 'GetCurrentProgramScene') currentSceneChecked = true;
    return undefined;
  };
  f.change('A',false);
  await f.advance(1250);
  expect(currentSceneChecked).toBe(true);
  expect(f.controller.publicView().frame?.id).toBe(original?.id);
  release();
  await oldCapture;

  expect(f.frames.latest()?.scene).toBe('A');
  expect(f.controller.publicView().frame?.id).toBe(original?.id);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
});

it('refreshes an offline follow image before expiry when OBS repeatedly takes 5.5 seconds', async () => {
  const f = await fixture(false);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  f.state.intercept = type => type === 'GetSourceScreenshot'
    ? new Promise(resolve => setTimeout(() => resolve({ imageData }), 5500)) : undefined;
  const original = f.frames.latest()?.metadata.id;
  const first = f.frames.tick();
  await f.advance(5500);
  await first;
  const refreshed = f.frames.latest()?.metadata.id;
  expect(refreshed).not.toBe(original);
  for (let sample = 0; sample < 24; sample++) {
    await f.advance(250);
    expect(f.frames.latest()).not.toBeNull();
    expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  }
  expect(f.frames.latest()?.metadata.id).not.toBe(refreshed);
});

it('keeps the public image updating during repeated successful AI captures', async () => {
  const f = await fixture();
  const ai = new ObsVisual(() => f.obs.visualReader('foreground'));
  const signal = new AbortController().signal;
  const generation = f.controller.publicView().frame?.generation;
  for (let attempt = 0; attempt < 4; attempt++) {
    const before = f.controller.publicView().frame?.id;
    const result = await ai.capture({ uuid:'game-id', name:'game', collection:'original' }, signal);
    expect(result.image).toBeDefined();
    await f.advance(4000);
    expect(f.controller.publicView().frame).toMatchObject({ generation, id:expect.any(String) });
    expect(f.controller.publicView().frame?.id).not.toBe(before);
    expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  }
});

it.each([true,false])('recovers after cancelled AI capture releases the physical OBS slot (published=%s)', async online => {
  const f = await fixture(online);
  const ai = new ObsVisual(() => f.obs.visualReader('foreground'));
  const cancellation = new AbortController();
  const shots = f.state.shots.length;
  let release!: () => void;
  f.state.intercept = (type,data) => {
    if (type !== 'GetSourceScreenshot' || data?.imageCompressionQuality !== 75) return undefined;
    expect(data).toMatchObject({ sourceUuid:'game-id',imageWidth:32,imageHeight:18 });
    return new Promise(resolve => { release = () => resolve({ imageData }); });
  };
  const aiResult = ai.capture({ uuid:'game-id',name:'game',collection:'original' },cancellation.signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(release).toBeTypeOf('function');

  f.change('C',false);
  f.controller.preview();
  const cancelled = expect(aiResult).rejects.toThrow('cancelled AI capture');
  cancellation.abort(new Error('cancelled AI capture'));
  await cancelled;
  await f.advance(11000);
  expect(f.view().desktop).toMatchObject(waiting);
  expect(f.state.shots).toHaveLength(shots);
  await expect(f.obs.visualReader('foreground').request('GetSourceScreenshot')).rejects.toThrow('BUSY');

  release();
  await f.advance(4000);
  expect(f.state.shots).toHaveLength(shots);
  await f.advance(4500);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
  expect(f.controller.publicView().accepting).toBe(online);
});

it('rolls back a candidate if the scene changes without notification during its save', async () => {
  const f = await fixture();
  const save = f.store.save.getMockImplementation()!;
  const visibleBindings: Array<string | undefined> = [];
  const unsubscribe = f.controller.subscribe(() => {
    if (f.view().desktop.enabled) visibleBindings.push(f.view().settings.binding?.scene);
  });
  try {
    f.store.save.mockImplementationOnce(async settings => {
      expect(settings.binding?.scene).toBe('C');
      await save(settings);
      f.change('A',false);
    });
    f.change('C');
    await f.advance(2500);
    expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
    expect(visibleBindings).not.toContain('C');
    expect(f.view().settings.binding?.scene).toBe('A');
  } finally { unsubscribe(); }
});

it('keeps displaying the confirmed A when an old B notification arrives after recovery', async () => {
  const f = await fixture();
  await f.park();
  f.change('A',false);
  await f.advance(1500);
  expect(f.view().desktop.showing).toBe(true);
  const generation = f.view().generation;
  f.notify('B');
  expect(f.view().desktop.showing).toBe(true);
  await f.advance(1500);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().generation).toBe(generation);
});

it('retries when a stale notification interrupts native preparation for the current scene', async () => {
  const f = await fixture();
  await f.park();
  let release: (() => void) | undefined;
  vi.mocked(f.desktop.prepare).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  f.change('A');
  await f.advance(1500);
  expect(release).toBeTypeOf('function');
  f.notify('B');
  release?.();
  await f.advance(2000);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('A');
});

it.each([false,true])('resumes a manually edited range when a stale notification arrives during native preparation (monitor=%s)', async monitor => {
  const f = await fixture(true,monitor);
  f.controller.pauseEditing();
  vi.mocked(f.desktop.prepare).mockImplementationOnce(async () => f.notify('B'));
  const region = { x:.1,y:.1,width:.8,height:.8 };
  await f.controller.update({ ...f.view().settings, binding:null, region });
  expect(f.view().settings.region).toEqual(region);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
});

it('resumes an edited range when a stale notification arrives during the binding write', async () => {
  const f = await fixture();
  f.controller.pauseEditing();
  const save = f.store.save.getMockImplementation()!;
  f.store.save.mockImplementation(async settings => {
    await save(settings);
    if (settings.binding && !settings.binding.fingerprint) f.notify('B');
  });
  await f.controller.update({ ...f.view().settings, binding:null, region:{ x:.1,y:.1,width:.8,height:.8 } });
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('A');
});

it('resumes a monitor range when an old scene notification interrupts its first range scan', async () => {
  const f = await fixture(true,true);
  f.controller.pauseEditing();
  let notifications = 0;
  f.state.intercept = type => {
    if (type !== 'GetInputSettings' || notifications >= 2) return;
    notifications++;
    f.notify('B');
    return Promise.resolve({ inputSettings:{ monitor_id:'one' } });
  };
  await f.controller.update({ ...f.view().settings, binding:null, region:{ x:.1,y:.1,width:.8,height:.8 } });
  expect(notifications).toBe(2);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
});

it('does not extend a pending deadline on delayed notices for different scenes', async () => {
  const f = await fixture();
  await f.park();
  f.state.blocked = true;
  f.change('A');
  await f.advance(1500);
  expect(f.view().desktop.preparing).toBe(true);
  for (const old of ['B','C','B','C','B']) {
    f.notify(old);
    await f.advance(2000);
  }
  expect(f.view().desktop).toMatchObject({ enabled:false, preparing:false, resume:'scene' });
  f.state.blocked = false;
  await f.advance(1500);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('A');
});

it.each(['missing completion','late old start'] as const)('preserves verified images until OBS confirms a collection change (%s)', async fault => {
  const f = await fixture();
  const old = f.controller.publicView().frame!;
  if (fault === 'missing completion') {
    f.emit('CurrentSceneCollectionChanging',{ sceneCollectionName:'original' });
    expect(f.controller.publicView().frame?.id).toBe(old.id);
    expect(f.view().frame?.generation).toBe(old.generation);
    expect(f.view().desktop.showing).toBe(true);
  }
  f.state.collection = 'next';
  f.change('C',false);
  if (fault === 'late old start') {
    f.emit('CurrentSceneCollectionChanged',{ sceneCollectionName:'next' });
    await f.advance(1500);
    expect(f.view().desktop.showing).toBe(true);
    const current = f.controller.publicView().frame!;
    f.emit('CurrentSceneCollectionChanging',{ sceneCollectionName:'original' });
    expect(f.controller.publicView().frame?.id).toBe(current.id);
    expect(f.view().desktop.showing).toBe(true);
    await f.advance(3000);
    expect(f.controller.publicView().frame?.generation).toBe(current.generation);
  }
  await f.advance(3000);
  expect(f.obs.view().connection).toBe('connected');
  expect(f.controller.publicView().frame?.generation).toBeGreaterThan(old.generation);
  expect(f.view().desktop).toMatchObject({ enabled:true, showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
  await expect(f.controller.react({ kind:'point', frameId:old.id, x:.5, y:.5 })).rejects.toThrow('画像が古くなりました。');
});

it('keeps both images and PC display through a burst of collection starts and refreshes when it stops', async () => {
  const f = await fixture();
  const initial = f.controller.publicView().frame!;
  for (let i = 0; i < 16; i++) {
    f.emit('CurrentSceneCollectionChanging', i % 2 ? { sceneCollectionName:'original' } : undefined);
    await f.advance(500);
  }
  expect(f.controller.publicView().frame?.id).toBe(initial.id);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  await f.advance(2000);
  expect(f.controller.publicView().frame).toMatchObject({ generation:initial.generation });
  expect(f.controller.publicView().frame?.id).not.toBe(initial.id);
  expect(f.view().frame?.generation).toBe(initial.generation);
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });

  // A real switch still has to be detected when OBS never sent completion.
  const beforeSwitch = f.controller.publicView().frame!;
  f.emit('CurrentSceneCollectionChanging', { sceneCollectionName:'original' });
  f.state.collection = 'actual';
  f.change('C',false);
  await f.advance(3000);
  expect(f.controller.publicView().frame?.generation).toBeGreaterThan(beforeSwitch.generation);
  expect(f.frames.getPublic(beforeSwitch.id)).toBeNull();
  expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  expect(f.view().settings.binding?.scene).toBe('C');
});

it.each(['CurrentSceneCollectionChanged','SceneCollectionListChanged'] as const)(
  'keeps refreshing both images when %s arrives during every screenshot', async event => {
    const f = await fixture();
    const initial = f.controller.publicView().frame!;
    f.state.intercept = type => {
      if (type !== 'GetSourceScreenshot') return;
      f.emit(event, { sceneCollectionName:'older', sceneCollections:['original','older'] });
      return Promise.resolve({ imageData });
    };
    await f.advance(15000);
    expect(f.controller.publicView().frame).toMatchObject({ generation:initial.generation });
    expect(f.controller.publicView().frame?.id).not.toBe(initial.id);
    expect(f.view().frame?.generation).toBe(initial.generation);
    expect(f.view().desktop).toMatchObject({ enabled:true,showing:true });
  });

import { expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { ReactionStore } from '../src/main/reactions/reaction-store';
import { defaultReactionSettings, defaultReactionSizePercent, readReactionSettings, validReactionSizePercent } from '../src/shared/listener-reactions';
it('restores per-scene capture preferences after restart and rejects ambiguous or incomplete records', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'casmate-captures-')), path = join(directory, 'settings.json');
  try {
    const pref = { sceneKey:'a'.repeat(64), key:'b'.repeat(64), monitor:'device-1', label:'画面キャプチャ 2' };
    const manualRange = { region:{ x:.15, y:.2, width:.6, height:.7 }, layout:'d'.repeat(64) };
    const settings = { ...defaultReactionSettings(), manualTargetScene:pref.sceneKey, capturePreferences:[{...pref, manualRange}, { ...pref, sceneKey:'c'.repeat(64) }] };
    await new ReactionStore(path).save(settings);
    expect(await new ReactionStore(path).load()).toEqual(settings);
    expect(readReactionSettings({ ...settings, manualTargetScene:'unverified scene' })).toBeNull();
    const windowPref = { sceneKey:pref.sceneKey, key:pref.key, label:'Game', window:{ title:'game', className:'Game', processName:'game.exe' }, input:'e'.repeat(64), instanceOnly:true as const };
    expect(readReactionSettings({ ...settings, capturePreferences:[windowPref] })?.capturePreferences).toEqual([windowPref]);
    expect(readReactionSettings({ ...settings, capturePreferences:[{ ...windowPref, window:{ ...windowPref.window, pid:42 } }] })).toBeNull();
    expect(readReactionSettings({ ...settings, capturePreferences:[{ ...windowPref, manualRange }] })).toEqual({ ...settings, capturePreferences:[{ ...windowPref, manualRange }] });
    const anchored = { ...manualRange, sourceRegion:{ x:-.1, y:.2, width:1.2, height:.6 } };
    await new ReactionStore(path).save({ ...settings, capturePreferences:[{ ...windowPref, manualRange:anchored }] });
    expect((await new ReactionStore(path).load()).capturePreferences?.[0].manualRange).toEqual(anchored);
    for (const invalid of [null, {}, { ...manualRange, layout:'invalid' }, { ...manualRange, region:{ ...manualRange.region, width:1 } }, { ...manualRange, pid:123 },
      { ...anchored, sourceRegion:{...anchored.sourceRegion, width:0} }, { ...anchored, sourceRegion:{...anchored.sourceRegion, x:NaN} }]) {
      expect(readReactionSettings({ ...settings, capturePreferences:[{ ...pref, manualRange:invalid }] })).toBeNull();
    }
    expect(readReactionSettings({ ...settings, capturePreferences:[pref, pref] })).toBeNull();
    expect(readReactionSettings({ ...settings, capturePreferences:[{ ...pref, key:'' }] })).toBeNull();
  } finally { await rm(directory, { recursive:true, force:true }); }
});
it('preserves corrupt/unknown settings and never saves live window identity or publication state', async()=>{
  const directory=await mkdtemp(join(tmpdir(),'casmate-reaction-store-')), path=join(directory,'settings.json'), store=new ReactionStore(path);
  try{
    expect(await store.load()).toEqual(defaultReactionSettings());
    const { autoStartOnPublish: _auto, publishOnStartup: _startup, preview, sizePercent, ...current } = defaultReactionSettings();
    expect(_auto).toBe(false);expect(_startup).toBe(false);
    expect(preview).toEqual({ mode: 'obs', twitchChannel: '', youtubeVideoId: '' });
    const legacy = JSON.stringify({ ...current, schema: 1, target: { title:'game',processName:'game.exe',className:'Game' } });
    await writeFile(path,legacy); const migrated=await store.load(); expect(migrated.schema).toBe(5);expect(migrated.sizePercent).toEqual(sizePercent);expect(migrated.preview).toEqual(preview);expect(migrated.publishOnStartup).toBe(false);expect(migrated.autoStartOnPublish).toBe(false);expect(migrated.target?.title).toBe('game');expect(await readFile(path,'utf8')).toBe(legacy);
    await store.save(migrated);expect(JSON.parse(await readFile(path,'utf8')).schema).toBe(5);
    const version2 = JSON.stringify({ ...current, schema: 2, autoStartOnPublish: true });
    await writeFile(path,version2); const from2=await store.load();expect(from2.autoStartOnPublish).toBe(true);expect(from2.publishOnStartup).toBe(false);expect(await readFile(path,'utf8')).toBe(version2);
    expect(from2.preview).toEqual(preview);
    const version3 = JSON.stringify({ ...current, schema: 3, autoStartOnPublish: true, publishOnStartup: true });
    await writeFile(path,version3);
    expect(await store.load()).toEqual({ ...current, schema: 5, autoStartOnPublish: true, publishOnStartup: true, preview, sizePercent });
    expect(await readFile(path,'utf8')).toBe(version3);
    const configured = { ...defaultReactionSettings(), preview: { mode: 'youtube' as const, twitchChannel: 'a_twitch_channel', youtubeVideoId: 'M7lc1UVf-VE' } };
    await store.save(configured);
    expect(await new ReactionStore(path).load()).toEqual(configured);
    await expect(store.save({ ...configured, preview: { ...configured.preview, twitchChannel: 'https://twitch.tv/foo' } })).rejects.toThrow();
    await expect(store.save({ ...configured, preview: { ...configured.preview, youtubeVideoId: 'invalid' } })).rejects.toThrow();
    await expect(store.save({...defaultReactionSettings(),publishOnStartup:'yes'})).rejects.toThrow();
    const invalid='{"schema":999,"private":"original"}';await writeFile(path,invalid);await expect(store.load()).rejects.toThrow();expect(await readFile(path,'utf8')).toBe(invalid);
    await expect(store.save({...defaultReactionSettings(),target:{title:'game',processName:'game.exe',className:'Game',id:'1',pid:12}})).rejects.toThrow();
    await store.save(defaultReactionSettings());expect(await store.load()).toEqual(defaultReactionSettings());
    expect(await readFile(path,'utf8')).not.toMatch(/pid|online|enabled|image|timer/);
    await store.beginStartupChange();await store.save({...defaultReactionSettings(),publishOnStartup:true});
    const guarded=await readFile(path,'utf8');await expect(new ReactionStore(path).load()).rejects.toThrow();expect(await readFile(path,'utf8')).toBe(guarded);expect(await readFile(`${path}.startup-pending`,'utf8')).toBe('pending\n');
    await store.completeStartupChange();expect((await store.load()).publishOnStartup).toBe(true);
  }finally{expect(resolve(directory).startsWith(resolve(tmpdir())+sep+'casmate-reaction-store-')).toBe(true);await rm(directory,{recursive:true,force:true});}
});
it('strictly migrates versions 1–4 and preserves size settings across a version 5 round trip', async () => {
  const current = defaultReactionSettings();
  const { schema: _schema, sizePercent: _sizePercent, preview, publishOnStartup, autoStartOnPublish, ...base } = current;
  expect(_schema).toBe(5); expect(_sizePercent).toEqual(defaultReactionSizePercent());
  const legacy = [
    { ...base, schema: 1 },
    { ...base, schema: 2, autoStartOnPublish },
    { ...base, schema: 3, autoStartOnPublish, publishOnStartup },
    { ...base, schema: 4, autoStartOnPublish, publishOnStartup, preview },
  ];
  for (const value of legacy) {
    expect(readReactionSettings(value)).toEqual(current);
    for (const extra of [{ unknown: true }, { sizePercent: current.sizePercent }, { region: { ...base.region, x: -1 } }, { foregroundOnly: 'false' }]) {
      expect(readReactionSettings({ ...value, ...extra })).toBeNull();
    }
  }
  expect(readReactionSettings({ ...legacy[3], preview: { ...preview, unknown: true } })).toBeNull();
  const configured = { ...current, sizePercent: { point: 25, area: 60, emotion: 100, cheer: 150, sticker: 200 } };
  const directory = await mkdtemp(join(tmpdir(), 'casmate-reaction-sizes-')), path = join(directory, 'settings.json');
  try {
    const store = new ReactionStore(path);
    await store.save(configured);
    expect(await new ReactionStore(path).load()).toEqual(configured);
    for (const value of [null, {}, { ...configured.sizePercent, point: 24 }, { ...configured.sizePercent, area: 201 }, { ...configured.sizePercent, emotion: 99.5 }, { ...configured.sizePercent, cheer: '100' }, { ...configured.sizePercent, sticker: NaN }, { ...configured.sizePercent, extra: 100 }]) {
      expect(validReactionSizePercent(value)).toBe(false);
      expect(readReactionSettings({ ...configured, sizePercent: value })).toBeNull();
    }
    const { point: _point, ...incomplete } = configured.sizePercent;
    expect(_point).toBe(25); expect(validReactionSizePercent(incomplete)).toBe(false);
    expect(validReactionSizePercent(configured.sizePercent)).toBe(true);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

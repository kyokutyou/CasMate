// Explicit, read-only local OBS/Windows check. No publishing and no user settings writes.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
const require=createRequire(import.meta.url), root=process.argv[2];
const {ObsControlController}=require(join(root,'dist-electron/main/obs/obs-control-controller.js'));
const {validateObsControlRecord}=require(join(root,'dist-electron/main/obs/obs-control-store.js'));
const {ReactionFrames}=require(join(root,'dist-electron/main/reactions/reaction-frames.js'));
const {ReactionController}=require(join(root,'dist-electron/main/reactions/reaction-controller.js'));
const {NativeReactionDesktop}=require(join(root,'dist-electron/main/reactions/reaction-desktop.js'));
const {defaultReactionSettings}=require(join(root,'dist-electron/shared/listener-reactions.js'));
app.setPath('userData',join(process.argv[3],'profile'));
app.whenReady().then(async()=>{
  let obs, controller, desktop, stage='credentials';
  try{
    if(process.argv.includes('--windows-only')) {
      desktop=new NativeReactionDesktop(join(root,'resources','reactions'),()=>{throw new Error('No rendering window');}); desktop.demand(true);
      const deadline=Date.now()+10000;while(desktop.inventory().observedAt===0){if(Date.now()>deadline)throw new Error('Windows tracking timed out');await new Promise(resolve=>setTimeout(resolve,100));}
      assert.ok(desktop.inventory().windows.length>0);await desktop.close();console.log('PASS: native Windows window tracking and owned helper shutdown');app.exit(0);return;
    }
    const bytes=await readFile(join(app.getPath('appData'),'CasMate','obs-control.protected'));
    const record=validateObsControlRecord(JSON.parse(safeStorage.decryptString(bytes)));
    record.settings={...record.settings,enabled:true,voiceEnabled:false,androidEnabled:false};
    stage='OBS connection';obs=new ObsControlController({store:{load:async()=>record,save:async()=>{throw new Error('Read-only fixture');}}});await obs.start();await obs.retry();
    const frames=new ReactionFrames(()=>obs.visualReader('background'));
    desktop=new NativeReactionDesktop(join(root,'resources','reactions'),()=>{throw new Error('This fixture never opens a rendering window');});
    if (process.argv.includes('--capture-choices')) {
      stage='scene capture choices';
      const {ReactionStore}=require(join(root,'dist-electron/main/reactions/reaction-store.js'));
      const store=new ReactionStore(join(process.argv[3],'test-reactions.json'));
      const tracker=desktop;
      const localDesktop={
        inventory:()=>tracker.inventory(), demand:value=>tracker.demand(value),
        prepare:async()=>{}, render:()=>{}, clear:()=>{}, close:()=>{},
      };
      const open=async()=>{
        const read=()=>obs.visualReader('background','reaction');
        controller=new ReactionController(store,new ReactionFrames(read),read,localDesktop);
        await controller.initialize();
        controller.preview(); await controller.frames.tick();
      };
      const view=()=>controller.view({status:'off',url:null,message:''});
      const list=async()=>{
        const until=Date.now()+15000;
        while(Date.now()<until){
          controller.preview();
          const choices=view().captureChoices;
          if(choices?.options.length>=2)return choices;
          await new Promise(resolve=>setTimeout(resolve,150));
        }
        assert.fail('Two visible monitor captures are required');
      };
      await open();
      const initial=await list();
      const pair=initial.options.filter(a=>a.region && initial.options.some(b=>b.key!==a.key && b.targetId===a.targetId && b.region));
      assert.ok(pair.length>=2, 'Two captures on the same monitor are required');
      for(const option of pair.slice(0,2)){
        await list();
        await controller.chooseCapture(initial.sceneKey,option.key,view().generation);
        assert.equal(view().desktop.enabled,false);
        assert.deepEqual(view().settings.region,option.region);
        await controller.startDesktop();
        assert.equal(view().desktop.enabled,true);
        assert.equal(view().settings.capturePreferences[0].key,option.key);
        controller.stopDesktop();
      }
      await controller.shutdown(); await open(); await list();
      await controller.startDesktop();
      assert.equal(view().desktop.enabled,true);
      assert.equal(view().settings.capturePreferences[0].key,pair[1].key);
      await controller.shutdown();controller=null;await desktop.close();await obs.stop();
      console.log('PASS: both live capture placements, PC start checks and restored scene preference (isolated store and overlay)');app.exit(0);return;
    }
    controller=new ReactionController({load:async()=>defaultReactionSettings(),save:async()=>{throw new Error('Read-only fixture');}},frames,()=>obs.visualReader('background'),desktop);await controller.initialize();
    stage='OBS capture';await frames.tick();const frame=frames.metadata();assert.ok(frame,'OBS capture failed');assert.ok(Math.max(frame.width,frame.height)<=640);assert.ok(frames.get(frame.id).bytes.length<=2*1024*1024);
    stage='reaction acceptance';controller.setOnline(true);await controller.react({kind:'heart'});await controller.react({kind:'clap'});await controller.react({kind:'point',frameId:frame.id,x:.5,y:.5});
    stage='Windows tracking';controller.preview();const deadline=Date.now()+10000;while(desktop.inventory().observedAt===0){if(Date.now()>deadline)throw new Error('Windows tracking timed out');await new Promise(resolve=>setTimeout(resolve,100));}
    assert.ok(desktop.inventory().windows.length>0);
    const localFrameId=frames.metadata()?.id;
    controller.setOnline(false);assert.equal(controller.publicView().frame,null);assert.equal(frames.metadata()?.id,localFrameId);await controller.shutdown();controller=null;await obs.stop();obs=null;
    console.log(`PASS: live OBS ${frame.width}x${frame.height}, three reactions, Windows tracking and owned helper shutdown`);app.exit(0);
  }catch(error){console.error(`Local OBS/Windows check failed at ${stage}: ${error instanceof assert.AssertionError ? error.message : error?.name || 'Error'}`);await controller?.shutdown();if(!controller)await desktop?.close();await obs?.stop();app.exit(1);}
});

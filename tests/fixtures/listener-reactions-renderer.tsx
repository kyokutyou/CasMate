import type { ManagementThemeId } from '../../src/shared/management-theme';
import type { ManagementTextSizeId } from '../../src/shared/management-text-size';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { useState } from 'react';
import { ListenerReactionsPanel } from '../../src/renderer/components/ListenerReactionsPanel';
import { ManagementShell } from '../../src/renderer/components/ManagementShell';
import { useSuccessNoticeExpiry } from '../../src/renderer/use-success-notice-expiry';
import { defaultReactionSettings, validReactionSettings, validReactionPreviewSettings, validReactionSizePercent, type ReactionManagementSnapshot, type ReactionSizeGroup } from '../../src/shared/listener-reactions';
import '../../src/renderer/styles.css';
import pointStyle from '../../src/renderer/reactions/point.css?raw';
import listenerStyle from '../../src/renderer/reactions/client/style.css?raw';
import overlayStyle from '../../src/renderer/reactions/overlay.css?raw';
import { placeMarker } from '../../src/renderer/reactions/client/pointing.mjs';
declare global { interface Window { reactionMarkerFrames(): Promise<Array<{intent:string;age:number;fade:number;radius:number;progress:number;stroke:number;waveOpacity:number;clusterTransform:string;bubbleTransform:string}>> } }
window.reactionMarkerFrames=async()=>{
  const frame=document.createElement('iframe');frame.style.cssText='width:736px;height:400px;border:0';
  const ready=new Promise<void>(resolve=>{frame.onload=()=>resolve();});frame.srcdoc=`<style>body{margin:0}${pointStyle}.local-markers{position:absolute;inset:0}</style><div class="local-markers"></div>`;document.body.append(frame);await ready;
  const layer=frame.contentDocument!.querySelector<HTMLDivElement>('div')!;
  const clock=Object.getOwnPropertyDescriptor(performance,'now'),request=window.requestAnimationFrame,cancel=window.cancelAnimationFrame;
  let now=0,serial=0;const queue=new Map<number,FrameRequestCallback>(),result=[];
  Object.defineProperty(performance,'now',{configurable:true,value:()=>now});
  window.requestAnimationFrame=callback=>{queue.set(++serial,callback);return serial;};window.cancelAnimationFrame=id=>{queue.delete(id);};
  try{
    for(const intent of ['look','question','danger'] as const){
      now=0;const marker=placeMarker(layer,.5,.5,1920,{intent});
      for(const age of [0,120,300,430,650,880,1000,2850,3090,3330]){
        now=age;const callbacks=[...queue.values()];queue.clear();callbacks.forEach(callback=>callback(now));
        const ring=marker.querySelector('.point-ring')!,wave=marker.querySelector('.point-wave')!,label=marker.querySelector<HTMLElement>('.point-label')!,body=marker.querySelector<HTMLElement>('.point-label-body')!;
        result.push({intent,age,fade:Number(label.style.opacity),radius:Number(ring.getAttribute('r')),progress:1-Number(ring.getAttribute('stroke-dashoffset'))/Number(ring.getAttribute('stroke-dasharray')),stroke:Number(ring.getAttribute('stroke-width')),waveOpacity:Number(wave.getAttribute('opacity')),clusterTransform:label.style.transform,bubbleTransform:body.style.transform});
      }
      marker.remove();await Promise.resolve();
    }
  }finally{
    if(clock)Object.defineProperty(performance,'now',clock);else Reflect.deleteProperty(performance,'now');
    window.requestAnimationFrame=request;window.cancelAnimationFrame=cancel;frame.remove();
  }
  return result;
};
declare global { interface Window { reactionLayoutUpdate(theme: ManagementThemeId, textSize: ManagementTextSizeId): void; reactionRangePreview(generation?: number): void; reactionDesktopState(state: 'stopped' | 'showing' | 'confirmation' | 'retry' | 'target' | 'scene' | 'preparing' | 'waiting'): void; reactionPublicationState(state:ReactionManagementSnapshot['publication']['status'],message?:string):void; reactionMarkerComparison(): Promise<Array<{ width: number; font: number; dot: number; label: number; canvas: number }>>; reactionFinishPreviewSave(error?: string): void; reactionFinishSizeSave(error?: string): void; reactionLastTestGroup?: ReactionSizeGroup; reactionActions:string[] } }
window.reactionActions=[];
window.reactionMarkerComparison=async()=>{
  const result=[];
  for(const [width,canvas,listener] of [[640,1920,true],[960,1920,false],[320,1920,true],[640,1460,false]] as const){
    const frame=document.createElement('iframe');frame.style.width=`${width}px`;frame.style.height='360px';frame.style.border='0';
    const ready=new Promise<void>(resolve=>{frame.onload=()=>resolve();});frame.srcdoc=`<style>*{box-sizing:border-box}${pointStyle}${listener?listenerStyle:overlayStyle}</style><div class="${listener?'local-markers':'reaction-markers'}"></div>`;document.body.append(frame);await ready;
    const layer=frame.contentDocument!.querySelector<HTMLDivElement>('div')!;placeMarker(layer,.5,.5,canvas,{duration:0,variant:'marker-preview'});
    for(const node of layer.querySelectorAll('.point-dot,.point-label'))(node as HTMLElement).style.animation='none';
    const dot=layer.querySelector<HTMLElement>('.point-dot')!,label=layer.querySelector<HTMLElement>('.point-label')!;
    result.push({width:layer.getBoundingClientRect().width,canvas,font:parseFloat(frame.contentWindow!.getComputedStyle(label).fontSize),dot:dot.getBoundingClientRect().width,label:label.getBoundingClientRect().width});frame.remove();
  }return result;
};
const data: ReactionManagementSnapshot={instance:'fixture',revision:1,available:true,error:null,settings:defaultReactionSettings(),windows:[],selectedId:'',frame:null,generation:0,publication:{status:'off',url:null,message:''},desktop:{enabled:false,showing:false,message:''}};
declare global { interface Window { reactionLoadDisplayTargets(): void; verifyCaptureChoice(): Promise<void> } }
window.reactionLoadDisplayTargets = () => {
  const monitor = {
    id:'display:portrait', title:'portrait', processName:'@display', className:'@display', pid:0,
    displayName:String.raw`\\.\DISPLAY6`, x:1920, y:0, width:1200, height:1920, minimized:false,
  };
  data.windows = [
    { id:'notes', title:'作業中のドキュメント'.repeat(40), processName:'Notepad.exe', className:'Notepad', pid:42,
      x:0, y:0, width:900, height:600, minimized:false },
    { ...monitor, id:'display:landscape', title:'landscape', displayName:String.raw`\\.\DISPLAY1`, x:0, width:1920, height:1080 },
    monitor,
  ];
  data.settings.target = {title:monitor.title,processName:monitor.processName,className:monitor.className};
  data.selectedId = monitor.id;
  data.desktop = {enabled:true, showing:true, message:''};
  data.revision++;
};
let finishPreviewSave: ((error: string) => void) | null = null;
let finishSizeSave: ((error: string) => void) | null = null;
window.reactionFinishSizeSave = (error = '') => {
  if (!finishSizeSave) throw new Error('大きさの保存が始まっていません。');
  finishSizeSave(error);
  finishSizeSave = null;
};
window.reactionFinishPreviewSave = (error = '') => {
  if (!finishPreviewSave) throw new Error('映像設定の保存が始まっていません。');
  finishPreviewSave(error);
  finishPreviewSave = null;
};
declare global { interface Window { reactionShowRangeGuide(): void } }
window.reactionShowRangeGuide = () => {
  const monitor = {title:'QA',processName:'@display',className:'@display'};
  data.settings = {...defaultReactionSettings(),target:monitor,region:{x:.1,y:.3,width:.5,height:.6}};
  data.windows = [{...monitor,id:'display:QA',pid:0,x:0,y:0,width:1920,height:1080,minimized:false}];
  data.selectedId = 'display:QA';
  data.captureChoices = {sceneKey:'guide',options:[{key:'guide',label:'OBS',targetId:data.selectedId,
    region:{x:.2,y:.2,width:.6,height:.6},captureRegion:{x:.1,y:.1,width:.8,height:.8}}]};
  window.reactionRangePreview();
};
window.reactionRangePreview=(generation)=>{
  if (generation !== undefined) data.generation=generation;
  data.revision++;
  data.frame={id:generation === undefined ? 'preview' : `preview-fixed-${generation}`,capturedAt:Date.now(),validForMs:12000,
    width:640,height:360,canvasWidth:1920,canvasHeight:1080,generation:data.generation,url:'/frame.jpg'};
};
window.reactionDesktopState=state=>{
  data.revision++;
  data.desktop=state==='confirmation'
    ? {enabled:false,showing:false,resume:'confirmation',message:'設定は保存されています。映像の対応範囲が変わりました。赤枠を確認してPC表示を再開してください。'.repeat(4)}
    : state==='retry' ? {enabled:false,showing:false,resume:'retry',message:'保存した赤枠でPC表示の準備を再試行できます。'}
    : state==='target' ? {enabled:false,showing:false,resume:'target',message:'表示先を選び直してください。'}
    : state==='scene' ? {enabled:false,showing:false,resume:'scene',message:'このシーンではPC表示を一時停止しています。次のシーンで範囲を再判定します。'}
    : state==='preparing' || state==='waiting' ? {enabled:false,showing:false,preparing:true,message:state==='waiting'?'OBS接続待ちです。接続後に対象と範囲を確認してPC表示を開始します。':'表示先とOBSの範囲を確認してPC表示を準備しています。'.repeat(6)}
    : {enabled:state==='showing',showing:state==='showing',message:''};
};
window.reactionPublicationState=(status,message='')=>{
  data.revision++;
  data.publication={status,url:status==='online'||status==='reconnecting'?'https://aaaaaaaaaaaaaaaaaaaaaaaaaa.srv.us/':null,message};
};
const request=async(action?:string,body?:unknown)=>{
  if(action)window.reactionActions.push(action);
  if(action==='publish'){data.publication={status:'online',url:'https://aaaaaaaaaaaaaaaaaaaaaaaaaa.srv.us/',message:''};data.revision++;}
  if(action==='settings'){
    if(!validReactionSettings(body))throw new Error('設定が不正です。');
    data.settings=structuredClone(body);
    data.revision++;
  }
  if (action === 'capture-choice') {
    const choice = data.captureChoices?.options.find(option => option.key === (body as {key:string}).key);
    if (!choice?.region || !data.captureChoices) throw new Error('No capture choice');
    data.settings.capturePreferences = [{ sceneKey:data.captureChoices.sceneKey, key:choice.key, monitor:'portrait', label:choice.label }];
    data.settings.region = choice.region;
    data.revision++;
  }
  if (action === 'preview-settings') {
    if (!validReactionPreviewSettings(body)) throw new Error('映像設定が不正です。');
    const failure = await new Promise<string>(resolve => { finishPreviewSave = resolve; });
    if (failure) throw new Error(failure);
    data.settings.preview = structuredClone(body);
    data.revision++;
  }
  if (action === 'size-settings') {
    if (!validReactionSizePercent(body)) throw new Error('大きさが不正です。');
    const failure = await new Promise<string>(resolve => { finishSizeSave = resolve; });
    if (failure) throw new Error(failure);
    data.settings.sizePercent = structuredClone(body);
    data.revision++;
  }
  if (action === 'test') window.reactionLastTestGroup = (body as { group: ReactionSizeGroup }).group;
  if(action==='start')throw new Error('失敗した場合にも操作位置を維持するための十分に長いエラーメッセージです。'.repeat(5));
  if(action==='stop')window.reactionDesktopState('stopped');
  const snapshot=structuredClone(data);
  if(snapshot.frame?.id === 'preview') {
    const capturedAt=Date.now();
    snapshot.frame={...snapshot.frame,id:`preview-${Math.floor(capturedAt/500)}`,capturedAt};
  }
  return snapshot;
};
const root=createRoot(document.getElementById('root')!);
const image=async()=>new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#29434e"/></svg>'],{type:'image/svg+xml'});
function ListenerReactionsHarness({theme,textSize}:{theme:ManagementThemeId;textSize:ManagementTextSizeId}) {
  const [operationNotice,setOperationNotice]=useState<{message:string;tone:'success'|'error'}|null>(null);
  useSuccessNoticeExpiry(operationNotice,setOperationNotice);
  return <ManagementShell theme={theme} textSize={textSize} home={null} connected pcStatus={null} windows={null} warnings={[]} activities={[]} operationNotice={operationNotice??undefined}><ListenerReactionsPanel request={request} image={image} onNotice={(message,tone='success')=>setOperationNotice({message,tone})} onRegisterSource={()=>undefined}/></ManagementShell>;
}
window.reactionLayoutUpdate=(theme,textSize)=>flushSync(()=>root.render(<ListenerReactionsHarness theme={theme} textSize={textSize}/>));
window.reactionLayoutUpdate('ocean','medium');
window.verifyCaptureChoice = async () => {
  const wait = async (check: () => boolean) => {
    const end = performance.now() + 5000;
    while (!check()) {
      if (performance.now() > end) throw new Error('Capture choice did not update');
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  };
  if (!document.querySelector('.reaction-desktop')) {
    document.querySelector<HTMLButtonElement>('[data-page=settings]')!.click();
    await wait(() => !!document.querySelector('#settings-listenerReactions'));
    document.querySelector<HTMLButtonElement>('#settings-listenerReactions')!.click();
  }
  window.reactionDesktopState('showing');
  window.reactionRangePreview();
  data.desktop.operationToken = 'operation';
  data.settings.capturePreferences = [];
  data.captureChoices = { sceneKey:'test', suggested:'5', options:[
    { key:'5', label:'画面キャプチャ 5', targetId:data.selectedId, region:{ x:0, y:0, width:.625, height:1 } },
    { key:'2', pathKey:'game-path', label:'ゲームキャプチャ → 配信ゲーム', targetId:data.selectedId, region:{ x:.125, y:0, width:.75, height:.5 } },
  ] };
  await wait(() => document.querySelector<HTMLSelectElement>('#reaction-capture-choice')?.value === '5' && !!document.querySelector('.reaction-range-preview img'));
  const select = document.querySelector<HTMLSelectElement>('#reaction-capture-choice')!;
  select.value = '2'; select.dispatchEvent(new Event('change', { bubbles:true }));
  await wait(() => document.querySelector<HTMLElement>('.reaction-range-border')?.style.width === '75%');
  const button = [...document.querySelectorAll<HTMLButtonElement>('.reaction-desktop button')].find(b => b.textContent === 'このシーンの基準にする')!;
  if (select.getBoundingClientRect().right > innerWidth + 1 || button.getBoundingClientRect().right > innerWidth + 1) throw new Error('Capture choice overflow');
  button.click();
  await wait(() => data.settings.capturePreferences?.[0]?.key === '2' && !!document.querySelector('.toast-message'));
};
if (location.hash === '#capture-choice') {
  void window.verifyCaptureChoice().then(() => { document.body.dataset.captureChoice = 'passed'; })
    .catch(error => { document.body.dataset.captureChoice = String(error); });
}

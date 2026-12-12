import assert from 'node:assert/strict';
import { app, BrowserWindow } from 'electron';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
app.disableHardwareAcceleration();app.setPath('userData',join(process.argv[3],'profile'));
app.whenReady().then(async()=>{
  const window=new BrowserWindow({show:false,width:1200,height:820,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,spellcheck:false}});
  const evaluate=code=>window.webContents.executeJavaScript(code,true);
  const frames=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const desktopState=state=>evaluate(`new Promise((resolve,reject)=>{
      window.reactionDesktopState(${JSON.stringify(state)});
      const deadline=performance.now()+3000;
      const check=()=>{if(document.querySelector('.reaction-resume-panel').dataset.state===${JSON.stringify(state==='target'?'confirmation':state==='scene'?'paused':state==='waiting'?'preparing':state)})resolve();else if(performance.now()>deadline)reject(new Error('desktop state timeout'));else requestAnimationFrame(check);};
      check();
    })`);
  try{
    await window.loadURL(pathToFileURL(process.argv[2]).href);
    await evaluate("document.querySelector('[data-page=settings]').click()");await frames();
    await evaluate("document.getElementById('settings-listenerReactions').click()");await frames();
    for(const theme of ['ocean','pearl']) for(const text of ['medium','large']) for(const [width,height] of [[320,760],[420,760],[480,760],[560,760],[760,560],[1200,820]]){
      await evaluate(`window.reactionLayoutUpdate(${JSON.stringify(theme)},${JSON.stringify(text)})`);window.setContentSize(width,height);await frames();
      assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false,`page overflow ${width}`);
      const overflowing=await evaluate(`(() => {
        const panel=document.querySelector('.reaction-settings');
        if(panel.scrollWidth<=panel.clientWidth+1)return [];
        const right=panel.getBoundingClientRect().right;
        return ['panel',...Array.from(panel.querySelectorAll('*')).filter(node=>node.getBoundingClientRect().right>right+1).map(node=>node.className||node.tagName)];
      })()`);
      assert.deepEqual(overflowing,[],`panel overflow ${width} ${theme} ${text}`);
      const layout=await evaluate(`(()=>{const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width};};return{pc:rect('.reaction-desktop'),size:rect('.reaction-sizes'),obs:rect('.obs-settings-registration'),publication:rect('.reaction-publication')};})()`);
      if(width===1200){assert.ok(layout.pc.right<layout.size.x,'PC and size settings use separate columns');assert.ok(Math.abs(layout.pc.y-layout.size.y)<1,'PC and size settings start together');}
      else{assert.ok(layout.pc.y>=layout.publication.bottom,'PC follows publication');assert.ok(layout.size.y>=layout.pc.bottom,'sizes follow PC on narrow screens');}
      assert.ok(layout.obs.y>=Math.max(layout.size.bottom,layout.pc.bottom),'OBS stays below both settings columns');
      assert.ok(Math.abs(layout.obs.x-layout.publication.x)<1 && Math.abs(layout.obs.right-layout.publication.right)<1,'OBS uses the full editor width');
    }
    await evaluate("window.reactionLayoutUpdate('ocean','medium')");await frames();
    const geometry="[...document.querySelectorAll('.reaction-settings button,.reaction-settings input,.reaction-settings select')].filter(n=>n.getClientRects().length>0).map(n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})";
    await evaluate("window.publishButton=document.querySelector('.reaction-publication-action');window.publishButton.focus()");await frames();
    await evaluate("document.querySelector('.reaction-publication details').open=true");await frames();
    const before=await evaluate(geometry);await evaluate('window.publishButton.click()');await frames();await frames();
    assert.deepEqual(await evaluate(geometry),before,'publication feedback moves controls');
    assert.equal(await evaluate("document.activeElement===window.publishButton"),true,'focus retained');
    assert.equal(await evaluate("document.querySelector('.toast-message')?.textContent"),'操作を反映しました。','publication reaches common toast');
    assert.equal(await evaluate("document.querySelector('.reaction-url-slot a').textContent"),'https://aaaaaaaaaaaaaaaaaaaaaaaaaa.srv.us/','share link is available without opening QR');
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.reaction-range-border')).borderTopColor"),'rgb(255, 77, 79)');
    for(const width of [320,1200]){
      window.setContentSize(width,820);await frames();
      const before=await evaluate(geometry);
      for(const [status,message] of [['starting','公開を開始しています。'],['reconnecting','公開リンクへ再接続しています。'.repeat(15)],['stopping','公開を停止しています。'],['error','公開できませんでした。設定を確認して再試行してください。'.repeat(15)],['online','']]){
        await evaluate(`window.reactionPublicationState(${JSON.stringify(status)},${JSON.stringify(message)})`);
        await evaluate(`new Promise((resolve,reject)=>{const deadline=performance.now()+3000;const check=()=>document.querySelector('.reaction-public-status').textContent===${JSON.stringify(status==='online'?'公開中':message)}?resolve():performance.now()>deadline?reject(new Error('publication status timeout')):requestAnimationFrame(check);check();})`);await frames();
        assert.deepEqual(await evaluate(geometry),before,'public phase '+status+' preserves controls at '+width);
        assert.equal(await evaluate("document.querySelector('.reaction-publication-action')===window.publishButton"),true,'public action keeps DOM identity');
        assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false,'publication fits narrow screen');
      }
    }
    const markers=await evaluate('window.reactionMarkerComparison()');
    const actualFrames=await evaluate('window.reactionMarkerFrames()');
    const approvedFrames=JSON.parse(await readFile(new URL('./reaction-point-sample-reference.json',import.meta.url),'utf8'));
    assert.equal(actualFrames.length,approvedFrames.length);
    for(let i=0;i<approvedFrames.length;i++){
      const actual=actualFrames[i],expected=approvedFrames[i];
      for(const key of ['fade','radius','progress','stroke','waveOpacity'])assert.ok(Math.abs(actual[key]-expected[key])<.000001,`approved sample ${expected.intent} ${expected.age}ms ${key}`);
      assert.equal(actual.clusterTransform,expected.clusterTransform,'approved label entrance');assert.equal(actual.bubbleTransform,expected.bubbleTransform,'approved label bounce');
    }
    for(const marker of markers){assert.ok(Math.abs(marker.font/marker.width-(14*1920/736)/marker.canvas)<.0002,'marker font ratio');assert.ok(Math.abs(marker.dot/marker.width-(50*1920/736)/marker.canvas)<.0002,'marker dot ratio');assert.ok(Math.abs(marker.label/marker.font-markers[0].label/markers[0].font)<.02,'listener/OBS/desktop label ratio');}
    await evaluate('window.reactionRangePreview()');
    await evaluate(`new Promise((resolve,reject)=>{const deadline=performance.now()+5000;const check=()=>{if(document.querySelector('.reaction-range-preview img'))resolve();else if(performance.now()>deadline)reject(new Error('preview image timeout'));else requestAnimationFrame(check);};check();})`);
    await desktopState('showing');
    const restarted = await evaluate(`(async()=>{
      const image=()=>document.querySelector('.reaction-range-preview img');
      const nativeDecode=HTMLImageElement.prototype.decode;
      let release;
      HTMLImageElement.prototype.decode=function(){
        if (!release) return new Promise(resolve=>{release=resolve;});
        return nativeDecode.call(this);
      };
      const waitFor=async (condition,message)=>{
        const deadline=performance.now()+2500;
        while(!condition()){if(performance.now()>deadline)throw new Error(message);await new Promise(r=>requestAnimationFrame(r));}
      };
      try {
        await waitFor(()=>release,'old decode did not start');
        const oldUrl=image()?.src;
        window.reactionRangePreview(1);
        [...document.querySelectorAll('button')].find(n=>n.textContent==='PC表示を停止').click();
        await waitFor(()=>image()?.complete&&image().naturalWidth===640&&image().src!==oldUrl,'new preview waited for the obsolete decode');
        const replacement=image().src;
        release();
        await new Promise(r=>requestAnimationFrame(r));
        return image()?.src===replacement;
      } finally { release?.(); HTMLImageElement.prototype.decode=nativeDecode; }
    })()`);
    assert.equal(restarted,true,'old decode never replaces the new preview');
    await evaluate('window.reactionRangePreview()');
    for(const width of [320,1200]){
      window.setContentSize(width,820);await frames();
      await evaluate("document.querySelector('.reaction-range-preview').scrollIntoView({block:'center'})");await frames();
      const rect=await evaluate("(()=>{const r=document.querySelector('.reaction-range-preview').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()");
      const start={x:Math.round(rect.x+rect.width*.2),y:Math.round(rect.y+rect.height*.2)},end={x:Math.round(rect.x+rect.width*.7),y:Math.round(rect.y+rect.height*.8)};
      window.webContents.sendInputEvent({type:'mouseMove',...start});window.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...start});window.webContents.sendInputEvent({type:'mouseMove',...end});await frames();
      const border=await evaluate("(()=>{const r=document.querySelector('.reaction-range-border').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()");
      assert.ok(Math.abs(border.x-start.x)<2&&Math.abs(border.y-start.y)<2,'red preview follows the pressed pointer');
      assert.ok(Math.abs(border.width-(end.x-start.x))<2&&Math.abs(border.height-(end.y-start.y))<2,'red preview has the dragged size before release');
      if(process.argv[4]){await mkdir(process.argv[4],{recursive:true});await writeFile(join(process.argv[4],`drag-${width}.png`),(await window.webContents.capturePage()).toPNG());}
      window.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...end});await frames();
    }
    for(const width of [320,1200]){
      window.setContentSize(width,820);await frames();
      await evaluate('new Promise(resolve=>setTimeout(resolve,650))');
      await evaluate('window.reactionActions=[]');
      await evaluate("document.querySelector('button[aria-controls=reaction-preview-tools]').click(); document.querySelector('.reaction-preview-viewport').scrollIntoView({block:'center'})");await frames();
      const preview=await evaluate(`(() => {
        const viewport=document.querySelector('.reaction-preview-viewport'), image=viewport.firstElementChild;
        const bounds=viewport.getBoundingClientRect();
        return { x:Math.round(bounds.left+60), y:Math.round(bounds.top+60), width:image.offsetWidth, visible:viewport.clientWidth, scroll:viewport.scrollLeft };
      })()`);
      assert.ok(preview.width >= preview.visible * 1.45,'preview zoom increases the image width');
      assert.ok(await evaluate("(()=>{const r=document.querySelector('.reaction-range-preview').getBoundingClientRect();return Math.abs(r.width/r.height-16/9)<.02;})()"),'zoom preserves the source image aspect ratio');
      assert.ok(await evaluate("(()=>{const panel=document.querySelector('.reaction-desktop').getBoundingClientRect(),workspace=document.querySelector('.reaction-workspace').getBoundingClientRect();return Math.abs(panel.width-workspace.width)<2;})()"),'expanded PC preview uses the full workspace width');
      const border=await evaluate("document.querySelector('.reaction-range-border').getAttribute('style')");
      await evaluate("document.querySelector('#reaction-preview-tools button').click()");
      window.webContents.sendInputEvent({type:'mouseMove',x:preview.x,y:preview.y});
      window.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:preview.x,y:preview.y});
      window.webContents.sendInputEvent({type:'mouseMove',x:preview.x-30,y:preview.y});
      window.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:preview.x-30,y:preview.y});await frames();
      assert.ok(await evaluate("document.querySelector('.reaction-preview-viewport').scrollLeft") > preview.scroll,'pan moves the image');
      assert.equal(await evaluate("document.querySelector('.reaction-range-border').getAttribute('style')"),border,'pan preserves the range');
      assert.equal(await evaluate("document.querySelector('.reaction-settings').scrollWidth>document.querySelector('.reaction-settings').clientWidth+1"),false,'zoom does not overflow the panel');
      if(process.argv[4])await writeFile(join(process.argv[4],`zoom-${width}.png`),(await window.webContents.capturePage()).toPNG());
      await evaluate("document.querySelector('button[aria-controls=reaction-preview-tools]').click()");await frames();
      assert.deepEqual(await evaluate('window.reactionActions'),[],'zoom and pan never pause PC display or save settings');
    }
    for(const width of [320,1200]){
      window.setContentSize(width,820);await frames();
      await desktopState('stopped');
      await evaluate("document.querySelector('.reaction-resume-panel').scrollIntoView({block:'center'});document.querySelector('.reaction-resume-panel button').focus()");await frames();
      const before=await evaluate(geometry),scroll=await evaluate('document.scrollingElement.scrollTop');
      const markStyle=()=>evaluate("(()=>{const style=getComputedStyle(document.querySelector('.reaction-state-mark'));return [style.backgroundColor,style.borderRadius];})()");
      const idle=await markStyle();
      assert.equal(idle[1],'2px');
      await desktopState('showing');await frames();
      const showing=await markStyle();
      assert.notEqual(showing[0],idle[0]);
      assert.equal(showing[1],'50%');
      assert.deepEqual(await evaluate(geometry),before,'showing must not move controls');
      await desktopState('scene');await frames();
      assert.deepEqual(await evaluate(geometry),before,'scene waiting must not move controls');
      assert.equal(await evaluate('document.scrollingElement.scrollTop'),scroll,'scene waiting keeps scrolling');
      assert.equal(await evaluate("document.activeElement===document.querySelector('.reaction-resume-panel button')"),true,'scene waiting keeps focus');
      await desktopState('target');await frames();
      assert.deepEqual(await evaluate(geometry),before,'window selection keeps controls in place');
      assert.equal(await evaluate('document.scrollingElement.scrollTop'),scroll,'window selection keeps scrolling');
      assert.equal(await evaluate("document.activeElement?.matches('select[aria-label=表示先を選び直す]')"),true,'focus moves to window selection');
      await desktopState('stopped');await frames();
      await desktopState('confirmation');await frames();
      assert.deepEqual(await evaluate(geometry),before,'confirmation must not move controls');assert.equal(await evaluate('document.scrollingElement.scrollTop'),scroll,'confirmation keeps scrolling');
      assert.equal(await evaluate("document.activeElement===document.querySelector('.reaction-resume-panel button')"),true,'confirmation keeps focus');
      for(const state of ['preparing','retry','waiting']){await desktopState(state);await frames();assert.deepEqual(await evaluate(geometry),before,state+' keeps controls');assert.equal(await evaluate('document.scrollingElement.scrollTop'),scroll,state+' keeps scrolling');assert.equal(await evaluate("document.activeElement===document.querySelector('.reaction-resume-panel button')"),true,state+' keeps focus');}
      assert.ok(await evaluate("(()=>{const slot=document.querySelector('.reaction-resume-reason');return slot.scrollHeight<=slot.clientHeight+1;})()"),'known OBS-wait guidance fits its reserved slot');
      assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false,'confirmation fits narrow screen');
      if(process.argv[4])await writeFile(join(process.argv[4],`resume-${width}.png`),(await window.webContents.capturePage()).toPNG());
    }
    const previewStatus = '#reaction-preview-save-status';
    const waitForPreviewStatus = text => evaluate(`new Promise((resolve,reject)=>{
      const deadline=performance.now()+5000;
      const check=()=>{const current=document.querySelector('${previewStatus}').textContent;if(${JSON.stringify(text)}===''?current==='':current.includes(${JSON.stringify(text)}))resolve();
        else if(performance.now()>deadline)reject(new Error('preview status timeout'));else requestAnimationFrame(check);};
      check();
    })`);
    const selectPreview = mode => evaluate(`(() => {
      const select=document.querySelector('.reaction-publication select');
      select.value=${JSON.stringify(mode)};
      select.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    const inputPreview = value => evaluate(`(() => {
      const input=document.querySelector('.reaction-publication input[inputmode=url]');
      const setValue=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      input.focus();
      setValue.call(input,${JSON.stringify(value)});
      input.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await selectPreview('youtube');
    await inputPreview('invalid');
    await waitForPreviewStatus('配信URL・LIVE ID・@ハンドルを入力してください');
    for (const width of [320,1200]) {
      window.setContentSize(width,820);
      await evaluate("window.reactionLayoutUpdate('pearl','large')");await frames();
      assert.ok(await evaluate("(()=>{const slot=document.querySelector('#reaction-preview-save-status');return slot.scrollHeight<=slot.clientHeight+1;})()"),'known preview validation fits its reserved slot');
      const before = await evaluate(geometry);
      await inputPreview('https://www.youtube.com/live/abcdefghijk');
      await waitForPreviewStatus('保存中です');
      assert.deepEqual(await evaluate(geometry),before,'preview save progress must not move controls');
      await evaluate("window.reactionFinishPreviewSave('映像設定の保存に失敗しました。'.repeat(12))");
      await waitForPreviewStatus('保存に失敗しました');
      assert.deepEqual(await evaluate(geometry),before,'preview save error must not move controls');
      assert.equal(await evaluate("document.activeElement===document.querySelector('.reaction-publication input[inputmode=url]')"),true,'preview save retains focus');
      assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false,'preview setting fits narrow screen');
      await inputPreview('invalid');
      await waitForPreviewStatus('配信URL・LIVE ID・@ハンドルを入力してください');
    }
    for (const width of [320,1200]) {
      window.setContentSize(width,820);await frames();
      for (const value of ['https://www.youtube.com/live/abcdefghijk','']) {
        await inputPreview(value);await waitForPreviewStatus('保存中です');await frames();
        const before=await evaluate(geometry),scroll=await evaluate('document.scrollingElement.scrollTop');
        await evaluate('window.reactionFinishPreviewSave()');await waitForPreviewStatus('');await frames();
        assert.deepEqual(await evaluate(geometry),before,'saved publication notice preserves controls');
        assert.equal(await evaluate('document.scrollingElement.scrollTop'),scroll,'saved publication notice preserves scrolling');
        assert.equal(await evaluate("document.activeElement===document.querySelector('.reaction-publication input[inputmode=url]')"),true,'saved publication notice preserves focus');
        assert.ok(await evaluate("(()=>{const slot=document.querySelector('.reaction-public-notice');return slot.scrollHeight<=slot.clientHeight+1;})()"),'publication notice fits its reserved slot');
      }
    }
    const sizeStatus = '#reaction-size-save-status';
    const waitForSizeStatus = text => evaluate(`new Promise((resolve,reject)=>{
      const deadline=performance.now()+5000;
      const check=()=>{if(document.querySelector('${sizeStatus}').textContent===${JSON.stringify(text)})resolve();
        else if(performance.now()>deadline)reject(new Error('size status timeout: '+document.querySelector('${sizeStatus}').textContent));else requestAnimationFrame(check);};
      check();
    })`);
    const inputSize = value => evaluate(`(() => {
      const input=document.querySelector('#reaction-size-point');
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});
      input.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    for (const [width,zoom] of [[320,1],[760,1.5],[1200,1]]) {
      window.webContents.setZoomFactor(zoom);window.setContentSize(width,820);
      await evaluate("window.reactionLayoutUpdate('pearl','large');document.querySelector('.reaction-sizes').scrollIntoView({block:'start'})");await frames();
      await inputSize('');
      await waitForSizeStatus('大きさは25〜200%の整数で入力してください。');
      assert.ok(await evaluate("(()=>{const slot=document.querySelector('#reaction-size-save-status');return slot.scrollHeight<=slot.clientHeight+1;})()"),'known size validation fits its reserved slot');
      const before = await evaluate(geometry),scroll=await evaluate('document.scrollingElement.scrollTop');
      const controls = await evaluate(`(() => {
        const slider=document.querySelector('.reaction-size-row input[type=range]').getBoundingClientRect(),number=document.querySelector('#reaction-size-point').getBoundingClientRect();
        const selector=document.querySelector('.reaction-test-controls select').getBoundingClientRect(),button=document.querySelector('.reaction-test-controls button').getBoundingClientRect();
        return {slider:[slider.left,slider.right,slider.top,slider.bottom],number:[number.left,number.right,number.top,number.bottom],selector:[selector.left,selector.right,selector.top,selector.bottom],button:[button.left,button.right,button.top,button.bottom]};
      })()`);
      assert.ok(controls.slider[1]<=controls.number[0]||controls.slider[3]<=controls.number[2]||controls.number[3]<=controls.slider[2],'size slider and number do not overlap');
      assert.ok(controls.selector[1]<=controls.button[0]||controls.selector[3]<=controls.button[2],'PC test selector and button do not overlap');
      await inputSize('200');await waitForSizeStatus('保存中です…');
      assert.deepEqual(await evaluate(geometry),before,'size save progress must not move controls');
      const failure='大きさの保存に失敗しました。'.repeat(12);
      await evaluate(`window.reactionFinishSizeSave(${JSON.stringify(failure)})`);await waitForSizeStatus(failure);
      assert.deepEqual(await evaluate(geometry),before,'size save error must not move controls');
      assert.equal(await evaluate('document.scrollingElement.scrollTop'),scroll,'size save retains scroll');
      assert.equal(await evaluate("document.activeElement===document.querySelector('#reaction-size-point')"),true,'size save retains focus');
      assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false,'size controls fit viewport');
      await evaluate("[...document.querySelectorAll('.reaction-sizes button')].find(n=>n.textContent==='大きさを再保存').click()");await waitForSizeStatus('保存中です…');
      await evaluate('window.reactionFinishSizeSave()');await waitForSizeStatus('');
      assert.deepEqual(await evaluate(geometry),before,'size save success must not move controls');
      assert.equal(await evaluate("document.querySelector('#reaction-size-point').value"),'200','size save keeps saved value');
    }
    window.webContents.setZoomFactor(1);
    if(process.argv[4]){await mkdir(process.argv[4],{recursive:true});await writeFile(join(process.argv[4],'management.png'),(await window.webContents.capturePage()).toPNG());}
    await evaluate(`new Promise((resolve,reject) => {
      window.reactionLoadDisplayTargets();
      const deadline = performance.now() + 5000;
      function check() {
        if (document.querySelector('.reaction-target-select')?.value === 'display:portrait') resolve();
        else if (performance.now() > deadline) reject(new Error('Selected portrait monitor did not appear'));
        else requestAnimationFrame(check);
      }
      check();
    })`);
    await evaluate('window.reactionActions = []');
    const key = async (keyCode, modifiers = []) => {
      window.webContents.sendInputEvent({type:'keyDown',keyCode,modifiers});
      window.webContents.sendInputEvent({type:'keyUp',keyCode,modifiers});
      await frames();
    };
    for (const [width,theme,text] of [[320,'pearl','large'],[1200,'ocean','medium']]) {
      window.setContentSize(width,820);
      await evaluate(`window.reactionLayoutUpdate(${JSON.stringify(theme)},${JSON.stringify(text)})`); await frames();
      const geometryOfPreview = "document.querySelector('.reaction-range-preview').getBoundingClientRect().top";
      await evaluate(`(() => {
        const select = document.querySelector('.reaction-target-select');
        select.scrollIntoView({block:'center'});
        select.focus({preventScroll:true});
      })()`);
      const closed = await evaluate(`(() => {
        const select = document.querySelector('.reaction-target-select');
        const original = select.value;
        select.value = 'notes';
        const content = select.querySelector('selectedcontent');
        const box = content.getBoundingClientRect();
        const right = select.getBoundingClientRect().right;
        const clipped = content.scrollWidth > content.clientWidth && getComputedStyle(content).textOverflow === 'ellipsis';
        const icon = getComputedStyle(select,'::picker-icon');
        const arrowWidth = parseFloat(icon.width);
        const hasArrowSpace = Number.isFinite(arrowWidth) && arrowWidth > 0 && right - box.right >= arrowWidth;
        const fieldFits = select.scrollWidth <= select.clientWidth + 1;
        const textMatches = getComputedStyle(content).color === getComputedStyle(select).color;
        select.value = original;
        return {clipped,hasArrowSpace,fieldFits,textMatches,right,textRight:box.right,arrowWidth};
      })()`);
      assert.ok(closed.clipped && closed.hasArrowSpace && closed.fieldFits,`closed long title leaves the arrow visible at width ${width}: ${JSON.stringify(closed)}`);
      assert.ok(closed.textMatches,`closed title uses the select's text color in theme ${theme}`);
      const previewTop = await evaluate(geometryOfPreview);
      await key('Down',['alt']);
      const picker = await evaluate(`(() => {
        const select = document.querySelector('.reaction-target-select');
        const bounds = select.getBoundingClientRect();
        const rows = [...select.options].map(option => {
          const rect = option.getBoundingClientRect();
          return {left:rect.left, right:rect.right, width:rect.width};
        });
        const longWindow = select.querySelector('option[value=notes]');
        const walker = document.createTreeWalker(longWindow, NodeFilter.SHOW_TEXT);
        const lines = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          const trimmed = node.textContent.trimStart();
          if (!trimmed) continue;
          const start = node.textContent.length - trimmed.length;
          const range = document.createRange();
          range.setStart(node,start);
          range.setEnd(node,start+1);
          const glyph = range.getBoundingClientRect();
          if (glyph.width) lines.push(glyph.top);
        }
        return {open:select.matches(':open'),left:bounds.left,right:bounds.right,rows,lines,
          optionOverflow:longWindow.scrollWidth - longWindow.clientWidth};
      })()`);
      assert.equal(picker.open,true,`keyboard opens the target picker at width ${width}`);
      assert.ok(picker.rows.every(row => row.width > 0 && row.left >= picker.left-1 && row.right <= picker.right+1),`all options fit the target field at width ${width}`);
      assert.ok(picker.optionOverflow <= 1,`long window title stays inside the option at width ${width}`);
      assert.ok(picker.lines.length >= 2 && Math.max(...picker.lines)-Math.min(...picker.lines)>8,`app name and window title occupy separate lines at width ${width}`);
      if (process.argv[4]) await writeFile(join(process.argv[4],`target-picker-${width}.png`),(await window.webContents.capturePage()).toPNG());
      await key('Up');
      await key('Escape');
      const after = await evaluate(`(() => {
        const select = document.querySelector('.reaction-target-select');
        return {open:select.matches(':open'), value:select.value, focused:document.activeElement===select};
      })()`);
      assert.deepEqual(after,{open:false,value:'display:portrait',focused:true},'Escape keeps the target and returns focus');
      assert.ok(Math.abs(await evaluate(geometryOfPreview) - previewTop) < 1,'browsing candidates keeps preview position');
      assert.deepEqual(await evaluate('window.reactionActions'),[],'browsing candidates never pauses PC display or saves');
    }
    for (const width of [320,1200]) {
      window.setContentSize(width,820); await frames();
      await evaluate('window.verifyCaptureChoice()');
      if (process.argv[4]) {
        await evaluate("document.querySelector('#reaction-capture-choice').scrollIntoView({block:'center'})");
        await frames();
        await writeFile(join(process.argv[4],`capture-choice-${width}.png`),(await window.webContents.capturePage()).toPNG());
      }
    }
    await evaluate('window.reactionShowRangeGuide()');
    for (const width of [320,1200]) {
      window.setContentSize(width,820); await frames();
      await evaluate(`new Promise((resolve,reject)=>{
        const end=performance.now()+4000;
        function check(){
          const guide=document.querySelector('.reaction-capture-guide'), red=document.querySelector('.reaction-range-border');
          if(guide && red.dataset.problemEdges==='left bottom') return resolve();
          if(performance.now()>end) return reject(new Error('missing capture guide'));
          requestAnimationFrame(check);
        } check();
      })`);
      const guide=await evaluate(`(()=>{
        const red=document.querySelector('.reaction-range-border'), guide=document.querySelector('.reaction-capture-guide');
        const r=guide.getBoundingClientRect(),image=guide.parentElement.querySelector('img').getBoundingClientRect();
        return {left:(r.left-image.left)/image.width,width:r.width/image.width,top:(r.top-image.top)/image.height,
          outline:getComputedStyle(guide).outlineStyle,bad:getComputedStyle(red).borderBottomStyle,good:getComputedStyle(red).borderRightStyle};
      })()`);
      assert.ok(Math.abs(guide.left-.2)<.01 && Math.abs(guide.top-.2)<.01 && Math.abs(guide.width-.6)<.01);
      assert.deepEqual([guide.outline,guide.bad,guide.good],['dashed','double','solid']);
    }
    console.log('PASS: reactions layouts and stable action feedback');window.destroy();app.exit(0);
  }catch(error){console.error(error);window.destroy();app.exit(1);}
});

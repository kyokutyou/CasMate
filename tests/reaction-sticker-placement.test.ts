import {expect,it} from 'vitest';
import {ReactionStickerPlacement,reactionStickerSize} from '../src/main/reactions/reaction-sticker-placement';
const area=(a:{x:number;y:number;width:number;height:number},b:typeof a)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
it.each([[1920,1080],[1080,1920],[3840,1080],[1000,1000],[8000,500]])('keeps the complete reaction inside safe bounds at %ix%i', (width,height)=>{
 const pool=new ReactionStickerPlacement();const positions=new Set<string>();
 for(let i=0;i<80;i++){
  const box=pool.choose('instance:'+i,i*200,4300,width,height);positions.add(`${box.x},${box.y}`);
  expect(box.x).toBeGreaterThanOrEqual(.03);expect(box.y).toBeGreaterThanOrEqual(.03);
  expect(box.x+box.width).toBeLessThanOrEqual(.9700001);expect(box.y+box.height).toBeLessThanOrEqual(.8500001);
  expect(box.width*width/(box.height*height)).toBeCloseTo(736/414,8);
 }
 expect(positions.size).toBeGreaterThan(40);
});
it.each([[1920,1080],[1080,1920],[3840,1080],[8000,500]])('scales the fitted baseline and caps it inside the safe area at %ix%i',(width,height)=>{
 const baseline=reactionStickerSize(width,height),small=reactionStickerSize(width,height,.25),large=reactionStickerSize(width,height,2);
 expect(baseline.width).toBe(Math.min(.38,.82*(736/414)/(width/height)));
 expect(small.width).toBeCloseTo(baseline.width*.25,12);expect(small.height).toBeCloseTo(baseline.height*.25,12);
 expect(large.width).toBeCloseTo(Math.min(baseline.width*2,.94,.82*(736/414)/(width/height)),12);
 for(const scale of [.25,1,2]){
  const pool=new ReactionStickerPlacement();
  for(let i=0;i<10;i++){
   const box=pool.choose('scaled:'+i,i*100,4300,width,height,scale);
   expect(box.width).toBe(reactionStickerSize(width,height,scale).width);
   expect(box.x).toBeGreaterThanOrEqual(.03);expect(box.y).toBeGreaterThanOrEqual(.03);
   expect(box.x+box.width).toBeLessThanOrEqual(.9700001);expect(box.y+box.height).toBeLessThanOrEqual(.8500001);
  }
 }
});
it('retains active placements across scale changes instead of starting a new history',()=>{
 const pool=new ReactionStickerPlacement(),fresh=new ReactionStickerPlacement();
 const previous=pool.choose('repeat',0,4000,1920,1080,2);
 const changed=pool.choose('repeat',1,4000,1920,1080,.25);
 const withoutHistory=fresh.choose('repeat',1,4000,1920,1080,.25);
 expect(changed).not.toEqual(withoutHistory);
 expect(area(previous,changed)).toBeLessThan(area(previous,withoutHistory));
});
it('avoids occupied space, expires by the supplied monotonic time and resets on clear',()=>{
 const pool=new ReactionStickerPlacement();
 const a=pool.choose('repeat',0,4000),b=pool.choose('repeat',1,4000);
 expect(area(a,b)).toBeLessThan(a.width*a.height*.5);
 expect(pool.choose('repeat',4001,4000)).toEqual(a);
 pool.choose('other',4002,4000);pool.clear();expect(pool.choose('repeat',4003,4000)).toEqual(a);
});
it('is deterministic from the authoritative accepted order and does not expose its history for mutation',()=>{
 const a=new ReactionStickerPlacement(),b=new ReactionStickerPlacement();
 for(let i=0;i<30;i++)expect(a.choose('session:'+i,i*500,4200)).toEqual(b.choose('session:'+i,i*500,4200));
 const c=new ReactionStickerPlacement(),d=new ReactionStickerPlacement();
 const box=c.choose('a',0,4200);d.choose('a',0,4200);box.x=999;
 expect(c.choose('b',1,4200)).toEqual(d.choose('b',1,4200));
});

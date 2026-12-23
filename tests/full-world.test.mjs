/** Isolated engine tests use local constructed rooms with earned late-game inventory.
 * No HTTP test endpoint, injected browser state, production fixture or privileged
 * WebSocket action exists. Real protocol progression is tested in coop.test.mjs. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {qa}=require('../server.js');
const {MAP,GOAL,LIFE,BAND,HP_FACTOR,PRICE,VALUE,makePlayer,makeRoom,applyAction,snapshot,isVein,life}=qa;
const expect=[0,6087,12680,21308], counts=[0,2029,2536,3044];
let seq=0;
const fake=()=>({readyState:1,bufferedAmount:0,last:null,send(raw){this.last=JSON.parse(raw);}});
function pair(){const r=makeRoom('LOCALQ');const a=makePlayer('p1','Аня',fake()),b=makePlayer('p2','Борис',fake());r.members.set(a.id,a);r.members.set(b.id,b);r.started=true;return {r,a,b};}
function cmd(r,p,kind,extra={},allowError=false){p.socket.last=null;const m={type:'action',kind,level:r.level,id:'qa-fixture-2026:'+(++seq).toString(36),...extra};applyAction(r,p,m);
 const msg=p.socket.last;if(!allowError)assert.equal(msg?.type,'update',JSON.stringify(msg));return {msg,m};}
function place(p,t){p.pose={...p.pose,x:t.x,y:t.y,z:t.z};}
function setStage(r,level){r.level=level;r.damage.clear();r.found.clear();r.lastStrike.clear();r.cleared=0;r.milestone=0;r.won=false;}
function assertMirror(r,a,b){assert.deepEqual(a.socket.last,b.socket.last);const s=snapshot(r,true);assert.equal(s.goal,expect[r.level]);assert.equal(s.cleared,[...r.damage.values()].reduce((n,q)=>n+q[0],0));assert.equal(s.level,r.level);}
test('authoritative geometry/HP use the original three full-sized maps',()=>{
 assert.deepEqual(GOAL,expect);
 for(let level=1;level<=3;level++){
  assert.equal(MAP[level].length,counts[level]);
  const first=MAP[level][0],outer=(1+2*level)*MAP[level].length;
  assert.equal(outer,expect[level]);assert.equal(life(level,first,0),[0,4,7680,104400][level]);
  const highest=MAP[level].at(-1);assert.equal(life(level,highest,1),LIFE[level][1]*BAND[level][highest.b]*HP_FACTOR[level]);
  assert.equal(new Set(MAP[level].map(t=>t.id)).size,counts[level]);
  const actual=MAP[level].filter(t=>isVein(t.id,level));assert.ok(actual.length>10&&actual.length<35);
  for(const tile of MAP[level])assert.equal(isVein(tile.id,level),tile.id>0&&((Math.imul(tile.id+97*level,37)>>>0)%113===7));
 }
});
test('two TNT, even if acquired legitimately later, cannot skip a stage; no milestone gifts yet',()=>{
 const {r,a,b}=pair();Object.assign(a.inv,{dyn:3}); // acquired inventory fixture, not a new player grant.
 for(const tile of [0,7]){
  a.nextBlast=0;place(a,MAP[1][tile]);
  const result=cmd(r,a,'blast',{mode:1,tile}).msg;assert.equal(result.event.kind,'blast');
  assert.equal(r.level,1);assert.equal(r.milestone,0);assert.equal(b.inv.dyn,0);assertMirror(r,a,b);
 }
 assert.equal(a.inv.dyn,1);assert.ok(r.cleared<expect[1]/10);assert.equal(r.won,false);
});
test('rare veins pay only once on the last layer (hand mine and explosives), reward and dedupe deterministic',()=>{
 const {r,a,b}=pair();
 const rare=MAP[1].find(t=>isVein(t.id,1)&&t.b===0),normal=MAP[1].find(t=>!isVein(t.id,1)&&t.id!==0&&t.b===0);
 assert.ok(rare&&normal);
 a.inv.gear=4; a.inv.pack=2;
 place(a,rare); // One early layer, with 24-damage pickaxe, no vein bonus yet.
 let out=cmd(r,a,'hit',{tile:rare.id}).msg;
 assert.equal(out.event.veinCoins,0);assert.equal(out.event.veins,0);assert.equal(r.damage.get(rare.id)[0],1);
 r.damage.set(rare.id,[2,111]);r.cleared=2; a.nextHit=0; // final-layer threshold, legal local fixture.
 const old=a.inv.value,oldTeam=b.inv.money;const h=cmd(r,a,'hit',{tile:rare.id});
 assert.equal(h.msg.event.veinCoins,3*PRICE[rare.b]*VALUE[1]);assert.equal(h.msg.event.veins,1);assert.equal(a.inv.value-old,(3+3)*PRICE[rare.b]*VALUE[1]);
 assert.equal(b.inv.money-oldTeam,Math.max(1,Math.floor((a.inv.value-old)*.25)));
 const settled=r.rev,total=a.inv.value;applyAction(r,a,h.m);
 assert.equal(a.socket.last.type,'ack');assert.equal(r.rev,settled);assert.equal(a.inv.value,total);
 const reject=cmd(r,a,'hit',{tile:rare.id},true).msg;assert.equal(reject.code,'NO_ICE');assert.equal(r.rev,settled);
 place(b,normal);b.inv.gear=4;b.inv.pack=2;r.damage.set(normal.id,[2,111]);r.cleared++;
 const noRare=cmd(r,b,'hit',{tile:normal.id}).msg;assert.equal(noRare.event.veins,0);assert.equal(noRare.event.veinCoins,0);
 // An explosive affecting a vein and neighbouring cells should still pay that
 // bonus only when the particular vein's last layer disappears.
 const other=MAP[1].find(t=>t.id!==rare.id&&isVein(t.id,1)&&t.b===0&&!(r.damage.has(t.id)));
 assert.ok(other);place(b,other);b.inv.dyn=2;b.nextBlast=0;
 const early=cmd(r,b,'blast',{tile:other.id,mode:1}).msg;assert.equal(early.event.veinCoins,0);
 r.damage.set(other.id,[2,0]);r.cleared=[...r.damage.values()].reduce((n,h)=>n+h[0],0);b.nextBlast=0;
 const final=cmd(r,b,'blast',{tile:other.id,mode:1}).msg;assert.ok(final.event.veinCoins>=3*PRICE[other.b]*VALUE[1]);
 assert.equal(r.damage.get(other.id)[0],3);assertMirror(r,a,b);
});
test('genuine action engine digs every real tile of all three maps and never completes a partial stage', {timeout:90000},t=>{
 const {r,a,b}=pair();
 // Represent equipment already purchased after a long normal expedition; the
 // exhaustive geometry loop is independent of exciting hundreds of real cooldowns.
 for(const p of [a,b])Object.assign(p.inv,{gear:10,pack:11,money:2500000,launcher:true,rounds:10000});
 for(let level=1;level<=3;level++){
  assert.equal(r.level,level);assert.equal(r.won,false);assert.equal(r.cleared,0);
  const map=MAP[level],targetGoal=expect[level],nLayers=1+2*level;
  let actions=0,i=0,oldRev=r.rev,clear=0,extra=0;
  while(r.level===level&&!r.won){
   while(i<map.length&&(r.damage.get(map[i].id)?.[0]||0)===nLayers)i++;
   assert.ok(i<map.length,'cannot run out of map tiles with stage still active');const tile=map[i],p=actions++%2?a:b,other=p===a?b:a;
   if(p.inv.load>=15000)cmd(r,p,'sell');
   const old=p.inv.rounds,oldClear=r.cleared,oldGear=p.inv.gear,oldPack=p.inv.pack;
   place(p,tile);p.nextBlast=0;const m=cmd(r,p,'blast',{mode:2,tile:tile.id}).msg;
   assert.ok(m.event.layersCleared>0);clear+=m.event.layersCleared;extra+=m.event.veinCoins;
   assert.ok(clear<=targetGoal);assert.equal(p.inv.gear,oldGear);assert.equal(p.inv.pack,oldPack);
   assert.ok(p.inv.rounds>=old-1);assert.equal(other.socket.last.state.rev,m.state.rev);
   assertMirror(r,a,b);
   if(clear<targetGoal){assert.equal(r.level,level);assert.equal(r.won,false);assert.equal(r.cleared,clear);}
   else {assert.equal(clear,targetGoal);assert.equal(m.event.oldLevel,level);assert.equal(m.event.completedGoal,targetGoal);if(level<3){assert.equal(r.level,level+1);assert.equal(r.cleared,0);assert.equal(r.damage.size,0);assert.equal(r.milestone,0);}else assert.equal(r.won,true);}
  }
  assert.equal(clear,targetGoal);assert.ok(extra>0);assert.ok(r.rev>oldRev);t.diagnostic('stage '+level+': cleared '+clear+'/'+targetGoal+' across '+actions+' legal explosions; exact goal reached.');
 }
 assert.ok(r.won);assert.equal(r.cleared,expect[3]);for(const q of r.damage.values())assert.equal(q[0],7);
 assert.equal(cmd(r,a,'hit',{tile:0},true).msg.code,'NOT_PLAYING');
});
test('crossing first 10% and final two layers exactly triggers supply/transition once; duplicates and stale levels rejected',()=>{
 const {r,a,b}=pair();const stage=1,L=3,map=MAP[1];const threshold=Math.ceil(expect[1]/10);
 // Fill exactly threshold−1 distinct layers, then finish a single under-test
 // layer with a local direct fixture. The update must award 3 TNT per player.
 let left=threshold-1;
 for(const t of map){const count=Math.min(left,L);if(count)r.damage.set(t.id,[count,0]);left-=count;if(!left)break;}
 r.cleared=threshold-1;
 const target=map.find(t=>(r.damage.get(t.id)?.[0]||0)<L),l=r.damage.get(target.id)?.[0]||0;
 r.damage.set(target.id,[l,life(stage,target,l)-1]);place(a,target);
 a.nextHit=0;const first=cmd(r,a,'hit',{tile:target.id});
 assert.equal(r.cleared,threshold);assert.equal(r.milestone,1);assert.equal(a.inv.dyn,3);assert.equal(b.inv.dyn,3);
 applyAction(r,a,first.m);assert.equal(a.inv.dyn,3);assert.equal(b.inv.dyn,3);
 // Exercise both very last layers for every map, then try a stale old-stage action.
 for(let stage=1;stage<=3;stage++){
  setStage(r,stage);const L=1+2*stage,map=MAP[stage];
  const t0=map[0],t1=map[1];
  for(const t of map)r.damage.set(t.id,[L,0]);
  r.damage.set(t0.id,[L-1,life(stage,t0,L-1)-1]);r.damage.set(t1.id,[L-1,life(stage,t1,L-1)-1]);
  r.cleared=expect[stage]-2;r.milestone=9;
  a.inv.gear=0;b.inv.gear=0;a.inv.load=b.inv.load=0;a.nextHit=b.nextHit=0;
  place(a,t0);let partial=cmd(r,a,'hit',{tile:t0.id}).msg;
  assert.equal(r.cleared,expect[stage]-1);assert.equal(r.level,stage);assert.equal(r.won,false);
  place(b,t1);const last=cmd(r,b,'hit',{tile:t1.id});assert.equal(last.msg.event.layersCleared,1);assert.equal(last.msg.event.oldLevel,stage);assert.equal(last.msg.event.completedGoal,expect[stage]);
  const revision=r.rev;applyAction(r,b,last.m);assert.equal(r.rev,revision);
  assert.equal(r.won,stage===3);assert.equal(r.level,Math.min(3,stage+1));
  if(stage<3){assert.equal(r.damage.size,0);assert.equal(r.cleared,0);assert.equal(cmd(r,a,'hit',{tile:t0.id,level:stage},true).msg.code,'STALE_LEVEL');}
 }
});

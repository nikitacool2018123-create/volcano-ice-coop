/** Independent HTTP + WebSocket integration QA (not a browser or a cross-ISP test).
 * Starts a fresh local server unless QA_BASE points at an explicitly authorized server.
 * Test sessions have no access to a save file or to each other's cookie/storage state.
 * Run: node --test tests/coop.test.mjs    (Node >= 20)
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import WebSocket from 'ws';
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.dirname(here);
const allPeers=new Set();
class Peer{
 constructor(url){
  this.ws=new WebSocket(url); this.msg=[];this.waiters=new Set();this.state=null;this.tiles={};
  allPeers.add(this);
  this.ws.on('message',bytes=>{
   const m=JSON.parse(bytes.toString());this.msg.push(m);
   if(m.state){if(m.state.damage||m.event?.levelChanged||m.type==='welcome')this.tiles={...(m.state.damage||{})};
    this.state={...(this.state||{}),...m.state};}
   if(m.tiles)for(const [id,l,hp] of m.tiles)this.tiles[id]=[l,hp];
   for(const fn of [...this.waiters])fn();
  });this.ws.on('error',()=>{});
 }
 async open(){if(this.ws.readyState!==1)await once(this.ws,'open');return this;}
 mark(){return this.msg.length;}
 send(v){this.ws.send(JSON.stringify(v));}
 async receive(pred,from=0,ms=3500){
  if(typeof pred==='string'){const k=pred;pred=m=>m.type===k;}
  let to;const read=()=>this.msg.slice(from).find(pred);
  const v=read();if(v)return v;
  return new Promise((resolve,reject)=>{
   const f=()=>{const m=read();if(m){this.waiters.delete(f);clearTimeout(to);resolve(m);}};
   this.waiters.add(f);to=setTimeout(()=>{this.waiters.delete(f);reject(new Error('wait timed out; received: '+this.msg.slice(from).map(m=>[m.type,m.code,m.event?.kind,m.message,m.state?.rev]).map(m=>JSON.stringify(m)).join(' | ')));},ms);
  });
 }
 stop(){if(this.ws.readyState===1)this.ws.close();}
}
const waitType=(a,k,i)=>a.receive(m=>m.type===k,i);
async function issue(p,obj,types){const mark=p.mark();p.send(obj);return p.receive(m=>types.includes(m.type),mark);}
const since=(p,from,pred)=>p.msg.slice(from).filter(pred);
function resolveOuter(stage){const step=25.56/(18+6*stage);return Math.round(2*Math.PI*(30-step/2)/1.28);}
let ordinal=0;
function act(kind,data={}){return {type:'action',kind,level:1,id:'test-'+(++ordinal),...data};}
async function syncAction(from,to,m){
 const source=from.mark(),peer=to.mark();from.send(m);
 const a=await from.receive(v=>['error','update'].includes(v.type),source);
 assert.notEqual(a.type,'error','server rejected '+JSON.stringify(m)+': '+JSON.stringify(a));
 const b=await to.receive(v=>v.type==='update'&&v.state?.rev===a.state?.rev,peer);
 assert.deepEqual(a.state,b.state,'same authoritative state');assert.deepEqual(a.tiles,b.tiles,'same tile changes');
 return a;
}
function inv(p,id){return p.state.inventories[id];}
function sameWorld(a,b){
 assert.equal(a.state.level,b.state.level);assert.equal(a.state.rev,b.state.rev);
 assert.equal(a.state.cleared,b.state.cleared);assert.deepEqual(a.tiles,b.tiles);assert.deepEqual(a.state.inventories,b.state.inventories);
}
test('real two-client cooperative adventure, from independent sockets to shared victory', {timeout:100000}, async t=>{
 let app,errs='',base=process.env.QA_BASE;
 t.after(async()=>{for(const p of allPeers)p.stop();if(app&&!app.killed){app.kill();await Promise.race([once(app,'exit'),sleep(600)]);}});
 if(!base){const free=createServer();free.listen(0,'127.0.0.1');await once(free,'listening');const port=free.address().port;await new Promise(r=>free.close(r));
  base='http://127.0.0.1:'+port;app=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});app.stdout.on('data',s=>errs+=s);app.stderr.on('data',s=>errs+=s);}
 let healthy=false;for(let i=0;i<100;i++){try{const r=await fetch(base+'/health');if(r.ok){healthy=true;break;}}catch{}await sleep(35);}
 assert.ok(healthy,'server health: '+errs);
 const ws=base.replace(/^http/,'ws')+'/ws';
 const a=await new Peer(ws).open(),b=await new Peer(ws).open();
 const A=await issue(a,{type:'create',name:'Аня'},['welcome','error']);assert.equal(A.type,'welcome');assert.match(A.code,/^[A-Z0-9]{5,8}$/);
 const B=await issue(b,{type:'join',code:A.code,name:'Борис'},['welcome','error']);assert.equal(B.type,'welcome');assert.equal(B.code,A.code);
 assert.notEqual(A.selfId,B.selfId);assert.notEqual(A.token,B.token);assert.ok(A.token&&B.token);assert.equal(B.hostId,A.selfId);
 assert.equal(B.players.length,2);assert.deepEqual(A.state.damage,B.state.damage);assert.equal(A.state.level,B.state.level);
 assert.ok(B.players.some(p=>p.name==='Аня'));assert.ok(B.players.some(p=>p.name==='Борис'));
 const c=await new Peer(ws).open();let full=await issue(c,{type:'join',name:'В',code:A.code},['welcome','error']);assert.equal(full.type,'error');c.stop();
 const bad=await new Peer(ws).open(), missing=await issue(bad,{type:'join',name:'Г',code:'ZZZZZZ'===A.code?'XXXXXZ':'ZZZZZZ'},['welcome','error']);assert.equal(missing.type,'error');bad.stop();
 t.diagnostic('Room created; code joined, 2 distinct players, third and unknown room rejected.');
 const nonhost=await issue(b,{type:'start'},['error','update']);assert.equal(nonhost.type,'error');assert.equal(nonhost.code,'HOST_ONLY');
 const sa=a.mark(),sb=b.mark();a.send({type:'start'});await Promise.all([a.receive(m=>m.state?.started,sa),b.receive(m=>m.state?.started,sb)]);
 assert.equal(a.state.level,1);assert.equal(b.state.level,1);assert.deepEqual(a.state.inventories,b.state.inventories);
 let other=b.mark();a.send({type:'pose',x:0,y:2.2,z:31,yaw:.1,pitch:-.12,mode:0});const pose=await b.receive(m=>m.type==='pose',other);assert.equal(pose.id,A.selfId);assert.equal(pose.z,31);
 other=a.mark();b.send({type:'pose',x:.4,y:2.1,z:31,yaw:0,pitch:-.1,mode:0});await a.receive('pose',other);
 const initial=structuredClone(a.state.inventories);const first=act('hit',{tile:0});const firstHit=await syncAction(a,b,first);assert.ok(firstHit.tiles?.some(q=>q[0]===0));
 assert.ok(a.state.cleared>0,'first hit removed a layer');assert.ok(inv(a,A.selfId).load>initial[A.selfId].load,'attacker got ore');
 assert.ok(inv(a,B.selfId).money>initial[B.selfId].money||inv(a,B.selfId).load>initial[B.selfId].load,'peer receives shared reward');sameWorld(a,b);
 // Duplicate after cooldown: rejection or ack is fine, a world mutation is not.
 await sleep(335);const du=a.mark(),db=b.mark(),rev=a.state.rev,loot=structuredClone(a.state.inventories);a.send(first);await sleep(180);
 assert.equal(a.state.rev,rev);assert.equal(b.state.rev,rev);assert.deepEqual(a.state.inventories,loot);
 assert.ok(!since(b,db,m=>m.type==='update'&&m.state?.rev>rev).length);
 t.diagnostic('First mining delta and rewards agree; retransmission did not pay or damage again.');
 const ab=a.mark(),ba=b.mark(),baseRev=a.state.rev;
 a.send(act('hit',{tile:0}));b.send(act('hit',{tile:0}));
 await a.receive(m=>m.type==='update'&&m.state?.rev>=baseRev+2,ab);await b.receive(m=>m.type==='update'&&m.state?.rev>=baseRev+2,ba);
 sameWorld(a,b);assert.equal(a.tiles[0][0],2,'two same-tile hits: one finished layer and one residual hit on next layer');
 // Repeated lawful simultaneous hits make tile completely empty. Never reward a fourth layer.
 for(let k=0;k<5&&a.tiles[0][0]<3;k++){
  await sleep(335);const start=a.mark(),stb=b.mark();a.send(act('hit',{tile:0}));b.send(act('hit',{tile:0}));
  await a.receive('update',start);await b.receive('update',stb);await sleep(75);sameWorld(a,b);
 }
 assert.equal(a.tiles[0][0],3);const doneCleared=a.state.cleared,doneInv=structuredClone(a.state.inventories),doneRev=a.state.rev;
 await sleep(335);a.send(act('hit',{tile:0}));b.send(act('hit',{tile:0}));await sleep(125);
 assert.equal(a.state.cleared,doneCleared);assert.deepEqual(a.state.inventories,doneInv);assert.equal(a.tiles[0][0],3);
 t.diagnostic('Simultaneous hits serialize; terminal tile is fully cleared once and rejected for extra rewards.');
 // Invalid/overrange target does not change world. Server may reject explicitly or quietly ignore.
 await sleep(335);const irev=a.state.rev;
 const invalid=await issue(a,act('hit',{tile:-1}),['error','update']);assert.equal(invalid.code,'BAD_TILE');
 const distant=await issue(a,act('hit',{tile:Math.floor(resolveOuter(1)/2)}),['error','update']);assert.equal(distant.code,'OUT_OF_RANGE');
 assert.equal(a.state.rev,irev);
 let bm=b.mark(),am=a.mark(),oldDyn=inv(a,B.selfId).dyn;await sleep(710);const blast=await syncAction(b,a,act('blast',{tile:5,mode:1}));assert.ok(blast.tiles.length>1);if(blast.state.level===1){assert.equal(inv(a,B.selfId).dyn,oldDyn-1);}sameWorld(a,b);
 t.diagnostic('Player B used actual dynamite; both clients received identical multi-tile delta, personal stock decremented.');
 // Sell + blocked purchase. The test uses only the same player actions available to ordinary players.
 if(inv(a,B.selfId).load>0){const prev=structuredClone(inv(a,B.selfId));const sold=await syncAction(b,a,act('sell',{level:b.state.level}));assert.equal(inv(b,B.selfId).load,0);assert.ok(inv(b,B.selfId).money>prev.money);sameWorld(a,b);}
 const prev=structuredClone(inv(a,A.selfId));const denied=await issue(a,act('buy',{item:'gear',index:prev.gear+1,level:a.state.level}),['error','update']);assert.equal(denied.type,'error');assert.equal(denied.code,'NO_MONEY');assert.equal(inv(a,A.selfId).gear,prev.gear);
 t.diagnostic('Personal backpack sale and unaffordable purchase accounting checked.');
 // Reconnect while the other player edits the world: full snapshot, same personal token.
 const dis=a.mark();b.stop();await a.receive(m=>m.type==='presence'&&m.players.some(p=>p.id===B.selfId&&!p.connected),dis);
 const late=await new Peer(ws).open(),reserved=await issue(late,{type:'join',code:A.code,name:'В'},['error','welcome']);assert.equal(reserved.code,'ROOM_FULL');late.stop();
 const amark=a.mark();await sleep(335);a.send(act('hit',{tile:2,level:a.state.level}));await a.receive('update',amark);
 const b2=await new Peer(ws).open();const back=await issue(b2,{type:'join',code:A.code,token:B.token,name:'Борис'},['welcome','error']);
 assert.equal(back.type,'welcome');assert.equal(back.selfId,B.selfId);assert.equal(back.state.rev,a.state.rev);assert.deepEqual(back.state.damage,a.tiles);sameWorld(a,b2);
 t.diagnostic('Player B rejoined by private token; missed updates, inventory and current world restored.');
 // Level transition: ordinary initial explosives, then pickaxe if needed. No test cheat or injected save.
 const ids=[12,19,132,125,28,118,30,136,120,23,111];let j=0;
 while(a.state.level===1&&j<ids.length){const player=j%2?a:b2,peer=player===a?b2:a;const id=player===a?A.selfId:B.selfId;
  if(inv(player,id).load>=70)await syncAction(player,peer,act('sell',{level:1}));
  if(inv(player,id).dyn<=0){j++;continue;}
  await sleep(710);await syncAction(player,peer,act('blast',{tile:ids[j],mode:1}));j++;
 }
 for(let k=0;k<30&&a.state.level===1;k++){
  const p=k%2?a:b2,q=p===a?b2:a,id=p===a?A.selfId:B.selfId;
  if(inv(p,id).load>=70)await syncAction(p,q,act('sell',{level:1}));
  await sleep(345);await syncAction(p,q,act('hit',{tile:1+(k%4)}));
 }
 assert.equal(a.state.level,2,'level 1 cooperative target reached with legal strikes and blasts');assert.equal(b2.state.level,2);sameWorld(a,b2);
 t.diagnostic('Both clients advanced to level 2 with the same revision, inventory and world.');
 // Confirm a legal shop purchase + multiplayer event after the stage bonus.
 const cash=inv(a,A.selfId).money, skill=inv(a,A.selfId).skills[0];
 const bought=await syncAction(a,b2,act('buy',{item:'skill',index:0,level:2}));assert.equal(bought.event.item,'skill');
 assert.equal(inv(a,A.selfId).skills[0],skill+1);assert.equal(inv(a,A.selfId).money,cash-80);sameWorld(a,b2);
 // Complete the later stages with ordinary explosives; the target IDs are spaced
 // along the near side of the crater and are within throwing distance of camp.
 for(const stage of [2,3]){
  assert.equal(a.state.level,stage);const blastTargets=[0,7,14,21,resolveOuter(stage)-7,resolveOuter(stage)-14,resolveOuter(stage)-21,28,resolveOuter(stage)-28,4,10,16];
  let count=0;for(const tile of blastTargets){
   if(a.state.level!==stage||a.state.won)break;
   const p=count%2?b2:a,q=p===a?b2:a,id=p===a?A.selfId:B.selfId;count++;
   if(inv(p,id).load>=65)await syncAction(p,q,act('sell',{level:stage}));
   if(inv(p,id).dyn===0)await syncAction(p,q,act('buy',{item:'dyn',level:stage}));
   await sleep(690);const r=await syncAction(p,q,act('blast',{tile,mode:1,level:stage}));
   assert.equal(r.event.kind,'blast');sameWorld(a,b2);
  }
  assert.ok(a.state.won||a.state.level===stage+1,'advanced or finished stage '+stage);
 }
 assert.equal(a.state.won,true);assert.equal(b2.state.won,true);
 const endRev=a.state.rev;const ended=await issue(a,act('hit',{tile:0,level:3}),['error','update']);assert.equal(ended.type,'error');assert.equal(a.state.rev,endRev);
 t.diagnostic('Both clients completed all 3 stages and received the same final victory. Further strikes did not earn rewards.');
 const source=await fetch(base+'/');assert.equal(source.status,200);
 const html=await source.text();assert.ok(html.includes('<canvas')&&html.includes('WebGLRenderer')&&html.includes('function crack('),'existing original 3D client and mining mechanics served');
 const resources=[...html.matchAll(/<(?:link|script)\s[^>]*(?:href|src)="(\.\/[^"]+)"/g)].map(m=>m[1]);
 assert.ok(resources.some(v=>v.includes('game-coop.js')));assert.ok(resources.some(v=>v.includes('coop.css')));
 const tracks=[...html.matchAll(/(\.\/assets\/[a-zA-Z0-9_-]+\.mp3)/g)].map(m=>m[1]);let bytes=Buffer.byteLength(html);
 for(const src of new Set([...resources,...tracks])){const r=await fetch(new URL(src,base),{method:'HEAD'});assert.equal(r.status,200,'required game resource '+src);const n=Number(r.headers.get('content-length'));assert.ok(n>0,'nonempty '+src);bytes+=n;}
 assert.ok(bytes>15000000,'complete original audiovisual payload served, inline or lazy');
 t.diagnostic('Successful shop purchase synchronized. Multi-megabyte original game and required JS/CSS served over HTTP.');
});

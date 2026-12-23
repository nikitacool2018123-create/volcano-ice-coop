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
function act(kind,data={}){return {type:'action',kind,level:1,id:'qa-suite-2026:'+(++ordinal).toString(36),...data};}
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

const expectStarter={money:0,load:0,value:0,gear:0,pack:0,dyn:0,launcher:false,rounds:0,sold:0,skills:[0,0,0]};
const worldSum=p=>Object.values(p.tiles).reduce((n,h)=>n+h[0],0);
// Geometry independently ported from the untouched original scene, not imported
// from the rules being tested. Poses approach valid near-perimeter tile positions.
function originalTile(stage,id) {
 const rows=18+6*stage,step=25.56/rows;
 for(let j=0;j<rows;j++){const r=30-step*j-step/2,n=Math.round(2*Math.PI*r/1.28);
  if(id<n){const a=2*Math.PI*(id+.5*(j%2))/n,t=(30-r)/25.56;
   const y=24*(.65*t+.35*t*t)+Math.sin(Math.PI*t)*(1.62*Math.sin(6*a+t*2)+.8*Math.cos(11*a)+.45*Math.sin(19*a+t*3));
   return {x:(r+1.4)*Math.sin(a),y:y+1.5,z:(r+1.4)*Math.cos(a),yaw:a,pitch:-.3,mode:0};}
  id-=n;
 }
 throw Error('no tile');
}
async function pose(peer,observer,tile){await sleep(45);const start=observer.mark(),p=originalTile(peer.state.level,tile);peer.send({type:'pose',...p});await observer.receive(m=>m.type==='pose',start);}
test('real co-op from fists: legal progression, two TNT never skip a stage, synchronized and reconnect-safe', {timeout:280000}, async t=>{
 let app,errs='',base=process.env.QA_BASE;
 t.after(async()=>{for(const p of allPeers)p.stop();if(app&&!app.killed){app.kill();await Promise.race([once(app,'exit'),sleep(600)]);}});
 if(!base){const free=createServer();free.listen(0,'127.0.0.1');await once(free,'listening');const port=free.address().port;await new Promise(r=>free.close(r));
  base='http://127.0.0.1:'+port;app=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});app.stdout.on('data',s=>errs+=s);app.stderr.on('data',s=>errs+=s);}
 let healthy=false;for(let i=0;i<100;i++){try{const r=await fetch(base+'/health');if(r.ok){healthy=true;break;}}catch{}await sleep(35);}
 assert.ok(healthy,'server health: '+errs);
 const ws=base.replace(/^http/,'ws')+'/ws';
 const a=await new Peer(ws).open(),b=await new Peer(ws).open();
 const A=await issue(a,{type:'create',name:'Аня'},['welcome','error']);
 const B=await issue(b,{type:'join',code:A.code,name:'Борис'},['welcome','error']);
 assert.equal(A.type,'welcome');assert.equal(B.type,'welcome');assert.equal(B.code,A.code);
 assert.notEqual(A.selfId,B.selfId);assert.notEqual(A.token,B.token);assert.ok(A.token&&B.token);assert.equal(B.hostId,A.selfId);
 assert.equal(B.players.length,2);assert.deepEqual(B.state.inventories[A.selfId],expectStarter);assert.deepEqual(B.state.inventories[B.selfId],expectStarter);
 assert.equal(B.state.goal,6087);assert.equal(A.state.goal,6087);
 const c=await new Peer(ws).open(),full=await issue(c,{type:'join',name:'В',code:A.code},['welcome','error']);assert.equal(full.code,'ROOM_FULL');c.stop();
 const bad=await new Peer(ws).open(),missing=await issue(bad,{type:'join',name:'Г',code:'ZZZZZZ'===A.code?'XXXXXZ':'ZZZZZZ'},['welcome','error']);assert.equal(missing.code,'ROOM_NOT_FOUND');bad.stop();
 const nonhost=await issue(b,{type:'start'},['error','update']);assert.equal(nonhost.code,'HOST_ONLY');
 const sa=a.mark(),sb=b.mark();a.send({type:'start'});await Promise.all([a.receive(m=>m.state?.started,sa),b.receive(m=>m.state?.started,sb)]);
 assert.deepEqual(a.state.inventories[A.selfId],expectStarter);assert.deepEqual(a.state.inventories[B.selfId],expectStarter);
 await pose(a,b,0);await pose(b,a,0);
 for(const [p,kind,opts,reason] of [[a,'blast',{tile:0,mode:1},'NO_AMMO'],[a,'buy',{item:'dyn'},'NO_MONEY'],[b,'buy',{item:'gear',index:1},'NO_MONEY']]){
  assert.equal((await issue(p,act(kind,opts),['error','update'])).code,reason);
 }
 t.diagnostic('Both new players begin with bare fists, 14-capacity bags, zero explosives and exact 6087-layer first goal.');
 // First hit does damage only. The production bug allowed a free pickaxe/instant break.
 const first=act('hit',{tile:0});await syncAction(a,b,first);
 assert.equal(a.tiles[0][0],0);assert.equal(a.tiles[0][1],1);assert.equal(a.state.cleared,0);assert.equal(inv(a,A.selfId).load,0);sameWorld(a,b);
 await sleep(400);const rev=a.state.rev,loot=structuredClone(a.state.inventories);a.send(first);await sleep(90);
 assert.equal(a.state.rev,rev);assert.deepEqual(a.state.inventories,loot);
 // Simultaneous attacks on the almost-finished first layer. Either sequence may
 // win the reward, but it cannot give two rewards for one layer.
 await syncAction(a,b,act('hit',{tile:0}));await sleep(425);
 const am=a.mark(),bm=b.mark(),r0=a.state.rev;a.send(act('hit',{tile:0}));b.send(act('hit',{tile:0}));
 await Promise.all([a.receive(m=>m.state?.rev>=r0+2,am),b.receive(m=>m.state?.rev>=r0+2,bm)]);
 assert.equal(a.state.cleared,1);assert.equal(a.tiles[0][0],1);
 assert.equal(inv(a,A.selfId).load+inv(a,B.selfId).load,1);assert.equal(a.state.cleared,worldSum(a));sameWorld(a,b);
 t.diagnostic('Concurrent first-layer fists, duplicate action, ore and team reward are server-authoritative.');
 const invalid=await issue(a,act('hit',{tile:-1}),['error','update']);assert.equal(invalid.code,'BAD_TILE');
 const distant=await issue(a,act('hit',{tile:Math.floor(resolveOuter(1)/2)}),['error','update']);assert.equal(distant.code,'OUT_OF_RANGE');
 // Work ordinary outer snow tiles. Both players alternate strikes concurrently;
 // the cooperative bonus assists but does not alter the prescribed stage length.
 let firstTool=false,nextTile=1,loops=0;
 while(inv(a,A.selfId).money<160&&loops++<120){
  const tile=nextTile++;
  if(tile>=resolveOuter(1)-1)throw Error('outer ring exhausted before legal explosives');
  if(inv(a,A.selfId).load>=14)await syncAction(a,b,act('sell'));
  if(inv(a,A.selfId).gear===0&&inv(a,A.selfId).load&&inv(a,A.selfId).money+inv(a,A.selfId).value>=20)await syncAction(a,b,act('sell'));
  if(inv(a,A.selfId).gear===0&&inv(a,A.selfId).money>=20){
   const before=inv(a,A.selfId).money;await syncAction(a,b,act('buy',{item:'gear',index:1}));assert.equal(inv(a,A.selfId).money,before-20);assert.equal(inv(a,A.selfId).gear,1);firstTool=true;
  }
  await sleep(395);await pose(a,b,tile);await pose(b,a,tile);
  if(inv(a,A.selfId).gear===0){
   // Alternate A→B→A; B contributes the team boost and A earns the ore.
   await syncAction(a,b,act('hit',{tile}));await syncAction(b,a,act('hit',{tile}));await sleep(395);await syncAction(a,b,act('hit',{tile}));
  }else{
   // With the purchased starter tool, B's fist + A's tool finish exactly one fresh layer.
   await syncAction(b,a,act('hit',{tile}));await syncAction(a,b,act('hit',{tile}));
  }
  assert.equal(a.tiles[tile][0],1);assert.equal(a.state.cleared,worldSum(a));assert.equal(a.state.level,1);sameWorld(a,b);
  if(inv(a,A.selfId).load&&inv(a,A.selfId).money+inv(a,A.selfId).value>=160){
   await syncAction(a,b,act('sell'));break;
  }
 }
 assert.ok(firstTool,'legal fist mining financed the first tool');assert.ok(inv(a,A.selfId).money>=160,'legal ordinary mining financed TNT '+JSON.stringify(inv(a,A.selfId)));assert.ok(a.state.cleared<6087);
 const money=inv(a,A.selfId).money;await syncAction(a,b,act('buy',{item:'dyn'}));assert.equal(inv(a,A.selfId).money,money-160);assert.equal(inv(a,A.selfId).dyn,3);
 t.diagnostic('Ordinary ore and sale funded a first tool and a TNT purchase; no startup gift or injected inventory.');
 // The original regression: two legal TNT throws must not skip any stage.
 if(inv(a,A.selfId).load)await syncAction(a,b,act('sell'));
 const before=a.state.cleared;
 for(const tile of [nextTile,nextTile+5]){await pose(a,b,tile);const blast=await syncAction(a,b,act('blast',{tile,mode:1}));assert.ok(blast.tiles.length>1);assert.equal(a.state.level,1);assert.equal(a.state.goal,6087);assert.equal(a.state.cleared,worldSum(a));if(inv(a,A.selfId).load>=14)await syncAction(a,b,act('sell'));await sleep(710);}
 assert.equal(inv(a,A.selfId).dyn,1);assert.ok(a.state.cleared>before);assert.ok(a.state.cleared<6087);sameWorld(a,b);
 t.diagnostic('Two legitimately bought TNT throws changed local ice only; stage 1 remains active.');
 const old=structuredClone(inv(a,B.selfId)),dis=a.mark();b.stop();await a.receive(m=>m.type==='presence'&&m.players.some(p=>p.id===B.selfId&&!p.connected),dis);
 const late=await new Peer(ws).open(),reserved=await issue(late,{type:'join',code:A.code,name:'В'},['error','welcome']);assert.equal(reserved.code,'ROOM_FULL');late.stop();
 await sleep(430);const mark=a.mark();a.send(act('hit',{tile:nextTile+5}));await a.receive('update',mark);
 const b2=await new Peer(ws).open(),back=await issue(b2,{type:'join',code:A.code,token:B.token,name:'Борис'},['welcome','error']);
 assert.equal(back.type,'welcome');assert.equal(back.selfId,B.selfId);assert.equal(back.state.rev,a.state.rev);assert.deepEqual(back.state.damage,a.tiles);
 assert.equal(back.state.inventories[B.selfId].gear,old.gear);assert.equal(back.state.inventories[B.selfId].dyn,old.dyn);sameWorld(a,b2);
 t.diagnostic('Reserved original guest slot, no lost damage or gear on rejoin.');
 const source=await fetch(base+'/');assert.equal(source.status,200);
 const html=await source.text();assert.ok(html.includes('<canvas')&&html.includes('WebGLRenderer')&&html.includes('function crack('),'existing original 3D client and mining mechanics served');
 const resources=[...html.matchAll(/<(?:link|script)\s[^>]*(?:href|src)="(\.\/[^"]+)"/g)].map(m=>m[1]);
 assert.ok(resources.some(v=>v.includes('game-coop.js')));assert.ok(resources.some(v=>v.includes('coop.css')));
 const tracks=[...html.matchAll(/(\.\/assets\/[a-zA-Z0-9_-]+\.mp3)/g)].map(m=>m[1]);let bytes=Buffer.byteLength(html);
 for(const src of new Set([...resources,...tracks])){const r=await fetch(new URL(src,base),{method:'HEAD'});assert.equal(r.status,200,'required game resource '+src);const n=Number(r.headers.get('content-length'));assert.ok(n>0,'nonempty '+src);bytes+=n;}
 assert.ok(bytes>15000000,'complete original audiovisual payload served');
 a.send({type:'leave'});
});

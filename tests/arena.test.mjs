import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {createRequire} from 'node:module';
import WebSocket from 'ws';
const require=createRequire(import.meta.url),{makeService}=require('../server.js');
class Peer{
 constructor(url){this.ws=new WebSocket(url);this.msg=[];this.waiters=new Set();this.ws.on('message',b=>{const m=JSON.parse(b);this.msg.push(m);for(const f of [...this.waiters])f();});}
 async open(){await once(this.ws,'open');return this;}
 send(m){this.ws.send(JSON.stringify(m));}
 mark(){return this.msg.length;}
 wait(pred,from=0,timeout=4000){if(typeof pred==='string'){const type=pred;pred=m=>m.type===type;}
   const read=()=>this.msg.slice(from).find(pred),found=read();if(found)return Promise.resolve(found);
   return new Promise((resolve,reject)=>{const t=setTimeout(()=>{this.waiters.delete(check);reject(new Error('timeout '+JSON.stringify(this.msg.slice(from).map(m=>[m.type,m.code,m.kind,m.duel,m.targetGame]))));},timeout);const check=()=>{const m=read();if(m){clearTimeout(t);this.waiters.delete(check);resolve(m);}};this.waiters.add(check);});
 }
 go(m,pred){const mark=this.mark();this.send(m);return this.wait(pred,mark);}
}
const type=k=>m=>m.type===k,arena=(p,cond)=>m=>m.type==='arena_state'&&m.selfId===p&&cond(m);
let seq=0;const addressed=(type,args={})=>({type,id:'arena-test-'+(++seq),...args});
const act=(kind,args={})=>addressed('action',{kind,level:1,...args});
const aim=(a,b)=>({yaw:Math.atan2(-(b.x-a.x),-(b.z-a.z)),pitch:Math.atan2(b.y-a.y,Math.hypot(b.x-a.x,b.z-a.z))});
test('two independent WebSocket players: private arena, duel, targets, earned-wallet spins, reconnect and return',{timeout:60000},async t=>{
 const {server,wss}=makeService();server.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port,ws=base.replace('http:','ws:')+'/ws';
 t.after(async()=>{for(const c of wss.clients)c.terminate();await new Promise(r=>server.close(r));});
 const health=await (await fetch(base+'/health')).json();assert.equal(health.version,'3.0.0');assert.equal(health.arena,true);assert.deepEqual(health.stageGoals,[6087,12680,21308]);
 const a=await new Peer(ws).open(),b=await new Peer(ws).open(),c=await new Peer(ws).open();
 const A=await a.go({type:'create',name:'Ада'},'welcome'),B=await b.go({type:'join',code:A.code,name:'Борис'},'welcome'),C=await c.go({type:'create',name:'Отдельная комната'},'welcome');
 assert.notEqual(A.code,C.code);await a.go({type:'start'},m=>m.type==='update'&&m.state.started);await c.go({type:'start'},m=>m.type==='update'&&m.state.started);
 await c.go({type:'arena_enter'},arena(C.selfId,m=>m.zone==='arena'));
 await a.go({type:'arena_enter'},arena(A.selfId,m=>m.zone==='arena'));
 const denied=await a.go(addressed('arena_spin',{color:'red',wager:1}),'arena_error');assert.equal(denied.code,'NO_MONEY','cannot spin using unearned balance');
 await a.go({type:'arena_leave'},arena(A.selfId,m=>m.zone==='mine'));
 const minePose={type:'pose',x:0,y:1.95,z:31.1,yaw:.1,pitch:-.3,mode:0,level:1};a.send(minePose);await sleep(90);
 for(let i=0;i<4;i++){const hit=await a.go(act('hit',{tile:0}),m=>m.type==='update'&&m.event?.kind==='hit');if(i===3)assert.equal(hit.tiles.find(q=>q[0]===0)[1],1);await sleep(410);}
 const sale=await a.go(act('sell'),m=>m.type==='update'&&m.event?.kind==='sell');assert.equal(sale.state.inventories[A.selfId].money,2);assert.equal(sale.state.inventories[B.selfId].money,1);
 const aa=await a.go({type:'arena_enter'},arena(A.selfId,m=>m.zone==='arena')),bb=await b.go({type:'arena_enter'},arena(B.selfId,m=>m.zone==='arena'));
 assert.equal(aa.minePose.z,minePose.z);assert.equal(bb.players.filter(p=>p.zone==='arena').length,2);assert.equal(bb.inventories[A.selfId].money,2);
 const illegal=await a.go(act('hit',{tile:1}),'error');assert.equal(illegal.code,'IN_ARENA');
 assert.equal((await a.go(act('buy',{item:'dyn'}),'error')).code,'IN_ARENA');
 t.diagnostic('Arena has no monetary allowance, earning is by original fist mining + sale; arena prohibits mining/shop.');
 const mark=c.mark(),ma=b.mark();await sleep(100);a.send({type:'arena_pose',x:-3.8,z:0,yaw:-Math.PI/2,pitch:0});
 const peerPose=await b.wait(arena(B.selfId,m=>m.players.find(p=>p.id===A.selfId)?.x===-3.8),ma);assert.equal(peerPose.players.find(p=>p.id===A.selfId).y,1.95);
 await sleep(90);
 const invalidPos=await a.go({type:'arena_pose',x:99,z:99,yaw:0,pitch:0},arena(A.selfId,()=>true));assert.equal(invalidPos.players.find(p=>p.id===A.selfId).x,-3.8);
 const waiting=await a.go({type:'arena_join_game',game:'duel'},arena(A.selfId,m=>m.duel.status==='waiting'));assert.equal(waiting.duel.scores[A.selfId],0);
 const duel=await b.go({type:'arena_join_game',game:'duel'},arena(B.selfId,m=>m.duel.status==='active'));assert.equal(duel.duel.scores[A.selfId],0);
 const miss=await a.go(addressed('arena_throw',{game:'duel',yaw:0,pitch:0}),m=>m.type==='arena_event'&&m.kind==='throw');assert.equal(miss.hitId,null);
 for(let k=1;k<=5;k++){
   await sleep(580);const shot=addressed('arena_throw',{game:'duel',yaw:-Math.PI/2,pitch:0});const bm=b.mark();
   const hit=await a.go(shot,m=>m.type==='arena_event'&&m.kind==='hit'&&m.id===shot.id);
   assert.equal(hit.hitId,B.selfId);assert.equal(hit.score,k);
   const bh=await b.wait(m=>m.type==='arena_event'&&m.kind==='hit'&&m.id===shot.id,bm);assert.deepEqual(hit,bh);
   // A replay cannot score twice, even after the cooldown.
   if(k===1){await sleep(550);const ack=await a.go(shot,m=>m.type==='ack'&&m.id===shot.id);assert.equal(ack.duplicate,true);}
 }
 const over=await a.wait(arena(A.selfId,m=>m.duel.status==='finished'));assert.equal(over.duel.scores[A.selfId],5);assert.equal(over.duel.winner,A.selfId);
 const noMore=await a.go(addressed('arena_throw',{game:'duel',yaw:-Math.PI/2,pitch:0}),'arena_error');assert.equal(noMore.code,'WAITING');
 assert.equal(over.inventories[A.selfId].money,2);assert.equal(over.inventories[B.selfId].money,1);
 t.diagnostic('Duel: missed snowball scored zero, five validated hits, duplicate replay no points, consistent winner, no gifted coins.');
 const practice=await a.go({type:'arena_join_game',game:'targets'},arena(A.selfId,m=>m.targetGame.status==='active'));
 assert.equal(practice.targets.length,5);assert.ok(practice.targets.every(q=>q.ownerId===A.selfId));
 await b.go({type:'arena_join_game',game:'targets'},arena(B.selfId,m=>m.targetGame.status==='active'));
 const origin=practice.players.find(p=>p.id===A.selfId);
 for(let k=1;k<=5;k++){
   await sleep(570);const target=practice.targets[k-1],shot=addressed('arena_throw',{game:'targets',...aim(origin,target)});
   const hit=await a.go(shot,m=>m.type==='arena_event'&&m.kind==='target_hit'&&m.id===shot.id);assert.equal(hit.hitId,target.id);assert.equal(hit.score,k);
 }
 const done=await a.wait(arena(A.selfId,m=>m.targetGame.status==='finished'));assert.equal(done.targets.length,0);assert.equal(done.targetGame.score,5);
 const bState=await b.go({type:'arena_sync'},arena(B.selfId,()=>true));assert.equal(bState.targets.length,5);assert.equal(bState.targetGame.score,0);
 assert.equal(done.inventories[A.selfId].money,2);
 t.diagnostic('Personal targets: five validated 3D ray hits, all removed, other player has separate untouched targets, no gifted coins.');
 for(const args of [{color:'red',wager:-1},{color:'black',wager:.25},{color:'green',wager:3},{color:'other',wager:1}]){
   assert.equal((await a.go(addressed('arena_spin',args),'arena_error')).code,args.wager===3?'NO_MONEY':'BAD_WAGER');
 }
 const spin=addressed('arena_spin',{color:'red',wager:1}),bm=b.mark();const result=await a.go(spin,m=>m.type==='arena_event'&&m.kind==='spin'&&m.id===spin.id);
 const peer=await b.wait(m=>m.type==='arena_event'&&m.kind==='spin'&&m.id===spin.id,bm);assert.deepEqual(result,peer);assert.ok(Number.isInteger(result.number)&&result.number>=0&&result.number<37);
 const red=[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36],color=result.number===0?'green':red.includes(result.number)?'red':'black';assert.equal(result.color,color);assert.equal(result.payout,color==='red'?2:0);assert.equal(result.balance,2-1+result.payout);
 const ack=await a.go(spin,m=>m.type==='ack'&&m.id===spin.id);assert.equal(ack.duplicate,true);
 assert.equal((await a.go(addressed('arena_spin',{color:'red',wager:1}),'arena_error')).code,'COOLDOWN');
 const ac=await a.go({type:'arena_sync'},arena(A.selfId,()=>true));assert.equal(ac.inventories[A.selfId].money,result.balance);assert.equal(ac.inventories[B.selfId].money,1);
 assert.ok(!c.msg.slice(mark).some(m=>m.type==='arena_event'),'cross-room arena event isolation');
 t.diagnostic('Virtual roulette: invalid/fractional/excess stake denied, secure 0–36 outcome and exact payout, same broadcast, cooldown, dedupe, room isolation.');
 const dis=b.mark(),closed=once(a.ws,'close');a.ws.close();await closed;await b.wait(m=>m.type==='arena_state'&&m.players.some(p=>p.id===A.selfId&&!p.connected),dis);
 const a2=await new Peer(ws).open();const reconnect=await a2.go({type:'join',code:A.code,token:A.token,name:'Ада'},'welcome');assert.equal(reconnect.selfId,A.selfId);
 const restored=await a2.wait(arena(A.selfId,m=>m.zone==='arena'));assert.equal(restored.targetGame.status,'finished');assert.equal(restored.targetGame.score,5);assert.deepEqual(restored.lastSpin,result);assert.equal(restored.inventories[A.selfId].money,result.balance);
 assert.equal(restored.minePose.z,31.1);
 const out=await a2.go({type:'arena_leave'},arena(A.selfId,m=>m.zone==='mine'));assert.deepEqual(out.minePose,restored.minePose);
 const resumeMine=await a2.go({type:'sync'},'welcome');assert.equal(resumeMine.state.cleared,1);assert.equal(resumeMine.state.goal,6087);assert.equal(resumeMine.state.inventories[A.selfId].money,result.balance);
 t.diagnostic('Reconnect recovered private arena state, final practice, exact roulette ledger, saved mine pose. Leaving returns to unchanged full volcano progression.');
});
test('full-clear transition closes arena before old-stage update and preserves both wallets',()=>{
 const {qa:q}=require('../server.js'),{initPlayer}=require('../arena-server.js');
 const makeSocket=()=>({readyState:1,bufferedAmount:0,msg:[],send(str){this.msg.push(JSON.parse(str));}});
 for(const level of [1,2,3]){
   const r=q.makeRoom('ARBND'+level),a=q.makePlayer('p1','А',makeSocket()),b=q.makePlayer('p2','Б',makeSocket());
   r.started=true;r.level=level;r.members.set(a.id,a);r.members.set(b.id,b);
   const layers=1+2*level,goal=q.GOAL[level],target=q.MAP[level][0];
   for(const tile of q.MAP[level])r.damage.set(tile.id,tile===target?[layers-1,q.life(level,target,layers-1)-1]:[layers,0]);
   r.cleared=goal-1;r.milestone=9;
   a.zone='arena';const ap=initPlayer(a);ap.game='targets';ap.targetStatus='active';ap.targetScore=2;
   a.inv.money=53;b.inv.money=21;b.pose={x:target.x+.5,y:target.y+.8,z:target.z};
   q.applyAction(r,b,act('hit',{tile:0,level}));
   assert.equal(a.zone,'mine');assert.equal(ap.targetStatus,'idle');assert.equal(ap.targetScore,0);
   const stateIdx=a.socket.msg.findIndex(m=>m.type==='arena_state'&&m.zone==='mine'),updateIdx=a.socket.msg.findIndex(m=>m.type==='update');
   assert.ok(stateIdx>=0&&updateIdx>stateIdx,'arena close arrives before ordinary stage transition');
   assert.equal(b.inv.money,21);assert.equal(a.inv.money,53+Math.max(1,Math.floor(layers*q.PRICE[target.b]*q.VALUE[level]*.25)));
   assert.ok(level===3?r.won:r.level===level+1);
 }
});

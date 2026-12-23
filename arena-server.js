'use strict';
// Private, room-scoped recreational arena. Only virtual game coins participate.
const {randomInt} = require('node:crypto');
const RED=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const TARGETS=[[-5,2,-8],[-2.5,2.6,-10],[0,1.65,-9],[2.5,2.9,-10],[5,2.1,-8]];
const TYPES=new Set(['arena_enter','arena_leave','arena_pose','arena_join_game','arena_exit_game','arena_throw','arena_spin','arena_sync']);
const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const angle=a=>Math.atan2(Math.sin(a),Math.cos(a));
function spawn(id){return {x:id==='p1'?-4:4,y:1.95,z:0,yaw:0,pitch:0};}
function initPlayer(p){p.zone??='mine';p.arena??={pose:spawn(p.id),game:'idle',targets:[],targetStatus:'idle',targetScore:0,lastPose:0,lastThrow:0,lastSpin:0,lastSpinResult:null,lastChange:0};return p.arena;}
function initRoom(r){return r.duel??={status:'idle',scores:{p1:0,p2:0},winner:null};}
const isArena=p=>p.zone==='arena';
function duelParticipants(r){return [...r.members.values()].filter(p=>isArena(p)&&initPlayer(p).game==='duel');}
function duelStatus(r){const match=initRoom(r);return match.status==='active'&&duelParticipants(r).filter(p=>p.socket).length<2?'waiting':match.status;}
function updateDuel(r){
  const d=initRoom(r),all=duelParticipants(r);if(d.status==='finished')return;
  d.status=all.length===2?(all.every(p=>p.socket)?'active':'waiting'):all.length?'waiting':'idle';
}
function resetDuel(r){r.duel={status:'idle',scores:{p1:0,p2:0},winner:null};updateDuel(r);}
function leaveGame(r,p){const a=initPlayer(p),old=a.game;a.game='idle';a.targetStatus='idle';a.targetScore=0;a.targets=[];if(old==='duel')resetDuel(r);}
function snapshot(r,p){
  const duel=initRoom(r),a=initPlayer(p);
  return {type:'arena_state',selfId:p.id,zone:p.zone,level:r.level,
    minePose:{...p.pose},lastSpin:a.lastSpinResult?{...a.lastSpinResult}:null,
    players:[...r.members.values()].map(m=>{const x=initPlayer(m);return {id:m.id,name:m.name,color:m.color,connected:!!m.socket,zone:m.zone,...x.pose,game:x.game,score:x.game==='duel'?(duel.scores[m.id]||0):x.targetScore};}),
    duel:{status:duelStatus(r),scores:{...duel.scores},winner:duel.winner},
    targets:a.game==='targets'?a.targets.map(t=>({...t})):[],
    targetGame:{status:a.targetStatus,score:a.targetScore,total:5},
    inventories:Object.fromEntries([...r.members].map(([id,m])=>[id,m.inv]))};
}
// Ray against a precise 3D sphere, computed entirely here from the last validated
// arena pose. Nearest intersection wins; there is no client-provided target ID.
function intersect(from,direction,center,radius,max=22){
 const vx=center.x-from.x,vy=center.y-from.y,vz=center.z-from.z;
 const dot=vx*direction.x+vy*direction.y+vz*direction.z;
 if(dot<0||dot>max+radius)return null;
 const d2=vx*vx+vy*vy+vz*vz-dot*dot;
 if(d2>radius*radius)return null;
 const t=Math.max(0,dot-Math.sqrt(Math.max(0,radius*radius-d2)));return t<=max?t:null;
}
function createArena({send,presence,update,seen,remember,roomIdLimit}){
 function state(r,p){send(p.socket,snapshot(r,p));}
 function states(r,arenaOnly=false){for(const p of r.members.values())if(!arenaOnly||isArena(p))state(r,p);}
 function event(r,obj){for(const p of r.members.values())if(isArena(p))send(p.socket,{type:'arena_event',...obj});}
 function fault(r,p,code,message,id,refresh=false){send(p.socket,{type:'arena_error',code,message,...(typeof id==='string'?{id}:{})});if(refresh)state(r,p);}
 function changed(r){updateDuel(r);presence(r);states(r);}
 function enter(r,p){
   if(!r.started)return fault(r,p,'NOT_PLAYING','Сначала начните экспедицию');
   const a=initPlayer(p);if(isArena(p)){state(r,p);return;}
   p.zone='arena';a.pose=spawn(p.id);a.lastPose=Date.now();a.lastChange=a.lastPose;leaveGame(r,p);changed(r);
 }
 function leave(r,p){if(!isArena(p)){state(r,p);return;}leaveGame(r,p);p.zone='mine';initPlayer(p).lastChange=Date.now();changed(r);}
 function disconnected(r,p,explicit=false){
   if(explicit){leaveGame(r,p);p.zone='mine';}
   updateDuel(r);states(r);
 }
 function connected(r,p){initPlayer(p);updateDuel(r);states(r);}
 function endStage(r){
   if(![...r.members.values()].some(isArena))return;
   for(const p of r.members.values()){leaveGame(r,p);p.zone='mine';}
   resetDuel(r);changed(r);
 }
 function handle(r,p,m){
   if(!TYPES.has(m.type))return false;
   const a=initPlayer(p),now=Date.now(),id=m.id,bad=(c,msg,refresh=false)=>fault(r,p,c,msg,id,refresh);
   if(m.type==='arena_sync'){state(r,p);return true;}
   if(m.type==='arena_enter'){enter(r,p);return true;}
   if(m.type==='arena_leave'){leave(r,p);return true;}
   if(!isArena(p)){bad('NOT_IN_ARENA','Сначала войдите на арену',true);return true;}
   if(m.type==='arena_pose'){
     if(now-a.lastPose<65)return true;
     const {x,z,yaw,pitch}=m;
     if(!finite(x,-12,12)||!finite(z,-12,12)||!finite(yaw,-1e6,1e6)||!finite(pitch,-Math.PI/2,Math.PI/2)){state(r,p);return true;}
     // Modest burst allowance absorbs normal frame jitter but cannot teleport a
     // competitor across the rink. Never trust a client's height or timestamp.
     const dt=Math.min(1,Math.max(.065,(now-a.lastPose)/1000)),move=Math.hypot(x-a.pose.x,z-a.pose.z),max=8*dt+.65;
     if(move>max){state(r,p);return true;}
     a.pose={x,y:1.95,z,yaw:angle(yaw),pitch};a.lastPose=now;states(r,true);return true;
   }
   if(m.type==='arena_exit_game'){leaveGame(r,p);states(r,true);return true;}
   if(m.type==='arena_join_game'){
     if(m.game!=='duel'&&m.game!=='targets'){bad('BAD_GAME','Неизвестная игра');return true;}
     if(m.game==='duel'){
       let d=initRoom(r);
       if(a.game==='duel'&&d.status!=='finished'){states(r,true);return true;}
       if(d.status==='finished'){for(const member of duelParticipants(r))initPlayer(member).game='idle';resetDuel(r);}
       leaveGame(r,p);a.game='duel';updateDuel(r);
     }else{
       if(a.game==='targets'&&a.targetStatus==='active'){state(r,p);return true;}
       leaveGame(r,p);a.game='targets';a.targetStatus='active';a.targetScore=0;
       a.targets=TARGETS.map(([x,y,z],i)=>({id:'t'+(i+1),ownerId:p.id,x,y,z,radius:.65}));
     }
     states(r,true);return true;
   }
   if(typeof id!=='string'||!id.length||id.length>96){bad('BAD_ID','Некорректный номер действия');return true;}
   if(seen(p,id)){send(p.socket,{type:'ack',id,duplicate:true});state(r,p);return true;}
   if(roomIdLimit(p,id)){bad('TOO_MANY_IDS','Достигнут лимит действий экспедиции');return true;}
   if(m.type==='arena_spin'){
     const color=m.color,bet=m.wager,v=p.inv;
     if(!['red','black','green'].includes(color)||!Number.isSafeInteger(bet)||bet<1||bet>1000000){bad('BAD_WAGER','Выберите цвет и целое количество игровых монет от 1 до 1 000 000',true);return true;}
     if(now-a.lastSpin<2500){bad('COOLDOWN','Подождите, пока завершится вращение',true);return true;}
     if(!Number.isSafeInteger(v.money)||v.money<bet||v.money>Number.MAX_SAFE_INTEGER-bet*36){bad('NO_MONEY','Недостаточно заработанных игровых монет или кошелёк заполнен',true);return true;}
     const number=randomInt(37),result=number===0?'green':RED.has(number)?'red':'black';
     const payout=result===color?bet*(result==='green'?36:2):0;
     // Mutate synchronously, record ID before emitting any result. No real money.
     v.money=v.money-bet+payout;a.lastSpin=now;remember(p,id);
     const outcome={kind:'spin',by:p.id,id,number,color:result,betColor:color,wager:bet,payout,balance:v.money};a.lastSpinResult={type:'arena_event',...outcome};
     update(r,{...outcome,kind:'arena_spin'},[]);
     event(r,outcome);states(r);return true;
   }
   if(m.type==='arena_throw'){
     if(m.game!==a.game||!['duel','targets'].includes(a.game)){bad('BAD_GAME','Выберите активную мини-игру',true);return true;}
     const d=initRoom(r);
     if(a.game==='duel'&&duelStatus(r)!=='active'){bad('WAITING','Ожидаем второго участника',true);return true;}
     if(a.game==='targets'&&a.targetStatus!=='active'){bad('GAME_FINISHED','Начните новый раунд',true);return true;}
     if(!finite(m.yaw,-1e6,1e6)||!finite(m.pitch,-Math.PI/2,Math.PI/2)){bad('BAD_AIM','Некорректное направление броска');return true;}
     if(now-a.lastThrow<540){bad('COOLDOWN','Снежок ещё не готов');return true;}
     a.lastThrow=now;remember(p,id);
     const from={x:a.pose.x,y:a.pose.y,z:a.pose.z},yaw=angle(m.yaw),pitch=m.pitch,dir={x:-Math.sin(yaw)*Math.cos(pitch),y:Math.sin(pitch),z:-Math.cos(yaw)*Math.cos(pitch)};
     let hitId=null,closest=22;
     if(a.game==='duel'){
       const other=duelParticipants(r).find(q=>q!==p&&q.socket);
       if(other){const point=initPlayer(other).pose;for(const y of [1.05,1.65,2.0]){const t=intersect(from,dir,{x:point.x,y,z:point.z},.72);if(t!==null&&t<closest){hitId=other.id;closest=t;}}}
     }else{
       for(const t of a.targets){const hit=intersect(from,dir,t,t.radius);if(hit!==null&&hit<closest){hitId=t.id;closest=hit;}}
     }
     const shot={kind:'throw',by:p.id,id,game:a.game,from,to:{x:from.x+dir.x*closest,y:from.y+dir.y*closest,z:from.z+dir.z*closest},hitId};
     event(r,shot);
     if(hitId&&a.game==='duel'){
       d.scores[p.id]++;event(r,{...shot,kind:'hit',score:d.scores[p.id]});
       if(d.scores[p.id]===5){d.status='finished';d.winner=p.id;event(r,{...shot,kind:'duel_end',score:5,winner:p.id});}
     }else if(hitId){
       a.targets=a.targets.filter(t=>t.id!==hitId);a.targetScore++;event(r,{...shot,kind:'target_hit',score:a.targetScore});
       if(a.targetScore===5){a.targetStatus='finished';event(r,{...shot,kind:'targets_end',score:5});}
     }
     states(r,true);return true;
   }
   return true;
 }
 return {handle,state,states,connected,disconnected,endStage,snapshot};
}
module.exports={createArena,initPlayer,isArena};

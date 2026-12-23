'use strict';
// No accounts or shared secrets. One process owns every room and serializes its mutations.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const gzip = require('node:util').promisify(require('node:zlib').gzip);
const crypto = require('node:crypto');
const {WebSocketServer,WebSocket} = require('ws');
const {createArena,initPlayer,isArena}=require('./arena-server');
const ROOT = __dirname;
const MIME={'.html':'text/html; charset=utf-8','.webmanifest':'application/manifest+json','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.webp':'image/webp','.ico':'image/x-icon','.svg':'image/svg+xml','.ogg':'audio/ogg','.mp3':'audio/mpeg','.woff2':'font/woff2','.jpg':'image/jpeg'};
const PACKS=[[14,0],[32,32],[70,155],[150,650],[320,2100],[650,5400],[1250,12500],[2500,25000],[4000,120000],[6500,360000],[10000,900000],[16000,1750000]];
const COST=[0,20,90,250,700,1650,3800,8000,16500,31000,63000,185000,485000,1050000,2400000,4600000,6900000];
const FORCE=[1,3,6,12,24,50,92,180,380,740,1500,3500,6800,12500,28500,56000,115000],DELAY=[.39,.34,.29,.29,.27,.16,.14,.12,.115,.1,.085,.1,.095,.09,.09,.085,.08],RADIUS=[0,0,0,0,0,0,1.54,1.98,2.25,2.9,3.4,3.4,3.75,4,4.15,4.35,4.65],REACH=[2.9,3.2,3.5,3.8,4.2,4.4,4.8,5.4,6,7.2,8.6,9,9,9.5,10,11,12];
const SKILLS=[[80,520,4500,42000,320000,1650000],[65,460,3600,39000,250000,1450000],[175,1050,6600,52000,380000,1850000]];
const POW=[1,1.3,1.65,2,2.5,3.1,4],SPD=[1,1.15,1.32,1.5,1.75,2,2.35],AREA=[0,1.48,1.9,2.28,2.64,3,3.4];
const VALUE=[0,1,4,10],PRICE=[2,5,12,26,55,110];
const LIFE=[[],[4,22,112],[16,24,36,58,87],[18,28,43,62,82,110,147]],BAND=[[],[1,4,15,55,180,560],[1,2,4,7,11,17],[1,2,3,5,8,12]];
const COLORS=['#67d8ff','#ffae65'], RECOVER_MS=120000;
function terrain(r,a){const t=Math.max(0,Math.min(1,(30-r)/25.56));return 24*(.65*t+.35*t*t)+Math.sin(Math.PI*t)*(1.62*Math.sin(a*6+t*2)+.8*Math.cos(a*11)+.45*Math.sin(a*19+t*3));}
function makeMap(level){
 const rows=18+6*level,step=25.56/rows,layers=1+2*level,tiles=[],rowList=[];
 for(let j=0;j<rows;j++){const rr=30-step*j-step/2,n=Math.round(2*Math.PI*rr/1.28),row=[];for(let k=0;k<n;k++){const a=2*Math.PI*(k+.5*(j%2))/n,t={id:tiles.length,x:rr*Math.sin(a),y:terrain(rr,a)+.68,z:rr*Math.cos(a),b:Math.floor(j*6/rows)};tiles.push(t);row.push(t);}rowList.push(row);}
 for(let k=0;k<12;k++){const row=rowList[Math.min(rows-1,Math.round(k*(rows-1)/11))],t=row[k?Math.floor(row.length*((k*.61803+level*.147)%1)):0];t.relic=(level-1)*12+k;t.depth=k===0?1:1+(k*7+Math.floor(k/2))%layers;}
 return tiles;
}
const MAP=[[],makeMap(1),makeMap(2),makeMap(3)];
// Same geometry, every tile and layer from the original single-player expedition.
const GOAL=MAP.map((tiles,level)=>tiles.length*(1+2*level));
const HP_FACTOR=[0,1,480,5800];
const life=(level,t,l)=>LIFE[level][l]*BAND[level][t.b]*HP_FACTOR[level];
const isVein=(id,level)=>id>0&&(Math.imul(id+97*level,37)>>>0)%113===7;
const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const validInt=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function newInventory(){return {money:0,load:0,value:0,gear:0,pack:0,dyn:0,launcher:false,rounds:0,sold:0,skills:[0,0,0]};}
function cleanName(v){return (typeof v==='string'?v:'').normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>&"']/g,'').trim().slice(0,22)||'Геолог';}
const spawnPose=id=>({x:id==='p1'?-.95:.95,y:1.95,z:31.35,yaw:id==='p1'?-.12:.12,pitch:-.30,mode:0});
function makePlayer(id,name,socket){return {id,name:cleanName(name),socket,color:COLORS[id==='p1'?0:1],token:crypto.randomBytes(24).toString('base64url'),inv:newInventory(),pose:spawnPose(id),seen:new Set(),seqByPage:new Map(),nextHit:0,nextBlast:0,lastPose:0,lastCursor:0,absentAt:0};}
function safeSend(ws,obj){
 if(!ws||ws.readyState!==WebSocket.OPEN)return;
 // Avoid silently dropping an authoritative delta. An abnormally slow socket
 // reconnects and receives the full state rather than growing a send backlog.
 if(ws.bufferedAmount>=1024*1024){ws.terminate?.();return;}
 try{ws.send(JSON.stringify(obj));}catch{ws.terminate?.();}
}
function err(ws,code,message,id){safeSend(ws,{type:'error',code,message,...(typeof id==='string'?{id}:{})});}
const players=r=>[...r.members.values()].map(p=>({id:p.id,name:p.name,color:p.color,connected:!!p.socket,zone:(initPlayer(p),p.zone),...(p.lastPose&&!isArena(p)?{pose:{...p.pose}}:{})}));
function snapshot(r,full=false){const state={level:r.level,started:r.started,won:r.won,goal:GOAL[r.level],cleared:r.cleared,milestone:r.milestone,rev:r.rev,found:[...r.found],inventories:Object.fromEntries([...r.members].map(([id,p])=>[id,p.inv]))};if(full)state.damage=Object.fromEntries(r.damage);return state;}
function broadcast(r,msg,except=null){for(const p of r.members.values())if(p!==except)safeSend(p.socket,msg);}
function presence(r){broadcast(r,{type:'presence',hostId:r.hostId,players:players(r)});}
function welcome(r,p){safeSend(p.socket,{type:'welcome',code:r.code,token:p.token,selfId:p.id,hostId:r.hostId,players:players(r),state:snapshot(r,true)});for(const other of r.members.values())if(other!==p&&other.socket&&!isArena(other)&&!isArena(p))safeSend(p.socket,{type:'pose',id:other.id,...other.pose});arena.connected(r,p);}
function update(r,event,tiles=[],full=false){r.rev++;broadcast(r,{type:'update',state:snapshot(r,full),tiles,event});if(event.kind!=='arena_spin'&&[...r.members.values()].some(isArena))arena.states(r,true);}
function spend(inv,price,change){if(!Number.isFinite(price)||price<0)return 'Недоступный товар';if(inv.money<price)return 'Не хватает монет';inv.money-=price;change();return null;}
function buy(v,item,idx,level){
 if(item==='gear'&&idx===v.gear+1&&idx<=7+3*level)return spend(v,COST[idx],()=>v.gear=idx);
 if(item==='pack'&&idx===v.pack+1&&idx<=5+2*level)return spend(v,PACKS[idx][1],()=>v.pack=idx);
 if(item==='skill'&&validInt(idx,0,2)&&v.skills[idx]<[0,3,5,6][level])return spend(v,SKILLS[idx][v.skills[idx]],()=>v.skills[idx]++);
 if(item==='dyn')return spend(v,160*VALUE[level],()=>v.dyn+=3);
 if(item==='launcher'&&!v.launcher)return spend(v,6400,()=>{v.launcher=true;v.rounds+=8;});
 if(item==='rounds'&&v.launcher)return spend(v,700*VALUE[level],()=>v.rounds+=6);
 return 'Недоступный товар';
}
// The browser sends one unique page nonce plus a strictly increasing base-36 counter.
// Retain a high-water mark instead of evicting old accepted IDs (which could replay).
function ordinal(id){const m=/^([A-Za-z0-9-]{8,70}):([a-z0-9]{1,9})$/.exec(id);return m?[m[1],parseInt(m[2],36)]:null;}
function seen(p,id){const k=ordinal(id);return k?(p.seqByPage.has(k[0])&&k[1]<=p.seqByPage.get(k[0])):p.seen.has(id);}
function roomIdLimit(p,id){const k=ordinal(id);return k?(!p.seqByPage.has(k[0])&&p.seqByPage.size>=128):p.seen.size>=4096;}
function remember(p,id){const k=ordinal(id);if(k)p.seqByPage.set(k[0],k[1]);else p.seen.add(id);}
const arena=createArena({send:safeSend,presence,update,seen,remember,roomIdLimit});
function applyAction(r,p,m){
 const ws=p.socket, id=m.id;const fail=(c,s)=>err(ws,c,s,id);
 if(typeof id!=='string'||!id.length||id.length>96)return fail('BAD_ID','Некорректный номер действия');
 if(isArena(p))return fail('IN_ARENA','Вернитесь с арены, чтобы работать на вулкане');
 if(seen(p,id)){safeSend(ws,{type:'ack',id,duplicate:true});return;}
 if(!r.started)return fail('NOT_PLAYING','Экспедиция ещё не началась');
 if(m.level!==r.level)return fail('STALE_LEVEL','Этап уже изменился');
 if(roomIdLimit(p,id))return fail('TOO_MANY_IDS','Достигнут лимит сессий этой экспедиции');
 const v=p.inv,kind=m.kind,now=Date.now(),event={kind,by:p.id,id};
 if(kind==='sell'){if(!v.load)return fail('EMPTY_BAG','Рюкзак пуст');event.amount=v.value;v.money+=v.value;v.sold+=v.load;v.load=0;v.value=0;remember(p,id);return update(r,event);}
 if(kind==='buy'){const reason=buy(v,m.item,m.index,r.level);if(reason)return fail(reason==='Не хватает монет'?'NO_MONEY':'BAD_ITEM',reason);event.item=m.item;event.index=m.index;remember(p,id);return update(r,event);}
 if(kind!=='hit'&&kind!=='blast')return fail('BAD_ACTION','Неизвестное действие');
 if(r.won)return fail('NOT_PLAYING','Экспедиция завершена');
 const map=MAP[r.level],layers=1+2*r.level;
 if(!validInt(m.tile,0,map.length-1))return fail('BAD_TILE','Выберите участок льда');
 const target=map[m.tile];if((r.damage.get(target.id)?.[0]||0)>=layers)return fail('NO_ICE','Этот лёд уже снят');
 if(v.load>=PACKS[v.pack][0])return fail('BAG_FULL','Рюкзак полон. Продайте лёд у Фёдора');
 const blast=kind==='blast',mode=blast?m.mode:0;if(blast&&mode!==1&&mode!==2)return fail('BAD_MODE','Неподходящий инструмент');
 const reach=blast?(mode===1?42:68):(REACH[v.gear]+.42*v.skills[2]+2.0);
 if(dist(p.pose,target)>reach)return fail('OUT_OF_RANGE','Подойдите ближе ко льду');
 if(now<(blast?p.nextBlast:p.nextHit))return fail('COOLDOWN','Инструмент ещё не готов');
 if(blast&&((mode===1&&v.dyn<1)||(mode===2&&(!v.launcher||v.rounds<1))))return fail('NO_AMMO','Нет боезапаса');
 const last=r.lastStrike.get(target.id),team=!blast&&last&&last.id!==p.id&&now-last.at<700;
 const power=Math.ceil(Math.max(FORCE[v.gear]+v.skills[0],Math.ceil(FORCE[v.gear]*POW[v.skills[0]]))*(team?1.25:1));
 const radius=blast?(mode===1?2.6:4):(RADIUS[v.gear]?RADIUS[v.gear]+.29*v.skills[2]:AREA[v.skills[2]]);
 if(blast){v[mode===1?'dyn':'rounds']--;p.nextBlast=now+650;}else{p.nextHit=now+Math.max(48,Math.floor(DELAY[v.gear]/SPD[v.skills[1]]*1000)-16);r.lastStrike.set(target.id,{id:p.id,at:now});}
 const touched=[],partner=[...r.members.values()].find(o=>o!==p),targets=radius?[target,...map.filter(t=>t!==target&&dist(t,target)<=radius)]:[target];let amount=0,teamCoins=0,layersCleared=0,veins=0,veinCoins=0;
 for(const t of targets){
   let [l,hp]=r.damage.get(t.id)||[0,0];if(l>=layers)continue;
   hp+=power;
   if(blast||hp>=life(r.level,t,l)){
    const count=Math.min(blast?mode:1,layers-l);let ore=0;
    for(let q=0;q<count;q++){ore+=1+l;l++;}layersCleared+=count;r.cleared+=count;hp=0;
    // The original allows one legal swing/explosion to exceed pack capacity;
    // the next mining action is blocked until everything is sold.
    let value=ore*PRICE[t.b]*VALUE[r.level];
    if(l===layers&&isVein(t.id,r.level)){const extra=3*PRICE[t.b]*VALUE[r.level];value+=extra;veins++;veinCoins+=extra;}
    v.load+=ore;v.value+=value;amount+=ore;
    if(partner&&ore)teamCoins+=Math.max(1,Math.floor(value*.25));
    if(t.relic!==undefined&&l>=t.depth)r.found.add(t.relic);
   }
   r.damage.set(t.id,[l,hp]);touched.push([t.id,l,hp]);
 }
 if(partner)partner.inv.money+=teamCoins;
 Object.assign(event,{tile:target.id,mode,amount,teamCoins,power,team:!!team,layersCleared,veins,veinCoins});remember(p,id);
 // Replenish earned explosives only at the original 10–90% milestones.
 const milestone=Math.min(9,Math.floor(r.cleared*10/GOAL[r.level]));
 if(milestone>r.milestone){const earned=milestone-r.milestone;r.milestone=milestone;event.milestone=milestone;event.supplies=earned;
   for(const member of r.members.values()){member.inv.dyn+=3*earned;if(member.inv.launcher)member.inv.rounds+=2*earned;}
 }
 // No target quota, no artificial stage shortcut. A second explicit full-map
 // check guards the transition if the tally and the actual tile state ever drift.
 if(r.cleared===GOAL[r.level]&&r.damage.size===map.length&&map.every(t=>r.damage.get(t.id)?.[0]===layers)){
   const old=r.level;event.oldLevel=old;event.completedGoal=GOAL[old];
   arena.endStage(r);
   if(old<3){
     for(const member of r.members.values()){member.pose=spawnPose(member.id);member.lastPose=0;member.nextHit=member.nextBlast=0;}
     r.level++;r.cleared=0;r.milestone=0;r.damage.clear();r.lastStrike.clear();event.levelChanged=true;return update(r,event,[],true);
   }
   r.won=true;event.won=true;return update(r,event,touched,true);
 }
 update(r,event,touched);
}
// Small text assets are compressed once per file version; original audio stays seekable.
const textCache=new Map();
function acceptsGzip(header=''){return header.split(',').some(part=>{const [name,...params]=part.trim().split(';');return name==='gzip'&&!params.some(p=>/^\s*q\s*=\s*0(?:\.0*)?\s*$/.test(p));});}
async function staticFile(req,res,file){
 let st;try{st=await fs.promises.stat(file);}catch{res.writeHead(404);res.end();return;}
 if(!st.isFile()){res.writeHead(404);res.end();return;}
 const ext=path.extname(file),audio=ext==='.mp3'||ext==='.ogg',textFile=['.html','.js','.css','.svg','.json'].includes(ext);
 const etag='W/"'+st.size.toString(16)+'-'+Math.floor(st.mtimeMs).toString(16)+'"';
 const h={'Content-Type':MIME[ext]||'application/octet-stream','Cache-Control':ext==='.html'?'no-cache':audio?'public, max-age=86400':'public, max-age=60','ETag':etag,'Last-Modified':st.mtime.toUTCString()};
 if(textFile)h.Vary='Accept-Encoding';if(audio)h['Accept-Ranges']='bytes';
 if(req.headers['if-none-match']===etag){res.writeHead(304,h);res.end();return;}
 let start=0,end=st.size-1,status=200;
 if(audio&&req.headers.range){const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);let ok=!!m&&(m[1]||m[2]);if(ok){if(!m[1])start=Math.max(0,st.size-Number(m[2]));else start=Number(m[1]);end=m[1]&&m[2]?Math.min(st.size-1,Number(m[2])):st.size-1;ok=Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>=start&&start<st.size;}if(!ok){res.writeHead(416,{...h,'Content-Range':'bytes */'+st.size});res.end();return;}status=206;h['Content-Range']='bytes '+start+'-'+end+'/'+st.size;}
 if(textFile&&st.size>=2048&&st.size<=2*1024*1024&&acceptsGzip(req.headers['accept-encoding'])){
   let cached=textCache.get(file);if(!cached||cached.etag!==etag){cached={etag,result:fs.promises.readFile(file).then(buf=>gzip(buf,{level:5}))};textCache.set(file,cached);}
   try{const gz=await cached.result;h['Content-Encoding']='gzip';h['Content-Length']=gz.length;res.writeHead(200,h);res.end(req.method==='HEAD'?undefined:gz);return;}catch{textCache.delete(file);}
 }
 h['Content-Length']=Math.max(0,end-start+1);res.writeHead(status,h);
 if(req.method==='HEAD'||!st.size){res.end();return;}
 const stream=fs.createReadStream(file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
}
function makeRoom(code){return {code,hostId:'p1',members:new Map(),started:false,won:false,level:1,cleared:0,milestone:0,rev:0,damage:new Map(),found:new Set(),lastStrike:new Map()};}
function makeService(options={}){
 const rooms=new Map(),links=new WeakMap(), maxRooms=options.maxRooms||160;
 const server=http.createServer((req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{Allow:'GET, HEAD'});res.end();return;}
  let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);}catch{res.writeHead(400);res.end();return;}
  if(pathname==='/health'||pathname==='/healthz'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(req.method==='HEAD'?'':JSON.stringify({ok:true,service:'volcano-coop',version:'3.0.0',progression:'full',arena:true,stageGoals:GOAL.slice(1)}));return;}
  if(pathname==='/')pathname='/index.html';
  const exact=['/index.html','/coop.js','/game-coop.js','/arena.js','/arena.css','/arena-client.js','/arena-visuals.js','/arena-visuals.css','/arena-scene.js','/coop.css','/visuals.js','/visuals.css','/favicon.ico','/manifest.webmanifest'];
  if(pathname.includes('..')||!((exact.includes(pathname))||/^\/(?:coop|volcano-coop|volcano-client|game-client|lobby|net|online)[\w.-]*\.(?:js|css)$/.test(pathname)||/^\/(assets|public)\/(?:[a-zA-Z0-9_-]+\/)*[\w.-]+\.(?:js|css|png|jpe?g|webp|ico|svg|ogg|mp3|woff2|json)$/.test(pathname))){res.writeHead(404);res.end();return;}
  staticFile(req,res,path.join(ROOT,pathname.slice(1))).catch(()=>{if(!res.headersSent)res.writeHead(500);res.end();});
 });
 const wss=new WebSocketServer({noServer:true,clientTracking:true,maxPayload:4096,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{
   let myPath;try{myPath=new URL(req.url,'http://localhost').pathname;}catch{socket.destroy();return;}
   if(myPath!=='/ws'||wss.clients.size>=512){socket.destroy();return;}
   if(req.headers.origin){try{if(new URL(req.headers.origin).host!==req.headers.host){socket.destroy();return;}}catch{socket.destroy();return;}}
   wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
 });
 function closeRoom(r,message){rooms.delete(r.code);for(const p of r.members.values())if(p.socket){const ws=p.socket;p.socket=null;links.delete(ws);safeSend(ws,{type:'closed',message});ws.close(1000,'room closed');}}
 function detach(ws,explicit=false){
   const link=links.get(ws);if(!link)return;links.delete(ws);const {r,p}=link;if(p.socket!==ws)return;p.socket=null;p.absentAt=Date.now();
   if(explicit&&p.id==='p1')return closeRoom(r,'Организатор закрыл комнату');
   if(explicit)r.members.delete(p.id);arena.disconnected(r,p,explicit);presence(r);
 }
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
 function code(){let n;do{const b=crypto.randomBytes(6);n=[...b].map(x=>alphabet[x%32]).join('');}while(rooms.has(n));return n;}
 wss.on('connection',ws=>{
   let last=Date.now(),budget=90;ws.alive=true;ws.opened=last;ws.on('error',()=>{});ws.on('pong',()=>ws.alive=true);
   ws.on('close',()=>detach(ws));ws.on('message',(buf,isBinary)=>{
     const now=Date.now();budget=Math.min(90,budget+(now-last)*.05);last=now;if(budget<1){ws.close(1008,'slow down');return;}budget--;
     if(isBinary)return err(ws,'BAD_MESSAGE','Требуется JSON');let m;try{m=JSON.parse(buf);}catch{return err(ws,'BAD_MESSAGE','Некорректные данные');}if(!m||typeof m!=='object'||Array.isArray(m))return err(ws,'BAD_MESSAGE','Некорректные данные');
     const link=links.get(ws);
     if(!link){
       if(m.type==='create'){
         if(rooms.size>=maxRooms)return err(ws,'BUSY','Сервер занят, попробуйте позже');
         const r=makeRoom(code());const p=makePlayer('p1',m.name,ws);r.members.set(p.id,p);rooms.set(r.code,r);links.set(ws,{r,p});welcome(r,p);return;
       }
       if(m.type==='join'){
         const c=typeof m.code==='string'?m.code.trim().toUpperCase():'';const r=rooms.get(c);if(!r)return err(ws,'ROOM_NOT_FOUND','Комната не найдена или уже закрыта');
         let p;
         if(m.token!=null&&m.token!==''){p=[...r.members.values()].find(q=>q.token===m.token);if(!p)return err(ws,'BAD_TOKEN','Сессия не найдена. Войдите заново');if(p.socket&&p.socket!==ws){const old=p.socket;links.delete(old);old.close(4001,'session resumed');}p.socket=ws;p.absentAt=0;}
         else {if(r.members.size>=2)return err(ws,'ROOM_FULL','В комнате уже два игрока');p=makePlayer('p2',m.name,ws);r.members.set(p.id,p);}
         links.set(ws,{r,p});welcome(r,p);presence(r);return;
       }
       return err(ws,'NO_ROOM','Сначала создайте комнату или войдите по коду');
     }
     const {r,p}=link;
     if(m.type==='leave'){detach(ws,true);ws.close(1000,'left');return;}
     if(m.type==='start'){if(p.id!==r.hostId)return err(ws,'HOST_ONLY','Начать может только создатель комнаты');if(!r.started){r.started=true;update(r,{kind:'start',by:p.id},[],true);}return;}
     if(m.type==='sync'){welcome(r,p);return;}
     if(m.type==='action'){applyAction(r,p,m);return;}
     if(arena.handle(r,p,m))return;
     if(m.type==='pose'){
       if(isArena(p)||!r.started||now-p.lastPose<35||(m.level!==undefined&&m.level!==r.level))return;
       const {x,y,z,yaw,pitch,mode}=m;if(!finite(x,-85,85)||!finite(z,-85,85)||!finite(y,-12,75)||!finite(yaw,-1e6,1e6)||!finite(pitch,-2,2)||!validInt(mode??0,0,2))return;
       p.lastPose=now;p.pose={x,y,z,yaw,pitch,mode:mode||0};for(const other of r.members.values())if(other!==p&&!isArena(other))safeSend(other.socket,{type:'pose',id:p.id,...p.pose});return;
     }
     if(m.type==='cursor'){
       if(isArena(p)||!r.started||now-p.lastCursor<65||!finite(m.x,0,1)||!finite(m.y,0,1))return;p.lastCursor=now;for(const other of r.members.values())if(other!==p&&!isArena(other))safeSend(other.socket,{type:'cursor',id:p.id,x:m.x,y:m.y});return;
     }
     if(m.type==='ping'){safeSend(ws,{type:'pong'});return;}
     err(ws,'BAD_MESSAGE','Неизвестное сообщение');
   });
 });
 const gc=setInterval(()=>{const t=Date.now();for(const r of rooms.values()){const h=r.members.get('p1');if(!h.socket&&t-h.absentAt>RECOVER_MS){closeRoom(r,'Организатор не вернулся. Создайте новую комнату');continue;}const g=r.members.get('p2');if(g&&!g.socket&&t-g.absentAt>RECOVER_MS){r.members.delete('p2');arena.disconnected(r,g,true);presence(r);}}for(const ws of wss.clients){if(!links.has(ws)&&t-ws.opened>150000){ws.terminate();continue;}if(ws.alive===false){ws.terminate();continue;}ws.alive=false;ws.ping();}},30000);gc.unref();
 server.on('close',()=>{clearInterval(gc);for(const ws of wss.clients)ws.terminate();wss.close();});
 return {server,wss};
}
if(require.main===module){const {server}=makeService();const port=Number(process.env.PORT||3000);server.listen(port,'0.0.0.0',()=>console.log('Volcano Co-op listening on '+server.address().port));}
module.exports={makeService,qa:{MAP,GOAL,LIFE,BAND,HP_FACTOR,PRICE,VALUE,makeRoom,makePlayer,newInventory,applyAction,snapshot,isVein,life}};

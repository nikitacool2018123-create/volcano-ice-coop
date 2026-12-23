/* Volcano Expedition · two-person field radio. A same-origin, server-authoritative
   WebSocket transport. This file does not modify the single-player save. */
(() => {
 'use strict';
 if (window.VolcanoCoop) return;
 const KEY='volcano.coop.session.v1', NICK='volcano.coop.nick.v1', NOTICE='volcano.coop.notice.v1';
 const by=id=>document.getElementById('vc-'+id);
 const store={get(k){try{return sessionStorage.getItem(k)}catch{return null}},set(k,v){try{sessionStorage.setItem(k,v)}catch{}},del(k){try{sessionStorage.removeItem(k)}catch{}}};
 const parse=v=>{try{return JSON.parse(v)}catch{return null}};
 const readSession=()=>parse(store.get(KEY))||{};
 const norm=v=>String(v||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12);
 const nick=v=>Array.from(String(v||'').replace(/[\u0000-\u001f\u007f]/g,'').trim()).slice(0,24).join('')||'Геолог';
 const dispatch=(type,detail)=>document.dispatchEvent(new CustomEvent('volcano:'+type,{detail}));
 let ws=null,generation=0,phase='idle',pending=null,room='',token='',selfId='',hostId='',players=[],world=null,joined=false,opened=true,pane='welcome',welcome=null;
 let lastNotice='',attempt=0,abandon=false,seq=0,socketTimer=0,retryTimer=0,toastTimer=0,screen=null,remoteXY=null,mouseLast=0,poseLast=0,lastPoseAt=0,playingBefore=false,ui=false;
 const nonce=(()=>{try{return crypto.randomUUID()}catch{return Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)}})();
 let startWait=0,transition=false,exitChoice=null;
 let savedSession='',remoteRaf=0,terminal=false,errText='',announce='',knownPlayers=new Map(),lastHandled=0;
 const COLORS={p1:'#67d8ff',p2:'#ffae65'};
 const phaseNames={idle:'Не подключено',connecting:'Соединение…',joining:'Входим…',live:'Онлайн',retry:'Переподключение…',failed:'Нет связи'};
 const online=()=>joined,ready=()=>joined&&phase==='live'&&ws?.readyState===1&&!!world?.started&&!transition;
 const activeName=()=>nick(by('nick')?.value||readSession().name||store.get(NICK)||'Геолог');
 const remember=()=>{if(!room||!token)return;const val=JSON.stringify({code:room,token,name:activeName(),level:world?.level||1});if(val!==savedSession){savedSession=val;store.set(KEY,val)}};
 const inviteURL=()=>{const u=new URL(location.href);u.search='';u.hash='';u.searchParams.set('room',room);return u.href;};
 function setRoomURL(code){try{const u=new URL(location.href);if(code)u.searchParams.set('room',code);else u.searchParams.delete('room');history.replaceState(null,'',u.href)}catch{}}
 function log(msg){if(!msg)return;lastNotice=String(msg);if(!ui)return;const t=by('toast');t.textContent=lastNotice;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,2700);}
 function say(msg,error=false){if(error)errText=msg||'';else{errText='';announce=msg||'';}if(ui){by('status').textContent=errText||announce||'';by('status').classList.toggle('vc-error',!!errText);}}
 const countFmt=n=>new Intl.NumberFormat('ru-RU').format(Math.max(0,Math.floor(Number(n)||0)));
 function paintProgress(){if(!ui||!joined)return;const level=Math.max(1,Math.min(3,Number(world?.level)||1)),goal=Math.max(0,Number(world?.goal)||0),cleared=Math.max(0,Math.min(goal,Number(world?.cleared)||0));const pct=goal?100*cleared/goal:0;
  by('campaign-status').textContent=world?.won?'Вулкан разморожен!':'Этап '+level+' из 3';
  by('campaign-count').textContent=countFmt(cleared)+' из '+countFmt(goal)+' слоёв льда';
  const bar=by('campaign-progress');bar.max=100;bar.value=pct;
  by('campaign-percent').textContent=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(pct)+'%';
 }
 function paintExit(){if(!ui)return;const confirm=!!exitChoice;
  by('dialog').classList.toggle('vc-confirming',confirm);by('exit-confirm').hidden=!confirm;by('exit-title').textContent=exitChoice?.title||'';
  by('exit-copy').textContent=exitChoice?.copy||'';by('exit-yes').textContent=exitChoice?.label||'Подтвердить';
  by('brief').inert=confirm;by('room-panel').inert=confirm;by('join-panel').inert=confirm;by('landing').inert=confirm;by('close').disabled=confirm;
 }
 function askExit(choice){exitChoice=choice;paintExit();by('exit-no').focus({preventScroll:true});}
 function cancelExit(){const target=exitChoice?.target;exitChoice=null;paintExit();if(target&&by(target)?.getClientRects().length)by(target).focus({preventScroll:true});}
 function paint(){if(!ui)return;
  const connecting=['connecting','joining'].includes(phase)||(phase==='retry'&&!joined&&!!ws),active=joined;
  by('overlay').hidden=!opened;by('badge').hidden=opened;by('brief').inert=!!exitChoice;
  by('landing').hidden=pane!=='welcome'||active;by('join-panel').hidden=pane!=='join'||active;by('room-panel').hidden=!active;
  by('close').hidden=(!active&&pane==='welcome')||(active&&!world?.started);by('close').setAttribute('aria-label',active?'Закрыть панель комнаты':'К выбору режима');
  by('headline').textContent=active?'Штаб экспедиции':pane==='welcome'?'Разбуди вулкан':'Совместная экспедиция';
  by('deck').textContent=active?'Комната для двух геологов':pane==='welcome'?'Ледяной фронтир':'Общий кратер • два игрока';
  by('create').disabled=connecting||(!joined&&!!readSession().token);by('join').disabled=connecting;by('join').textContent=(!joined&&readSession().token)?'Восстановить по коду':'Войти в комнату';by('nick').disabled=connecting;by('code-in').disabled=connecting;
  by('badge').classList.toggle('vc-online',active&&phase==='live');by('badge').classList.toggle('vc-pending',active&&phase!=='live');
  by('badge-text').textContent=active?(phase==='live'?(transition?'Переход…':'Онлайн  '+players.filter(p=>p.connected!==false).length+'/2'):'Связь…'):'С другом';
  by('badge').title=active?'Панель комнаты (O)':'Играть с другом (O)';by('badge').setAttribute('aria-label',by('badge').title);
  by('status').textContent=errText||announce||'';by('status').classList.toggle('vc-error',!!errText);
  if(active){by('room-code').textContent=room;by('conn').textContent=phaseNames[phase]||phase;by('conn').dataset.status=phase;
   by('invite').value=inviteURL();by('peers').replaceChildren();
   for(const id of ['p1','p2']){const p=players.find(a=>a.id===id);const el=document.createElement('li');el.className='vc-person'+(!p||p.connected===false?' vc-empty':'');
    const dot=document.createElement('i');dot.style.setProperty('--peer',COLORS[id]);const name=document.createElement('span');name.textContent=p?String(p.name||'Геолог'):'Свободное место';
    const meta=document.createElement('small');meta.textContent=p?(p.connected===false?'нет связи':p.id===selfId?'ты':p.id===hostId?'ведущий':'напарник'):'пригласи друга';el.append(dot,name,meta);by('peers').append(el);}
   by('begin').hidden=!!world?.started||selfId!==hostId;by('begin').disabled=phase!=='live'||!!startWait;by('begin').textContent=startWait?'Запускаем…':'Начать с первого этапа';
   by('back-game').hidden=!world?.started;by('back-game').disabled=phase!=='live'||transition;by('retry').hidden=phase!=='failed';by('retry').disabled=!!ws&&ws.readyState<2;by('leave').textContent=selfId===hostId?'Завершить комнату':'Выйти из комнаты';
   by('room-guide').textContent=world?.won?'Все три этапа завершены.':transition?'Оба игрока переходят к следующему участку ледника.':phase!=='live'?'Игра ждёт восстановления связи. Не создавай новую комнату.':world?.started?'Общий мир, отдельные инструменты и кошельки. Друг может присоединиться по ссылке.':selfId===hostId?'Пригласи друга. Начнёте с нуля и вместе разморозите весь вулкан.':'Ведущий запустит полную экспедицию с первого этапа.';
   paintProgress();
  }
  paintExit();
 }
 function setOpen(v,tabName){if(v&&(transition||window.VolcanoArena?.active))return;if(tabName)pane=tabName;const ch=opened!==!!v;opened=!!v;
  if(opened&&document.pointerLockElement){try{document.exitPointerLock()}catch{}}
  if(opened)hideCursor();else exitChoice=null;
  paint();if(ch)dispatch('menu',{open:opened});if(opened&&ui){if(activeOrPending()||pane!=='join'||window.matchMedia('(pointer:coarse)').matches)by('dialog').focus({preventScroll:true});else by('nick').focus({preventScroll:true});}
 }
 const activeOrPending=()=>joined||phase==='joining'||phase==='connecting'||(phase==='retry'&&!!ws);
 function send(o){if(ws?.readyState!==1)return false;try{ws.send(JSON.stringify(o));return true}catch{return false;}}
 function action(kind,data={}){if(!ready()||typeof kind!=='string')return false;return send({...data,type:'action',kind,id:nonce+':'+(++seq).toString(36),level:world.level});}
 function sendPose(data,force=false){if(!ready()||!data||typeof data!=='object')return false;const now=performance.now();if(!force&&now-poseLast<85)return false;
  const x=Number(data.x),y=Number(data.y),z=Number(data.z);if(![x,y,z].every(Number.isFinite))return false;poseLast=now;
  return send({type:'pose',level:world.level,x,y,z,yaw:Number(data.yaw)||0,pitch:Number(data.pitch)||0,mode:Number(data.mode)||0});}
 function clearStart(){clearTimeout(startWait);startWait=0;}
 function cancelNet(){clearStart();clearTimeout(socketTimer);clearTimeout(retryTimer);generation++;const old=ws;ws=null;if(old)try{old.close(1000,'leave')}catch{}}
 function clearMembership(){room='';token='';selfId='';hostId='';players=[];world=null;welcome=null;joined=false;playingBefore=false;knownPlayers.clear();savedSession='';transition=false;exitChoice=null;hideCursor();store.del(KEY);setRoomURL('');}
 function leave(reason='',fromServer=false){const prev=joined||!!readSession().token;abandon=true;terminal=true;if(!fromServer&&ws?.readyState===1&&joined)send({type:'leave'});
  cancelNet();clearMembership();phase='idle';pending=null;attempt=0;errText='';announce='';pane='join';opened=true;
  if(reason){store.set(NOTICE,reason);say(reason,true);}paint();dispatch('menu',{open:true});if(prev)dispatch('leave',{reason,fromServer});}
 function reconnect(){if(!joined||!token||!room||phase==='live'||(ws&&ws.readyState<2))return;attempt=0;terminal=false;abandon=false;connect({type:'join',code:room,token,name:activeName()},true);}
 function failConnect(message,hard=false){clearTimeout(socketTimer);
  if(joined&&hard){leave(message,true);return;}
  phase=joined?'retry':'failed';say(message,true);paint();if(joined&&!terminal&&!abandon){if(attempt>=14){phase='failed';setOpen(true,'room');say('Связь потеряна. Попробуй восстановить комнату: сервер ждёт около двух минут.',true);paint();return;}
   const wait=Math.min(8500,550*2**Math.min(attempt++,4))+Math.random()*200;clearTimeout(retryTimer);
   retryTimer=setTimeout(()=>{if(!abandon&&joined&&token&&room)connect({type:'join',code:room,token,name:activeName()},true)},wait);}
 }
 function mergeState(a,b){if(!b||typeof b!=='object')return a||{};const s={...(a||{}),...b};
  if(b.inventories)s.inventories={...(a?.inventories||{}),...b.inventories};return s;}
 function emitWorld(raw,full){if(!world)return;remember();dispatch('sync',{state:world,event:raw.event||null,raw,type:raw.type,full});}
 function presence(a){const before=new Map(knownPlayers);players=Array.isArray(a)?a.filter(p=>p&&['p1','p2'].includes(p.id)).map(p=>({...p,color:COLORS[p.id]})):players;knownPlayers=new Map(players.map(p=>[p.id,p.connected!==false]));
  if(ui&&joined){for(const p of players){if(p.id===selfId)continue;const v=knownPlayers.get(p.id),old=before.get(p.id);if(v&&old===false)log('Напарник снова в игре');else if(v&&old===undefined&&before.size)log('Игрок подключился: '+p.name);else if(!v&&old===true)log('У напарника пропала связь');}
   for(const id of before.keys())if(id!==selfId&&!knownPlayers.has(id))log('Друг вышел из комнаты');}
  dispatch('presence',{players,hostId,selfId});}
 function incoming(m,resume){if(!m||typeof m.type!=='string')return;
  if(m.type==='welcome'){clearTimeout(socketTimer);const was=joined||resume;room=norm(m.code);token=String(m.token||token);selfId=String(m.selfId||'');hostId=String(m.hostId||'p1');
   if(!room||!token||!selfId){terminal=true;failConnect('Сервер вернул неполный ответ.');return;}
   clearStart();phase='live';joined=true;terminal=false;attempt=0;pending=null;world=m.state||{};welcome=m;presence(m.players);setRoomURL(room);store.set(NICK,activeName());remember();
   say(was?'Экспедиция восстановлена • этап '+world.level+' из 3':'Подключение установлено');if(was)log('Этап '+world.level+' из 3 • связь восстановлена');if(world.started){playingBefore=true;setOpen(false,'room');}else setOpen(true,'room');
   emitWorld(m,true);paint();return;
  }
  if(m.type==='error'){clearStart();const txt=String(m.message||'Не удалось выполнить действие');if(phase!=='live'){terminal=true;clearTimeout(socketTimer);if(joined||resume){leave(txt,true);return;}cancelNet();phase='failed';pending=null;}say(txt,true);if(joined&&!opened)log(txt);paint();return;}
  if(m.type==='closed'){leave(String(m.message||'Создатель завершил комнату'),true);return;}
  if(!joined)return;
  if(m.type==='presence'){if(m.hostId)hostId=m.hostId;presence(m.players);paint();return;}
  if(m.type==='cursor'||m.type==='pose'){if(m.id===selfId)return;if(m.type==='pose'){lastPoseAt=performance.now();hideCursor();}else if(!opened&&ready()&&performance.now()-lastPoseAt>1800)remoteCursor(m);dispatch('peer',m);return;}
  if(m.type==='update'||m.type==='snapshot'||m.type==='delta'||m.type==='state'){const full=m.type==='snapshot'||m.full===true;
   const old=world||{};world=full?(m.state||old):mergeState(old,m.state||m.delta);
   if(Array.isArray(m.tiles)&&m.tiles.length){const damage=world.damage||(world.damage={});for(const row of m.tiles){if(Array.isArray(row)&&row.length===3)damage[row[0]]=[row[1],row[2]];}}
   if(m.event?.kind==='blast'&&m.event?.by!==selfId)log('Напарник взорвал лёд');
   if(world.started)clearStart();
   if(world.level!==old.level&&old.level){transition=true;if(opened)setOpen(false,'room');const label='Этап '+old.level+' завершён. Загружаем этап '+world.level+'…';say(label);log(label);}
   if(world.won&&!old.won){say('Все три этапа завершены. Вулкан разморожен!');log('Вулкан разморожен!');}
   if(world.started&&!playingBefore){playingBefore=true;setOpen(false,'room');say('Экспедиция началась');}
   emitWorld(m,full);if(!world.started||!!world.won!==!!old.won||world.level!==old.level)paint();else if(opened)paintProgress();return;
  }
  if(m.type==='arena_state'||m.type==='arena_event'||m.type==='arena_error'){dispatch('arena',m);return;}
  dispatch('message',m);
 }
 function connect(packet,resuming=false){if(!window.WebSocket||!['http:','https:'].includes(location.protocol)){say('Кооператив доступен по ссылке сервера. Для локального файла выбери «Играть одному».',true);paint();return;}
  if(!resuming&&activeOrPending())return;if(resuming&&ws&&ws.readyState<2)return;
  cancelNet();const g=generation;abandon=false;terminal=false;pending=packet;phase=resuming?'retry':'connecting';
  say(resuming?'Восстанавливаем соединение…':'Подключаемся к базе. Первый запуск сервера может занять минуту.');paint();
  try{const u=new URL('/ws',location.href);u.protocol=location.protocol==='https:'?'wss:':'ws:';ws=new WebSocket(u.href);}catch{failConnect('Не удалось открыть соединение.');return;}
  const sock=ws;
  socketTimer=setTimeout(()=>{if(g===generation&&phase!=='live')try{sock.close()}catch{}},65000);
  sock.onopen=()=>{if(g!==generation)return;phase=resuming?'retry':'joining';send(packet);paint();};
  sock.onmessage=e=>{if(g!==generation||typeof e.data!=='string')return;let m;try{m=JSON.parse(e.data)}catch{return;}incoming(m,resuming);};
  sock.onerror=()=>{};sock.onclose=ev=>{if(g!==generation||abandon||terminal)return;clearStart();ws=null;clearTimeout(socketTimer);
   if(ev.code===4001){leave('Эта экспедиция уже открыта в другой вкладке.',true);return;}
   if(!joined&&resuming&&packet.token){ // page reload; save token across initial transient network failure
    phase='failed';say('Сервер пока недоступен. Нажми «Восстановить по коду». Другая комната доступна после выхода из текущей.',true);pane='join';if(by('code-in'))by('code-in').value=norm(packet.code);paint();return;
   }
   if(joined){log('Соединение потеряно');dispatch('network',{online:false});}failConnect(joined?'Связь потеряна, пробуем снова…':'Сервер недоступен. Попробуй ещё раз.');};
 }
 function create(){if(activeOrPending()||readSession().token)return;const name=activeName();store.set(NICK,name);connect({type:'create',name});}
 function join(){if(activeOrPending())return;const code=norm(by('code-in').value);if(!code||code.length<4){say('Введи код комнаты из приглашения.',true);by('code-in').focus();return;}
  const name=activeName(),saved=readSession();if(saved.token&&code!==saved.code){say('Сначала восстанови свою экспедицию по коду '+saved.code+' или выйди в одиночный режим.',true);by('code-in').value=saved.code;return;}store.set(NICK,name);if(saved.token&&code===saved.code)connect({type:'join',code,name,token:saved.token},true);else connect({type:'join',code,name});
 }
 function start(){if(joined&&selfId===hostId&&phase==='live'&&!world?.started&&!startWait&&send({type:'start'})){
   startWait=setTimeout(()=>{startWait=0;send({type:'sync'});say('Проверяем статус запуска на сервере…');paint()},5000);paint();
  }}
 function confirmLeave(){if(!joined)return;const isHost=selfId===hostId,connected=phase==='live';
  askExit({target:'leave',title:isHost?'Завершить экспедицию?':'Выйти из экспедиции?',copy:isHost?(connected?'Комната и общий мир будут закрыты для обоих игроков. Восстановить их не получится.':'Связь потеряна. Если ты не вернёшься, сервер закроет комнату примерно через две минуты.'):'Организатор сможет продолжить в том же мире. Твоё место и снаряжение освобождаются.',label:isHost?'Завершить комнату':'Выйти',run:()=>leave()});
 }
 async function copy(){if(!room)return;const val=inviteURL(),el=by('invite');let ok=false;
  try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(val);ok=true;}}catch{}
  if(!ok){el.focus();el.select();try{ok=document.execCommand('copy')}catch{}}
  say(ok?'Приглашение скопировано. Отправь его другу.':'Ссылка выделена. Скопируй её вручную.');}
 function hideCursor(){remoteXY=null;const c=by('peer-cursor');if(c)c.hidden=true;if(remoteRaf)cancelAnimationFrame(remoteRaf);remoteRaf=0;}
 function remoteCursor(m){if(!Number.isFinite(m.x)||!Number.isFinite(m.y)||!COLORS[m.id])return;const at=by('peer-cursor');if(!at)return;
  let x=Math.max(0,Math.min(1,m.x)),y=Math.max(0,Math.min(1,m.y));if(!remoteXY)remoteXY={x,y};remoteXY.tx=x;remoteXY.ty=y;remoteXY.last=performance.now();
  at.style.setProperty('--peer',COLORS[m.id]);at.querySelector('span').textContent=players.find(p=>p.id===m.id)?.name||'Напарник';at.hidden=false;
  function frame(now){if(!remoteXY||!ready()||opened||now-remoteXY.last>1600){hideCursor();return;}const f=remoteXY;f.x+=(f.tx-f.x)*.32;f.y+=(f.ty-f.y)*.32;at.style.left=(f.x*100)+'%';at.style.top=(f.y*100)+'%';remoteRaf=requestAnimationFrame(frame);}
  if(!remoteRaf)remoteRaf=requestAnimationFrame(frame);
 }
 const api={get isOnline(){return online()},get ready(){return ready()},get roomCode(){return room},get selfId(){return selfId},get myId(){return selfId},get hostId(){return hostId},get players(){return players},get state(){return world},get menuOpen(){return opened},get connection(){return phase},get hasResume(){const s=readSession();return !!s.token&&s.code===norm(new URL(location.href).searchParams.get('room'))},
  sendAction:action,sendPose,send,open(){setOpen(true,joined?'room':'join')},close(){setOpen(false)},replay(){if(welcome)emitWorld({...welcome,state:world},true)},leave};
 window.VolcanoCoop=api;window.VolcanoNet=api;
 function mount(){if(ui||!document.body)return;ui=true;
  const root=document.createElement('div');root.id='vc-root';
  root.innerHTML=`<button type="button" id="vc-badge" aria-label="Играть с другом" hidden><i></i><span id="vc-badge-text">С другом</span><kbd>O</kbd></button>
<div id="vc-overlay"><section id="vc-dialog" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="vc-headline">
 <div class="vc-card-top"><div class="vc-logo" aria-hidden="true">⌁</div><div class="vc-cap">ПОЛЕВАЯ СТАНЦИЯ <strong>01</strong></div><button type="button" id="vc-close" aria-label="К выбору режима">×</button></div>
 <div class="vc-banner" aria-hidden="true"><svg viewBox="0 0 620 150" fill="none" preserveAspectRatio="xMidYMid slice">
 <defs><linearGradient id="vcSky" x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#1d546a"/><stop offset="1" stop-color="#112337"/></linearGradient><linearGradient id="vcFace" x1="0" y1="0" x2="0.8" y2="1"><stop stop-color="#b3faff"/><stop offset="1" stop-color="#466e85"/></linearGradient><radialGradient id="vcCrater"><stop stop-color="#ffec9f" stop-opacity=".92"/><stop offset=".25" stop-color="#ff8650" stop-opacity=".82"/><stop offset="1" stop-color="#eb613b" stop-opacity="0"/></radialGradient><pattern id="vcTopo" width="40" height="32" patternUnits="userSpaceOnUse"><path d="M0 1H40M1 0V32" stroke="#9deaff" opacity=".12" stroke-width=".8"/></pattern></defs>
 <path fill="url(#vcSky)" d="M0 0H620V150H0Z"/><path fill="url(#vcTopo)" d="M0 0H620V150H0Z"/>
 <ellipse cx="340" cy="57" rx="98" ry="64" fill="url(#vcCrater)"/><path fill="#315771" d="m0 114 54-26 26 12 65-34 82 39 40-27 48 12 47-25 48 26 63-25 47 31 46-22 64 26v49H0Z"/>
 <path fill="#223d51" d="m84 137 53-27 39 4 74-37 26-7 34-30 22 5 17-2 18 2 24 26 39 15 74 39 42 14 74 11H0Z"/>
 <path fill="url(#vcFace)" d="m98 133 82-19 70-37 25-7 35-30 17 4-16 16-13 24-36 15-29 14-75 18Z"/>
 <path fill="#89c5d5" d="m311 42-24 37-26 22 38-20 18-26 11-11ZM347 44l22 20 19 5-20-25Z"/>
 <path fill="#547a8f" d="m333 47-13 21-5 24-30 29 43-26 17-21 9-18-8-11ZM374 63l14 24 35 15 36 18-35-28-29-13Z"/>
 <path fill="#ffc886" d="m311 40 14 1 10-3 9 4 8-3 16 6-19-1-8 3-10-2-8 2Z"/>
 <path stroke="#ffae6b" stroke-width="2.5" d="m339 46-7 13 6 9-9 11-1 9-7 9"/>
 <path fill="#172f3b" d="m0 132 36-9 64 12 71-4 59 8 59-10 80 12 71-14 50 8 64-11 66 5v21H0Z"/>
 <path stroke="#bbd8da" stroke-dasharray="3 5" d="m111 126 43-6 36 2 27-11 26 2 29-14"/>
 <g fill="#ffc589"><circle cx="331" cy="28" r="1.3"/><circle cx="349" cy="22" r="1.5"/><circle cx="338" cy="14" r=".9"/><circle cx="324" cy="17" r=".8"/></g>
 </svg></div>
 <div class="vc-inner"><small id="vc-deck">Ледяной фронтир</small><h2 id="vc-headline">Разбуди вулкан</h2>
 <div id="vc-landing"><p class="vc-intro">Начни с кулака, развивай инструменты и разморозь весь вулкан. Один или вместе с напарником.</p><div class="vc-mode-grid"><button type="button" class="vc-button vc-ice" id="vc-solo">Играть одному</button><button type="button" class="vc-button vc-ember" id="vc-social">Играть с другом</button></div></div>
 <div id="vc-join-panel" hidden><label for="vc-nick">Твой позывной</label><input id="vc-nick" maxlength="24" placeholder="Геолог" autocomplete="nickname" spellcheck="false">
 <button type="button" id="vc-create" class="vc-button vc-ember vc-wide">Создать новую экспедицию</button><div class="vc-or"><span>или по приглашению</span></div>
 <label for="vc-code-in">Код комнаты</label><div class="vc-input-row"><input id="vc-code-in" maxlength="12" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" placeholder="КОД"><button type="button" id="vc-join" class="vc-button vc-ice">Войти в комнату</button></div>
 <button type="button" id="vc-join-solo" class="vc-quiet">Играть одному</button></div>
 <div id="vc-room-panel" hidden><div class="vc-ticket"><div><small>КОД КОМНАТЫ</small><b id="vc-room-code"></b></div><span id="vc-conn" data-status="live">Онлайн</span></div><ul id="vc-peers"></ul>
 <div id="vc-campaign"><div class="vc-campaign-top"><b id="vc-campaign-status">Этап 1 из 3</b><span id="vc-campaign-percent">0%</span></div><progress id="vc-campaign-progress" max="100" value="0" aria-label="Общий прогресс текущего этапа"></progress><small id="vc-campaign-count"></small></div>
 <p id="vc-room-guide"></p><input id="vc-invite" readonly aria-label="Ссылка-приглашение"><div class="vc-mode-grid">
 <button type="button" id="vc-copy" class="vc-button vc-ice">Скопировать приглашение</button><button type="button" id="vc-begin" class="vc-button vc-ember">Начать с первого этапа</button>
 <button type="button" id="vc-back-game" class="vc-button vc-ember" hidden>Вернуться в игру</button><button type="button" id="vc-retry" class="vc-button" hidden>Подключиться снова</button></div>
 <button type="button" id="vc-leave" class="vc-quiet">Выйти из комнаты</button></div>
 <details id="vc-brief"><summary>Полевой инструктаж</summary><ol><li><b>Начни с нуля.</b> Разбивай лёд кулаком; следи за рюкзаком.</li><li><b>Зарабатывай.</b> Продай лёд в лагере, купи инструменты и увеличь рюкзак. Ищи редкий ценный лёд.</li><li><b>Разморозьте весь вулкан.</b> Пройдите все 3 этапа, общий прогресс учитывает лёд каждого игрока.</li></ol><small>Переподключение возвращает тебя в комнату. При остановке сервера онлайн-мир может пропасть. Одиночное сохранение отдельное.</small></details>
 <section id="vc-exit-confirm" role="group" aria-labelledby="vc-exit-title" hidden><b id="vc-exit-title"></b><p id="vc-exit-copy"></p><div class="vc-mode-grid"><button type="button" class="vc-button vc-ice" id="vc-exit-no">Остаться</button><button type="button" class="vc-button vc-ember" id="vc-exit-yes">Выйти</button></div></section>
 <p id="vc-status"  role="status" aria-live="polite"></p></div></section></div>
 <div id="vc-toast" role="status" aria-live="polite" hidden></div><div id="vc-peer-cursor" hidden><b></b><span></span></div>`;
  document.body.append(root);
  by('nick').value=readSession().name||store.get(NICK)||'Геолог';const u=new URL(location.href),inv=norm(u.searchParams.get('room')||'');
  by('code-in').value=inv;by('code-in').addEventListener('input',e=>{e.target.value=norm(e.target.value)});
  if(inv){pane='join';announce='Код из приглашения уже заполнен. Выбери позывной и войди.';}
  const msg=store.get(NOTICE);if(msg){announce=msg;store.del(NOTICE);}
  by('social').onclick=()=>{say('');setOpen(true,'join')};
  const soloNow=()=>{const hadResume=!!readSession().token||joined;cancelNet();abandon=true;clearMembership();phase='idle';pending=null;errText='';announce='';setOpen(false,'welcome');if(hadResume)dispatch('leave',{reason:'solo',fromServer:false});};
  const solo=()=>{if(readSession().token||joined){askExit({target:pane==='join'?'join-solo':'solo',title:'Вернуться к одиночной игре?',copy:'Ты утратишь возможность восстановить текущую онлайн-экспедицию из этой вкладки. Одиночное сохранение будет загружено отдельно.',label:'Играть одному',run:soloNow});return;}soloNow();};
  by('exit-no').onclick=cancelExit;by('exit-yes').onclick=()=>{const fn=exitChoice?.run;exitChoice=null;paintExit();if(fn)fn();};
  by('solo').onclick=solo;by('join-solo').onclick=solo;
  by('badge').onclick=()=>{if(!transition)setOpen(true,joined?'room':'join');};
  by('close').onclick=()=>{if(joined){if(world?.started)setOpen(false,'room');else{log('Ожидаем начала экспедиции');setOpen(false,'room');}}
   else{if(!activeOrPending()){setOpen(true,'welcome');say('');}else{cancelNet();phase='idle';pending=null;setOpen(true,'welcome');say('');}}};
  by('create').onclick=create;by('join').onclick=join;by('begin').onclick=start;by('copy').onclick=copy;by('retry').onclick=reconnect;by('back-game').onclick=()=>setOpen(false,'room');
  by('leave').onclick=confirmLeave;by('invite').onclick=e=>e.currentTarget.select();
  window.addEventListener('keydown',e=>{
   if(window.VolcanoArena?.blocksMine)return;
   if(!transition&&!opened&&e.code==='KeyO'&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();e.stopImmediatePropagation();setOpen(true,joined?'room':'join');return;}
   if(!opened)return;
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(exitChoice){cancelExit();return;}if(joined){if(world?.started)setOpen(false,'room');}else if(pane==='join')by('close').click();else solo();return;}
   if(e.key==='Enter'&&!exitChoice&&pane==='join'&&!joined&&(document.activeElement===by('code-in')||document.activeElement===by('nick'))){e.preventDefault();e.stopImmediatePropagation();if(by('code-in').value.trim())join();else if(document.activeElement===by('nick'))create();return;}
   // Own keypresses in the dialog; native text editing still works. Tab is
   // explicitly kept inside this modal so the original HUD doesn't steal focus.
   if(e.key==='Tab'){const focusable=[...by('dialog').querySelectorAll('button,input,summary')].filter(el=>!el.disabled&&!el.closest('[inert]')&&el.getClientRects().length);const a=document.activeElement;
    if(focusable.length&&(e.shiftKey&&(!focusable.includes(a)||a===focusable[0])||!e.shiftKey&&(!focusable.includes(a)||a===focusable.at(-1)))){e.preventDefault();(e.shiftKey?focusable.at(-1):focusable[0]).focus();}}
   e.stopPropagation();
  },true);
  document.addEventListener('pointermove',e=>{
   if(!ready()||opened||document.pointerLockElement||e.target?.id!=='view')return;const now=performance.now();if(now-mouseLast<100)return;mouseLast=now;
   const r=e.target.getBoundingClientRect();if(!r.width||!r.height)return;send({type:'cursor',x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))});
  },{passive:true});
  window.addEventListener('online',()=>{if(joined&&phase!=='live'&&phase!=='joining')reconnect();});
  // Deliberately do not send leave on unload: a refresh, tab suspension or a
  // level transition must be resumable. The server times out abandoned rooms.
  paint();by('dialog').focus({preventScroll:true});dispatch('menu',{open:true});const old=readSession();
  if(inv&&old.code===inv&&old.token)connect({type:'join',code:inv,name:activeName(),token:old.token},true);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();

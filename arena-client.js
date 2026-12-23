/* Winter side expedition. Real room messages, separate first-person scene.
   The roulette uses only earned virtual coins; it never accepts money or deposits. */
(()=>{
 'use strict';
 if(window.VolcanoArena||typeof THREE==='undefined'||!window.VolcanoCoop)return;
 const net=window.VolcanoCoop, dom=id=>document.getElementById('ar-'+id), lim=(v,a,b)=>Math.max(a,Math.min(b,v));
 const LOCAL_TARGETS=[[-5,2,-8],[-2.5,2.6,-10],[0,1.65,-9],[2.5,2.9,-10],[5,2.1,-8]];
 const wheelOrder=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
 const redSet=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
 const colorName={red:'Красное',black:'Чёрное',green:'Зеро'};
 const format=n=>Math.max(0,Math.floor(Number(n)||0)).toLocaleString('ru-RU');
 const nonce=(()=>{try{return crypto.randomUUID()}catch{return Date.now().toString(36)+Math.random().toString(36).slice(2)}})();
 const token=()=> 'arena-'+nonce+':'+(++serial).toString(36);
 const roomKey=()=> 'volcano.arena.mine.'+net.roomCode;
 let active=false, entering=false, leaving=false, practice=false, sceneApi=null, state=null, pose=null, minePose=null, serial=0, frame=0,lastFrame=0,lastSend=0,lastGate=0,lastToast=0,entryTimer=0,toastTimer=0,events=[],keyMap={},joy=null,axis={x:0,z:0},look=null,selected='red',spinPending=null,spinTimer=0,rotation=0,displayBalance=null,lastSpinSeen='',localThrowAt=0,menu=false,pauseNotice=false,lastActionAt=0;
 const root=document.createElement('div');root.id='arena-root';root.hidden=true;
 root.innerHTML=`<canvas id="arena-canvas" tabindex="0" aria-label="Трёхмерная зимняя арена"></canvas>
 <header id="ar-top"><div id="ar-brand"><small>ПОЛЕВАЯ СТАНЦИЯ / 02</small><b>Зимняя арена</b><span id="ar-connection">По соседству с вулканом</span></div>
 <div id="ar-status"><b>Свободная прогулка</b><span>Выберите развлечение внизу</span></div><button type="button" id="ar-leave">← К вулкану</button></header>
 <div id="ar-score" hidden></div><span id="ar-aim" aria-hidden="true"></span><div id="ar-toast" role="status" aria-live="polite" hidden></div>
 <div id="ar-help">WASD · мышь · ЛКМ снежок · Esc курсор</div>
 <nav id="ar-actions" aria-label="Развлечения"><button id="ar-duel" type="button">❄ Дуэль 1×1</button><button id="ar-targets" type="button">◎ Мишени</button><button id="ar-roulette" type="button">◈ Рулетка</button><button id="ar-stop" type="button" hidden>Закончить</button></nav>
 <div id="ar-touch"><div id="ar-joy" role="application" aria-label="Джойстик движения"><div id="ar-knob"></div></div><button id="ar-throw" type="button">❄<br>Бросок</button></div>
 <section id="ar-modal" role="dialog" aria-modal="true" aria-labelledby="ar-roulette-title" hidden>
 <div id="ar-roulette-card"><div id="ar-card-top"><div><small>КЛУБ ГЕОЛОГОВ</small><h2 id="ar-roulette-title">Ледяная рулетка</h2></div><button id="ar-close-wheel" type="button" aria-label="Закрыть рулетку">×</button></div>
 <div id="ar-wheel-grid"><div id="ar-wheel-frame"><div id="ar-pointer"></div><div id="ar-wheel"></div><div id="ar-wheel-center">❄</div></div>
 <div id="ar-controls"><p id="ar-balance">Кошелёк: 0 ●</p><label for="ar-wager">Ставка в игровых монетах</label><input id="ar-wager" type="number" inputmode="numeric" min="1" max="1000000" step="1" value="1">
 <div id="ar-betquick"><button data-quick="min" type="button">1</button><button data-quick="half" type="button">½</button><button data-quick="max" type="button">Макс.</button></div>
 <label>Выберите цвет</label><div id="ar-colors"><button type="button" data-color="red" aria-pressed="true">Красное · ×2</button><button type="button" data-color="black" aria-pressed="false">Чёрное · ×2</button><button type="button" data-color="green" aria-pressed="false">Зеро · ×36</button></div>
 <button id="ar-spin" type="button">Крутить колесо</button><div id="ar-result" role="status">Число определяет сервер игры.</div></div></div>
 <p id="ar-rule">Только виртуальные монеты, заработанные в игре. Нет покупок, вывода денег или реальных ставок. Красное/чёрное: 18 из 37; зелёное 0: 1 из 37. Выплата включает ставку.</p></div></section>`;
 document.body.append(root);
 const canvas=document.getElementById('arena-canvas');
 const gate=document.createElement('button');gate.id='ar-gate';gate.type='button';gate.hidden=true;gate.innerHTML='<i>❄</i> Зимняя арена <small>P</small>';gate.title='Зимняя арена: портал справа от лагеря. P — быстрый вход.';document.body.append(gate);
 const coarse=()=>matchMedia('(pointer:coarse)').matches||innerWidth<=760;
 const me=()=>state?.players?.find(p=>p.id===state.selfId);
 const selfId=()=>practice?'local':net.selfId;
 const name=id=>state?.players?.find(p=>p.id===id)?.name||'Напарник';
 const wallet=()=>practice?0:Math.max(0,Math.floor(Number(state?.inventories?.[net.selfId]?.money??net.state?.inventories?.[net.selfId]?.money??0)||0));
 const connected=()=>practice||!!(net.ready&&net.connection==='live');
 const send=o=>!practice&&connected()&&net.send(o);
 const event=e=>{if(e&&active){events.push(e);if(events.length>32)events.shift()}};
 function toast(message,ms=2500){if(!active||!message)return;dom('toast').textContent=message;dom('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>dom('toast').hidden=true,ms);}
 function reset(){keyMap={};axis={x:0,z:0};joy=null;look=null;dom('knob').style.transform='';}
 function unlock(){reset();if(document.pointerLockElement===canvas)try{document.exitPointerLock()}catch{}}
 function lock(){if(!active||menu||coarse()||!canvas.requestPointerLock)return;try{canvas.requestPointerLock()?.catch(()=>{})}catch{}}
 function getMine(){return {level:stage,x,y,z,yaw,pitch,mode,returnSpot:returnSpot?returnSpot.slice():null};}
 function preserveMine(){
   minePose=getMine();try{if(net.isOnline)sessionStorage.setItem(roomKey(),JSON.stringify(minePose));}catch{}
   resetControls();freeCursor();if(!practice&&net.ready)net.sendPose({...minePose},true);
   if(!net.isOnline)save();
 }
 function readMine(){try{const v=JSON.parse(sessionStorage.getItem(roomKey())||'null');return v?.level===stage?v:null}catch{return null}}
 function restoreMine(m){
   const stored=minePose?.level===stage?minePose:readMine();
   const next=stored||m;
   if(next&&[next.x,next.z].every(Number.isFinite)){
     x=next.x;z=next.z;y=ground(x,z)+(vehicle()?2.87:1.95);yaw=Number(next.yaw)||0;pitch=Number(next.pitch)||0;
     if(stored){returnSpot=stored.returnSpot||null;if(stored.mode===1&&data.dyn>0||stored.mode===2&&data.launcher&&data.rounds>0||stored.mode===0){mode=stored.mode;build()}}
     vy=0;onFloor=true;face();cam.position.set(x,y,z);near=shops.findIndex(p=>hypot(x-p.position.x,z-p.position.z)<6.25);
   }
   resetControls();freeCursor();try{if(net.isOnline)sessionStorage.removeItem(roomKey())}catch{}
   if(net.ready)net.sendPose({x,y,z,yaw,pitch,mode,level:stage},true);
   minePose=null;
 }
 function nearPortal(X,Z){const p=window.VolcanoArenaScene?.portal||{x:14,z:40,radius:3.6};return Math.hypot(X-p.x,Z-p.z)<p.radius;}
 function mineFrame(now){
   if(now-lastGate<140)return;lastGate=now;
   gate.hidden=active||entering||leaving||!!window.VolcanoCoop?.menuOpen||!!movie||!document.getElementById('menu').hidden||portrait()||window.VolcanoGame?.diagnostics()?.transitioning;
 }
 function enter(){
   if(active||entering||leaving||movie||!document.getElementById('menu').hidden)return;
   if(net.isOnline&&!net.ready){say('Сначала начните общую экспедицию');net.open();return;}
   preserveMine();
   if(!net.isOnline){
     practice=true;const p={id:'local',name:'Ты',zone:'arena',x:0,y:1.95,z:1.8,yaw:0,pitch:0,game:null,score:0};
     state={type:'arena_state',selfId:'local',zone:'arena',players:[p],duel:{status:'idle',scores:{}},targets:[],targetGame:{status:'idle',score:0,total:5},inventories:{}};
     startLocal(p);return;
   }
   practice=false;entering=true;
   if(!send({type:'arena_enter'})){entering=false;say('Нет связи с комнатой');return;}
   say('Переход на зимнюю арену…',1600);clearTimeout(entryTimer);
   entryTimer=setTimeout(()=>{if(entering){entering=false;say('Нет ответа арены. Попробуй ещё раз.');}},5500);
 }
 function startLocal(p){
   if(active)return;
   if(!window.VolcanoArenaScene){entering=false;say('Не удалось загрузить зимнюю арену');if(!practice)send({type:'arena_leave'});return;}
   clearTimeout(entryTimer);entering=false;leaving=false;active=true;
   gate.hidden=true;root.hidden=false;root.classList.toggle('ar-practice',practice);document.body.classList.add('arena-open');
   if(!minePose)minePose=readMine()||state?.minePose||getMine();
   if(window.VolcanoCoop?.menuOpen)net.close();
   resetControls();freeCursor();pose={id:p?.id||selfId(),x:Number(p?.x)||0,y:1.95,z:Number(p?.z)||0,yaw: Number(p?.yaw)||0,pitch:Number(p?.pitch)||0};
   if(!sceneApi)try{sceneApi=window.VolcanoArenaScene.create(canvas)}catch(e){console.error('Arena renderer',e);endLocal(state?.minePose);if(!practice)send({type:'arena_leave'});say('Не удалось открыть 3D-арену');return;}
   lastFrame=performance.now();lastSend=0;events=[];displayBalance=null;paint();sceneApi.resize?.();frame=requestAnimationFrame(loop);
 }
 function endLocal(m){
   clearTimeout(entryTimer);if(!active){entering=leaving=false;return;}
   active=false;entering=false;leaving=false;menu=false;root.hidden=true;dom('modal').hidden=true;document.body.classList.remove('arena-open');
   unlock();cancelAnimationFrame(frame);frame=0;events=[];lastSend=0;pose=null;displayBalance=null;restoreMine(m);
   if(sceneApi){try{sceneApi.dispose?.()}catch{}sceneApi=null;}
   practice=false;
 }
 function leave(){
   if(!active||leaving)return;
   if(practice){endLocal(null);return;}
   if(!connected()){toast('Дождись восстановления связи, чтобы безопасно вернуться.');return;}
   leaving=true;unlock();
   if(!send({type:'arena_leave'})){leaving=false;toast('Не удалось вернуться');return;}
   clearTimeout(entryTimer);entryTimer=setTimeout(()=>{leaving=false;toast('Нет ответа. Попробуй ещё раз.');},6000);paint();
 }
 function paint(){
   if(!active)return;
   const p=me(), d=state?.duel||{},tg=state?.targetGame||{};
   dom('connection').textContent=practice?'Одиночная тренировка':connected()?'Онлайн · '+(state?.players||[]).filter(q=>q.zone==='arena'&&q.connected!==false).length+'/2 на арене':'Связь восстанавливается…';
   dom('leave').disabled=leaving;
   const arenaPlayers=(state?.players||[]).filter(q=>q.zone==='arena'&&q.connected!==false);
   let title='Зимняя площадка',desc='Прогуляйся, выбери дуэль, мишени или рулетку.',score='';
   if(practice){title='Тренировочная площадка';desc='Дуэль и рулетка доступны только в онлайн-комнате.';}
   if(p?.game==='duel'){
     if(d.status==='waiting'){title='Дуэль • ждём друга';desc='Напарнику тоже нужно выбрать «Дуэль 1×1».';}
     else if(d.status==='active'){title='Дуэль снежками';desc='Первый до 5 попаданий побеждает.';}
     else if(d.status==='finished'){title=d.winner===selfId()?'Победа!':'Дуэль окончена';desc=d.winner?name(d.winner)+' победил. Нажми дуэль для нового раунда.':'Раунд завершён.';}
     score=format(d.scores?.p1||0)+' : '+format(d.scores?.p2||0)+' • до 5';
   }else if(p?.game==='targets'||tg.status==='active'||tg.status==='finished'){
     title=tg.status==='finished'?'Мишени пройдены!':'Снежные мишени';
     desc=tg.status==='finished'?'Нажми «Мишени», чтобы тренироваться снова.':'Попади снежками в пять разноцветных мишеней.';
     score=format(tg.score)+' / '+format(tg.total||5)+' мишеней';
   }
   if(!connected()){title='Нет связи';desc='Подключаемся заново. Снежки временно отключены.';}
   dom('status').querySelector('b').textContent=title;dom('status').querySelector('span').textContent=desc;
   dom('score').textContent=score;dom('score').hidden=!score;
   dom('stop').hidden=!p?.game||p.game==='idle';
   dom('duel').disabled=!connected()||leaving;
   dom('targets').disabled=!connected()||leaving;
   dom('roulette').disabled=!connected()||leaving;
   dom('throw').disabled=!connected()||leaving||!!menu;
   dom('help').textContent=coarse()?'Джойстик — ходьба · свайп — взгляд · Бросок — снежок':'WASD — ходьба · стрелки/мышь — обзор · ЛКМ/E — снежок';
   balance();
 }
 function localTargets(){
   const p=me();p.game='targets';p.score=0;
   state.targets=LOCAL_TARGETS.map((v,i)=>({id:'local-'+(i+1),ownerId:'local',x:v[0],y:v[1],z:v[2],radius:.65}));
   state.targetGame={status:'active',score:0,total:5};paint();toast('Уничтожь 5 мишеней');
 }
 function join(game){
   if(menu||!active||leaving)return;
   if(practice){if(game==='targets')localTargets();else toast('Для дуэли открой онлайн-комнату и пригласи друга');return;}
   if(!connected())return;send({type:'arena_join_game',game});reset();
 }
 function stop(){
   if(practice){state.targets=[];state.targetGame={status:'idle',score:0,total:5};me().game=null;paint();return;}
   send({type:'arena_exit_game'});
 }
 function poseSend(force=false){
   if(!active||practice||!pose||leaving||!connected())return;
   const now=performance.now();if(!force&&now-lastSend<90)return;lastSend=now;
   send({type:'arena_pose',x:pose.x,z:pose.z,y:pose.y,yaw:pose.yaw,pitch:pose.pitch});
 }
 function throwSnow(){
   if(!active||menu||leaving||!pose||!connected())return;
   const now=performance.now();if(now-lastActionAt<565)return;lastActionAt=now;
   let game=me()?.game||'';
   if(game==='duel'&&state.duel?.status!=='active'){toast('Дождись напарника и начала дуэли');return;}
   if(game==='targets'&&state.targetGame?.status!=='active'){toast('Начни новую тренировку «Мишени»');return;}
   if(!game||game==='idle'){toast('Сначала выбери «Дуэль» или «Мишени»');return;}
   if(practice){
     const dx=-Math.sin(pose.yaw)*Math.cos(pose.pitch),dy=Math.sin(pose.pitch),dz=-Math.cos(pose.yaw)*Math.cos(pose.pitch),from={x:pose.x,y:pose.y,z:pose.z};
     let target=null,best=20;
     for(const t of state.targets){const X=t.x-from.x,Y=t.y-from.y,Z=t.z-from.z,d=X*dx+Y*dy+Z*dz;
       if(d<=0||d>=best)continue;const perpendicular=Math.hypot(X-d*dx,Y-d*dy,Z-d*dz);if(perpendicular<=t.radius+.14){target=t;best=d;}}
     const to=target?{x:target.x,y:target.y,z:target.z}:{x:pose.x+dx*18,y:pose.y+dy*18,z:pose.z+dz*18};
     event({kind:'throw',by:'local',game,from,to,yaw:pose.yaw,pitch:pose.pitch});
     if(target){state.targets=state.targets.filter(t=>t!==target);state.targetGame.score++;me().score=state.targetGame.score;event({kind:'target_hit',by:'local',game,hitId:target.id,from,to});markHit();toast('Попадание! '+state.targetGame.score+'/5',1100);if(state.targets.length===0){state.targetGame.status='finished';toast('Все 5 мишеней сбиты!',2800);}paint();}
     return;
   }
   poseSend(true);send({type:'arena_throw',id:token(),game,yaw:pose.yaw,pitch:pose.pitch});
 }
 function markHit(){dom('aim').classList.add('ar-hit');setTimeout(()=>dom('aim').classList.remove('ar-hit'),200);}
 function turn(dx,dy){if(!pose)return;pose.yaw-=dx*.0029;pose.yaw=Math.atan2(Math.sin(pose.yaw),Math.cos(pose.yaw));pose.pitch=lim(pose.pitch-dy*.0029,-1.25,1.2);}
 function loop(now){
   if(!active||!sceneApi)return;frame=requestAnimationFrame(loop);
   const dt=lim((now-lastFrame)/1000,0,.065);lastFrame=now;
   if(!menu&&!leaving&&connected()&&!document.hidden){
     const a=(Number(!!keyMap.KeyW)-Number(!!keyMap.KeyS))+axis.z,b=(Number(!!keyMap.KeyD)-Number(!!keyMap.KeyA))+axis.x;
     const amp=Math.max(1,Math.hypot(a,b)), speed=(keyMap.ShiftLeft||keyMap.ShiftRight?7.3:4.9)*dt/amp;
     if(keyMap.ArrowLeft)turn(-dt*740,0);if(keyMap.ArrowRight)turn(dt*740,0);
     if(keyMap.ArrowUp)turn(0,-dt*530);if(keyMap.ArrowDown)turn(0,dt*530);
     pose.x=lim(pose.x+(-Math.sin(pose.yaw)*a+Math.cos(pose.yaw)*b)*speed,-11.8,11.8);
     pose.z=lim(pose.z+(-Math.cos(pose.yaw)*a-Math.sin(pose.yaw)*b)*speed,-11.8,11.8);
     poseSend();
   }
   if(document.hidden)return;
   const others=(state?.players||[]).filter(q=>q.id!==selfId()&&q.zone==='arena'&&q.connected!==false);
   const ev=events.splice(0);const p=me();
   try{sceneApi.render(now/1000,{self:{...pose,id:selfId(),game:p?.game},peers:others,targets:state?.targets||[],events:ev,mode:p?.game||'idle'})}catch(e){console.error('Arena graphics:',e);cancelAnimationFrame(frame);frame=0;toast('Ошибка графики. Вернись к вулкану.');}
 }
 function onState(m){
   if(!m||m.type!=='arena_state'||practice)return;
   state=m;
   if(m.zone==='arena'){
     const p=m.players?.find(q=>q.id===m.selfId);
     if(!active){minePose=readMine()||m.minePose||getMine();startLocal(p);}else if(p&&pose){
       // Preserve feel for immediate local movement; server corrects impossible positions.
       if(Math.hypot(p.x-pose.x,p.z-pose.z)>1.35){pose.x=p.x;pose.z=p.z;pose.y=1.95;}
     }
     if(active){
      const result=m.lastSpin;
      if(result?.id&&result.id!==lastSpinSeen){
        if(spinPending?.id===result.id)settleSpin(result);
        else{lastSpinSeen=result.id;dom('wheel-center').textContent=String(result.number);dom('result').dataset.outcome='true';dom('result').textContent='Последнее вращение: '+result.number+' · '+(colorName[result.color]||'')+' • '+(result.payout?'выплата '+format(result.payout)+' ●':'без выигрыша')+'.';}
      }
      paint();
    }
   }else if(active||entering||leaving){endLocal(m.minePose);}
 }
 function onEvent(m){
   if(m.type==='arena_error'){
     if(entering){entering=false;clearTimeout(entryTimer);say(String(m.message||'Арена недоступна'));}
     if(spinPending&&(!m.id||m.id===spinPending.id)){spinPending=null;clearTimeout(spinTimer);dom('result').textContent=String(m.message||'Ставка не принята');balance();}
     if(leaving){leaving=false;clearTimeout(entryTimer);paint();}
     toast(String(m.message||'Действие недоступно'));return;
   }
   if(!active)return;
   if(m.kind==='spin'){
     if(m.by===net.selfId){settleSpin(m);}
     else toast(name(m.by)+' • рулетка: '+m.number+' '+(colorName[m.color]||''),1900);
     return;
   }
   event(m);
   if(m.kind==='hit'||m.kind==='target_hit'){if(m.by===selfId()){markHit();toast(m.kind==='hit'?'Попадание по напарнику!':'Мишень сбита!',1050);}else if(m.hitId===selfId())toast('Снежок попал в тебя!',950);}
   if(m.kind==='duel_end')toast(m.winner===selfId()?'Победа в снежной дуэли!':name(m.winner)+' выиграл дуэль!',3200);
   if(m.kind==='targets_end'&&m.by===selfId())toast('Все 5 мишеней сбиты!',3000);
 }
 function makeWheel(){
   const step=360/37,wheel=dom('wheel');
   wheel.style.background='conic-gradient(from '+(-step*.5)+'deg,'+wheelOrder.map((n,i)=>(n===0?'#287f52':redSet.has(n)?'#b04245':'#1f252c')+' '+(i*step)+'deg '+((i+1)*step)+'deg').join(',')+')';
   for(let i=0;i<wheelOrder.length;i++){let n=wheelOrder[i],label=document.createElement('span'),a=i*2*Math.PI/37;label.className='ar-number';label.textContent=n;
     label.style.left=(50+Math.sin(a)*42)+'%';label.style.top=(50-Math.cos(a)*42)+'%';label.style.transform='translate(-50%,-50%) rotate('+i*step+'deg)';wheel.append(label);}
 }
 function balance(){
   if(!active)return;
   const n=wallet();dom('balance').textContent='Кошелёк: '+format(displayBalance??n)+' ●';
   const wager=dom('wager');wager.max=String(Math.max(1,Math.min(1000000,n)));
   const valid=Number.isInteger(Number(wager.value))&&Number(wager.value)>=1&&Number(wager.value)<=Math.min(1000000,n);
   dom('spin').disabled=practice||!connected()||!valid||!!spinPending||n<1;
   for(const el of dom('betquick').querySelectorAll('button'))el.disabled=!!spinPending||n<1;
   for(const el of dom('colors').querySelectorAll('button'))el.disabled=!!spinPending;
   wager.disabled=!!spinPending||n<1;
   if(n<1&&!spinPending&&!displayBalance&&!dom('result').dataset.outcome)dom('result').textContent='Нет монет. Добывай лёд и продавай Фёдору, затем возвращайся.';
 }
 function openWheel(){
   if(practice){toast('Рулетка доступна в онлайн-комнате. Практика — без монет.');return;}
   if(!connected())return;
   menu=true;unlock();dom('modal').hidden=false;balance();dom('close-wheel').focus({preventScroll:true});
 }
 function closeWheel(){
   menu=false;dom('modal').hidden=true;reset();canvas.focus({preventScroll:true});
 }
 function spin(){
   if(!active||practice||!menu||spinPending||!connected())return;const wager=Number(dom('wager').value),n=wallet();
   if(!Number.isInteger(wager)||wager<1||wager>Math.min(n,1000000)){dom('result').textContent='Укажи целую ставку в пределах кошелька.';balance();return;}
   const id=token();spinPending={id,wager,balance:n,color:selected};delete dom('result').dataset.outcome;displayBalance=n;dom('result').textContent='Сервер определяет результат…';balance();
   if(!send({type:'arena_spin',id,color:selected,wager})){spinPending=null;displayBalance=null;dom('result').textContent='Соединение потеряно. Новая ставка не отправлена.';balance();return;}
   spinTimer=setTimeout(()=>{if(spinPending?.id===id){displayBalance=null;spinPending=null;dom('result').textContent='Ответ не получен. Баланс восстановится с сервера; ставка не повторяется.';balance();}},9500);
 }
 function settleSpin(m){
   if(!Number.isInteger(m.number)||!wheelOrder.includes(m.number)||m.id&&m.id===lastSpinSeen)return;
   if(spinPending&&m.id&&m.id!==spinPending.id)return;
   lastSpinSeen=m.id||lastSpinSeen;dom('result').dataset.outcome='true';clearTimeout(spinTimer);const p=spinPending||{id:m.id,wager:m.wager,color:m.betColor};spinPending=p;
   const target=(360-wheelOrder.indexOf(m.number)*360/37)%360,current=((rotation%360)+360)%360;
   rotation+=360*5+((target-current+360)%360);dom('wheel').style.transform='rotate('+rotation+'deg)';dom('result').textContent='Колесо вращается…';balance();
   const settle=()=>{if(spinPending!==p)return;spinPending=null;displayBalance=null;dom('wheel-center').textContent=String(m.number);
     const result=m.payout>0?'Выигрыш +'+format(m.payout)+' ●':'Ставка проиграла';
     dom('result').textContent=m.number+' · '+(colorName[m.color]||'')+' • '+result+'. Баланс: '+format(m.balance)+' ●';
     toast('Рулетка: '+m.number+' · '+(colorName[m.color]||'')+' • '+result,2300);balance();};
   spinTimer=setTimeout(settle,matchMedia('(prefers-reduced-motion:reduce)').matches?270:2550);
 }
 makeWheel();gate.onclick=enter;dom('leave').onclick=leave;dom('duel').onclick=()=>join('duel');dom('targets').onclick=()=>join('targets');dom('stop').onclick=stop;
 dom('roulette').onclick=openWheel;dom('close-wheel').onclick=closeWheel;dom('spin').onclick=spin;dom('wager').oninput=balance;
 dom('modal').addEventListener('pointerdown',e=>{if(e.target===dom('modal'))closeWheel()});
 for(const el of dom('colors').querySelectorAll('button'))el.onclick=()=>{if(spinPending)return;selected=el.dataset.color;for(const b of dom('colors').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===el));}
 for(const el of dom('betquick').querySelectorAll('button'))el.onclick=()=>{const n=wallet();dom('wager').value=String(el.dataset.quick==='min'?1:el.dataset.quick==='half'?Math.max(1,Math.floor(n/2)):Math.min(1000000,n));balance();}
 canvas.addEventListener('pointerdown',e=>{
   if(!active||menu||leaving)return;e.preventDefault();canvas.focus({preventScroll:true});
   if(e.pointerType!=='mouse'){look={id:e.pointerId,x:e.clientX,y:e.clientY};try{canvas.setPointerCapture(e.pointerId)}catch{}return;}
   if(e.button!==0)return;
   if(document.pointerLockElement===canvas){throwSnow();return;}
   lock();look={id:e.pointerId,x:e.clientX,y:e.clientY,mouse:true,moved:false};try{canvas.setPointerCapture(e.pointerId)}catch{}
 });
 canvas.addEventListener('pointermove',e=>{
   if(!active||menu||document.pointerLockElement===canvas||look?.id!==e.pointerId)return;
   const dx=e.clientX-look.x,dy=e.clientY-look.y;look.x=e.clientX;look.y=e.clientY;look.moved=look.moved||Math.abs(dx)+Math.abs(dy)>2;turn(dx*1.4,dy*1.4);
 });
 document.addEventListener('mousemove',e=>{
   if(!active||menu||document.pointerLockElement!==canvas)return;
   if(Math.abs(e.movementX)>Math.max(130,innerWidth*.28)||Math.abs(e.movementY)>Math.max(95,innerHeight*.28))return;
   turn(e.movementX,e.movementY);
 });
 const joystick=dom('joy');
 function joystickMove(e){
   if(joy!==e.pointerId)return;const b=joystick.getBoundingClientRect(),dx=e.clientX-b.left-b.width/2,dy=e.clientY-b.top-b.height/2,d=Math.max(32,Math.hypot(dx,dy));
   axis.x=dx/d;axis.z=-dy/d;dom('knob').style.transform='translate('+(axis.x*31)+'px,'+(-axis.z*31)+'px)';
 }
 joystick.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();if(joy!=null)return;joy=e.pointerId;try{joystick.setPointerCapture(joy)}catch{}joystickMove(e);});
 joystick.addEventListener('pointermove',joystickMove);
 document.addEventListener('pointerup',e=>{if(joy===e.pointerId){joy=null;axis={x:0,z:0};dom('knob').style.transform='';}
   if(look?.id===e.pointerId){const p=look;look=null;if(p.mouse&&!p.moved&&document.pointerLockElement!==canvas&&!menu&&active)throwSnow();}});
 document.addEventListener('pointercancel',e=>{if(joy===e.pointerId||look?.id===e.pointerId)reset();});
 dom('throw').onclick=throwSnow;
 window.addEventListener('keydown',e=>{
   if(!active)return;if(menu){if(e.key==='Escape'){e.preventDefault();closeWheel();}return;}
   if(e.code==='Escape'){unlock();return;}
   if(e.code==='KeyE'){if(!e.repeat){e.preventDefault();throwSnow();}return;}
   if(['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','ArrowUp','ArrowLeft','ArrowDown','ArrowRight'].includes(e.code)){e.preventDefault();keyMap[e.code]=true;}
 },true);
 window.addEventListener('keyup',e=>{if(active)keyMap[e.code]=false},true);
 window.addEventListener('blur',reset);
 window.addEventListener('resize',()=>{if(active)sceneApi?.resize?.()});
 document.addEventListener('volcano:arena',e=>{const m=e.detail;if(m?.type==='arena_state')onState(m);else onEvent(m||{});});
 document.addEventListener('volcano:network',()=>{if(active&&!practice){reset();paint();toast('Пытаемся восстановить связь…');}});
 document.addEventListener('volcano:leave',()=>{if(active||entering)endLocal(null);clearTimeout(spinTimer);spinPending=null;lastSpinSeen='';delete dom('result').dataset.outcome;});
 document.addEventListener('volcano:sync',()=>{if(active&&!practice){if(net.state?.inventories)state.inventories=net.state.inventories;paint();}});
 window.VolcanoArena=Object.freeze({get active(){return active},get blocksMine(){return active||entering||leaving},nearPortal,enter,mineFrame,leave,diagnostics:()=>({active,practice,entering,leaving,pose:pose?{...pose}:null,game:me()?.game||null,targetGame:state?.targetGame||null,duel:state?.duel||null,wallet:wallet(),targets:(state?.targets||[]).length,peers:(state?.players||[]).filter(p=>p.zone==='arena'&&p.id!==selfId()).map(p=>p.id),wheel:menu,spinPending:!!spinPending})});
})();

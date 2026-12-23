/* Multiplayer bridge for the ORIGINAL Glacier Frontier scene (classic Three.js script).
   The room is authoritative for every destructive/economic operation. Here we only
   render confirmations, predict the tool swing and exchange low-frequency poses. */
(() => {
  'use strict';
  if (typeof THREE === 'undefined' || typeof tiles === 'undefined' || !window.VolcanoCoop) return;
  const net = window.VolcanoCoop;
  let state = null, joined = false, switching = false, firstSpawn = true;
  let lastPoseSent = -10, lastPose = null, lastPartnerCheck = -1;
  const peers = new Map(), flights=[];
  let lastCoin=0;
  const keysInv = ['money','load','value','gear','pack','dyn','rounds','sold'];
  const getRoom = () => String(net.roomCode || '');
  const rememberStage = n => {try{sessionStorage.setItem('volcano.coop.stage',JSON.stringify({code:getRoom(),level:n}));}catch{}};
  const relicKey = () => 'volcano.coop.finds.v1:' + getRoom();
  function rememberFinds() {
    try{sessionStorage.setItem(relicKey(),JSON.stringify(data.found));}catch{}
  }
  function restoreFinds() {
    try{let f=JSON.parse(sessionStorage.getItem(relicKey())||'[]');
      if(Array.isArray(f)) data.found=[...new Set(f.filter(i=>Number.isInteger(i)&&i>=0&&i<36))];
    }catch{}
  }
  function member(id) {
    const list=net.players || [];
    return Array.isArray(list)?list.find(p=>p.id===id):list[id];
  }
  function labelTexture(text) {
    const c=document.createElement('canvas');c.width=512;c.height=92;
    const g=c.getContext('2d');g.fillStyle='rgba(11,28,44,.91)';g.fillRect(0,5,512,78);
    g.fillStyle='#48dbd1';g.fillRect(0,5,9,78);g.font='bold 32px system-ui,Arial,sans-serif';
    g.textBaseline='middle';g.textAlign='center';g.fillStyle='#f3fbff';g.fillText(String(text).slice(0,24),256,44,477);
    const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;return texture;
  }
  // Two articulated expedition suits; the name plate always faces the observer.
  function makePeer(id) {
    const root=group(),body=group(root),suit=id==='p1'?0x60cefc:0xffa45d,black=0x1a3043;
    box(body,0,1.08,0,.62,.70,.42,suit);
    box(body,0,.83,0,.64,.10,.44,black);
    box(body,0,1.32,-.218,.59,.07,.032,0xffebac);
    box(body,0,1.63,0,.48,.49,.47,0xe6ac83);
    box(body,0,1.57,-.222,.51,.18,.072,black);
    box(body,0,1.73,-.25,.45,.145,.064,0x81dae2);
    cyl(body,0,1.91,0,.268,.345,.21,suit,8);cyl(body,0,1.84,0,.36,.36,.055,black,8);
    box(body,0,1.92,-.26,.135,.13,.064,0xfeefb7,false);
    box(body,0,1.11,.30,.49,.58,.25,0x264450);
    box(body,0,1.18,.44,.46,.06,.05,0xe8ac61);
    batch(body);
    const arms=[],legs=[];
    for(const side of [-1,1]){
      const leg=group(root);leg.position.set(side*.16,.78,0);
      box(leg,0,-.24,0,.25,.48,.27,0x385267);box(leg,0,-.58,-.03,.28,.23,.34,black);batch(leg);legs.push(leg);
      const arm=group(root);arm.position.set(.38*side,1.35,0);
      box(arm,0,-.24,0,.19,.46,.21,suit);box(arm,0,-.50,-.018,.2,.20,.22,black);
      if(side===1){
        const shaft=box(arm,0,-.52,-.18,.055,.065,.57,0x8d6645);shaft.rotation.x=-.23;
        box(arm,0,-.53,-.44,.36,.078,.08,0xb6d0db);
      }
      batch(arm);arms.push(arm);
    }
    const display=member(id)?.name||'Напарник', texture=labelTexture(display);
    const label=new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true,depthWrite:false}));
    label.position.y=2.34;label.scale.set(2.25,.42,1);root.add(label);
    root.visible=false;
    const reticle=mk(new T.RingGeometry(.12,.158,16),new T.MeshBasicMaterial({color:suit,transparent:true,opacity:.9,side:T.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));
    reticle.visible=false;reticle.renderOrder=2;
    const p={root,arms,legs,label,reticle,aimSpot:new V(),aimOn:false,name:display,goal:new V(),angle:0,walk:0,swing:0,pitch:0,seen:false,last:0};
    peers.set(id,p);return p;
  }
  function dropPeer(id) {
    const p=peers.get(id);if(!p)return;
    p.root.removeFromParent();p.reticle.removeFromParent();p.reticle.geometry.dispose();p.reticle.material.dispose();
    // Only instanced resources created by this avatar are disposed (shared base materials are cached by the engine).
    p.root.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});
    p.label.material.map.dispose();p.label.material.dispose();peers.delete(id);
  }
  function poseLocal(force=false) {
    if(!net.ready||switching||!joined)return;
    const now=performance.now()/1000, pkt={x,y,z,yaw,pitch,mode};
    if(!force && (now-lastPoseSent<.10 || (lastPose && now-lastPoseSent<1.4 && lastPose.mode===mode && Math.abs(x-lastPose.x)+Math.abs(z-lastPose.z)+Math.abs(y-lastPose.y)<.018 && Math.abs(yaw-lastPose.yaw)+Math.abs(pitch-lastPose.pitch)<.015)))return;
    net.sendPose(pkt,force); lastPose=pkt;lastPoseSent=now;
  }
  function onPeer(raw) {
    if(!joined||switching||!raw||raw.id===net.selfId||!raw.id||![raw.x,raw.y,raw.z,raw.yaw].every(Number.isFinite))return;
    const p=peers.get(raw.id)||makePeer(raw.id);
    p.goal.set(raw.x,raw.y-1.95,raw.z);p.angle=raw.yaw;p.pitch=raw.pitch||0;
    if(!p.seen||p.root.position.distanceToSquared(p.goal)>120){p.root.position.copy(p.goal);p.root.rotation.y=p.angle;}
    p.seen=true;p.last=performance.now();p.root.visible=true;
    const cp=Math.cos(p.pitch),dx=-Math.sin(p.angle)*cp,dy=Math.sin(p.pitch),dz=-Math.cos(p.angle)*cp;
    const kit=state?.inventories?.[raw.id],reach=kit?stats(equipment[kit.gear]||equipment[0],kit.skills||[0,0,0])[5]:4.2;
    let hit=null;
    if(raw.mode===1||raw.mode===2){
      const speed=raw.mode===1?22:51,extra=raw.mode===1?4:1.2;
      for(let i=1;i<160;i++){const t=.024*i,X=raw.x+dx*speed*t,Z=raw.z+dz*speed*t,Y=raw.y+(dy*speed+extra)*t-8.5*t*t;
        if(Math.hypot(X,Z)>61)break;if(Y<=ground(X,Z)+.08){const q=getTile(X,Z);if(q&&q.l<layers)hit=[X,Z];break;}}
    }else for(let d=.18;d<=reach;d+=.08){
      const X=raw.x+dx*d,Z=raw.z+dz*d,Y=raw.y+dy*d,q=getTile(X,Z);if(!q||q.l>=layers)continue;
      if(Y<=ground(X,Z)+.05){hit=[X,Z];break;}
    }
    p.aimOn=!!hit;if(hit){const [X,Z]=hit;p.aimSpot.set(X,ground(X,Z)+.075,Z);if(!p.reticle.visible||p.reticle.position.distanceToSquared(p.aimSpot)>9)p.reticle.position.copy(p.aimSpot);
      p.reticle.quaternion.setFromUnitVectors(unitZ,normalAt(X,Z));
    }
  }
  const unitZ=new V(0,0,1);
  function normalAt(X,Z){const h=.12;return new V(ground(X-h,Z)-ground(X+h,Z),2*h,ground(X,Z-h)-ground(X,Z+h)).normalize();}
  function syncMembers() {
    const list=net.players||[];
    const members=Array.isArray(list)?list:Object.values(list);
    for(const [id,p] of peers){const m=members.find(v=>v.id===id);if(!m||m.connected===false)dropPeer(id);else if(p.name!==m.name&&typeof m.name==='string'){
      const old=p.label.material.map;p.label.material.map=labelTexture(m.name);old.dispose();p.name=m.name;
    }}
    for(const m of members){if(m.id!==net.selfId&&m.connected!==false&&m.pose&&!peers.get(m.id)?.seen)onPeer({...m.pose,id:m.id});}
  }
  function tick(dt) {
    if(!joined||switching)return;
    poseLocal();
    const now=performance.now()/1000;stepFlights(now);
    if(now-lastPartnerCheck>.5){lastPartnerCheck=now;syncMembers();}
    for(const p of peers.values()){
      if(!p.seen)continue;
      const dist=p.root.position.distanceTo(p.goal), f=1-Math.exp(-dt*16);
      p.root.position.lerp(p.goal,f);const d=p.angle-p.root.rotation.y;
      p.root.rotation.y+=Math.atan2(Math.sin(d),Math.cos(d))*f;
      p.walk+=dt*Math.min(13,dist*13);
      const stride=Math.sin(p.walk)*Math.min(.55,dist*1.8);
      p.legs[0].rotation.x=stride;p.legs[1].rotation.x=-stride;
      p.arms[0].rotation.x=-stride*.6;
      const swing=Math.max(0,1-(now-p.swing)/.38);
      p.arms[1].rotation.x=stride*.6-.17-swing*Math.sin((1-swing)*Math.PI)*1.1;
      p.label.visible=p.root.position.distanceToSquared(cam.position)<55*55;
      p.reticle.visible=p.aimOn;if(p.aimOn)p.reticle.position.lerp(p.aimSpot,1-Math.exp(-dt*18));
    }
  }
  function hud() {
    if(!state)return;
    const goal=Math.max(1,state.goal||1), done=Math.min(goal,state.cleared||0),pct=Math.min(100,Math.floor(1000*done/goal)/10);
    $('progress').querySelector('span').textContent='ЭКСПЕДИЦИЯ ВДВОЁМ   •   '+stage+' / 3   •   '+levels[stage-1];
    $('excavated').textContent='Общая цель: '+fmt(done)+' / '+fmt(goal)+' слоёв';
    $('percent').textContent=pct+'%';$('fill').style.width=pct+'%';
  }
  const surface = tile => new V(tile.center.x,ground(tile.center.x,tile.center.z)+.03,tile.center.z);
  function setTile(i,l,hp,announce=false,deferred=false) {
    if(!Number.isInteger(i)||!tiles[i]||!Number.isFinite(l)||!Number.isFinite(hp))return;
    const o=tiles[i]; l=Math.max(0,Math.min(layers,Math.floor(l)));hp=Math.max(0,hp);
    if(o.l===l&&o.hp===hp)return;
    o.l=l;o.hp=hp;if(l||hp)data.damage[i]=[l,hp];else delete data.damage[i];if(!deferred)redraw(o);
    if(o.relic!==undefined&&o.l>=o.depth&&!data.found.includes(o.relic)){
      if(announce)collect(o);else{data.found.push(o.relic);const r=relics.find(r=>r.o===o);if(r)r.start=-10000;}
      rememberFinds();
    }
  }
  function applyFull(damage) {
    const dict=damage||{};
    for(const o of tiles){
      const entry=dict[o.i];if(entry)setTile(o.i,Number(entry[0]),Number(entry[1]),false);
      else if(o.l||o.hp)setTile(o.i,0,0);
    }
    for(const r of relics)if(data.found.includes(r.o.relic)&&r.start<0){r.start=0;}
  }
  function animateCoin(n){
    if(!(n>0)||performance.now()-lastCoin<230)return;lastCoin=performance.now();
    const el=document.createElement('span'),r=$('cash').getBoundingClientRect();
    el.textContent='+'+fmt(n)+' ●';Object.assign(el.style,{position:'fixed',pointerEvents:'none',zIndex:'8',left:'50%',top:'45%',font:'bold 16px system-ui',color:'#ffdc78',textShadow:'0 1px 4px #452d1a'});document.body.append(el);
    if(!el.animate||window.matchMedia('(prefers-reduced-motion:reduce)').matches){setTimeout(()=>el.remove(),350);return;}
    const a=el.animate([{opacity:1,transform:'translate(0, 0) scale(1)'},{opacity:.15,transform:'translate('+(r.x+r.width*.5-innerWidth*.5)+'px,'+(r.y+r.height*.5-innerHeight*.45)+'px) scale(.65)'}],{duration:550,easing:'cubic-bezier(.25,.7,.29,1)'});
    a.onfinish=a.oncancel=()=>el.remove();
  }
  // The server confirms damage and ammunition immediately. Only geometry uploads
  // are held for the short fuse, then redrawn from the latest authoritative tile.
  function flight(mode,from,to,tile,predicted){
    const g=group();if(mode===1){for(let k=-1;k<=1;k++)cyl(g,k*.079,0,0,.057,.057,.35,0xf33d28);box(g,0,0,0,.28,.08,.14,dark);}
    else orb(g,0,0,0,.13,.13,.24,0x35473b);
    const spark=light(g,0,.20,0,.54,0xff993b);g.position.copy(from);
    const f={g,spark,from:from.clone(),to:to.clone(),mode,tile,predicted,closed:false,t0:performance.now()/1000,
      duration:mode===1?.30:.14,fuse:mode===1?.49:.21,changes:[],e:null};flights.push(f);return f;
  }
  function stepFlights(now){
    for(let i=flights.length-1;i>=0;i--){
      const f=flights[i],age=now-f.t0,t=Math.min(1,age/f.duration);
      f.g.position.lerpVectors(f.from,f.to,t);f.g.position.y+=Math.sin(t*Math.PI)*.64+.12;
      f.g.rotation.z=t*4.6;f.spark.material.opacity=.48+.42*(.5+.5*Math.cos(age*48));
      if(!(f.e&&age>=f.fuse)&&age<2.5)continue;
      f.g.removeFromParent();f.spark.material.dispose();flights.splice(i,1);
      if(!f.e)continue;
      for(const id of f.changes)if(tiles[id])redraw(tiles[id]);
      const v=f.to,own=f.e.by===net.selfId,amount=f.e.amount||0;
      burst(v,62,true,1.65);burst(v,63,false,1.92);shake=Math.max(shake,Math.max(0,.085-.002*v.distanceTo(cam.position)));
      explosions.push({obj:light(scene,v.x,v.y+.65,v.z,3,0xff8a1d),t:0});
      tone(108,27,.65,own?.15:.07,'sawtooth');
      if(amount)eruption(v,amount,!own);
    }
  }
  function accepted(e,changes) {
    if(!e||!e.kind)return;
    const own=e.by===net.selfId, o=tiles[e.tile];
    const p=e.by&&peers.get(e.by);if(p)p.swing=performance.now()/1000;
    if((e.kind==='hit'||e.kind==='blast')&&o){
      const v=surface(o),ex=e.kind==='blast', amount=Math.max(0,e.amount||0);
      if(ex){
        const cached=own&&flights.find(f=>f.predicted&&!f.e&&f.mode===e.mode&&f.tile===e.tile);
        const from=p?p.root.position.clone().add(new V(0,1.3,0)):v.clone().add(new V(.35,1,.25));
        const f=cached||flight(e.mode,from,v,e.tile,false);f.e=e;f.changes=(changes||[]).map(d=>d[0]);
      }else {if(!own||amount)burst(v,amount?12:4,false,amount?.84:.5);if(amount)eruption(v,amount,!own);}
      if(own){if(amount){popup('+'+amount+' ❄');tone(940,340,.14,.047);}else if(!ex)popup('−'+fmt(e.power||current()[2])+' прочности');}
      else if(e.teamCoins)animateCoin(e.teamCoins);
      if(e.team){burst(v,8,true,.37);say('Совместный удар • +25% урона',1200);}
      else if(own&&data.load>=capacity())say('Рюкзак полон. Вернись к Фёдору в лагерь.');
    }
    if(own&&(e.kind==='buy'||e.kind==='sell')){
      ding();if(e.kind==='sell'){animateCoin(e.amount);if(menu==='trade')close(false);say('Лёд продан • '+fmt(data.money)+' монет в кошельке');}
      else if(menu==='shop')store(tab);
    }
  }
  function resetPose() {
    x=net.selfId==='p2'?.95:-.95;z=31.7;
    y=ground(x,z)+1.95;vy=0;onFloor=true;
    yaw=net.selfId==='p2'?.12:-.12;pitch=-.26;
    returnSpot=null;near=-1;mode=0;started=true;resetControls();face();cam.position.set(x,y,z);
  }
  function onSync(detail) {
    const s=detail?.state, raw=detail?.raw||{},e=detail?.event||raw.event;
    if(!s||!s.level||!net.isOnline||switching)return;
    const first=!joined;joined=true;coopSuppressSolo=true;
    const dirtySolo=first&&!coopBoot&&(workers.length||data.damage.some(Boolean)||data.won||data.found.length>0||bombs.length||movie);
    if(first){if(Array.isArray(s.found))data.found=[];else restoreFinds();}
    if(s.level!==stage || dirtySolo){
      switching=true;cancelAttack();rememberStage(s.level);
      if(!first&&s.level!==stage){
        rememberFinds();ding();
        say('Этап пройден вдвоём! Впереди: '+levels[s.level-1],2300);
        const point=new V(x,ground(x,z),z);eruption(point,10);discharge(1.2,90);
      }
      // The original has stage-specific static GPU buffers, sky and mountain. Rebuild
      // through its native boot path, then reattach to the same room and player slot.
      setTimeout(()=>location.reload(),!first&&s.level!==stage?1050:30);return;
    }
    state=s;
    const inv=s.inventories?.[net.selfId];
    const oldGear=data.gear,oldMode=mode;
    if(inv){
      for(const k of keysInv)if(Number.isFinite(inv[k]))data[k]=Math.max(0,inv[k]);
      if(Array.isArray(inv.skills))data.skills=inv.skills.slice(0,3);data.launcher=!!inv.launcher;
      if(mode===1&&data.dyn<=0||mode===2&&(!data.launcher||data.rounds<=0))mode=0;
    }
    if(s.damage!=null&&(detail.full||first||e?.levelChanged||raw.type==='welcome'||e?.kind==='start'))applyFull(s.damage);
    for(const t of raw.tiles||[]){if(Array.isArray(t))setTile(t[0],t[1],t[2],true,e?.kind==='blast'&&!s.won);}
    if(Array.isArray(s.found)){data.found=s.found.filter(i=>Number.isInteger(i)&&i>=0&&i<36);rememberFinds();}
    cleared=Math.max(0,s.cleared||0);data.won=!!s.won;
    if(firstSpawn&&s.started){
      firstSpawn=false;resetPose();if(menu&&!movie)close(false);build();
      // On return to a running room, restore the server's recorded position too.
      const own=member(net.selfId)?.pose;
      if(coopBoot&&raw.type==='welcome'&&own&&Number.isFinite(own.x)&&Number.isFinite(own.z)&&Math.hypot(own.x,own.z)<=56.1&&Math.hypot(own.x,own.z)>=4.8){
        x=own.x;z=own.z;y=Number.isFinite(own.y)?own.y:ground(x,z)+1.95;yaw=own.yaw||0;pitch=own.pitch||0;cam.position.set(x,y,z);face();
      }
      poseLocal(true);
    }
    if(oldGear!==data.gear||oldMode!==mode)build();
    if(first&&data.won){finalPlayed=false;}
    if(e)accepted(e,raw.tiles);
    refresh();hud();syncMembers();
  }
  function trigger() {
    if(!net.ready||!joined||!state?.started||state.won||switching||movie||paused||near>=0||time<hitWait)return;
    if(data.load>=capacity()){if(fire)say('Сначала продай лёд Фёдору');fire=false;return;}
    if(mode){
      fire=false;
      if(!target||path.length<2)return say('Наведи жёлтый круг на лёд');
      if((mode===1&&data.dyn<1)||(mode===2&&(!data.launcher||data.rounds<1)))return equip(0);
      let o=getTile(target.x,target.z);
      if(!o||o.l>=layers){let best=mode===1?2.6:4;o=null;for(const q of tiles)if(q.l<layers){const d=q.center.distanceTo(target);if(d<best){o=q;best=d;}}}
      if(!o)return say('Наведи жёлтый круг на лёд');
      poseLocal(true);
      if(!net.sendAction('blast',{mode,tile:o.i}))return;
      const f=flight(mode,cam.position,surface(o),o.i,true);
      tone(mode===1?265:100,48,.17,.055,'triangle');hitAt=time;hitWait=time+.69;
      return;
    }
    if(!aim||aim.o.l>=layers)return;
    poseLocal(true);if(!net.sendAction('hit',{tile:aim.o.i}))return;
    hitAt=time;hitWait=time+current()[3];burst(aim.v,4,false,.46);
    tone(data.gear>=5?92:176,44,.095,.045,'triangle');
  }
  function buy(t,title) {
    if(!net.ready||switching)return;
    let item,index;
    if(t===0){item='gear';index=data.gear+1;}
    else if(t===1){item='pack';index=data.pack+1;}
    else if(t===2){item=title.startsWith('Динамит')?'dyn':title.startsWith('Гранатомёт')?'launcher':'rounds';}
    else if(t===3){item='skill';index=skillNames.findIndex(n=>title.startsWith(n));if(index<0)return;}
    else return;
    poseLocal(true);net.sendAction('buy',{item,...(Number.isInteger(index)?{index}:{})});
  }
  function sell(){if(net.ready&&!switching){poseLocal(true);net.sendAction('sell',{});}}
  function showVictory() {
    openMenu('win','Экспедиция завершена!');
    $('body').innerHTML='<p>Вы вдвоём разбудили все три вулкана. Полярная ночь озарена лавой!</p><div class="row"><button id="coopReplayFilm">Повторить извержение</button><button class="gold" id="coopStay">Остаться у кратера</button></div>';
    $('coopReplayFilm').onclick=resetForReplay;$('coopStay').onclick=()=>close(false);
  }
  function help(){
    openMenu('help','Памятка • Экспедиция вдвоём');
    $('body').innerHTML='<p><b>Общая цель этапа: '+fmt(state?.goal||0)+' слоёв льда.</b> Оба игрока разрушают одну гору. Одновременные удары по одному участку получают бонус. Этапы и финальное извержение общие, снаряжение и рюкзаки личные.</p><p>ЛКМ или кнопка удара — добывать. 1 — инструмент, 2 — динамит, 3 — гранатомёт. F поможет навести взгляд на лёд. Ходьба — WASD, пробел — прыжок; на телефоне используй джойстик и свайпы в альбомном режиме.</p><p>B — в лагерь. Фёдор под бирюзовой вывеской скупает лёд, справа находится магазин. Для взаимодействия нажми E или кнопку действия. R возвращает со стоянки на склон.</p><div class="row"><button class="gold" id="coopHelpClose">Продолжить</button></div>';
    $('coopHelpClose').onclick=()=>close(false);
  }
  window.VolcanoGame=Object.freeze({tick,trigger,buy,sell,hud,showVictory,help,
    // Read-only diagnostics, useful when testing two browser tabs via DevTools.
    diagnostics:()=>({online:joined,ready:!!net.ready,level:stage,cleared,goal:state?.goal||0,
      self:net.selfId,peers:[...peers.keys()],rev:state?.rev||0,pose:{x,y,z,yaw,pitch},
      aimedTile:aim?.o?.i??null,changedTiles:data.damage.filter(Boolean).length,
      money:data.money,load:data.load,value:data.value,gear:data.gear,pack:data.pack})});
  document.addEventListener('volcano:sync',e=>onSync(e.detail));
  document.addEventListener('volcano:peer',e=>onPeer(e.detail));
  document.addEventListener('volcano:menu',e=>{if(e.detail?.open){if(!joined&&!coopBoot)save();resetControls();freeCursor();}});
  document.addEventListener('volcano:leave',()=>{
    if(!joined&&!coopBoot)return;switching=true;try{sessionStorage.removeItem('volcano.coop.stage');}catch{}
    // The untouched solo snapshot is recovered through the native boot, not copied back from the network.
    location.reload();
  });
  if(net.isOnline&&net.state)onSync({state:net.state,full:true,raw:{type:'welcome'}});
})();

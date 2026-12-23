/* Winter courtyard · purely visual Three.js scene. Rules, input and economy are handled by arena-client/server. */
(()=>{
 'use strict';
 if(typeof THREE==='undefined')return;
 const R=THREE, TAU=Math.PI*2, V=R.Vector3, C=R.Color;
 const portal=Object.freeze({x:14,z:40,radius:3.6});
 const coords=[[-5,2,-8],[-2.5,2.6,-10],[0,1.65,-9],[2.5,2.9,-10],[5,2.1,-8]];
 const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
 const reduced=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 function random(seed=314159){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);}
 // Static decorations are built in two buffers per zone (lit/emissive). No
 // per-ornament render objects, runtime geometry merges, or large texture atlases.
 class Batch{
  constructor(){this.positions=[];this.normals=[];this.colors=[];this.matrix=new R.Matrix4();this.nmatrix=new R.Matrix3();this.dummy=new R.Object3D();this.p=new V();this.n=new V();}
  put(geometry,xyz,scale,color,rot=[0,0,0]){
   const p=geometry.attributes.position,n=geometry.attributes.normal,idx=geometry.index,d=this.dummy,c=new C(color);
   d.position.set(...xyz);d.scale.set(...scale);d.rotation.set(...rot);d.updateMatrix();this.matrix.copy(d.matrix);this.nmatrix.getNormalMatrix(this.matrix);
   for(let i=0;i<(idx?idx.count:p.count);i++){
    const k=idx?idx.getX(i):i;this.p.fromBufferAttribute(p,k).applyMatrix4(this.matrix);this.n.fromBufferAttribute(n,k).applyNormalMatrix(this.nmatrix);
    this.positions.push(this.p.x,this.p.y,this.p.z);this.normals.push(this.n.x,this.n.y,this.n.z);this.colors.push(c.r,c.g,c.b);
   }
  }
  mesh(parent,basic=false){if(!this.positions.length)return null;const g=new R.BufferGeometry();g.setAttribute('position',new R.Float32BufferAttribute(this.positions,3));g.setAttribute('normal',new R.Float32BufferAttribute(this.normals,3));g.setAttribute('color',new R.Float32BufferAttribute(this.colors,3));g.computeBoundingSphere();const m=new R.Mesh(g,basic?new R.MeshBasicMaterial({vertexColors:true}):new R.MeshLambertMaterial({vertexColors:true}));parent.add(m);this.positions=[];this.normals=[];this.colors=[];return m;}
 }
 const cubeGeom=new R.BoxGeometry(),coneGeom=new R.ConeGeometry(1,1,8),poleGeom=new R.CylinderGeometry(1,1,1,8),stoneGeom=new R.IcosahedronGeometry(1,0),ballGeom=new R.SphereGeometry(1,10,7),diskGeom=new R.CircleGeometry(1,32),ringGeom=new R.RingGeometry(.84,1,48),octGeom=new R.OctahedronGeometry(1),targetBackGeom=new R.CylinderGeometry(.65,.65,.14,32);
 const rect=(b,x,y,z,w,h,d,c,rot)=>b.put(cubeGeom,[x,y,z],[w,h,d],c,rot);
 const cone=(b,x,y,z,w,h,d,c,rot)=>b.put(coneGeom,[x,y,z],[w,h,d],c,rot);
 const pole=(b,x,y,z,r,h,c,rot)=>b.put(poleGeom,[x,y,z],[r,h,r],c,rot);
 const rock=(b,x,y,z,w,h,d,c,rot)=>b.put(stoneGeom,[x,y,z],[w,h,d],c,rot);
 const disk=(b,x,y,z,w,d,c)=>b.put(diskGeom,[x,y,z],[w,d,1],c,[-Math.PI/2,0,0]);
 const bar=(b,a,d,r,c)=>{const A=new V(...a),B=new V(...d),mid=A.clone().lerp(B,.5),q=new R.Quaternion().setFromUnitVectors(new V(0,1,0),B.clone().sub(A).normalize()),e=new R.Euler().setFromQuaternion(q);pole(b,mid.x,mid.y,mid.z,r,A.distanceTo(B),c,[e.x,e.y,e.z]);};
 function star(b,x,y,z,r,c){const p=new R.BufferGeometry(),a=[];for(let j=0;j<10;j++){const f=Math.PI/2+j*TAU/10,g=Math.PI/2+(j+1)*TAU/10,rr=j%2?r*.42:r,ss=(j+1)%2?r*.42:r;a.push(0,0,0,Math.cos(f)*rr,Math.sin(f)*rr,0,Math.cos(g)*ss,Math.sin(g)*ss,0);}p.setAttribute('position',new R.Float32BufferAttribute(a,3));p.computeVertexNormals();b.put(p,[x,y,z],[1,1,1],c);p.dispose();}
 function sign(parent,text,sub,x,y,z,w,h,dark='#153b47',rot=0,subcolor='#9ce8e0'){
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=256;const g=canvas.getContext('2d');g.fillStyle=dark;g.fillRect(0,0,768,256);g.strokeStyle='#d4b77a';g.lineWidth=5;g.strokeRect(13,13,742,230);g.strokeStyle='#aac6cb';g.lineWidth=2;g.strokeRect(24,24,720,208);g.textAlign='center';g.textBaseline='middle';g.font='bold 62px Arial, sans-serif';g.fillStyle='#fff5cc';g.fillText(text,384,105,700);g.font='bold 29px Arial, sans-serif';g.fillStyle=subcolor;g.fillText(sub,384,183,680);
  const map=new R.CanvasTexture(canvas);map.colorSpace=R.SRGBColorSpace;map.anisotropy=2;const m=new R.Mesh(new R.PlaneGeometry(w,h),new R.MeshBasicMaterial({map,side:R.DoubleSide}));m.position.set(x,y,z);m.rotation.y=rot;parent.add(m);return m;
 }
 function tree(b,l,x,z,h,rand,festive=false){
  pole(b,x,h*.22,z,h*.060,h*.44,0x614435);
  for(let i=0;i<3;i++){
   const rr=h*(.27-i*.055),yy=h*(.31+i*.213);cone(b,x,yy,z,rr,h*.49,rr,i===0?0x164b50:0x235f63,[0,i*.5,0]);cone(b,x,yy+h*.079,z,rr*.91,h*.435,rr*.91,0xe6f5f7,[0,i*.5,0]);
   if(festive)for(let j=0;j<7;j++){const a=j*TAU/7+i*.65,rad=rr*.76,c=[0xffbc53,0xf0785e,0x89f6de][(j+i)%3],cy=yy-h*.09+rand()*.1;l.put(octGeom,[x+Math.sin(a)*rad,cy,z+Math.cos(a)*rad],[.072,.10,.072],c);}
  }
  if(festive){star(l,x,h*.997,z,Math.min(.37,h*.066),0xffd573);rock(l,x,h*.97,z,.15,.15,.15,0xffdfa4);}
 }
 function lamp(b,l,x,z,h=3.0){
  pole(b,x,h*.5,z,.09,h,0x27444e);rect(b,x,.08,z,.48,.16,.48,0x30434e);rect(b,x,h-.18,z,.45,.13,.45,0x27323c);rect(b,x,h+.19,z,.56,.12,.56,0x27323c);rect(l,x,h,z,.31,.34,.31,0xffd58a);cone(b,x,h+.32,z,.39,.23,.39,0xd9eef2);for(let dx of [-.18,.18])for(let dz of [-.18,.18])pole(b,x+dx,h,z+dz,.033,.41,0x20333d);
  disk(b,x,.007,z,.86,.86,0xe4d9c8);disk(b,x,.008,z,.53,.53,0xf2dfbc);
 }
 // Lightweight visual portal for the original glacier map (main controls use
 // the same exported x/z/radius). No collision shape, trigger or network call.
 function installPortal(){
  try{if(typeof scene==='undefined'||scene.getObjectByName('Volcano_WinterPortal'))return;const b=new Batch(),l=new Batch(),port=new R.Group();port.name='Volcano_WinterPortal';port.position.set(portal.x,0,portal.z);port.rotation.y=-1.04;
   for(const s of [-1,1]){rect(b,s*1.55,1.66,0,.42,3.32,.52,0x62473e);rect(b,s*1.55,.28,0,.72,.37,.72,0x586a76);rect(b,s*1.55,3.4,0,.55,.18,.70,0xf2fafe);for(let j=0;j<6;j++)rect(l,s*1.55,.62+j*.39,.281,.14,.12,.03,j%3===0?0xf09c53:0xffdc8c);lamp(b,l,s*2.12,.1,2.24);}
   rect(b,0,3.57,0,3.66,.44,.58,0x305e67);rect(b,0,3.87,0,3.86,.19,.78,0xf0fcff);sign(port,'ЗИМНИЙ ДВОР','ИГРЫ С ДРУГОМ',0,3.55,.31,3.35,.79);
   disk(b,0,.023,.20,1.42,1.19,0xa8d1df);b.put(ringGeom,[0,.037,.20],[1.38,1.14,1],0xc6f5eb,[-Math.PI/2,0,0]);
   for(let i=0;i<13;i++){const angle=i*Math.PI/12,arc=1.25;rock(l,Math.cos(angle)*arc,2.26+Math.sin(angle)*arc,.08,.065,.065,.065,i%3?0xffd68f:0xb3ffdc);}
   b.mesh(port);l.mesh(port,true);scene.add(port);
  }catch(err){console.warn('Winter courtyard portal:',err);}
 }
 function makeArena(canvas){
  if(!canvas||typeof canvas.getContext!=='function')throw Error('Arena canvas missing');
  const gl=new R.WebGLRenderer({canvas,antialias:!matchMedia('(pointer:coarse)').matches,alpha:false,powerPreference:'high-performance'}), sc=new R.Scene(),camera=new R.PerspectiveCamera(67,1,.055,100),rand=random(73129);
  gl.setClearColor(0x61828f);gl.outputColorSpace=R.SRGBColorSpace;sc.fog=new R.Fog(0x627f92,22,83);camera.rotation.order='YXZ';
  const hemi=new R.HemisphereLight(0xe1f5ff,0x5d788b,1.85),moon=new R.DirectionalLight(0xffedcf,1.55);moon.position.set(-5,10,7);sc.add(hemi,moon);
  const sky=new R.Mesh(new R.SphereGeometry(92,16,12),new R.ShaderMaterial({side:R.BackSide,depthWrite:false,vertexShader:'varying vec3 q; void main(){q=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:`varying vec3 q;void main(){vec3 p=normalize(q);float u=smoothstep(0.,.87,p.y);vec3 c=mix(vec3(.52,.67,.72),vec3(.075,.13,.27),u);float d=distance(p,normalize(vec3(-.63,.61,-1.)));c+=vec3(.33,.28,.16)*exp(-d*d*13.);c+=vec3(1.,.95,.79)*(1.-smoothstep(.047,.052,d));gl_FragColor=vec4(c,1.);}`}));sc.add(sky);
  const outer=new Batch(), near=new Batch(), emit=new Batch();
  // Snow surface and gently patterned packed snow. Height zero keeps all
  // footsteps, camera movement and projectiles aligned to server coordinates.
  rect(outer,0,-.13,0,126,.24,126,0xbad6e5);rect(near,0,-.018,0,24,.034,24,0xdcecf1);
  for(let i=0;i<65;i++){const x=-11+rand()*22,z=-11+rand()*22;disk(near,x,.0005+i*1e-5,z,.10+rand()*.80,.06+rand()*.27,rand()<.6?0xd3e7ec:0xe7f2f5);}
  disk(near,0,.003,0,5.95,5.95,0xc3e1e8);near.put(ringGeom,[0,.006,0],[6.12,6.12,1],0xd7f2f3,[-Math.PI/2,0,0]);
  // Six radial inlays for a winter-medallion style arena, all flat and safe.
  for(let k=0;k<6;k++){const a=k*TAU/6;rect(near,0,.008,0,.10,.011,6.6,0xd6eef0,[0,a,0]);for(const s of [-1,1])rect(near,Math.sin(a)*2.12+s*Math.cos(a)*.32,.008,Math.cos(a)*2.12-s*Math.sin(a)*.32,.08,.01,1.1,0xe6f6f4,[0,a+s*.65,0]);}
  // Snow-capped fences just OUTSIDE the server boundary. Huts/trees also sit
  // outside ±12, therefore they cannot block valid player movement.
  for(let side of [-1,1]){
   for(let k=-12;k<=12;k+=3){for(const swap of [false,true]){const x=swap?side*12.55:k,z=swap?k:side*12.55;rect(near,x,.57,z,.23,1.14,.23,0x594b49);rect(near,x,1.17,z,.33,.13,.33,0xdbeff3);}}
   for(const swap of [false,true]){const x=swap?side*12.55:0,z=swap?0:side*12.55;const w=swap?.10:24.5,d=swap?24.5:.10;for(const y of [.34,.83]){rect(near,x,y,z,w,.16,d,0x7b6d62);rect(near,x,y+.102,z,w+.04,.065,d+.04,0xd5edf0);}}
  }
  for(let i=0;i<22;i++){const a=i*TAU/22,rad=16.9+rand()*4.5;tree(outer,emit,Math.sin(a)*rad,Math.cos(a)*rad,3.2+rand()*4.7,rand,i%3===0);}
  tree(near,emit,-9.9,13.8,5.9,rand,true);tree(near,emit,9.9,13.8,5.9,rand,true);tree(near,emit,-15.1,-2.2,6.7,rand,true);
  // Snowmen and a few ribboned parcels near the entrance, beyond the fence.
  for(const sx of [-7.1,7.1]){const z=14.0;rock(near,sx,.50,z,.58,.59,.58,0xf1f7f9);rock(near,sx,1.31,z,.43,.45,.43,0xf1faff);pole(near,sx,1.72,z,.28,.13,0x26414c);pole(near,sx,1.88,z,.19,.24,0x293e4b);for(const d of [-1,1])rock(near,sx+d*.128,1.39,z-.377,.045,.054,.045,0x293e46);cone(emit,sx,1.24,z-.47,.072,.20,.072,0xff9550,[-Math.PI/2,0,0]);pole(near,sx,1.02,z,.40,.105,sx<0?0xb44c46:0x28776b);for(const d of [-1,1]){rect(near,sx+d*.87,.21,z-.30,.45,.42,.45,d>0?0xae554d:0x427f73);rect(emit,sx+d*.87,.215,z-.527,.081,.42,.01,0xffcc72);rect(emit,sx+d*.87,.215,z-.527,.45,.064,.01,0xffcc72);}}
  tree(near,emit,-9.1,-14.1,5.5,rand,true);tree(near,emit,9.1,-14.1,5.7,rand,true);
  for(let i=0;i<36;i++){const a=i*TAU/36,r=39+rand()*30,h=9+rand()*12;cone(outer,Math.sin(a)*r,h*.43-1.5,Math.cos(a)*r,8+rand()*4,h,8+rand()*4,0x6a8ba0);cone(outer,Math.sin(a)*r,h*.72,Math.cos(a)*r,4.5,h*.42,4.5,0xc5dfe9);}
  for(let i=0;i<44;i++){const a=i*TAU/44,r=14.8+rand()*2.8;rock(outer,Math.sin(a)*r,-.06,Math.cos(a)*r,.7+rand()*1.0,.3+rand()*.7,.8+rand(),0xdfedf2,[0,rand()*TAU,0]);}
  for(const x of [-10.7,10.7])for(const z of [-12.9,12.9])lamp(near,emit,x,z,3.15);
  lamp(near,emit,-12.9,0,3.1);lamp(near,emit,12.9,0,3.1);
  // Strings over the court entrance and the shooting range. Thick wire is
  // deliberately low detail; bulbs are contained in the emissive static batch.
  for(const z of [-12.8,13]){
   let prev=null;for(let i=0;i<=28;i++){const x=-10.7+i/28*21.4,y=3.22-.79*Math.sin(i/28*Math.PI),p=[x,y,z];if(prev)bar(near,prev,p,.022,0x34454e);prev=p;rock(emit,x,y-.095,z,.068,.105,.068,[0xffd78f,0xffa568,0xa7f5e6,0xeaf8ff][i%4]);}
  }
  // Target range behind the real server target positions, no opaque objects
  // between the player and the authoritative target volume.
  rect(near,0,1.53,-12.98,9.8,3.06,.35,0x385b69);rect(near,0,3.15,-12.96,10.1,.25,.57,0xd9edf4);for(let s of [-1,1])rect(near,s*4.85,1.62,-12.73,.36,3.23,.34,0x785f4d);
  for(let i=0;i<25;i++)rect(near,-4.6+i*.385,1.53,-12.77,.046,3.05,.055,i%3?0x487280:0x416773);
  sign(sc,'ТИР','ПЯТЬ МИШЕНЕЙ',0,3.68,-12.65,4.6,.92,'#234859');
  for(const [x,y,z] of coords){disk(near,x,.011,z,.85,.85,0xc1d9e4);near.put(ringGeom,[x,.019,z],[.56,.56,1],0xfcf3d5,[-Math.PI/2,0,0]);}
  // Winter wheel kiosk at x>12: a decorative server-result wheel (not an
  // independent RNG or wager mechanism). Wheel does not control server odds.
  const hut=new R.Group();hut.position.set(15.2,0,6.9);hut.rotation.y=-Math.PI/2;
  const hb=new Batch(),hl=new Batch();rect(hb,0,.19,0,5.8,.38,3.1,0x6f594d);rect(hb,0,1.59,-1.46,5.8,3.18,.23,0x365953);for(let s of [-1,1]){rect(hb,s*2.78,1.55,0,.24,3.1,3.05,0x7b5945);rect(hb,s*2.63,1.63,1.52,.30,3.26,.30,0x664b3f);rect(hb,s*1.49,3.47,0,3.38,.24,3.58,0x784b42,[0,0,-s*.40]);rect(hb,s*1.49,3.66,0,3.43,.21,3.65,0xe3f5f5,[0,0,-s*.40]);}
  rect(hb,0,.89,1.42,5.76,1.17,.26,0x485951);rect(hb,0,1.52,1.38,5.94,.20,.74,0x966c49);for(let i=0;i<10;i++){rect(hb,-2.5+i*.55,.88,1.57,.036,1.05,.042,0x608078);rock(hl,-2.46+i*.54,3.03,1.81,.074,.105,.074,i%2?0xffd08a:0xee8d61);}
  // Festive crates stacked off the playable floor, snow on lids.
  for(let i=0;i<3;i++){const x=-1.45+i*.67;rect(hb,x,1.79,.95,.44,.36,.43,i%2?0xaa5544:0x2f7970);rect(hl,x,1.79,1.171,.067,.36,.006,0xffc86a);rect(hl,x,1.8,1.171,.44,.060,.006,0xffc86a);}
  hb.mesh(hut);hl.mesh(hut,true);sign(hut,'РУЛЕТКА','КРАСНОЕ • ЧЁРНОЕ • ЗЕЛЁНОЕ',0,4.35,1.87,3.70,.86,'#653d43',0,'#ffd28f');
  sc.add(hut);outer.mesh(sc);near.mesh(sc);emit.mesh(sc,true);
  // Wheel is a single rotating geometry with 37 colored wedges. A gold
  // pointer is fixed on the kiosk; all animation is cosmetic and derived from
  // server spin outcomes when present, never used for payout.
  const wheel=new R.Group();wheel.position.set(.9,2.13,1.57);hut.add(wheel);
  const wb=new Batch();wb.put(poleGeom,[0,0,0],[.745,.115,.745],0xb29664,[Math.PI/2,0,0]);
  const pos=[],cols=[],reds=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
  for(let j=0;j<37;j++){const a=j*TAU/37,b=(j+1)*TAU/37,col=new C(j===0?0x198568:reds.has(j)?0xb1393e:0x222d3a);for(const p of [[0,0,.065],[.69*Math.cos(a),.69*Math.sin(a),.065],[.69*Math.cos(b),.69*Math.sin(b),.065]]){pos.push(...p);cols.push(col.r,col.g,col.b);}}
  const wg=new R.BufferGeometry();wg.setAttribute('position',new R.Float32BufferAttribute(pos,3));wg.setAttribute('color',new R.Float32BufferAttribute(cols,3));wheel.add(new R.Mesh(wg,new R.MeshBasicMaterial({vertexColors:true,side:R.DoubleSide})));wb.mesh(wheel);
  const ptr=new Batch();cone(ptr,.9,2.90,1.67,.085,.20,.085,0xffdf98,[0,0,Math.PI]);rect(ptr,.9,2.13,1.66,.14,.14,.07,0xffd882,[0,0,Math.PI/4]);ptr.mesh(hut,true);
  const labelTexture=(name,color='#e9f4f8')=>{const c=document.createElement('canvas');c.width=384;c.height=80;const g=c.getContext('2d');g.fillStyle='#183946ee';g.fillRect(4,4,376,72);g.strokeStyle=color;g.lineWidth=3;g.strokeRect(5,5,374,70);g.fillStyle='#fff8ec';g.font='bold 33px Arial';g.textAlign='center';g.textBaseline='middle';g.fillText(String(name||'Геолог').slice(0,24),192,41,342);const tex=new R.CanvasTexture(c);tex.colorSpace=R.SRGBColorSpace;return tex;};
  const avatars=new Map(),targetMeshes=new Map();
  function makePeer(id,p){const group=new R.Group(),body=new Batch(),suit=(id===window.VolcanoCoop?.selfId)?0x267d87:0xaf6245;rect(body,0,1.07,0,.53,.69,.38,suit);rect(body,0,1.30,-.207,.55,.085,.027,0xffd68a);rect(body,0,1.66,0,.43,.43,.42,0xe9bf9b);rect(body,0,1.66,-.22,.46,.12,.072,0x24434d);pole(body,0,1.91,0,.29,.19,suit);pole(body,0,1.82,0,.335,.08,0x21414c);rock(body,0,2.065,0,.13,.13,.13,0xe7f5f3);rect(body,0,1.16,.26,.43,.44,.22,0x315463);for(let side of [-1,1]){rect(body,side*.153,.43,0,.23,.64,.25,0x3c5667);rect(body,side*.153,.105,-.05,.29,.20,.38,0x223944);rect(body,side*.365,1.18,-.025,.18,.52,.21,suit,[.16,0,-side*.12]);rect(body,side*.365,.90,-.03,.22,.18,.23,0x294453);}body.mesh(group);const lab=new R.Sprite(new R.SpriteMaterial({map:labelTexture(p.name),depthWrite:false,transparent:true}));lab.position.set(0,2.41,0);lab.scale.set(1.87,.39,1);group.add(lab);sc.add(group);const record={group,x:Number(p.x)||0,z:Number(p.z)||0,yaw:Number(p.yaw)||0,lastName:p.name};avatars.set(id,record);return record;}
  const disposeObject=obj=>{obj.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry&&(!sharedGeo.has(o.geometry)||o.isInstancedMesh))o.geometry.dispose();if(o.material){o.material.map?.dispose();o.material.dispose();}});obj.parent?.remove(obj);};
  const sharedGeo=new Set([cubeGeom,coneGeom,poleGeom,stoneGeom,ballGeom,diskGeom,ringGeom,octGeom]);
  // Active targets, chosen per player because two independent five-target
  // courses overlap physically. Their radii and positions are authoritative.
  function target(id,t){const root=new R.Group(),a=new Batch(),light=new Batch();const col=0x397c82;a.put(targetBackGeom,[0,0,0],[1,1,1],0x31525d,[Math.PI/2,0,0]);light.put(diskGeom,[0,0,.074],[.62,.62,1],0xecdab0);light.put(diskGeom,[0,0,.076],[.47,.47,1],col);light.put(diskGeom,[0,0,.078],[.32,.32,1],0xf7edce);light.put(diskGeom,[0,0,.080],[.19,.19,1],0xc14f45);light.put(diskGeom,[0,0,.082],[.078,.078,1],0xffd078);a.mesh(root);light.mesh(root,true);root.scale.setScalar((t.radius||.65)/.65);sc.add(root);targetMeshes.set(id,root);return root;}
  const snowParticles=new R.InstancedMesh(octGeom,new R.MeshBasicMaterial({color:0xe7f7fb}),64);snowParticles.frustumCulled=false;snowParticles.count=0;sc.add(snowParticles);
  const throwBalls=new R.InstancedMesh(ballGeom,new R.MeshLambertMaterial({color:0xf5fbff}),8);throwBalls.frustumCulled=false;throwBalls.count=0;sc.add(throwBalls);
  let particles=[],throws=[],lastT=0,wheelSpin=null,wheelAngle=0,paused=false;const scratch=new R.Object3D();
  const xyz=(o,fallback)=>o&&[o.x,o.y,o.z].every(Number.isFinite)?new V(o.x,o.y,o.z):fallback?.clone()||null;
  function addFlurry(pos,t){if(reduced())return;for(let i=0;i<9;i++)particles.push({pos:pos.clone(),vel:new V((rand()-.5)*3,rand()*2.8,(rand()-.5)*3),start:t,life:.28+rand()*.30,size:.035+rand()*.05});particles=particles.slice(-64);}
  function effects(e,t=lastT){if(!e)return;if(['throw','hit','target_hit'].includes(e.kind)){if(reduced())return;const from=xyz(e.from),to=xyz(e.to);if(from&&to){throws.push({from,to,start:t,life:clamp(from.distanceTo(to)*.025,.13,.53)});throws=throws.slice(-8);if(e.kind!=='throw')addFlurry(to,t);}}else if(e.kind==='spin'){let n=Number(e.number);if(!Number.isFinite(n))n=0;n=clamp(Math.round(n),0,36);const destined=Math.PI/2-(n+.5)*TAU/37,delta=((destined-wheelAngle)%TAU+TAU)%TAU;wheelSpin={start:t,base:wheelAngle,end:wheelAngle+delta+TAU*(reduced()?0:2),duration:reduced()?0.04:1.45};}}
  // Soft drifting snow uses one compact point cloud, no textures or shadows.
  const snowG=new R.BufferGeometry(),snowP=new Float32Array(180*3);for(let i=0;i<180;i++){snowP[i*3]=(rand()-.5)*45;snowP[i*3+1]=rand()*10;snowP[i*3+2]=(rand()-.5)*45;}snowG.setAttribute('position',new R.BufferAttribute(snowP,3));const snowM=new R.PointsMaterial({color:0xe3f5ff,size:.052,transparent:true,opacity:.64,depthWrite:false});const snow=new R.Points(snowG,snowM);snow.visible=!reduced();sc.add(snow);
  function resize(){const w=Math.max(1,canvas.clientWidth||innerWidth||1),h=Math.max(1,canvas.clientHeight||innerHeight||1);const coarse=matchMedia('(pointer:coarse)').matches,low=typeof navigator.deviceMemory==='number'&&navigator.deviceMemory<4;gl.setPixelRatio(Math.min(devicePixelRatio||1,coarse||low?1:1.35,1650/w));gl.setSize(w,h,false);camera.aspect=w/h;camera.fov=w<h?80:67;camera.updateProjectionMatrix();}
  function render(t,state={}){
   if(paused||canvas.hidden||!canvas.isConnected)return;const self=state.self||{},dt=clamp(t-lastT,0,.1);lastT=t;
   const X=Number(self.x)||0,Z=Number(self.z)||0,Y=(Number(self.y)>1?Number(self.y):1.95);camera.position.set(X,Y,Z);camera.rotation.set(clamp(Number(self.pitch)||0,-1.49,1.49),Number(self.yaw)||0,0);camera.updateMatrixWorld();sky.position.copy(camera.position);
   const id=self.id||window.VolcanoCoop?.selfId,remote=Array.isArray(state.peers)?state.peers:Object.values(state.peers||{}),live=new Set(),speed=1-Math.exp(-dt*16);
   for(const p of remote){if(!p||p.id===id||p.zone&&p.zone!=='arena')continue;const key=String(p.id??p.playerId??'partner');live.add(key);const a=avatars.get(key)||makePeer(key,p);const nx=Number(p.x)||0,nz=Number(p.z)||0,ny=Number(p.yaw)||0;const moved=Math.hypot(a.x-nx,a.z-nz)>.035;a.x+=(nx-a.x)*speed;a.z+=(nz-a.z)*speed;const delta=Math.atan2(Math.sin(ny-a.yaw),Math.cos(ny-a.yaw));a.yaw+=delta*speed;a.group.position.set(a.x,moved&&!reduced()?Math.abs(Math.sin(t*12))*.045:0,a.z);a.group.rotation.y=a.yaw;}
   for(const [k,a] of avatars)if(!live.has(k)){disposeObject(a.group);avatars.delete(k);}
   const incoming=Array.isArray(state.targets)?state.targets:Object.values(state.targets||{}),owned=incoming.filter(q=>!q.ownerId||q.ownerId===id),targets=owned.length||incoming.some(q=>q.ownerId===id)?owned:((state.mode==='targets'||self.game==='targets')?[]:incoming);const active=new Set(),look=new V(camera.position.x,camera.position.y,camera.position.z);
   for(const q of targets){if(!q||q.active===false||q.hit||![q.x,q.y,q.z].every(Number.isFinite))continue;const k=String(q.id??q.targetId);if(active.has(k))continue;active.add(k);let m=targetMeshes.get(k)||target(k,q);m.position.set(q.x,q.y,q.z);m.lookAt(look);}
   for(const [k,m] of targetMeshes)if(!active.has(k)){disposeObject(m);targetMeshes.delete(k);}
   for(const e of state.events||[])effects(e,t);
   let n=0;throws=throws.filter(p=>t-p.start<p.life);for(const f of throws){const u=clamp((t-f.start)/f.life,0,1);scratch.position.copy(f.from).lerp(f.to,u);scratch.position.y+=Math.sin(Math.PI*u)*.22;scratch.scale.setScalar(.105);scratch.rotation.set(0,0,0);scratch.updateMatrix();throwBalls.setMatrixAt(n++,scratch.matrix);}throwBalls.count=n;if(n)throwBalls.instanceMatrix.needsUpdate=true;
   n=0;particles=particles.filter(p=>t-p.start<p.life);for(const p of particles){const a=t-p.start;scratch.position.copy(p.pos).addScaledVector(p.vel,a);scratch.position.y-=a*a*4.6;scratch.scale.setScalar(Math.max(.001,p.size*(1-a/p.life)));scratch.rotation.set(a*7,a*8,0);scratch.updateMatrix();snowParticles.setMatrixAt(n++,scratch.matrix);}snowParticles.count=n;if(n)snowParticles.instanceMatrix.needsUpdate=true;
   if(wheelSpin){const u=clamp((t-wheelSpin.start)/wheelSpin.duration,0,1),smooth=1-Math.pow(1-u,3);wheelAngle=wheelSpin.base+(wheelSpin.end-wheelSpin.base)*smooth;if(u>=1)wheelSpin=null;wheel.rotation.z=wheelAngle;}
   if(snow.visible)snow.position.set(Math.sin(t*.19)*.8,-t%2,Math.cos(t*.17)*.65);gl.render(sc,camera);
  }
  function dispose(){if(paused)return;paused=true;disposeObject(sc);gl.dispose();}
  resize();return {render,resize,effects,dispose,renderer:gl,scene:sc,camera};
 }
 window.VolcanoArenaScene=Object.freeze({create:makeArena,portal});installPortal();
})();

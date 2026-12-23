/* Volcano · visual-only pass. No gameplay, persistence, event dispatch, or network hooks. */
(() => {
  'use strict';
  try {
    if (typeof THREE === 'undefined' || !glacier || !vent || !renderer) return;
    const R = THREE;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const clock = { value: 0 };
    const tick = () => { clock.value = reduced.matches ? 0 : time % 8192; };
    const worldVertex = 'varying vec3 vxPoint;';
    const recolor = (mesh, tag, fragment, ticking = false) => {
      if (!mesh) return;
      const mat = mesh.material.clone();
      mat.onBeforeCompile = shader => {
        shader.uniforms.vxTime = clock;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\n' + worldVertex)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvxPoint = (modelMatrix * vec4(position,1.)).xyz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\n' + worldVertex + '\nuniform float vxTime;')
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + fragment);
      };
      mat.customProgramCacheKey = () => 'volcano-facet-v2-' + tag;
      mesh.material = mat;
      if (ticking) mesh.onBeforeRender = tick;
    };
    // This batch contains the *existing* molten cracks, below the ice. Keep the
    // rocks dark and animate heat only where the original artist painted lava.
    const bedrock = scene.children.find(o => o.isMesh && o !== glacier && o.material === paint);
    recolor(bedrock, 'bedrock', `
      float hot = smoothstep(.40,.70,diffuseColor.r) * (1.-smoothstep(.18,.46,diffuseColor.b));
      float drift = .5 + .5*sin(vxPoint.x*1.95 + vxPoint.y*.67 + vxTime*1.15 + .85*sin(vxPoint.z*.95-vxTime*.33));
      float slab=.76+.20*clamp(vxPoint.y/24.,0.,1.);
      diffuseColor.rgb *= mix(slab,1.,hot);
      diffuseColor.rgb += vec3(.065,.155,.008) * drift * hot;
    `, true);
    // Straight planes and actual bevels do the work: no extra mesh per ice tile,
    // no texture reads, and no opaque overlay hiding the original damage cracks.
    if (renderer.capabilities.isWebGL2 || renderer.extensions.has('OES_standard_derivatives')) {
      recolor(glacier, 'ice', `
        vec3 fN = cross(dFdx(vxPoint),dFdy(vxPoint));
        fN *= inversesqrt(max(dot(fN,fN),1e-12));
        vec3 toEye = normalize(cameraPosition-vxPoint);
        fN = faceforward(fN,-toEye,fN);
        vec3 iceKey = vec3(-.4815,.8427,-.2408);
        float faceLight = max(dot(fN,iceKey),0.);
        float rim = 1.-clamp(dot(fN,toEye),0.,1.); rim*=rim;
        float clearIce = smoothstep(.11,.55,max(diffuseColor.g,diffuseColor.b));
        float s = max(dot(fN, normalize(iceKey+toEye)),0.); s*=s; s*=s; s*=s; s*=s;
        float seam = .5 + .5*sin(vxPoint.y*5.6 + vxPoint.z*.68 + vxPoint.x*.27);
        float tint = (1.-smoothstep(5.,16.,length(vxPoint.xz))) * smoothstep(13.,24.,vxPoint.y);
        float glacialBand=.5+.5*sin(vxPoint.y*11.0+vxPoint.x*.61+vxPoint.z*.34);
        float frost=pow(max(fN.y,0.),2.)*smoothstep(.7,.97,glacialBand);
        diffuseColor.rgb *= mix(.89,.81+.20*faceLight+.025*seam,clearIce);
        diffuseColor.rgb += clearIce * (vec3(.019,.040,.068)*rim + vec3(.10,.15,.17)*s + vec3(.014,.025,.030)*frost);
        diffuseColor.rgb = mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.08,.86,.67)+vec3(.10,.026,0.),tint*.48);
      `);
      if (!renderer.capabilities.isWebGL2) glacier.material.extensions = { derivatives:true };
    }
    // One opaque surface, depth tested like the original basin. Keep all rock
    // silhouettes, sparks, plume, progress-dependent eruption and original light.
    const pool = new R.Mesh(new R.CircleGeometry(4.32,48), new R.ShaderMaterial({
      uniforms:{ vxTime:clock },
      vertexShader:'varying vec2 p; void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:`varying vec2 p; uniform float vxTime;
        void main(){
          float t=vxTime*.34; float r=length(p);
          vec2 q=p+.32*vec2(sin(p.y*1.9+t),cos(p.x*1.45-t*.81));
          float flow=.54*sin(q.x*3.+q.y*.7+t)+.31*sin(q.y*2.8-q.x+t*.72)+.15*sin((q.x+q.y)*4.1-t);
          float seam=1.-smoothstep(.035,.19,abs(flow));
          float shell=smoothstep(.01,.76,abs(flow));
          vec3 c=mix(vec3(.97,.145,.012),vec3(.39,.038,.012),shell);
          c=mix(c,vec3(1.,.57,.065),seam*.88);
          float eddy = .5+.5*sin(r*4.5 - t*1.6 + 1.7*sin(q.x*1.6+q.y*1.5));
          c += vec3(.10,.035,.006)*(1.-smoothstep(.5,4.32,r));
          c += seam * eddy * vec3(.16,.12,.024);
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }));
    pool.name='Volcano_LavaSurface'; pool.rotation.x=-Math.PI/2;
    pool.position.y=24.184; pool.onBeforeRender=tick; vent.add(pool);
    // Exactly the same vein identity as core/server. A single instanced mesh
    // uses three short faceted crystal points, with no collision or ray-target
    // participation. Instancing does not alter the glacier's vertex offsets.
    if (typeof isVein === 'function' && typeof thickness === 'function') {
      const spots = tiles.filter(isVein);
      if (spots.length) {
        const verts = [], tint = [], up = new R.Vector3(0,1,0);
        const gold = new R.Color(0xf1bb62), base = new R.Color(0x276570), tip = new R.Color(0xe0ffed);
        // Surface geometry is intentionally angular, opaque and depth-tested;
        // unlike translucent billboards it won't overdraw nearby ice cracks.
        const prism = (cx,cz,rad,ht,dx,dz,angle) => {
          const sides=5;
          const ring = (j,y,scale) => {
            const a=angle+j*Math.PI*2/sides;
            return [cx+dx*y+Math.cos(a)*rad*scale,y*ht,cz+dz*y+Math.sin(a)*rad*scale];
          };
          const triangle=(a,b,c,col)=>{for(const v of [a,b,c]){verts.push(...v);tint.push(col.r,col.g,col.b);}};
          for (let j=0;j<sides;j++) {
            const col=base.clone().lerp(gold,.17+.5*((j+2)%sides)/(sides-1));
            const peak=tip.clone().lerp(gold,.12+.36*(j%2));
            const a=ring(j,0,.88), b=ring(j+1,0,.88), c=ring(j+1,.67,1), d=ring(j,.67,1);
            triangle(a,b,c,col);triangle(a,c,d,col);
            triangle(d,c,[cx+dx,ht,cz+dz],peak);
          }
        };
        prism(0,0,.13,.53,.025,.014,.2);
        prism(-.14,.018,.076,.34,-.09,.035,1.1);
        prism(.124,-.06,.085,.38,.094,-.050,.7);
        const g = new R.BufferGeometry();
        g.setAttribute('position',new R.Float32BufferAttribute(verts,3));
        g.setAttribute('color',new R.Float32BufferAttribute(tint,3));
        const m = new R.InstancedMesh(g,new R.MeshBasicMaterial({side:R.DoubleSide,vertexColors:true}),spots.length);
        m.name='Volcano_CrystalVeins'; m.frustumCulled=false;
        m.instanceMatrix.setUsage(R.DynamicDrawUsage); m.raycast=()=>{};
        scene.add(m);
        const scratch = new R.Object3D(), pos = new R.Vector3(), u = new R.Vector3(), v = new R.Vector3(), norm = new R.Vector3(), origin=new R.Vector3();
        const spotState = new Int16Array(spots.length); spotState.fill(-1);
        const syncVeins = () => {
          if (!spots.some((o,i)=>spotState[i]!==o.l)) return;
          let count=0;
          spots.forEach((o,i)=>{
            spotState[i]=o.l;
            if (o.l>=layers) return;
            // The two top-corner points define the exact diagonal shared by the
            // rendered ice triangles; fit crystal base to this slope rather
            // than floating above an analytically sampled terrain surface.
            const h=thickness(o), a0=o.a-o.da*.897, a1=o.a+o.da*.897;
            const A=polar(o.r-.065,a0,h), B=polar(o.r-.065,a1,h), E=polar(o.r-step+.065,a1,h);
            pos.fromArray(A).lerp(v.fromArray(E),.5);
            origin.fromArray(A); u.fromArray(B).sub(origin); v.fromArray(E).sub(origin);
            norm.crossVectors(u,v).normalize();if(norm.y<0)norm.negate();
            scratch.position.copy(pos).addScaledVector(norm,.012);
            scratch.quaternion.setFromUnitVectors(up,norm); scratch.rotateY(o.i*.382);
            scratch.scale.setScalar(.84+.18*o.l/(layers-1));scratch.updateMatrix();
            m.setMatrixAt(count++,scratch.matrix);
          });
          m.count=count;m.instanceMatrix.needsUpdate=true;
        };
        syncVeins();
        const oldBefore=m.onBeforeRender;
        m.onBeforeRender=function(...args){oldBefore.apply(this,args);syncVeins();};
        // onBeforeRender is skipped for count=0, so watch the glacier instead
        // as well (a reconnect/reset may restore the exhausted vein).
        const oldIce=glacier.onBeforeRender;
        glacier.onBeforeRender=function(...args){oldIce.apply(this,args);syncVeins();};
      }
    }
    // Existing particle budget and trajectories are unchanged. Round the old
    // snow dots, soften their edges, and make existing fracture shards catch
    // the light on their individual facets. No extra particle systems.
    if (typeof flakes!=='undefined' && flakes.isPoints) {
      flakes.material = flakes.material.clone();
      flakes.material.onBeforeCompile = shader => {
        shader.fragmentShader=shader.fragmentShader.replace('#include <map_particle_fragment>',`#include <map_particle_fragment>
          float snowDist = length(gl_PointCoord-.5)*2.;
          diffuseColor.a*=1.-smoothstep(.54,1.,snowDist);
          diffuseColor.rgb *= vec3(.91,.97,1.);`);
      };
      flakes.material.customProgramCacheKey=()=> 'volcano-snow-v2';
    }
    if (typeof debris!=='undefined' && debris.isInstancedMesh) {
      debris.material = debris.material.clone();
      debris.material.onBeforeCompile=shader=>{
        shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying float vxShard;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvxShard=.70+.30*abs(dot(normalize((instanceMatrix*vec4(normal,0.)).xyz),vec3(-.4815,.8427,-.2408)));');
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vxShard;')
          .replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb *= vxShard;');
      };
      debris.material.customProgramCacheKey=()=> 'volcano-fracture-v2';
    }
    // Reward is local HUD decoration only. It follows actual cash increases, not
    // speculative remote events; the compact counter stays readable throughout.
    const cash=document.getElementById('cash');
    let balance=Number(data.money)||0;
    if(cash && typeof MutationObserver!=='undefined') new MutationObserver(() => {
      const next=Number(data.money)||0;
      if (next>balance && !reduced.matches && cash.animate) cash.animate([
        {color:'#fff2bb',textShadow:'0 0 11px #ffbd53',transform:'translateY(-2px)'},
        {color:'',textShadow:'none',transform:'translateY(0)'}
      ],{duration:340,easing:'ease-out'});
      balance=next;
    }).observe(cash,{childList:true});
  } catch (e) { console.warn('Volcano optional visuals:', e); }
})();

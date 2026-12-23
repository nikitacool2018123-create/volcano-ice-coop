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
      mat.customProgramCacheKey = () => 'volcano-facet-v1-' + tag;
      mesh.material = mat;
      if (ticking) mesh.onBeforeRender = tick;
    };
    // This batch contains the *existing* molten cracks, below the ice. Keep the
    // rocks dark and animate heat only where the original artist painted lava.
    const bedrock = scene.children.find(o => o.isMesh && o !== glacier && o.material === paint);
    recolor(bedrock, 'bedrock', `
      float hot = smoothstep(.40,.70,diffuseColor.r) * (1.-smoothstep(.18,.46,diffuseColor.b));
      float drift = .5 + .5*sin(vxPoint.x*1.95 + vxPoint.y*.67 + vxTime*1.15 + .85*sin(vxPoint.z*.95-vxTime*.33));
      diffuseColor.rgb *= mix(.92,1.,hot);
      diffuseColor.rgb += vec3(.035,.115,.008) * drift * hot;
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
        diffuseColor.rgb *= mix(.90,.86+.15*faceLight+.025*seam,clearIce);
        diffuseColor.rgb += clearIce * (vec3(.014,.040,.064)*rim + vec3(.08,.13,.15)*s);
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
          c+=vec3(.09,.038,.002)*(1.-smoothstep(.5,4.32,r));
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }));
    pool.name='Volcano_LavaSurface'; pool.rotation.x=-Math.PI/2;
    pool.position.y=24.184; pool.onBeforeRender=tick; vent.add(pool);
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

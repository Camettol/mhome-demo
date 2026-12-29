'use strict';
(()=>{
  const cfg=window.MHOME_CONTACTS||{};
  for(const button of all('[data-contact]')){
    const key=button.dataset.contact;
    const text=(cfg[key]||'').trim();
    if(text){
      button.hidden=false;
      if(key==='phoneHref' && cfg.phoneDisplay){
        const lbl=button.querySelector('[data-phone-label]');
        if(lbl) lbl.textContent=cfg.phoneDisplay;
      }
    }else{
      button.hidden=true;
    }
    button.onclick=()=>{
      const val=(cfg[key]||'').trim();
      if(val){
        if(key==='phoneHref'){
          if(/^tel:\+?[0-9\-\(\)\s]+$/.test(val)){
            window.location.href=val;
            return;
          }
        }else{
          const allowed=key==='telegramUrl'?['t.me','telegram.me']:['wa.me','api.whatsapp.com'];
          try{
            const url=new URL(val);
            if(url.protocol==='https:' && allowed.includes(url.hostname) && url.pathname.length>1){
              window.open(url.href,'_blank','noopener,noreferrer');
              return;
            }
          }catch{}
        }
      }
      const note=$('#note');
      note.hidden=false;
      note.textContent=(key==='telegramUrl'?'Telegram. ':key==='whatsappUrl'?'WhatsApp. ':'Телефон. ')+(cfg.labelNote||'');
      note.scrollIntoView({block:'nearest'});
    };
  }

  const studio=$('.studio');
  const glCanvas=$('.studio-gl');
  const canvas=$('.studio-2d');
  const ctx=canvas.getContext('2d');
  const W=canvas.width, H=canvas.height;
  const peach='#ffb575', cream='#fff4dc', sage='#9cc4b4';
  const phases=['Планировка · 37,8 м²','Реальный 3D-объём','Подбор отделки','Обзор изнутри 360°'];
  const styleNotes=[
    ['Гостиная · дуб, букле, шторная ниша 3900 K','#eae5da','#cfad84','#51504d'],
    ['Кухня-столовая · матовые фасады и встроенная техника','#e6dfd3','#cfad84','#4e4d49'],
    ['Санузел · нейтральный свет 4000 K и керамогранит','#dbd9d2','#9c9a94','#51504d']
  ];
  const zoneTitles=['Гостиная и рабочая зона','Кухня-столовая','Санузел'];
  const zoneImgs=['views/hero-living.jpg','views/hero-kitchen.jpg','views/hero-bathroom.jpg'];
  const scans=zoneImgs.map(src=>{const img=new Image();img.src=src.replace('views/','views/mobile/');return img;});
  const roomAreas={};
  (bundle.apartment.rooms||[]).forEach(r=>{
    if(r&&r.id&&Number.isFinite(r.area_m2)) roomAreas[r.id]=r.area_m2.toFixed(1).replace('.',',')+' м²';
  });
  const planTf=TourCore.makeMapTransform(scene.bounds,W,H,126);

  /* Безопасные центры подписей комнат: строго в свободной зоне, вдали от стен и дверей */
  const roomLabelPos={};
  (scene.rooms||[]).forEach(r=>{
    if(r.role==='kitchen_living'){
      roomLabelPos[r.id]=[3.62,2.05];
    }else if(r.role==='hallway'){
      roomLabelPos[r.id]=[2.68,6.52];
    }else if(r.polys&&r.polys[0]){
      roomLabelPos[r.id]=TourScene.poleOfInaccessibility(r.polys[0]);
    }else{
      roomLabelPos[r.id]=r.label;
    }
  });

  /* ---------- Чистая экструзия толстых замкнутых 3D-стен с проемами + подиума ---------- */
  function buildSolidWallAndBaseMeshes(){
    const pos=[], nrm=[], col=[];
    function addTri(a,b,c,n,color){
      const e1=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], e2=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
      const cr=TourCore.cross(e1,e2);
      const l=Math.hypot(cr[0],cr[1],cr[2]);
      if(!(l>1e-9)) return;
      const un=TourCore.norm(n);
      if(TourCore.dot(cr,un)<0){const t=b;b=c;c=t;}
      for(const v of [a,b,c]){
        pos.push(v[0],v[1],v[2]);
        nrm.push(un[0],un[1],un[2]);
        col.push(color[0],color[1],color[2]);
      }
    }
    function addQuad(a,b,c,d,n,color){
      addTri(a,b,c,n,color);
      addTri(a,c,d,n,color);
    }
    function addWallBox(pA,u,v,s0,s1,ht,z0,z1,wallCol,capCol){
      if(s1-s0<=1e-4||z1-z0<=1e-4) return;
      const pt=(s,side,z)=>[pA[0]+u[0]*s+v[0]*side,pA[1]+u[1]*s+v[1]*side,z];
      const a0=pt(s0,-ht,z0), b0=pt(s1,-ht,z0), c0=pt(s1,ht,z0), d0=pt(s0,ht,z0);
      const a1=pt(s0,-ht,z1), b1=pt(s1,-ht,z1), c1=pt(s1,ht,z1), d1=pt(s0,ht,z1);
      addQuad(a0,b0,b1,a1,[-v[0],-v[1],0],wallCol);
      addQuad(c0,d0,d1,c1,[v[0],v[1],0],wallCol);
      addQuad(d0,a0,a1,d1,[-u[0],-u[1],0],wallCol);
      addQuad(b0,c0,c1,b1,[u[0],u[1],0],wallCol);
      addQuad(a1,b1,c1,d1,[0,0,1],capCol);
      addQuad(d0,c0,b0,a0,[0,0,-1],wallCol);
    }

    const H=scene.height||2.6;
    const wallCol=[0.93,0.90,0.84], capCol=[0.98,0.96,0.91];
    const walls=scene.walls||[], openings=scene.openings||[];
    for(const w of walls){
      const ext0=w.caps&&w.caps.start==='half_thickness_union'?w.t/2:0;
      const ext1=w.caps&&w.caps.end==='half_thickness_union'?w.t/2:0;
      const u=w.u, v=[-u[1],u[0]], ht=w.t/2;
      const sStart=-ext0, sEnd=w.L+ext1;
      const cuts=openings
        .filter(o=>o.wall_id===w.id)
        .map(o=>({s0:Math.max(sStart,o.s0),s1:Math.min(sEnd,o.s1),z0:o.z0,z1:o.z1}))
        .filter(c=>c.s1-c.s0>0.02)
        .sort((p,q)=>p.s0-q.s0);
      let cur=sStart;
      for(const c of cuts){
        addWallBox(w.a,u,v,cur,c.s0,ht,0,H,wallCol,capCol);
        addWallBox(w.a,u,v,c.s0,c.s1,ht,0,c.z0,wallCol,wallCol);
        addWallBox(w.a,u,v,c.s0,c.s1,ht,c.z1,H,wallCol,capCol);
        cur=Math.max(cur,c.s1);
      }
      addWallBox(w.a,u,v,cur,sEnd,ht,0,H,wallCol,capCol);
    }
    const solidWalls={
      pos:new Float32Array(pos),
      nrm:new Float32Array(nrm),
      col:new Float32Array(col),
      count:pos.length/3
    };

    // Плита-подиум под квартирой по габаритам bounds
    const bPos=[], bNrm=[], bCol=[];
    function bTri(a,b,c,n,color){
      const e1=[b[0]-a[0],b[1]-a[1],b[2]-a[2]], e2=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];
      const cr=TourCore.cross(e1,e2);
      if(!(Math.hypot(cr[0],cr[1],cr[2])>1e-9)) return;
      const un=TourCore.norm(n);
      if(TourCore.dot(cr,un)<0){const t=b;b=c;c=t;}
      for(const v of [a,b,c]){bPos.push(v[0],v[1],v[2]);bNrm.push(un[0],un[1],un[2]);bCol.push(color[0],color[1],color[2]);}
    }
    function bQuad(a,b,c,d,n,color){bTri(a,b,c,n,color);bTri(a,c,d,n,color);}
    if(scene.bounds){
      const mnX=scene.bounds.minX-0.20, mxX=scene.bounds.maxX+0.20;
      const mnY=scene.bounds.minY-0.20, mxY=scene.bounds.maxY+0.20;
      const z0=-0.16, z1=-0.005, pc=[0.84,0.81,0.75], sc=[0.66,0.64,0.58];
      const p0=[mnX,mnY,z0], p1=[mxX,mnY,z0], p2=[mxX,mxY,z0], p3=[mnX,mxY,z0];
      const q0=[mnX,mnY,z1], q1=[mxX,mnY,z1], q2=[mxX,mxY,z1], q3=[mnX,mxY,z1];
      bQuad(q0,q1,q2,q3,[0,0,1],pc);
      bQuad(p3,p2,p1,p0,[0,0,-1],sc);
      bQuad(p0,p1,q1,q0,[0,-1,0],sc);
      bQuad(p1,p2,q2,q1,[1,0,0],sc);
      bQuad(p2,p3,q3,q2,[0,1,0],sc);
      bQuad(p3,p0,q0,q3,[-1,0,0],sc);
    }
    const baseSlab={
      pos:new Float32Array(bPos),
      nrm:new Float32Array(bNrm),
      col:new Float32Array(bCol),
      count:bPos.length/3
    };
    return {solidWalls,baseSlab};
  }

  const solidGeo=buildSolidWallAndBaseMeshes();

  /* ---------- WebGL-рендер реального 3D-макета и 360°-панорамы изнутри ---------- */
  const gl=glCanvas?(glCanvas.getContext('webgl',{antialias:true,alpha:true,premultipliedAlpha:true})||glCanvas.getContext('experimental-webgl',{antialias:true,alpha:true})):null;
  let meshProg=null, eqProg=null, meshBuffers=null, eqQuad=null, panoTex=null, panoReady=false, panoLoading=false;
  let aptCenter=[2.6,3.5,0.85], aptRadius=4.0;
  if(scene.bounds){
    aptCenter=[(scene.bounds.minX+scene.bounds.maxX)/2,(scene.bounds.minY+scene.bounds.maxY)/2,(scene.height||2.6)*0.45];
    aptRadius=Math.hypot(scene.bounds.maxX-scene.bounds.minX,scene.bounds.maxY-scene.bounds.minY)*0.55;
  }

  function compileShader(type,src){
    const s=gl.createShader(type);
    gl.shaderSource(s,src);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)||'shader');
    return s;
  }
  function createProgram(vs,fs){
    const p=gl.createProgram();
    gl.attachShader(p,compileShader(gl.VERTEX_SHADER,vs));
    gl.attachShader(p,compileShader(gl.FRAGMENT_SHADER,fs));
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p)||'link');
    return p;
  }

  function initWebGL(){
    if(!gl||meshProg) return;
    try{
      meshProg=createProgram(
        'attribute vec3 a_pos,a_nrm,a_col;'+
        'uniform mat4 u_vp; uniform float u_scaleZ,u_liftZ;'+
        'varying vec3 v_pos,v_nrm,v_col;'+
        'void main(){'+
          'vec3 p=vec3(a_pos.xy,a_pos.z*u_scaleZ+u_liftZ);'+
          'v_pos=p; v_nrm=normalize(vec3(a_nrm.xy,a_nrm.z/max(u_scaleZ,0.08))); v_col=a_col;'+
          'gl_Position=u_vp*vec4(p,1.0);'+
        '}',
        'precision highp float;'+
        'varying vec3 v_pos,v_nrm,v_col;'+
        'uniform float u_alpha,u_ceilH,u_tint;'+
        'void main(){'+
          'vec3 n=normalize(gl_FrontFacing?v_nrm:-v_nrm);'+
          'vec3 key=normalize(vec3(0.45,0.52,0.74));'+
          'vec3 fill=normalize(vec3(-0.55,-0.32,0.46));'+
          'float d=max(dot(n,key),0.0);'+
          'float f=max(dot(n,fill),0.0);'+
          'float hemi=0.5+0.5*n.z;'+
          'float aoFloor=0.82+0.18*smoothstep(0.0,0.40,max(v_pos.z,0.0));'+
          'float aoCeil=0.90+0.10*(1.0-smoothstep(u_ceilH-0.35,u_ceilH,max(v_pos.z,0.0)));'+
          'float lit=aoFloor*aoCeil*(0.90+0.10*hemi)*(0.54+0.34*d+0.14*f);'+
          'vec3 clay=mix(v_col,vec3(0.95,0.92,0.86),u_tint);'+
          'gl_FragColor=vec4(clay*lit*u_alpha,u_alpha);'+
        '}'
      );
      eqProg=createProgram(
        'attribute vec2 a_pos; void main(){ gl_Position=vec4(a_pos,0.0,1.0); }',
        'precision highp float;'+
        'uniform sampler2D u_pano; uniform vec2 u_size;'+
        'uniform float u_aspect,u_tanHalfFov,u_centerAz;'+
        'uniform vec3 u_fwd,u_right,u_up;'+
        'const float PI=3.141592653589793;'+
        'void main(){'+
          'vec2 ndc=(gl_FragCoord.xy/u_size)*2.0-1.0;'+
          'vec3 d=normalize(u_fwd+u_right*(ndc.x*u_tanHalfFov*u_aspect)+u_up*(ndc.y*u_tanHalfFov));'+
          'float az=(abs(d.x)+abs(d.y)>1e-6)?atan(d.x,d.y):0.0;'+
          'float u=fract((az-u_centerAz)/(2.0*PI)+0.5);'+
          'float v=0.5-asin(clamp(d.z,-1.0,1.0))/PI;'+
          'gl_FragColor=texture2D(u_pano,vec2(u,v));'+
        '}'
      );
      const pack=m=>{
        if(!m||!m.count) return null;
        const bPos=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,bPos);gl.bufferData(gl.ARRAY_BUFFER,m.pos,gl.STATIC_DRAW);
        const bNrm=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,bNrm);gl.bufferData(gl.ARRAY_BUFFER,m.nrm,gl.STATIC_DRAW);
        const bCol=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,bCol);gl.bufferData(gl.ARRAY_BUFFER,m.col,gl.STATIC_DRAW);
        return {bPos,bNrm,bCol,count:m.count};
      };
      meshBuffers={
        base:pack(solidGeo.baseSlab),
        main:pack(scene.meshes.main),
        walls:pack(solidGeo.solidWalls),
        doors:pack(scene.meshes.doors),
        items:pack(scene.meshes.items),
        glass:pack(scene.meshes.glass)
      };
      eqQuad=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,eqQuad);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
    }catch{
      meshProg=null;eqProg=null;
    }
  }

  function ensurePanoTexture(){
    if(!visible||!gl||panoReady||panoLoading||!window.mHomeLoadPanoSource) return;
    panoLoading=true;
    const cfg=styles[0].panos['pano-B'];
    window.mHomeLoadPanoSource(cfg.src).then(src=>{
      const im=new Image();
      im.onload=()=>{
        if(!gl||!visible||step!==3){panoLoading=false;return;}
        const maxTex=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));
        let texSrc=im;
        if(im.naturalWidth>maxTex||im.naturalHeight>maxTex){
          const c=document.createElement('canvas');
          c.width=Math.min(im.naturalWidth,maxTex);
          c.height=Math.min(im.naturalHeight,maxTex/2);
          c.getContext('2d').drawImage(im,0,0,c.width,c.height);
          texSrc=c;
        }
        panoTex=gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D,panoTex);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texSrc);
        panoReady=true;
        panoLoading=false;
        paint();
      };
      im.onerror=()=>{panoLoading=false;};
      im.src=src;
    }).catch(()=>{panoLoading=false;});
  }

  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let step=0, running=!reduced.matches, visible=false, elapsed=0, last=0, raf=0;
  const duration=6400;
  const ease=(v,a,b)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};

  function drawPoly(pts,fill,stroke,lw=1){
    if(!pts||!pts.length) return;
    ctx.beginPath();
    for(let i=0;i<pts.length;i++){
      const c=planTf.toCanvas(pts[i]);
      if(i===0) ctx.moveTo(c[0],c[1]);
      else ctx.lineTo(c[0],c[1]);
    }
    ctx.closePath();
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lw;ctx.stroke();}
  }

  function drawCover(im){
    const arIm=im.naturalWidth/im.naturalHeight, arC=W/H;
    let sw=im.naturalWidth, sh=im.naturalHeight, sx=0, sy=0;
    if(arIm>arC){sw=sh*arC; sx=(im.naturalWidth-sw)/2;}
    else{sh=sw/arC; sy=(im.naturalHeight-sh)/2;}
    ctx.drawImage(im,sx,sy,sw,sh,0,0,W,H);
  }

  function renderPlanStep(t){
    if(glCanvas) glCanvas.style.opacity='0';
    // 1. Фон и архитектурная сетка
    ctx.strokeStyle='rgba(255,255,255,0.04)';
    ctx.lineWidth=1;
    for(let x=0;x<=W;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
    for(let y=0;y<=H;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}

    const zoneAlpha=ease(t,0.02,0.34);
    const wallAlpha=ease(t,0.12,0.46);
    const openAlpha=ease(t,0.28,0.62);
    const labelAlpha=ease(t,0.45,0.78);

    // 2. Зоны комнат реальной квартиры
    ctx.save();
    ctx.globalAlpha=zoneAlpha;
    (scene.rooms||[]).forEach(r=>{
      const isWet=r.role==='bathroom'||r.role==='hallway';
      const fill=isWet?'rgba(148,196,184,0.20)':'rgba(255,226,186,0.15)';
      (r.polys||[]).forEach(ring=>drawPoly(ring,fill,null,0));
    });
    if(scene.dividers&&scene.dividers.length){
      ctx.setLineDash([7,6]);
      ctx.strokeStyle='rgba(255,181,117,0.42)';
      ctx.lineWidth=1.4;
      scene.dividers.forEach(d=>{
        const a=planTf.toCanvas(d[0]), b=planTf.toCanvas(d[1]);
        ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
      });
      ctx.setLineDash([]);
    }
    ctx.restore();

    // 3. Контуры мебели из реального layout (включая Г-образный шкаф гардеробной)
    ctx.save();
    ctx.globalAlpha=zoneAlpha*0.92;
    (scene.items||[]).forEach(it=>{
      const aid=String(it.asset_id||'');
      const fill=/RUG/.test(aid)?'rgba(255,255,255,0.05)':'rgba(255,244,220,0.13)';
      drawPoly(it.ring,fill,'rgba(255,244,220,0.40)',1.1);
    });
    ctx.restore();

    // 4. Монолитные реальные стены: сначала внешний темный контур, затем единая чистая заливка без угловых линий перехлеста
    ctx.save();
    ctx.globalAlpha=wallAlpha;
    (scene.wallRects||[]).forEach(wr=>drawPoly(wr.ring,null,'rgba(20,30,25,0.95)',3.2));
    (scene.wallRects||[]).forEach(wr=>drawPoly(wr.ring,'#f3ead8',null,0));
    ctx.restore();

    // 5. Окна и реальные дуги открывания дверей (включая D1 в санузел)
    ctx.save();
    ctx.globalAlpha=openAlpha;
    (scene.openings||[]).forEach(o=>{
      if(o.kind!=='window') return;
      const a=planTf.toCanvas(o.a), b=planTf.toCanvas(o.b);
      ctx.strokeStyle='#88d4ec';
      ctx.lineWidth=Math.max(4,planTf.scale*0.13);
      ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
    });
    (scene.swings||[]).forEach(sw=>{
      const hc=planTf.toCanvas(sw.hinge), oc=planTf.toCanvas(sw.open), cc=planTf.toCanvas(sw.closed);
      ctx.strokeStyle=peach;ctx.lineWidth=2.2;
      ctx.beginPath();ctx.moveTo(hc[0],hc[1]);ctx.lineTo(oc[0],oc[1]);ctx.stroke();
      const a0=Math.atan2(cc[1]-hc[1],cc[0]-hc[0]), a1=Math.atan2(oc[1]-hc[1],oc[0]-hc[0]);
      const diff=(a1-a0+Math.PI*2)%(Math.PI*2);
      ctx.setLineDash([5,4]);ctx.lineWidth=1.4;
      ctx.beginPath();ctx.arc(hc[0],hc[1],sw.r*planTf.scale,a0,a1,diff>Math.PI);ctx.stroke();
      ctx.setLineDash([]);
    });
    ctx.restore();

    // 6. Чистые подписи комнат на пилюлях (строго без наезда на стены и двери) + внешние габариты
    if(labelAlpha>0.01){
      ctx.save();
      ctx.globalAlpha=labelAlpha;
      ctx.textAlign='center';ctx.textBaseline='middle';
      (scene.rooms||[]).forEach(r=>{
        const lp=roomLabelPos[r.id]||r.label;
        const c=planTf.toCanvas(lp);
        const area=roomAreas[r.id]||'';
        ctx.font='600 14px "Segoe UI", sans-serif';
        const tw=ctx.measureText(r.name).width;
        const bw=Math.max(tw+24,90), bh=area?42:26;
        ctx.fillStyle='rgba(22,31,26,0.88)';
        ctx.strokeStyle='rgba(255,244,220,0.20)';
        ctx.lineWidth=1;
        ctx.beginPath();ctx.roundRect(c[0]-bw/2,c[1]-bh/2,bw,bh,9);ctx.fill();ctx.stroke();
        ctx.fillStyle=cream;
        ctx.fillText(r.name,c[0],area?c[1]-8:c[1]);
        if(area){
          ctx.font='500 12px "Segoe UI", sans-serif';
          ctx.fillStyle=sage;
          ctx.fillText(area,c[0],c[1]+10);
        }
      });

      // Размерные линии по внешнему контуру bounds
      const b=scene.bounds;
      const p0=planTf.toCanvas([b.minX,b.maxY]), p1=planTf.toCanvas([b.maxX,b.maxY]);
      const p2=planTf.toCanvas([b.minX,b.minY]);
      const wMm=Math.round((b.maxX-b.minX)*1000).toLocaleString('ru-RU')+' мм';
      const hMm=Math.round((b.maxY-b.minY)*1000).toLocaleString('ru-RU')+' мм';
      ctx.strokeStyle='rgba(156,196,180,0.65)';ctx.lineWidth=1.3;
      const topY=p0[1]-34;
      ctx.beginPath();
      ctx.moveTo(p0[0],topY-7);ctx.lineTo(p0[0],topY+7);
      ctx.moveTo(p0[0],topY);ctx.lineTo(p1[0],topY);
      ctx.moveTo(p1[0],topY-7);ctx.lineTo(p1[0],topY+7);
      ctx.stroke();
      ctx.fillStyle='#24312b';ctx.fillRect((p0[0]+p1[0])/2-56,topY-12,112,22);
      ctx.font='600 14px "Segoe UI", sans-serif';ctx.fillStyle=sage;
      ctx.fillText(wMm,(p0[0]+p1[0])/2,topY);

      const leftX=p0[0]-38;
      ctx.beginPath();
      ctx.moveTo(leftX-7,p0[1]);ctx.lineTo(leftX+7,p0[1]);
      ctx.moveTo(leftX,p0[1]);ctx.lineTo(leftX,p2[1]);
      ctx.moveTo(leftX-7,p2[1]);ctx.lineTo(leftX+7,p2[1]);
      ctx.stroke();
      ctx.save();ctx.translate(leftX-16,(p0[1]+p2[1])/2);ctx.rotate(-Math.PI/2);
      ctx.fillText(hMm,0,0);
      ctx.restore();

      // Аккуратный маркер контроля проема санузла D1
      const bathDoor=(scene.openings||[]).find(o=>o.kind==='door_gap'&&o.width_mm===800)||(scene.openings||[]).find(o=>o.kind==='door_gap');
      if(bathDoor){
        const mid=[(bathDoor.a[0]+bathDoor.b[0])/2,(bathDoor.a[1]+bathDoor.b[1])/2];
        const mc=planTf.toCanvas(mid);
        const pulse=13+4*Math.sin(t*12);
        ctx.beginPath();ctx.arc(mc[0],mc[1],pulse,0,Math.PI*2);ctx.fillStyle='rgba(255,181,117,0.24)';ctx.fill();
        ctx.beginPath();ctx.arc(mc[0],mc[1],5.5,0,Math.PI*2);ctx.fillStyle=peach;ctx.fill();
      }
      ctx.restore();
    }

    // Мягкая линия прохода (исключительно в границах чертежа)
    if(t>0.36&&t<0.92){
      const sx=180+ease(t,0.36,0.92)*(W-360);
      const grad=ctx.createLinearGradient(sx-45,0,sx,0);
      grad.addColorStop(0,'rgba(255,181,117,0)');
      grad.addColorStop(1,'rgba(255,181,117,0.14)');
      ctx.fillStyle=grad;ctx.fillRect(sx-45,90,45,H-175);
      ctx.strokeStyle='rgba(255,181,117,0.48)';ctx.lineWidth=1.4;
      ctx.beginPath();ctx.moveTo(sx,90);ctx.lineTo(sx,H-85);ctx.stroke();
    }
  }

  function drawMeshBuffer(buf,scaleZ,liftZ,alpha,tint){
    if(!buf||alpha<=0.01) return;
    const pPos=gl.getAttribLocation(meshProg,'a_pos');
    const pNrm=gl.getAttribLocation(meshProg,'a_nrm');
    const pCol=gl.getAttribLocation(meshProg,'a_col');
    gl.bindBuffer(gl.ARRAY_BUFFER,buf.bPos);gl.enableVertexAttribArray(pPos);gl.vertexAttribPointer(pPos,3,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf.bNrm);gl.enableVertexAttribArray(pNrm);gl.vertexAttribPointer(pNrm,3,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf.bCol);gl.enableVertexAttribArray(pCol);gl.vertexAttribPointer(pCol,3,gl.FLOAT,false,0,0);
    gl.uniform1f(gl.getUniformLocation(meshProg,'u_scaleZ'),scaleZ);
    gl.uniform1f(gl.getUniformLocation(meshProg,'u_liftZ'),liftZ);
    gl.uniform1f(gl.getUniformLocation(meshProg,'u_alpha'),alpha);
    gl.uniform1f(gl.getUniformLocation(meshProg,'u_tint'),tint);
    gl.drawArrays(gl.TRIANGLES,0,buf.count);
  }

  function render3DVolumeStep(t){
    initWebGL();
    if(!gl||!meshProg||!meshBuffers){
      renderPlanStep(1);
      return;
    }
    if(glCanvas) glCanvas.style.opacity='1';
    const tilt=ease(t,0.02,0.44);
    const wallRise=0.03+0.97*ease(t,0.12,0.66);
    const furnRise=ease(t,0.42,0.90);
    const az=-2.32+0.36*ease(t,0.08,0.96);
    const elev=1.38-0.62*tilt;
    const cam=TourCore.orbitPose({target:aptCenter,dist:aptRadius*1.86,az,elev,fovY:41});
    const vp=TourCore.viewProjection(cam,W/H);

    gl.viewport(0,0,W,H);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);
    gl.disable(gl.BLEND);

    gl.useProgram(meshProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(meshProg,'u_vp'),false,vp);
    gl.uniform1f(gl.getUniformLocation(meshProg,'u_ceilH'),scene.height||2.6);

    drawMeshBuffer(meshBuffers.base,1.0,0.0,1.0,0.20);
    drawMeshBuffer(meshBuffers.main,1.0,0.0,1.0,0.16);
    drawMeshBuffer(meshBuffers.walls,wallRise,0.0,1.0,0.08);
    drawMeshBuffer(meshBuffers.doors,wallRise,0.0,1.0,0.15);
    if(furnRise>0.04){
      drawMeshBuffer(meshBuffers.items,Math.max(0.05,furnRise),0.0,1.0,0.22);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      drawMeshBuffer(meshBuffers.glass,wallRise,0.0,0.45*furnRise,0.0);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    const badgeAlpha=ease(t,0.35,0.72);
    if(badgeAlpha>0.02){
      ctx.save();
      ctx.globalAlpha=badgeAlpha;
      ctx.fillStyle='rgba(24,33,28,0.84)';
      ctx.strokeStyle='rgba(255,181,117,0.45)';
      ctx.lineWidth=1.2;
      ctx.beginPath();ctx.roundRect(W-285,36,245,42,21);ctx.fill();ctx.stroke();
      ctx.fillStyle=cream;ctx.font='600 15px "Segoe UI", sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillText('Высота потолков · 2 600 мм',W-162,57);
      ctx.restore();
    }
  }

  function renderMaterialStep(t){
    if(glCanvas) glCanvas.style.opacity='0';
    const cycle=t*3, n=Math.min(2,Math.floor(cycle)), x=ease(cycle-n,0.05,0.80)*W;
    const prev=scans[(n+2)%3], cur=scans[n];
    if(prev&&prev.naturalWidth) drawCover(prev);
    ctx.save();ctx.beginPath();ctx.rect(0,0,x,H);ctx.clip();
    if(cur&&cur.naturalWidth) drawCover(cur);
    ctx.restore();
    const wave=ctx.createLinearGradient(x-90,0,x,0);
    wave.addColorStop(0,'rgba(255,255,255,0)');
    wave.addColorStop(1,'rgba(255,239,204,0.60)');
    ctx.fillStyle=wave;ctx.fillRect(x-90,0,90,H);
    ctx.strokeStyle=cream;ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();
    const shade=ctx.createLinearGradient(0,0,0,H);
    shade.addColorStop(0,'rgba(21,30,23,0.68)');
    shade.addColorStop(0.28,'rgba(21,30,23,0)');
    shade.addColorStop(0.68,'rgba(21,30,23,0)');
    shade.addColorStop(1,'rgba(21,30,23,0.82)');
    ctx.fillStyle=shade;ctx.fillRect(0,0,W,H);
    const activeStyle=x>W*0.46?n:(n+2)%3;
    ctx.textAlign='center';ctx.fillStyle=cream;ctx.font='600 40px Georgia, serif';
    ctx.fillText(zoneTitles[activeStyle],W/2,H-152);
    ctx.fillStyle='rgba(255,244,220,0.84)';ctx.font='500 20px "Segoe UI", sans-serif';
    ctx.fillText(styleNotes[activeStyle][0],W/2,H-112);
    styleNotes[activeStyle].slice(1).forEach((color,idx)=>{
      ctx.beginPath();ctx.arc(W/2-44+idx*44,H-68,14,0,Math.PI*2);
      ctx.fillStyle=color;ctx.fill();
      ctx.strokeStyle=cream;ctx.lineWidth=2;ctx.stroke();
    });
  }

  function renderInsideTourStep(t){
    initWebGL();
    ensurePanoTexture();
    const sweep=Math.sin(t*Math.PI*2-Math.PI/2);
    const yaw=0.58+0.92*sweep;
    const pitch=-0.09+0.03*Math.cos(t*Math.PI*2);
    const fov=70;

    if(gl&&eqProg&&panoReady&&panoTex){
      if(glCanvas) glCanvas.style.opacity='1';
      const cfg=styles[0].panos['pano-B'];
      const basis=TourCore.cameraBasis(yaw,pitch);
      gl.viewport(0,0,W,H);
      gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);
      gl.useProgram(eqProg);
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,panoTex);
      gl.uniform1i(gl.getUniformLocation(eqProg,'u_pano'),0);
      gl.uniform2f(gl.getUniformLocation(eqProg,'u_size'),W,H);
      gl.uniform1f(gl.getUniformLocation(eqProg,'u_aspect'),W/H);
      gl.uniform1f(gl.getUniformLocation(eqProg,'u_tanHalfFov'),Math.tan(fov*TourCore.DEG/2));
      gl.uniform1f(gl.getUniformLocation(eqProg,'u_centerAz'),(cfg.centerAzimuthDeg||0)*TourCore.DEG);
      gl.uniform3fv(gl.getUniformLocation(eqProg,'u_fwd'),basis.fwd);
      gl.uniform3fv(gl.getUniformLocation(eqProg,'u_right'),basis.right);
      gl.uniform3fv(gl.getUniformLocation(eqProg,'u_up'),basis.up);
      const aPos=gl.getAttribLocation(eqProg,'a_pos');
      gl.bindBuffer(gl.ARRAY_BUFFER,eqQuad);gl.enableVertexAttribArray(aPos);gl.vertexAttribPointer(aPos,2,gl.FLOAT,false,0,0);
      gl.drawArrays(gl.TRIANGLES,0,6);
    }else{
      if(glCanvas) glCanvas.style.opacity='0';
      if(scans[0]&&scans[0].naturalWidth) drawCover(scans[0]);
    }

    const topSh=ctx.createLinearGradient(0,0,0,150);
    topSh.addColorStop(0,'rgba(18,24,20,0.72)');topSh.addColorStop(1,'rgba(18,24,20,0)');
    ctx.fillStyle=topSh;ctx.fillRect(0,0,W,150);
    const botSh=ctx.createLinearGradient(0,H-200,0,H);
    botSh.addColorStop(0,'rgba(18,24,20,0)');botSh.addColorStop(1,'rgba(18,24,20,0.78)');
    ctx.fillStyle=botSh;ctx.fillRect(0,H-200,W,200);

    const ptA=points.find(p=>p.id==='pano-A');
    const ptB=points.find(p=>p.id==='pano-B');
    if(ptA&&ptB){
      const cam={pos:ptB.pos,yaw,pitch,fovY:fov};
      const proj=TourCore.projectPoint([ptA.pos[0],ptA.pos[1],0.02],cam,W,H);
      if(proj && proj[0]>120 && proj[0]<W-120 && proj[1]>240 && proj[1]<H-110){
        const pulse=1+0.12*Math.sin(t*14);
        ctx.save();
        ctx.beginPath();ctx.ellipse(proj[0],proj[1],38*pulse,16*pulse,0,0,Math.PI*2);
        ctx.fillStyle='rgba(255,181,117,0.22)';ctx.fill();
        ctx.strokeStyle=cream;ctx.lineWidth=2.5;ctx.stroke();
        ctx.beginPath();ctx.ellipse(proj[0],proj[1],14,6,0,0,Math.PI*2);
        ctx.fillStyle=peach;ctx.fill();
        ctx.fillStyle='rgba(24,33,28,0.86)';
        ctx.beginPath();ctx.roundRect(proj[0]-92,proj[1]-52,184,32,16);ctx.fill();
        ctx.fillStyle=cream;ctx.font='600 14px "Segoe UI", sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText('Кухня и столовая →',proj[0],proj[1]-36);
        ctx.restore();
      }
    }

    const deg=Math.round((yaw*180/Math.PI+360)%360);
    ctx.save();
    ctx.fillStyle='rgba(24,33,28,0.78)';
    ctx.strokeStyle='rgba(255,244,220,0.32)';
    ctx.lineWidth=1;
    ctx.beginPath();ctx.roundRect(W/2-155,34,310,40,20);ctx.fill();ctx.stroke();
    ctx.fillStyle=peach;ctx.beginPath();ctx.arc(W/2-132,54,5,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=cream;ctx.font='600 14px "Segoe UI", sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText('Камера внутри комнаты · '+deg+'°',W/2+6,54);
    ctx.restore();
  }

  function paint(){
    const t=elapsed/duration;
    $('.progress div').style.transform='scaleX('+((step+t)/4)+')';
    ctx.clearRect(0,0,W,H);
    if(step===0) renderPlanStep(t);
    else if(step===1) render3DVolumeStep(t);
    else if(step===2) renderMaterialStep(t);
    else renderInsideTourStep(t);
  }

  function show(n){
    step=n;
    elapsed=reduced.matches&&!running?duration*0.94:0;
    all('[data-step]').forEach((btn,i)=>btn.setAttribute('aria-pressed',i===step));
    $('.mobile-detail').textContent=all('[data-step] b')[n].textContent;
    $('#phase').textContent=phases[n];
    $('#counter').textContent='0'+(n+1)+' / 04';
    $('#listing').hidden=n!==3;
    paint();
  }
  function tick(now){
    if(!visible||document.hidden||!running) return;
    if(last && now-last < 32){raf=requestAnimationFrame(tick);return;}
    if(last) elapsed+=Math.min(80,now-last);
    last=now;
    if(elapsed>=duration) show((step+1)%4);
    paint();
    raf=requestAnimationFrame(tick);
  }
  function sync(){
    cancelAnimationFrame(raf);last=0;
    if(!visible && panoTex){gl.deleteTexture(panoTex);panoTex=null;panoReady=false;}
    $('#play').textContent=running?'Ⅱ':'▶';
    $('#play').setAttribute('aria-label',running?'Пауза':'Воспроизвести');
    if(visible && running && !document.hidden) raf=requestAnimationFrame(tick);
  }
  all('[data-step]').forEach((btn,i)=>btn.onclick=()=>{show(i);if(!running){elapsed=duration*0.94;paint();}sync();});
  $('#play').onclick=()=>{running=!running;sync();};
  document.addEventListener('visibilitychange',sync);
  reduced.onchange=()=>{running=!reduced.matches;show(step);sync();};
  new IntersectionObserver(([e])=>{visible=e.isIntersecting && e.intersectionRatio>=0.2;sync();},{threshold:0.2}).observe(studio||canvas);
  show(0);sync();
})();

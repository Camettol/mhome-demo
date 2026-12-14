'use strict';
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
const styles=window.TOUR_STYLES, bundle=window.TOUR_BUNDLE;
const scene=TourScene.fromApartment(bundle.apartment,bundle.layout);
const points=TourViewer.makeTourPoints(scene,styles[0].panos);
const names={'pano-A':'Кухня','pano-B':'Гостиная','pano-hallway':'Прихожая','pano-bathroom':'Санузел','pano-wardrobe':'Гардеробная'};
const notes=[
 ['Светлая древесина и белые фасады. Тонкие линии оставляют больше места для света.','#eae5da','#c9aa87','#a59d91'],
 ['Медовый дуб, матовая штукатурка и мягкий текстиль для тихих домашних вечеров.','#d7c6ae','#b98d62','#77523c'],
 ['Рельефные панели, латунные детали и дубовая ёлочка задают ритм интерьеру.','#d4c7b9','#ad8444','#54463b']
];
const view=i=>'views/'+styles[i].id+'.jpg';
let chosen=1, active=-1, viewer, busy=false, pendingPoint;
const select=$('#style'),msg=$('#message');
for(const el of all('select'))styles.forEach((s,i)=>{
  const label=el.getAttribute('aria-label');
  const prefix=matchMedia('(max-width:540px)').matches && el!==select?(label.endsWith('слева')?'Слева · ':'Справа · '):'';
  el.add(new Option(prefix+s.title,i));
});
for(const [i,s] of styles.entries()){
  if(i!==1){
    const im=new Image();im.alt='';im.src='views/hero-'+s.id+'.jpg';$('.photos').append(im);
  }
  $('.lines').append(document.createElement('span'));
  const card=document.createElement('button');
  card.className='card';
  card.innerHTML='<img loading="lazy" src="'+'views/hero-'+s.id+'.jpg'+'" alt=""><small>Стиль 0'+(i+1)+notes[i].slice(1).map(c=>'<i style="background:'+c+'"></i>').join('')+'</small><h3>'+s.title+'</h3><span class="desc">'+notes[i][0]+'</span><span class="open">Смотреть в 360° ↗</span>';
  card.onclick=()=>{choose(i);enter()};
  $('.cards').append(card);
}
function choose(i){
  chosen=(i+3)%3;
  const s=styles[chosen];
  all('.photos img').forEach(im=>im.classList.toggle('current',im.getAttribute('src')==='views/hero-'+s.id+'.jpg'));
  $('#styleId').textContent='Стиль 0'+(chosen+1)+' / 03';
  $('#styleTitle').textContent=s.title;
  all('.lines span').forEach((el,n)=>el.classList.toggle('on',n===chosen));
  select.value=chosen;
  if(viewer)loadTour();
}
choose(1);
$('.prev').onclick=()=>choose(chosen-1);
$('.next').onclick=()=>choose(chosen+1);
const [a,b]=all('.pairs select');
let pair=[0,2];
function compare(l,r){
  pair=[l,r];a.value=l;b.value=r;
  $('#left').src=view(l);$('#right').src=view(r);
  $('#left').alt=styles[l].title;$('#right').alt=styles[r].title;
}
a.onchange=()=>compare(+a.value,+a.value===pair[1]?pair[0]:pair[1]);
b.onchange=()=>compare(+b.value===pair[0]?pair[1]:pair[0],+b.value);
$('#swap').onclick=()=>compare(pair[1],pair[0]);
$('.split input').oninput=e=>$('.split').style.setProperty('--cut',e.target.value+'%');
compare(...pair);

const map=$('#map canvas');
const transform=TourViewer.drawFloorPlan(map.getContext('2d'),930,930,scene,{points:[],byId:{},mode:'dollhouse'},{pad:52,bg:'#f6f3ed'});
for(const [i,id] of Object.keys(names).entries()){
  const pt=points.find(p=>p.id===id);
  const [x,y]=transform.toCanvas(pt.pos);
  const pin=document.createElement('button'),row=document.createElement('button');
  pin.className='pin';pin.textContent=i+1;pin.setAttribute('aria-label',names[id]);
  pin.style.left=x/9.3+'%';pin.style.top=y/9.3+'%';
  row.innerHTML='<small>0'+(i+1)+'</small>'+names[id]+'<svg><use href="#arrow"/></svg>';
  pin.onclick=row.onclick=()=>enter(id);
  $('#map').append(pin);$('.places').append(row);
}
window.TOUR_PANO_DATA={};
async function source(src){
  if(location.protocol!=='file:')return src;
  // File images cannot be uploaded to WebGL as same-origin textures in Chromium.
  const script=document.createElement('script');
  script.src=src.replace(/^panos\//,'offline/').replace(/\.jpg$/,'.js');
  try{
    await new Promise((ok,fail)=>{script.onload=ok;script.onerror=fail;document.head.append(script)});
    const data=window.TOUR_PANO_DATA[src];
    if(!data?.startsWith('data:image/jpeg;base64,'))throw Error(src);
    return data;
  }finally{script.remove();delete window.TOUR_PANO_DATA[src]}
}
window.mHomeLoadPanoSource=source;
async function loadTour(){
  if(busy)return;
  if(viewer && active===chosen){
    if(pendingPoint){viewer.goTo(pendingPoint);pendingPoint=null}
    return;
  }
  busy=true;select.disabled=true;
  const index=chosen,style=styles[index];
  msg.textContent='Загрузка панорам…';
  try{
    const panos={};
    for(const [id,p] of Object.entries(style.panos)){
      panos[id]={...p,src:await source(p.src)};
      if(id==='pano-B')panos[id].startYawDeg=21;
    }
    if(!viewer){
      viewer=TourViewer.mount($('#tourRoot'),{scene,panos,startId:pendingPoint||'pano-B',dollhouseTextures:true});
      window.mHomeTour=viewer;
      if(viewer.tour.pointId==='pano-B')viewer.tour.setView(21*Math.PI/180,-.17);
      pendingPoint=null;
      if(!$('.mht-gl').getContext('webgl')){viewer.destroy();viewer=null;throw Error('WebGL')}
    }else{
      const frames=[];
      for(const pt of viewer.tour.points){
        const cfg=panos[pt.id],image=new Image();
        image.src=cfg.src;await image.decode();
        if(image.naturalWidth!==4096||image.naturalHeight!==2048)throw Error(pt.id);
        frames.push({pt,cfg,image});
      }
      for(const {pt,cfg,image} of frames){
        pt.pano=cfg.src;pt.centerAzimuth=cfg.centerAzimuthDeg*Math.PI/180;
        viewer.state.loading[pt.id]=false;
        viewer.uploadPanoImage(pt.id,image);
      }
    }
    active=index;
    $('#stage').dataset.style=style.id;
    msg.textContent='';
  }catch(e){
    console.error(e);
    if(active>=0)choose(active);
    msg.textContent=e.message==='WebGL'?'Включите WebGL в настройках браузера.':'Не удалось загрузить панорамы. Выберите стиль ещё раз.';
    return;
  }finally{select.disabled=false;busy=false}
  if(chosen!==active||pendingPoint)loadTour();
}
function enter(id){
  pendingPoint=id||null;
  $('#stage').scrollIntoView({block:'center'});
  loadTour();
}
all('a[href="#tour"]').forEach(link=>link.onclick=e=>{e.preventDefault();enter()});
select.onchange=()=>{choose(+select.value);if(!viewer)loadTour()};
new IntersectionObserver(entries=>{
  if(entries[0].isIntersecting&&!viewer)loadTour();
},{rootMargin:'150px'}).observe($('#stage'));
const reveal=new IntersectionObserver(entries=>entries.forEach(e=>{
  if(e.isIntersecting){e.target.classList.remove('wait');reveal.unobserve(e.target)}
}));
if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  all('.reveal').forEach(el=>{el.classList.add('wait');reveal.observe(el)});
function syncFull(){
  for(const btn of all('[data-full]')){
    const target=btn.dataset.full==='page'?document.documentElement:$('#stage');
    const on=document.fullscreenElement===target||target.classList.contains('expanded');
    const text=on?'Свернуть':'На весь экран';
    btn.querySelector('span').textContent=text;btn.setAttribute('aria-label',text);
  }
}
all('[data-full]').forEach(btn=>btn.onclick=async()=>{
  const target=btn.dataset.full==='page'?document.documentElement:$('#stage');
  if(document.fullscreenElement===target)return document.exitFullscreen();
  if(!target.classList.contains('expanded') && target.requestFullscreen){
    try{await target.requestFullscreen();return}catch{/* Embedded viewers may block native fullscreen. */}
  }
  target.classList.toggle('expanded');
  syncFull();
});
document.addEventListener('fullscreenchange',syncFull);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    all('.expanded').forEach(el=>el.classList.remove('expanded'));
    syncFull();
  }
});
syncFull();

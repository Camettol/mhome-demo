'use strict';
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
const bundle=window.TOUR_BUNDLE;
const styles=bundle.styleIds.map(id=>window.TOUR_STYLES.find(s=>s.id===id));
let style=styles[0];
const scene=TourScene.fromApartment(bundle.apartment,bundle.layout);
const points=TourViewer.makeTourPoints(scene,style.panos);
const names={'pano-A':'Кухня','pano-B':'Гостиная','pano-hallway':'Прихожая','pano-bathroom':'Санузел','pano-wardrobe':'Гардеробная'};
const heroZones=[
  {id:'pano-B', title:'Гостиная и рабочая зона', img:'views/hero-living.jpg', desc:'Скрытая ниша для штор 3900 K, белёный дуб, мягкое букле и дневной свет.', colors:['#eae5da','#cfad84','#51504d']},
  {id:'pano-A', title:'Кухня-столовая', img:'views/hero-kitchen.jpg', desc:'Гладкие фасады без ручек, встроенная техника, мойка без стыков и обеденный стол у окна.', colors:['#e6dfd3','#cfad84','#4e4d49']},
  {id:'pano-bathroom', title:'Санузел', img:'views/hero-bathroom.jpg', desc:'Нейтральный свет 4000 K, крупноформатный керамогранит, круглое зеркало и душевая.', colors:['#dbd9d2','#9c9a94','#51504d']}
];
let heroIdx=0, viewer, busy=false, pendingPoint;
const msg=$('#message');
function zonePhoto(url){
  const picture=document.createElement('picture');
  const source=document.createElement('source');
  source.media='(max-width:820px)';
  source.srcset=url.replace('views/','views/mobile/');
  const img=new Image();
  img.alt='';
  picture.append(source,img);
  img.src=url;
  return picture;
}


const details={
  S02:[
    ['Пейзажная фреска, мягкий диван с терракотовыми подушками и вертикальные рейки.', '#ede6da','#bda07e','#ac6648'],
    ['Светлая столешница, матовые фасады и подвес из тонированного стекла над столом.', '#eee7db','#d0b38b','#ad6646'],
    ['Дубовая тумба, вытянутое зеркало и тёплый оттенок камня.', '#e7dece','#b69472','#5b5148']
  ],
  S05:[
    ['Серо-голубые молдинги, изумрудные подушки и парные бра над светлым диваном.', '#758793','#075846','#f1e8de'],
    ['Жемчужные фасады с филёнками, мраморный фартук и бархатные стулья у окна.', '#f1e8de','#075846','#cbb99d'],
    ['Круглое зеркало в тонкой раме, широкая столешница и сатиновая латунь.', '#e6e0d9','#cbb99d','#f1e8de']
  ],
  S04:[
    ['Светлое дерево, мягкий текстиль и графичные детали в дневном свете.', '#f4efe4','#cad3c0','#ca9757'],
    ['Угловая кухня, цветной фартук и компактная обеденная группа у окна.', '#f4efe4','#b1c6c1','#d8b888'],
    ['Широкое зеркало над деревянной столешницей и контрастная фурнитура.', '#ebe7df','#d8b888','#494949']
  ]
};
function zone(i){
  const z=heroZones[i], data=details[style.id]?.[i];
  return data ? {...z,img:z.img.replace('hero-','hero-'+style.id+'-'),desc:data[0],colors:data.slice(1)} : z;
}
for(const group of all('.style-picker')){
  for(const item of styles){
    const button=document.createElement('button');
    button.type='button';
    button.dataset.style=item.id;
    button.setAttribute('aria-label',item.title);
    button.title=item.title;
    const title=document.createElement('span'),short=document.createElement('span');
    title.textContent=item.title;
    short.className='compact-title';
    short.textContent={S01:'Минимализм',S02:'Джапанди',S04:'Сканди',S05:'Ар-деко'}[item.id];
    button.append(title,short);
    button.onclick=()=>selectStyle(item);
    group.append(button);
  }
}
function selectStyle(item){
  style=item;
  for(const group of all('.style-picker')){
    for(const b of group.children){
      const on=b.dataset.style===item.id;
      b.setAttribute('aria-pressed',String(on));
      if(on)group.scrollLeft=b.offsetLeft-(group.clientWidth-b.offsetWidth)/2;
    }
  }
  $('#stage').dataset.style=style.id;
  $('.cta').setAttribute('aria-label','Открыть тур 360° · '+style.title);
  $('.cards').replaceChildren();
  for(let i=0;i<heroZones.length;i++){
    const z=zone(i);
    const card=document.createElement('button');
    card.className='card';
    card.innerHTML='<img loading="lazy" src="'+z.img.replace('views/','views/mobile/')+'" alt="'+z.title+'"><small>Зона 0'+(i+1)+z.colors.map(c=>'<i style="background:'+c+'"></i>').join('')+'</small><h3>'+z.title+'</h3><span class="desc">'+z.desc+'</span><span class="open">Открыть в 360° ↗</span>';
    card.onclick=()=>enter(z.id);
    $('.cards').append(card);
  }

  chooseZone(heroIdx);
  viewer?.setStyle(style);
}
for(const z of heroZones) $('.lines').append(document.createElement('span'));

function chooseZone(i){
  heroIdx=(i+heroZones.length)%heroZones.length;
  const z=zone(heroIdx);
  if(!all('.photos img').some(im=>im.getAttribute('src')===z.img))$('.photos').append(zonePhoto(z.img));
  all('.photos img').forEach(im=>im.classList.toggle('current',im.getAttribute('src')===z.img));
  $('#styleId').textContent=style.title+' · 0'+(heroIdx+1)+' / 0'+heroZones.length;
  $('#styleTitle').textContent=z.title;
  all('.lines span').forEach((el,n)=>el.classList.toggle('on',n===heroIdx));
}
selectStyle(style);
$('.prev').onclick=()=>chooseZone(heroIdx-1);
$('.next').onclick=()=>chooseZone(heroIdx+1);

const map=$('#map canvas');
const transform=TourViewer.drawFloorPlan(map.getContext('2d'),930,930,scene,{points:[],byId:{},mode:'dollhouse'},{pad:52,bg:'#f6f3ed'});
for(const [i,id] of Object.keys(names).entries()){
  const pt=points.find(p=>p.id===id);
  if(!pt)continue;
  const [x,y]=transform.toCanvas(pt.pos);
  const pin=document.createElement('button'),row=document.createElement('button');
  pin.className='pin';pin.textContent=i+1;pin.setAttribute('aria-label',names[id]);
  pin.style.left=x/9.3+'%';pin.style.top=y/9.3+'%';
  row.innerHTML='<small>0'+(i+1)+'</small>'+names[id]+'<svg><use href="#arrow"/></svg>';
  pin.onclick=row.onclick=()=>enter(id);
  $('#map').append(pin);$('.places').append(row);
}

async function loadTour(){
  if(busy)return;
  if(viewer){
    if(pendingPoint){viewer.goTo(pendingPoint);pendingPoint=null}
    return;
  }
  busy=true;
  msg.textContent='Загрузка панорам…';
  try{
    const panos={};
    const initialYaw = 178;
    for(const [id,p] of Object.entries(style.panos)){
      panos[id]={...p};
      if(id==='pano-B')panos[id].startYawDeg=initialYaw;
    }
    viewer=TourViewer.mount($('#tourRoot'),{scene,panos,startId:pendingPoint||'pano-B',dollhouseTextures:false,styleId:style.id,roomNames:names});
    window.mHomeTour=viewer;
    if(viewer.tour.pointId==='pano-B')viewer.tour.setView(initialYaw*Math.PI/180,-.14);
    pendingPoint=null;
    if(!$('.mht-gl').getContext('webgl')){viewer.destroy();viewer=null;throw Error('WebGL')}
    $('#stage').dataset.style=style.id;
    msg.textContent='';
  }catch(e){
    console.error(e);
    msg.textContent=e.message==='WebGL'?'Включите WebGL в настройках браузера.':'Не удалось загрузить панорамы. Обновите страницу.';
    return;
  }finally{busy=false}
  if(pendingPoint)loadTour();
}

function enter(id){
  pendingPoint=id||null;
  $('#stage').scrollIntoView({block:'center'});
  loadTour();
}

all('a[href="#tour"]').forEach(link=>link.onclick=e=>{e.preventDefault();enter(link.classList.contains('cta')?heroZones[heroIdx].id:null)});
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
  if(!target.classList.contains('expanded') && document.fullscreenEnabled && target.requestFullscreen && !matchMedia('(pointer:coarse)').matches){
    try{await target.requestFullscreen();return}catch{/* ignore */}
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

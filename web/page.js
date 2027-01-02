'use strict';
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const nav=$('nav'), burger=$('#burger'), resources=$('.resources');
function toggleMenu(state){
  nav.classList.toggle('open',state);
  burger.setAttribute('aria-expanded',state);
  if(!state) resources.open=false;
}
burger.onclick=()=>toggleMenu(!nav.classList.contains('open'));
document.addEventListener('click',e=>{
  if(!resources.contains(e.target)) resources.open=false;
  if(!e.target.closest('header')||e.target.closest('a,[data-start]'))toggleMenu(false);
});
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||$('dialog[open]'))return;
  if(resources.open){resources.open=false;resources.querySelector('summary').focus()}
  else if(nav.classList.contains('open')){toggleMenu(false);burger.focus()}
});
document.addEventListener('focusin',e=>{
  if(!e.target.closest('header'))toggleMenu(false);
  if(!resources.contains(e.target))resources.open=false;
});
const themeButton=$('#mode');
const root=document.documentElement;
const routes=['evidence','screening','lab/signal','lab/meta'];
function setMode(mode){
  root.classList.add("switching");
  requestAnimationFrame(()=>requestAnimationFrame(()=>root.classList.remove("switching")));
  root.dataset.theme=mode;
  const dark=mode==='dark';
  themeButton.title=dark?'Switch to light mode':'Switch to dark mode';
  themeButton.setAttribute('aria-label',themeButton.title);
  $('meta[name="theme-color"]').content=dark?'#30384c':'#fffaf7';
  for(const view of views)view.image='assets/img/screen-'+view.name+(dark?'-dark':'')+'.png';
  $('#workspace').src=views[activeTool].image;
  if(box.open&&library===views)renderLight();
}
function restoreMode(){
  let pref;
  try{
    pref=localStorage.getItem('cerebro-theme');
    if(!pref)localStorage.setItem('cerebro-theme','dark');
  }catch{}
  setMode(pref==='light'?'light':'dark');
}
themeButton.onclick=()=>{
  setMode(root.dataset.theme==='dark'?'light':'dark');
  try{localStorage.setItem('cerebro-theme',root.dataset.theme)}catch{}
};
window.addEventListener('pageshow',restoreMode);
window.addEventListener('storage',e=>{if(e.key==='cerebro-theme')restoreMode()});
const views=[
 ['Evidence search','Search PubMed, Europe PMC and ClinicalTrials.gov together. Review abstracts, merge duplicate records and save the papers that matter to your project.','evidence'],
 ['Systematic screening','Record why you included or excluded each paper. See those decisions take shape in a PRISMA flow diagram as the review progresses.','screening'],
 ['Signal analysis','Compare raw and filtered signals in Signal Studio. Inspect power by frequency and use the spectrogram to see when the signal changes.','signal'],
 ['Meta-analysis','Combine study estimates and inspect the result in forest and funnel plots. This workspace example uses synthetic estimates.','meta']
].map(([title,text,name])=>({title,text,name}));
const plates=[
 ['White matter pathways','This illustration uses bundled lines to represent the paths of nerve fibers through the brain.'],
 ['Synaptic transmission','This illustration shows two neurons meeting at a synapse, where one cell passes a signal to another.'],
 ['Cortical connections','This illustration depicts connections between regions in the two cerebral hemispheres.']
].map(([title,text],i)=>({title,text,image:all('.specimens img')[i].src}));
let activeArt=0, activeTool=0;
const selectors=all('.selector button');
function chooseArt(n){
  activeArt=n;
  all('.specimens img').forEach((img,i)=>{
    img.classList.toggle('visible',i===n);
    img.setAttribute('aria-hidden',i!==n);
    selectors[i].setAttribute('aria-pressed',i===n);
  });
  $('#caption').textContent=plates[n].title;
  scheduleSlide();
}
selectors.forEach((b,i)=>b.onclick=()=>chooseArt(i));
const auto=$('#autoplay');
let slideTimer,playing=!motion.matches, inView=true;
function scheduleSlide(){
  clearTimeout(slideTimer);
  const running=playing&&inView&&!document.hidden&&!$('dialog[open]');
  const label=playing?'Pause slideshow':'Play slideshow';
  auto.setAttribute('aria-label',label);
  auto.title=label;
  auto.classList.toggle('paused',!playing);
  $('#caption').setAttribute('aria-live',playing?'off':'polite');
  if(running)slideTimer=setTimeout(()=>chooseArt((activeArt+1)%plates.length),6000);
}
auto.onclick=()=>{playing=!playing;scheduleSlide()};
motion.addEventListener('change',()=>{playing=!motion.matches;scheduleSlide()});
document.addEventListener('visibilitychange',scheduleSlide);
window.addEventListener('pageshow',scheduleSlide);
new IntersectionObserver(([entry])=>{
  inView=entry.isIntersecting;
  scheduleSlide();
}).observe($('.visual'));
scheduleSlide();
let touch;
$('.art').addEventListener('touchstart',e=>{touch=e.touches[0]},{passive:true});
$('.art').addEventListener('touchend',e=>{
  if(!touch)return;
  const dx=e.changedTouches[0].clientX-touch.clientX,dy=e.changedTouches[0].clientY-touch.clientY;
  if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)*1.4)chooseArt((activeArt+(dx<0?1:2))%3);
  touch=null;
});
function chooseTool(n){
  activeTool=n;
  $('#tool-link').href='app/#'+routes[n];
  $('#tool-link').textContent='Open '+views[n].title.toLowerCase();
  all('.feature').forEach((b,i)=>b.setAttribute('aria-expanded',n===i));
  const img=$('#workspace');
  img.src=views[n].image;
  img.alt=views[n].title+' in Cerebro OS';
  if(!motion.matches)img.animate([{opacity:.2,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:340});
}
views.forEach(({title,text},i)=>{
  const b=document.createElement('button');
  b.className='feature';
  b.setAttribute('aria-expanded',i===0);
  b.innerHTML='<strong>'+title+'</strong><span>'+text+'</span>';
  b.onclick=()=>chooseTool(i);
  $('#tools').append(b);
});
const box=$('#lightbox');
let library,position;
function renderLight(){
  const item=library[position], tour=library===views;
  $('#light-label').textContent=tour?'Workspace tour':'Concept illustration';
  $('#light-title').textContent=item.title;
  $('#tour-link').hidden=!tour;
  if(tour)$('#tour-link').href='app/#'+routes[position];
  $('#large').src=item.image;
  $('#large').alt=item.title;
  $('.media').classList.toggle('zoomable',tour);
  $('.media').scrollLeft=0;
  $('#light-copy').textContent=item.text;
  $('#back').disabled=position===0;
  $('#next').textContent=position===library.length-1?'Done':'Next';
}
restoreMode();
function browse(lib,n){
  library=lib;position=n;renderLight();box.showModal();scheduleSlide();$('#next').focus();
}
$('#full-art').onclick=()=>browse(plates,activeArt);
$('.preview').onclick=()=>browse(views,activeTool);
$('[data-tour]').onclick=()=>browse(views,0);
$('#back').onclick=()=>{if(position>0){position--;renderLight();if(!position)$('#next').focus()}};
$('#next').onclick=()=>{if(position===library.length-1)box.close();else{position++;renderLight()}};
box.onkeydown=e=>{
  if(e.key==='ArrowRight')$('#next').click();
  if(e.key==='ArrowLeft')$('#back').click();
};
box.onclose=()=>{if(library===plates)chooseArt(position);else chooseTool(position)};
all('[data-start]').forEach(b=>b.onclick=()=>{
  $('#copied').textContent='';
  $('#start').showModal();scheduleSlide();
});
all('dialog').forEach(d=>{
  d.addEventListener('close',scheduleSlide);
  d.querySelector('.x').onclick=()=>d.close();
  d.onclick=e=>{
    if(e.target!==d)return;
    const r=d.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();
  };
});
$('#copy-code').onclick=async()=>{
  try{
    await navigator.clipboard.writeText($('code').textContent);
    $('#copied').textContent='Copied';
  }catch{
    const range=document.createRange();
    range.selectNodeContents($('code'));
    const selection=getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    $('#copied').textContent='Selected for manual copy';
  }
};
// Mean balanced accuracy (%) from docs/GRAZ-B-RESULTS.md on main.
// Columns are combined test sessions, session 4 and session 5.
const plans=[
  ['Screening only',69.85,69.13,70.73],
  ['+ 20 trials',71.22,70.85,71.70],
  ['+ 40 trials',71.11,71.47,70.87],
  ['+ 80 trials',71.97,71.18,72.89],
  ['+ All session 3',71.89,71.38,72.54],
  ['Session 3 only',71.70,71.71,71.75]
];
plans.forEach(([label])=>{
  const row=document.createElement('div');
  row.className='row';
  row.innerHTML='<span>'+label+'</span><span class="bar-bg"><span class="value"></span></span><b></b>';
  $('#plot').append(row);
});
function updatePlot(n){
  all('.segment button').forEach((b,i)=>b.setAttribute('aria-pressed',n===i));
  all('.row').forEach((row,i)=>{
    const v=plans[i][n+1];
    row.querySelector('.value').style.width=(v-50)/30*100+'%';
    row.querySelector('b').textContent=v.toFixed(2)+'%';
  });
}
all('.segment button').forEach((b,i)=>b.onclick=()=>updatePlot(i));
updatePlot(0);
// A decorative particle field. No generated signal is shown as research data.
const canvas=$('#dust'),ctx=canvas.getContext('2d');
const particles=Array.from({length:640},()=>({
  x:Math.random(),y:Math.random(),size:Math.random()**3*1.28+.24,
  phase:Math.random()*Math.PI*2,rate:Math.random()*.7+.25
}));
let w,h,handle,visible=true,last=0;
function fit(){
  const dpr=Math.min(devicePixelRatio||1,2);
  w=canvas.clientWidth;h=canvas.clientHeight;
  canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr);
  draw(0);
}
function draw(t){
  ctx.clearRect(0,0,w,h);
  for(const p of particles){
    const k=t*p.rate+p.phase,x=p.x*w+Math.sin(k*.36)*15,y=p.y*h+Math.cos(k*.32)*13;
    ctx.fillStyle=p.x>.65?'#d8b9ff':'#ffb18c';
    ctx.globalAlpha=.45+.31*Math.sin(k*1.7);
    ctx.beginPath();ctx.arc(x,y,p.size,0,Math.PI*2);ctx.fill();
  }
  // Small traveling highlights follow hand-drawn curves on each illustration.
  // Coordinates are in the original 1536 by 1024 artwork, not measured anatomy.
  if(motion.matches)return;
  ctx.save();
  ctx.translate(w*.19/1.38,h*.18/1.36);
  ctx.scale(w/1.38/1536,h/1.36/1024);
  ctx.globalCompositeOperation='lighter';
  const routes=[
    [[239,481,382,290,484,548,708,319],[443,446,658,411,837,150,1094,248],
     [699,564,924,540,997,258,1227,327],[769,658,935,617,985,488,1197,542],
     [877,945,841,766,750,687,599,673],[1073,817,1111,706,1219,729,1274,653]],
    [[395,315,544,358,443,524,644,484],[654,480,872,446,779,532,946,638],
     [406,311,297,310,213,195,190,73],[1142,681,1231,589,1232,518,1325,448]],
    [[404,430,474,247,719,137,846,236],[658,813,689,650,871,567,1025,533],
     [847,249,980,336,1010,305,1120,445],[427,636,593,507,628,557,741,371]]
  ];
  routes[activeArt].forEach((path,i)=>{
    const u=(t*(.125+.02*(i%3))+i*.388)%1,v=1-u;
    const point=j=>v*v*v*path[j]+3*u*v*v*path[j+2]+3*u*u*v*path[j+4]+u*u*u*path[j+6];
    const x=point(0),y=point(1);
    ctx.globalAlpha=.78*Math.sin(u*Math.PI)**2;
    const glow=ctx.createRadialGradient(x,y,0,x,y,46);
    glow.addColorStop(0,'#fff9d9');glow.addColorStop(.1,'#ffe2c7da');
    glow.addColorStop(.33,'#ffad7b5e');glow.addColorStop(1,'#ff805000');
    ctx.fillStyle=glow;
    ctx.fillRect(x-46,y-46,92,92);
  });
  ctx.restore();

}

function frame(t){
  if(t-last>38){draw(t/1000);last=t}
  handle=requestAnimationFrame(frame);
}
function refresh(){
  cancelAnimationFrame(handle);
  if(motion.matches)draw(0);
  if(!motion.matches&&visible&&!document.hidden)handle=requestAnimationFrame(frame);
}
new ResizeObserver(fit).observe(canvas);
new IntersectionObserver(([e])=>{visible=e.isIntersecting;refresh()}).observe(canvas);
motion.addEventListener('change',refresh);
document.addEventListener('visibilitychange',refresh);

// Decorative fiber bundles in the study invitation.
const ribbons=$('#ribbons');
for(let i=0;i<46;i++){
  const t=i/45;
  const strand=document.createElementNS('http://www.w3.org/2000/svg','path');
  strand.setAttribute('d',[
    'M 250 '+(330-t*60),
    'C 510 '+(125+t*225)+' 610 '+(480-245*t)+' 785 '+(146-70*t),
    'S 1010 '+(316*t-205)+' 1270 '+(133-255*t)
  ].join(' '));
  strand.setAttribute('opacity',.43+.45*Math.sin(t*Math.PI));
  ribbons.append(strand);
}

/* at cafe CIS manual interactions (from 在咖啡_CIS_品牌手冊.html v0.1). Data comes from #atc-cis-data so zh/en/ja share one script.
   Generated alongside tools/build-cis-brands.py; loaded only by /cis on atcafe.emoji.tw. */
(function(){
'use strict';
const D=JSON.parse(document.getElementById('atc-cis-data').textContent);
const RM=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const PAL={k:'#2B1712',r:'#984C37',R:'#6E3122',c:'#F1E3C2',w:'#FFFBF2',y:'#F0C15C',Y:'#C98F2A',d:'#5A2E1E',p:'#F4A9BE',b:'#7CC6E0',g:'#9DBB72',o:'#D99A55',O:'#A8652E',e:'#4A2A20',n:'#23302A',s:'#BFE3EF'};
const S={
at:`
...rrrrrr...
.rr......rr.
r..........r
r...rrr.r..r
r..r...rr..r
r..r....r..r
r..r...rr.r.
r...rrr.rr..
r...........
.r..........
..rr.....r..
....rrrrr...`,
latte:`
.....kkkkkk.....
...kkwwwwwwkk...
..kwwddddddwwk..
.kwddddddddddwk.
.kwddcccccdddwk.
kwddcdddddcdddwk
kwddcdcccdcdddwk
kwddcdcdcdcdddwk
kwddcdccccddddwk
kwddcdddddddddwk
kwdddccccdddddwk
.kwddddddddddwk.
.kwddddddddddwk.
..kwwddddddwwk..
...kkwwwwwwkk...
.....kkkkkk.....`,
vinyl:`
.....kkkkkk.....
...kkkkkkkkkk...
..kkeeeeeeeekk..
.kkekkkkkkkkekk.
.kekkeeeeeekkek.
kkekekkkkkkekekk
kekekkrrrrkkekek
kekekrrwyrrkekek
kekekrryrrrkekek
kekekkrrrrkkekek
kkekekkkkkkekekk
.kekkeeeeeekkek.
.kkekkkkkkkkekk.
..kkeeeeeeeekk..
...kkkkkkkkkk...
.....kkkkkk.....`,
bagel:`
................
.....kkkkkk.....
...kkoooowokk...
..koooooooooOk..
.kooowooooooOOk.
.koooookkkoooOk.
kooooOk...kooOOk
koowoOk...kowoOk
kooooOk...koooOk
.koooOOkkkOooOk.
.kOooooOOOoooOk.
..kOOoooooooOk..
...kkOOOOOOkk...
.....kkkkkk.....`,
coin:`
...kkkkkk...
.kkyyyyyykk.
.kyyyyyyyyk.
kyyYYYYYyyyk
kyYyyyyyYyyk
kyYyYYYyYyyk
kyYyYyyYYyyk
kyYyYYYYYYyk
kyYyyyyyyyyk
.kyYYYYYyyk.
.kkyyyyyykk.
...kkkkkk...`,
pin:`
...kkkkkk...
.kkrrrrrrkk.
.krrrrrrrrk.
krrrwwwwrrrk
krrwrrrrwrrk
krrwrwwrwrrk
krrwrwwwrrrk
krrrwrrrrrrk
.krrrwwwrrk.
.krrrrrrrrk.
..krrrrrrk..
...krrrrk...
....krrk....
.....kk.....`,
cup:`
.....w...w......
......w...w.....
.....w...w......
................
..kkkkkkkkkk....
..kwwwwwwwwk....
..kddddddddkkk..
..krrrrrrrrk.k..
..krrwwwwrrk.k..
..krrrrrrrrkkk..
..krrrrrrrrk....
...krrrrrrk.....
....kkkkkk......
.kccccccccccck..
..kkkkkkkkkkk...`,
cup2:`
......w...w.....
.....w...w......
......w...w.....
................
..kkkkkkkkkk....
..kwwwwwwwwk....
..kddddddddkkk..
..krrrrrrrrk.k..
..krrwwwwrrk.k..
..krrrrrrrrkkk..
..krrrrrrrrk....
...krrrrrrk.....
....kkkkkk......
.kccccccccccck..
..kkkkkkkkkkk...`,
take:`
...kkkkkk...
.kkwwwwwwkk.
kkkkkkkkkkkk
.kcccccccck.
.kcccccccck.
..krrrrrrk..
..krrwwrrk..
..krrrrrrk..
..kcccccck..
..kcccccck..
...kkkkkk...`,
onigiri:`
.......kk.......
......kwwk......
.....kwwwwk.....
.....kwwwwk.....
....kwwwwwwk....
....kwwwwwwk....
...kwwkwwkwwk...
...kwpwwwwpwk...
..kwwwwwwwwwwk..
..kwwnnnnnnwwk..
.kwwwnnnnnnwwwk.
.kwwwnnnnnnwwwk.
kwwwwnnnnnnwwwwk
kwwwwnnnnnnwwwwk
.kkkkkkkkkkkkkk.`,
laptop:`
...kkkkkkkkkk...
...kbbbbbbbbk...
...kbwbbbbbbk...
...kbbbbbbbbk...
...kbbbbbbbbk...
...kbbbbbbbbk...
...kkkkkkkkkk...
.kkcccccccccckk.
kcccccccccccccck
kkkkkkkkkkkkkkkk`,
clock:`
....kkkkkk....
..kkwwwwwwkk..
.kwwwwwkwwwwk.
.kwwwwwkwwwwk.
kwwwwwwkwwwwwk
kwwwwwwkwwwwwk
kwkkkkkkwwwwwk
kwwwwwwwwwwwwk
kwwwwwwwwwwwwk
.kwwwwwwwwwwk.
.kwwwwwwwwwwk.
..kkwwwwwwkk..
....kkkkkk....`,
heart:`
.kk.kk.
krrkrrk
krwrrrk
krrrrrk
.krrrk.
..krk..
...k...`,
spark:`
...y...
...y...
..yyy..
yyywyyy
..yyy..
...y...
...y...`,
moji:`
..........k.k.......
...........k........
.......kkkkkkk......
.....kkwwwwwwwkk....
....kwwwwwwwwwwwk...
...kwwwwwwwwwwkwwk..
..kwwwkkkkwwwwwwwwk.
..kwwkppppkwwwwwwwk.
.kkwwkppppkwwwwwkwwk
ykkwwwkkkkwwwwwwkwwk
.kkwwwwwwwwwwwwwkwwk
..kwwwwwwwwwwwwk.kwk
..kwwkkwwwwkkwwk..kk
..kwwk.kwwk.kwwk....
..kkkk.kkkk.kkkk....`,
moji2:`
..........k.k.......
...........k........
.......kkkkkkk......
.....kkwwwwwwwkk....
....kwwwwwwwwwwwk...
...kwwwwwwwwwwkwwk..
..kwwwkkkkwwwwwwwwk.
..kwwkppppkwwwwwwwk.
.kkwwkppppkwwwwwkwwk
ykkwwwkkkkwwwwwwkwwk
.kkwwwwwwwwwwwwwkwwk
..kwwwwwwwwwwwwk.kwk
..kwwkkwwwwkkwwk..kk
...kwwk.kwwk.kwwk...
...kkkk.kkkk.kkkk...`,
cursor:`
k.........
kk........
kwk.......
kwwk......
kwwwk.....
kwwwwk....
kwwwwwk...
kwwwwwwk..
kwwwwkkkk.
kwkwwk....
kk.kwwk...
k...kwwk..
.....kk...`
};
function sprite(name,z,pal){
  const rows=S[name].trim().split('\n').map(s=>s.trim());
  const w=Math.max(...rows.map(r=>r.length)),h=rows.length;
  let out='';
  rows.forEach((row,y)=>[...row].forEach((ch,x)=>{if(ch!=='.'){const col=(pal&&pal[ch])||PAL[ch];if(col)out+=`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${col}"/>`}}));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w*z}" height="${h*z}" shape-rendering="crispEdges">${out}</svg>`;
}
function parsePal(s){if(!s)return null;const o={};s.split(',').forEach(p=>{const[k,v]=p.split(':');o[k]=v});return o}
function renderSprites(root=document){
  root.querySelectorAll('.spr[data-s]').forEach(el=>{
    const z=+el.dataset.z||4,pal=parsePal(el.dataset.pal);
    el.innerHTML=sprite(el.dataset.s,z,pal);
    if(el.dataset.frames&&!RM){const fr=el.dataset.frames.split(',');let i=0;setInterval(()=>{i=(i+1)%fr.length;el.innerHTML=sprite(fr[i],z,pal)},500)}
  });
}


const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
/* icon sheet: click downloads the SVG */
const ICON_KEYS=['at','latte','vinyl','bagel','onigiri','cup','take','coin','pin','clock','laptop','heart','spark','moji'];
$('iconsheet').innerHTML=ICON_KEYS.map((k,i)=>{const a=D.icons[i];return `<button type="button" class="ic" data-n="${k}" title="${esc(D.ui.dl_title.replace('{name}',a[0]))}" aria-label="${esc(D.ui.dl_title.replace('{name}',a[0]))}"><i>${String(i+1).padStart(2,'0')}</i><span class="spr" data-s="${k}" data-z="${k==='heart'||k==='spark'?6:4}" ${k==='cup'?'data-frames="cup,cup2"':''}></span><span>${esc(a[0])}</span></button>`}).join('');
document.querySelectorAll('#iconsheet .ic').forEach(el=>el.addEventListener('click',()=>{
  const n=el.dataset.n,blob=new Blob([sprite(n,16)],{type:'image/svg+xml'}),a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=`atcafe-icon-${n}.svg`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}));
/* swatches: click copies the hex */
const HEX=['#FBF6EC','#F1E3C2','#984C37','#2B1712','#1A1210','#F0C15C','#7CC6E0','#F4A9BE','#9DBB72','#5A2E1E','#D99A55','#6E3122'];
$('swatches').innerHTML=HEX.map((h,i)=>{const s=D.swatches[i];return `<button type="button" class="psw rv" data-hex="${h}" aria-label="${esc(s[0])} ${h}"><span class="chip" style="background:${h}" data-copied="${esc(D.ui.copied)}"></span><span class="meta"><b>${esc(s[0])}</b><code>${h}</code><small>${esc(s[1])}・${esc(s[2])}</small></span></button>`}).join('');
function copyText(t){
  if(navigator.clipboard&&window.isSecureContext)return navigator.clipboard.writeText(t).catch(()=>fallback(t));
  return Promise.resolve(fallback(t));
  function fallback(v){const ta=document.createElement('textarea');ta.value=v;ta.setAttribute('readonly','');ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();try{document.execCommand('copy')}catch(e){}ta.remove()}
}
document.querySelectorAll('#swatches .psw').forEach(el=>el.addEventListener('click',()=>{copyText(el.dataset.hex);el.classList.add('copied');setTimeout(()=>el.classList.remove('copied'),900)}));
/* ideas */
const FROM=[1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0];
$('ideagrid').innerHTML=D.ideas.map((d,i)=>`<div class="idea rv ${FROM[i]?'from':''}" ${FROM[i]?`data-from="${esc(D.ui.from)}"`:''}><span class="no">SERIES ${String(i+1).padStart(2,'0')}</span><h5>${esc(d[0])}</h5><span class="en">${esc(d[1])}</span><p>${esc(d[2])}</p><div class="meta"><span>${esc(d[3])}</span><span>${esc(d[4])}</span></div><div class="ex">${esc(D.ui.ex)}${esc(d[5])}</div></div>`).join('');
/* stamp slots */
$('slots').innerHTML=Array.from({length:10},(_,i)=>i<3?`<i class="got"><span class="spr" data-s="coin" data-z="4"></span></i>`:i===9?`<i class="last">${esc(D.ui.gift)}</i>`:`<i>${i+1}</i>`).join('');
/* stars + snow */
const st=$('stars');for(let i=0;i<40;i++){const s=document.createElement('i');s.style.left=Math.random()*100+'%';s.style.top=Math.random()*100+'%';s.style.animationDelay=(Math.random()*3)+'s';st.appendChild(s)}
const sn=$('snow');for(let i=0;i<22;i++){const s=document.createElement('i');s.style.left=Math.random()*100+'%';s.style.animationDuration=(4+Math.random()*4)+'s';s.style.animationDelay=(-Math.random()*8)+'s';sn.appendChild(s)}
/* storyboard player */
const IMG='/brand-sites/assets/atcafe/';
const SHOT_IMG=['entrance-1000.webp','latte-1080.webp','set-salmon-854.webp','moji-wall-v2-1000.webp','onigiri-900.webp'];
const SHOT_TC=['09:00:00','09:12:40','10:30:05','13:00:18','17:30:00'];
const shotsEl=$('shots'),progEl=$('prog');
shotsEl.innerHTML=SHOT_IMG.map((f,i)=>`<div class="shot"><img class="ph" style="inset:0;width:100%;height:100%" src="${IMG+f}" alt="" loading="lazy"><div class="ov" style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.3),transparent 25%,transparent 60%,rgba(0,0,0,.55))"></div><div class="cc">${esc(D.shots[i])}</div></div>`).join('');
progEl.innerHTML=SHOT_IMG.map(()=>'<i><b></b></i>').join('');
let si=-1;function nextShot(){si=(si+1)%SHOT_IMG.length;[...shotsEl.children].forEach((c,i)=>c.classList.toggle('on',i===si));[...progEl.children].forEach((p,i)=>{p.className=i<si?'done':(i===si?'on':'');const b=p.querySelector('b');b.style.animation='none';void b.offsetWidth;b.style.animation=''});$('tc').textContent=SHOT_TC[si];$('shotno').textContent=`SHOT ${si+1}/${SHOT_IMG.length}`}
nextShot();if(!RM)setInterval(nextShot,2600);
renderSprites();
/* pixel cursor */
document.body.style.cursor='url("data:image/svg+xml,'+encodeURIComponent(sprite('cursor',2))+'") 0 0, auto';
/* price coin +1 */
document.querySelectorAll('.price').forEach(p=>p.addEventListener('click',e=>{e.preventDefault();const s=document.createElement('span');s.className='pop';s.textContent='+1';p.appendChild(s);setTimeout(()=>s.remove(),700)}));
/* moji talk */
document.querySelectorAll('.moji-run').forEach(m=>m.addEventListener('click',()=>{m.classList.add('talk');setTimeout(()=>m.classList.remove('talk'),1600)}));
/* typewriter (instant when reduced motion) */
function typeIt(el){if(el.dataset.done)return;el.dataset.done=1;const t=el.dataset.type,tw=el.querySelector('.tw');if(RM){tw.textContent=t;return}let i=0;const iv=setInterval(()=>{tw.textContent=[...t].slice(0,++i).join('');if(i>=[...t].length)clearInterval(iv)},45)}
/* reveal */
if('IntersectionObserver' in window){
  /* threshold 0 + bottom rootMargin: entry depends on the block's top edge, not its height (06 web mock is ~6000px tall on phones,
     so a ratio threshold could never be reached). Blocks already above the viewport (anchor jumps) are revealed too. */
  const show=el=>{el.classList.add('in');el.querySelectorAll('[data-type]').forEach(typeIt);if(el.dataset.type)typeIt(el)};
  const io=new IntersectionObserver(es=>es.forEach(e=>{const top=e.rootBounds?e.rootBounds.top:0;if(e.isIntersecting||e.boundingClientRect.bottom<top){show(e.target);io.unobserve(e.target)}}),{threshold:0,rootMargin:'0px 0px -10% 0px'});
  document.querySelectorAll('.rv,[data-type]').forEach(el=>io.observe(el));
  const links=[...document.querySelectorAll('#chapnav a')];
  const io2=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){links.forEach(a=>a.classList.toggle('on',a.getAttribute('href')==='#'+e.target.id))}}),{rootMargin:'-40% 0px -55% 0px'});
  document.querySelectorAll('section.chap').forEach(s=>io2.observe(s));
}else{document.querySelectorAll('.rv').forEach(el=>el.classList.add('in'));document.querySelectorAll('[data-type]').forEach(typeIt)}
/* last-order countdown (Taipei time) */
function tick(){const now=new Date(new Date().toLocaleString('en-US',{timeZone:'Asia/Taipei'}));const t=new Date(now);t.setHours(17,30,0,0);const d=t-now;const el=$('cd');if(d<=0){el.textContent=D.ui.closed;return}const h=Math.floor(d/3.6e6),m=Math.floor(d%3.6e6/6e4),s=Math.floor(d%6e4/1e3);el.textContent=[h,m,s].map(v=>String(v).padStart(2,'0')).join(':')}
tick();setInterval(tick,1000);
})();

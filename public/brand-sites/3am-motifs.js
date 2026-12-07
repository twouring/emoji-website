/* 三點水 3AM — motif runtime: rain on glass (canvas), ink plum (canvas). Vanilla JS, no deps.
   Usage: <canvas class="mt" data-m="rain|plum" ...> then ThreeAM.motifs({room, plum, plumInk}). The footer gold-line waves are a static image + CSS glint (see site.css). */
(function(){
// ---------- realistic motifs: rain-glass refraction (2D), night sea (WebGL), ink plum (image) ----------
const RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
const rng=s=>{s=(s*16807+7)%2147483647||1;return()=>(s=(s*16807)%2147483647)/2147483647};
const loadImg=src=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.onerror=()=>r(null);i.src=src});
// night bokeh scene, used when a rain canvas has no photo behind it
const bokeh=(W,H,seed)=>{const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d'),r=rng(seed);
  const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,'#0E0F12');g.addColorStop(1,'#17140F');x.fillStyle=g;x.fillRect(0,0,W,H);
  const cols=['255,196,120','255,170,90','200,215,235','255,225,170','207,127,138'];
  for(let i=0;i<46;i++){const R=(20+r()*90)*W/1080,X=r()*W,Y=H*(.25+r()*.7),cc=cols[Math.floor(r()*r()*cols.length)];const gg=x.createRadialGradient(X,Y,0,X,Y,R);gg.addColorStop(0,`rgba(${cc},${.10+r()*.22})`);gg.addColorStop(.7,`rgba(${cc},${.05+r()*.08})`);gg.addColorStop(1,`rgba(${cc},0)`);x.fillStyle=gg;x.beginPath();x.arc(X,Y,R,0,7);x.fill()}
  return c};
// rain on glass with refraction: each drop is a small lens showing the scene flipped
const Rain=(c,src)=>{const W=c.width,H=c.height,k=Math.max(W,H)/1350,r=rng(+c.dataset.seed||1),dens=+(c.dataset.dens||1),blur=+(c.dataset.blur||14);
  const scene=document.createElement('canvas');scene.width=W;scene.height=H;const sx=scene.getContext('2d');
  if(src){const s=Math.max(W/src.width,H/src.height);sx.drawImage(src,(W-src.width*s)/2,(H-src.height*s)/2,src.width*s,src.height*s)}else sx.drawImage(bokeh(W,H,+(c.dataset.seed||1)),0,0);
  const fog=document.createElement('canvas');fog.width=W;fog.height=H;const fx=fog.getContext('2d');fx.filter=`blur(${blur*k}px) brightness(.9) saturate(.95)`;fx.drawImage(scene,-20*k,-20*k,W+40*k,H+40*k);fx.filter='none';fx.fillStyle='rgba(0,0,0,0)';fx.fillRect(0,0,W,H);
  const lens=(x,X,Y,R,e)=>{const ry=R*e;x.save();x.beginPath();x.ellipse(X,Y,R,ry,0,0,7);x.clip();
    // refraction: scene flipped + magnified area around the drop
    const span=R*14;x.translate(X,Y);x.scale(1,-1);x.filter=`brightness(1.35) contrast(1.05) saturate(.75)`;x.drawImage(scene,X-span,Y-span,span*2,span*2,-R*1.05,-ry*1.05,R*2.1,ry*2.1);x.filter='none';x.setTransform(1,0,0,1,0,0);
    const g=x.createRadialGradient(X-R*.2,Y-ry*.35,R*.1,X,Y,R*1.02);g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.8,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(0,0,0,.32)');x.fillStyle=g;x.fillRect(X-R,Y-ry,R*2,ry*2);
    x.restore();
    x.beginPath();x.ellipse(X,Y+ry*.06,R*.96,ry*.96,0,.1*Math.PI,.9*Math.PI);x.strokeStyle='rgba(255,240,220,.35)';x.lineWidth=Math.max(.6,R*.09);x.stroke();
    const hg=x.createRadialGradient(X-R*.32,Y-ry*.42,0,X-R*.32,Y-ry*.42,R*.32);hg.addColorStop(0,'rgba(255,255,255,.9)');hg.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=hg;x.beginPath();x.arc(X-R*.32,Y-ry*.42,R*.32,0,7);x.fill();
    x.beginPath();x.ellipse(X+R*.05,Y+ry*.98,R*.7,R*.12,0,0,7);x.fillStyle='rgba(0,0,0,.18)';x.fill()};
  const tiny=(x,X,Y,R)=>{x.beginPath();x.arc(X,Y,R,0,7);x.fillStyle='rgba(0,0,0,.10)';x.fill();x.beginPath();x.arc(X-R*.25,Y-R*.3,R*.45,0,7);x.fillStyle='rgba(255,255,255,.38)';x.fill()};
  const base=document.createElement('canvas');base.width=W;base.height=H;const bx=base.getContext('2d');bx.drawImage(fog,0,0);
  for(let i=0;i<260*dens;i++)tiny(bx,r()*W,r()*H,(.5+r()*1.4)*k);
  const drops=[];for(let i=0;i<70*dens;i++){const R=(r()<.75?4+r()*10:14+r()*20)*k;drops.push([r()*W,r()*H,R,1+r()*.35])}
  drops.sort((a,b)=>a[2]-b[2]);for(const d of drops)lens(bx,...d);
  const sl=Array.from({length:Math.max(1,Math.round(5*dens))},()=>({x:r()*W,y:r()*H,R:(10+r()*8)*k,v:(20+r()*40)*k,w:r()*6}));
  const trail=document.createElement('canvas');trail.width=W;trail.height=H;const tx=trail.getContext('2d');
  return t=>{const x=c.getContext('2d');x.drawImage(base,0,0);
    for(const s of sl){const y=(s.y+t*s.v)%(H+80*k)-40*k,X=s.x+Math.sin(y/(90*k)+s.w)*5*k;
      // cleared streak behind sliding drop
      x.save();x.beginPath();x.rect(X-s.R*.45,y-260*k,s.R*.9,260*k);x.clip();x.globalAlpha=.55;x.drawImage(scene,0,0);x.restore();
      for(let i=1;i<7;i++){const ty=y-i*34*k-((t*s.v)%34);if(ty>0)tiny(x,X+Math.sin(ty/(90*k)+s.w)*5*k,ty,(.9+((i*7)%3)*.4)*k)}
      lens(x,X,y,s.R,1.3)}}};
// night sea: ukiyo-e woodblock wave layers (pre-rendered, tileable), slow parallax drift + bokashi fade
const Sea=(c,L)=>{const W=c.width,H=c.height,band=+(c.dataset.band||1),Hb=H*band,y0=H-Hb,s=Hb/560,clear=c.dataset.bg==='none',use=(c.dataset.layers||'012');
  const cfg=[[.08,6,0],[.24,11,1.7],[.40,17,3.1]];
  return t=>{const x=c.getContext('2d');if(clear)x.clearRect(0,0,W,H);else{x.fillStyle='#16150F';x.fillRect(0,0,W,H)}
    L.forEach((im,i)=>{if(!im||!use.includes(i))return;const [top,v,ph]=cfg[i],w=im.width*s,h=im.height*s,yy=y0+Hb*top+Math.sin(t*.32+ph)*1.6*s;
      let ox=-((t*v*s+ph*400*s)%w);for(;ox<W;ox+=w)x.drawImage(im,ox,yy,w+1,h)});
    const g=x.createLinearGradient(0,y0,0,y0+Hb*.62);g.addColorStop(0,'rgba(22,21,15,1)');g.addColorStop(.28,'rgba(22,21,15,.9)');g.addColorStop(.62,'rgba(22,21,15,.35)');g.addColorStop(1,'rgba(22,21,15,0)');if(!clear){x.fillStyle=g;x.fillRect(0,y0,W,Hb*.62)}const b=x.createLinearGradient(0,H-Hb*.32,0,H);b.addColorStop(0,'rgba(22,21,15,0)');b.addColorStop(1,'rgba(22,21,15,.95)');x.fillStyle=b;x.fillRect(0,H-Hb*.32,W,Hb*.32)}};
// ink plum: rendered image + gentle sway + falling petals
const Plum=(c,img)=>{const W=c.width,H=c.height,r=rng(+c.dataset.seed||1),k=Math.max(W,H)/1350,sc=+(c.dataset.scale||1),fl=c.dataset.flip==='1';
  const pet=Array.from({length:+(c.dataset.petals||2)},()=>({x:.5+r()*.5,y:r(),s:(3.5+r()*2.5)*k,v:(9+r()*8)*k,ph:r()*6}));
  return t=>{const x=c.getContext('2d');x.clearRect(0,0,W,H);if(img){x.save();const w=W*sc,h=w*img.height/img.width;if(fl){x.translate(W,0);x.scale(-1,1)}x.translate(W,0);x.rotate(Math.sin(t*.35)*.006);x.globalAlpha=+(c.dataset.alpha||1);x.drawImage(img,-w,0,w,h);x.restore()}
    for(const p of pet){const py=(p.y*H+t*p.v)%(H+40*k)-20*k,px=p.x*W+Math.sin(t*.45+p.ph)*36*k;x.save();x.translate(fl?W-px:px,py);x.rotate(p.ph+t*.5);x.scale(1,.45+.55*Math.abs(Math.sin(t*.8+p.ph)));
      const g=x.createRadialGradient(0,0,0,0,0,p.s);g.addColorStop(0,'rgba(226,206,204,.8)');g.addColorStop(.7,'rgba(196,158,160,.7)');g.addColorStop(1,'rgba(120,80,88,.4)');x.fillStyle=g;x.beginPath();x.ellipse(0,0,p.s,p.s*.8,0,0,7);x.fill();x.restore()}}};
const fitC=c=>{const d=Math.min(devicePixelRatio||1,1.5);c.width=Math.max(1,Math.round(c.clientWidth*d));c.height=Math.max(1,Math.round(c.clientHeight*d))};
const motifs=[];let T0=performance.now();
const IMGS={};
const initMotif=async(c,still)=>{fitC(c);const m=c.dataset.m;let src=null;
  if(m==='rain'&&c.dataset.src)src=await loadImg(IMGS[c.dataset.src]);
  if(m==='plum')src=await loadImg(IMGS[c.dataset.mode==='light'?'plumInk':'plum']);
  if(m==='sea')src=await Promise.all(['waveB','waveM','waveF'].map(k=>IMGS[k]?loadImg(IMGS[k]):null));
  c._draw=m==='rain'?Rain(c,src):m==='sea'?Sea(c,src):Plum(c,src);c._still=still||RM;c._draw(+(c.dataset.t0||6));if(!c._still)motifs.push(c)};
const mObs=new IntersectionObserver(es=>es.forEach(e=>e.target._vis=e.isIntersecting));
const mRO=new ResizeObserver(es=>es.forEach(e=>{const c=e.target;if(!c._draw)return;const w=Math.round(c.clientWidth*Math.min(devicePixelRatio||1,1.5));if(Math.abs(w-c.width)>4){clearTimeout(c._rt);c._rt=setTimeout(()=>{const i=motifs.indexOf(c);if(i>=0)motifs.splice(i,1);initMotif(c,c._still&&!RM&&c.closest('.art'))},250)}}));
const mLoop=now=>{const t=(now-T0)/1000+6;for(const c of motifs)if(c._vis){c._t=t;c._draw(t)}requestAnimationFrame(mLoop)};

function start(imgs){Object.assign(IMGS,imgs||{});document.querySelectorAll("canvas[data-m]").forEach(c=>{mObs.observe(c);mRO.observe(c);initMotif(c,false)});if(!RM)requestAnimationFrame(mLoop)}
window.ThreeAM=Object.assign(window.ThreeAM||{},{motifs:start});
})();

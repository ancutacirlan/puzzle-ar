// Omografia transformă pătratul unitate în patrulaterul văzut de cameră.
function markerMap([a,b,c,d]) {
  const dx1=b[0]-c[0], dx2=d[0]-c[0], dx3=a[0]-b[0]+c[0]-d[0];
  const dy1=b[1]-c[1], dy2=d[1]-c[1], dy3=a[1]-b[1]+c[1]-d[1];
  const det=dx1*dy2-dx2*dy1;
  const g=(dx3*dy2-dx2*dy3)/det, h=(dx1*dy3-dx3*dy1)/det;
  return new THREE.Matrix3().set(b[0]-a[0]+g*b[0],d[0]-a[0]+h*d[0],a[0],
    b[1]-a[1]+g*b[1],d[1]-a[1]+h*d[1],a[1],g,h,1);
}
function point(map,x,y) {
  const p=new THREE.Vector3(x,y,1).applyMatrix3(map);
  return [p.x/p.z,p.y/p.z];
}
function corners(id) {
  const controls=document.getElementById(id).components['arjs-anchor']?._arAnchor?.controls;
  return controls?.object3d.visible && controls.imageCorners;
}
// Folosim observații distincte ale detectorului, independent de rata ecranului.
class ReperPlansa {
  constructor() {
    this.reset();
  }
  reset() {
    this.samples = [];
    this.anchor = null;
    this.last = null;
  }
  update(corners) {
    if (corners === this.last) return this.anchor;
    this.last = corners;
    this.samples.push(corners);
    if (this.samples.length > 9) this.samples.shift();
    if (this.samples.length < 5) return null;
    const median = corners.map((corner, i) => corner.map((_, axis) => {
      const values = this.samples.map(sample => sample[i][axis]).sort((a,b) => a-b);
      return values[Math.floor(values.length / 2)];
    }));
    if (this.anchor) {
      const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
      const tolerance = Math.max(1.5, 0.025 * distance(this.anchor[0], this.anchor[1]));
      if (median.every((p,i) => distance(p,this.anchor[i]) <= tolerance)) return this.anchor;
    }
    this.anchor = median;
    return this.anchor;
  }
}

// Centre și vârfuri în milimetri față de centrul markerului Hiro.
const velier = [
  {id:'piesa', nume:'Vela mare', centru:[106.3341,-29.4229], unghi:204.6236, varfuri:[[53.002, -18.666], [133.0, 18.0], [133.0, -87.603]]},
  {id:'foc', nume:'Vela mică', centru:[144,4], unghi:0, varfuri:[[133,-42],[133,18],[181,18]]},
  {id:'corp', nume:'Corpul bărcii', centru:[104,41], unghi:0, varfuri:[[44,20],[200,20],[180,62],[24,62]]}
];
const peste = [
  {id:'corp',nume:'Corpul peștelui',centru:[32,57],unghi:0,varfuri:[[-28,36],[128,36],[108,78],[-48,78]]},
  {id:'piesa',nume:'Coada · triunghiul mare',centru:[182,57],unghi:90,varfuri:[[214,13],[214,101],[118,57]]},
  {id:'foc',nume:'Înotătoarea · triunghiul mic',centru:[62,22],unghi:0,varfuri:[[51,-24],[51,36],[99,36]]}
];
const selected=new URLSearchParams(location.search).get('mod');
const mode=['peste','test'].includes(selected)?selected:'velier';
const piese=mode==='peste'?peste:velier;
// ARToolKit încadrează imaginea verticală într-o zonă centrală a canvasului.
function zonaVideo(controller) {
  const {width, height} = controller.canvas;
  const activeWidth = controller.orientation === 'portrait' ? height * height / width : width;
  return {left:(width-activeWidth)/2, width:activeWidth, height};
}
function peEcran(u,v,area,rect) {
  return [rect.left+(u-area.left)*rect.width/area.width, rect.top+v*rect.height/area.height];
}
// Fiecare desen este în milimetri, cu originea în centrul markerului piesei.
const laturi = [30,20,28];
function deseneazaVelier(session, filtre) {
  const area=zonaVideo(session.arContext.arController);
  const rect=session.arSource.domElement.getBoundingClientRect();
  piese.forEach((piesa,i)=>{
    if (mode==='velier' && piesa.id === 'foc') return;
    const desen=document.getElementById((mode==='peste'?'fish-':'decor-')+piesa.id);
    const raw=corners(piesa.id);
    if (!raw) filtre[i].reset();
    const marker=raw && filtre[i].update(raw);
    if (!marker) { desen.setAttribute('display','none'); return; }
    const [a,b,c,d]=marker.map(([u,v])=>peEcran(u,v,area,rect));
    const transform=[0,1].map(k=>({
      x:(b[k]-a[k]+c[k]-d[k])/(2*laturi[velier.findIndex(p=>p.id===piesa.id)]),
      y:(d[k]-a[k]+c[k]-b[k])/(2*laturi[velier.findIndex(p=>p.id===piesa.id)]),
      centru:(a[k]+b[k]+c[k]+d[k])/4
    }));
    const [x,y]=transform;
    desen.setAttribute('transform','matrix('+[x.x,y.x,x.y,y.y,x.centru,y.centru].join(' ')+')');
    desen.removeAttribute('display');
  });
}
function verificaPiesa(target,map,area,rect) {
  const marker=corners(target.id);
  if (!marker) return 'Lasă markerul la vedere, cu fața imprimată în sus.';
  const relative=map.clone().invert().multiply(markerMap(marker));
  const [x,y]=point(relative,0.5,0.5);
  const [right,down]=point(relative,1,0.5);
  const angle=Math.atan2(down-y,right-x)*180/Math.PI;
  const delta=((target.unghi-angle+540)%360)-180;
  const dx=0.5+target.centru[0]/50-x, dy=0.5+target.centru[1]/50-y;
  if (![dx,dy,delta].every(Number.isFinite)) return 'Ține piesa plată și markerul vizibil.';
  if (Math.abs(delta)>=155) return 'Piesa este inversată. Rotește-o pe masă cu aproximativ 180°.';
  if (Math.abs(delta)>10) {
    const sens=delta>0?'în sensul acelor de ceasornic':'în sens invers acelor de ceasornic';
    return 'Rotește piesa '+sens+' cu aproximativ '+Math.round(Math.abs(delta))+'°.';
  }
  if (Math.hypot(dx,dy)>8/50) {
    const [px,py]=peEcran(...point(map,x,y),area,rect);
    const [tx,ty]=peEcran(...point(map,x+dx,y+dy),area,rect);
    const directie=Math.abs(tx-px)>Math.abs(ty-py)
      ? (tx>px?'spre dreapta':'spre stânga') : (ty>py?'în jos':'în sus');
    return 'Mută piesa '+directie+' pe ecran.';
  }
  return '';
}

AFRAME.registerComponent('ghid',{
  init() {
    const menu=document.getElementById('mode');
    menu.value=mode;
    menu.onchange=()=>{
      const next=new URL(location.href);
      next.searchParams.set('mod',menu.value);
      location.assign(next);
    };
    this.step=0;
    this.reference=new ReperPlansa();
    this.filtreDecor=piese.map(()=>new ReperPlansa());
    this.title=document.querySelector('aside strong');
    this.message=document.getElementById('mesaj');
    this.outline=document.getElementById('vela');
  },
  measure(time,raw,filtered) {
    if (this.finished) return;
    this.title.textContent='Stabilizare · 10 secunde';
    if (!filtered) {
      this.samples=[];
      this.begin=null;
      this.message.textContent='Fixează telefonul și planșa. Ține Hiro vizibil timp de 10 secunde.';
      return;
    }
    this.begin ??= time;
    this.samples ??= [];
    if (raw!==this.previous) {
      this.previous=raw;
      // Urmărim același punct virtual, la 100 mm spre dreapta față de centrul Hiro.
      const pair=[raw,filtered].map(q=>point(markerMap(q),2.5,0.5));
      if (pair.flat().every(Number.isFinite)) this.samples.push(pair);
    }
    const remaining=Math.ceil((10000-time+this.begin)/1000);
    if (remaining>0 || this.samples.length<5) {
      this.message.textContent='Ține planșa fixă · '+Math.max(0,remaining)+' s rămase.';
      return;
    }
    const rms=side=>{
      const pts=this.samples.map(pair=>pair[side]);
      const mean=[0,1].map(k=>pts.reduce((a,p)=>a+p[k],0)/pts.length);
      return Math.sqrt(pts.reduce((a,p)=>a+(p[0]-mean[0])**2+(p[1]-mean[1])**2,0)/pts.length);
    };
    this.finished=true;
    this.title.textContent='Variația poziției · '+this.samples.length+' cadre';
    this.message.textContent='Fără filtru: '+rms(0).toFixed(2)+' px · Cu filtru: '+rms(1).toFixed(2)+' px (abatere RMS față de poziția medie, în imaginea detectorului).';
    document.getElementById('restart').hidden=false;
  },
  hideBoat() {
    for (const id of ['decor-piesa','decor-corp','fish-corp','fish-piesa','fish-foc']) document.getElementById(id).setAttribute('display','none');
    document.getElementById('restart').hidden=true;
  },
  tick(time) {
    const session=this.el.systems.arjs._arSession;
    const board=corners('plansa');
    if (!board) this.reference.reset();
    const stable=board && this.reference.update(board);
    if (mode==='test') {
      this.measure(time,board,stable);
      return;
    }
    if (!session || !stable) {
      this.start=null;
      this.hideBoat();
      this.outline.removeAttribute('points');
      this.title.textContent='Verificare planșă';
      this.message.textContent=board?'Calibrez planșa…':'Încadrează markerul Hiro și piesele.';
      return;
    }
    const map=markerMap(stable), area=zonaVideo(session.arContext.arController);
    const rect=session.arSource.domElement.getBoundingClientRect();
    const last=Math.min(this.step,piese.length-1);
    let active=last, issue='';
    for (let i=0;i<=last;i++) {
      issue=verificaPiesa(piese[i],map,area,rect);
      if (issue) { active=i; break; }
    }
    if (issue) this.start=null;
    else {
      this.start ??= time;
      if (time-this.start>=500) {
        if (this.step<3) {
          this.step++;
          if (this.step<3) this.start=null;
        }
        if (this.step===3) {
          this.title.textContent=mode==='peste'?'3/3 · Peștele este gata!':'3/3 · Barca este gata!';
          this.message.textContent='Toate piesele sunt la locul lor.';
          this.outline.removeAttribute('points');
          document.getElementById('restart').hidden=false;
          deseneazaVelier(session,this.filtreDecor);
          return;
        }
      }
    }
    this.hideBoat();
    const target=piese[active];
    this.title.textContent=(active+1)+'/3 · '+target.nume;
    this.message.textContent=issue || 'Ține piesele pe loc.';
    const vertices=target.varfuri.map(([x,y])=>peEcran(...point(map,0.5+x/50,0.5+y/50),area,rect).join(','));
    this.outline.setAttribute('points',vertices.join(' '));
  }
});

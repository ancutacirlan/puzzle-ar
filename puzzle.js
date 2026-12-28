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
const piese = [
  {id:'piesa', nume:'Vela mare', centru:[106.3341,-29.4229], unghi:204.6236, varfuri:[[53.002, -18.666], [133.0, 18.0], [133.0, -87.603]]},
  {id:'foc', nume:'Vela mică', centru:[144,4], unghi:0, varfuri:[[133,-42],[133,18],[181,18]]},
  {id:'corp', nume:'Corpul bărcii', centru:[104,41], unghi:0, varfuri:[[44,20],[200,20],[180,62],[24,62]]}
];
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
    if (piesa.id === 'foc') return;
    const desen=document.getElementById('decor-'+piesa.id);
    const raw=corners(piesa.id);
    if (!raw) filtre[i].reset();
    const marker=raw && filtre[i].update(raw);
    if (!marker) { desen.setAttribute('display','none'); return; }
    const [a,b,c,d]=marker.map(([u,v])=>peEcran(u,v,area,rect));
    const transform=[0,1].map(k=>({
      x:(b[k]-a[k]+c[k]-d[k])/(2*laturi[i]),
      y:(d[k]-a[k]+c[k]-b[k])/(2*laturi[i]),
      centru:(a[k]+b[k]+c[k]+d[k])/4
    }));
    const [x,y]=transform;
    desen.setAttribute('transform','matrix('+[x.x,y.x,x.y,y.y,x.centru,y.centru].join(' ')+')');
    desen.removeAttribute('display');
  });
}
AFRAME.registerComponent('ghid',{
  init() { this.filtreDecor=piese.map(()=>new ReperPlansa()); this.step = 0; this.reference = new ReperPlansa(); },
  tick(time) {
    if (this.step === piese.length) {
      deseneazaVelier(this.el.systems.arjs._arSession,this.filtreDecor);
      return;
    }
    const target=piese[this.step];
    document.querySelector('aside strong').textContent=(this.step+1)+'/3 · '+target.nume;
    const board=corners('plansa'), piece=corners(target.id);
    const outline=document.getElementById('vela'), message=document.getElementById('mesaj');
    const session=this.el.systems.arjs._arSession;
    if (!board || !session) {
      this.reference.reset();
      outline.removeAttribute('points');
      message.textContent='Încadrează markerul Hiro de pe planșă.';
      this.start=null;
      return;
    }
    const stableBoard = this.reference.update(board);
    if (!stableBoard) {
      outline.removeAttribute('points');
      message.textContent='Calibrez planșa…';
      this.start=null;
      return;
    }
    const map=markerMap(stableBoard), area=zonaVideo(session.arContext.arController);
    const rect=session.arSource.domElement.getBoundingClientRect();
    // Coordonate în laturi Hiro de 50 mm, măsurate din colțul stânga-sus.
    const vertices=target.varfuri.map(([x,y])=>{
      const [u,v]=point(map,0.5+x/50,0.5+y/50);
      return peEcran(u,v,area,rect).join(',');
    });
    outline.setAttribute('points',vertices.join(' '));
    let status=piese.slice(this.step+1).some(p=>corners(p.id)) ? 'Alege piesa indicată mai sus.' : 'Adu piesa indicată în cadru.', correct=false;
    if (piece) {
      const relative=map.clone().invert().multiply(markerMap(piece));
      const [x,y]=point(relative,0.5,0.5), [right,down]=point(relative,1,0.5);
      const dx=0.5+target.centru[0]/50-x, dy=0.5+target.centru[1]/50-y;
      if (Math.hypot(dx,dy)>8/50) {
        const [u,v]=point(map,x,y);
        const [tu,tv]=point(map,x+dx,y+dy);
        const [px,py]=peEcran(u,v,area,rect), [tx,ty]=peEcran(tu,tv,area,rect);
        const directie=Math.abs(tx-px)>Math.abs(ty-py)
          ? (tx>px?'spre dreapta':'spre stânga') : (ty>py?'în jos':'în sus');
        status='Mută piesa '+directie+' pe ecran.';
      }
      else if (Math.acos(Math.min(1,Math.max(-1,Math.cos(Math.atan2(down-y,right-x)-target.unghi*Math.PI/180))))>Math.PI/18) status='Rotește piesa până când muchiile coincid.';
      else {correct=true; status='Ține piesa pe loc.';}
    }
    this.start=correct ? (this.start ?? time) : null;
    const done=correct && time-this.start>=500;
    outline.setAttribute('stroke',done?'limegreen':'orange');
    message.textContent=status;
    if (done) {
      this.step++;
      this.start=null;
      if (this.step === piese.length) {
        outline.removeAttribute('points');
        document.querySelector('aside strong').textContent='3/3 · Barca este gata!';
        message.textContent='Ai așezat toate cele trei piese.';
        document.getElementById('restart').hidden=false;
      }
    }
  }
});

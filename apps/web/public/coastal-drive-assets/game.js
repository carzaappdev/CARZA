(() => {
'use strict';
const TAU=2*Math.PI, clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

const get = id => document.getElementById(id);
const canvas = get('road');
const g = canvas.getContext('2d');
const menu = get('menu');
const go = get('go');
const sound = new DriveAudio();
// Keep saved garage slot IDs stable across versions.
const carNames = ['Ferrari SF90 Stradale', 'Lamborghini Huracán', 'Nissan Skyline GT-R R34'];
const garageBodies = ['sf90', 'huracan', 'skyline'];
const trafficBodies = ['sedan', 'hatch', 'crossover', 'van'];
const routes = { coast: 'Coastal Drive', desert: 'Desert Drive', city: 'Night City' };
// All scenery uses the former Night City pace. Distances are meters and speeds are m/s.
const pace = { start: 25, acceleration: 5.8, count: 9, first: 32, spacing: 29,
  gap: 24, spread: 8, reaction: .78, trafficDensity: 1.35 };
const finishes = {
  white:  ['#e8eceb', '#ffffff', '#929ea5', '#cad3d6'],
  red:    ['#cb2231', '#ffa49e', '#6c1423', '#a51a29'],
  silver: ['#a9afb9', '#eef2f2', '#606c7c', '#828e9b'],
  blue:   ['#2167bd', '#91c7f2', '#17365e', '#245798'],
  black:  ['#202630', '#7a8697', '#0b1017', '#393f48'],
};
const paintOrder = Object.keys(finishes);
function selectedPaint() { return records.carPaint[garageBodies[records.car]]; }
function paintLabel() { const key = selectedPaint(); return key[0].toUpperCase() + key.slice(1); }
const paints = [
  ['#547d9b', '#a6cbcc', '#38576e', '#617992'],
  ['#b8ada7', '#f4ddc7', '#756d75', '#c4aeb1'],
  ['#736486', '#b3a0bb', '#4a425c', '#918099'],
  ['#ba654f', '#e9aa7e', '#744957', '#c58672'],
];
const storageKey = 'coastal-drive-v1';
function readSavedRecords() {
  const value = localStorage.getItem(storageKey);
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
let records = { bestScore: 0, topSpeed: 0, car: 1, muted: false, setting: 'coast', carPaint: { sf90: 'red', huracan: 'white', skyline: 'silver' } };
let storageAvailable = true;
try {
  const saved = readSavedRecords();
  for (const key of ['bestScore', 'topSpeed']) {
    if (Number.isFinite(saved[key]) && saved[key] >= 0) records[key] = Math.floor(saved[key]);
  }
  if (Number.isInteger(saved.car) && saved.car >= 0 && saved.car < 3) records.car = saved.car;
  for (const id of garageBodies) {
    const paint = saved.carPaint?.[id];
    if (typeof paint === 'string' && Object.hasOwn(finishes, paint)) records.carPaint[id] = paint;
  }
  if (typeof saved.muted === 'boolean') records.muted = saved.muted;
  if (Object.hasOwn(routes, saved.setting)) records.setting = saved.setting;
} catch {
  storageAvailable = false;
}

let W = 1, H = 1, f = 1, horizon = 1;
let cameraX = 0, eye = 2.55, cameraZ = -8.4, cameraPan = 0;
let travel = 0, tilt = 0, mode = 'ready', lane = -1, carX = -1.76;
let bodyRoll = 0, rollRate = 0;
let velocity = 0, clock = 0, previous = 0, frame = 0;
let score = 0, peakSpeed = 0, scoreCarry = 0, recordDirty = false, saveClock = 0;
let messageTime = 0, impactTime = 0, closeCallTime = 0, night = 0;
let lastHud = '', pointerStart = null;
const lanes = 1.76;
const trafficRandom = random(84);
const effectsRandom = random(723);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const traffic = [];
const sparks = [];
const sky = makeSky();
const palms = [15, 29, 33, 51].map(makePalm);
const nightPalms = palms.map(palm => {
  const tinted = surface(450, 450);
  const paint = tinted.getContext('2d');
  paint.drawImage(palm, 0, 0);
  paint.globalCompositeOperation = 'source-atop';
  paint.fillStyle = '#0d1e3bad';
  paint.fillRect(0, 0, 450, 450);
  return tinted;
});


function random(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}}
function surface(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
function gradient(ctx,x,y,x2,y2,stops){const q=ctx.createLinearGradient(x,y,x2,y2);for(const [at,color] of stops)q.addColorStop(at,color);return q}
function shape(ctx,points,color){ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(...points[0]);for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);ctx.closePath();ctx.fill()}
function makeSky(){
 const c=surface(1600,560),p=c.getContext('2d'),r=random(651);
 p.fillStyle=gradient(p,0,0,0,560,[[0,'#426993'],[.35,'#9694bc'],[.67,'#f4b0ad'],[1,'#ffd9ad']]);p.fillRect(0,0,c.width,c.height);
 const glow=p.createRadialGradient(1130,471,5,1130,471,330);glow.addColorStop(0,'#fff1ba');glow.addColorStop(.19,'#ffd59aab');glow.addColorStop(1,'#ffbc9200');p.fillStyle=glow;p.fillRect(650,80,950,480);
 p.fillStyle='#fff1c4';p.beginPath();p.arc(1130,471,36,0,TAU);p.fill();
 for(let i=0;i<95;i++){
  const x=r()*1780-70,y=r()*460+25,w=25+r()*155,h=3+r()*12;
  const q=p.createRadialGradient(0,0,.16,0,0,1);q.addColorStop(0,y>340?'#ffcfb999':'#dcb1c099');q.addColorStop(.58,y>340?'#ffc5b34f':'#c09bb450');q.addColorStop(1,'#e7c4c400');p.save();p.translate(x,y);p.scale(w,h);p.fillStyle=q;p.fillRect(-1,-1,2,2);p.restore();
 }
 p.fillStyle='#ada0aa';p.fillRect(0,557,1600,3);return c;
}
function makePalm(seed){
 const c=surface(450,450),p=c.getContext('2d'),r=random(seed),tx=225+(r()-.5)*58,ty=109+r()*12;
 const stem=t=>[225+(tx-225)*t+19*Math.sin(t*Math.PI),449+(ty-449)*t];
 for(let i=0;i<64;i++){const a=stem(i/64),b=stem((i+1.2)/64),w=3.4+5.5*(1-i/64)**2;shape(p,[[a[0]-w,a[1]],[a[0]+w,a[1]],[b[0]+w,b[1]],[b[0]-w,b[1]]],i%3?'#765e60':'#88716f');shape(p,[[a[0]+w*.4,a[1]],[a[0]+w,a[1]],[b[0]+w,b[1]],[b[0]+w*.4,b[1]]],'#ae8775')}
 const fronds=Array.from({length:17},(_,i)=>i*TAU/17+r()*.2).sort((a,b)=>Math.sin(a)-Math.sin(b));
 for(const a of fronds){const u=Math.cos(a),v=Math.sin(a),len=123+r()*80,arc=65+r()*37,tip=39+r()*51;
  const at=t=>[tx+u*len*t,ty+(v*38+tip)*t*t-arc*Math.sin(t*Math.PI)];
  p.beginPath();p.moveTo(tx,ty);for(let j=1;j<=26;j++)p.lineTo(...at(j/26));p.strokeStyle='#596b63';p.lineWidth=2;p.stroke();
  for(let j=1;j<31;j++){const t=j/31,[x,y]=at(t),leaf=Math.sin(t*Math.PI)**.55*(23+r()*12);
   for(const s of [-1,1]){const dx=(v*s*.8+u*.48)*leaf,dy=(.65+s*u*.46)*leaf;shape(p,[[x,y],[x+dx*.55,y+dy*.28-2],[x+dx,y+dy],[x+dx*.32+u*3,y+dy*.41+2]],v<0?(s<0?'#496e68':'#587b70'):(s<0?'#304e52':'#3d645d'))}
  }
 }return c;
}
function roadX(z){const a=travel/115;return 6*(Math.sin(a+z/115)-Math.sin(a)-z/115*Math.cos(a))}
function project(x,y,z){const depth=Math.max(.18,z-cameraZ);return [W/2+cameraPan+(x+roadX(z)-cameraX)*f/depth,horizon+(eye-y)*f/depth]}
function quad(l,r,y,z1,z2,color){shape(g,[project(l,y,z1),project(l,y,z2),project(r,y,z2),project(r,y,z1)],color)}
function stripe(x,y,z,w,h,color){shape(g,[project(x,y,z),project(x+w,y,z),project(x+w,y+h,z),project(x,y+h,z)],color)}
function car(x,z,paint,type,steer=0,braking=false,branded=false){
 const lambo=branded&&type===1, skylineCar=branded&&type===2;
 const long=branded?(skylineCar?1.10:1.13):type===2?1.08:1, high=branded?(skylineCar?1:.83):type===2?1.14:1;
 const cs=Math.cos(steer),sn=Math.sin(steer);
 const detailed=z<85;
 function pt(a,b,c){return project(x+a*cs+c*sn,b*high,z+(c*cs-a*sn)*long)}
 const poly=(points,color)=>shape(g,points.map(v=>pt(...v)),color);
 const stroke=(points,color,width=.012)=>{
  const projected=points.map(v=>pt(...v));g.beginPath();g.moveTo(...projected[0]);
  for(let i=1;i<projected.length;i++)g.lineTo(...projected[i]);
  g.strokeStyle=color;g.lineWidth=Math.max(.45,f*width/(z-cameraZ));g.stroke();
 };
 const [body,light,shade,mid]=paint;
 const finish=(a,b,stops)=>{const p=pt(...a),q=pt(...b);return gradient(g,...p,...q,stops)};
 function textBadge(text,y,zz,size,color){
  if(!detailed)return;
  const p=pt(0,y,zz);g.font='600 '+Math.max(3,f*size/(z-cameraZ))+'px Arial';g.textAlign='center';g.textBaseline='middle';g.fillStyle=color;g.fillText(text,...p);
 }
 function exhaust(cx,y,zz,r=.075){
  const circle=(radius,color)=>poly(Array.from({length:12},(_,i)=>[cx+Math.cos(i*TAU/12)*radius,y+Math.sin(i*TAU/12)*radius,zz]),color);
  circle(r,'#a2aab0');circle(r*.74,'#070c12');
 }
 function stripeOnRoof(side){
  poly([[side*.045,1.275,-.28],[side*.195,1.275,-.28],[side*.195,1.275,.38],[side*.045,1.275,.38]],'#285cb2');
 }
 function drawModelRear(){
  const rearZ=-2.09;
  const lamp=braking?'#ff8c7c':'#f53f49',lampCore=braking?'#fff2d8':'#ffafa3';
   poly([[-.8,.7,-2.035],[-.94,.63,-2.04],[-.94,.47,-2.06],[-.79,.28,-2.08],[.79,.28,-2.08],[.94,.47,-2.06],[.94,.63,-2.04],[.8,.7,-2.035]],finish([0,.28,rearZ],[0,.7,rearZ],[[0,shade],[.4,body],[1,light]]));
   poly([[-.8,.44,-2.1],[-.7,.26,-2.1],[.7,.26,-2.1],[.8,.44,-2.1]],'#101a22');
   if(lambo){
    // Wide mesh rear grille, angular Y-shaped lamps and high twin exhausts.
    poly([[-.86,.55,-2.11],[-.75,.38,-2.11],[.75,.38,-2.11],[.86,.55,-2.11]],'#15212a');
    if(detailed)for(let i=-7;i<=7;i++)stroke([[i*.1,.4,-2.115],[i*.1+.06,.53,-2.115]],'#69767b55',.008);
    for(const side of [-1,1]){
     poly([[side*.22,.67,-2.075],[side*.86,.68,-2.075],[side*.8,.58,-2.09],[side*.26,.58,-2.09]],'#261c23');
     for(const offset of [.33,.57]){
      stroke([[side*(offset+.19),.635,-2.11],[side*(offset+.08),.635,-2.11],[side*offset,.672,-2.11]],lamp,.023);
      stroke([[side*(offset+.08),.635,-2.11],[side*offset,.599,-2.11]],lamp,.023);
     }
     exhaust(side*.37,.48,-2.135,.09);
    }
    // The engine cover and integrated lip replace the generic supercar wing.
    for(let i=0;i<4;i++)poly([[-.61,.86,-1.35-i*.105],[.61,.86,-1.35-i*.105],[.64,.85,-1.4-i*.105],[-.64,.85,-1.4-i*.105]],'#26323a');
    stroke([[-.82,.74,-1.97],[.82,.74,-1.97]],shade,.04);
    textBadge('Lamborghini',.73,-2.11,.058,'#303c44');
   } else if(skylineCar){
    for(const side of [-1,1]){
     poly([[side*.57,.73,-1.77],[side*.61,1.01,-1.73],[side*.68,1.01,-1.73],[side*.65,.73,-1.77]],shade);
     for(const [cx,rad] of [[.68,.105],[.47,.074]]){
      const circle=(radius,col)=>poly(Array.from({length:18},(_,i)=>[side*cx+radius*Math.cos(i*TAU/18),.606+radius*Math.sin(i*TAU/18),-2.103]),col);
      circle(rad,'#361820'); circle(rad*.83,lamp); circle(rad*.48,'#7e202a');
     }
     poly([[side*.05,.738,-1.98],[side*.20,.738,-1.98],[side*.20,.851,-1.41],[side*.05,.851,-1.41]],'#2055a5');
     stripeOnRoof(side);
    }
    poly([[-1.02,1.02,-1.89],[-1.01,1.045,-1.62],[1.01,1.045,-1.62],[1.02,1.02,-1.89]],'#254e92');
    exhaust(-.62,.30,-2.14,.095);
    textBadge('GT-R',.57,-2.13,.062,'#d8dce0');
   } else {
    for(const side of [-1,1]){
     for(const offset of [.55,.78]){
      const lo=side*(offset-.085), hi=side*(offset+.085);
      stroke([[lo,.57,-2.11],[lo,.65,-2.11],[hi,.65,-2.11],[hi,.57,-2.11],[lo,.57,-2.11]],lamp,.022);
     }
     exhaust(side*.34,.51,-2.135,.098);
    }
    textBadge('Ferrari',.68,-2.13,.057,'#d9d5ca');
   }
   poly([[-.18,.415,-2.14],[.18,.415,-2.14],[.18,.35,-2.14],[-.18,.35,-2.14]],'#d8dfdc');
  for(const side of [-1,1]){
   const mirrorHeight=.91;
   poly([[side*.83,mirrorHeight,.48],[side*1.13,mirrorHeight-.02,.47],[side*1.15,mirrorHeight-.1,.27],[side*.91,mirrorHeight-.07,.27]],mid);
  }
  for(const a of [-.3,-.1,.1,.3])stroke([[a,.27,-2.145],[a,.39,-2.145]],'#647079',.016);
 }
 // Soft contact shadows ground the cars without a hard outline.
 const shadowNear=pt(0,.018,-2.5),shadowFar=pt(0,.018,2.5);
 const shadowWidth=Math.abs(pt(1.3,.018,0)[0]-pt(-1.3,.018,0)[0])*.5;
 const shadowHeight=Math.max(1,Math.abs(shadowNear[1]-shadowFar[1])*.56);
 g.save();g.translate((shadowNear[0]+shadowFar[0])*.5,(shadowNear[1]+shadowFar[1])*.5);
 g.scale(Math.max(1,shadowWidth),shadowHeight);
 const shadow=g.createRadialGradient(0,0,.25,0,0,1);
 shadow.addColorStop(0,'#030a127d');shadow.addColorStop(.6,'#030a1260');shadow.addColorStop(1,'#030a1200');
 g.fillStyle=shadow;g.fillRect(-1,-1,2,2);g.restore();
 // Rounded tires, alloy rims and rotating spokes are visible around the body.
 for(const side of [-1,1])for(const axle of [1.28,-1.28]){
  const wheelSegments=detailed?16:8;
  const wheel=(radius,face,color)=>poly(Array.from({length:wheelSegments},(_,i)=>[side*face,.34+Math.sin(i*TAU/wheelSegments)*radius,axle+Math.cos(i*TAU/wheelSegments)*radius]),color);
  wheel(.37,1.005,'#10151b');
  if(detailed){wheel(.29,1.012,'#252b33');wheel(.235,1.018,'#a4abb0');wheel(.19,1.021,'#303843');}
  if(detailed)for(let spoke=0;spoke<5;spoke++){
   const a=spoke*TAU/5+travel*1.9;
   stroke([[side*1.027,.34,axle],[side*1.027,.34+Math.sin(a)*.21,axle+Math.cos(a)*.21]],'#d2d6d8',.034);
  }
  if(detailed)wheel(.06,1.03,'#bac1c5');
  poly([[side*.81,.08,axle-.28],[side*1.005,.08,axle-.28],[side*1.005,.5,axle-.32],[side*.81,.5,axle-.32]],'#11151a');
 }
 // Extra shoulder facets soften the body silhouette and carry the paint highlight.
 const rings=[[-2.02,.77,.67,.32],[-1.78,.94,.79,.25],[-1.35,.99,.88,.25],[.2,.99,.84,.25],[1.55,.91,.71,.29],[2.05,.75,.53,.35]];
 for(let i=rings.length-2;i>=0;i--){
  const [a,w,h,b]=rings[i],[n,wn,hn,bn]=rings[i+1];
  for(const side of [-1,1]){
   poly([[side*w,b,a],[side*wn,bn,n],[side*wn,hn-.11,n],[side*w,h-.11,a]],finish([0,b,a],[0,h,a],[[0,shade],[.6,side>0?mid:body],[1,light]]));
   poly([[side*w,h-.11,a],[side*wn,hn-.11,n],[side*wn*.92,hn,n],[side*w*.92,h,a]],finish([0,h-.11,a],[0,h,a],[[0,mid],[1,light]]));
  }
  poly([[-w*.92,h,a],[-wn*.92,hn,n],[wn*.92,hn,n],[w*.92,h,a]],finish([-w,h,a],[w,h,a],[[0,mid],[.3,body],[.77,light],[1,mid]]));
 }
 const roofHeight=!branded&&type===2?1.48:1.26,roofRear=!branded&&type===2?-.8:-.38;
 for(const side of [-1,1]){
  poly([[side*.87,.83,-1.37],[side*.7,roofHeight-.04,roofRear],[side*.62,roofHeight-.04,.45],[side*.85,.79,1.12]],finish([0,.8,0],[0,roofHeight,0],[[0,'#192531'],[.4,'#384e60'],[1,night>.5?'#4a526b':'#a8b9bf']]));
  stroke([[side*.87,.83,-1.37],[side*.7,roofHeight-.04,roofRear],[side*.62,roofHeight-.04,.45],[side*.85,.79,1.12]],light,.025);
  stroke([[side*.76,roofHeight-.04,.05],[side*.86,.82,.38]],shade,.055);
 }
 poly([[-.73,roofHeight-.035,roofRear],[-.65,roofHeight+.025,roofRear+.13],[-.57,roofHeight+.025,.45],[-.62,roofHeight-.035,.53],[.62,roofHeight-.035,.53],[.57,roofHeight+.025,.45],[.65,roofHeight+.025,roofRear+.13],[.73,roofHeight-.035,roofRear]],finish([-.7,roofHeight,0],[.7,roofHeight,0],[[0,body],[.35,light],[.55,light],[1,mid]]));
 // Rear window: glass tint, reflected sky and thin heated-glass lines.
 poly([[-.88,.84,-1.39],[-.73,roofHeight-.035,roofRear],[.73,roofHeight-.035,roofRear],[.88,.84,-1.39]],body);
 const rearGlass=[[-.77,.89,-1.32],[-.66,roofHeight-.075,roofRear-.07],[.66,roofHeight-.075,roofRear-.07],[.77,.89,-1.32]];
 poly(rearGlass,finish([0,.88,-1.32],[0,roofHeight-.08,roofRear-.07],[[0,'#16222c'],[.45,night>.5?'#3c4760':'#526e80'],[1,night>.5?'#77788e':'#bec5c5']]));
 poly([[-.69,roofHeight-.12,roofRear-.18],[-.65,roofHeight-.08,roofRear-.08],[.65,roofHeight-.08,roofRear-.08],[.72,roofHeight-.12,roofRear-.18]],'#e0e5e335');
 if(detailed)for(let i=1;i<=5;i++){
  const t=i/7,y=.89+(roofHeight-.965)*t,zz=-1.32+(roofRear+1.25)*t,ww=.77-.11*t;
  stroke([[-ww,y,zz-.005],[ww,y,zz-.005]],'#b5bdbe26',.006);
 }
 if(branded) {
   drawModelRear();
 } else {
 // Sculpted rear panel, recessed lamp housings and lower diffuser.
 poly([[-.77,.69,-2.035],[-.91,.66,-1.96],[-.94,.5,-1.98],[-.82,.3,-2.02],[-.64,.25,-2.025],[.64,.25,-2.025],[.82,.3,-2.02],[.94,.5,-1.98],[.91,.66,-1.96],[.77,.69,-2.035]],finish([0,.26,-2.04],[0,.69,-2.04],[[0,shade],[.32,mid],[.7,body],[1,light]]));
 stroke([[-.8,.7,-1.96],[-.49,.72,-1.92],[.49,.72,-1.92],[.8,.7,-1.96]],light,.012);
 poly([[-.72,.38,-2.055],[-.61,.26,-2.055],[.61,.26,-2.055],[.72,.38,-2.055]],'#171e25');
 for(const side of [-1,1]){
  poly([[side*.16,.627,-2.064],[side*.84,.656,-2.033],[side*.81,.53,-2.061],[side*.21,.535,-2.078]],'#351b22');
  poly([[side*.19,.612,-2.08],[side*.82,.636,-2.056],[side*.77,.581,-2.079],[side*.23,.568,-2.089]],braking?'#ff776b':'#f53748');
  stroke([[side*.22,.604,-2.092],[side*.77,.623,-2.072]],braking?'#ffe8ce':'#ffada2',.017);
  poly([[side*.48,.353,-2.073],[side*.69,.353,-2.073],[side*.69,.28,-2.073],[side*.48,.28,-2.073]],'#a4a7aa');
  poly([[side*.5,.338,-2.079],[side*.67,.338,-2.079],[side*.67,.292,-2.079],[side*.5,.292,-2.079]],'#111820');
  // Wing mirrors and subtle panel seams make the silhouette easier to read.
  poly([[side*.83,.91,.48],[side*1.11,.89,.47],[side*1.13,.82,.27],[side*.91,.84,.27]],mid);
  if(detailed){
   stroke([[side*.998,.7,-1.1],[side*.998,.4,-.9],[side*.998,.39,.65],[side*.96,.67,.88]],'#10192344',.007);
   stroke([[side*1.0,.73,-.65],[side*1.0,.73,-.37]],light,.022);
  }
 }
 poly([[-.18,.49,-2.083],[.18,.49,-2.083],[.18,.411,-2.083],[-.18,.411,-2.083]],'#d6dbd6');
 if(detailed){
  for(let i=0;i<5;i++)poly([[-.12+i*.05,.432,-2.087],[-.1+i*.05,.432,-2.087],[-.1+i*.05,.467,-2.087],[-.12+i*.05,.467,-2.087]],'#303b46');
  stroke([[-.05,.57,-2.085],[.05,.57,-2.085]],'#d5d9d9',.02);
  for(const a of [-.34,-.12,.12,.34])stroke([[a,.27,-2.067],[a,.36,-2.068]],'#505963',.018);
 }
 if(type===1){
  for(const side of [-1,1])poly([[side*.69,.75,-1.65],[side*.69,.95,-1.65],[side*.75,.95,-1.65],[side*.75,.75,-1.65]],shade);
  poly([[-1.02,.95,-1.85],[-1.06,.97,-1.56],[1.06,.97,-1.56],[1.02,.95,-1.85]],'#222b33');
  stroke([[-1.02,.96,-1.85],[1.02,.96,-1.85]],light,.014);
 }
 }
 if(night>.1||braking){
  const strength=braking?1:night*.5;
  for(const side of [-1,1]){
   const lightPosition=pt(side*.60,.60,-2.1),radius=Math.max(3,f*.36/(z-cameraZ));
   const glow=g.createRadialGradient(...lightPosition,0,...lightPosition,radius);
   glow.addColorStop(0,'rgba(255,60,57,'+strength*.28+')');glow.addColorStop(1,'#ff383800');
   g.fillStyle=glow;g.fillRect(lightPosition[0]-radius,lightPosition[1]-radius,radius*2,radius*2);
   poly([[side*.25,.025,-2.15],[side*.9,.025,-2.15],[side*.95,.025,-3.05],[side*.2,.025,-3.05]],'rgba(255,46,51,'+strength*.055+')');
  }
 }
}

function mixColor(from, to, amount) {
  const a = parseInt(from.slice(1), 16);
  const b = parseInt(to.slice(1), 16);
  const channel = shift => Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount);
  return 'rgb(' + channel(16) + ',' + channel(8) + ',' + channel(0) + ')';
}

function makeDaySky() {
  const scene = surface(1600, 560);
  const p = scene.getContext('2d');
  p.fillStyle = gradient(p, 0, 0, 0, 560, [[0, '#477ead'], [.65, '#a9dae0'], [1, '#ede3ce']]);
  p.fillRect(0, 0, 1600, 560);
  const glow = p.createRadialGradient(1000, 210, 12, 1000, 210, 180);
  glow.addColorStop(0, '#fffbdafc');
  glow.addColorStop(.3, '#fff5d777');
  glow.addColorStop(1, '#fff5d700');
  p.fillStyle = glow;
  p.fillRect(800, 10, 400, 400);
  const rng = random(204);
  for (let i = 0; i < 32; i++) {
    p.fillStyle = '#fff7e833';
    p.beginPath();
    p.ellipse(rng() * 1600, 60 + rng() * 320, 20 + rng() * 110, 3 + rng() * 9, 0, 0, TAU);
    p.fill();
  }
  return scene;
}

function skyline(p, dark) {
  const rng = random(916);
  for (const [start, end] of [[0, 450], [480, 600], [1280, 1380], [1430, 1600]]) {
    for (let x = start; x < end;) {
      const width = 8 + rng() * 20;
      const height = 10 + rng() ** 2 * 72;
      p.fillStyle = dark ? '#18243e' : '#91aabd';
      p.fillRect(x, 557 - height, width, height);
      p.fillStyle = dark ? '#1d2e4a' : '#b5bec9';
      p.fillRect(x + width * .7, 558 - height, width * .3, height);
      for (let y = 561 - height; y < 552; y += 6) {
        for (let wx = x + 2; wx < x + width - 2; wx += 5) {
          if (rng() > .38) {
            p.fillStyle = dark ? (rng() > .3 ? '#facf93aa' : '#8cddf7bb') : '#c0cdd1';
            p.fillRect(wx, y, 2, 2);
          }
        }
      }
      if (dark && height > 45) {
        p.fillStyle = rng() > .5 ? '#ed8dddaa' : '#6dcfe5bb';
        p.fillRect(x, 556 - height, width, 1.5);
      }
      x += width + rng() * 6;
    }
  }
}

function makeNightSky(city = false) {
  const scene = surface(1600, 560);
  const p = scene.getContext('2d');
  p.fillStyle = gradient(p, 0, 0, 0, 560, [[0, '#101c37'], [.65, '#2e315b'], [1, '#96617d']]);
  p.fillRect(0, 0, 1600, 560);
  const rng = random(457);
  for (let i = 0; i < 150; i++) {
    p.fillStyle = 'rgba(226,235,255,' + (.25 + rng() * .6) + ')';
    p.beginPath();
    p.arc(rng() * 1600, rng() * 440, .5 + rng(), 0, TAU);
    p.fill();
  }
  const moonGlow = p.createRadialGradient(1050, 180, 8, 1050, 180, 90);
  moonGlow.addColorStop(0, '#e2e8fe55');
  moonGlow.addColorStop(1, '#e2e8fe00');
  p.fillStyle = moonGlow;
  p.fillRect(950, 80, 200, 200);
  p.fillStyle = '#efe6df';
  p.beginPath();
  p.arc(1050, 180, 20, 0, TAU);
  p.fill();
  p.fillStyle = '#bdbfce55';
  p.beginPath();
  p.arc(1043, 175, 5, 0, TAU);
  p.arc(1054, 189, 4, 0, TAU);
  p.fill();
  if (city) skyline(p, true);
  return scene;
}

const daySky = makeDaySky();
const darkSky = makeNightSky();
const citySky = makeNightSky(true);
let garageRedraw = 0;
let desertWorld;
function redrawIdleScene() {
  if (garageRedraw || mode === 'drive') return;
  garageRedraw = requestAnimationFrame(() => {
    garageRedraw = 0;
    if (mode !== 'drive') scene();
  });
}
const fleet = typeof VehicleFleet === 'function' ? new VehicleFleet(redrawIdleScene,
  { dusk: sky, day: daySky, night: darkSky, palms, darkPalms: nightPalms }) : null;
const lightFrames = [
  { at: 0, day: 0, night: 0 },
  { at: 45, day: 0, night: 1 },
  { at: 75, day: 0, night: 1 },
  { at: 115, day: 1, night: 0 },
  { at: 145, day: 1, night: 0 },
  { at: 180, day: 0, night: 0 },
];

function lighting() {
  const moment = clock % 180;
  let index = 0;
  while (lightFrames[index + 1].at < moment) index++;
  const a = lightFrames[index], b = lightFrames[index + 1];
  const fraction = (moment - a.at) / (b.at - a.at);
  const smooth = fraction * fraction * (3 - 2 * fraction);
  return {
    day: a.day + (b.day - a.day) * smooth,
    night: a.night + (b.night - a.night) * smooth,
  };
}

function worldPolygon(points, color) {
  shape(g, points.map(point => project(...point)), color);
}

// Each mooring has a fixed position along the highway and a consistent hull and heading.
function coastalBoats(distance, side, near, far) {
  const spacing = 79;
  const offset = side < 0 ? 44 : 70;
  const first = Math.max(0, Math.ceil((distance + near - offset) / spacing));
  const boats = [];
  for (let id = first; ; id++) {
    const worldZ = id * spacing + offset;
    if (worldZ > distance + far) break;
    const variant = (id + Number(side > 0)) % 3;
    boats.push({ x: side * (15.5 + (id * 7 + variant * 2) % 9),
      z: worldZ - distance, heading: side * (.78 + variant * .17), variant });
  }
  return boats;
}

function drawBoat(boat) {
  const { x, z, heading, variant } = boat;
  const cos = Math.cos(heading), sin = Math.sin(heading);
  const projectBoat = (u, y, v) => project(x + u*cos + v*sin, y - .24, z + v*cos - u*sin);
  const face = (vertices, color) => shape(g, vertices.map(point => projectBoat(...point)), color);
  const line = (verts, color, weight) => {
    g.beginPath();
    verts.forEach((point, i) => {
      const p = projectBoat(...point);
      if (i) g.lineTo(...p); else g.moveTo(...p);
    });
    g.strokeStyle = color; g.lineWidth = Math.max(.6, f*weight/(z-cameraZ)); g.stroke();
  };
  const rim = [[-.62,.38,-1.68],[-.70,.41,.35],[-.47,.52,1.36],[0,.58,1.93],
    [.47,.52,1.36],[.70,.41,.35],[.62,.38,-1.68]];
  const keel = rim.map(([u,y,v]) => [u*.72,.015,v*.92]);
  const light = (a,b) => mixColor(a,b,night);
  const hull = [light('#ebddc6','#66798c'),light('#d4e5e3','#687e8b'),light('#e8e7dc','#768590')][variant];
  face(rim.map(([u,y,v])=>[u*1.08+.10,-.025,v*1.06]),light('#54939d','#233f58'));
  const sides = rim.map((a,i) => { const j=(i+1)%rim.length;
    return { length: (a[2]+rim[j][2])*cos-(a[0]+rim[j][0])*sin, i, j }; });
  sides.sort((a,b)=>b.length-a.length);
  for (const {i,j} of sides) {
    face([rim[i],rim[j],keel[j],keel[i]],(i<3)===(sin<0)?hull:light('#9baeb2','#4c6075'));
  }
  face(rim,light('#c1b8a6','#676e76'));
  face([[-.48,.40,-1.36],[-.49,.44,.35],[0,.47,.93],[.49,.44,.35],[.48,.40,-1.36]],light('#5f7478','#384b61'));
  const bench=(a,b,y,color)=>face([[-.48,y,a],[-.49,y,b],[.49,y,b],[.48,y,a]],color);
  bench(-1.22,-.91,.47,hull); bench(-.24,.03,.47,hull);
  line([...rim,rim[0]],light('#faf1da','#9aa5ad'),.045);
  if (variant===1) {
    // A day sailer at anchor has its canvas furled around the boom.
    line([[0,.43,.30],[0,2.88,.30]],light('#c9c8bb','#8b96a3'),.06);
    line([[0,.93,-1.23],[0,1.00,.30]],hull,.13);
    line([[0,2.83,.30],[0,.57,1.85]],light('#899698','#506079'),.021);
  } else if (variant===2) {
    face([[-.40,.47,.09],[-.34,.87,.26],[.34,.87,.26],[.40,.47,.09]],light('#749197','#4d6575'));
    line([[-.34,.87,.26],[.34,.87,.26]],hull,.049);
  }
  line([[0,.56,1.88],[.08,.06,2.24],[.24,.008,2.79]],light('#9ca99e','#627586'),.021);
}

function drawBridge(z) {
  for (const side of [-1, 1]) {
    stripe(side * 5.6 - .22, 0, z, .44, 9, mixColor('#c6bbb7', '#635f80', night));
    worldPolygon([[side * 5.4, 8.9, z], [side * 5.4, .7, z + 42], [side * 5.4, .7, z + 40]], mixColor('#d2bcc2', '#9282b1', night));
    for (let cable = 1; cable < 6; cable++) {
      const cableZ = z + cable * 6;
      stripe(side * 5.4, .7, cableZ, .04, (1 - cable / 7) * 7.2, mixColor('#c4adb5', '#807299', night));
    }
    if (night > .1) stripe(side * 5.6 - .06, .6, z - .04, .12, 8, side < 0 ? '#e98dcf' : '#87deed');
  }
  stripe(-5.82, 8.55, z, 11.64, .44, mixColor('#c4a7b2', '#78688a', night));
}

function roadLights(z, side) {
  const point = project(side * 5.1, .38, z);
  const radius = clamp(f * .16 / (z - cameraZ), 1, 13);
  g.fillStyle = side < 0 ? '#edc3a4' : '#a9d8e3';
  g.globalAlpha = night * .9;
  g.fillRect(point[0] - radius, point[1] - radius / 2, radius * 2, radius);
  g.globalAlpha = night * .12;
  g.beginPath();
  g.ellipse(point[0], point[1], radius * 5, radius * 2, 0, 0, TAU);
  g.fill();
  g.globalAlpha = 1;
}

function cityBuilding(side, z, index) {
  const x = side * (11.5 + index % 2 * 1.5);
  const width = 3.1 + index % 3 * .4;
  const height = 12 + index % 6 * 3.5;
  const back = z + 15;
  const accent = ['#7ce8e7', '#f493d2', '#a6a8ff'][index % 3];
  const detailed = z < 135;
  const faceTop = project(x,height,z), faceBase = project(x,0,z);
  const frontColor = gradient(g,...faceTop,...faceBase,[[0,['#3d4550','#484852','#364852'][index%3]],[.7,'#272f3c'],[1,'#202733']]);
  worldPolygon([[x - width, 0, z], [x + width, 0, z], [x + width, height, z], [x - width, height, z]], frontColor);
  const innerX = x - side * width;
  worldPolygon([[innerX, 0, z], [innerX, 0, back], [innerX, height, back], [innerX, height, z]], gradient(g,...project(innerX,height,z),...project(innerX,0,z),[[0,'#28323e'],[1,'#111e2a']]));
  worldPolygon([[x - width, height, z], [x + width, height, z], [x + width, height, back], [x - width, height, back]], '#59606a');
  // Cornice, vertical facade bays and recessed window frames.
  stripe(x-width-.12,height-.35,z-.08,width*2+.24,.22,'#616774');
  if(detailed)for(let c=1;c<3;c++)stripe(x-width+c*width*2/3,3.2,z-.065,.055,height-3.8,'#74808c30');
  for (let floor = 4; floor < height - 1; floor += 2.5) {
    if(detailed)stripe(x-width,floor-.25,z-.065,width*2,.06,'#111a2680');
    for (let column = 0; column < 3; column++) {
      const lit=(Math.floor(floor*2)+column+index)%5>1;
      const color=lit?((column+index)%3===0?'#9eabb6':'#ccb798'):'#172535';
      const wx=x-width+.65+column*(width*2-1.4)/3;
      stripe(wx-.07,floor-.07,z-.04,1.14,1.39,'#111a28');
      stripe(wx,floor,z-.07,1,1.25,color);
      if(detailed){
        stripe(wx+.48,floor,z-.085,.035,1.25,'#293442');
        stripe(wx,floor+.72,z-.085,1,.035,'#293442');
        stripe(wx,floor-.1,z-.11,1.1,.065,'#64707b');
      }
    }
    for (let column = 0; column < 4; column++) {
      const start=z+1.5+column*3.1,face=innerX-side*.035;
      const lit=(column+index+Math.floor(floor))%4>1;
      worldPolygon([[face,floor,start],[face,floor,start+1.35],[face,floor+1.25,start+1.35],[face,floor+1.25,start]],lit?'#a6b2c57a':'#122131');
      if(detailed)worldPolygon([[face-side*.01,floor,start+.65],[face-side*.01,floor,start+.71],[face-side*.01,floor+1.25,start+.71],[face-side*.01,floor+1.25,start+.65]],'#273241');
    }
  }
  stripe(x - width + .4, .4, z - .05, width * 2 - .8, 2.15, '#142638');
  stripe(x - width, 2.75, z - .06, width * 2, .13, accent);
  stripe(x - width + .3, .45, z - .07, .08, 2.2, accent);
  stripe(x + width - .38, .45, z - .07, .08, 2.2, accent);
  if(detailed){
    const glassTop=project(x,2.4,z),glassBase=project(x,.4,z);
    stripe(x-width+.45,.45,z-.085,width*2-.9,1.9,gradient(g,...glassTop,...glassBase,[[0,'#73818a50'],[.5,'#344e5e'],[1,'#142633']]));
    for(let c=1;c<4;c++)stripe(x-width+c*width*.5,.45,z-.1,.06,1.9,'#9b9a9560');
    stripe(x-.6,.45,z-.11,1.2,1.9,'#162532');
    stripe(x-.04,1.05,z-.12,.04,.42,'#d4d7cf');
    // A compact illuminated storefront sign and projecting awning.
    stripe(x-1.35,2.95,z-.09,2.7,.58,'#101a29');
    for(let c=0;c<7;c++)stripe(x-1.04+c*.31,3.1,z-.11,.17,.23,accent);
    worldPolygon([[x-width,2.7,z],[x+width,2.7,z],[x+width,2.47,z-.65],[x-width,2.47,z-.65]],'#384354');
  }
  g.globalAlpha = .045;
  worldPolygon([[innerX, .03, z], [innerX - side * 4, .03, z - 7], [innerX - side * 4, .03, z + 3], [innerX, .03, z + 9]], accent);
  g.globalAlpha = 1;
}

function streetLamp(side, z) {
  const x = side * 6.7;
  const pole = project(x, .2, z);
  const top = project(x, 6.2, z);
  const lamp = project(side * 5.4, 6.2, z);
  g.strokeStyle = '#778094';
  g.lineWidth = clamp(f * .07 / (z - cameraZ), 1, 5);
  g.beginPath();
  g.moveTo(...pole);
  g.lineTo(...top);
  g.lineTo(...lamp);
  g.stroke();
  const radius = clamp(f * .21 / (z - cameraZ), 1.5, 16);
  g.fillStyle = '#ffe4b1';
  g.fillRect(lamp[0] - radius, lamp[1] - radius * .25, radius * 2, radius * .5);
  const glow = g.createRadialGradient(...lamp, 0, ...lamp, radius * 5);
  glow.addColorStop(0, '#ffdca84d');
  glow.addColorStop(1, '#ffdca800');
  g.fillStyle = glow;
  g.fillRect(lamp[0] - radius * 5, lamp[1] - radius * 5, radius * 10, radius * 10);
  for(let i=4;i>=0;i--){
    g.globalAlpha=.014;
    worldPolygon(Array.from({length:16},(_,j)=>[side*3.1+Math.cos(j*TAU/16)*(1.3+i*.22),.035,z+Math.sin(j*TAU/16)*(3.2+i*.7)]),'#f2d4b5');
  }
  g.globalAlpha = 1;
}

// Deterministic marks stay attached to the ground as the camera advances.
function roadDetail(city, desert) {
  const seed = n => { let v=Math.imul(n ^ (n>>>16),0x45d9f3b);v=Math.imul(v^(v>>>16),0x45d9f3b);return ((v^(v>>>16))>>>0)/4294967296; };
  for(let z=185;z>cameraZ+.8;z-=6){
    const start=Math.max(cameraZ+.7,z-6);
    for(const laneX of [-lanes,lanes])for(const tire of [-.6,.6]){
      quad(laneX+tire-.22,laneX+tire+.22,.016,start,z,night>.5?'#080f1810':'#292d3211');
    }
  }
  const interval=3.8,block=Math.floor(travel/interval);
  for(let i=0;i<40;i++){
    const z=i*interval-travel%interval;
    if(z<cameraZ+1||z>130)continue;
    for(let j=0;j<13;j++){
      const id=(i+block)*137+j*23;
      const x=(seed(id)-.5)*9.3,zz=z+seed(id+7)*interval;
      const size=.012+seed(id+2)*.045;
      quad(x-size,x+size,.027,zz,zz+.035+seed(id+3)*.09,j%3?'#e8e3d20c':'#050b1620');
    }
  }
  // Expansion joints, raised curbs and occasional drainage grilles.
  if (desert) return;
  for(let z=180-travel%12;z>cameraZ+1;z-=12){
    for(const side of [-1,1]){
      quad(side*4.76,side*5.55,.035,z,z+.035,night>.5?'#10182370':'#786f6260');
      if(city)quad(side*5.58,side*8.6,.005,z,z+.055,'#1b233d60');
    }
  }
  if(city)for(let z=150-travel%48;z>0;z-=48){
    for(const side of [-1,1]){
      quad(side*4.3-.18,side*4.3+.18,.03,z,z+1.15,'#111923');
      for(let i=0;i<6;i++)quad(side*4.3-.15,side*4.3+.15,.032,z+i*.18,z+i*.18+.04,'#68727b');
    }
  }
}

function atmosphere(city) {
  const haze=gradient(g,0,horizon-H*.1,0,horizon+H*.2,[[0,'#becbce00'],[.29,city?'#8291bb12':night>.5?'#8390b215':'#f4d5bc30'],[.48,city?'#7b87ae16':night>.5?'#8390b21a':'#f4d5bc29'],[1,'#c4bec500']]);
  g.fillStyle=haze;g.fillRect(0,horizon-H*.1,W,H*.3);
  const vignette=g.createRadialGradient(W*.5,H*.48,Math.min(W,H)*.25,W*.5,H*.48,Math.max(W,H)*.77);
  vignette.addColorStop(0,'#06101a00');vignette.addColorStop(.65,'#06101a00');vignette.addColorStop(1,'#06101a38');
  g.fillStyle=vignette;g.fillRect(0,0,W,H);
}

function drawCoastAndCityBackground(city, light) {
  const skyWidth = Math.max(W, 1600 / 560 * horizon);
  const skyLeft = (W - skyWidth) * .54 - cameraX * 1.2;
  g.drawImage(sky, skyLeft - 4, -4, skyWidth + 8, horizon + 6);
  g.globalAlpha = light.day;
  g.drawImage(daySky, skyLeft - 4, -4, skyWidth + 8, horizon + 6);
  g.globalAlpha = night;
  g.drawImage(city ? citySky : darkSky, skyLeft - 4, -4, skyWidth + 8, horizon + 6);
  g.globalAlpha = 1;
  g.fillStyle = gradient(g, 0, horizon, 0, H, [
    [0, mixColor('#e7c3b5', '#82637f', night)],
    [.08, mixColor('#9cbbbd', '#34486b', night)],
    [.3, mixColor('#60a8af', '#183451', night)],
    [1, mixColor('#285a77', '#11233c', night)],
  ]);
  g.fillRect(-8, horizon, W + 16, H - horizon + 8);
  if (city) {
    g.fillStyle = gradient(g, 0, horizon, 0, H, [[0, '#342c47'], [.3, '#1c263c'], [1, '#111b2c']]);
    g.fillRect(-8, horizon, W + 16, H - horizon + 8);
  } else {
    const reflection = skyLeft + skyWidth * (night > .5 ? 1050 : 1130) / 1600;
    for (let i = 1; i < 100; i++) {
      const t = i / 100;
      const y = horizon + H * (.001 + t * t * .62);
      const length = (4 + t * 28) * W / 750;
      g.fillStyle = night > .5 ? '#b2b4e233' : '#fbd3b655';
      g.fillRect(reflection + Math.sin(i * 69.1 + clock * .25) * W * (.012 + t * .13), y, length, Math.max(.45, H * t * .0012));
      g.fillStyle = night > .5 ? '#abc1e51c' : '#dcf4f031';
      for (let j = 0; j < 3; j++) {
        const x = ((i * .381966 + j * .236 + clock * .0007) % 1) * W;
        g.strokeStyle=g.fillStyle;g.lineWidth=Math.max(.35,t*.8);g.beginPath();g.moveTo(x,y);g.bezierCurveTo(x+length*.4,y-t*2,x+length*.8,y+t*2,x+length*1.6,y);g.stroke();
      }
    }
  }
}

function scene() {
  const city = records.setting === 'city';
  const desert = records.setting === 'desert';
  const coast = records.setting === 'coast';
  const tall = W / H < .9;
  const preview = mode === 'ready';
  eye = preview ? 2.38 : 2.53;
  cameraZ = preview && tall ? (H < 720 ? -12.5 : H < 800 ? -11.5 : -9) : tall ? -8 : -8.9;
  f = Math.min(H * (tall ? .81 : .89), W * 1.57);
  // Lift the preview car above the garage on portrait screens.
  horizon = H * (preview && tall ? (H < 720 ? .075 : .1) : .39);
  // Look across the driver's side in the garage, then follow the rear axle
  // during play. Aim the garage lens beside the menu on wide screens.
  cameraX = preview ? carX + cameraZ * Math.tan(Math.PI/10) : carX * .77;
  cameraPan = preview ? W * (tall ? .025 : .17) - (carX-cameraX)*f/(-cameraZ) : 0;
  const light = city ? { day: 0, night: 1 } : desert ? { day: 1, night: 0 } : lighting();
  night = light.night;
  if (fleet) fleet.preparePlayer(garageBodies[records.car], selectedPaint(), night > .5);

  g.save();
  if (impactTime > 0 && !reduceMotion) {
    const amount = impactTime * 4;
    g.translate(Math.sin(clock * 83) * amount, Math.cos(clock * 65) * amount * .55);
  }
  if (desert) {
    if (!desertWorld) desertWorld = new DesertScenery(redrawIdleScene);
    desertWorld.background(g, W, H, horizon, cameraX, cameraPan, travel);
    desertWorld.ground(g, project, travel, cameraZ, W, H, f);
  } else {
    drawCoastAndCityBackground(city, light);
  }
  const near = cameraZ + .65;
  const roadColor = desert ? '#5e5a56' : mixColor('#515353', '#252c36', night);
  const curbColor = desert ? '#b48f6e' : mixColor('#c1b9a7', '#69717b', night);
  const outerShoulder = desert ? '#c4a07a' : mixColor('#abb3ad', '#424a64', night);
  for (let z = 295; z > near; z -= 7) {
    const start = Math.max(near, z - 7);
    if (city) quad(-8.7, 8.7, -.03, start, z, '#424a55');
    quad(-5.85, 5.85, -.13, start, z, outerShoulder);
    quad(-5.57, 5.57, 0, start, z, curbColor);
    quad(-4.75, 4.75, .013, start, z, roadColor);
    quad(-3.99, -3.91, .02, start, z, mixColor('#f2d6ae', '#b6a1b2', night));
    quad(3.91, 3.99, .02, start, z, mixColor('#f2d6ae', '#b6a1b2', night));
    if (coast) {
      for (const side of [-1, 1]) {
        quad(side * 5.17 - .06, side * 5.17 + .06, .49, start, z, curbColor);
        quad(side * 5.17 - .045, side * 5.17 + .045, .34, start, z, mixColor('#92868a', '#47455f', night));
      }
    }
  }
  roadDetail(city, desert);
  if (night > .1) {
    g.globalAlpha = night * .22;
    worldPolygon([[carX - .75, .03, 1.7], [carX - 2.5, .03, 30], [carX + 2.5, .03, 30], [carX + .75, .03, 1.7]], gradient(g,...project(carX,0,1.7),...project(carX,0,30),[[0,'#e0e8ee00'],[.4,'#e4e8df80'],[1,'#e4e8df00']]));
    g.globalAlpha = 1;
  }

  const objects = [];
  for (let z = 285 - travel % 9; z > near; z -= 9) {
    quad(-.073, .073, .026, Math.max(near, z - 3.55), z, mixColor('#e8d8cd', '#b8aec9', night));
    if (coast) for (const side of [-1, 1]) objects.push({ z, draw: () => stripe(side * 5.17 - .063, 0, z, .126, .48, curbColor) });
  }

  for (const side of [-1, 1]) {
    if (city) {
      const offset = side > 0 ? 12 : 0;
      const block = Math.floor((travel + offset) / 27);
      for (let i = 0; i < 13; i++) {
        const z = i * 27 - (travel + offset) % 27;
        if (z > cameraZ + 2 && z < 295) {
          objects.push({ z, draw: () => cityBuilding(side, z, i + block) });
        }
      }
      for (let z = 285 - (travel + offset) % 32; z > 0; z -= 32) {
        objects.push({ z, draw: () => streetLamp(side, z) });
      }
    } else if (desert) {
      desertWorld.roadside(objects, g, project, side, travel, cameraZ, f, W);
    } else {
      const offset = side === 1 ? 8 : 0;
      const cycle = Math.floor((travel + offset) / 22);
      for (let i = 0; i < 15; i++) {
        const z = i * 22 - (travel + offset) % 22;
        if (z <= cameraZ + 1) continue;
        const k = (i + cycle + (side === 1 ? 2 : 0)) % 4;
        const x = side * (5.67 + k % 2 * .34);
        const base = project(x, 0, z);
        const size = f * (7.6 + k * .47) / (z - cameraZ);
        if (base[0] + size * .5 < 0 || base[0] - size * .5 > W) continue;
        objects.push({ z, draw: () => {
          if (night < .75 && z > 0) {
            const shadow=gradient(g,...project(x,0,z),...project(x-side*3.5,0,z-8),[[0,'#17252e36'],[1,'#17252e00']]);
            worldPolygon([[x-.12,.031,z],[x+.12,.031,z],[x-side*3.5+.4,.031,z-8],[x-side*3.5-.4,.031,z-8]],shadow);
          }
          g.drawImage(palms[k], base[0] - size / 2, base[1] - size, size, size);
          if (night > 0) {
            g.globalAlpha = night;
            g.drawImage(nightPalms[k], base[0] - size / 2, base[1] - size, size, size);
            g.globalAlpha = 1;
          }
        } });
      }
      for (const boat of coastalBoats(travel, side, near, 290)) {
        objects.push({ z: boat.z, draw: () => drawBoat(boat) });
      }
    }
    if (night > .05) {
      for (let z = 280 - travel % 18; z > 0; z -= 18) objects.push({ z, draw: () => roadLights(z, side) });
    }
  }
  if (coast) {
    const bridgeStart = 235 - travel % 900;
    for (const base of [bridgeStart, bridgeStart + 900]) {
      for (let i = 0; i < 3; i++) {
        const z = base + i * 36;
        if (z > cameraZ + 1 && z < 290) objects.push({ z, draw: () => drawBridge(z) });
      }
    }
  }
  const tonePaint = paint => paint.map(color => mixColor(color, '#26324f', night * .4));
  const vehicleView = {
    width: W, height: H, night, day: light.day, city, travel, bodyRoll,
    desertMap: desert ? desertWorld.reflection : null,
    reduced: reduceMotion, playerPaint: selectedPaint(), paintIndex: paintOrder.indexOf(selectedPaint()),
    bearing(x, z) {
      const tangent = 6/115 * (Math.cos((travel+z)/115) - Math.cos(travel/115));
      return Math.atan2(cameraX-x-roadX(z), z-cameraZ) + Math.atan(tangent);
    },
    shade(x, z) {
      if (!city || z > 70) return night;
      const lampOffset = x > 0 ? 12 : 0;
      const lampWave = .5 + .5*Math.cos((travel+z+lampOffset-285)*TAU/32);
      return night * (1 - .14*lampWave**4);
    },
  };
  for (const vehicle of traffic) {
    if (vehicle.z > cameraZ + 3 && vehicle.z < 287) {
      objects.push({ z: vehicle.z, draw: () => {
        const x = vehicle.lane * lanes;
        const model = trafficBodies[vehicle.type];
        const speed = preview || mode === 'over' ? 0 : (vehicle.rollingSpeed ?? vehicle.speed);
        if (fleet && fleet.draw(g, project, vehicleView, model, x, vehicle.z, 0, Boolean(vehicle.paint % 2), false, speed)) return;
        car(x, vehicle.z, tonePaint(paints[vehicle.paint]), vehicle.type >= 2 ? 2 : 0);
      } });
    }
  }
  objects.push({ z: 0, draw: () => {
    const braking = mode === 'over';
    g.save();
    const drawn = fleet && fleet.draw(g, project, vehicleView, garageBodies[records.car], carX, 0, tilt, false, braking, velocity);
    if (!drawn) car(carX, 0, tonePaint(finishes[selectedPaint()]), records.car, tilt, braking, true);
    g.restore();
  } });
  objects.sort((a, b) => b.z - a.z);
  for (const object of objects) object.draw();
  atmosphere(city);
  drawEffects();
  g.restore();
}

function drawEffects() {
  for (const particle of sparks) {
    const point = project(particle.x, particle.y, particle.z);
    const size = clamp(f * .026 / (particle.z - cameraZ), 1, 4);
    g.globalAlpha = clamp(particle.life * 1.6, 0, 1);
    g.fillStyle = particle.life > .3 ? '#fff0bd' : '#ff9c54';
    g.fillRect(point[0], point[1], size, size * 2);
  }
  g.globalAlpha = 1;
  if (impactTime > 0) {
    g.fillStyle = 'rgba(247,107,91,' + impactTime * .065 + ')';
    g.fillRect(0, 0, W, H);
  }
  if (closeCallTime > 0 && !reduceMotion) {
    g.strokeStyle = 'rgba(206,255,249,' + closeCallTime * .36 + ')';
    g.lineWidth = 1.5;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const x = W / 2 + side * W * (.36 + i * .045);
        g.beginPath();
        g.moveTo(x, H * (.49 + i * .065));
        g.lineTo(x + side * W * .1, H * (.7 + i * .065));
        g.stroke();
      }
    }
  }
}

function saveRecords() {
  if (!storageAvailable) return;
  try {
    const saved = readSavedRecords();
    for (const key of ['bestScore', 'topSpeed']) {
      if (Number.isFinite(saved[key]) && saved[key] >= 0) {
        records[key] = Math.max(records[key], Math.floor(saved[key]));
      }
    }
    localStorage.setItem(storageKey, JSON.stringify(records));
    recordDirty = false;
  } catch {
    storageAvailable = false;
    get('save-note').textContent = 'Records are kept for this visit. Browser storage is unavailable.';
  }
}

function updateRecords() {
  const speed = Math.round(peakSpeed * 2.237);
  if (score > records.bestScore || speed > records.topSpeed) {
    records.bestScore = Math.max(records.bestScore, score);
    records.topSpeed = Math.max(records.topSpeed, speed);
    recordDirty = true;
  }
}

function updateHud() {
  const mph = Math.round(velocity * 2.237);
  const key = [mph, score, records.bestScore, records.topSpeed, mode].join(',');
  if (key === lastHud) return;
  lastHud = key;
  get('mph').textContent = mph;
  get('points').textContent = score.toLocaleString();
  get('best-score').textContent = records.bestScore.toLocaleString();
  get('top-speed').textContent = records.topSpeed;
  get('menu-best').textContent = records.bestScore.toLocaleString();
  get('menu-top').textContent = records.topSpeed;
}

function updateSelection() {
  const route = routes[records.setting];
  if (mode === 'ready') get('subtitle').textContent = '';
  canvas.setAttribute('aria-label', route + '. Swipe left or right, or use arrow keys to change lanes.');
  for (const button of document.querySelectorAll('[data-setting]')) {
    button.setAttribute('aria-pressed', String(button.dataset.setting === records.setting));
  }
  for (const button of document.querySelectorAll('[data-car]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.car) === records.car));
  }
  get('paint-name').textContent = paintLabel();
  for (const button of document.querySelectorAll('[data-paint]')) {
    button.setAttribute('aria-pressed', String(button.dataset.paint === selectedPaint()));
  }
  get('sound').textContent = records.muted ? 'Sound off' : 'Sound on';
  get('sound').setAttribute('aria-label', records.muted ? 'Turn sound on' : 'Mute sound');
  get('sound').setAttribute('aria-pressed', String(records.muted));
}

function minimumTrafficGap(playerSpeed) {
  const closingSpeed = Math.max(0, playerSpeed - 12);
  const baseGap = 8 + closingSpeed * pace.reaction;
  return Math.max(8, baseGap / pace.trafficDensity);
}

function resetTraffic() {
  // Spacing sets cars per meter. Round only the pool size to cover the same road ahead.
  const spacing = pace.spacing / pace.trafficDensity;
  const count = 1 + Math.ceil((pace.count - 1) * pace.trafficDensity);
  traffic.length = 0;
  for (let i = 0; i < count; i++) {
    traffic.push({
      z: pace.first + i * spacing,
      lane: i % 3 === 0 ? -1 : 1,
      type: i % trafficBodies.length,
      paint: Math.floor(i / trafficBodies.length),
      speed: 12 + trafficRandom() * 5,
      closest: Infinity,
      hit: false,
      passed: false,
    });
  }
}

function recycle(vehicle) {
  const gap = (pace.gap + trafficRandom() * pace.spread) / pace.trafficDensity;
  vehicle.z = Math.max(...traffic.map(car => car.z)) + Math.max(gap, minimumTrafficGap(velocity));
  vehicle.lane = trafficRandom() < .5 ? -1 : 1;
  vehicle.speed = 12 + trafficRandom() * 5;
  vehicle.rollingSpeed = vehicle.speed;
  vehicle.paint = Math.floor(trafficRandom() * paints.length);
  vehicle.type = Math.floor(trafficRandom() * trafficBodies.length);
  vehicle.closest = Infinity;
  vehicle.hit = false;
  vehicle.passed = false;
}

// Use the whole movement segment so fast cars cannot jump through a collision.
function approachGap(vehicle, oldZ, oldX, contactLength) {
  const change = vehicle.z - oldZ;
  let entry = 0, exit = 1;
  if (change === 0) {
    if (Math.abs(oldZ) > contactLength) return Infinity;
  } else {
    const first = (-contactLength - oldZ) / change;
    const second = (contactLength - oldZ) / change;
    entry = Math.max(0, Math.min(first, second));
    exit = Math.min(1, Math.max(first, second));
    if (entry > exit) return Infinity;
  }
  const otherX = vehicle.lane * lanes;
  const startGap = oldX + (carX - oldX) * entry - otherX;
  const endGap = oldX + (carX - oldX) * exit - otherX;
  if (startGap * endGap <= 0) return 0;
  return Math.min(Math.abs(startGap), Math.abs(endGap));
}

function showMessage(text, kind, duration = 1.3) {
  get('status').textContent = text;
  get('status').dataset.kind = kind;
  messageTime = duration;
}

function crash() {
  mode = 'over';
  velocity = 0;
  impactTime = .75;
  closeCallTime = 0;
  pointerStart = null;
  messageTime = 0;
  get('status').textContent = '';
  get('hold').hidden = true;
  get('hud').hidden = true;
  get('scene-label').hidden = true;
  get('garage').hidden = true;
  get('setting-options').hidden = true;
  get('instructions').hidden = true;
  get('run-result').hidden = false;
  get('final-score').textContent = score.toLocaleString();
  get('final-speed').textContent = Math.round(peakSpeed * 2.237);
  get('title').textContent = 'Game over';
  const route = routes[records.setting];
  get('subtitle').textContent = route + ' · ' + carNames[records.car];
  go.textContent = 'Play again';
  get('new-drive').textContent = 'Change setup';
  get('new-drive').hidden = false;
  menu.hidden = false;
  get('scoring-help').open = false;
  updateRecords();
  saveRecords();
  updateHud();
  go.focus({ preventScroll: true });
  sound.update(0, true, records.muted, records.car);
  sound.crash();
  sparks.length = 0;
  for (let i = 0; i < 26; i++) {
    sparks.push({
      x: carX + (effectsRandom() - .5) * 1.5,
      y: .55 + effectsRandom() * .45,
      z: .9 + effectsRandom(),
      vx: (effectsRandom() - .5) * 7,
      vy: 1 + effectsRandom() * 3,
      vz: -2 - effectsRandom() * 4,
      life: .4 + effectsRandom() * .45,
    });
  }
}

function update(dt) {
  if (mode !== 'drive') return;
  clock += dt;
  const oldX = carX;
  const offset = lane * lanes - carX;
  carX += offset * (1 - Math.exp(-dt * 8));
  tilt += (clamp(offset * .085, -.21, .21) - tilt) * (1 - Math.exp(-dt * 20));
  // The body takes a moment to settle on its springs after a lane change.
  rollRate += ((tilt * .41 - bodyRoll) * 83 - rollRate * 11) * dt;
  bodyRoll += rollRate * dt;
  impactTime = Math.max(0, impactTime - dt);
  closeCallTime = Math.max(0, closeCallTime - dt);
  messageTime = Math.max(0, messageTime - dt);
  if (messageTime === 0) get('status').textContent = '';

  velocity += pace.acceleration * dt / (1 + velocity / 45);
  peakSpeed = Math.max(peakSpeed, velocity);
  const distance = velocity * dt;
  travel += distance;
  scoreCarry += distance / 10;
  const distancePoints = Math.floor(scoreCarry);
  score += distancePoints;
  scoreCarry -= distancePoints;

  let crashed = false;
  const passes = [];
  const contactLength = 3.95;
  const contactWidth = 1.62;
  const passLine = -contactLength - .35;
  // A faster traffic car eases off before it can close the lane-change window.
  const safeGap = minimumTrafficGap(velocity);
  let leaderZ = Infinity, leaderSpeed = 0;
  for (const vehicle of [...traffic].sort((a, b) => b.z - a.z)) {
    const oldZ = vehicle.z;
    const gapAhead = leaderZ - oldZ - safeGap;
    vehicle.rollingSpeed = clamp(leaderSpeed + gapAhead, 0, vehicle.speed);
    leaderZ = oldZ;
    leaderSpeed = vehicle.rollingSpeed;
    vehicle.z += (vehicle.rollingSpeed - velocity) * dt;
    const gap = approachGap(vehicle, oldZ, oldX, contactLength);
    vehicle.closest = Math.min(vehicle.closest, gap);
    if (gap < contactWidth) {
      vehicle.hit = true;
      crashed = true;
    }
    if (!vehicle.passed && oldZ >= passLine && vehicle.z < passLine) {
      vehicle.passed = true;
      if (!vehicle.hit) passes.push({ near: vehicle.closest < contactWidth + .93, direction: vehicle.lane });
    }
    if (vehicle.z < cameraZ - 3) recycle(vehicle);
  }

  updateRecords();
  if (crashed) {
    crash();
    return;
  } else {
    for (const pass of passes) {
      score += pass.near ? 75 : 25;
      if (pass.near) {
        closeCallTime = .65;
        sound.nearMiss(pass.direction);
        showMessage('Near miss +75', 'near');
      } else if (closeCallTime === 0) {
        showMessage('Clean pass +25', 'pass', .8);
      }
    }
  }

  updateParticles(dt);

  updateRecords();
  saveClock += dt;
  if (recordDirty && saveClock >= 2) {
    saveClock = 0;
    saveRecords();
  }
  updateHud();
  sound.update(velocity, true, records.muted, records.car);
}

function updateParticles(dt) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const particle = sparks[i];
    particle.life -= dt;
    if (particle.life <= 0) {
      sparks.splice(i, 1);
      continue;
    }
    particle.x += particle.vx * dt;
    particle.y = Math.max(.05, particle.y + particle.vy * dt);
    particle.z += particle.vz * dt;
    particle.vy -= 8 * dt;
  }
}

function resize() {
  W = Math.max(1, canvas.clientWidth);
  H = Math.max(1, canvas.clientHeight);
  const ratio = Math.min(devicePixelRatio || 1, 1.75);
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  scene();
}

function setLane(nextLane) {
  if (mode === 'drive') lane = nextLane;
}

function pause() {
  if (mode === 'over') {
    cancelAnimationFrame(frame);
    impactTime = 0;
    sparks.length = 0;
    sound.update(0, false, records.muted, records.car);
    return;
  }
  if (mode !== 'drive') return;
  mode = 'paused';
  cancelAnimationFrame(frame);
  pointerStart = null;
  sound.update(velocity, false, records.muted, records.car);
  saveRecords();
  get('hold').hidden = true;
  get('hud').hidden = true;
  get('garage').hidden = true;
  get('setting-options').hidden = true;
  get('new-drive').hidden = false;
  menu.hidden = false;
  get('title').textContent = 'Drive paused';
  get('subtitle').textContent = score.toLocaleString() + ' points · ' + carNames[records.car] + ' in ' + paintLabel();
  go.textContent = 'Resume drive';
  get('status').textContent = '';
  updateHud();
  go.focus({ preventScroll: true });
}

function play() {
  if (mode === 'drive') return;
  if (mode === 'over') newDrive();
  if (!records.muted) sound.unlock().then(ok => {
    if (!ok) showMessage('Sound unavailable in this browser', 'audio', 3);
    sound.update(velocity, mode === 'drive', records.muted, records.car);
  });
  if (mode === 'ready') velocity = pace.start;
  mode = 'drive';
  previous = 0;
  get('status').textContent = '';
  get('hud').hidden = false;
  get('hold').hidden = false;
  get('scene-label').hidden = false;
  menu.hidden = true;
  get('scoring-help').open = false;
  canvas.focus({ preventScroll: true });
  updateHud();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(run);
}

function newDrive() {
  saveRecords();
  cancelAnimationFrame(frame);
  sound.update(0, false, records.muted, records.car);
  mode = 'ready';
  travel = 0;
  velocity = 0;
  clock = 0;
  score = 0;
  peakSpeed = 0;
  scoreCarry = 0;
  impactTime = 0;
  closeCallTime = 0;
  tilt = 0;
  bodyRoll = 0;
  rollRate = 0;
  lane = -1;
  carX = -lanes;
  sparks.length = 0;
  resetTraffic();
  get('garage').hidden = false;
  get('setting-options').hidden = false;
  get('instructions').hidden = false;
  get('run-result').hidden = true;
  get('new-drive').textContent = 'New drive';
  get('scene-label').hidden = true;
  menu.hidden = false;
  pointerStart = null;
  messageTime = 0;
  saveClock = 0;
  get('new-drive').hidden = true;
  get('title').innerHTML = 'Coastal <span>Drive</span>';
  get('subtitle').textContent = '';
  go.textContent = 'Start driving';
  updateHud();
  scene();
}

function run(now) {
  if (mode !== 'drive' && mode !== 'over') return;
  const dt = previous ? Math.min((now - previous) / 1000, .05) : 0;
  previous = now;
  if (mode === 'drive') {
    if (dt > 0) update(dt);
  } else {
    clock += dt;
    impactTime = Math.max(0, impactTime - dt);
    updateParticles(dt);
  }
  scene();
  const route = routes[records.setting];
  let sceneLabel = route;
  if (records.setting === 'coast') {
    const light = lighting();
    sceneLabel += light.night > .6 ? ' · Night' : light.day > .6 ? ' · Daylight' : ' · Golden hour';
  }
  if (get('scene-label').textContent !== sceneLabel) get('scene-label').textContent = sceneLabel;
  if (mode === 'drive' || impactTime > 0) {
    frame = requestAnimationFrame(run);
  } else {
    sound.update(0, false, records.muted, records.car);
  }
}

canvas.addEventListener('pointerdown', event => {
  if (mode !== 'drive' || !event.isPrimary) return;
  pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});

function swipe(event) {
  if (!pointerStart || event.pointerId !== pointerStart.id) return;
  const x = event.clientX - pointerStart.x;
  const y = event.clientY - pointerStart.y;
  if (Math.abs(x) > Math.min(35, W * .075) && Math.abs(x) > Math.abs(y) * 1.15) {
    setLane(x < 0 ? -1 : 1);
    pointerStart = null;
  }
}

canvas.addEventListener('pointermove', swipe);
canvas.addEventListener('pointerup', event => { swipe(event); pointerStart = null; });
canvas.addEventListener('pointercancel', () => { pointerStart = null; });

window.addEventListener('keydown', event => {
  if (mode !== 'drive') return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'a' || event.key === 'd') {
    event.preventDefault();
    setLane(event.key === 'ArrowLeft' || event.key === 'a' ? -1 : 1);
  } else if (event.key === 'Escape' || event.code === 'Space') {
    event.preventDefault();
    if (!event.repeat) pause();
  }
});

go.addEventListener('click', play);
get('hold').addEventListener('click', pause);
get('new-drive').addEventListener('click', newDrive);

get('sound').addEventListener('click', () => {
  records.muted = !records.muted;
  if (!records.muted) sound.unlock().then(ok => {
    if (!ok) showMessage('Sound unavailable in this browser', 'audio', 3);
    sound.update(velocity, mode === 'drive', records.muted, records.car);
  });
  sound.update(velocity, mode === 'drive', records.muted, records.car);
  updateSelection();
  saveRecords();
});

for (const button of document.querySelectorAll('[data-setting]')) {
  button.addEventListener('click', () => {
    if (mode !== 'ready' || button.dataset.setting === records.setting) return;
    records.setting = button.dataset.setting;
    resetTraffic();
    updateSelection();
    saveRecords();
    scene();
  });
}
for (const button of document.querySelectorAll('[data-car]')) {
  button.addEventListener('click', () => {
    if (mode !== 'ready') return;
    records.car = Number(button.dataset.car);
    updateSelection();
    saveRecords();
    scene();
  });
}
for (const button of document.querySelectorAll('[data-paint]')) {
  button.addEventListener('click', () => {
    if (mode !== 'ready' || button.dataset.paint === selectedPaint()) return;
    records.carPaint[garageBodies[records.car]] = button.dataset.paint;
    updateSelection();
    saveRecords();
    scene();
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { pause(); saveRecords(); }
});
window.addEventListener('pagehide', () => { pause(); saveRecords(); });
window.addEventListener('resize', resize);

resetTraffic();
updateSelection();
updateHud();
if (!storageAvailable) get('save-note').textContent = 'Records are kept for this visit. Browser storage is unavailable.';
resize();
})();

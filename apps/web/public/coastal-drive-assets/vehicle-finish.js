'use strict';

// The material sheet contains two masks per pose plus rectified photographs
// of the seven rims. Only nearby cars need these optical details.
const VehicleFinish = (() => {
  const wrap = (x, period) => x - Math.floor(x / period) * period;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const size = { width: 224, height: 160 };
  const maskW = 128, maskH = 96, disk = 72, wheelStart = 14*maskH;
  // Front and rear centers, radii and axle slant at 0, 18 and 38 degrees.
  // The photographs face away with the driver's side visible.
  const rims = {
    huracan: [
      [0.048, 0.5, 0, 0.11, 0, 0.069, 0.765, 0, 0.16, 0],
      [0.033, 0.405, 0.009, 0.112, 0.003, 0.145, 0.733, 0.02, 0.176, 0.01],
      [0.047, 0.414, 0.018, 0.128, 0.007, 0.285, 0.742, 0.036, 0.188, 0.016],
    ],
    cullinan: [
      [0.025, 0.572, 0, 0.11, 0, 0.084, 0.773, 0, 0.16, 0],
      [0.024, 0.517, 0.009, 0.106, 0.002, 0.142, 0.767, 0.021, 0.171, 0.006],
      [0.034, 0.514, 0.016, 0.113, 0.004, 0.257, 0.774, 0.036, 0.173, 0.006],
    ],
    m4: [
      [0.028, 0.504, 0, 0.1, 0, 0.075, 0.775, 0, 0.15, 0],
      [0.034, 0.467, 0.009, 0.092, 0.0008, 0.125, 0.75, 0.019, 0.15, 0.006],
      [0.033, 0.487, 0.017, 0.11, 0.003, 0.255, 0.76, 0.027, 0.16, 0.006],
    ],
    sedan: [
      [0.014, 0.582, 0, 0.1, 0, 0.033, 0.769, 0, 0.15, 0],
      [0.022, 0.596, 0.007, 0.099, 0.001, 0.185, 0.772, 0.016, 0.143, 0.007],
      [0.043, 0.598, 0.024, 0.113, 0.004, 0.368, 0.775, 0.035, 0.148, 0.01],
    ],
    hatch: [
      [0.012, 0.611, 0, 0.09, 0, 0.039, 0.787, 0, 0.12, 0],
      [0.022, 0.624, 0.007, 0.088, 0.002, 0.204, 0.79, 0.017, 0.125, 0.006],
      [0.051, 0.64, 0.023, 0.095, 0.004, 0.412, 0.804, 0.037, 0.126, 0.012],
    ],
    crossover: [
      [0.014, 0.605, 0, 0.1, 0, 0.036, 0.773, 0, 0.125, 0],
      [0.024, 0.631, 0.008, 0.102, 0.001, 0.195, 0.776, 0.018, 0.139, 0.006],
      [0.048, 0.628, 0.023, 0.115, 0.004, 0.39, 0.778, 0.04, 0.149, 0.009],
    ],
    van: [
      [0.018, 0.672, 0, 0.08, 0, 0.047, 0.79, 0, 0.095, 0],
      [0.031, 0.682, 0.009, 0.078, 0.001, 0.224, 0.796, 0.017, 0.102, 0.006],
      [0.055, 0.688, 0.021, 0.086, 0.003, 0.417, 0.806, 0.038, 0.108, 0.009],
    ],
  };

  function canvas(width, height) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }

  function lightSpot(rgb) {
    const c = canvas(64,64);
    const g = c.getContext('2d');
    const glow = g.createRadialGradient(32,32,0,32,32,32);
    for (const [at,alpha] of [[0,1],[.22,.84],[.5,.38],[.76,.095],[1,0]]) {
      glow.addColorStop(at,'rgba('+rgb+','+alpha+')');
    }
    g.fillStyle = glow;
    g.fillRect(0,0,64,64);
    return c;
  }

  // Both halves contain the same environment. A rear screen can sample across
  // the wrap point in one draw as it reflects each side of the road in turn.
  function environmentStrip(sky, palms, city, dark) {
    const w=512, h=122, tile=canvas(w,h);
    const g=tile.getContext('2d');
    g.drawImage(sky,0,35,sky.width,sky.height-35,0,0,w,h);
    if (city) {
      g.fillStyle='#18253bcc';
      g.fillRect(0,0,w,h);
      const heights=[.81,.53,.74,.91,.62,.83];
      for (let i=0;i<heights.length;i++) {
        const left=Math.round(i*w/heights.length)+2, right=Math.round((i+1)*w/heights.length)-7;
        const top=Math.round(h*(1-heights[i]));
        const slope=i%2 ? .24 : -.21;
        g.save();
        g.transform(1,slope,0,1,0,-left*slope);
        g.fillStyle=['#192337','#222d42','#283044'][i%3];
        g.fillRect(left,top,right-left,h-top);
        g.fillStyle='#405069';
        g.fillRect(left+2,top+1,right-left-4,2);
        for (let y=top+8,row=0;y<h;y+=13,row++) {
          g.fillStyle='#38465a';
          g.fillRect(left+1,y+5,right-left-2,1.5);
          for (let col=0;col<3;col++) {
            if ((i*3+col*7+row*5)%8<5) continue;
            g.fillStyle=['#a29181','#8999ab','#bd9e7e'][(i+col+row)%3];
            const pane=left+5+col*(right-left-8)/3;
            g.fillRect(pane,y,12+i%3*3,3.5);
            g.fillStyle='#4d5662';
            g.fillRect(pane+6,y,1.2,3.5);
          }
        }
        g.fillStyle=['#72babe','#c487a9','#878fc5'][i%3];
        g.fillRect(left+3,h-12-i%3*8,right-left-9,2);
        g.restore();
      }
    } else {
      const water=g.createLinearGradient(0,h*.85,0,h);
      water.addColorStop(0,dark?'#45516a':'#b1c9c9');
      water.addColorStop(1,dark?'#272f43':'#839fa6');
      g.fillStyle=water;g.fillRect(0,h*.85,w,h*.15);
      g.globalAlpha=dark?.80:.82;
      for (let i=-1;i<8;i++) {
        const seed=wrap(i,7), height=56+(seed*39)%59, x=i*w/7, palm=palms[seed%palms.length];
        g.drawImage(palm,x-height*.44,h-height+6,height*.88,height);
      }
      g.globalAlpha=1;
    }
    const strip=canvas(w*2,h), paint=strip.getContext('2d');
    paint.drawImage(tile,0,0);paint.drawImage(tile,w,0);
    return strip;
  }

  return class VehicleFinish {
    constructor(world) {
      this.work = canvas(size.width,size.height);
      this.ctx = this.work.getContext('2d');
      this.maps = {
        warm: environmentStrip(world.dusk,world.palms,false,false),
        day: environmentStrip(world.day,world.palms,false,false),
        dark: environmentStrip(world.night,world.darkPalms,false,true),
        city: environmentStrip(world.night,world.darkPalms,true,true),
      };
      this.cream = lightSpot('255,226,186');
      this.sky = lightSpot('173,208,242');
    }

    stamp(image, x, y, width, height, rotation, opacity) {
      if (opacity<.009) return;
      const g=this.ctx;
      g.save();
      g.translate(x*size.width,y*size.height);
      g.rotate(rotation);
      g.globalAlpha=opacity;
      g.drawImage(image,-width*size.width/2,-height*size.height/2,width*size.width,height*size.height);
      g.restore();
    }

    lamps(position, laneX, mirror, view, glass) {
      const period=view.city?32:18;
      const origin=view.city?285:280;
      for (const side of [-1,1]) {
        const offset=view.city && side>0?12:0;
        const delta=wrap(origin-offset-position+period/2,period)-period/2;
        const phase=delta/(period/2);
        const reach=(1-phase*phase)**2/(1+((side*5.4-laneX)/7)**2);
        const strength=reach*view.night*(glass?.46:.93)*(view.reduced?.58:1);
        const localSide=mirror?-side:side;
        const u=.5+localSide*(.34+.18*phase);
        const v=(view.city?.10:.31)+(1-phase)*(glass?.12:.25);
        const spot=side<0||view.city?this.cream:this.sky;
        this.stamp(spot,u,v,.76,.29,localSide*(.08+phase*.11),strength*.80);
        this.stamp(spot,u,v+.015,.49,.051,localSide*(.08+phase*.11),strength);
      }
    }

    applyMask(ctx, detail, col, row, w, h, opacity, blend) {
      const g=this.ctx;
      g.globalAlpha=1;
      g.globalCompositeOperation='destination-in';
      g.drawImage(detail,col*maskW,row*maskH,maskW,maskH,0,0,size.width,size.height);
      g.globalCompositeOperation='source-over';
      ctx.globalCompositeOperation=blend;
      ctx.globalAlpha=opacity;
      ctx.drawImage(this.work,0,0,w,h);
    }

    roadReflection(ctx, detail, view, sample, groundY, reflectedY, braking) {
      const {pose,row,mirrored,w,position} = sample;
      const roadStart = wheelStart + 3*disk;
      const length = Math.max(2,(reflectedY-groundY)*1.56);
      const roughness = .92+.08*Math.sin(position*.61);
      const strength = braking ? .43 : view.city ? .29 : .15;
      ctx.save();
      if (mirrored) {ctx.translate(w,0);ctx.scale(-1,1);}
      ctx.globalCompositeOperation='screen';
      ctx.globalAlpha=view.night*strength*roughness;
      ctx.drawImage(detail,pose*96,roadStart+row*48,96,48,
        -w*.025,groundY-length*.23,w*1.05,length);
      ctx.restore();
    }

    surfaces(ctx, detail, view, sample) {
      const {model,row,pose,mirrored,w,h,x,position,steer} = sample;
      const g=this.ctx;
      const span=232, opticalShift=x*8+steer*140;
      const origin=wrap(position*2.1+opticalShift,512);
      const layer=(strip,alpha) => {
        if (alpha<.006) return;
        g.globalAlpha=alpha;
        g.drawImage(strip,origin,0,span,strip.height,0,-size.height*.035,size.width,size.height*.59);
      };
      ctx.save();
      if (mirrored) { ctx.translate(w,0);ctx.scale(-1,1); }
      g.clearRect(0,0,size.width,size.height);
      // Keep the surroundings in world coordinates while the mask changes side.
      g.save();
      if (mirrored) { g.translate(size.width,0);g.scale(-1,1); }
      if (view.desertMap) layer(view.desertMap,1);
      else if (view.city) layer(this.maps.city,1);
      else {
        layer(this.maps.warm,1);
        layer(this.maps.day,view.day);
        layer(this.maps.dark,view.night);
      }
      g.restore();
      g.globalAlpha=1;
      if (view.night>.06) this.lamps(position,x,mirrored,view,true);
      const glassLevel = (view.city ? .36 : .34)*(model==='huracan' ? .85 : 1);
      this.applyMask(ctx,detail,pose,row*2+1,w,h,glassLevel,'source-over');
      g.clearRect(0,0,size.width,size.height);
      const coast=1-view.night;
      if (coast>.025) {
        const side=mirrored?-1:1;
        const angle=position*.032+x*.09+steer*.8;
        const u=.5+side*(.30+.12*Math.sin(angle));
        const v=.26+.11*Math.cos(angle*.8);
        this.stamp(this.cream,u,v,.89,.32,side*.19,.70*coast);
        this.stamp(this.cream,u,v+.055,.65,.056,side*.12,.74*coast);
        this.stamp(this.sky,1-u,.46,.56,.25,-side*.15,.49*coast);
      }
      if (view.night>.035) this.lamps(position,x,mirrored,view,false);
      this.applyMask(ctx,detail,pose,row*2,w,h,model==='cullinan'?.90:.76,'screen');
      ctx.restore();
    }

    wheels(ctx, detail, view, sample) {
      const {model,row,mirrored,w,h,angle,speed,position,shade} = sample;
      if (w<45||angle<5.5||speed<.75||view.reduced) return;
      const limits=rims[model];
      const i=angle<=18?0:1, t=i===0?angle/18:(angle-18)/20;
      const a=limits[i], b=limits[i+1];
      const value=k=>a[k]+(b[k]-a[k])*t;
      const radius=[.338,.389,.345,.326,.302,.356,.353][row];
      const phase=wrap(-position/radius,Math.PI*2);
      const exposure=clamp((speed-4)/32,0,.86);
      const tile=(index,alpha) => {
        if (alpha<.015) return;
        ctx.globalAlpha=alpha;
        ctx.drawImage(detail,index%12*disk,wheelStart+Math.floor(index/12)*disk,disk,disk,-1,-1,2,2);
      };
      ctx.save();
      if (mirrored) {ctx.translate(w,0);ctx.scale(-1,1);}
      for (const k of [0,5]) {
        const rx=value(k+2)*w, ry=value(k+3)*h;
        if (rx<1.1||ry<3) continue;
        ctx.save();
        ctx.translate(value(k)*w,value(k+1)*h);
        ctx.transform(rx,0,value(k+4)*w,ry,0,0);
        // The integrated exposure is rotationally symmetric. Layer moving
        // spokes over it so speed changes don't turn a rim into a flashing disk.
        const base=row*4;
        if (shade<.985) tile(base+1,.96);
        if (shade>.015) tile(base+3,shade>=.985?.96:shade);
        ctx.rotate(phase);
        const sharp=(1-exposure)*.89;
        const nightOpacity=sharp*shade;
        if (shade<.985) tile(base,sharp*(1-shade)/(1-nightOpacity));
        if (shade>.015) tile(base+2,nightOpacity);
        ctx.restore();
      }
      ctx.restore();
    }
  };
})();

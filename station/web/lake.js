// Clermont Sky. One pixel here becomes a 2×2 square on the station master.
// All motion uses elapsed seconds so the lake keeps its pace at any frame rate.
const W = 99, H = 234, shore = 132;
const { sin, cos, PI, floor, min, max, abs } = Math;
const tau = 2*PI;
const clamp = n => max(0, min(1, n));
const wrap = (n, size) => n - size*floor(n/size);
const seed = n => wrap(sin(n*31.713 + 19.2)*8713.5, 1);
function ease(n) {
  const x = clamp(n);
  return x*x*(3-2*x);
}
function pulse(t, start, hold, end) {
  return ease((t-start)/(hold-start)) * ease((end-t)/(end-hold));
}

const ink = '#180e32', rose = '#fc498f', blush = '#ff97bc', cream = '#ffe6d2';
const skies = {
  day: ['#050823','#233584','#ef528b','#ffaf65'],
  night: ['#010312','#100e3a','#522479','#f35aa6'],
  haze: ['#080d26','#243266','#6b70a5','#f69eaa'],
  rain: ['#030516','#161742','#404384','#47b7c1']
};

export function createLake() {
  const screen = document.createElement('canvas');
  screen.width = W;
  screen.height = H;
  const g = screen.getContext('2d', {alpha:false});
  let greeting = -Infinity;

  function box(x,y,w,h,color) {
    g.fillStyle = color;
    g.fillRect(Math.round(x),Math.round(y),w,h);
  }
  function oval(x,y,w,h,color,angle=0) {
    g.beginPath();
    g.ellipse(x,y,w,h,angle,0,tau);
    g.fillStyle = color;
    g.fill();
  }
  const shapes = new Map();
  function shape(path,color,edge=null,weight=1) {
    if (!shapes.has(path)) shapes.set(path,new Path2D(path));
    const p = shapes.get(path);
    if (edge) {
      g.lineWidth = weight;
      g.strokeStyle = edge;
      g.stroke(p);
    }
    g.fillStyle = color;
    g.fill(p);
  }
  function stroke(path,color,width=1) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke(path);
  }
  function gradient(top,bottom,colors) {
    const grad = g.createLinearGradient(0,top,0,bottom);
    colors.forEach((c,i) => grad.addColorStop(i/(colors.length-1),c));
    return grad;
  }
  function star(x,y,r,color) {
    box(x-r,y,r*2+1,1,color);
    box(x,y-r,1,r*2+1,color);
  }

  function sky(scene,t,breeze,wet,flash) {
    const { day, key } = scene;
    const haze = key === 'overcast' || key === 'fog';
    const colors = wet ? skies.rain : haze ? skies.haze : day ? skies.day : skies.night;
    box(0,0,W,shore,gradient(0,shore,colors));
    if (!wet && !haze) {
      for (let i=0;i<(day?13:52);i++) {
        const x = seed(i)*W, y = seed(i+52)*91;
        const twinkle = sin(t*(1+i%3)+i*38);
        star(x,y,twinkle>.90 && i%4===0 ? 1 : 0,twinkle>.55?'#d9faff':'#686bad');
      }
      // A diagonal meteor with a fading tail, well above the bird.
      const trail = wrap(t+4,19);
      if (!day && trail<1.4) {
        for (let i=0;i<15;i++) {
          box(92-trail*95+i,6+trail*42-i*.44,1,1,i<3?'white':'#7a8dff');
        }
      }
      const x = 32, y = 37;
      const halo = g.createRadialGradient(x,y,9,x,y,41);
      halo.addColorStop(0,day?'#ff495f99':'#69dbff66');
      halo.addColorStop(1,'#4835fe00');
      box(0,0,W,88,halo);
      if (day) {
        const disc = gradient(16,58,['#fffaca','#ffb735','#ff4685']);
        for (let j=-20;j<=20;j++) {
          const half = Math.round(Math.sqrt(420-j*j));
          if (j<0 || j%5>0 && (j<10 || j%5>1)) box(x-half,y+j,2*half,1,disc);
        }
      } else {
        // Trace the bright crescent, leaving the sky visible inside.
        g.beginPath();
        g.arc(x,y,16,-PI*.58,PI*.17,true);
        g.bezierCurveTo(28,44,23,28,28,21.5);
        g.fillStyle = gradient(21,54,['#fffbd9','#75ecff']);
        g.fill();
        star(41,29,2,'#ffcf93');
        star(49,22,1,'#ffecbe');
      }
    }
    if (key !== 'clear') {
      for (let i=0;i<(key==='partly'?3:7);i++) {
        const x = wrap(i*61+t*(1.6+i*.45+breeze),171)-36;
        const y = [16,61,50,30,45,12,56][i];
        const size = key==='partly' ? .74 : 1.15;
        g.save();
        g.translate(floor(x),y);
        g.scale(size,size);
        shape('M-30 0 Q-25 -4 -18 -3 Q-15 -10 -8 -8 Q1 -23 11 -8 Q18 -10 20 -5 Q29 -6 34 0Z',
          wet?'#252452':day?'#ad71a7':'#41347d');
        box(-29,0,63,1,wet?'#565899':day?'#ffd7ac':'#8872cd');
        box(-15,3,23,1,wet?'#474780':'#9868c9');
        g.restore();
      }
    }
    if (flash) {
      shape('M84 5 L64 25 L75 23 L56 47 L88 17 L78 19 L94 5Z','#fffada','#926dff',3);
    }
    // Distant shore, pin lights and a palmetto leaning in from the bank.
    for (let x=0;x<W;x++) {
      const h = floor(5 + 2*sin(x*.17) + 2*sin(x*.41) + seed(x)*4);
      box(x,shore-h,1,h,'#332055');
      box(x,shore-floor(h*.5),1,floor(h*.5),'#100e33');
      if (x%8===2) box(x,shore-2,1,1,'#ffbe97');
    }
    g.save();
    g.translate(13,91);
    shape('M-14 41 Q-2 13 0 0 Q-1 19 -9 41Z','#100d32');
    for (let i=0;i<7;i++) {
      g.save();
      g.rotate((i-3)*.67+.14+breeze*.06+.07*sin(t*1.8+i));
      g.scale(.72+seed(i)*.34,1);
      shape('M0 1 Q-6 -16 8 -21 Q3 -16 4 -11 L2 -14 L3 -8 L1 -10 L2 -4 L0 -7Z','#160f3a');
      g.restore();
    }
    g.restore();
    if (key==='fog' || breeze>1) {
      for (let i=0;i<14;i++) {
        const x = wrap(i*47+t*(key==='fog'?4:23),145)-44;
        box(x,32+i*7,20+i,1,key==='fog'?'#c9faff88':'#a5eaff80');
      }
    }
  }

  function lake(scene,t,breeze) {
    box(0,shore,W,H-shore,gradient(shore,H,['#283b7b','#0d3656','#030f2e','#030617']));
    const shine = scene.day ? '#ff9c97':'#80efff';
    for (let i=0;i<170;i++) {
      const z = seed(i+220);
      const x = wrap(seed(i)*119 + (2+z*3)*sin(t*(.65+breeze*.4)+i),119)-10;
      const y = shore+1+floor(z*z*91);
      const w = 1+floor(seed(i+1)*8);
      const lit = abs(x-28)<(5+z*9) && sin(i+t*2)>.05;
      box(x,y,w,1,lit ? shine : ['#11768f','#185584','#5d4d9f','#143460'][i%4]);
    }
    for (let i=0;i<10;i++) {
      box(i*8+2,shore+3+sin(i+t*2),1,2,'#e68cb4');
    }
  }

  function ring(x,y,age,color) {
    const r = 2+age*13;
    g.globalAlpha = clamp(1-age);
    g.beginPath();
    g.ellipse(x,y,r,1+r*.16,0,.15,PI*1.93);
    g.strokeStyle = color; g.lineWidth = 1; g.stroke();
    g.globalAlpha = 1;
  }

  // Local origin is the pinch in the folded wing. The shaft, crook and
  // canopy pivot together, so a head turn never pulls the grip loose.
  function umbrella(t,breeze) {
    g.save();
    g.rotate(.045+.025*sin(t*2)+.02*breeze);
    const shaft = new Path2D('M0 -91 V5 Q0 12 6 10 Q9 9 8 6');
    stroke(shaft,ink,4);
    stroke(shaft,'#ffbc50',2);
    stroke(new Path2D('M0 -87 V-9'),cream,1);
    g.translate(0,-63);
    // Each gore meets its neighbours at the ferrule and scalloped rim.
    shape('M-40 0 Q-36 -22 0 -24 Q36 -22 40 0 Q30 -6 20 0 Q10 -6 0 0 Q-10 -6 -20 0 Q-30 -6 -40 0Z',
      '#ff892f',ink,2);
    shape('M-40 0 Q-36 -22 0 -24 Q-18 -20 -20 0 Q-30 -6 -40 0Z','#ffdd52');
    shape('M0 -24 Q18 -20 20 0 Q10 -6 0 0Z','#fff27d');
    stroke(new Path2D('M-34 -10 Q-25 -22 0 -23 Q23 -22 32 -12'),'#ffe9a4');
    oval(0,-26,1.5,2,'#ffc74d');
    for (const side of [-1,1]) {
      const drip = wrap(t*1.5+side*.28,1);
      oval(side*40,1+drip*drip*18,.9,1+drip,'#83e9ff');
    }
    g.restore();
  }

  function wing(t,ruffle,wet,breeze) {
    g.save();
    g.translate(-2,0);
    // The lower feathers sit behind the handle. The coverts fold over it.
    shape('M13 0 Q8 15 -26 10 L-33 6 L-22 4Z','#301447');
    shape('M11 -4 Q9 14 -26 7 L-32 2 L-20 1Z','#9b255e');
    if (wet) umbrella(t,breeze);
    g.rotate(.045*sin(t*2)+ruffle*.39);
    shape('M12 -5 Q5 10 -24 4 L-30 -1 Q-22 -1 -16 -6 Q-4 -15 12 -5Z','#ee3678');
    shape('M12 -6 Q10 3 -12 3 L-8 0 Q-18 3 -26 -2 Q-21 -2 -15 -7 Q-3 -16 12 -6Z','#ff709b');
    shape('M9 -6 Q2 -4 -9 -6 L-17 -4 Q-4 -16 9 -6Z','#ffb2b9');
    shape('M4 -4 Q-2 -1 -8 -2 Q-3 -4 4 -4Z','#ffccbf');
    g.restore();
  }

  // Bird coordinates are local to the breast. The feet stay anchored during
  // breathing. The two joints of the raised leg travel through a slow step.
  function bird(t,scene,breeze,wet,flash,hello) {
    const storm = scene.key==='storm';
    const step = wrap(t+3,15);
    const lifted = storm ? 0 : 1-ease((step-8)/1.5)+ease((step-11.5)/1.5);
    const turn = pulse(step,1,2,4);
    const nod = min(1, pulse(step,8,10.4,12)*.7 + hello);
    const ruffle = min(1,pulse(step,4.5,5,6.2)+hello*.8);
    const x = 42+sin(t*.85)*.9 + breeze*1.3;
    const y = 115+sin(t*1.85)*1.2+(storm?6:0)+2*nod;
    const foot = 183;
    const knee = 158+lifted*3;
    const ankle = foot-lifted*35;
    const footX = 27+lifted*22;
    const leg = new Path2D();
    leg.moveTo(x-6,y+7);
    leg.lineTo(33,knee);
    leg.lineTo(footX,ankle);
    leg.lineTo(footX+6,ankle+1);
    leg.moveTo(x+4,y+8);
    leg.lineTo(44,156);
    leg.lineTo(43,foot);
    leg.lineTo(49,foot+1);
    g.lineJoin = g.lineCap = 'round';
    stroke(leg,ink,4);
    stroke(leg,'#ff7787',2);
    oval(33,knee,1.9,2,'#ff8290');
    oval(44,156,1.9,2,'#ff8290');
    ring(43,foot,wrap(t,2)/2,'#5efcff');
    if (!storm && step>=9.5 && step<11.5) ring(27,foot,(step-9.5)/2,'#ffc0d3');

    g.save();
    g.translate(x,y);
    // S-shaped neck with a moving endpoint and contrasting rim on the bend.
    const hx = 19+sin(t*.87)*1.5 + nod*5 - turn*4;
    const hy = -43+nod*6 - turn*3 + (storm?9:0)+ (flash?2:0);
    const neck = new Path2D();
    neck.moveTo(13,0);
    neck.bezierCurveTo(48,-20,-14,hy+13,hx,hy);
    stroke(neck,ink,11);
    stroke(neck,rose,8);
    g.save();
    g.translate(-1.5,-1);
    stroke(neck,blush,4);
    g.restore();
    shape('M-28 -1 Q-8 -18 9 -11 Q20 -8 20 0 C21 20 -11 20 -28 -1Z',rose,ink,2);
    shape('M-26 -2 Q-11 -15 9 -11 Q18 -8 19 -3 Q15 14 -8 8Z',blush);
    shape('M10 11 Q16 8 17 3 Q19 8 10 11Z','#ffc1c9');
    wing(t,ruffle,wet,breeze);

    g.translate(hx,hy);
    g.rotate(.08*sin(t*1.2) - turn*.4 + nod*.32);
    // Cheek, salt-white bill, ink-dipped hook and a two-frame blink.
    oval(0,0,10.7,10.2,ink);
    oval(0,0,9.5,9,rose);
    oval(-.6,-1.4,8.7,7.2,blush);
    shape('M-7 -5 Q-2 -11 5 -6 Q-2 -8 -7 -5Z',cream);
    shape('M5 -2 Q22 -2 16 14 Q11 11 11 7 L4 4Z',ink,ink,2);
    shape('M5 -3 Q16 -2 17 5 L11 7 L4 4Z',cream);
    shape('M5 1 L14 5 L11 7 L4 4Z','#ff9867');
    const blink = wrap(t+.1,5.3)<.20 || flash;
    if (blink) stroke(new Path2D('M-1 -1 Q1 -3 4 -1'),ink,1.5);
    else {
      oval(2,-2,2.5,2.7,ink);
      box(2,-3,1,1,'white');
    }
    oval(-2,2.5,2.6,1.25,'#ff4185');
    g.restore();
  }

  function weather(scene,t,breeze) {
    const count = floor(65*scene.intensity);
    for (let i=0;i<count;i++) {
      const age = wrap(t*(.72+seed(i)*.43)+seed(i+29),1);
      const x = wrap(seed(i+17)*W + age*(12+13*breeze),W);
      const y = age*(150+seed(i+57)*70);
      if (age>.96) box(x-2,y,5,1,'#80ddff');
      else {
        const drop = new Path2D();
        drop.moveTo(x,y);
        drop.lineTo(x+1+breeze,y+6);
        stroke(drop,i%3===0?'#6c92dc':'#46659d');
      }
    }
  }

  // A minnow breaks the surface just as the bird leans forward to look.
  function minnow(t) {
    const jump = wrap(t+3,15)-9.3;
    if (jump<0 || jump>2.4) return;
    const arc = jump/1.1;
    const x = 89-26*arc;
    const y = 175-72*arc*(1-arc);
    if (jump<1) ring(89,175,jump,'#93fff9');
    if (arc<1) {
      g.save();
      g.translate(x,y);
      g.rotate(Math.atan(2.77*(1-2*arc)));
      shape('M-5 0 Q-2 -5 3 -1 L6 -3 L6 3 L3 1 Q-2 5 -5 0Z','#62e8d7',ink,1.2);
      box(-2,-1,1,1,ink);
      g.restore();
    } else {
      const age = jump-1.1;
      ring(63,175,age,'#88e6ff');
      if (age<.6) {
        for (let i=-2;i<=2;i++) {
          box(63+i*age*9,175-80*age*(.6-age)*(1+seed(i)),1,2,'#a0f9ff');
        }
      }
    }
  }

  function foreground(t,breeze,day) {
    for (const side of [-1,1]) {
      g.save();
      g.translate(side===1 ? 0 : W,H);
      g.scale(side,1);
      for (let i=0;i<10;i++) {
        const x = seed(i+3)*21;
        const h = (43-x)*(seed(i+22)*.6+.35);
        const sway = sin(t*1.5+i)*(.9+breeze);
        const reed = new Path2D();
        reed.moveTo(x,0);
        reed.quadraticCurveTo(x,-h*.7,x+side*sway+i-4,-h);
        stroke(reed,i%3?'#0e505d':'#176e76',1.4);
      }
      g.restore();
    }
    if (!day) {
      for (let i=0;i<6;i++) {
        const x = 11+seed(i+7)*75+sin(i+t)*5;
        const y = 165+seed(i)*43+cos(i*3+t*.75)*5;
        if (sin(t*2+i*8)>.45) star(x,y,0,'#ffef8e');
      }
    }
  }

  function frame(scene,t) {
    const age = t-greeting;
    const hello = pulse(age,0,.32,1.1);
    const breeze = clamp(scene.wind/24)*1.6;
    const wet = scene.key==='rain' || scene.key==='storm';
    const flash = scene.key==='storm' && wrap(t+6,9)<.32;
    sky(scene,t,breeze,wet,flash);
    lake(scene,t,breeze);
    if (wet) weather(scene,t,breeze);
    else minnow(t);
    bird(t,scene,breeze,wet,flash,hello);
    // Short broken reflections of the legs and belly under the surface.
    g.globalAlpha = .6;
    for (let i=2;i<50;i+=2) {
      const offset = Math.round((1+i/10)*sin(t*3+i*1.6));
      g.drawImage(screen,14,183-floor(i*1.48),60,1,14+offset,183+i,60,1);
    }
    g.globalAlpha = 1;
    foreground(t,breeze,scene.day);
    if (age>=0 && age<2) {
      g.save();
      g.globalAlpha = clamp(3-1.5*age);
      g.translate(83+sin(age*5)*3,(wet?127:72)-25*age);
      const scale = .5+.5*ease(age*3);
      g.scale(scale,scale);
      shape('M0 5 L-5 0 V-4 H-1 V-2 H1 V-4 H5 V0Z','#ff518e',cream,1.5);
      g.restore();
    }
    // A fine dark raster binds the pixels to their surrounding terminal cells.
    for (let y=1;y<H;y+=2) box(0,y,W,1,'#03001928');
    return screen;
  }
  return { frame, greet() { greeting = performance.now()/1000; } };
}

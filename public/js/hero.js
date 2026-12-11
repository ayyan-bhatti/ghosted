// A dithered ghost drifts after your cursor. Letters it passes through fall apart.
const canvas = document.getElementById('ghost'), hero = document.getElementById('hero');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FACES = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5'];

// Split the headline into letters, and warm the fonts up so swapping never flashes.
const letters = [];
for (const ln of document.querySelectorAll('.hero h1 .ln')) {
  ln.replaceChildren(...[...ln.textContent].map((ch) => {
    const s = document.createElement('span');
    s.textContent = ch;
    letters.push({ el: s, face: 0 });
    return s;
  }));
}
FACES.forEach((f) => document.fonts.load(`40px ${f}`, 'Is anybody there?').catch(() => {}));

const FRAG = `
precision highp float;
uniform vec2 res, pos, vel; uniform float t, scale;
float bayer2(vec2 a){ a=floor(a); return fract(a.x/2.+a.y*a.y*.75); }
float bayer4(vec2 a){ return bayer2(.5*a)*.25+bayer2(a); }
float bayer8(vec2 a){ return bayer4(.5*a)*.25+bayer2(a); }
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
float fbm(vec2 p){ return noise(p)*.55+noise(p*2.1+7.)*.3+noise(p*4.3+3.)*.15; }
void main(){
  vec2 px=gl_FragCoord.xy, p=(px-pos)/scale;
  // Cloth lags behind the head
  float down=max(0.,.3-p.y);
  p.x+=vel.x*down*down*.55+sin(p.y*5.+t*1.7)*.035*down;
  p.y+=vel.y*down*.1;
  float head=length(vec2(p.x,p.y-.18)*vec2(1.,.94))-.43;
  float hem=-.82+.07*sin(p.x*11.+t*2.2)+.05*sin(p.x*5.-t*1.3);
  float w=.43+.1*smoothstep(.2,-.8,p.y);
  float body=max(max(abs(p.x)-w,p.y-.18),hem-p.y);
  float d=min(head,body);
  float solid=smoothstep(.02,-.04,d);
  float folds=.5+.5*sin(p.x*13.+sin(p.y*3.+t)*1.2);
  float shade=mix(.96,.42,smoothstep(.1,-.85,p.y))-folds*.22*smoothstep(.1,-.5,p.y);
  shade-=smoothstep(-.2,0.,d)*.28;
  float glow=.15*exp(-max(d,0.)*3.6);
  float mist=smoothstep(.42,.85,fbm(px/res.y*3.+vec2(t*.04,-t*.03)))*.1*(1.-px.y/res.y);
  float v=max(solid*shade,(1.-solid)*(glow+mist));
  vec2 look=vel*.05;
  float blink=step(.04,fract(t*.19));
  float e1=length((p-vec2(-.15,.2)-look)*vec2(1.,mix(5.,.72,blink)))-.07;
  float e2=length((p-vec2(.15,.2)-look)*vec2(1.,mix(5.,.72,blink)))-.07;
  float mouth=length((p-vec2(0.,-.04)-look)*vec2(1.,.75))-.045;
  if(min(min(e1,e2),mouth)<0.) v=0.;
  float on=step(bayer8(px)+.01,v);
  gl_FragColor=vec4(vec3(1.)*on,on);
}`;

const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false });
let prog, U = {};
if (gl) {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }'));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  for (const k of ['res', 'pos', 'vel', 't', 'scale']) U[k] = gl.getUniformLocation(prog, k);
}

const PIXEL = 3; // CSS pixels per dither dot
let W = 1, H = 1, size = 1;
function resize() {
  W = hero.clientWidth; H = hero.clientHeight;
  size = Math.min(H * .4, W * .42);
  canvas.width = Math.ceil(W / PIXEL); canvas.height = Math.ceil(H / PIXEL);
  gl?.viewport(0, 0, canvas.width, canvas.height);
  measure();
}
function measure() {
  const o = hero.getBoundingClientRect();
  for (const l of letters) { const r = l.el.getBoundingClientRect(); l.x = r.left + r.width / 2 - o.left; l.y = r.top + r.height / 2 - o.top; }
}
const ghost = { x: innerWidth * .66, y: innerHeight * .47, vx: 0, vy: 0 };
let target = null;
hero.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; const o = hero.getBoundingClientRect(); target = { x: e.clientX - o.left, y: e.clientY - o.top }; });
hero.addEventListener('pointerdown', (e) => { const o = hero.getBoundingClientRect(); target = { x: e.clientX - o.left, y: e.clientY - o.top }; });
document.documentElement.addEventListener('pointerleave', () => { target = null; });

let visible = true;
new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !still) requestAnimationFrame(frame); }).observe(hero);
addEventListener('resize', () => { resize(); if (still) draw(0); });
document.fonts.ready.then(measure);

function decay() {
  for (const l of letters) {
    const d = Math.hypot((l.x - ghost.x) / size, (l.y - ghost.y - size * .15) / size / 1.2);
    const f = Math.max(0, Math.min(5, Math.round((1.25 - d) * 6)));
    if (f !== l.face) { l.face = f; l.el.style.fontFamily = FACES[f]; }
  }
}
function draw(t) {
  if (!gl) return;
  gl.uniform2f(U.res, canvas.width, canvas.height);
  gl.uniform2f(U.pos, ghost.x / PIXEL, canvas.height - ghost.y / PIXEL);
  const c = (v) => Math.max(-1.4, Math.min(1.4, v / 9));
  gl.uniform2f(U.vel, c(ghost.vx), c(-ghost.vy));
  gl.uniform1f(U.t, t);
  gl.uniform1f(U.scale, size / PIXEL);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
let last = 0;
function frame(now) {
  if (!visible || now === last) return;
  last = now;
  const t = now / 1000;
  // Left alone, it wanders.
  const to = target || { x: W * (.64 + .2 * Math.sin(t * .31)), y: H * (.46 + .08 * Math.sin(t * .7)) };
  const vx = (to.x - ghost.x) * .035, vy = (to.y - ghost.y) * .035;
  ghost.vx += (vx - ghost.vx) * .2; ghost.vy += (vy - ghost.vy) * .2;
  ghost.x += ghost.vx; ghost.y += ghost.vy + Math.sin(t * 1.6) * .25;
  decay();
  draw(t);
  requestAnimationFrame(frame);
}
resize();
ghost.x = W * .68; ghost.y = H * .45;
if (still) { decay(); draw(1); }

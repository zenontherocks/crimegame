import { generateCity } from './world/citygen';
import { CityRenderer } from './render/cityRender';
import { Camera } from './core/camera';

const canvas = document.getElementById('world') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const q = new URLSearchParams(location.search);
const city = generateCity(q.get('seed') ?? 'port-calder-1');
const r = new CityRenderer(city);
const cam = new Camera();
const dpr = Math.min(2, window.devicePixelRatio || 1);
function resize() {
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  canvas.style.width = innerWidth + 'px'; canvas.style.height = innerHeight + 'px';
  cam.resize(innerWidth, innerHeight, dpr);
}
resize();
cam.viewH = cam.viewTarget = Number(q.get('view') ?? 620);
cam.zoom = cam.h / cam.viewH;
cam.snap(Number(q.get('x') ?? 1000), Number(q.get('y') ?? 2400));
function frame() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  cam.apply(ctx);
  r.drawOutside(ctx, cam);
  r.draw(ctx, cam, 64);
  (window as any).__ready = true;
}
frame();
(window as any).__city = city;

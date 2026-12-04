// Vector sprites for people and cars (top-down). All art is drawn at runtime.
import type { Character } from '../entities/character';
import type { Vehicle } from '../entities/vehicle';
import { shadeHex } from '../entities/character';
import { DATA } from '../data';

export function drawCharacter(g: CanvasRenderingContext2D, c: Character, time: number) {
  const { x, y } = c;
  g.save();
  g.translate(x, y);
  // shadow
  g.fillStyle = 'rgba(0,0,0,0.32)';
  g.beginPath(); g.ellipse(2, 3, 8.5, 6.5, 0, 0, Math.PI * 2); g.fill();
  if (c.isDown) {
    g.rotate(c.facing);
    g.fillStyle = shadeHex(c.look.bottom, -0.1);
    g.fillRect(-12, -4, 9, 8);
    g.fillStyle = shadeHex(c.look.top, -0.15);
    g.beginPath(); g.ellipse(0, 0, 8, 6.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = c.look.skin;
    g.beginPath(); g.arc(9, 0, 4.2, 0, Math.PI * 2); g.fill();
    g.rotate(-c.facing);
    // spinning stars
    if (c.down < 900) {
      g.fillStyle = '#ffe36a';
      for (let k = 0; k < 3; k++) {
        const a = time * 4 + (k * Math.PI * 2) / 3;
        star(g, Math.cos(a) * 9, -10 + Math.sin(a) * 3.5, 2.6);
      }
    }
    g.restore();
    return;
  }
  // ring at the feet
  if (c.ring) {
    g.strokeStyle = c.ring; g.lineWidth = 1.8;
    g.beginPath(); g.arc(0, 0, c.r + 4.5, 0, Math.PI * 2); g.stroke();
    if (c.kind === 'player') {
      g.fillStyle = c.ring;
      const a = c.facing;
      g.beginPath();
      g.moveTo(Math.cos(a) * (c.r + 9), Math.sin(a) * (c.r + 9));
      g.lineTo(Math.cos(a + 0.35) * (c.r + 4), Math.sin(a + 0.35) * (c.r + 4));
      g.lineTo(Math.cos(a - 0.35) * (c.r + 4), Math.sin(a - 0.35) * (c.r + 4));
      g.closePath(); g.fill();
    }
  }
  g.rotate(c.facing);
  const moving = c.speed > 8;
  const step = moving ? Math.sin(c.anim * 11) * 3.2 : 0;
  // legs
  g.fillStyle = c.look.bottom;
  g.beginPath(); g.ellipse(step, -3, 3.4, 2.4, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(-step, 3, 3.4, 2.4, 0, 0, Math.PI * 2); g.fill();
  // body
  const top = c.flash > 0 ? '#ffffff' : c.look.top;
  g.fillStyle = top;
  g.beginPath(); g.ellipse(0, 0, 5, 7.6, 0, 0, Math.PI * 2); g.fill();
  if (c.look.vest) { g.fillStyle = '#11161e'; g.beginPath(); g.ellipse(0.5, 0, 3.6, 5.6, 0, 0, Math.PI * 2); g.fill(); }
  if (c.look.apron) { g.fillStyle = '#eeeeee'; g.fillRect(0.5, -3.5, 4, 7); }
  // arms
  const reach = c.attackT > 0 ? Math.sin((1 - c.attackT / 0.25) * Math.PI) * 6 : 0;
  g.fillStyle = shadeHex(c.look.top, -0.2);
  g.beginPath(); g.arc(1.5 + reach, 6.2, 2.4, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(1.5, -6.2, 2.4, 0, Math.PI * 2); g.fill();
  g.fillStyle = c.look.skin;
  g.beginPath(); g.arc(3.3 + reach, 6.4, 1.6, 0, Math.PI * 2); g.fill();
  // weapon in the right hand
  const w = DATA.weapon[c.weapon];
  if (w && c.weapon !== 'fists') {
    if (w.type === 'ranged') {
      g.fillStyle = '#16181c';
      const len = c.weapon === 'pistol' ? 7 : 11;
      g.fillRect(3 + reach - c.recoil * 2, 5.4, len, c.weapon === 'pistol' ? 2.2 : 2.8);
    } else if (c.weapon === 'bat' || c.weapon === 'crowbar') {
      const swing = c.attackT > 0 ? (c.attackT / 0.25) * 1.8 - 0.9 : 0.5;
      g.save(); g.translate(3 + reach, 6.2); g.rotate(-swing);
      g.fillStyle = c.weapon === 'bat' ? '#b48a52' : '#7a828c';
      g.fillRect(0, -1.2, 14, c.weapon === 'bat' ? 3 : 2);
      g.restore();
    } else if (c.weapon === 'brass_knuckles') {
      g.fillStyle = '#c9a54a'; g.fillRect(3 + reach, 5, 2.4, 3);
    }
  } else if (c.weapon === 'baton' || c.weapon === 'taser') {
    g.fillStyle = c.weapon === 'taser' ? '#e8d24a' : '#111';
    g.fillRect(3 + reach, 5.4, c.weapon === 'taser' ? 5 : 10, 2);
  }
  // head
  g.fillStyle = c.flash > 0 ? '#fff' : c.look.skin;
  g.beginPath(); g.arc(0.6, 0, 4.3, 0, Math.PI * 2); g.fill();
  drawHat(g, c);
  g.restore();
}

function drawHat(g: CanvasRenderingContext2D, c: Character) {
  const L = c.look;
  switch (L.hat) {
    case 'none':
      g.fillStyle = L.hair;
      g.beginPath(); g.arc(0, 0, 4.3, Math.PI * 0.55, Math.PI * 1.45); g.lineTo(0.6, 0); g.fill();
      g.beginPath(); g.arc(-0.6, 0, 3.6, 0, Math.PI * 2); g.fill();
      break;
    case 'cap':
    case 'police':
      g.fillStyle = L.hatColor;
      g.beginPath(); g.arc(0, 0, 4.4, 0, Math.PI * 2); g.fill();
      g.fillStyle = shadeHex(L.hatColor, -0.3);
      g.beginPath(); g.ellipse(4, 0, 2.6, 3.8, 0, -Math.PI / 2, Math.PI / 2); g.fill();
      if (L.hat === 'police') { g.fillStyle = '#e8d38a'; g.beginPath(); g.arc(1.8, 0, 1, 0, Math.PI * 2); g.fill(); }
      break;
    case 'beanie':
      g.fillStyle = L.hatColor;
      g.beginPath(); g.arc(0.2, 0, 4.6, 0, Math.PI * 2); g.fill();
      g.fillStyle = shadeHex(L.hatColor, 0.25);
      g.beginPath(); g.arc(-0.6, 0, 1.4, 0, Math.PI * 2); g.fill();
      break;
    case 'fedora':
      g.fillStyle = shadeHex(L.hatColor, -0.35);
      g.beginPath(); g.arc(0.3, 0, 6.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = shadeHex(L.hatColor, -0.1);
      g.beginPath(); g.arc(0.3, 0, 3.9, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#111'; g.lineWidth = 0.9; g.stroke();
      break;
    case 'bandana':
      g.fillStyle = L.hair;
      g.beginPath(); g.arc(-0.4, 0, 3.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = L.hatColor;
      g.beginPath(); g.arc(0.4, 0, 4.4, Math.PI * 0.6, Math.PI * 1.4, true); g.lineTo(0.4, 0); g.fill();
      g.beginPath(); g.moveTo(-3.8, 0); g.lineTo(-7, -1.8); g.lineTo(-6.6, 1.6); g.closePath(); g.fill();
      break;
    case 'helmet':
      g.fillStyle = L.hatColor;
      g.beginPath(); g.arc(0.3, 0, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(140,170,200,0.5)'; g.fillRect(3, -2.6, 1.6, 5.2);
      break;
  }
}

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.roundRect(x, y, w, h, r);
}

export function drawVehicle(g: CanvasRenderingContext2D, v: Vehicle, time: number, reducedFlashing = false) {
  const L = v.def.length, W = v.def.width, shape = v.def.shape;
  const dmg = 1 - v.hp / v.def.hp;
  let body = v.wrecked ? '#2b2a29' : v.color;
  if (!v.wrecked && dmg > 0.35) body = shadeHex(body, -dmg * 0.45);
  g.save();
  g.translate(v.x, v.y);
  g.rotate(v.angle);
  // shadow
  g.fillStyle = 'rgba(0,0,0,0.38)';
  rr(g, -L / 2 + 2.5, -W / 2 + 3.5, L, W, 5); g.fill();
  // tyres peek out
  g.fillStyle = '#121212';
  for (const sx of [L * 0.3, -L * 0.3]) for (const sy of [-W / 2 + 1, W / 2 - 4]) g.fillRect(sx - 4, sy, 8, 3);
  // body
  g.fillStyle = body;
  rr(g, -L / 2, -W / 2, L, W, shape === 'van' || shape === 'armored' ? 3.5 : 5.5); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1; g.stroke();
  const glass = v.wrecked ? '#1a1a1a' : '#1d2836';
  const roof = v.wrecked ? '#242322' : shadeHex(body, 0.12);
  const front = L / 2;
  switch (shape) {
    case 'van':
    case 'armored': {
      const cab = L * 0.24;
      g.fillStyle = glass; g.fillRect(front - cab - 1, -W / 2 + 2.5, 5, W - 5);
      g.fillStyle = shape === 'armored' ? '#7c8288' : roof;
      g.fillRect(-L / 2 + 2, -W / 2 + 2, L - cab - 5, W - 4);
      if (shape === 'armored') {
        g.fillStyle = '#4b5056';
        for (let k = -L / 2 + 6; k < front - cab - 4; k += 7) { g.fillRect(k, -W / 2 + 3.5, 1.6, 1.6); g.fillRect(k, W / 2 - 5, 1.6, 1.6); }
        g.fillStyle = '#d4b03a'; g.fillRect(-6, -2, 12, 4);
      } else {
        g.strokeStyle = 'rgba(0,0,0,0.2)'; g.beginPath();
        for (let k = -L / 2 + 6; k < front - cab - 4; k += 6) { g.moveTo(k, -W / 2 + 3); g.lineTo(k, W / 2 - 3); }
        g.stroke();
      }
      break;
    }
    case 'pickup': {
      g.fillStyle = glass; g.fillRect(front - L * 0.36, -W / 2 + 2.5, 5, W - 5);
      g.fillStyle = roof; g.fillRect(front - L * 0.36 - 9, -W / 2 + 2.5, 9, W - 5);
      g.fillStyle = glass; g.fillRect(front - L * 0.36 - 11, -W / 2 + 3, 2, W - 6);
      g.fillStyle = shadeHex(body, -0.35); g.fillRect(-L / 2 + 2, -W / 2 + 2.5, L * 0.42, W - 5);
      g.strokeStyle = 'rgba(0,0,0,0.3)'; g.beginPath();
      for (let k = -W / 2 + 5; k < W / 2 - 3; k += 3.5) { g.moveTo(-L / 2 + 3, k); g.lineTo(-L / 2 + L * 0.42, k); }
      g.stroke();
      break;
    }
    default: {
      // sedan-like: windshield, roof, rear window
      const cabF = shape === 'hatch' ? L * 0.18 : shape === 'sports' ? L * 0.08 : L * 0.14;
      const cabLen = shape === 'hatch' ? L * 0.55 : shape === 'sports' ? L * 0.36 : L * 0.42;
      g.fillStyle = glass;
      rr(g, cabF - 6, -W / 2 + 2.5, 7, W - 5, 2); g.fill();
      g.fillStyle = roof;
      g.fillRect(cabF - cabLen + 4, -W / 2 + 3, cabLen - 9, W - 6);
      g.fillStyle = glass;
      g.fillRect(cabF - cabLen + 1, -W / 2 + 3, 4, W - 6);
      if (shape === 'muscle') { g.fillStyle = 'rgba(245,245,245,0.85)'; g.fillRect(-L / 2, -2.8, L, 1.8); g.fillRect(-L / 2, 1, L, 1.8); }
      if (shape === 'sports') { g.fillStyle = shadeHex(body, -0.4); g.fillRect(-L / 2 + 1, -W / 2 + 2, 3, W - 4); }
      if (shape === 'taxi') {
        g.fillStyle = '#f7f2e0'; g.fillRect(cabF - cabLen / 2 - 3, -3, 5, 6);
        g.fillStyle = '#222'; for (let k = -L / 2 + 2; k < L / 2 - 2; k += 4) g.fillRect(k, W / 2 - 2.5, 2, 1.4);
      }
      if (shape === 'police') {
        g.fillStyle = '#f4f4f4';
        g.fillRect(cabF - 6, -W / 2, 6, W); g.fillRect(-L / 2 + 2, -W / 2, 7, W);
        const on = v.siren && !reducedFlashing ? Math.floor(time * 6) % 2 : -1;
        const slow = v.siren && reducedFlashing ? Math.floor(time * 1.5) % 2 : -1;
        const phase = on >= 0 ? on : slow;
        g.fillStyle = phase === 0 ? '#ff3b3b' : '#7a1f1f'; g.fillRect(cabF - cabLen / 2 - 2, -W / 2 + 3, 4, W / 2 - 3);
        g.fillStyle = phase === 1 ? '#3b8bff' : '#1f3a7a'; g.fillRect(cabF - cabLen / 2 - 2, 0, 4, W / 2 - 3);
      }
      break;
    }
  }
  // lights
  g.fillStyle = v.wrecked ? '#333' : '#fff6cc';
  g.fillRect(front - 2.2, -W / 2 + 2, 2.2, 3.4); g.fillRect(front - 2.2, W / 2 - 5.4, 2.2, 3.4);
  g.fillStyle = v.braking ? '#ff3030' : '#8a1a1a';
  g.fillRect(-L / 2, -W / 2 + 2, 1.8, 3.4); g.fillRect(-L / 2, W / 2 - 5.4, 1.8, 3.4);
  // damage scuffs
  if (dmg > 0.2 && !v.wrecked) {
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1;
    g.beginPath();
    g.moveTo(front - 4, -W / 2 + 1); g.lineTo(front - 9, -W / 2 + 4);
    if (dmg > 0.5) { g.moveTo(-L / 2 + 5, W / 2 - 1); g.lineTo(-L / 2 + 11, W / 2 - 5); }
    g.stroke();
  }
  g.restore();
}

/*!
Copyright (c) 2026 Hyperlayer
SPDX-License-Identifier: MulanPSL-1.0
Gucia Library is licensed under the Mulan PSL v1.
You can use this software according to the terms and conditions of the Mulan PSL v1.
You may obtain a copy of Mulan PSL v1 at:
    http://license.coscl.org.cn/MulanPSL
THIS SOFTWARE IS PROVIDED ON AN "AS IS" BASIS, WITHOUT WARRANTIES OF ANY KIND, EITHER EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO NON-INFRINGEMENT, MERCHANTABILITY OR FIT FOR A PARTICULAR PURPOSE.
See the Mulan PSL v1 for more details.
*/


(() => {
  'use strict';

   
  const CAUSTIC_FRAMES = 24;
  const CAUSTIC_SIZE = 96;
  let causticSprites = null;

  function ensureCausticSprites() {
    if (causticSprites) return causticSprites;
    causticSprites = [];
    const half = CAUSTIC_SIZE * 0.5;

    for (let f = 0; f < CAUSTIC_FRAMES; f++) {
      const c = document.createElement('canvas');
      c.width = CAUSTIC_SIZE;
      c.height = CAUSTIC_SIZE;
      const g = c.getContext('2d');
      const img = g.createImageData(CAUSTIC_SIZE, CAUSTIC_SIZE);
      const d = img.data;
      const ph = (f / CAUSTIC_FRAMES) * Math.PI * 2;

      for (let py = 0; py < CAUSTIC_SIZE; py++) {
        const ny = (py + 0.5 - half) / half;
        const ny2 = ny * ny;
        for (let px = 0; px < CAUSTIC_SIZE; px++) {
          const nx = (px + 0.5 - half) / half;
          const r2 = nx * nx + ny2;
          if (r2 >= 1.0) continue;
          const r = Math.sqrt(r2);
          const sz = Math.sqrt(Math.max(0.0001, 1.0 - r2));

           
          const lens = 2.42 / (0.60 + 0.40 * sz);
          const u = nx * lens;
          const v = ny * lens;

           
          const wu = u + 0.46 * Math.sin(v * 1.35 + ph) + 0.25 * Math.cos((u - v) * 1.08 - ph);
          const wv = v + 0.46 * Math.cos(u * 1.28 - ph) + 0.25 * Math.sin((u + v) * 1.12 + ph);

           
          const wA = Math.sin(wu * 2.05 + ph);
          const wB = Math.sin((wu * -0.5 + wv * 0.866) * 2.28 - ph);
          const wC = Math.sin((wu * -0.5 - wv * 0.866) * 1.98 + ph);
          const d1 = Math.abs(wA + wB + wC) / 3.0;
          const ridge1 = Math.pow(Math.max(0, 1.0 - d1 * 2.75), 3.1);
          const softMist = Math.pow(Math.max(0, 1.0 - d1 * 1.45), 1.9) * 0.26;

           
          const sA = Math.cos(wu * 2.95 - wv * 0.85 - ph);
          const sB = Math.sin(wv * 2.85 + wu * 0.72 + ph);
          const d2 = Math.abs(sA + sB) * 0.5;
          const ridge2 = Math.pow(Math.max(0, 1.0 - d2 * 2.65), 3.6) * 0.42;

           
          const clearCore = 0.52 + 0.48 * Math.pow(r, 1.15) + 0.22 * Math.max(0, ny + 0.15);
          const edgeSoft = Math.min(1.0, (1.0 - r) * 6.5);
          const intensity = Math.min(1.0, (ridge1 * 0.82 + ridge2 + softMist) * clearCore) * edgeSoft;

          if (intensity > 0.01) {
            const idx = (py * CAUSTIC_SIZE + px) * 4;
            d[idx]     = 255;
            d[idx + 1] = Math.round(236 + 18 * intensity);
            d[idx + 2] = Math.round(182 + 54 * intensity);
            d[idx + 3] = Math.round(Math.min(255, intensity * 215));
          }
        }
      }
      g.putImageData(img, 0, 0);
      causticSprites.push(c);
    }
    return causticSprites;
  }

   
  const DUST_COUNT = 58;
  const DUST = Array.from({ length: DUST_COUNT }, (_, i) => {
    const h = (s) => {
      const v = Math.sin(i * s + 31.73) * 43758.5453;
      return v - Math.floor(v);
    };
    const r1 = h(12.9898), r2 = h(78.233), r3 = h(39.425), r4 = h(93.719), r5 = h(51.173);
    return {
      phase: r1,
      lane: (r2 - 0.5) * 2.0,
      speed: 0.52 + r3 * 0.92,
      size: 0.012 + r4 * 0.024,
      streak: r5 > 0.62 ? (0.14 + r4 * 0.34) : 0,
      wobble: 2.0 + r3 * 3.4,
      hue: r4 < 0.14 ? 'aqua' : (r4 < 0.24 ? 'peach' : 'gold')
    };
  });

   
  function evalCubic(c, t) {
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    const a = mt2 * mt;
    const b = 3 * mt2 * t;
    const cc = 3 * mt * t2;
    const dd = t2 * t;
    return [
      a * c[0][0] + b * c[1][0] + cc * c[2][0] + dd * c[3][0],
      a * c[0][1] + b * c[1][1] + cc * c[2][1] + dd * c[3][1]
    ];
  }

   
  const VEIN_COSTA = [[0.00, -0.04], [0.27, -0.28], [0.64, -0.36], [0.92, -0.17]];
  const VEIN_RAD   = [[0.01, -0.02], [0.24, -0.17], [0.52, -0.24], [0.78, -0.15]];
  const VEIN_MED1  = [[0.02,  0.00], [0.22, -0.04], [0.48, -0.09], [0.74, -0.02]];
  const VEIN_MED2  = [[0.20, -0.03], [0.34,  0.06], [0.52,  0.12], [0.72,  0.14]];
  const VEIN_CUB   = [[0.02,  0.03], [0.19,  0.17], [0.40,  0.34], [0.67,  0.34]];
  const VEIN_ANAL  = [[0.08,  0.12], [0.21,  0.38], [0.38,  0.54], [0.58,  0.50]];
  const VEIN_REAR  = [[0.07,  0.16], [0.24,  0.58], [0.54,  0.71], [0.80,  0.48]];

   
  const CROSS_VEINS = [
     
    [VEIN_COSTA, 0.18, VEIN_RAD,  0.16, -0.01],
    [VEIN_COSTA, 0.34, VEIN_RAD,  0.33,  0.01],
    [VEIN_COSTA, 0.50, VEIN_RAD,  0.52,  0.01],
    [VEIN_COSTA, 0.66, VEIN_RAD,  0.70, -0.01],
    [VEIN_COSTA, 0.78, VEIN_RAD,  0.86,  0.01],
     
    [VEIN_RAD,   0.22, VEIN_MED1, 0.25,  0.015],
    [VEIN_RAD,   0.41, VEIN_MED1, 0.45, -0.012],
    [VEIN_RAD,   0.60, VEIN_MED1, 0.64,  0.014],
    [VEIN_RAD,   0.77, VEIN_MED1, 0.82, -0.010],
     
    [VEIN_MED1,  0.38, VEIN_MED2, 0.26,  0.018],
    [VEIN_MED1,  0.56, VEIN_MED2, 0.52, -0.015],
    [VEIN_MED1,  0.74, VEIN_MED2, 0.77,  0.012],
     
    [VEIN_MED1,  0.18, VEIN_CUB,  0.22,  0.012],
    [VEIN_MED2,  0.22, VEIN_CUB,  0.38, -0.016],
    [VEIN_MED2,  0.48, VEIN_CUB,  0.58,  0.015],
    [VEIN_MED2,  0.72, VEIN_CUB,  0.82, -0.012],
     
    [VEIN_CUB,   0.28, VEIN_ANAL, 0.32,  0.016],
    [VEIN_CUB,   0.52, VEIN_ANAL, 0.58, -0.014],
    [VEIN_CUB,   0.74, VEIN_ANAL, 0.84,  0.012],
    [VEIN_ANAL,  0.36, VEIN_REAR, 0.26,  0.010],
    [VEIN_ANAL,  0.64, VEIN_REAR, 0.48, -0.012],
    [VEIN_ANAL,  0.88, VEIN_REAR, 0.70,  0.014]
  ];

   
  function computeWingKinematics(cycle01) {
    if (cycle01 < 0.56) {
      const u = cycle01 / 0.56;
      const e = u * u * (3 - 2 * u);
      return {
        sweepRad: (-12 + e * 64) * Math.PI / 180,
        foreX: 1.02 - e * 0.14,
        foreY: 1.00 - Math.sin(u * Math.PI) * 0.10 - e * 0.08,
        tipBend: Math.sin(u * Math.PI) * 0.12
      };
    } else {
      const u = (cycle01 - 0.56) / 0.44;
      const e = 1 - Math.pow(1 - u, 2.2);
      return {
        sweepRad: (52 - e * 64) * Math.PI / 180,
        foreX: 0.88 + e * 0.14,
        foreY: 0.64 + e * 0.36,
        tipBend: -Math.sin(u * Math.PI) * 0.07
      };
    }
  }

   
  function drawCometWake(ctx, R, tSec, trailLen, dayMode) {
    const tailY = R * (4.3 + trailLen * 2.0);
    const halfWMax = R * 2.18;

    const traceSheath = (scaleX = 1.0) => {
      const w1 = R * 1.18 * scaleX;
      const w2 = R * 1.76 * scaleX;
      const w3 = halfWMax * scaleX;
      ctx.beginPath();
      ctx.moveTo(0, -R * 1.08);
      ctx.bezierCurveTo(-w1, -R * 0.96, -w2, R * 0.52, -w3, tailY * 0.72);
      ctx.quadraticCurveTo(-w3 * 0.98, tailY * 0.92, -w3 * 0.70, tailY);
      ctx.lineTo(w3 * 0.70, tailY);
      ctx.quadraticCurveTo(w3 * 0.98, tailY * 0.92, w3, tailY * 0.72);
      ctx.bezierCurveTo(w2, R * 0.52, w1, -R * 0.96, 0, -R * 1.08);
      ctx.closePath();
    };

    ctx.save();

     
    if (dayMode) {
      ctx.save();
      traceSheath(0.95);
      const dayShade = ctx.createLinearGradient(0, -R * 0.3, 0, tailY * 0.84);
      dayShade.addColorStop(0.00, 'rgba(34, 30, 24, 0.00)');
      dayShade.addColorStop(0.18, 'rgba(38, 32, 24, 0.14)');
      dayShade.addColorStop(0.54, 'rgba(42, 36, 26, 0.07)');
      dayShade.addColorStop(1.00, 'rgba(42, 36, 26, 0.00)');
      ctx.fillStyle = dayShade;
      ctx.fill();
      ctx.restore();
    }

    ctx.globalCompositeOperation = dayMode ? 'source-over' : 'screen';

    ctx.save();
    traceSheath(1.0);
    ctx.clip();

     
    const sheathGrad = ctx.createLinearGradient(0, -R * 0.90, 0, tailY);
    sheathGrad.addColorStop(0.00, 'rgba(255, 248, 222, 0.00)');
    sheathGrad.addColorStop(0.14, dayMode ? 'rgba(250, 222, 138, 0.32)' : 'rgba(255, 238, 178, 0.24)');
    sheathGrad.addColorStop(0.38, dayMode ? 'rgba(232, 196, 106, 0.22)' : 'rgba(236, 200, 118, 0.18)');
    sheathGrad.addColorStop(0.70, dayMode ? 'rgba(192, 156, 78, 0.08)'  : 'rgba(182, 150, 82, 0.07)');
    sheathGrad.addColorStop(1.00, 'rgba(160, 130, 68, 0.00)');
    ctx.fillStyle = sheathGrad;
    ctx.fillRect(-halfWMax * 1.2, -R * 1.2, halfWMax * 2.4, tailY + R * 1.4);

     
    const coreGlow = ctx.createRadialGradient(0, R * 0.92, R * 0.05, 0, R * 1.55, R * 2.45);
    coreGlow.addColorStop(0.00, 'rgba(255, 253, 236, 0.66)');
    coreGlow.addColorStop(0.34, 'rgba(255, 232, 154, 0.30)');
    coreGlow.addColorStop(0.72, 'rgba(234, 194, 108, 0.09)');
    coreGlow.addColorStop(1.00, 'rgba(220, 176, 86, 0.00)');
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.ellipse(0, R * 1.50, R * 1.55, R * 2.45, 0, 0, Math.PI * 2);
    ctx.fill();

     
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const u = (i / 4) * 2 - 1;  
      const sway1 = Math.sin(tSec * 2.8 + i * 1.6) * 0.14;
      const sway2 = Math.cos(tSec * 2.2 + i * 2.1) * 0.18;
      const x0 = u * R * 0.64;
      const xm = (u * 1.15 + sway1) * R;
      const x1 = (u * 1.58 + sway2) * R;
      const y0 = R * (0.28 + Math.abs(u) * 0.25);
      const y1 = tailY * (0.78 + (i % 2) * 0.12);
      const pulse = 0.72 + 0.28 * Math.sin(tSec * 3.8 + i * 1.9);
      const a = (0.24 - Math.abs(u) * 0.07) * pulse;

      const wg = ctx.createLinearGradient(x0, y0, x1, y1);
      wg.addColorStop(0.00, `rgba(255, 250, 224, ${(a * 0.5).toFixed(3)})`);
      wg.addColorStop(0.28, `rgba(255, 240, 186, ${a.toFixed(3)})`);
      wg.addColorStop(0.66, `rgba(238, 200, 114, ${(a * 0.42).toFixed(3)})`);
      wg.addColorStop(1.00, 'rgba(224, 184, 96, 0.00)');
      ctx.save();
      ctx.strokeStyle = wg;
      ctx.lineWidth = Math.max(2.0, R * (0.48 - Math.abs(u) * 0.12));
      ctx.shadowColor = 'rgba(255, 232, 162, 0.45)';
      ctx.shadowBlur = Math.max(2, R * 0.28);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(xm, (y0 + y1) * 0.48, x1, y1);
      ctx.stroke();
      ctx.restore();
    }

     
    for (let i = 0; i < 7; i++) {
      const u = (i / 6) * 2 - 1;
      const flow = (tSec * (0.68 + (i % 3) * 0.16) + i * 0.31) % 1;
      const sway = Math.sin(tSec * 3.4 + i * 1.8) * 0.12;
      const x0 = u * R * 0.78;
      const x1 = (u * 1.56 + sway) * R;
      const y0 = R * (0.24 + Math.abs(u) * 0.26);
      const y1 = tailY * (0.68 + (i % 3) * 0.09);
      const a = 0.22 - Math.abs(u) * 0.06;
      const sg = ctx.createLinearGradient(x0, y0, x1, y1);
      sg.addColorStop(0.00, 'rgba(255, 250, 226, 0.02)');
      sg.addColorStop(Math.max(0.10, Math.min(0.60, flow * 0.52 + 0.12)), `rgba(255, 250, 224, ${(a * 1.35).toFixed(3)})`);
      sg.addColorStop(0.68, `rgba(244, 210, 124, ${(a * 0.45).toFixed(3)})`);
      sg.addColorStop(1.00, 'rgba(232, 190, 96, 0.00)');
      ctx.strokeStyle = sg;
      ctx.lineWidth = Math.max(0.65, R * 0.085);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) * 0.5 + sway * R * 0.5, (y0 + y1) * 0.46, x1, y1);
      ctx.stroke();
    }

     
    for (const side of [-1, 1]) {
      const drawRefractArc = (offsetX, width, blur, stops) => {
        ctx.save();
        const g = ctx.createLinearGradient(0, -R * 0.80, 0, tailY * 0.88);
        for (const [pos, col] of stops) g.addColorStop(pos, col);
        ctx.strokeStyle = g;
        ctx.lineWidth = width;
        if (blur > 0) {
          ctx.shadowColor = stops[1][1];
          ctx.shadowBlur = blur;
        }
        ctx.beginPath();
        ctx.moveTo(side * (R * 0.56 + offsetX), -R * 0.90);
        ctx.bezierCurveTo(
          side * (R * 1.22 + offsetX), -R * 0.05,
          side * (R * 1.72 + offsetX), tailY * 0.36,
          side * (R * 2.08 + offsetX), tailY * 0.84
        );
        ctx.stroke();
        ctx.restore();
      };

       
      drawRefractArc(0, Math.max(1.4, R * 0.28), R * 0.24, [
        [0.00, 'rgba(255, 242, 190, 0.00)'],
        [0.16, 'rgba(255, 236, 170, 0.22)'],
        [0.52, 'rgba(242, 206, 122, 0.13)'],
        [1.00, 'rgba(220, 180, 96, 0.00)']
      ]);
       
      drawRefractArc(-R * 0.14, Math.max(0.75, R * 0.11), R * 0.14, [
        [0.00, 'rgba(130, 238, 255, 0.00)'],
        [0.24, 'rgba(138, 240, 255, 0.32)'],
        [0.54, 'rgba(156, 244, 255, 0.14)'],
        [0.86, 'rgba(138, 240, 255, 0.00)']
      ]);
       
      drawRefractArc(-R * 0.24, Math.max(0.65, R * 0.095), 0, [
        [0.00, 'rgba(255, 178, 152, 0.00)'],
        [0.28, 'rgba(255, 184, 154, 0.24)'],
        [0.62, 'rgba(255, 196, 146, 0.09)'],
        [0.90, 'rgba(255, 184, 154, 0.00)']
      ]);
       
      drawRefractArc(-R * 0.03, Math.max(0.7, R * 0.058), R * 0.16, [
        [0.00, 'rgba(255, 252, 230, 0.00)'],
        [0.14, 'rgba(255, 248, 212, 0.52)'],
        [0.44, 'rgba(255, 240, 188, 0.36)'],
        [0.82, 'rgba(240, 204, 126, 0.05)'],
        [1.00, 'rgba(240, 204, 126, 0.00)']
      ]);
    }

     
    for (let i = 0; i < DUST.length; i++) {
      const s = DUST[i];
      const life = (s.phase + tSec * 0.50 * s.speed) % 1;
      const py = R * 0.40 + life * (tailY * 0.94 - R * 0.40);
      const spread = R * (0.68 + Math.pow(life, 0.85) * 1.28);
      const px = s.lane * spread + Math.sin(tSec * s.wobble + i * 1.3) * R * 0.05;
      const fade = Math.pow(Math.sin(life * Math.PI), 1.3);
      const alpha = fade * (0.94 - life * 0.20);
      if (alpha <= 0.025) continue;

      const rgb =
        s.hue === 'aqua'  ? '168, 244, 255' :
        s.hue === 'peach' ? '255, 212, 186' :
        '255, 250, 224';
      const pr = Math.max(0.55, R * s.size);

      if (s.streak > 0) {
        const len = R * s.streak * (0.65 + life * 0.65);
        const tilt = s.lane * len * 0.09;
        const lg = ctx.createLinearGradient(px - tilt, py - len * 0.5, px + tilt, py + len * 0.5);
        lg.addColorStop(0.0, `rgba(${rgb}, 0)`);
        lg.addColorStop(0.45, `rgba(${rgb}, ${(alpha * 0.86).toFixed(3)})`);
        lg.addColorStop(1.0, `rgba(${rgb}, 0)`);
        ctx.strokeStyle = lg;
        ctx.lineWidth = Math.max(0.55, pr * 1.2);
        ctx.beginPath();
        ctx.moveTo(px - tilt, py - len * 0.5);
        ctx.lineTo(px + tilt, py + len * 0.5);
        ctx.stroke();
      } else {
        const pg = ctx.createRadialGradient(px, py, 0, px, py, pr * 2.1);
        pg.addColorStop(0.00, `rgba(255, 254, 248, ${alpha.toFixed(3)})`);
        pg.addColorStop(0.36, `rgba(${rgb}, ${(alpha * 0.72).toFixed(3)})`);
        pg.addColorStop(1.00, `rgba(${rgb}, 0)`);
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, pr * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
    ctx.restore();
  }

   
  function drawConnectedWing(ctx, R, side, kin, dayMode, alphaMult = 1.0) {
    const L = R * 3.18;
    const bend = kin.tipBend;

    ctx.save();
    ctx.globalAlpha *= alphaMult;
    ctx.translate(side * R * 0.74, -R * 0.04);
    ctx.scale(side, 1);
    ctx.rotate(kin.sweepRad);
    ctx.scale(kin.foreX, kin.foreY);

    const traceWingContour = () => {
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.04);
      ctx.bezierCurveTo(
        L * 0.27, -R * (0.28 + bend * 0.18),
        L * 0.64, -R * (0.36 + bend * 0.24),
        L * 0.94, -R * (0.15 + bend * 0.16)
      );
      ctx.bezierCurveTo(
        L * 1.03, -R * 0.02,
        L * 1.01,  R * (0.26 + bend * 0.14),
        L * 0.80,  R * (0.48 + bend * 0.20)
      );
      ctx.bezierCurveTo(
        L * 0.54,  R * (0.71 + bend * 0.22),
        L * 0.24,  R * (0.58 + bend * 0.12),
        L * 0.07,  R * 0.16
      );
      ctx.quadraticCurveTo(L * 0.025, R * 0.08, 0, R * 0.04);
      ctx.closePath();
    };

     
    if (dayMode) {
      ctx.save();
      traceWingContour();
      ctx.shadowColor = 'rgba(26, 20, 12, 0.38)';
      ctx.shadowBlur = Math.max(2, R * 0.24);
      ctx.fillStyle = 'rgba(32, 26, 18, 0.06)';
      ctx.fill();
      ctx.restore();
    }

     
    ctx.save();
    traceWingContour();
    ctx.clip();

     
    const memGrad = ctx.createLinearGradient(0, -R * 0.10, L * 0.99, R * 0.16);
    memGrad.addColorStop(0.00, 'rgba(255, 246, 214, 0.02)');
    memGrad.addColorStop(0.40, 'rgba(255, 238, 186, 0.05)');
    memGrad.addColorStop(0.54, 'rgba(255, 230, 152, 0.24)');
    memGrad.addColorStop(0.67, 'rgba(255, 240, 182, 0.66)');
    memGrad.addColorStop(0.80, 'rgba(255, 249, 218, 0.93)');
    memGrad.addColorStop(0.92, 'rgba(255, 253, 236, 0.98)');
    memGrad.addColorStop(1.00, 'rgba(255, 255, 246, 0.99)');
    ctx.fillStyle = memGrad;
    ctx.fillRect(-R * 0.1, -R * 0.65, L * 1.2, R * 1.7);

     
    const tipWash = ctx.createRadialGradient(L * 0.84, R * 0.10, R * 0.04, L * 0.78, R * 0.14, L * 0.42);
    tipWash.addColorStop(0.00, 'rgba(255, 255, 248, 0.90)');
    tipWash.addColorStop(0.45, 'rgba(255, 244, 198, 0.48)');
    tipWash.addColorStop(0.78, 'rgba(248, 220, 144, 0.12)');
    tipWash.addColorStop(1.00, 'rgba(240, 200, 112, 0.00)');
    ctx.fillStyle = tipWash;
    ctx.fillRect(L * 0.30, -R * 0.6, L * 0.85, R * 1.6);

     
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const veinGrad = ctx.createLinearGradient(L * 0.02, 0, L * 0.78, 0);
    veinGrad.addColorStop(0.00, 'rgba(255, 248, 218, 0.90)');
    veinGrad.addColorStop(0.48, 'rgba(255, 242, 194, 0.84)');
    veinGrad.addColorStop(0.78, 'rgba(255, 246, 210, 0.44)');
    veinGrad.addColorStop(1.00, 'rgba(255, 252, 232, 0.00)');

    const traceMainVeins = () => {
      ctx.beginPath();
      for (const c of [VEIN_RAD, VEIN_MED1, VEIN_MED2, VEIN_CUB, VEIN_ANAL]) {
        ctx.moveTo(c[0][0] * L, c[0][1] * R);
        ctx.bezierCurveTo(
          c[1][0] * L, c[1][1] * R,
          c[2][0] * L, c[2][1] * R,
          c[3][0] * L, c[3][1] * R
        );
      }
    };

    const traceCrossVeins = () => {
      ctx.beginPath();
      for (const [cA, tA, cB, tB, dv] of CROSS_VEINS) {
        const p1 = evalCubic(cA, tA);
        const p2 = evalCubic(cB, tB);
        const mx = (p1[0] + p2[0]) * 0.5;
        const my = (p1[1] + p2[1]) * 0.5 + dv;
        ctx.moveTo(p1[0] * L, p1[1] * R);
        ctx.quadraticCurveTo(mx * L, my * R, p2[0] * L, p2[1] * R);
      }
    };

     
    ctx.strokeStyle = dayMode ? 'rgba(206, 160, 68, 0.34)' : 'rgba(255, 228, 146, 0.28)';
    ctx.lineWidth = Math.max(0.85, R * 0.068);
    traceMainVeins();
    ctx.stroke();
    ctx.lineWidth = Math.max(0.60, R * 0.044);
    traceCrossVeins();
    ctx.stroke();

     
    ctx.strokeStyle = veinGrad;
    ctx.lineWidth = Math.max(0.55, R * 0.036);
    traceMainVeins();
    ctx.stroke();

     
    ctx.strokeStyle = veinGrad;
    ctx.lineWidth = Math.max(0.42, R * 0.022);
    traceCrossVeins();
    ctx.stroke();

     
    const costaGrad = ctx.createLinearGradient(0, -R * 0.04, L * 0.72, -R * 0.26);
    costaGrad.addColorStop(0.00, 'rgba(255, 252, 232, 0.90)');
    costaGrad.addColorStop(0.55, 'rgba(255, 244, 202, 0.62)');
    costaGrad.addColorStop(1.00, 'rgba(255, 252, 236, 0.00)');
    ctx.strokeStyle = costaGrad;
    ctx.lineWidth = Math.max(0.70, R * 0.052);
    ctx.beginPath();
    ctx.moveTo(VEIN_COSTA[0][0] * L, VEIN_COSTA[0][1] * R);
    ctx.bezierCurveTo(
      VEIN_COSTA[1][0] * L, VEIN_COSTA[1][1] * R,
      VEIN_COSTA[2][0] * L, VEIN_COSTA[2][1] * R,
      VEIN_COSTA[3][0] * L, VEIN_COSTA[3][1] * R
    );
    ctx.stroke();

    ctx.restore();
    ctx.restore();  

     
    ctx.save();
    traceWingContour();
    const rimGrad = ctx.createLinearGradient(0, 0, L, 0);
    rimGrad.addColorStop(0.00, 'rgba(255, 240, 190, 0.44)');
    rimGrad.addColorStop(0.52, 'rgba(255, 245, 206, 0.76)');
    rimGrad.addColorStop(0.84, 'rgba(255, 252, 232, 0.92)');
    rimGrad.addColorStop(1.00, 'rgba(255, 255, 246, 0.98)');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = Math.max(0.52, R * 0.038);
    ctx.shadowColor = 'rgba(255, 234, 166, 0.66)';
    ctx.shadowBlur = Math.max(1.5, R * 0.28);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

   
  function drawGlassSphere(ctx, R, tSec, dayMode) {
    const sprites = ensureCausticSprites();
    ctx.save();

     
    ctx.save();
    if (!dayMode) ctx.globalCompositeOperation = 'screen';
    const outerAura = ctx.createRadialGradient(0, 0, R * 0.80, 0, 0, R * 1.52);
    outerAura.addColorStop(0.00, dayMode ? 'rgba(248, 218, 138, 0.20)' : 'rgba(255, 238, 182, 0.26)');
    outerAura.addColorStop(0.55, dayMode ? 'rgba(218, 180, 96, 0.07)'  : 'rgba(232, 194, 108, 0.09)');
    outerAura.addColorStop(1.00, 'rgba(210, 170, 84, 0.00)');
    ctx.fillStyle = outerAura;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

     
    if (dayMode) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, R * 1.02, 0, Math.PI * 2);
      ctx.shadowColor = 'rgba(24, 18, 10, 0.32)';
      ctx.shadowBlur = Math.max(2, R * 0.24);
      ctx.fillStyle = 'rgba(38, 32, 24, 0.14)';
      ctx.fill();
      ctx.restore();
    }

     
    const cavityGrad = ctx.createRadialGradient(-R * 0.10, -R * 0.14, R * 0.08, 0, 0, R);
    cavityGrad.addColorStop(0.00, dayMode ? 'rgba(54, 46, 36, 0.16)' : 'rgba(36, 32, 28, 0.18)');
    cavityGrad.addColorStop(0.46, dayMode ? 'rgba(88, 76, 58, 0.22)' : 'rgba(76, 66, 52, 0.22)');
    cavityGrad.addColorStop(0.73, 'rgba(196, 174, 128, 0.44)');
    cavityGrad.addColorStop(0.89, 'rgba(248, 236, 198, 0.78)');
    cavityGrad.addColorStop(0.97, 'rgba(255, 250, 226, 0.92)');
    cavityGrad.addColorStop(1.00, 'rgba(255, 254, 242, 0.96)');

    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fillStyle = cavityGrad;
    ctx.fill();

     
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.975, 0, Math.PI * 2);
    ctx.clip();

     
    const depthGrad = ctx.createRadialGradient(-R * 0.12, -R * 0.16, R * 0.05, 0, 0, R * 0.92);
    depthGrad.addColorStop(0.0, 'rgba(24, 20, 18, 0.20)');
    depthGrad.addColorStop(0.55, 'rgba(42, 36, 28, 0.08)');
    depthGrad.addColorStop(1.0, 'rgba(255, 240, 200, 0.00)');
    ctx.fillStyle = depthGrad;
    ctx.fillRect(-R, -R, R * 2, R * 2);

     
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const fFloat = ((tSec * 9.5) % CAUSTIC_FRAMES + CAUSTIC_FRAMES) % CAUSTIC_FRAMES;
    const fIdx = Math.floor(fFloat);
    const fNext = (fIdx + 1) % CAUSTIC_FRAMES;
    const fFrac = fFloat - fIdx;
    ctx.globalAlpha = 0.86 * (1 - fFrac);
    ctx.drawImage(sprites[fIdx], -R, -R, R * 2, R * 2);
    if (fFrac > 0.01) {
      ctx.globalAlpha = 0.86 * fFrac;
      ctx.drawImage(sprites[fNext], -R, -R, R * 2, R * 2);
    }
    ctx.restore();

    ctx.globalCompositeOperation = 'screen';

     
    const bottomLens = ctx.createRadialGradient(0, R * 0.80, R * 0.02, 0, R * 0.78, R * 0.56);
    bottomLens.addColorStop(0.00, 'rgba(255, 254, 246, 0.90)');
    bottomLens.addColorStop(0.36, 'rgba(255, 245, 208, 0.50)');
    bottomLens.addColorStop(0.72, 'rgba(244, 214, 142, 0.16)');
    bottomLens.addColorStop(1.00, 'rgba(235, 196, 112, 0.00)');
    ctx.fillStyle = bottomLens;
    ctx.beginPath();
    ctx.ellipse(0, R * 0.78, R * 0.56, R * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();

     
    const bottomArc = ctx.createRadialGradient(0, R * 0.84, 0, 0, R * 0.84, R * 0.34);
    bottomArc.addColorStop(0.0, 'rgba(255, 255, 248, 0.55)');
    bottomArc.addColorStop(0.55, 'rgba(255, 244, 206, 0.22)');
    bottomArc.addColorStop(1.0, 'rgba(255, 236, 184, 0.00)');
    ctx.fillStyle = bottomArc;
    ctx.beginPath();
    ctx.ellipse(0, R * 0.84, R * 0.36, R * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();

     
    const specGlow = ctx.createRadialGradient(-R * 0.30, -R * 0.42, 0, -R * 0.30, -R * 0.42, R * 0.34);
    specGlow.addColorStop(0.00, 'rgba(255, 255, 250, 0.62)');
    specGlow.addColorStop(0.32, 'rgba(255, 252, 236, 0.26)');
    specGlow.addColorStop(1.00, 'rgba(255, 244, 212, 0.00)');
    ctx.fillStyle = specGlow;
    ctx.beginPath();
    ctx.ellipse(-R * 0.30, -R * 0.42, R * 0.18, R * 0.30, 0.55, 0, Math.PI * 2);
    ctx.fill();

     
    const topMist = ctx.createRadialGradient(-R * 0.06, -R * 0.88, 0, -R * 0.06, -R * 0.88, R * 0.52);
    topMist.addColorStop(0.0, 'rgba(255, 253, 240, 0.52)');
    topMist.addColorStop(0.5, 'rgba(255, 242, 198, 0.16)');
    topMist.addColorStop(1.0, 'rgba(255, 232, 170, 0.00)');
    ctx.fillStyle = topMist;
    ctx.beginPath();
    ctx.arc(-R * 0.06, -R * 0.88, R * 0.52, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();  

     
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 251, 232, 0.72)';
    ctx.lineWidth = Math.max(0.60, R * 0.042);
    ctx.shadowColor = 'rgba(255, 234, 168, 0.66)';
    ctx.shadowBlur = Math.max(1.5, R * 0.30);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  

  function drawFrame(ctx, opts) {
    const {
      cx, cy,
      radius: R = 12,
      timeSec = 0,
      headingRad = 0,
      trailLen = 1.0,
      beatHz = 3.2,
      dayMode = false,
      alpha = 1.0,
      motionBlur = true
    } = opts;

    if (alpha <= 0.005) return;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.rotate(headingRad);

    const cycL = (timeSec * beatHz) % 1;
    const cycR = (timeSec * beatHz + 0.025) % 1;
    const kinL = computeWingKinematics(cycL);
    const kinR = computeWingKinematics(cycR);

    drawCometWake(ctx, R, timeSec, trailLen, dayMode);

    if (motionBlur) {
      const prevL = computeWingKinematics((cycL + 0.965) % 1);
      const prevR = computeWingKinematics((cycR + 0.965) % 1);
      drawConnectedWing(ctx, R, -1, prevL, dayMode, 0.16);
      drawConnectedWing(ctx, R,  1, prevR, dayMode, 0.16);
    }
    drawConnectedWing(ctx, R, -1, kinL, dayMode, 1.0);
    drawConnectedWing(ctx, R,  1, kinR, dayMode, 1.0);

    drawGlassSphere(ctx, R, timeSec, dayMode);

    ctx.restore();
  }

  window.SilverFireflyV4 = {
    drawFrame,
    computeWingKinematics
  };
})();

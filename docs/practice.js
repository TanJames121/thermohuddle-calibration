// Illustrations and synthesized tones for learning the interface, never flock evidence.
export function illustration(row, originalCount, selected) {
  const shapes=[], boxes=[];
  row.detections.forEach((score,i)=>{
    const x=26+i%5*125, y=29+Math.floor(i/5)*102;
    boxes.push([x/650,y/340,(x+94)/650,(y+84)/340]);
    const chick=`<ellipse cx="46" cy="46" rx="32" ry="26" fill="#edbc55"/><circle cx="65" cy="30" r="19" fill="#ffdb7c"/><path d="M82 29l10 6-11 4" fill="#be641e"/><circle cx="71" cy="26" r="3" fill="#302e25"/><path d="M22 45q18 23 36 2Q44 33 22 45" fill="#ffda82"/><path d="m32 67-3 8m24-8 4 8" stroke="#b16a24" stroke-width="4"/>`;
    const hand=`<path fill="#ce8d69" stroke="#98543b" stroke-width="2" d="M81 80H40L31 63 9 48Q1 36 15 38L31 45 18 16Q18 5 27 12L40 35 34 8Q36 0 44 6L51 31 51 8Q56 0 61 10L63 34 70 16Q77 10 79 20L77 49Z"/>`;
    const dish='<ellipse cx="47" cy="43" rx="39" ry="31" fill="#8e4833"/><ellipse cx="47" cy="39" rx="32" ry="24" fill="#c57b4b"/><ellipse cx="47" cy="39" rx="23" ry="16" fill="#835836"/>';
    shapes.push(`<g transform="translate(${x},${y})" opacity="${selected===i?1:.68}">${i<originalCount?chick:i===originalCount?hand:dish}</g>`);
  });
  return {boxes,svg:`<svg viewBox="0 0 650 340" role="img" aria-label="Practice illustration of chicks and possible false detections" xmlns="http://www.w3.org/2000/svg"><rect width="650" height="340" fill="#e3d8bb"/>${shapes.join('')}</svg>`};
}

export function syntheticClip(distress) {
  const rate=16000, count=rate*2, data=new ArrayBuffer(44+2*count), view=new DataView(data);
  const tag=(pos,s)=>[...s].forEach((c,i)=>view.setUint8(pos+i,c.charCodeAt(0)));
  tag(0,'RIFF'); view.setUint32(4,36+2*count,true); tag(8,'WAVEfmt ');
  for(const [pos,v] of [[16,16],[24,rate],[28,2*rate],[40,2*count]]) view.setUint32(pos,v,true);
  for(const [pos,v] of [[20,1],[22,1],[32,2],[34,16]]) view.setUint16(pos,v,true);
  tag(36,'data');
  for(let i=0;i<count;i++) {
    const t=(i/rate)%(distress?.25:.5), d=distress?.18:.12;
    const wave=Math.sin(2*Math.PI*((distress?1900:1350)*t+2200*t*t));
    view.setInt16(44+i*2,t<d?3200*wave*Math.sin(Math.PI*t/d)**2:0,true);
  }
  return new Blob([data],{type:'audio/wav'});
}

// Synthetic teaching clip for Practice mode (calm chirp, urgent chirp, or non-chick brooder noise).
export function syntheticTutorialClip(kind = 'calm') {
  if (kind === 'calm') return syntheticClip(false);
  if (kind === 'distress') return syntheticClip(true);
  const rate = 16000, count = rate * 2, data = new ArrayBuffer(44 + 2 * count), view = new DataView(data);
  const tag = (pos, s) => [...s].forEach((c, i) => view.setUint8(pos + i, c.charCodeAt(0)));
  tag(0, 'RIFF'); view.setUint32(4, 36 + 2 * count, true); tag(8, 'WAVEfmt ');
  for (const [pos, v] of [[16, 16], [24, rate], [28, 2 * rate], [40, 2 * count]]) view.setUint32(pos, v, true);
  for (const [pos, v] of [[20, 1], [22, 1], [32, 2], [34, 16]]) view.setUint16(pos, v, true);
  tag(36, 'data');
  let seed = kind === 'rattle' ? 9127 : 4099;
  for (let i = 0; i < count; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = ((seed / 4294967296) * 2) - 1;
    const t = i / rate;
    const hum = 0.45 * Math.sin(2 * Math.PI * 120 * t) + 0.25 * Math.sin(2 * Math.PI * 240 * t);
    const burst = kind === 'rattle' ? (Math.sin(2 * Math.PI * 6 * t) > 0.65 ? 1.4 : 0.3) : 0.85;
    const sample = Math.max(-1, Math.min(1, (hum * 0.55 + white * 0.45) * burst));
    view.setInt16(44 + i * 2, Math.round(sample * 2200), true);
  }
  return new Blob([data], {type: 'audio/wav'});
}

// Top-down brooder SVG matching the 100x80 cm coordinates of a tutorial vision scene.
export function tutorialSceneSvg(scene, highlightBoxIndex = null) {
  const W = 600, H = 480;
  const toX = cm => Math.round((cm / 100) * W);
  const toY = cm => Math.round((cm / 80) * H);
  const shapes = [];
  const highlights = [];

  // Subtle wood-shaving bedding strokes (strictly non-chick geometric ticks along the floor)
  const litterMarks = [
    [68, 72, 18], [142, 94, -24], [488, 78, 32], [520, 148, -15],
    [92, 236, 12], [218, 174, -28], [390, 122, 22], [462, 244, -18],
    [134, 386, 26], [276, 408, -14], [418, 368, 19], [516, 402, -25],
    [194, 312, 8], [344, 294, -21], [82, 424, -12], [492, 314, 15],
  ].map(([x, y, rot]) => (
    `<path d="M-7 0h14" transform="translate(${x},${y}) rotate(${rot})" stroke="#cfbda0" stroke-width="2" stroke-linecap="round" opacity="0.55"/>`
  )).join('');

  const dense = scene.key === 'v1';
  scene.entities.forEach((ent, idx) => {
    const cx = toX(ent.cm[0]);
    const cy = toY(ent.cm[1]);
    // Gentle deterministic facing angle per chick; keep dense Frame A uniform & compact so all 6 heads stay legible
    const flip = !dense && idx % 2 === 1 ? -1 : 1;
    const size = dense ? 0.62 : 1;
    if (ent.kind === 'chick') {
      shapes.push(
        `<g transform="translate(${cx},${cy}) scale(${flip * size},${size})">` +
        `<ellipse cx="-1" cy="14" rx="22" ry="10" fill="#bca77e" opacity="0.45"/>` +
        `<ellipse cx="-2" cy="3" rx="22" ry="17" fill="#eab64c" stroke="#9e6d14" stroke-width="1.6"/>` +
        `<ellipse cx="-5" cy="-1" rx="14" ry="9" fill="#f7cf6f" opacity="0.7"/>` +
        `<path d="M-15 3q10 11 22 0" fill="none" stroke="#c3871d" stroke-width="2" stroke-linecap="round"/>` +
        `<circle cx="15" cy="-7" r="12" fill="#ffdf85" stroke="#9e6d14" stroke-width="1.4"/>` +
        `<path d="M25 -9l9 4-9 3.5Z" fill="#c96519" stroke="#8f420b" stroke-width="0.9" stroke-linejoin="round"/>` +
        `<circle cx="19" cy="-10" r="2.3" fill="#1e241f"/>` +
        `<circle cx="19.8" cy="-10.8" r="0.8" fill="#ffffff"/>` +
        `</g>`
      );
    } else if (ent.kind === 'feeder') {
      shapes.push(
        `<g transform="translate(${cx},${cy})">` +
        `<ellipse cx="0" cy="7" rx="28" ry="20" fill="#bca77e" opacity="0.42"/>` +
        `<ellipse cx="0" cy="0" rx="27" ry="20" fill="#8b4631" stroke="#57291b" stroke-width="1.7"/>` +
        `<ellipse cx="0" cy="-2" rx="20" ry="14" fill="#c77c4e" stroke="#7d4129" stroke-width="1.2"/>` +
        `<ellipse cx="0" cy="-2" rx="12" ry="8" fill="#6b442a"/>` +
        `<circle cx="-4" cy="-3" r="1.5" fill="#9c7348"/><circle cx="3" cy="-1" r="1.5" fill="#9c7348"/><circle cx="0" cy="1" r="1.3" fill="#9c7348"/>` +
        `</g>`
      );
    } else {
      shapes.push(
        `<g transform="translate(${cx},${cy})">` +
        `<rect x="-21" y="-12" width="42" height="32" rx="9" fill="#bca77e" opacity="0.4"/>` +
        `<rect x="-21" y="-17" width="42" height="32" rx="8" fill="#7c8b85" stroke="#45544f" stroke-width="1.6"/>` +
        `<rect x="-15" y="-11" width="30" height="20" rx="4" fill="#a8b5af"/>` +
        `<circle cx="0" cy="-1" r="6" fill="#4f605a"/>` +
        `<circle cx="0" cy="-1" r="2.2" fill="#d8e3de"/>` +
        `</g>`
      );
    }
    if (highlightBoxIndex === idx) {
      const bx = Math.max(12, Math.min(W - 78, cx - 33));
      const by = Math.max(12, Math.min(H - 70, cy - 29));
      const tagY = by > 36 ? by - 8 : by + 72;
      highlights.push(
        `<g>` +
        `<rect x="${bx}" y="${by}" width="66" height="58" rx="7" fill="#23f08b" fill-opacity="0.10" stroke="#076757" stroke-width="4.5"/>` +
        `<rect x="${bx}" y="${by}" width="66" height="58" rx="7" fill="none" stroke="#23f08b" stroke-width="2.2"/>` +
        `<rect x="${bx}" y="${tagY - 14}" width="66" height="18" rx="4" fill="#075137"/>` +
        `<text x="${bx + 33}" y="${tagY - 2}" text-anchor="middle" font-family="Segoe UI,system-ui,sans-serif" font-size="11" font-weight="600" fill="#ffffff">Check box</text>` +
        `</g>`
      );
    }
  });

  const label = highlightBoxIndex !== null
    ? `Practice brooder scene highlighting one candidate detection box`
    : `Practice brooder scene showing simulated chicks in a 100 by 80 cm box`;
  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg">` +
    `<defs>` +
    `<radialGradient id="brooderLamp" cx="50%" cy="46%" r="58%">` +
    `<stop offset="0%" stop-color="#f7f0dc"/>` +
    `<stop offset="68%" stop-color="#ede2c7"/>` +
    `<stop offset="100%" stop-color="#dfd0ae"/>` +
    `</radialGradient>` +
    `</defs>` +
    `<rect width="${W}" height="${H}" fill="#cbb892"/>` +
    `<rect x="12" y="12" width="${W - 24}" height="${H - 24}" rx="12" fill="url(#brooderLamp)" stroke="#9a835d" stroke-width="2.5"/>` +
    `<rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="8" fill="none" stroke="#c3b08b" stroke-width="1.5" stroke-dasharray="7 6"/>` +
    `<g aria-hidden="true">${litterMarks}</g>` +
    `<text x="${W - 34}" y="${H - 32}" text-anchor="end" font-family="Segoe UI,system-ui,sans-serif" font-size="11" font-weight="600" fill="#826d49">100 × 80 cm pen</text>` +
    `${shapes.join('')}` +
    `${highlights.join('')}` +
    `</svg>`
  );
}

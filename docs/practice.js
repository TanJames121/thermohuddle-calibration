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
  scene.entities.forEach((ent, idx) => {
    const cx = toX(ent.cm[0]);
    const cy = toY(ent.cm[1]);
    if (ent.kind === 'chick') {
      shapes.push(
        `<g transform="translate(${cx},${cy})">` +
        `<ellipse cx="0" cy="4" rx="22" ry="18" fill="#edbc55" stroke="#a6771a" stroke-width="1.5"/>` +
        `<circle cx="15" cy="-8" r="12" fill="#ffdb7c" stroke="#a6771a" stroke-width="1.2"/>` +
        `<path d="M26 -9l8 4-9 3Z" fill="#be641e"/>` +
        `<circle cx="19" cy="-11" r="2.1" fill="#232018"/>` +
        `<path d="M-15 3q12 13 24 0" fill="none" stroke="#c89226" stroke-width="2" stroke-linecap="round"/>` +
        `</g>`
      );
    } else if (ent.kind === 'feeder') {
      shapes.push(
        `<g transform="translate(${cx},${cy})">` +
        `<ellipse cx="0" cy="0" rx="26" ry="20" fill="#8e4833" stroke="#5d2d1f" stroke-width="1.5"/>` +
        `<ellipse cx="0" cy="-2" rx="19" ry="14" fill="#c57b4b"/>` +
        `<ellipse cx="0" cy="-2" rx="12" ry="8" fill="#835836"/>` +
        `</g>`
      );
    } else {
      shapes.push(
        `<g transform="translate(${cx},${cy})">` +
        `<rect x="-20" y="-16" width="40" height="32" rx="10" fill="#c79573" stroke="#855236" stroke-width="1.5"/>` +
        `<circle cx="0" cy="0" r="9" fill="#e5c09e"/>` +
        `</g>`
      );
    }
    if (highlightBoxIndex === idx) {
      shapes.push(
        `<rect x="${cx - 32}" y="${cy - 28}" width="64" height="56" rx="6" fill="none" stroke="#076757" stroke-width="4"/>` +
        `<rect x="${cx - 32}" y="${cy - 28}" width="64" height="56" rx="6" fill="none" stroke="#23f08b" stroke-width="2"/>`
      );
    }
  });
  const label = highlightBoxIndex !== null
    ? `Practice brooder scene highlighting one candidate detection box`
    : `Practice brooder scene showing simulated chicks in a 100 by 80 cm box`;
  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg">` +
    `<rect width="${W}" height="${H}" fill="#e6dcc2"/>` +
    `<rect x="16" y="16" width="${W - 32}" height="${H - 32}" rx="8" fill="#efe7d1" stroke="#c3b492" stroke-width="2" stroke-dasharray="8 6"/>` +
    `${shapes.join('')}` +
    `</svg>`
  );
}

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

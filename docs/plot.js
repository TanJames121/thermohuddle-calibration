const pct = n => `${(n*100).toFixed(1)}%`;
export const metric = (sensor,n) => n == null ? 'N/A' : sensor === 'eyes' ? n.toFixed(3) : pct(n);
export const cutoff = n => n.toFixed(2);

// All labels here are fixed text or calculated numbers; no raw import strings.
export function draw(target, sensor, result, rows) {
  const {curve, active, proposal} = result;
  const audio = sensor === 'ears';
  const validation = !curve;
  const size = target.clientWidth;
  if (!size) return;
  const width = Math.max(210,size), height = size < 490 ? 190 : 215;
  const left = 42, right = width-15, base = height-32;
  const x = fraction => left + fraction*(right-left);
  const series = [];
  if (validation) {
    // Cumulative performance, not a search over holdout thresholds.
    let error=0, tp=0, fn=0, fp=0;
    for (const [i,w] of rows.entries()) {
      if (audio && w.fanMasked) continue;
      if (audio) {
        if (w.distressScore >= active.threshold) w.distress ? tp++ : fp++;
        else if (w.distress) fn++;
      } else error += Math.abs(w.manualCount-w.detections.filter(p=>p>=active.threshold).length);
      series.push({value:audio ? (tp+fn ? 2*tp/(2*tp+fp+fn) : null) : error/(i+1), recall:tp+fn ? tp/(tp+fn) : null});
    }
  } else series.push(...curve);
  if (!series.some(p => p.value != null)) {
    target.innerHTML = '<p class="flag">F1 is unavailable without unmasked distress examples.</p>';
    return;
  }
  const max = audio ? 1 : Math.max(1, Math.ceil(Math.max(...series.map(p=>p.value))));
  const y = value => base-(base-14)*value/max;
  const line = (x1,y1,x2,y2,color,dash='') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-dasharray="${dash || 'none'}"/>`;
  const text = (x,y,s,anchor='middle') => `<text x="${x}" y="${y}" text-anchor="${anchor}">${s}</text>`;
  let svg = '';
  for(let i=0;i<=4;i++) {
    const v = max*i/4;
    svg+=line(left,y(v),right,y(v),'#dbe5df')+text(left-7,y(v)+4,audio ? `${v*100}%` : v,'end');
    if (!validation) svg+=text(x(i/4),base+20,cutoff(i/4));
  }
  if (validation) svg+=text(left,base+20,'Start','start')+text(right,base+20,`${series.length} windows`,'end');
  const trace = (key,color,dash) => {
    const points = series.flatMap((p,i)=>p[key]==null ? [] : [[x(series.length===1?1:i/(series.length-1)),y(p[key])]]);
    if (!points.length) return '';
    const [cx,cy]=points.at(-1);
    return `<polyline fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-dasharray="${dash}" points="${points.join(' ')}"/><circle cx="${cx}" cy="${cy}" r="3" fill="${color}"/>`;
  };
  if (audio) svg+=trace('recall','#705696','3 4');
  svg+=trace('value','#076757','none');
  if (!validation) {
    svg+=line(x(active.threshold),10,x(active.threshold),base,'#975908','5 4');
    if(proposal) svg+=`<circle cx="${x(proposal.threshold)}" cy="${y(proposal.value)}" r="5.5" fill="white" stroke="#076757" stroke-width="3"/>`;
  }
  const label = `${audio?'F1':'MAE'} ${validation?'by accumulated windows':'by confidence threshold'}`;
  target.innerHTML=`<svg class="trace" role="img" aria-label="${label}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${svg}</svg><div class="key"><span>${audio?'F1':'Count MAE'}</span>${validation?'':`<span>Current cutoff ${cutoff(active.threshold)}</span>`}${audio?'<span>Recall</span>':''}</div>`;
}

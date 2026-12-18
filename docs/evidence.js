// Corrections are an overlay. Preserve the imported observations for the audit trail.
export const labels = {eyes:['Chick','Hand','Other object','Unsure'], ears:['Distress','Not distress','Unsure']};
export const countAt = (row,t) => row.detections.reduce((n,p)=>n+Number(p>=t),0);
export const pct = n => n == null ? 'unavailable' : `${Number((n*100).toFixed(1))}%`;
export function validBoxes(w) {
  return Array.isArray(w.boxes) && w.boxes.length===w.detections.length && w.boxes.every(box=>
    Array.isArray(box) && box.length===4 && box.every(n=>Number.isFinite(n)&&n>=0&&n<=1) && box[0]<box[2] && box[1]<box[3]);
}
export function effective(run,batch) {
  const changes=new Map();
  for (const e of run.events) {
    if(e.type!=='label' || e.batchId!==batch.batchId) continue;
    if(!changes.has(e.windowId)) changes.set(e.windowId,{});
    const row=changes.get(e.windowId);
    if(e.sensor==='eyes') row.manualCount=e.manualCount;
    else row.distress=e.distress;
  }
  return batch.windows.map(w=>changes.has(w.id)?{...w,...changes.get(w.id)}:w);
}
export function recordLabel(event,action,batch,run) {
  const {sensor,windowId,index,label,manualCount}=action;
  const w=effective(run,batch).find(w=>w.id===windowId);
  if(!w || !Object.hasOwn(labels,sensor) || !labels[sensor].includes(label)) throw new Error('Select a valid observation and label.');
  Object.assign(event,{sensor,windowId,label});
  if(sensor==='eyes') {
    if(!Number.isInteger(index) || index<0 || index>=w.detections.length) throw new Error('Choose a detection in this frame.');
    if(!Number.isInteger(manualCount) || manualCount<0 || manualCount>12) throw new Error('Verify the number of visible chicks, from 0 to 12.');
    if(label==='Chick' && manualCount===0) throw new Error('A confirmed chick requires at least one visible chick.');
    Object.assign(event,{index,score:w.detections[index],previousCount:w.manualCount,manualCount:label==='Unsure'?w.manualCount:manualCount});
  } else {
    if(w.fanMasked) throw new Error('Fan-masked clips cannot be labeled.');
    Object.assign(event,{score:w.distressScore,previousDistress:w.distress,distress:label==='Unsure'?w.distress:label==='Distress'});
  }
}
export function queue(rows,sensor,current,proposed) {
  const items=[];
  for(const w of rows) {
    if(sensor==='ears' && w.fanMasked) continue;
    const scores=sensor==='eyes'?w.detections:[w.distressScore];
    scores.forEach((score,index)=>{
      const changed=proposed!=null && (score>=current)!==(score>=proposed);
      const distance=Math.min(Math.abs(score-current),Math.abs(score-(proposed??current)));
      const low=sensor==='eyes' ? score < .70 : distance<=.15;
      items.push({w,index,score,changed,low,distance});
    });
  }
  return items.sort((a,b)=>Number(b.changed)-Number(a.changed)||Number(b.low)-Number(a.low)||a.distance-b.distance);
}
export function verdict(sensor,rows,{active:a,proposal:p,curve}) {
  if(!p && curve) return ['More evidence needed','Include both distress and non-distress recordings without fan noise. No threshold can be approved yet.','warn'];
  if(sensor==='eyes') {
    if(!p) return ['Frozen counts',`${a.exact} of ${a.n} exact. ${a.n-a.exact} counts differed from the reviewer. No tuning in this cycle.`,'plain'];
    let better=0, worse=0;
    for(const w of rows) {
      const error=t=>Math.abs(countAt(w,t)-w.manualCount);
      const delta=error(p.threshold)-error(a.threshold);
      if(delta<0) better++; else if(delta>0) worse++;
    }
    const amount = a.value>0 ? pct((a.value-p.value)/a.value) : '0%';
    const heading = worse && better ? 'Mixed results' : worse ? 'Worse' : better ? 'Better' : 'No change';
    const change = p.value<a.value ? `${amount} less counting error` : p.value>a.value ? 'More counting error' : 'Same average error';
    return [`${heading} · ${change}`,`Exact counts: ${a.exact} → ${p.exact} of ${a.n}. ${better} improved, ${worse} worsened, ${a.n-better-worse} unchanged. ${worse?'Check the worse frames before deciding.':better?'The proposed cutoff matched human counts more closely.':'There is no counting benefit to switching.'}`,worse?'warn':better?'good':'plain'];
  }
  const safe = x=>x.recall!=null && x.recall>=.85;
  if(!p) return [a.recall==null?'Recall unavailable':safe(a)?'Recall meets the 85% minimum':'Below the 85% minimum',`${a.fn} missed distress clips. ${a.fp} false alarms. Settings are frozen.`,safe(a)?'plain':'warn'];
  const mixed = (p.fn<a.fn && p.fp>a.fp)||(p.fn>a.fn && p.fp<a.fp);
  const title=mixed?'Mixed results':p.fn===a.fn && p.fp===a.fp?'No change':p.fn<=a.fn && p.fp<=a.fp?'Better':'Check the trade-off';
  return [title,`Missed distress: ${a.fn} → ${p.fn}. False alarms: ${a.fp} → ${p.fp}. Recall: ${pct(a.recall)} → ${pct(p.recall)}. ${safe(a)?'Both meet the 85% minimum.':'Only the proposal meets the 85% minimum.'}`,mixed?'warn':title==='Better'?'good':'plain'];
}

import {createRun,transition,simulate,analyze,latest,reviewed,canAdvance,configuration,stages,sensors,floor} from './engine.js';
import {draw,metric,cutoff} from './plot.js';

import {effective,pct} from './evidence.js';
import {showEvidence,clearPreview} from './review.js';

const $ = id => document.getElementById(id);
const key = 'thermohuddle-calibration:study:v1';
const exampleID = 'EXAMPLE-ONLY';
let practice = transition(createRun(true), {type:'imported', data:simulate()});
let study, simulated = true, sensor = 'eyes', history = false, chartData, saved;
const run = () => simulated ? practice : study;
const name = s => s === 'eyes' ? 'Eyes' : 'Ears';
const escape = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function tell(text='',error=false) {
  $('message').className = error ? 'error' : '';
  $('message').textContent = text;
}
function report(e) {
  tell(e.name === 'QuotaExceededError' ? 'Browser storage is full. Back up now. This change was not saved.' : e.message,true);
  $('message').scrollIntoView({block:'nearest'});
}
function loadStudy() {
  try {
    saved = localStorage.getItem(key);
    study = saved === null ? createRun(false) : JSON.parse(saved);
    if (![1,2,3].includes(study.cycle) || !Array.isArray(study.batches) || !Array.isArray(study.events) ||
      !study.config || (study.cycle > 1 && (!study.frozen || sensors.some(s=>study.config[s] !== study.frozen[s])))) {
      throw new Error('Inconsistent records');
    }
    $('study').disabled=false;
    return true;
  } catch {
    $('study').disabled=true;
    tell('Study storage is unavailable or inconsistent. Do not clear site data. Check browser storage permissions or your backup.',true);
    return false;
  }
}
function download(filename, payload) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url; link.download=filename; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
async function apply(action, original=run()) {
  const commit = () => {
    if (original !== run()) throw new Error('Workspace changed. Check the active batch and try again.');
    const result = transition(original, action);
    if (simulated) practice=result;
    else {
      if (localStorage.getItem(key)!==saved) throw new Error('Study changed in another tab. Reload before continuing.');
      const serialized=JSON.stringify(result);
      localStorage.setItem(key,serialized);
      saved=serialized;
      study=result;
    }
    if(action.type!=='label') $('note').value='';
    render();
  };
  if (!simulated && navigator.locks) await navigator.locks.request(key,commit);
  else commit();
}
function protocol(r) {
  $('protocol').innerHTML=simulated ? '<div class="notice"><strong>Simulated practice</strong>Try a review with 12 virtual chicks. Changes stay out of your study and reset on reload.</div>' :
    `<div class="stages">${[1,2,3].map(c=>`<div class="stage ${c===r.cycle?'current':''}" ${c===r.cycle?'aria-current="step"':''}><b>${c}</b><strong>${stages[c]}</strong><small>12 chicks · ${c<r.cycle?'Complete':c===1?'Review':r.frozen?'Frozen':'Locked'}</small></div>`).join('')}</div>`;
}
function renderHistory(r) {
  const records = [...r.events].reverse();
  $('ledger').innerHTML=`<h2>${simulated?'Practice':'Study'} records</h2><p>${records.length ? 'Most recent first. Backups include all study batches and decisions.' : 'No decisions yet. Import a batch to start the study.'}</p>` + records.map(e=>{
    if(e.type==='label') {
      const what=e.sensor==='eyes'?`Box #${e.index+1} · count ${e.previousCount} → ${e.manualCount}`:`Distress ${e.previousDistress?'yes':'no'} → ${e.distress?'yes':'no'}`;
      return `<article class="entry"><time>${new Date(e.time).toLocaleString()}</time><div><strong>${name(e.sensor)} · ${escape(e.label)} · ${pct(e.score)}</strong><p>${stages[e.cycle]} · ${escape(e.batchId)} / ${escape(e.windowId)} · ${escape(e.reviewer)}</p><p>${what}</p></div></article>`;
    }
    const heading = e.sensor ? `${name(e.sensor)} ${e.type}` : e.type==='advance'? `Entered cycle ${e.cycle+1} · settings frozen` : 'Batch loaded';
    return `<article class="entry"><time>${new Date(e.time).toLocaleString()}</time><div><strong>${heading}</strong><p>${stages[e.cycle]} · ${escape(e.batchId)}${e.reviewer ? ' · '+escape(e.reviewer):''}</p>${e.proposal?`<p>Current ${cutoff(e.active.threshold)}, proposed ${cutoff(e.proposal.threshold)} · ${e.sensor==='eyes'?'MAE':'F1'} ${metric(e.sensor,e.proposal.value)}${e.sensor==='ears'?' · Recall '+metric('ears',e.proposal.recall):''}</p>`:''}${e.results ? `<p>Frozen MAE ${metric('eyes',e.results.eyes.value)} · F1 ${metric('ears',e.results.ears.value)} · Recall ${metric('ears',e.results.ears.recall)}</p>` : ''}${e.note?`<p>${escape(e.note)}</p>`:''}</div></article>`;
  }).join('');
}
function paint() {
  if (chartData && !$('workspace').hidden) draw($('chart'), ...chartData);
}
new ResizeObserver(paint).observe($('chart'));
function analysis(r,batch) {
  const locked = r.cycle>1, audio = sensor==='ears';
  const decision=reviewed(r,sensor);
  const rows=effective(r,batch);
  const result = analyze(sensor,rows,decision?.active.threshold ?? r.config[sensor],locked);
  const {active:a,proposal:p}=result;
  const sample=p ?? a;
  const metricName=audio?'F1':'MAE';
  const display = x=>metric(sensor,x);
  for (const s of sensors) $(s).setAttribute('aria-pressed',s===sensor);
  $('metric').textContent = (audio?'Distress F1':'Mean absolute error')+(locked?' over time':' by threshold');
  $('detail').textContent = (audio ? `${a.n} scored windows · ${a.masked} fan-masked excluded. ` : `${a.n} verified counts · Lower error is better. `) + (locked?'Cumulative results at the frozen cutoff.':audio?'Higher is better.':'');
  chartData=[sensor,result,rows]; paint();
  showEvidence({run:r,batch,rows,sensor,result,decision,onSave:apply,notify:tell});
  const stat = (key,value)=>`<div><small>${key}</small><strong>${value}</strong></div>`;
  $('stats').innerHTML = stat(locked?`Frozen ${metricName}`:`Baseline ${metricName}`, display(a.value)) +
    (p ? stat(`Proposed ${metricName}`,display(p.value)):'') + (audio ? stat('Recall',display(sample.recall))+stat('Precision',display(sample.precision))+stat('Missed',sample.fn) : stat('Exact counts',`${sample.exact} / ${sample.n}`));
  const values = (label,n)=>`<div><span>${label}</span><strong>${cutoff(n)}</strong></div>`;
  let explanation = locked ? 'Evaluation only. Both thresholds remain fixed at the cycle 1 settings.' : !p ? 'Import both distress and non-distress labels outside fan-masked windows to enable review.' : audio ? 'Highest F1 with at least 85% distress recall.' : 'Lowest average count error against manual observations.';
  if (locked && audio && (a.recall===null || a.recall<floor)) explanation += a.recall===null ? ' Recall unavailable: no unmasked distress labels.' : ' Warning: recall is below 85%.';
  $('proposal').innerHTML=`<h2>${locked?'Frozen threshold':decision?'Reviewed threshold':'Threshold review'}</h2><div class="values">${values(locked?'Locked cutoff':decision?'Before review':'Current',a.threshold)}${p?values('Proposed',p.threshold):''}</div><p>${explanation}</p>`;
  $('review').hidden = locked || !!decision || !p;
  $('verdict').innerHTML='';
  if (decision) {
    const other = audio?'eyes':'ears';
    $('verdict').innerHTML=`<strong>${decision.type==='approved'?'Approved':'Rejected'} by ${escape(decision.reviewer)}</strong><p>Active cutoff: ${cutoff(r.config[sensor])}</p>`;
    if (!reviewed(r,other)) {
      const button = document.createElement('button'); button.textContent=`Review ${name(other)}`;
      button.onclick=()=>$(other).click(); $('verdict').append(button);
    } else if(!canAdvance(r) && !simulated) $('verdict').insertAdjacentHTML('beforeend','<p>Import a new batch to review again.</p>');
  }
}
function render() {
  const r=run(), batch=latest(r);
  $('title').textContent=history?'Decision history':r.cycle>1?`${stages[r.cycle]} results`:'Calibration review';
  for(const [id,selected] of Object.entries({practice:simulated,study:!simulated,desk:!history,history})) $(id).setAttribute('aria-pressed',selected);
  protocol(r);
  $('workspace').hidden=history; $('ledger').hidden=!history;
  if(history || !batch) clearPreview();
  if(history) return renderHistory(r);
  $('batch').textContent=batch ? (simulated?'Practice batch':`Batch ${batch.batchId}`) : `Cycle ${r.cycle} · ${stages[r.cycle]}`;
  $('description').textContent=batch ? `${batch.windows.length} labeled windows · 12 ${simulated?'virtual ':''}chicks`+(simulated?'':` · Cycle ${r.cycle} of 3`) : '36 chicks across three separate cohorts of 12.';
  $('load').textContent=simulated?'New simulation':'Import JSON';
  $('load').className=simulated?'':'primary';
  $('export').disabled=r.cycle===1 && !canAdvance(r);
  $('export').title=$('export').disabled?'Approve both sensors on one batch first.':'';
  $('analysis').hidden=!batch; $('blank').hidden=!!batch;
  chartData=null;
  if(batch) analysis(r,batch);
  else $('blank').innerHTML=`<h2>${r.frozen?'Calibration frozen':'Import your first labeled batch'}</h2><p>${r.frozen?`Eyes ${cutoff(r.frozen.eyes)} · Ears ${cutoff(r.frozen.ears)}. Load cycle ${r.cycle} observations for evaluation only.`:'Review both sensors on the same cycle 1 batch before freezing. Use only real, manually labeled observations.'}</p>`;
  $('advance').innerHTML='';
  if (!simulated && r.cycle<3) {
    $('advance').innerHTML=`<p>${r.cycle===1?'Approve both thresholds on one batch to export and freeze.':'Import validation data before replication. Thresholds stay frozen.'}</p><button id="next" ${canAdvance(r)?'':'disabled'}>${r.cycle===1?'Freeze and start cycle 2':'Start cycle 3'}</button>`;
    $('next').onclick=()=>openAdvance(r);
  }
}

function switchView(isPractice, showHistory=false) {
  if (!isPractice && !loadStudy()) return;
  if(isPractice!==simulated) {sensor='eyes'; $('review').reset();}
  simulated=isPractice; history=showHistory; tell(); render();
}
$('practice').onclick=()=>switchView(true,history);
$('study').onclick=()=>switchView(false,history);
$('desk').onclick=()=>switchView(simulated);
$('history').onclick=()=>switchView(simulated,true);
for(const s of sensors) $(s).onclick=()=>{sensor=s; $('note').value=''; tell(); render();};
$('load').onclick=async()=>{
  if(!simulated) { $('file').click(); return; }
  try {
    await apply({type:'imported',data:simulate(117+practice.batches.length)});
    tell('New simulated batch loaded.');
  } catch(e) { report(e); }
};
$('file').onchange=async()=>{
  const file=$('file').files[0], original=run(); $('file').value='';
  if (!file || simulated) return;
  $('load').disabled=true;
  try {
    if(file.size>1048576) throw new Error('File exceeds 1 MiB. Split it into smaller batches.');
    const data=JSON.parse(await file.text());
    if (data?.batchId===exampleID) throw new Error('The example is synthetic. Use real observations for the study.');
    await apply({type:'imported',data},original);
    tell('Batch saved in this browser. Back up your study regularly.');
  } catch(e) {report(e instanceof SyntaxError?new Error('Invalid JSON. Check the Hermes example and try again.'):e);}
  finally { $('load').disabled=false; }
};
$('review').onsubmit=async e=>{
  e.preventDefault();
  if(!e.submitter) return;
  const type=e.submitter.value;
  try {
    await apply({type,sensor,batchId:latest(run()).batchId,reviewer:$('reviewer').value,note:$('note').value});
    tell(`${name(sensor)} ${type}. ${type==='rejected'?'The previous cutoff is unchanged.':''}`);
  } catch(err) { report(err); }
};
function openAdvance(r) {
  $('question').textContent=r.cycle===1?'Freeze calibration?':'Begin replication?';
  $('consequence').textContent=`Eyes ${cutoff(r.config.eyes)} and Ears ${cutoff(r.config.ears)} will stay frozen. You cannot return to cycle ${r.cycle}. Download a backup first.`;
  $('proceed').textContent=`Start cycle ${r.cycle+1}`;
  $('sign').value=$('reviewer').value;
  $('freeze').onsubmit=async e=>{
    e.preventDefault(); $('confirm').close();
    try {
      await apply({type:'advance',reviewer:$('sign').value,batchId:latest(r).batchId},r);
      tell(`Cycle ${study.cycle} started. Calibration is frozen.`);
    } catch(err) {report(err);}
  };
  $('confirm').showModal();
}
$('cancel').onclick=()=>$('confirm').close();
$('backup').onclick=()=>{
  if (!simulated && localStorage.getItem(key)!==saved) { tell('Reload to back up the latest study.',true); return; }
  if (simulated && !loadStudy()) return;
  const exportedAt=new Date().toISOString();
  download(`thermohuddle-records-${exportedAt.replaceAll(':','-')}.json`,{schema:'thermohuddle.records.v1',exportedAt,study,practice});
  tell('Backup requested. Check your downloads for the file containing study and separate practice records.');
};
$('export').onclick=()=>{
  try {
    if(!simulated && localStorage.getItem(key)!==saved) throw new Error('Reload to export the latest settings.');
    download(`thermohuddle-${simulated?'SIMULATED':'cycle-'+study.cycle}-config.json`,configuration(run()));
    tell(simulated?'Simulated configuration only. Do not use for the study.':'Configuration download requested. No devices were changed.');
  } catch(e){report(e);}
};
window.addEventListener('storage',event=>{
  if(event.key!==key && event.key!==null) return;
  $('confirm').close(); $('review').reset();
  if(loadStudy()) {render();tell('Study changed in another tab. Review the updated records.');}
  else {simulated=true;render();}
});
$('metrics').ontoggle=()=>{if($('metrics').open) paint();};
loadStudy(); render();

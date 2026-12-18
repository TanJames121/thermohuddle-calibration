import {queue, labels, pct, countAt, verdict} from './evidence.js';
import {illustration, syntheticClip} from './practice.js';

const $=id=>document.getElementById(id);
const files=new Map();
let currentBatch='',currentView='',url,position=0,filter='priority';
export function clearPreview() {
  $('evidence').querySelector('audio')?.pause();
  if(url) URL.revokeObjectURL(url);
  url=null;
  $('evidence').replaceChildren();
}
function fileKey(w,sensor) {return `${sensor}/${w.id}`;}
function attach(list,rows) {
  const valid=new Set(rows.map(w=>w.id));
  const additions=new Map();
  for (const f of list) {
    const ext=f.name.split('.').pop().toLowerCase();
    const id=f.name.slice(0,-ext.length-1);
    const kind=['jpg','jpeg','png','webp'].includes(ext)?'eyes':['mp3','wav','ogg','m4a'].includes(ext)?'ears':null;
    if(!kind || !valid.has(id)) continue;
    if(!f.size || f.size>25*1024*1024) throw new Error('Use nonempty media files up to 25 MiB each.');
    const key=fileKey({id},kind);
    if(additions.has(key)) throw new Error('Choose only one file for each window and sensor.');
    additions.set(key,f);
  }
  if(!additions.size) throw new Error('No matches. Use the window ID as the filename, e.g. '+rows[0].id+'.jpg or '+rows[0].id+'.wav.');
  for(const [key,f] of additions) files.set(key,f);
  return `${additions.size} matched, ${list.length-additions.size} ignored. Files stay on this device.`;
}
function showMedia(item,practice,eyes,original,source) {
  const {w,index,score}=item;
  const target=$('preview');
  let boxes=w.boxes;
  if(!practice && !source) {
    target.textContent=`Attach ${w.id}.${eyes?'jpg':'wav'} to review this ${eyes?'frame':'clip'}.`;
    return;
  }
  if(practice && eyes) {
    const scene=illustration(w,original.manualCount,index);
    boxes=scene.boxes; target.innerHTML=scene.svg;
  } else {
    const media=document.createElement(eyes?'img':'audio');
    if(eyes) media.alt=`Camera frame ${w.id}`;
    else {media.controls=true; media.preload='metadata';media.setAttribute('aria-label',`Recording ${w.id}`);}
    media.onerror=()=>{
      if(!media.isConnected) return;
      target.textContent='Cannot open this file. Check the format and attach it again.';
      if($('saveLabel')) $('saveLabel').disabled=true;
    };
    url=URL.createObjectURL(practice?syntheticClip(original.distress):source);
    media.src=url; target.append(media);
  }
  if(eyes && boxes) {
    const [left,top,right,bottom]=boxes[index];
    const box=document.createElement('div'); box.className='detection';
    Object.assign(box.style,{left:`${left*100}%`,top:`${top*100}%`,width:`${(right-left)*100}%`,height:`${(bottom-top)*100}%`});
    const caption=document.createElement('span');caption.textContent=`#${index+1} · ${pct(score)}`;
    if(top<.1) caption.style.top='0';
    if(left>.68) caption.style.right='0';
    box.append(caption);target.append(box);
  }
}
export function showEvidence({run,batch,rows,sensor,result,decision,onSave,notify}) {
  clearPreview();
  const practice=run.cycle===0, eyes=sensor==='eyes', locked=run.cycle>1;
  const batchKey=`${run.cycle}/${batch.batchId}`;
  if(!practice && currentBatch!==batchKey) {currentBatch=batchKey; files.clear();}
  const view=`${batchKey}/${sensor}`;
  if (currentView!==view) {position=0;filter='priority';currentView=view;}
  const {active:a,proposal:p}=result;
  const [heading,copy,tone]=verdict(sensor,rows,result);
  $('summary').className=tone;
  $('summary').innerHTML=`<h2>${heading}</h2><p>${copy}</p>`;
  const all=queue(rows,sensor,a.threshold,p?.threshold);
  const annotations=new Map();
  for(const e of run.events) if(e.type==='label' && e.batchId===batch.batchId && e.sensor===sensor) annotations.set(`${e.windowId}/${e.index??0}`,e);
  const root=$('evidence');
  function paint() {
    clearPreview();
    const flagged=all.filter(item=>eyes ? item.low : (item.low||item.changed));
    if(!flagged.length && filter==='priority') filter='all';
    const list=filter==='priority'?flagged:filter==='attached'?all.filter(it=>files.has(fileKey(it.w,sensor))):filter==='worse'?all.filter(it=>{
      const error=t=>Math.abs(countAt(it.w,t)-it.w.manualCount);
      return it.changed && error(p.threshold)>error(a.threshold);
    }):all;
    position=Math.max(0,Math.min(position,list.length-1));
    root.innerHTML=`<div class="reviewBar"><h2>${practice?'Practice review':'End-of-day review'}</h2>${practice?'':`<button id="attach">Attach media</button><input type="file" multiple hidden id="mediaFiles" accept=".jpg,.jpeg,.png,.webp,.wav,.mp3,.ogg,.m4a">`}</div>
      <p class="hint">${eyes?'Review detections strictly below 70% confidence first. Switch to All to inspect every box. A box score is not overall accuracy.':'Changed calls first, then clips within 15 percentage points of a cutoff. Fan noise excluded.'}</p>
      <div class="reviewBar choices"><select id="filter" aria-label="Review filter"><option value="priority" ${flagged.length?'':'disabled'}>Priority (${flagged.length})</option>${eyes && p?'<option value="worse">Worse counts</option>':''}${practice?'':'<option value="attached">Attached only</option>'}<option value="all">All (${all.length})</option></select><div class="pager"><button id="previous" aria-label="Previous case" ${position===0?'disabled':''}>Prev</button><span>${list.length?position+1:0} / ${list.length}</span><button id="forward" aria-label="Next case" ${position>=list.length-1?'disabled':''}>Next</button></div></div>`;
    $('filter').value=filter;
    $('filter').onchange=e=>{filter=e.target.value;position=0;paint();$('filter').focus();};
    $('previous').onclick=()=>{position--;paint();$('previous').focus();};
    $('forward').onclick=()=>{position++;paint();$('forward').focus();};
    if(!practice){
      $('attach').onclick=()=>$('mediaFiles').click();
      $('mediaFiles').onchange=e=>{
        try {const msg=attach(e.target.files,rows);position=0;filter='attached';paint();notify(msg);}
        catch(err){notify(err.message,true);}
      };
    }
    if(!list.length) {
      root.insertAdjacentHTML('beforeend',`<p>${!all.length?'No eligible detections or clips.':filter==='attached'?'No matching media for this sensor. Attach files named by window ID.':'No counts got worse.'}</p>`);
      return;
    }
    const item=list[position],{w,index,score}=item;
    const original=batch.windows.find(b=>b.id===w.id);
    const media=practice?null:files.get(fileKey(w,sensor));
    const saved=annotations.get(`${w.id}/${index}`);
    const pred=t=>eyes?(score>=t?'Count':'Ignore'):(score>=t?'Distress':'Not distress');
    const comparison=pred(a.threshold)+(p?' → '+pred(p.threshold):locked?' (frozen cutoff)':' (current cutoff)');
    const truth=eyes?`Whole frame: ${countAt(w,a.threshold)}${p?' → '+countAt(w,p.threshold):''} counted. Human count: ${w.manualCount}.`:`Human label: ${w.distress?'Distress':'Not distress'}.`;
    const description=practice?(eyes?'Simulated illustration, not a camera image.':'Synthetic tones for practice, not recorded chick calls.'):media?(eyes && !w.boxes?'Use the printed box number. No coordinates supplied.':'Local file · not included in backup.'):'Choose files named by window ID.';
    root.insertAdjacentHTML('beforeend',`<div id="preview" class="${eyes?'frame':'sound'}"></div><p class="hint">${description}</p>
      <div class="caseCopy"><strong>${w.id} · ${eyes?'Box #'+(index+1):'Distress score'} · ${pct(score)}</strong><p>${comparison}. ${truth}</p><p id="lastLabel"></p></div>`);
    if(saved) $('lastLabel').textContent=`Saved: ${saved.label} · ${saved.reviewer}`;
    showMedia(item,practice,eyes,original,media);
    if(locked || decision) {root.insertAdjacentHTML('beforeend',`<p>${locked?'Frozen cycle':'Threshold already reviewed'} · read-only evidence.</p>`);return;}
    if(!practice && !media) return;
    root.insertAdjacentHTML('beforeend',`<form id="labelForm"><fieldset><legend>${eyes?'What is inside this box?':'Do you hear distress?'}</legend><div class="labelOptions">${labels[sensor].map((value,i)=>`<label><input type="radio" required name="choice" value="${value}" ${saved?.label===value?'checked':''}><span>${value}</span></label>`).join('')}</div></fieldset>
      <div class="editRow">${eyes?`<label>Visible chicks in frame<input id="manual" type="number" min="0" max="12" required value="${w.manualCount}"></label>`:''}<label>Reviewer<input id="initials" maxlength="60" placeholder="Initials" required></label><button id="saveLabel">Save label</button></div>
      <p class="hint">${eyes?'Check the total yourself. Marking a hand does not automatically subtract a chick.':'Your label updates the comparison.'} Unsure keeps the current reference.</p></form>`);
    $('initials').value=$('reviewer').value;
    $('initials').oninput=()=>{$('reviewer').value=$('initials').value;};
    $('reviewer').oninput=()=>{if($('initials'))$('initials').value=$('reviewer').value;};
    $('labelForm').onsubmit=async e=>{
      e.preventDefault();
      const label=new FormData(e.currentTarget).get('choice');
      $('saveLabel').disabled=true;
      try {
        await onSave({type:'label',sensor,batchId:batch.batchId,windowId:w.id,index,label,reviewer:$('initials').value,manualCount:eyes?$('manual').valueAsNumber:undefined},run);
        notify('Label saved. Check the updated comparison before approving a threshold.');
      } catch(err) {notify(err.message,true);if($('saveLabel'))$('saveLabel').disabled=false;}
    };
  }
  paint();
}

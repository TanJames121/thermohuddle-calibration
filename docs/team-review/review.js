import {mountSoundReview,stopSelection} from './sound-review.js';
const $=id=>document.getElementById(id);
$('guideButton').onclick=()=>$('guide').showModal();
$('guideClose').onclick=()=>$('guide').close();
const titles={normal:'Normal',distress:'Distress',noise:'Background',mixed:'Mixed',uncertain:'Uncertain'};
const schema='thermohuddle.model4.dataset.v1';
const payload=()=>({schema,clips,attribution});
const whole=kind=>[{start:0,end:5,kind}];
const category=({marks})=>!marks.length?'pending':marks.length===1 && marks[0].start===0 && marks[0].end===5?marks[0].kind:'mixed';
const audio=$('audio');

const attribution="Changhong Wang, Emmanouil Benetos, Shuge Wang and Elisabetta Versace (2022). Chick Call Dataset v1.0. Zenodo. https://doi.org/10.5281/zenodo.6655837 · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ Five-second excerpts, renamed, mixed to mono and resampled to 16 kHz.";
const expected='9baf4e06979e9b8e79d5d077d64f652367a587815777e2ed5a2e288e2a9d438c';
let clips=[],at=0,screen,editing=false,segments=null,changed=false,source;
function message(s=''){
  $('messageBox').textContent=s;
  $('messageBox').hidden=!s;
}
function stop(){
  stopSelection();
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if(source)URL.revokeObjectURL(source);
  source=null;
  $('editor').replaceChildren();
}
function show(id){
  stop();
  message();
  screen=id;
  for(const section of document.querySelectorAll('main>section'))section.hidden=section.id!==id;
  $('privacy').hidden=id==='listen'||id==='working';
  window.scrollTo(0,0);
}

function waveform(bytes){
  const pcm=new Int16Array(bytes.buffer,44);
  const canvas=$('wave'),ctx=canvas.getContext('2d'),mid=canvas.height/2;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#99e6c5';
  const step=pcm.length/canvas.width;
  for(let x=0;x<canvas.width;x++){
    let peak=0;
    for(let i=Math.floor(x*step);i<Math.floor((x+1)*step);i++)peak=Math.max(peak,Math.abs(pcm[i]));
    const h=Math.max(1,mid*Math.sqrt(peak/32768));
    ctx.fillRect(x,mid-h,1,2*h);
  }
}
function timing(){
  $('time').textContent=audio.currentTime.toFixed(1)+' / 5 s';
  $('cursor').style.left=Math.min(100,audio.currentTime*20)+'%';
  $('playLabel').textContent=!audio.paused?'Pause':audio.currentTime>0&&!audio.ended?'Resume':'Play';
}
for(const e of ['timeupdate','play','pause','ended'])audio.addEventListener(e,timing);
function play(){
  if(!audio.paused){audio.pause();return;}
  const current=source;
  $('playerNote').textContent='';
  audio.play().catch(()=>{if(current===source)$('playerNote').textContent='Press Play to listen.';});
}
$('play').onclick=play;
function listen(i,edit=false){
  show('listen');
  if(document.activeElement.matches('[data-kind],#skip,#previous'))$('play').focus({preventScroll:true});
  at=i;
  editing=edit;
  changed=false;
  segments=null;
  $('single').hidden=false;
  $('mixed').hidden=true;
  const c=clips[i];
  $('position').textContent='Clip '+(at+1)+' of '+clips.length;
  $('bar').max=clips.length;
  $('bar').value=clips.filter(c=>c.marks.length).length;
  $('previous').disabled=at===0;
  $('skip').textContent=edit?'Return':'Skip';
  $('playerNote').textContent='';
  document.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===category(c))));
  const bytes=Uint8Array.from(atob(c.wav_base64),ch=>ch.charCodeAt(0));
  waveform(bytes);
  source=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
  audio.src=source;
  timing();
  if($('auto').checked)play();
}
function advance(marks){
  const i=at;
  if(marks){
    marks=checkedMarks(marks);
    clips[i].marks=marks;
    clips[i].label_source=segments?'interval':'quick';
  }
  segments=null;
  changed=false;
  const next=editing?-1:clips.findIndex((c,j)=>j>i&&!c.marks.length);
  if(next>=0)listen(next);
  else home();
  persist(i);
}
function choose(kind){
  if(screen!=='listen'||segments)return;
  const c=clips[at],isMixed=category(c)==='mixed';
  if(kind!=='mixed'){
    if(isMixed&&!confirm('Replace the marked ranges with one whole-clip label?'))return;
    advance(whole(kind));
    return;
  }
  audio.pause();
  $('single').hidden=true;
  $('mixed').hidden=false;
  segments=isMixed?structuredClone(c.marks):[];
  $('done').disabled=!segments.length;
  mountSoundReview({file:new Blob([Uint8Array.from(atob(c.wav_base64),ch=>ch.charCodeAt(0))],{type:'audio/wav'}),
    host:$('editor'),player:audio,label:{segments},lab:true,compact:true,rec:{key:'clip'},
    commitTap:({segments:next})=>{
      if(!segments||clips[at]!==c)return false;
      segments=next;
      changed=true;
      $('done').disabled=!segments.length;
      return true;
    }});
}
$('done').onclick=()=>{if(segments?.length)advance(segments);};
const discard=()=>!changed||confirm('Discard the unsaved ranges for this clip?');
$('back').onclick=()=>{if(discard())listen(at,editing);};
$('pause').onclick=()=>{
  if(!discard())return;
  segments=null;changed=false;
  home();persist(at);
};
$('skip').onclick=()=>advance();
$('previous').onclick=()=>{if(at>0)listen(at-1);};
document.querySelectorAll('[data-kind]').forEach(b=>b.onclick=e=>{if(e.detail<2)choose(b.dataset.kind);});
document.addEventListener('keydown',e=>{
  if($('guide').open || e.target.matches('button:focus-visible') && e.code==='Space')return;
  if(screen!=='listen'||segments||e.ctrlKey||e.altKey||e.metaKey||e.target.matches('input,select,textarea'))return;
  const kind=['normal','distress','noise','mixed','uncertain'][Number(e.key)-1];
  if(!kind&&e.code!=='Space')return;
  e.preventDefault();
  if(e.repeat)return;
  if(kind)choose(kind);
  else play();
});

function download(blob,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
const json=(data,name)=>download(new Blob([JSON.stringify(data)],{type:'application/json'}),name+'.json');

function checkedMarks(marks) {
  if (!Array.isArray(marks) || marks.length > 50) {
    throw new Error('Invalid ranges');
  }
  const out = [];
  let prevEndMs = 0;
  for (let i = 0; i < marks.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(marks, i)) {
      throw new Error('Invalid ranges');
    }
    const mark = marks[i];
    if (!mark || typeof mark !== 'object' || Array.isArray(mark)) {
      throw new Error('Invalid ranges');
    }
    const { start, end, kind } = mark;
    if (
      kind !== 'normal' &&
      kind !== 'distress' &&
      kind !== 'noise' &&
      kind !== 'uncertain'
    ) {
      throw new Error('Invalid ranges');
    }
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end > 5
    ) {
      throw new Error('Invalid ranges');
    }
    const startMs = Math.round(start * 1000);
    const endMs = Math.round(end * 1000);
    if (
      startMs / 1000 !== start ||
      endMs / 1000 !== end ||
      startMs < prevEndMs ||
      endMs - startMs < 100
    ) {
      throw new Error('Invalid ranges');
    }
    prevEndMs = endMs;
    out.push({ start: startMs / 1000, end: endMs / 1000, kind });
  }
  return out;
}

// The published corpus stays read-only. Only marks and navigation go into browser storage.
const key='thermohuddle.team-review.v1.'+expected;
let last=null,autosave=true;
function warn(reason){
  autosave=false;
  $('saved').textContent='Autosave off';
  $('warning').hidden=false;
  $('warning').textContent=reason+' Pause and download a backup before leaving.';
}
function persist(){
  if(!autosave)return;
  try{
    if(localStorage.getItem(key)!==last)return warn('Another tab changed the draft.');
    const snapshot=JSON.stringify({marks:clips.map(c=>c.marks),sources:clips.map(c=>c.label_source),at,auto:$('auto').checked});
    localStorage.setItem(key,snapshot);
    last=snapshot;
    $('saved').textContent='Saved in this browser';
  }catch{warn('Browser storage is unavailable.');}
}
window.addEventListener('storage',e=>{
  if((e.key===key||e.key===null)&&e.newValue!==last)warn('The draft changed in another tab.');
});
window.addEventListener('beforeunload',e=>{
  if(changed||(!autosave&&clips.some(c=>c.marks.length))){
    e.preventDefault();e.returnValue=true;
  }
});
function restore(marks,sources){
  if(!Array.isArray(marks)||marks.length!==clips.length)throw Error();
  const clean=marks.map(checkedMarks);
  for(const [i,c] of clips.entries()){
    c.marks=clean[i];
    if(!c.marks.length)delete c.label_source;
    else c.label_source=sources?.[i]==='interval'||category(c)==='mixed'?'interval':'quick';
  }
}
function home(){
  show('summary');
  const count=clips.filter(c=>c.marks.length).length;
  const complete=count===clips.length;
  $('totals').textContent=count?count+' of '+clips.length+' labeled':'Review 100 chick clips';
  $('progress').hidden=!count;
  $('progress').value=count;
  $('hint').textContent=complete?'Send audio-model4-labels.json privately to your trainer. It contains only the recordings, audio labels and source details.':
    count?'Continue with the remaining clips, including any you skipped.':'Label five-second recordings only. Eyes photos are reviewed separately. Choose Uncertain if unsure.';
  $('continue').hidden=complete;
  $('continue').textContent=count?'Continue review':'Start review';
  $('save').hidden=!count;
  $('save').classList.toggle('primary',complete);
  $('save').textContent=complete?'Download audio labels (JSON)':'Save audio draft';
  $('manage').hidden=!count;
  $('manage').open=false;
  $('counts').replaceChildren();
  for(const [kind,title] of Object.entries(titles)){
    const n=clips.filter(c=>category(c)===kind).length;
    if(n){
      const item=document.createElement('span');
      item.textContent=n+' '+title;
      $('counts').append(item);
    }
  }
  $('list').replaceChildren(...clips.map((c,i)=>new Option('Clip '+(i+1)+' · '+(titles[category(c)]||'Pending'),i)));
  $('list').value=String(at);
}
$('continue').onclick=()=>listen(!clips[at].marks.length?at:clips.findIndex(c=>!c.marks.length));
$('edit').onclick=()=>listen(Number($('list').value),true);
$('auto').onchange=()=>persist();
$('save').onclick=()=>json(payload(),clips.every(c=>c.marks.length)?'audio-model4-labels':'audio-model4-draft');
$('resumeFile').onclick=()=>$('import').click();
$('import').onchange=async()=>{
  const file=$('import').files[0];
  $('import').value='';
  if(!file)return;
  show('working');
  $('loading').textContent='Checking backup…';
  try{
    if(file.size>30*1024*1024)throw Error();
    const data=JSON.parse(await file.text());
    if(data.schema!==schema||!Array.isArray(data.clips)||data.clips.length!==clips.length)throw Error();
    const marks=data.clips.map((row,i)=>{
      for(const field of ['name','group','split','sha256','source_sha256','wav_base64']){
        if(row[field]!==clips[i][field])throw Error();
      }
      return checkedMarks(row.marks);
    });
    if(clips.some(c=>c.marks.length)&&!confirm('Replace your answers with this backup?'))return home();
    restore(marks,data.clips.map(c=>c.label_source));
    at=0;
    persist();
    home();
  }catch{
    home();
    message('Choose an audio review JSON with the same 100 clips and valid labels. Your answers are unchanged.');
  }
};
$('retry').onclick=()=>location.reload();
async function init(){
  try{
    const response=await fetch(new URL('./clips.json',import.meta.url));
    if(!response.ok)throw Error();
    const bytes=await response.arrayBuffer();
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hex=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    if(hex!==expected)throw Error();
    clips=JSON.parse(new TextDecoder().decode(bytes)).clips;
  }catch{
    $('loading').textContent='Couldn’t load and verify the clips. Check your connection.';
    $('retry').hidden=false;
    return;
  }
  try{
    last=localStorage.getItem(key);
    if(last!==null){
      const draft=JSON.parse(last);
      restore(draft.marks,draft.sources);
      if(Number.isInteger(draft.at)&&clips[draft.at])at=draft.at;
      $('auto').checked=draft.auto!==false;
      $('saved').textContent='Saved in this browser';
    }
  }catch{warn('Couldn’t read the draft. Open an audio backup if you have one.');}
  home();
}
init();

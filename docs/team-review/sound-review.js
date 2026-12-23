export function encodeWav(data) {
  const wav = new DataView(new ArrayBuffer(44+data.length*2));
  const ascii = (p,str) => [...str].forEach((c,i)=>wav.setUint8(p+i,c.charCodeAt(0)));
  ascii(0,'RIFF'); ascii(8,'WAVEfmt '); ascii(36,'data');
  for (const [p,v] of [[4,wav.byteLength-8],[16,16],[24,16000],[28,32000],[40,data.length*2]]) wav.setUint32(p,v,true);
  for (const [p,v] of [[20,1],[22,1],[32,2],[34,16]]) wav.setUint16(p,v,true);
  for (let i=0;i<data.length;i++) {
    const value = Math.min(32767,Math.max(-32768,Math.round(data[i]*32768)));
    wav.setInt16(44+i*2,value,true);
    data[i] = value/32768;
  }
  return {blob:new Blob([wav],{type:'audio/wav'}),data};
}

let selectionPlayer, selectionURL;
export function stopSelection() {
  selectionPlayer?.pause();
  if (selectionURL) URL.revokeObjectURL(selectionURL);
  selectionURL=selectionPlayer=null;
}

export function spectrum(pcm,start,re,im,hann) {
  const n = re.length;
  im.fill(0);
  for(let i=0,j=0;i<n;i++){
    re[j]=(pcm[start+i-n/2]||0)*hann[i];
    let bit=n>>1;
    while(bit && j&bit){j^=bit;bit>>=1;}
    j^=bit;
  }
  for(let step=2;step<=n;step*=2){
    for(let k=0;k<step/2;k++){
      const angle=-2*Math.PI*k/step,c=Math.cos(angle),s=Math.sin(angle);
      for(let a=k;a<n;a+=step){
        const b=a+step/2,u=c*re[b]-s*im[b],v=s*re[b]+c*im[b];
        re[b]=re[a]-u; im[b]=im[a]-v; re[a]+=u; im[a]+=v;
      }
    }
  }
}

// Short-time spectrum from Hann-windowed 16 ms frames, 62.5 Hz per bin.
export function drawAudio(canvas,pcm) {
  const ctx=canvas.getContext('2d'), n=256, width=canvas.width;
  const re=new Float64Array(n), im=new Float64Array(n);
  const hann=Array.from(re,(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(n-1)));
  ctx.fillStyle='#0a302f'; ctx.fillRect(0,0,width,canvas.height);
  for(let x=0;x<width;x++){
    const start=Math.floor(x*pcm.length/width);
    let peak=0;
    for(let i=start;i<(x+1)*pcm.length/width;i++) peak=Math.max(peak,Math.abs(pcm[i]||0));
    ctx.fillStyle='#81e0c2';
    ctx.fillRect(x,41-peak*40,1,Math.max(1,peak*80));
    spectrum(pcm,start,re,im,hann);
    for(let k=0;k<128;k++){
      const f=Math.min(1,Math.max(0,1+20*Math.log10(Math.hypot(re[k],im[k])/64)/85));
      ctx.fillStyle='rgb('+Math.round(8+240*f*f)+','+Math.round(30+192*f)+','+Math.round(42+112*f)+')';
      ctx.fillRect(x,211-k,1,1);
    }
  }
}

export async function mountSoundReview({file,host,player,label,commitTap,rec,lab=false,compact=false}) {
  const panel=document.createElement('details');
  panel.className=lab?'m4Review':'soundReview';
  panel.open=lab;
  panel.innerHTML='<summary>Mark a chirp or listen to a section (<span class="markCount"></span>)</summary><p>Preparing the recording…</p>';
  host.prepend(panel);
  let marks=label?.segments||[];
  const count=panel.querySelector('.markCount');
  count.textContent=marks.length;
  try {
    const ctx=new OfflineAudioContext(1,1,16000);
    const audio=await ctx.decodeAudioData(await file.arrayBuffer());
    if (!panel.isConnected) return;
    if (audio.duration>60 || audio.duration<.1) throw Error('Choose a clip between 0.1 and 60 seconds.');
    const mix=new OfflineAudioContext(1,audio.length,16000);
    const source=mix.createBufferSource();
    source.buffer=audio;
    const high=mix.createBiquadFilter(),low=mix.createBiquadFilter();
    high.type='highpass'; high.frequency.value=1200;
    low.type='lowpass'; low.frequency.value=5500;
    source.connect(high).connect(low).connect(mix.destination);
    source.start();
    const filtered=(await mix.startRendering()).getChannelData(0);
    if (!panel.isConnected) return;
    const pcm=new Float32Array(audio.length);
    for(let channel=0;channel<audio.numberOfChannels;channel++) {
      const data=audio.getChannelData(channel);
      for(let i=0;i<data.length;i++) pcm[i]+=data[i]/audio.numberOfChannels;
    }
    const duration=Math.floor(audio.duration*1000+1e-6)/1000;
    panel.querySelector('p').remove();
    panel.insertAdjacentHTML('beforeend',`
      <p>Drag across the waveform or enter times below. Brighter areas show stronger frequencies, from 0 kHz at the bottom to 8 kHz at the top.</p>
      <div class="soundPlot"><canvas width="800" height="212" aria-label="Waveform and spectrogram of original clip"></canvas><div class="rangeShade"></div><i></i></div>
      <div class="soundTicks"></div>
      <div class="actions"><label>Start (s) <input id="segStart" type="number" step=".001" min="0" value="0"></label>
      <label>End (s) <input id="segEnd" type="number" step=".001" min="0" value="${Math.min(1,duration)}"></label>
      <button id="playSegment">Play original</button><button id="playBand">Play filtered</button><button id="stopSelection">Stop</button><button id="cutWav">Save original WAV excerpt</button></div>
      <p>Listening filter · 1.2–5.5 kHz. Other sounds in this range remain audible. Scoring always uses the original clip.</p>
      <div class="actions"><strong>Mark selection</strong><button data-mark="distress">Distress</button><button data-mark="normal">Normal chirp</button><button data-mark="noise">Background</button><button data-mark="uncertain">Uncertain</button></div>
      <p class="soundMessage" role="status"></p><div class="markList"></div>
      <p>Marks are saved in your report. Answer the whole-clip question below to score this clip once.</p>`);
    if(lab){
      panel.querySelectorAll('[id]').forEach(e=>e.id='m4-'+e.id);
      panel.querySelectorAll('[data-mark]').forEach(e=>{e.dataset.m4Mark=e.dataset.mark;delete e.dataset.mark;});
      panel.querySelectorAll('p')[1].textContent='Listening preview · 1.2–5.5 kHz. Training starts from the original selection and applies a 2.75 kHz high-pass filter.';
      panel.lastElementChild.textContent='Choose a saved range to replay it. Remove it to change its label. Uncertain marks stay in the session and are excluded from training and validation.';
    }
    if(compact){
      panel.querySelector('summary').hidden=true;
      panel.querySelectorAll('p:not(.soundMessage)').forEach(p=>p.hidden=true);
      panel.querySelectorAll('strong, #m4-playBand, #m4-cutWav').forEach(e=>e.hidden=true);
      panel.querySelector('#m4-playSegment').textContent='Play range';
    }
    const el=q=>panel.querySelector(lab && q.startsWith('#')?'#m4-'+q.slice(1):q);
    const plot=el('.soundPlot'), start=el('#segStart'), end=el('#segEnd'), msg=el('.soundMessage');
    drawAudio(el('canvas'),pcm);
    for(let i=0;i<=4;i++){
      const t=document.createElement('span'); t.textContent=+(duration*i/4).toFixed(2)+'s'; el('.soundTicks').append(t);
    }
    start.max=end.max=duration;
    function range(){
      const a=start.valueAsNumber,b=end.valueAsNumber;
      const ok=a>=0 && b<=duration && b-a>=.099999 && !start.validity.stepMismatch && !end.validity.stepMismatch;
      const shade=el('.rangeShade');
      shade.hidden=!ok;
      msg.textContent=ok?'':'Choose at least 0.1 seconds within this clip. Use up to three decimal places.';
      if(!ok) return;
      shade.style.left=a/duration*100+'%'; shade.style.width=(b-a)/duration*100+'%';
      return {start:a,end:b};
    }
    function select(a,b){start.value=a;end.value=b;range();}
    start.oninput=end.oninput=range;
    range();
    const at=e=>Math.round(Math.max(0,Math.min(1,(e.clientX-plot.getBoundingClientRect().left)/plot.clientWidth))*duration*1000)/1000;
    let anchor;
    plot.onpointerdown=e=>{anchor=at(e);plot.setPointerCapture(e.pointerId);};
    plot.onpointermove=e=>{if(anchor!==undefined) select(Math.min(anchor,at(e)),Math.max(anchor,at(e)));};
    plot.onpointerup=plot.onpointercancel=()=>{anchor=undefined;};
    const cursor=el('i');
    if(!lab){
      player.ontimeupdate=()=>cursor.style.left=player.currentTime/duration*100+'%';
      player.onplay=stopSelection;
    }
    function excerpt(samples,r){return encodeWav(samples.slice(Math.round(r.start*16000),Math.round(r.end*16000))).blob;}
    async function play(samples){
      const r=range(); if(!r)return;
      player.pause();stopSelection();
      selectionURL=URL.createObjectURL(excerpt(samples,r));
      const active=selectionPlayer=new Audio(selectionURL);
      active.ontimeupdate=()=>cursor.style.left=(r.start+active.currentTime)/duration*100+'%';
      try{await active.play();}catch{if(active===selectionPlayer) msg.textContent='Playback unavailable.';}
    }
    el('#playSegment').onclick=()=>play(pcm);
    el('#playBand').onclick=()=>play(filtered);
    el('#stopSelection').onclick=()=>{player.pause();stopSelection();};
    el('#cutWav').onclick=()=>{
      const r=range(); if(!r)return;
      const a=document.createElement('a');
      a.download=rec.key+'-'+r.start+'-'+r.end+'.wav'; a.href=URL.createObjectURL(excerpt(pcm,r));a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1500);
    };
    function list(){
      count.textContent=marks.length;
      el('.markList').replaceChildren();
      marks.forEach((m,i)=>{
        const row=document.createElement('div'), pick=document.createElement('button'),remove=document.createElement('button');
        pick.textContent=m.start+'–'+m.end+' s · '+m.kind; pick.onclick=()=>select(m.start,m.end);
        remove.textContent='Remove';remove.onclick=()=>save(marks.filter((_,j)=>j!==i));
        row.append(pick,remove);el('.markList').append(row);
      });
    }
    async function save(next){
      if(await commitTap({segments:next},false,true)){
        marks=next;list();
        if(lab){msg.textContent=compact?'':'Updated in this tab. Save session JSON to keep your work.';return;}
        msg.textContent=label?.distress===false && next.some(m=>m.kind==='distress') ?
          'Your earlier No conflicts with the marked call. It has been cleared. Confirm the clip below.' :
          'Marks saved. Confirm the whole clip below.';
      }
    }
    panel.querySelectorAll(lab?'[data-m4-mark]':'[data-mark]').forEach(b=>b.onclick=()=>{
      const r=range();if(!r)return;
      if(lab && (roundTime(r.start)!==r.start || roundTime(r.end)!==r.end)){
        msg.textContent='Use up to three decimal places.';return;
      }
      if(lab && marks.some(m=>m.start<r.end && m.end>r.start)){
        msg.textContent='This selection overlaps a mark. Remove it or choose a separate interval.';return;
      }
      if(marks.some(m=>m.start===r.start && m.end===r.end)){
        msg.textContent='This range is already marked. Remove it to change its label.';return;
      }
      save([...marks,{...r,kind:lab?b.dataset.m4Mark:b.dataset.mark}].sort((a,b)=>a.start-b.start));
    });
    list();
    function roundTime(t){return Math.round(t*1000)/1000;}
  }catch(e){if(panel.isConnected)panel.querySelector('p').textContent='Audio tools unavailable. '+e.message;}
}

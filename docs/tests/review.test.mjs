import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRun,transition,simulate,analyze,latest,reviewed,canAdvance,validate} from '../engine.js';
import {effective,queue,verdict} from '../evidence.js';
import {illustration, syntheticClip} from '../practice.js';
const batch={...simulate(),cycle:1};
const fresh=()=>transition(createRun(false),{type:'imported',data:batch});
const act=(r,extra)=>transition(r,{type:'label',sensor:'eyes',reviewer:'JT',windowId:'w5',index:11,label:'Hand',manualCount:11,batchId:latest(r).batchId,...extra});
test('unchanged legacy JSON works; optional normalized boxes cannot drift from score order',()=>{
  validate(batch,1);
  const b=structuredClone(batch),w=b.windows[0];
  w.boxes=illustration(w,w.manualCount,0).boxes;validate(b,1);
  for(const invalid of [[-.1,0,1,1],[.3,.5,.1,.9],[0,0,1,3],[0,.1,.3],null]) {
    w.boxes[0]=invalid; assert.throws(()=>validate(b,1),/boxes/);
  }
  w.boxes=[];assert.throws(()=>validate(b,1),/boxes/);
});
test('practice example: human count wins, possible hand and audio trade-offs visible',()=>{
  const rows=batch.windows, eyes=analyze('eyes',rows,.3,false), ears=analyze('ears',rows,.5,false);
  assert.match(verdict('eyes',rows,eyes).join(' '),/Better.*41.7%.*27 → 34.*10 improved, 0 worsened/);
  assert.match(verdict('ears',rows,ears).join(' '),/Mixed results.*4 → 1.*0 → 5/);
  assert.ok(queue(rows,'eyes',.3,.38)[0].changed);
  assert.ok(queue(rows,'ears',.5,.42).every(it=>!it.w.fanMasked));
  assert.equal(syntheticClip(true).type,'audio/wav');
});
test('human classification alone is not an approval or automatic count subtraction',()=>{
  const r=act(fresh());
  assert.equal(effective(r,batch)[4].manualCount,11);assert.equal(reviewed(r,'eyes'),undefined);
  assert.equal(r.events.at(-1).score,.37); assert.equal(canAdvance(r),false);
  const corrected=act(r,{manualCount:10});
  const rows=effective(corrected,batch);assert.equal(rows[4].manualCount,10);
  assert.equal(batch.windows[4].manualCount,11);
  assert.deepEqual(rows[4].detections,batch.windows[4].detections);
  assert.equal(effective(act(corrected,{label:'Unsure',manualCount:12}),batch)[4].manualCount,10);
  const approved=act(corrected,{type:'approved'});
  assert.deepEqual(approved.events.at(-1).active,analyze('eyes',rows,.3,false).active);
  assert.throws(()=>act(approved));
});
test('audio correction is reflected in constrained approval and survives serialization',()=>{
  const r=act(fresh(),{sensor:'ears',windowId:'w3',label:'Distress'});
  const rows=effective(JSON.parse(JSON.stringify(r)),batch);
  assert.equal(rows[2].distress,true);assert.equal(batch.windows[2].distress,false);
  const approved=act(r,{sensor:'ears',type:'approved'});
  assert.deepEqual(approved.events.at(-1).proposal,analyze('ears',rows,.5,false).proposal);
  assert.ok(approved.events.at(-1).proposal.recall>=.85);
});
test('reject invalid reviews, masked clips and cross-batch changes',()=>{
  for(const options of [{sensor:'ears',windowId:'w1',label:'Distress'},{sensor:'eyes',label:'Distress'},{reviewer:' '},{windowId:'other'},{batchId:'other'},{index:-1},{manualCount:13},{manualCount:NaN},{manualCount:0,label:'Chick'}]) assert.throws(()=>act(fresh(),options));
});
test('frozen cycles expose no corrected thresholds and reject label writes',()=>{
  let r=act(act(fresh(),{type:'approved'}),{type:'approved',sensor:'ears'});
  for (const cycle of [2,3,4]) {
    r=act(r,{type:'advance'});
    r=transition(r,{type:'imported',data:{...batch,cycle,batchId:`frozen-${cycle}`}});
    assert.throws(()=>act(r),/frozen/);assert.throws(()=>act(r,{sensor:'ears',label:'Distress'}),/frozen/);
    const results=analyze('eyes',batch.windows,r.frozen.eyes,true);
    assert.equal(verdict('eyes',batch.windows,results)[0],'Frozen counts');
  }
});
test('eyes review queue enforces strict < 0.70 low-confidence boundary',()=>{
  const rows=[{id:'b1',manualCount:3,detections:[0.699,0.700,0.701],distress:false,distressScore:0.1,fanMasked:false}];
  const items=queue(rows,'eyes',0.40,0.40);
  const byScore=Object.fromEntries(items.map(it=>[it.score,it.low]));
  assert.equal(byScore[0.699],true);
  assert.equal(byScore[0.700],false);
  assert.equal(byScore[0.701],false);
});
test('an aggregate gain can conceal worse frames; ties do not imply a benefit',()=>{
  const rows=[1,1,0].map(manualCount=>({manualCount,detections:[.45]}));
  const result=analyze('eyes',rows,.5,false);
  assert.match(verdict('eyes',rows,result)[0],/Mixed/);
  assert.match(verdict('eyes',rows,analyze('eyes',rows,.4,false))[0],/No change/);
});

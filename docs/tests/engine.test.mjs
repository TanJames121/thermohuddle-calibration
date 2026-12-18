import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRun, validate, simulate, analyze, measure, transition, latest, configuration, canAdvance, reviewed} from '../engine.js';
const example = JSON.parse(readFileSync(new URL('../hermes-example.json',import.meta.url)));
const batch = (cycle=1,batchId=`cycle-${cycle}`)=>({...structuredClone(example),cycle,batchId});
const load = (r,data=batch(r.cycle))=>transition(r,{type:'imported',data});
const act = (r,sensor,type='approved',extra={})=>transition(r,{sensor,type,reviewer:'JT',batchId:latest(r)?.batchId,...extra});
const start = ()=>load(createRun(false));
const ready = ()=>act(act(start(),'eyes'),'ears');
const advance = r=>act(r,null,'advance');

test('Hermes example, count MAE, inclusive threshold and nearest tie',()=>{
  validate(example,1);
  const {active,proposal}=analyze('eyes',example.windows,.3,false);
  assert.equal(active.value,.5);
  assert.equal(proposal.value,0);
  assert.equal(proposal.threshold,.36);
  assert.equal(measure('eyes',example.windows,.39).exact,4);
});
test('F1 and recall exclude fan noise, without excluding those frames from counts',()=>{
  const m=measure('ears',example.windows,.47);
  assert.deepEqual([m.n,m.masked,m.tp,m.fp,m.tn,m.fn,m.recall,m.value],[3,1,2,0,1,0,1,1]);
  assert.equal(measure('eyes',example.windows,.47).n,4);
});
test('higher F1 below 85% recall cannot be approved, including a forged action',()=>{
  const r=load(createRun(false),{...simulate(),cycle:1});
  const {active,proposal,curve}=analyze('ears',latest(r).windows,.5,false);
  assert.ok(active.value>proposal.value && active.recall<.85);
  assert.ok(proposal.recall>=.85);
  assert.equal(proposal.value,Math.max(...curve.filter(x=>x.recall>=.85).map(x=>x.value)));
  const accepted=act(r,'ears','approved',{proposal:active,threshold:.5});
  assert.equal(accepted.config.ears,proposal.threshold);
  assert.equal(reviewed(accepted,'ears').proposal.recall,13/14);
});
test('exactly 85% recall qualifies',()=>{
  const rows = Array.from({length:40},(_,i)=>({distress:i<20,fanMasked:false,distressScore:i<17?.9:i<20?.2:.4}));
  assert.equal(analyze('ears',rows,.5,false).proposal.recall,.85);
});
test('all masked or single-class audio cannot be approved or frozen',()=>{
  for(const overrides of [{fanMasked:true},{distress:true},{distress:false}]) {
    const b=batch(); b.windows.forEach(w=>Object.assign(w,overrides));
    const r=load(createRun(false),b);
    assert.throws(()=>act(r,'ears'),/unmasked/);
    assert.throws(()=>advance(r));
  }
});
test('invalid and cross-cycle imports fail without changing state',()=>{
  const r=start(); const before=structuredClone(r);
  for(const bad of [null,{},batch(2),batch(),{...batch(),chicks:13},{...batch(),windows:[]},{...batch(),config:{eyes:0}}, {...batch(),batchId:'<b>'}]) assert.throws(()=>load(r,bad));
  for(const override of [{manualCount:13},{manualCount:1.5},{detections:[null]},{detections:[-1]},{distress:1},{fanMasked:'false'},{distressScore:NaN},{id:'cam002'}]) {
    const b=batch(1,'new'); Object.assign(b.windows[0],override); assert.throws(()=>load(r,b));
  }
  assert.deepEqual(r,before);
});
test('human approval required on both channels of the same batch',()=>{
  const r=start();
  assert.throws(()=>act(r,'eyes','approved',{reviewer:' '}));
  assert.throws(()=>act(r,'eyes','approved',{batchId:'stale'}));
  const one=act(r,'eyes'); assert.throws(()=>act(one,'eyes'));
  assert.throws(()=>configuration(one)); assert.throws(()=>advance(one));
  assert.equal(canAdvance(act(load(one,batch(1,'second')),'ears')),false);
});
test('rejection retains the existing cutoff with a review trail',()=>{
  const r=start(); const rejected=act(r,'eyes','rejected',{note:'motion blur'});
  assert.deepEqual(rejected.config,r.config);
  assert.equal(rejected.events.at(-1).note,'motion blur');
  assert.throws(()=>advance(act(rejected,'ears')));
});
test('simulation cannot affect or advance the study',()=>{
  const r=createRun(false); const p=act(load(createRun(true),simulate()),'eyes');
  assert.equal(configuration(p).simulated,true); assert.throws(()=>advance(p));
  assert.throws(()=>load(r,simulate())); assert.deepEqual(r,createRun(false));
});
test('validation and replication: evaluate only, immutable thresholds, no rollback',()=>{
  const r=ready(); const original=configuration(r);
  let locked=advance(r);
  for (const cycle of [2,3,4]) {
    assert.equal(locked.cycle,cycle); assert.throws(()=>advance(locked));
    locked=load(JSON.parse(JSON.stringify(locked)));
    assert.throws(()=>load(locked,batch(1,'back')));
    assert.equal(locked.events.at(-1).results.ears.recall,1);
    for(const s of ['eyes','ears']) {
      const scores=analyze(s,latest(locked).windows,locked.config[s],true);
      assert.deepEqual(Object.keys(scores),['active']);
      for(const type of ['approved','rejected']) assert.throws(()=>act(locked,s,type),/frozen/);
    }
    const config=configuration(locked);
    assert.equal(config.frozen,true); assert.deepEqual(config.thresholds,original.thresholds);
    assert.equal(config.approvedFrom,'cycle-1');
    if(cycle<4) locked=advance(locked); else assert.throws(()=>advance(locked));
  }
  assert.throws(()=>validate(batch(5,'c5'),5));
});

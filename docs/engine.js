import {effective,recordLabel,validBoxes} from './evidence.js';
export const sensors = ['eyes', 'ears'];
export const floor = 0.85;
export const stages = ['Practice', 'Calibration', 'Validation', 'Replication', 'Confirmation'];
export const defaults = {eyes: 0.30, ears: 0.50};
const score = n => Number.isFinite(n) && n >= 0 && n <= 1;
const id = s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$/.test(s);
function check(ok, message) { if (!ok) throw new Error(message); }
function fields(obj, keys) {
  return obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k));
}
export function validate(data, cycle) {
  check(fields(data, ['schema','batchId','cycle','chicks','windows']) && data.schema === 'hermes.calibration.v1',
    'Expected a Hermes v1 batch. Download the example to check the fields.');
  check(data.cycle === cycle && [0,1,2,3,4].includes(cycle), 'Wrong cycle. Import a file for the active stage.');
  check(data.chicks === 12 && id(data.batchId), 'Use 12 chicks and a short batchId without spaces.');
  check(Array.isArray(data.windows) && data.windows.length > 0 && data.windows.length <= 5000,
    'Include 1 to 5,000 labeled windows per file.');
  const ids = new Set();
  for (const [i,w] of data.windows.entries()) {
    const bad = `Window ${i+1}: `;
    check(fields(w, ['id','manualCount','detections','distress','distressScore','fanMasked',...(w && Object.hasOwn(w,'boxes')?['boxes']:[])]) && id(w.id) && !ids.has(w.id),
      bad + 'check the field names and use a unique window ID.');
    ids.add(w.id);
    check(Number.isInteger(w.manualCount) && w.manualCount >= 0 && w.manualCount <= 12,
      bad + 'manualCount must be an integer from 0 to 12.');
    check(Array.isArray(w.detections) && w.detections.length <= 100 && w.detections.every(score),
      bad + 'supply up to 100 detection scores from 0 to 1.');
    check(!Object.hasOwn(w,'boxes') || validBoxes(w), bad + 'boxes must match detections in order, as normalized [left, top, right, bottom].');
    check(typeof w.distress === 'boolean' && typeof w.fanMasked === 'boolean' && score(w.distressScore),
      bad + 'use boolean labels and a distressScore from 0 to 1.');
  }
  return data;
}

export function measure(key, rows, threshold) {
  if (key === 'eyes') {
    let error = 0, exact = 0;
    for (const w of rows) {
      let count = 0;
      for (const p of w.detections) if (p >= threshold) count++;
      error += Math.abs(count - w.manualCount);
      if (count === w.manualCount) exact++;
    }
    return {threshold, value: error / rows.length, exact, n: rows.length};
  }
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const w of rows) {
    if (w.fanMasked) continue;
    if (w.distressScore >= threshold) w.distress ? tp++ : fp++;
    else w.distress ? fn++ : tn++;
  }
  const n = tp+fp+fn+tn;
  return {threshold, n, tp, fp, fn, tn, masked: rows.length-n,
    precision: tp+fp ? tp/(tp+fp) : null, recall: tp+fn ? tp/(tp+fn) : null,
    value: tp+fn ? 2*tp/(2*tp+fp+fn) : null};
}

export function analyze(key, rows, current, locked) {
  const active = measure(key, rows, current);
  if (locked) return {active}; // Holdout data never enters a threshold search.
  const curve = Array.from({length:101}, (_,i) => measure(key, rows, i/100));
  const eligible = key === 'eyes' ? curve : curve.filter(x => x.recall >= floor && x.fp+x.tn > 0);
  function rank(a,b) {
    const gain = key === 'eyes' ? a.value-b.value : b.value-a.value;
    return gain || (key === 'ears' ? b.recall-a.recall : 0) ||
      Math.abs(Math.round(a.threshold*100)-current*100)-Math.abs(Math.round(b.threshold*100)-current*100) || a.threshold-b.threshold;
  }
  const proposal = [...eligible].sort(rank)[0];
  return {active, proposal, curve};
}

export function simulate(seed=117) {
  const start = seed;
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296);
  const round = n => Math.round(n*100)/100;
  const windows = Array.from({length:48}, (_,i) => {
    const manualCount = 8+Math.floor(random()*5);
    const detections = Array.from({length:manualCount}, () => round(.39+.6*random()));
    if (random()<.8) detections.push(round(.16+.34*random()));
    if (random()<.52) detections.push(round(.08+.31*random()));
    const distress = i%3 === 0;
    return {id:`w${i+1}`, manualCount, detections, distress,
      distressScore: round((distress ? .32 : .04)+.46*random()), fanMasked:i%8 === 0};
  });
  return {schema:'hermes.calibration.v1', batchId:`sim-${start}`, cycle:0, chicks:12, windows};
}

export function createRun(practice) {
  return {cycle:practice ? 0 : 1, config:{...defaults}, batches:[], events:[], frozen:null, revision:0};
}
export const latest = run => run.batches.findLast(b => b.cycle === run.cycle);
export function reviewed(run, sensor) {
  const batch = latest(run);
  return batch && run.events.findLast(e => e.batchId === batch.batchId && e.sensor === sensor && ['approved','rejected'].includes(e.type));
}
export function canAdvance(run) {
  if (run.cycle === 2 || run.cycle === 3) return Boolean(latest(run) && run.frozen);
  return run.cycle === 1 && sensors.every(s => reviewed(run,s)?.type === 'approved');
}
export function transition(run, action) {
  const {type, sensor, data} = action;
  const {cycle} = run;
  const next = {...run, revision:run.revision+1};
  const event = {type, cycle, time:new Date().toISOString()};
  if (type === 'imported') {
    validate(data, cycle);
    check(!run.batches.some(b => b.batchId === data.batchId), 'This batch ID was already used. Choose a new batch.');
    next.batches = [...run.batches, data];
    event.batchId = data.batchId;
    if (cycle > 1) {
      event.results = Object.fromEntries(sensors.map(s => [s, measure(s, data.windows, run.frozen[s])]));
      const base = run.baseline ?? defaults;
      event.baselineResults = Object.fromEntries(sensors.map(s => [s, measure(s, data.windows, base[s])]));
    }
  } else {
    const reviewer = action.reviewer?.trim();
    check(reviewer && reviewer.length <= 60, 'Enter reviewer initials or a name.');
    const batch = latest(run);
    check(batch && batch.batchId === action.batchId, 'Check the current batch before continuing.');
    Object.assign(event, {reviewer, batchId:batch.batchId, note:(action.note || '').trim().slice(0,500)});
    if (type === 'label') {
      check(cycle < 2 && !run.frozen, 'Calibration is frozen.');
      check(!reviewed(run,sensor), 'This sensor has already been reviewed.');
      recordLabel(event,action,batch,run);
    } else if (type === 'advance') {
      check(canAdvance(run), 'Complete this cycle first.');
      if (cycle === 1) next.frozen = {...run.config};
      next.cycle++;
      event.settings = {...next.frozen};
    } else {
      check(cycle < 2 && !run.frozen, 'Calibration is frozen during validation and replication.');
      check(sensors.includes(sensor) && ['approved','rejected'].includes(type), 'Invalid review.');
      check(!reviewed(run,sensor), 'Already reviewed. Load another batch.');
      const {active, proposal} = analyze(sensor, effective(run,batch), run.config[sensor], false);
      check(proposal && (sensor !== 'ears' || proposal.recall >= floor), 'Need unmasked positive and negative labels and at least 85% recall.');
      if (type === 'approved') next.config = {...run.config, [sensor]:proposal.threshold};
      Object.assign(event, {sensor, active, proposal});
    }
  }
  next.events = [...run.events, event];
  return next;
}
export function configuration(run) {
  check(run.cycle !== 1 || canAdvance(run), 'Approve both settings before exporting a study configuration.');
  return {schema:'thermohuddle.config.v1', simulated:run.cycle===0, cycle:run.cycle,
    frozen:!!run.frozen, chicksPerCycle:12, thresholds:{...(run.frozen ?? run.config)},
    minimumDistressRecall:floor, approvedFrom:run.batches.findLast(b=>b.cycle===1)?.batchId ?? null,
    exportedAt:new Date().toISOString()};
}

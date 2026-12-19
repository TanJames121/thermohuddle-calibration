import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approve} from '../pi.js';
import {syntheticTutorialClip, tutorialSceneSvg} from '../practice.js';
import {
  buildLabelsFromHistory,
  buildTutorialBatch,
  buildTutorialSteps,
  evaluateTutorial,
  tutorialSceneMetrics,
} from '../tutorial.js';

function makeRealisticHistory() {
  const steps = buildTutorialSteps();
  const truth = {
    count: {v1: 6, v2: 6, v3: 5, v4: 5},
    clumping: {v1: true, v2: false, v3: false, v4: false},
    dispersion: {v1: false, v2: false, v3: false, v4: true},
    boxes: {'v1:6': false, 'v1:5': true, 'v2:6': false, 'v3:5': false, 'v3:4': true},
    voice: {a1: false, a2: false, a3: true, a4: true, a5: true, a6: true},
    distress: {a3: false, a4: false, a5: true, a6: true},
  };
  return steps.map((s, idx) => {
    let value;
    if (s.subcheck === 'count') value = truth.count[s.key];
    else if (s.subcheck === 'clumping') value = truth.clumping[s.key];
    else if (s.subcheck === 'dispersion') value = truth.dispersion[s.key];
    else if (s.subcheck === 'boxes') value = truth.boxes[`${s.key}:${s.boxIndex}`];
    else if (s.subcheck === 'voice') value = truth.voice[s.key];
    else if (s.subcheck === 'distress') value = truth.distress[s.key];
    return {
      stepIndex: idx,
      sensor: s.sensor,
      key: s.key,
      subcheck: s.subcheck,
      boxIndex: s.boxIndex,
      value,
    };
  });
}

test('tutorial scenes span clumped, normal, and dispersed Clark-Evans R ranges', () => {
  const metrics = tutorialSceneMetrics();
  assert.equal(metrics.length, 4);
  const byKey = Object.fromEntries(metrics.map(m => [m.key, m.r]));
  assert.ok(byKey.v1 < 0.70, `v1 should be tightly clumped, got ${byKey.v1}`);
  assert.ok(byKey.v2 > 0.70 && byKey.v2 < 1.15, `v2 should be normal, got ${byKey.v2}`);
  assert.ok(byKey.v3 > 0.85 && byKey.v3 < 1.30, `v3 should be spread/normal, got ${byKey.v3}`);
  assert.ok(byKey.v4 > 1.25, `v4 should be strongly dispersed, got ${byKey.v4}`);
});

test('realistic tutorial walkthrough improves thresholds via real pi.evaluate()', () => {
  const res = evaluateTutorial(makeRealisticHistory());
  assert.equal(res.rows.length, 6);
  // Raising Eyes cutoff from 0.40 to 0.45 drops the 0.41/0.42/0.43 non-chick props
  assert.equal(res.ev.eyes.active.threshold, 0.40);
  assert.equal(res.ev.eyes.proposal.threshold, 0.45);
  assert.ok(res.ev.eyes.proposal.value < res.ev.eyes.active.value);
  assert.equal(res.ev.eyes.proposal.exact, 4);
  // Box check improves under shared 0.45 cutoff
  assert.ok(res.ev.boxes.proposal.value > res.ev.boxes.active.value);
  // Voice ratio gate rises above 0.25 to block a1/a2 noise
  assert.ok(res.ev.voice.proposal.threshold >= 0.30);
  assert.equal(res.ev.voice.proposal.value, 1);
  // Distress threshold adapts to catch both a5 (0.85) and a6 (0.92) while staying >= 85% recall
  assert.ok(res.ev.ears.proposal);
  assert.ok(res.ev.ears.proposal.recall >= 0.85);
  assert.ok(res.ev.ears.proposal.threshold < 0.9059);
  assert.match(res.numericalExample, /41%/);
});

test('different answers change computed tutorial results', () => {
  const realistic = evaluateTutorial(makeRealisticHistory());
  const altHistory = makeRealisticHistory().map(e => {
    if (e.subcheck === 'count') return {...e, value: e.value + 1};
    if (e.subcheck === 'clumping' && e.key === 'v2') return {...e, value: true};
    return e;
  });
  const alt = evaluateTutorial(altHistory);
  assert.notEqual(alt.ev.eyes.proposal.threshold, realistic.ev.eyes.proposal.threshold);
  assert.notEqual(alt.ev.clumping.proposal.threshold, realistic.ev.clumping.proposal.threshold);
});

test('empty, all-uncertain, and one-class answers report insufficient evidence without crashing', () => {
  const emptyRes = evaluateTutorial([]);
  assert.equal(emptyRes.rows.length, 6);
  assert.equal(emptyRes.ev.eyes.proposal, null);
  assert.equal(emptyRes.ev.clumping.insufficientEvidence, true);
  assert.equal(emptyRes.ev.dispersion.insufficientEvidence, true);
  assert.equal(emptyRes.ev.voice.insufficientEvidence, true);
  assert.equal(emptyRes.ev.ears.proposal, null);

  const steps = buildTutorialSteps();
  const allUncertain = steps.map((s, idx) => ({
    stepIndex: idx,
    sensor: s.sensor,
    key: s.key,
    subcheck: s.subcheck,
    boxIndex: s.boxIndex,
    value: 'uncertain',
  }));
  const uncRes = evaluateTutorial(allUncertain);
  assert.equal(uncRes.ev.eyes.scored, 0);
  assert.equal(uncRes.ev.ears.scored, 0);

  const oneClass = steps.map((s, idx) => ({
    stepIndex: idx,
    sensor: s.sensor,
    key: s.key,
    subcheck: s.subcheck,
    boxIndex: s.boxIndex,
    value: s.subcheck === 'count' ? 6 : true,
  }));
  const oneRes = evaluateTutorial(oneClass);
  assert.equal(oneRes.ev.clumping.insufficientEvidence, true);
  assert.equal(oneRes.ev.dispersion.insufficientEvidence, true);
  assert.equal(oneRes.ev.voice.insufficientEvidence, true);
  assert.equal(oneRes.ev.ears.proposal, null);
});

test('undo rebuilds labels cleanly without clobbering sibling fields on the same key', () => {
  const stack = [
    {stepIndex: 0, sensor: 'eyes', key: 'v1', subcheck: 'count', value: 6},
    {stepIndex: 4, sensor: 'eyes', key: 'v1', subcheck: 'clumping', value: true},
    {stepIndex: 5, sensor: 'eyes', key: 'v1', subcheck: 'dispersion', value: 'uncertain'},
    {stepIndex: 12, sensor: 'eyes', key: 'v1', subcheck: 'boxes', boxIndex: 6, value: false},
  ];
  const full = buildLabelsFromHistory(stack);
  assert.equal(full.eyes.v1.manualCount, 6);
  assert.equal(full.eyes.v1.clumped, true);
  assert.equal(full.eyes.v1.dispersed, undefined);
  assert.equal(full.eyes.v1.boxes[6], false);

  stack.pop();
  const afterUndo = buildLabelsFromHistory(stack);
  assert.equal(afterUndo.eyes.v1.manualCount, 6);
  assert.equal(afterUndo.eyes.v1.clumped, true);
  assert.equal(afterUndo.eyes.v1.boxes, undefined);
});

test('cycle 0 tutorial batch is strictly rejected by pi.approve()', async () => {
  const batch = buildTutorialBatch();
  const labels = buildLabelsFromHistory(makeRealisticHistory());
  await assert.rejects(
    () => approve(batch, labels, {}, 'Tester', 'a'.repeat(64)),
    /real Cycle 1 batch/i
  );
});

test('synthetic tutorial WAV clips and SVG scenes are valid and offline', async () => {
  for (const kind of ['calm', 'distress', 'noise', 'rattle']) {
    const blob = syntheticTutorialClip(kind);
    assert.equal(blob.type, 'audio/wav');
    const buf = Buffer.from(await blob.arrayBuffer());
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.ok(buf.length > 44);
  }
  const batch = buildTutorialBatch();
  const svg = tutorialSceneSvg({
    entities: batch.vision[0].scoredPointsCm.map((cm, i) => ({
      kind: i === 6 ? 'feeder' : 'chick',
      cm,
    })),
  }, 6);
  assert.match(svg, /^<svg /);
  assert.match(svg, /stroke="#23f08b"/);
});

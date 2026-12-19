import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approve} from '../pi.js';
import {syntheticTutorialClip, tutorialSceneSvg} from '../practice.js';
import {
  answerTutorialStep,
  buildLabelsFromHistory,
  buildTutorialBatch,
  buildTutorialSteps,
  evaluateTutorial,
  getTutorialState,
  previewTutorialResults,
  resetTutorialState,
  resumeTutorial,
  setTutorialDemoMode,
  tutorialSceneMetrics,
  undoTutorialStep,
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
  assert.match(svg, /Check box/);
});

test('partial preview at 2/27 preserves exact progress and resumes at step 3', () => {
  resetTutorialState();
  // Preview at 0 answers is a no-op
  let st = previewTutorialResults();
  assert.equal(st.showingResults, false);
  assert.equal(st.preview, false);
  assert.equal(st.index, 0);

  answerTutorialStep('6');
  answerTutorialStep('6');
  st = previewTutorialResults();
  assert.equal(st.index, 2);
  assert.equal(st.answered, 2);
  assert.equal(st.done, false);
  assert.equal(st.preview, true);
  assert.equal(st.showingResults, true);
  const byId = Object.fromEntries(st.progress.chapters.map(c => [c.id, c]));
  assert.equal(byId.count.done, 2);
  assert.equal(byId.count.complete, false);
  assert.equal(byId.behavior.done, 0);
  assert.equal(byId.behavior.clumping.done, 0);
  assert.equal(byId.behavior.dispersion.done, 0);
  assert.equal(byId.boxes.done, 0);
  assert.equal(byId.voice.done, 0);
  assert.equal(byId.distress.done, 0);

  // Resume returns to Step 3 (index 2) without losing answers
  st = resumeTutorial();
  assert.equal(st.showingResults, false);
  assert.equal(st.preview, false);
  assert.equal(st.index, 2);
  assert.equal(st.answered, 2);

  // Undo from preview drops answer 2 and returns to Step 2 (index 1)
  previewTutorialResults();
  st = undoTutorialStep();
  assert.equal(st.showingResults, false);
  assert.equal(st.index, 1);
  assert.equal(st.answered, 1);

  resetTutorialState();
});

test('full 27-step completion, undo from final results, and frameADemo outcomes', () => {
  resetTutorialState();
  const realistic = makeRealisticHistory();
  for (const entry of realistic) {
    answerTutorialStep(entry.value);
  }
  let st = getTutorialState();
  assert.equal(st.done, true);
  assert.equal(st.preview, false);
  assert.equal(st.showingResults, true);
  assert.equal(st.answered, 27);
  assert.ok(st.progress.chapters.every(c => c.complete));

  const res = evaluateTutorial(st.history);
  assert.equal(res.frameADemo.baselineThreshold, 0.40);
  assert.equal(res.frameADemo.tunedThreshold, 0.45);
  assert.equal(res.frameADemo.changed, true);
  assert.equal(res.frameADemo.before.feederKept, true);
  assert.equal(res.frameADemo.before.chickKept, true);
  assert.equal(res.frameADemo.after.feederKept, false);
  assert.equal(res.frameADemo.after.chickKept, true);

  st = setTutorialDemoMode('before');
  assert.equal(st.demoMode, 'before');
  st = setTutorialDemoMode('after');
  assert.equal(st.demoMode, 'after');

  // Undo from completed results returns to Step 27 (index 26)
  st = undoTutorialStep();
  assert.equal(st.done, false);
  assert.equal(st.showingResults, false);
  assert.equal(st.index, 26);
  assert.equal(st.answered, 26);

  // Empty history demo reports hasProposal: false without claiming improvement
  const emptyRes = evaluateTutorial([]);
  assert.equal(emptyRes.frameADemo.hasProposal, false);
  assert.equal(emptyRes.frameADemo.changed, false);

  resetTutorialState();
});

test('Frame A dense cluster SVG keeps all 6 chick heads separated and unoccluded', () => {
  const batch = buildTutorialBatch();
  const frameA = {
    key: 'v1',
    entities: batch.vision[0].scoredPointsCm.map((cm, i) => ({
      kind: i === 6 ? 'feeder' : 'chick',
      cm,
    })),
  };
  const svg = tutorialSceneSvg(frameA);
  const chickMatches = [...svg.matchAll(/<g transform="translate\((\d+),(\d+)\) scale\(([-\d.]+),([\d.]+)\)">/g)];
  assert.equal(chickMatches.length, 6);

  const chicks = chickMatches.map(m => {
    const cx = Number(m[1]), cy = Number(m[2]);
    const sx = Number(m[3]), sy = Number(m[4]);
    return {
      headX: cx + 15 * sx,
      headY: cy - 7 * sy,
      headR: 12 * sy,
      bodyX: cx - 2 * sx,
      bodyY: cy + 3 * sy,
      bodyRx: 22 * Math.abs(sx),
      bodyRy: 17 * sy,
    };
  });

  for (let i = 0; i < chicks.length; i++) {
    for (let j = i + 1; j < chicks.length; j++) {
      const dist = Math.hypot(chicks[i].headX - chicks[j].headX, chicks[i].headY - chicks[j].headY);
      assert.ok(dist >= chicks[i].headR + chicks[j].headR, `Chick heads ${i} and ${j} too close: ${dist}`);
    }
    for (let j = 0; j < chicks.length; j++) {
      if (i === j) continue;
      const nx = (chicks[i].headX - chicks[j].bodyX) / chicks[j].bodyRx;
      const ny = (chicks[i].headY - chicks[j].bodyY) / chicks[j].bodyRy;
      assert.ok(nx * nx + ny * ny > 1, `Chick ${i} head occluded by chick ${j} body`);
    }
  }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseBatch, digest, evaluate, voteScores, approve, pinned, verifyMedia, piDecisionVersionLabel, describePiTap} from '../pi.js';

const PARENT_SHA = 'a'.repeat(64);
const BATCH_SHA = 'b'.repeat(64);
const FILE_SHA = 'c'.repeat(64);

function makeVisionRecord(i, {
  cycle = 1,
  configSha = PARENT_SHA,
  mapped = true,
  lightingOk = true,
  scoreFloor = 0.05,
  scoredBoxes = [[10, 10, 40, 40, 0.85, 0], [50, 50, 80, 80, 0.42, 0]],
  media = `media/vision/frame_${i}.jpg`,
  origin = undefined,
  eyesSha = pinned.eyes,
} = {}) {
  return {
    schema_version: 2,
    stream: 'vision',
    cycle,
    experiment_day: cycle ? 1 : null,
    config_sha256: configSha,
    utc: `2026-12-18T10:00:${String(i).padStart(2, '0')}+00:00`,
    model: {name: 'YOLO11n', version: 'vision_v1', sha256: eyesSha},
    config: {
      backend: 'onnx',
      confidence: 0.40,
      iou: 0.50,
      ...(origin ? {origin} : {}),
    },
    human_labels: {count: 99}, // must never be trusted as truth
    prediction: {
      count: Array.isArray(scoredBoxes) ? scoredBoxes.filter(b => b[4] >= 0.40).length : null,
      boxes: Array.isArray(scoredBoxes) ? scoredBoxes.filter(b => b[4] >= 0.40) : null,
      scored_boxes: scoredBoxes,
      score_floor: scoreFloor,
      candidate_scores: null,
      lighting_ok: lightingOk,
      lighting_reason: lightingOk ? 'ok' : 'underexposed_dark',
      mapped,
      quality: {luma_mean: 112.5, luma_std: 24.0, blur_var: 88.2},
      media,
    },
    sensors: null,
    latency_ms: 42.1,
  };
}

function makeAudioRecord(i, {
  cycle = 1,
  configSha = PARENT_SHA,
  fanBlanked = false,
  audioValid = true,
  cnnAvailable = true,
  startTs = 1000 + i * 10,
  probs = [0.92, 0.93, 0.91, 0.20, 0.15],
  media = `media/audio/clip_${i}.wav`,
  earsSha = pinned.ears,
  levelDb = -38.5,
  fanOn = false,
} = {}) {
  const cnnWindows = probs.map((p, idx) => ({
    ts: startTs + idx + 1,
    probability: p,
    vote: null,
  }));
  return {
    schema_version: 2,
    stream: 'audio',
    cycle,
    experiment_day: cycle ? 1 : null,
    config_sha256: configSha,
    utc: `2026-12-18T10:01:${String(i).padStart(2, '0')}+00:00`,
    model: {name: 'TinyDistressCNN', version: 'audio_v1', sha256: earsSha},
    config: {
      sample_rate: 16000,
      capture_rate: 16000,
      window_s: probs.length,
      threshold: 0.9059,
      vote: [3, 5],
      fan_blank_s: 600,
      quiet_floor_db: -55.0,
    },
    human_labels: {distress: true}, // must never be trusted
    prediction: {
      audio_class: 'Distress',
      audio_valid: audioValid,
      fan_blanked: fanBlanked,
      cnn_available: cnnAvailable,
      cnn_probability: probs.at(-1) ?? null,
      cnn_vote: true,
      cnn_corroborated: true,
      cnn_windows: cnnWindows,
      level_db: levelDb,
      peak_hz: 3100.0,
      distress_ratio: 0.62,
      media,
    },
    sensors: {available: true, fan_on: fanOn, ambient_temp_c: 29.0, pv_c: 32.5},
    latency_ms: 14.2,
  };
}

function makeBundle({
  cycle = 1,
  vision = null,
  audio = null,
  configSha = PARENT_SHA,
  files = null,
} = {}) {
  const v = vision ?? [
    makeVisionRecord(0, {cycle, configSha, scoredBoxes: [[10, 10, 40, 40, 0.85, 0], [50, 50, 80, 80, 0.36, 0]]}),
    makeVisionRecord(1, {cycle, configSha, scoredBoxes: []}),
    makeVisionRecord(2, {cycle, configSha, scoredBoxes: [[10, 10, 40, 40, 0.46, 0], [60, 60, 90, 90, 0.44, 0]]}),
  ];
  const a = audio ?? [
    makeAudioRecord(0, {cycle, configSha, probs: [0.95, 0.94, 0.92, 0.10, 0.10]}),
    makeAudioRecord(1, {cycle, configSha, probs: [0.95, 0.88, 0.86, 0.10, 0.10]}),
    makeAudioRecord(2, {cycle, configSha, probs: [0.20, 0.15, 0.10, 0.10, 0.05]}),
    makeAudioRecord(3, {cycle, configSha, fanBlanked: true, fanOn: true, probs: [0.99, 0.99, 0.99, 0.99, 0.99]}),
  ];
  const fileMap = files ?? Object.fromEntries([
    ...v.map(r => r.prediction.media).filter(Boolean),
    ...a.map(r => r.prediction.media).filter(Boolean),
  ].map(rel => [rel, FILE_SHA]));
  return {
    schema: 'thermohuddle.batch.v1',
    created_utc: '2026-12-18T10:05:00+00:00',
    cycles: cycle == null ? [] : [cycle],
    config_sha256s: configSha ? [configSha] : [],
    counts: {
      vision_total: v.length,
      vision_with_media: v.length,
      audio_total: a.length,
      audio_with_media: a.length,
      duplicates_skipped: 0,
      malformed_lines: 0,
      non_v2_skipped: 0,
      missing_media: 0,
    },
    files: fileMap,
    vision: v,
    audio: a,
    summary: {
      vision: {
        frames: v.length,
        lighting_reason: {ok: v.length},
        luma_mean: {count: v.length, p5: 90, p50: 112.5, p95: 135},
        blur_var: {count: v.length, p5: 60, p50: 88.2, p95: 120},
      },
      audio: {
        blocks: a.length,
        fan_masked_frac: 0.25,
        level_db: {
          fan_on_true: {count: 1, p5: -30, p50: -28, p95: -25},
          fan_on_false: {count: 3, p5: -52, p50: -48, p95: -41},
          fan_on_null: {count: 0, p5: null, p50: null, p95: null},
        },
      },
    },
  };
}

test('parseBatch accepts valid real Cycle 1 bundle and ignores raw human_labels', () => {
  const b = parseBatch(makeBundle({cycle: 1}), 1);
  assert.equal(b.cycle, 1);
  assert.equal(b.parentSha, PARENT_SHA);
  assert.equal(b.vision.length, 3);
  assert.equal(b.audio.length, 4);
  assert.equal(b.vision[0].key, 'v0');
  assert.equal(b.vision[1].key, 'v1');
  assert.deepEqual(b.vision[1].scoredBoxes, []);
  assert.equal(b.vision[1].eligible, true);
  assert.equal(b.audio[0].key, 'a0');
  assert.equal(b.audio[3].fanBlanked, true);
  assert.equal(b.baseline.eyes, 0.40);
  assert.equal(b.baseline.ears, 0.9059);
  assert.deepEqual(b.baseline.vote, [3, 5]);
});

test('parseBatch accepts vision-only practice bundle (cycle null) and rejects it in Study', () => {
  const practiceRaw = makeBundle({
    cycle: null,
    configSha: null,
    vision: [makeVisionRecord(0, {cycle: null, configSha: null, mapped: false, origin: 'practice'})],
    audio: [],
  });
  const p = parseBatch(practiceRaw, 0);
  assert.equal(p.cycle, 0);
  assert.equal(p.vision.length, 1);
  assert.equal(p.vision[0].eligible, true); // practice allows unmapped
  assert.equal(p.audio.length, 0);

  assert.throws(() => parseBatch(practiceRaw, 1), /practice|cycle/i);
  const badOrigin = makeBundle({
    cycle: 1,
    vision: [makeVisionRecord(0, {cycle: 1, origin: 'practice'})],
  });
  assert.throws(() => parseBatch(badOrigin, 1), /practice/i);
});

test('parseBatch rejects traversal, bad hashes, mixed cycles, wrong model, and wrong frozen SHA', () => {
  const traversal = makeBundle();
  traversal.files['../secret.jpg'] = FILE_SHA;
  assert.throws(() => parseBatch(traversal, 1), /path|media/i);

  const backslash = makeBundle();
  backslash.files['media\\vision\\frame_0.jpg'] = FILE_SHA;
  assert.throws(() => parseBatch(backslash, 1), /path|media/i);

  const badHash = makeBundle();
  badHash.files['media/vision/frame_0.jpg'] = 'NOT_A_SHA';
  assert.throws(() => parseBatch(badHash, 1), /sha|hash/i);

  const mixedCycle = makeBundle({cycle: 1});
  mixedCycle.cycles = [1, 2];
  assert.throws(() => parseBatch(mixedCycle, 1), /cycle/i);

  const wrongModel = makeBundle({
    vision: [makeVisionRecord(0, {eyesSha: 'f'.repeat(64)})],
  });
  assert.throws(() => parseBatch(wrongModel, 1), /model|sha/i);

  const c2 = makeBundle({cycle: 2, configSha: 'd'.repeat(64)});
  assert.throws(() => parseBatch(c2, 2, 'e'.repeat(64)), /frozen|config/i);
  assert.equal(parseBatch(c2, 2, 'd'.repeat(64)).parentSha, 'd'.repeat(64));
});

test('parseBatch excludes unmapped, failed lighting, and high score_floor in real study', () => {
  const raw = makeBundle({
    cycle: 1,
    vision: [
      makeVisionRecord(0, {mapped: false}),
      makeVisionRecord(1, {lightingOk: false}),
      makeVisionRecord(2, {scoreFloor: 0.35}),
      makeVisionRecord(3, {scoredBoxes: null}),
      makeVisionRecord(4, {scoredBoxes: []}),
    ],
  });
  const b = parseBatch(raw, 1);
  assert.deepEqual(b.vision.map(v => v.eligible), [false, false, false, false, true]);
});

test('voteScores enforces contiguous 1s windows, resets on gaps/masks, and returns kth largest', () => {
  const rec = (probs, startTs = 100, {fanBlanked = false, audioValid = true} = {}) => ({
    fanBlanked,
    audioValid,
    cnnAvailable: true,
    cnnWindows: probs.map((p, idx) => ({ts: startTs + idx + 1, probability: p, vote: null})),
  });
  // Exact 5 contiguous windows: sorted desc = [0.95, 0.90, 0.85, 0.20, 0.10] -> 3rd largest is 0.85
  assert.deepEqual(voteScores([rec([0.10, 0.95, 0.20, 0.90, 0.85])], 3, 5), [0.85]);

  // Gap of 2s inside clip resets history -> insufficient for n=5
  const gapped = {
    fanBlanked: false,
    audioValid: true,
    cnnAvailable: true,
    cnnWindows: [
      {ts: 10, probability: 0.9, vote: null},
      {ts: 11, probability: 0.9, vote: null},
      {ts: 14, probability: 0.9, vote: null},
      {ts: 15, probability: 0.9, vote: null},
      {ts: 16, probability: 0.9, vote: null},
    ],
  };
  assert.deepEqual(voteScores([gapped], 3, 5), [null]);

  // Two unrelated periodic 3s clips far apart do NOT join into a 5s vote
  assert.deepEqual(
    voteScores([rec([0.9, 0.9, 0.9], 100), rec([0.9, 0.9, 0.9], 400)], 3, 5),
    [null, null],
  );
  // But 3-of-3 works on each 3s clip
  assert.deepEqual(
    voteScores([rec([0.92, 0.88, 0.95], 100), rec([0.40, 0.50, 0.60], 400)], 3, 3),
    [0.88, 0.40],
  );
  // Masked clip yields null and resets state
  assert.deepEqual(
    voteScores([rec([0.9, 0.9, 0.9, 0.9, 0.9], 100, {fanBlanked: true})], 3, 5),
    [null],
  );
});

test('evaluate runs coarse 0.30..0.50 grid + 0.01 exploratory sweep without auto-selecting sweep', () => {
  const raw = makeBundle({
    cycle: 1,
    vision: [
      makeVisionRecord(0, {scoredBoxes: [[0, 0, 20, 20, 0.90, 0], [20, 20, 40, 40, 0.37, 0]]}),
      makeVisionRecord(1, {scoredBoxes: [[0, 0, 20, 20, 0.90, 0], [20, 20, 40, 40, 0.36, 0]]}),
      makeVisionRecord(2, {scoredBoxes: []}),
    ],
  });
  const b = parseBatch(raw, 1);
  // True counts: v0=1 (0.37 is FP), v1=2 (0.36 is TP), v2=0
  // At 0.35: v0->2(err1), v1->2(err0), v2->0(err0) => MAE 1/3
  // At 0.40: v0->1(err0), v1->1(err1), v2->0(err0) => MAE 1/3 (tie, nearest to baseline 0.40 wins -> 0.40)
  // Exploratory 0.37: v0->2(err1), v1->1(err1) -> 0.36: v0->2(err1), v1->2(err0)
  const labels = {
    eyes: {v0: {manualCount: 1, label: 'Hand'}, v1: {manualCount: 2, label: 'Chick'}, v2: {manualCount: 0, label: 'Chick'}},
    ears: {a0: {distress: true, label: 'Distress'}, a1: {distress: true, label: 'Distress'}, a2: {distress: false, label: 'Not distress'}},
  };
  const ev = evaluate(b, labels, {eyesBaseline: 0.40, voteK: 3, voteN: 5});
  assert.equal(ev.inSample, true);
  assert.equal(ev.eyes.coarse.length, 5);
  assert.equal(ev.eyes.sweep.length, 21);
  assert.equal(ev.eyes.proposal.threshold, 0.40);
  assert.equal(ev.ears.proposal.recall >= 0.85, true);
  assert.equal(ev.ears.proposal.threshold <= 0.86, true);
  assert.equal(ev.ears.scored, 3);
  assert.equal(ev.ears.masked, 1);

  // Unlabeled returns null metrics, never NaN
  const emptyEv = evaluate(b, {eyes: {}, ears: {}});
  assert.equal(emptyEv.eyes.active.value, null);
  assert.equal(emptyEv.eyes.proposal, null);
  assert.equal(emptyEv.ears.active.value, null);
  assert.equal(emptyEv.ears.proposal, null);
});

test('approve produces exact config.v3 schema + UTF-8 SHA-256 and enforces C1 + reviewer + both sensors', async () => {
  const b = parseBatch(makeBundle({cycle: 1}), 1);
  const labels = {
    eyes: {v0: {manualCount: 1, label: 'Chick'}, v1: {manualCount: 0, label: 'Chick'}, v2: {manualCount: 2, label: 'Chick'}},
    ears: {a0: {distress: true, label: 'Distress'}, a1: {distress: true, label: 'Distress'}, a2: {distress: false, label: 'Not distress'}},
  };
  await assert.rejects(() => approve(b, labels, {}, '  ', BATCH_SHA), /reviewer/i);
  await assert.rejects(() => approve(b, {eyes: labels.eyes, ears: {}}, {}, 'JT', BATCH_SHA), /ears|label|proposal/i);

  const practiceB = parseBatch(makeBundle({cycle: null, configSha: null, vision: [makeVisionRecord(0, {cycle: null, configSha: null, mapped: false, origin: 'practice'})], audio: []}), 0);
  await assert.rejects(() => approve(practiceB, labels, {}, 'JT', BATCH_SHA), /cycle 1|practice/i);

  const res = await approve(b, labels, {
    eyesBaseline: 0.40,
    voteK: 3,
    voteN: 5,
    fanBlankS: 480,
    quietFloorDb: -52,
    lighting: {min_mean_luma: 18, max_mean_luma: 235, min_std_luma: 6, max_dark_frac: 0.88, max_bright_frac: 0.82},
    note: 'Cycle 1 approved',
  }, 'JT', BATCH_SHA);

  assert.equal(res.config.schema, 'thermohuddle.config.v3');
  assert.equal(res.config.version, 3);
  assert.equal(res.config.parent_sha256, PARENT_SHA);
  assert.equal(res.config.source.cycle, 1);
  assert.equal(res.config.source.batch_sha256, BATCH_SHA);
  assert.equal(res.config.source.frames_labelled, 3);
  assert.equal(res.config.source.audio_windows_labelled, 3);
  assert.equal(res.config.models.eyes_sha256, pinned.eyes);
  assert.equal(res.config.models.ears_sha256, pinned.ears);
  assert.equal(res.config.ears.fan_blank_s, 480);
  assert.equal(res.config.ears.quiet_floor_db, -52);
  assert.equal(res.config.eyes.lighting.min_mean_luma, 18);
  assert.deepEqual(res.config.behavior, {
    clumping_r_max: 0.75,
    dispersion_r_min: 1.15,
    voice_ratio_min: 0.20,
  });
  assert.equal(Object.hasOwn(res.config, 'sha256'), false);

  const recomputed = await digest(res.json);
  assert.equal(res.sha256, recomputed);
  assert.match(res.sha256, /^[0-9a-f]{64}$/);
});

test('5-check evaluation tunes box tie-break, clumping, dispersion, voice ratio, and excludes legacyUnblinded', async () => {
  const clumpPts = [[50, 40], [52, 40], [51, 42], [53, 41]];       // very tight R (~0.08)
  const midTightPts = [[40, 30], [51, 30], [45, 40], [56, 40]];     // moderate-tight R (~0.45..0.82)
  const midPts = [[20, 20], [50, 20], [20, 60], [50, 60]];          // normal/spread R (~1.1)
  const spreadPts = [[8, 8], [92, 8], [8, 72], [92, 72]];           // far wall spread R (>1.35)

  const mkBoxes = (scores) => scores.map((s, idx) => [idx * 10, idx * 10, idx * 10 + 15, idx * 10 + 15, s, 0]);
  const vRec = (i, scores, pts, extra = {}) => {
    const rec = makeVisionRecord(i, {scoredBoxes: mkBoxes(scores), ...extra});
    rec.prediction.scored_points_cm = pts;
    return rec;
  };
  const aRec = (i, {probs, ratio, peakHz = 3100, levelDb = -38.5, cycle = 1, configSha = PARENT_SHA}) => {
    const rec = makeAudioRecord(i, {probs, levelDb, cycle, configSha});
    rec.prediction.distress_ratio = ratio;
    rec.prediction.peak_hz = peakHz;
    return rec;
  };

  // Mismatched scored_points_cm length is strictly rejected at parseBatch time
  const badBundle = makeBundle({
    cycle: 1,
    vision: [
      (() => {
        const bad = makeVisionRecord(0, {scoredBoxes: mkBoxes([0.90, 0.85, 0.80])});
        bad.prediction.scored_points_cm = [[10, 10]];
        return bad;
      })(),
    ],
  });
  assert.throws(() => parseBatch(badBundle, 1), /scored_points_cm length must match scored_boxes/i);

  const bundle = makeBundle({
    cycle: 1,
    vision: [
      vRec(0, [0.90, 0.85, 0.80, 0.78], clumpPts),
      vRec(1, [0.90, 0.85, 0.80, 0.78], midTightPts),
      vRec(2, [0.90, 0.85, 0.80, 0.78], midPts),
      vRec(3, [0.90, 0.85, 0.80, 0.78], spreadPts),
      vRec(4, [0.90, 0.85, 0.80, 0.78], clumpPts),
    ],
    audio: [
      aRec(0, {probs: [0.95, 0.94, 0.93, 0.10, 0.10], ratio: 0.45}),
      aRec(1, {probs: [0.92, 0.91, 0.90, 0.10, 0.10], ratio: 0.35}),
      aRec(2, {probs: [0.10, 0.10, 0.10, 0.10, 0.10], ratio: 0.25}),
      aRec(3, {probs: [0.10, 0.10, 0.10, 0.10, 0.10], ratio: 0.12}),
      aRec(4, {probs: [0.95, 0.95, 0.95, 0.10, 0.10], ratio: 0.50, peakHz: 600}), // out of 1200-5500 Hz band
    ],
  });
  const b = parseBatch(bundle, 1);
  const labels = {
    eyes: {
      v0: {manualCount: 4, clumped: true, dispersed: false, boxes: {0: true, 1: true, 2: true, 3: true}},
      v1: {manualCount: 4, clumped: true, dispersed: false, boxes: {0: true, 1: true, 2: true, 3: true}},
      v2: {manualCount: 4, clumped: false, dispersed: false},
      v3: {manualCount: 4, clumped: false, dispersed: true},
      v4: {manualCount: 3, clumped: true, dispersed: false, legacyUnblinded: true},
    },
    ears: {
      a0: {chickVoice: true, distress: true, label: 'Distress'},
      a1: {chickVoice: true, distress: true, label: 'Distress'},
      a2: {chickVoice: false, distress: false, label: 'Not distress'},
      a3: {chickVoice: false, distress: false, label: 'Not distress'},
      a4: {chickVoice: false, distress: false, label: 'Not distress'},
    },
  };
  const ev = evaluate(b, labels, {eyesBaseline: 0.40, voteK: 3, voteN: 5});
  assert.equal(ev.eyes.scored, 4); // v4 excluded via legacyUnblinded
  assert.equal(ev.clumping.insufficientEvidence, false);
  assert.equal(ev.dispersion.insufficientEvidence, false);
  assert.equal(ev.voice.insufficientEvidence, false);
  assert.equal(ev.voice.proposal.threshold, 0.30); // separates 0.35/0.45 from 0.25/0.12

  const res = await approve(b, labels, {eyesBaseline: 0.40, voteK: 3, voteN: 5}, 'JT', BATCH_SHA);
  assert.equal(res.config.behavior.voice_ratio_min, 0.30);
  assert.ok(res.config.behavior.clumping_r_max < res.config.behavior.dispersion_r_min);

  // Frozen holdout paired spatial intersection check
  const c2 = parseBatch(makeBundle({
    cycle: 2,
    configSha: res.sha256,
    vision: [
      vRec(0, [0.90, 0.85, 0.80, 0.78], clumpPts, {cycle: 2, configSha: res.sha256}),
      vRec(1, [0.90, 0.85, 0.80, 0.78], spreadPts, {cycle: 2, configSha: res.sha256}),
    ],
    audio: [
      aRec(0, {probs: [0.95, 0.94, 0.93, 0.10, 0.10], ratio: 0.45, cycle: 2, configSha: res.sha256}),
      aRec(1, {probs: [0.10, 0.10, 0.10, 0.10, 0.10], ratio: 0.12, cycle: 2, configSha: res.sha256}),
    ],
  }), 2, res.sha256);
  const c2Labels = {
    eyes: {
      v0: {manualCount: 4, clumped: true, dispersed: false},
      v1: {manualCount: 4, clumped: false, dispersed: true},
    },
    ears: {
      a0: {chickVoice: true, distress: true, label: 'Distress'},
      a1: {chickVoice: false, distress: false, label: 'Not distress'},
    },
  };
  const hold = evaluate(c2, c2Labels, {}, res.config);
  assert.equal(hold.clumping.paired.n, 2);
  assert.equal(hold.dispersion.paired.n, 2);
  assert.equal(hold.voice.paired.n, 2);
});

test('evaluate in frozen holdout (C2-C4) computes paired baseline vs calibrated on same intersection', async () => {
  const c1 = parseBatch(makeBundle({cycle: 1}), 1);
  const c1Labels = {
    eyes: {v0: {manualCount: 1, label: 'Chick'}, v1: {manualCount: 0, label: 'Chick'}, v2: {manualCount: 2, label: 'Chick'}},
    ears: {a0: {distress: true, label: 'Distress'}, a1: {distress: true, label: 'Distress'}, a2: {distress: false, label: 'Not distress'}},
  };
  const approved = await approve(c1, c1Labels, {voteK: 3, voteN: 5}, 'JT', BATCH_SHA);

  const c2 = parseBatch(makeBundle({cycle: 2, configSha: approved.sha256}), 2, approved.sha256);
  const c2Labels = {
    eyes: {v0: {manualCount: 1, label: 'Chick'}, v1: {manualCount: 0, label: 'Chick'}, v2: {manualCount: 2, label: 'Chick'}},
    ears: {a0: {distress: true, label: 'Distress'}, a1: {distress: true, label: 'Distress'}, a2: {distress: false, label: 'Not distress'}},
  };
  const ev = evaluate(c2, c2Labels, {}, approved.config);
  assert.equal(ev.inSample, false);
  assert.equal(ev.eyes.proposal, null);
  assert.equal(ev.ears.proposal, null);
  assert.equal(ev.eyes.paired.n, 3);
  assert.equal(ev.ears.paired.n, 3);
  assert.equal(ev.ears.paired.baseline.threshold, approved.config.baseline.ears_threshold);
  assert.equal(ev.ears.paired.calibrated.threshold, approved.config.ears.threshold);
});

test('digest and verifyMedia validate exact UTF-8 and binary file SHA-256', async () => {
  const helloSha = await digest('hello');
  assert.equal(helloSha, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  const fakeFile = new Blob(['hello']);
  await verifyMedia(fakeFile, helloSha);
  await assert.rejects(() => verifyMedia(fakeFile, '0'.repeat(64)), /hash|mismatch|integrity/i);
});

test('piDecisionVersionLabel and describePiTap preserve legacy v2 labels and dual/uncertain taps', () => {
  assert.equal(piDecisionVersionLabel({type: 'pi-approved', cycle: 1, reviewer: 'R', time: 1700000000000}), 'v2');
  assert.equal(piDecisionVersionLabel({type: 'pi-approved', schema: 'thermohuddle.config.v2'}), 'v2');
  assert.equal(piDecisionVersionLabel({type: 'pi-approved', schema: 'thermohuddle.config.v3'}), 'v3');
  assert.equal(piDecisionVersionLabel({type: 'pi-rejected', schema: 'thermohuddle.config.v3'}), 'v3');

  assert.equal(describePiTap('spatial', {clumped: true, dispersed: false}), 'Clumping: yes · Dispersion: no');
  assert.equal(describePiTap('spatial', {clumped: null}), 'Clumping: uncertain');
  assert.equal(describePiTap('spatial', {dispersed: true}), 'Dispersion: yes');
  assert.equal(describePiTap('distress', {distress: undefined}), 'Distress: uncertain');
  assert.equal(describePiTap('distress', {distress: null}), 'Distress: uncertain');
  assert.equal(describePiTap('distress', {distress: true}), 'Distress: yes');
  assert.equal(describePiTap('distress', {distress: false}), 'Distress: no');
});

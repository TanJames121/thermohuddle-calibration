// Interactive 5-check guided Practice tutorial powered by the real Pi evaluate() engine.
// Runs strictly in memory (cycle 0), never touches Study storage, and never exports deployable config.
import {
  DEFAULT_BEHAVIOR,
  DEFAULT_EARS,
  DEFAULT_EYES,
  DEFAULT_LIGHTING,
  EARS_RECALL_FLOOR,
  clarkEvansR,
  evaluate,
  pinned,
} from './pi.js';
import {getSessionReviewer, setSessionReviewer} from './pi-review.js';
import {syntheticTutorialClip, tutorialSceneSvg} from './practice.js';

const escape = text => String(text ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const ZERO_SHA = '0'.repeat(64);

function boxFromCm([xCm, yCm], score) {
  const cx = (xCm / 100) * 600;
  const cy = (yCm / 80) * 480;
  return [
    Math.max(0, Math.round(cx - 28)),
    Math.max(0, Math.round(cy - 24)),
    Math.min(600, Math.round(cx + 28)),
    Math.min(480, Math.round(cy + 24)),
    score,
    0,
  ];
}

// Four synthetic top-down scenes (100x80 cm) with aligned scored boxes and cm coordinates.
const TUTORIAL_SCENES = Object.freeze([
  {
    key: 'v1',
    title: 'Brooder frame A',
    caption: 'Tight cluster near the center of the pen, plus one dish nearby.',
    entities: [
      {kind: 'chick', cm: [46, 37], score: 0.93},
      {kind: 'chick', cm: [52, 36], score: 0.88},
      {kind: 'chick', cm: [49, 41], score: 0.82},
      {kind: 'chick', cm: [55, 41], score: 0.74},
      {kind: 'chick', cm: [44, 43], score: 0.61},
      {kind: 'chick', cm: [51, 46], score: 0.47},
      {kind: 'feeder', cm: [82, 20], score: 0.41},
    ],
  },
  {
    key: 'v2',
    title: 'Brooder frame B',
    caption: 'Chicks resting in a loose group, plus a feeder dish on the right.',
    entities: [
      {kind: 'chick', cm: [34, 28], score: 0.95},
      {kind: 'chick', cm: [48, 25], score: 0.86},
      {kind: 'chick', cm: [37, 42], score: 0.79},
      {kind: 'chick', cm: [52, 40], score: 0.68},
      {kind: 'chick', cm: [42, 54], score: 0.55},
      {kind: 'chick', cm: [57, 52], score: 0.48},
      {kind: 'feeder', cm: [84, 64], score: 0.42},
    ],
  },
  {
    key: 'v3',
    title: 'Brooder frame C',
    caption: 'Chicks evenly spaced across the pen, plus a sensor prop near the edge.',
    entities: [
      {kind: 'chick', cm: [26, 26], score: 0.91},
      {kind: 'chick', cm: [54, 24], score: 0.84},
      {kind: 'chick', cm: [42, 42], score: 0.71},
      {kind: 'chick', cm: [28, 56], score: 0.58},
      {kind: 'chick', cm: [60, 52], score: 0.46},
      {kind: 'prop', cm: [86, 40], score: 0.43},
    ],
  },
  {
    key: 'v4',
    title: 'Brooder frame D',
    caption: 'Chicks pushed far out toward the four corners and walls.',
    entities: [
      {kind: 'chick', cm: [10, 10], score: 0.94},
      {kind: 'chick', cm: [90, 10], score: 0.89},
      {kind: 'chick', cm: [10, 70], score: 0.77},
      {kind: 'chick', cm: [90, 70], score: 0.63},
      {kind: 'chick', cm: [50, 72], score: 0.49},
      {kind: 'feeder', cm: [50, 16], score: 0.36},
    ],
  },
]);

// Six synthetic audio clips with 5 contiguous 1-second CNN windows each (supports default 3-of-5 voting).
const TUTORIAL_CLIPS = Object.freeze([
  {
    key: 'a1',
    title: 'Audio clip 1',
    kind: 'noise',
    hint: 'Listen for steady low hum / fan-like noise vs. a sharp chick peep.',
    levelDb: -34.0,
    peakHz: 1850,
    distressRatio: 0.22,
    probs: [0.40, 0.35, 0.30, 0.25, 0.20],
  },
  {
    key: 'a2',
    title: 'Audio clip 2',
    kind: 'rattle',
    hint: 'Listen for irregular mechanical clicks / rattling vs. a chick voice.',
    levelDb: -33.5,
    peakHz: 2100,
    distressRatio: 0.25,
    probs: [0.45, 0.42, 0.38, 0.30, 0.25],
  },
  {
    key: 'a3',
    title: 'Audio clip 3',
    kind: 'calm',
    hint: 'Synthetic teaching cue: gentle, spaced chirps (not a real flock recording).',
    levelDb: -32.0,
    peakHz: 2400,
    distressRatio: 0.36,
    probs: [0.68, 0.65, 0.62, 0.55, 0.50],
  },
  {
    key: 'a4',
    title: 'Audio clip 4',
    kind: 'calm',
    hint: 'Synthetic teaching cue: soft, unhurried chirps (not a real flock recording).',
    levelDb: -31.5,
    peakHz: 2600,
    distressRatio: 0.40,
    probs: [0.74, 0.72, 0.70, 0.64, 0.60],
  },
  {
    key: 'a5',
    title: 'Audio clip 5',
    kind: 'distress',
    hint: 'Synthetic teaching cue: rapid, higher-pitched urgent chirps.',
    levelDb: -29.0,
    peakHz: 3200,
    distressRatio: 0.46,
    probs: [0.89, 0.87, 0.85, 0.82, 0.78],
  },
  {
    key: 'a6',
    title: 'Audio clip 6',
    kind: 'distress',
    hint: 'Synthetic teaching cue: rapid, loud urgent chirps.',
    levelDb: -28.0,
    peakHz: 3500,
    distressRatio: 0.52,
    probs: [0.95, 0.93, 0.92, 0.88, 0.84],
  },
]);

export const TUTORIAL_CHAPTERS = Object.freeze([
  {
    id: 'count',
    num: '1',
    label: 'Count chicks',
    hint: 'Count only the real chicks in the pen. Ignore dishes or props. Tap a number to auto-advance.',
  },
  {
    id: 'behavior',
    num: '2',
    label: 'Behavior (Clumping & Dispersion)',
    hint: 'Clumping and dispersion are judged separately on each frame so their sensitivities can be tuned independently.',
  },
  {
    id: 'boxes',
    num: '3',
    label: 'Identify chicks',
    hint: 'Look only at the highlighted green box. Tell the system whether that single box is a real chick.',
  },
  {
    id: 'voice',
    num: '4',
    label: 'Chick sound',
    hint: 'Play the synthetic teaching clip and decide if it sounds like a chick vocalization or background noise.',
  },
  {
    id: 'distress',
    num: '5',
    label: 'Distress call',
    hint: 'Play each synthetic chick clip and decide whether it sounds calm or distressed.',
  },
]);

export function buildTutorialSteps() {
  const steps = [];
  for (const scene of TUTORIAL_SCENES) {
    steps.push({
      id: `count:${scene.key}`,
      chapter: 'count',
      subcheck: 'count',
      sensor: 'eyes',
      key: scene.key,
      prompt: 'How many chicks do you see?',
      scene,
    });
  }
  for (const scene of TUTORIAL_SCENES) {
    steps.push({
      id: `clump:${scene.key}`,
      chapter: 'behavior',
      subcheck: 'clumping',
      sensor: 'eyes',
      key: scene.key,
      prompt: 'Are the chicks clumping together in one tight ball?',
      scene,
    });
    steps.push({
      id: `disp:${scene.key}`,
      chapter: 'behavior',
      subcheck: 'dispersion',
      sensor: 'eyes',
      key: scene.key,
      prompt: 'Are the chicks dispersed far apart near the walls?',
      scene,
    });
  }
  const boxTargets = [
    {key: 'v1', boxIndex: 6}, // feeder 0.41
    {key: 'v1', boxIndex: 5}, // chick 0.47
    {key: 'v2', boxIndex: 6}, // feeder 0.42
    {key: 'v3', boxIndex: 5}, // prop 0.43
    {key: 'v3', boxIndex: 4}, // chick 0.46
  ];
  for (const bt of boxTargets) {
    const scene = TUTORIAL_SCENES.find(s => s.key === bt.key);
    steps.push({
      id: `box:${bt.key}:${bt.boxIndex}`,
      chapter: 'boxes',
      subcheck: 'boxes',
      sensor: 'eyes',
      key: bt.key,
      boxIndex: bt.boxIndex,
      prompt: 'Is the highlighted green box a real chick?',
      scene,
    });
  }
  for (const clip of TUTORIAL_CLIPS) {
    steps.push({
      id: `voice:${clip.key}`,
      chapter: 'voice',
      subcheck: 'voice',
      sensor: 'ears',
      key: clip.key,
      prompt: 'Do you hear a chick sound in this clip?',
      clip,
    });
  }
  for (const clip of TUTORIAL_CLIPS.filter(c => c.kind === 'calm' || c.kind === 'distress')) {
    steps.push({
      id: `distress:${clip.key}`,
      chapter: 'distress',
      subcheck: 'distress',
      sensor: 'ears',
      key: clip.key,
      prompt: 'Does this chick sound distressed?',
      clip,
    });
  }
  return steps;
}

export function buildTutorialBatch() {
  const vision = TUTORIAL_SCENES.map((scene, idx) => {
    const scoredBoxes = scene.entities.map(e => boxFromCm(e.cm, e.score));
    const scoredPointsCm = scene.entities.map(e => [...e.cm]);
    const minScore = Math.min(...scene.entities.map(e => e.score));
    return {
      key: scene.key,
      index: idx,
      utc: `2026-12-19T00:00:0${idx}+00:00`,
      media: `media/vision/tutorial_${scene.key}.png`,
      mediaSha: null,
      eligible: true,
      mapped: true,
      lightingOk: true,
      lightingReason: 'ok',
      scoreFloor: 0.05,
      scoredBoxes,
      scoredPointsCm,
      minScore,
      priority: minScore < 0.70,
      quality: {luma_mean: 118.0, luma_std: 22.0, blur_var: 95.0},
    };
  });

  const audio = TUTORIAL_CLIPS.map((clip, idx) => {
    const startTs = 1000 + idx * 20;
    return {
      key: clip.key,
      index: idx,
      utc: `2026-12-19T00:01:0${idx}+00:00`,
      media: `media/audio/tutorial_${clip.key}.wav`,
      mediaSha: null,
      fanBlanked: false,
      audioValid: true,
      cnnAvailable: true,
      cnnWindows: clip.probs.map((p, wIdx) => ({ts: startTs + wIdx + 1, probability: p})),
      levelDb: clip.levelDb,
      peakHz: clip.peakHz,
      distressRatio: clip.distressRatio,
      fanOn: false,
      audioClass: clip.kind === 'distress' ? 'Distress' : 'Normal',
    };
  });

  return {
    schema: 'thermohuddle.batch.v1',
    cycle: 0,
    createdUtc: '2026-12-19T00:00:00+00:00',
    parentSha: ZERO_SHA,
    models: {
      eyes: {name: 'YOLO11n', version: 'tutorial_synthetic', sha256: pinned.eyes},
      ears: {name: 'TinyDistressCNN', version: 'tutorial_synthetic', sha256: pinned.ears},
    },
    baseline: {
      eyes: DEFAULT_EYES.counting_threshold,
      iou: DEFAULT_EYES.iou,
      ears: DEFAULT_EARS.threshold,
      vote: [DEFAULT_EARS.vote_k, DEFAULT_EARS.vote_n],
      fan_blank_s: DEFAULT_EARS.fan_blank_s,
      quiet_floor_db: DEFAULT_EARS.quiet_floor_db,
      lighting: {...DEFAULT_LIGHTING},
      behavior: {...DEFAULT_BEHAVIOR},
    },
    summary: {vision: null, audio: null},
    mediaHashes: {},
    vision,
    audio,
    counts: {vision: vision.length, audio: audio.length},
  };
}

export function buildLabelsFromHistory(historyStack) {
  const labels = {eyes: {}, ears: {}};
  for (const entry of historyStack) {
    if (!entry || entry.value === 'uncertain') continue;
    const bag = entry.sensor === 'eyes' ? labels.eyes : labels.ears;
    const cur = bag[entry.key] || {};
    if (entry.subcheck === 'count') {
      if (Number.isInteger(entry.value) && entry.value >= 0 && entry.value <= 12) {
        bag[entry.key] = {...cur, manualCount: entry.value};
      }
    } else if (entry.subcheck === 'clumping') {
      bag[entry.key] = {...cur, clumped: Boolean(entry.value)};
    } else if (entry.subcheck === 'dispersion') {
      bag[entry.key] = {...cur, dispersed: Boolean(entry.value)};
    } else if (entry.subcheck === 'boxes') {
      bag[entry.key] = {
        ...cur,
        boxes: {...(cur.boxes || {}), [entry.boxIndex]: Boolean(entry.value)},
      };
    } else if (entry.subcheck === 'voice') {
      bag[entry.key] = {...cur, chickVoice: Boolean(entry.value)};
    } else if (entry.subcheck === 'distress') {
      bag[entry.key] = {...cur, distress: Boolean(entry.value)};
    }
  }
  return labels;
}

export function evaluateTutorial(historyStack) {
  const batch = buildTutorialBatch();
  const labels = buildLabelsFromHistory(historyStack);
  const ev = evaluate(batch, labels, {}, null);

  // Also compute spatial metrics under the original baseline Eyes threshold (no manualCounts so Eyes stays at 0.40)
  // so Before vs After honestly reflects the original 0.40 detector cutoff as well as the proposed cutoff.
  const baselineSpatialLabels = {
    eyes: Object.fromEntries(
      Object.entries(labels.eyes).map(([k, v]) => {
        const copy = {...v};
        delete copy.manualCount;
        return [k, copy];
      })
    ),
    ears: {},
  };
  const evBaseSpatial = evaluate(batch, baselineSpatialLabels, {}, null);

  const fmtPct = (m) => (m && m.n > 0 ? `${m.tp + m.tn}/${m.n} (${Math.round(((m.tp + m.tn) / m.n) * 100)}%)` : 'Not enough answers');
  const fmtF1 = (m) => (m && m.value !== null && m.value !== undefined ? `${(m.value * 100).toFixed(0)}%` : '—');
  const fmtRecall = (m) => (m && m.recall !== null && m.recall !== undefined ? `${(m.recall * 100).toFixed(0)}%` : '—');
  const pctNum = t => `${Math.round(t * 100)}%`;

  const eyesActive = ev.eyes.active;
  const eyesProp = ev.eyes.proposal;
  const countRow = {
    id: 'count',
    name: 'Chick counting',
    before: eyesActive.n > 0 ? `${eyesActive.exact}/${eyesActive.n} exact (avg err ${eyesActive.value.toFixed(2)})` : 'No counts answered',
    after: eyesProp && eyesProp.n > 0 ? `${eyesProp.exact}/${eyesProp.n} exact (avg err ${eyesProp.value.toFixed(2)})` : 'Needs at least 1 count',
    cutoffBefore: pctNum(eyesActive.threshold),
    cutoffAfter: eyesProp ? pctNum(eyesProp.threshold) : '—',
    meaning: !eyesProp
      ? 'Answer at least one count frame (not Uncountable) to test counting thresholds.'
      : eyesProp.threshold > eyesActive.threshold
        ? `Raised cutoff from ${pctNum(eyesActive.threshold)} to ${pctNum(eyesProp.threshold)} to drop low-confidence false boxes.`
        : eyesProp.threshold < eyesActive.threshold
          ? `Lowered cutoff from ${pctNum(eyesActive.threshold)} to ${pctNum(eyesProp.threshold)} so dimmer chicks are not missed.`
          : `Kept cutoff at ${pctNum(eyesActive.threshold)} because it already gave the lowest counting error.`,
    tech: eyesProp
      ? `Eyes cutoff ${eyesActive.threshold.toFixed(2)} → ${eyesProp.threshold.toFixed(2)} · MAE ${eyesActive.value.toFixed(2)} → ${eyesProp.value.toFixed(2)} (n=${eyesProp.n})`
      : 'No eligible count frames.',
  };

  const clumpBefore = evBaseSpatial.clumping.active;
  const clumpProp = ev.clumping.proposal;
  const clumpRow = {
    id: 'clumping',
    name: 'Clumping sensitivity',
    before: fmtPct(clumpBefore),
    after: ev.clumping.insufficientEvidence ? 'Needs both Yes & No' : fmtPct(clumpProp),
    cutoffBefore: `R < ${DEFAULT_BEHAVIOR.clumping_r_max.toFixed(2)}`,
    cutoffAfter: ev.clumping.insufficientEvidence ? 'Kept default' : `R < ${clumpProp.threshold.toFixed(2)}`,
    meaning: ev.clumping.insufficientEvidence
      ? 'Needs at least one Yes and one No answer to tune clumping; kept default R < 0.75.'
      : clumpProp.threshold < DEFAULT_BEHAVIOR.clumping_r_max
        ? `Lowered R cutoff (${DEFAULT_BEHAVIOR.clumping_r_max.toFixed(2)} → ${clumpProp.threshold.toFixed(2)}): requires tighter huddling, fewer false clumping alerts.`
        : clumpProp.threshold > DEFAULT_BEHAVIOR.clumping_r_max
          ? `Raised R cutoff (${DEFAULT_BEHAVIOR.clumping_r_max.toFixed(2)} → ${clumpProp.threshold.toFixed(2)}): flags clumping earlier.`
          : `Kept R < ${DEFAULT_BEHAVIOR.clumping_r_max.toFixed(2)} (best match to your labels).`,
    tech: `Clark–Evans R < ${clumpProp.threshold.toFixed(2)} · F1 ${fmtF1(clumpBefore)} → ${fmtF1(clumpProp)} (n=${ev.clumping.n}, pos=${ev.clumping.pos}, neg=${ev.clumping.neg})`,
  };

  const dispBefore = evBaseSpatial.dispersion.active;
  const dispProp = ev.dispersion.proposal;
  const dispRow = {
    id: 'dispersion',
    name: 'Dispersion sensitivity',
    before: fmtPct(dispBefore),
    after: ev.dispersion.insufficientEvidence ? 'Needs both Yes & No' : fmtPct(dispProp),
    cutoffBefore: `R > ${DEFAULT_BEHAVIOR.dispersion_r_min.toFixed(2)}`,
    cutoffAfter: ev.dispersion.insufficientEvidence ? 'Kept default' : `R > ${dispProp.threshold.toFixed(2)}`,
    meaning: ev.dispersion.insufficientEvidence
      ? 'Needs at least one Yes and one No answer to tune dispersion; kept default R > 1.15.'
      : dispProp.threshold > DEFAULT_BEHAVIOR.dispersion_r_min
        ? `Raised R cutoff (${DEFAULT_BEHAVIOR.dispersion_r_min.toFixed(2)} → ${dispProp.threshold.toFixed(2)}): requires wider spreading, less overreaction.`
        : dispProp.threshold < DEFAULT_BEHAVIOR.dispersion_r_min
          ? `Lowered R cutoff (${DEFAULT_BEHAVIOR.dispersion_r_min.toFixed(2)} → ${dispProp.threshold.toFixed(2)}): flags spread-out chicks sooner.`
          : `Kept R > ${DEFAULT_BEHAVIOR.dispersion_r_min.toFixed(2)} (best match to your labels).`,
    tech: `Clark–Evans R > ${dispProp.threshold.toFixed(2)} · F1 ${fmtF1(dispBefore)} → ${fmtF1(dispProp)} (n=${ev.dispersion.n}, pos=${ev.dispersion.pos}, neg=${ev.dispersion.neg})`,
  };

  const boxBefore = ev.boxes.active;
  const boxAfter = ev.boxes.proposal;
  const boxRow = {
    id: 'boxes',
    name: 'Chick box check',
    before: fmtPct(boxBefore),
    after: boxAfter.n > 0 ? fmtPct(boxAfter) : 'No boxes answered',
    cutoffBefore: pctNum(boxBefore.threshold),
    cutoffAfter: pctNum(boxAfter.threshold),
    meaning: boxAfter.n === 0
      ? 'Answer at least one box check to see how the shared Eyes cutoff filters non-chicks.'
      : `Shares the Eyes cutoff (${pctNum(boxBefore.threshold)} → ${pctNum(boxAfter.threshold)}) and breaks ties when two cutoffs have equal count error; does not retrain the model.`,
    tech: `Shared Eyes cutoff ${boxBefore.threshold.toFixed(2)} → ${boxAfter.threshold.toFixed(2)} · Box F1 ${fmtF1(boxBefore)} → ${fmtF1(boxAfter)} (n=${ev.boxes.n})`,
  };

  const voiceBefore = ev.voice.active;
  const voiceProp = ev.voice.proposal;
  const voiceRow = {
    id: 'voice',
    name: 'Chick sound gate',
    before: fmtPct(voiceBefore),
    after: ev.voice.insufficientEvidence ? 'Needs both Yes & No' : fmtPct(voiceProp),
    cutoffBefore: `ratio ≥ ${DEFAULT_BEHAVIOR.voice_ratio_min.toFixed(2)}`,
    cutoffAfter: ev.voice.insufficientEvidence ? 'Kept default' : `ratio ≥ ${voiceProp.threshold.toFixed(2)}`,
    meaning: ev.voice.insufficientEvidence
      ? 'Needs at least one Yes (chick) and one No (noise) clip to tune the sound gate; kept default 0.20.'
      : voiceProp.threshold > DEFAULT_BEHAVIOR.voice_ratio_min
        ? `Raised voice ratio gate (${DEFAULT_BEHAVIOR.voice_ratio_min.toFixed(2)} → ${voiceProp.threshold.toFixed(2)}): blocks more fan/rattle noise before distress scoring.`
        : voiceProp.threshold < DEFAULT_BEHAVIOR.voice_ratio_min
          ? `Lowered voice ratio gate (${DEFAULT_BEHAVIOR.voice_ratio_min.toFixed(2)} → ${voiceProp.threshold.toFixed(2)}): lets quieter chick chirps pass.`
          : `Kept voice ratio gate at ${DEFAULT_BEHAVIOR.voice_ratio_min.toFixed(2)}.`,
    tech: `Voice ratio ≥ ${voiceProp.threshold.toFixed(2)} (1200–5500 Hz, > −55 dB) · F1 ${fmtF1(voiceBefore)} → ${fmtF1(voiceProp)} (n=${ev.voice.n})`,
  };

  const earsBefore = ev.ears.active;
  const earsProp = ev.ears.proposal;
  const distressRow = {
    id: 'distress',
    name: 'Distress call detection',
    before: fmtPct(earsBefore),
    after: earsProp ? fmtPct(earsProp) : 'No eligible ≥ 85% recall cutoff',
    cutoffBefore: pctNum(earsBefore.threshold),
    cutoffAfter: earsProp ? pctNum(earsProp.threshold) : '—',
    meaning: !earsProp
      ? `Needs at least one calm and one distressed chick clip with a cutoff meeting ≥ ${Math.round(EARS_RECALL_FLOOR * 100)}% distress recall.`
      : earsProp.threshold < earsBefore.threshold
        ? `Lowered distress cutoff (${earsBefore.threshold.toFixed(2)} → ${earsProp.threshold.toFixed(2)}) after the voice gate so urgent calls are not missed (recall ${fmtRecall(earsProp)}).`
        : earsProp.threshold > earsBefore.threshold
          ? `Raised distress cutoff (${earsBefore.threshold.toFixed(2)} → ${earsProp.threshold.toFixed(2)}) to cut false distress alarms while keeping ≥ 85% recall.`
          : `Kept distress cutoff at ${earsBefore.threshold.toFixed(2)} (recall ${fmtRecall(earsProp)}).`,
    tech: earsProp
      ? `Ears 3-of-5 vote cutoff ${earsBefore.threshold.toFixed(4)} → ${earsProp.threshold.toFixed(2)} · F1 ${fmtF1(earsBefore)} → ${fmtF1(earsProp)} · Recall ${fmtRecall(earsBefore)} → ${fmtRecall(earsProp)} (n=${ev.ears.scored})`
      : `Ears baseline ${earsBefore.threshold.toFixed(4)} · Recall ${fmtRecall(earsBefore)} (needs both classes & ≥ 85% recall; n=${ev.ears.scored})`,
  };

  // Concrete numerical example drawn from Frame A (feeder 0.41 vs chick 0.47).
  const baselineEyes = eyesActive.threshold;
  const chosenEyes = eyesProp ? eyesProp.threshold : baselineEyes;
  const feederKeptBefore = 0.41 >= baselineEyes;
  const chickKeptBefore = 0.47 >= baselineEyes;
  const feederKeptAfter = 0.41 >= chosenEyes;
  const chickKeptAfter = 0.47 >= chosenEyes;
  const frameADemo = {
    feederScore: 0.41,
    chickScore: 0.47,
    baselineThreshold: baselineEyes,
    tunedThreshold: chosenEyes,
    changed: Boolean(eyesProp && chosenEyes !== baselineEyes),
    hasProposal: Boolean(eyesProp),
    before: {
      threshold: baselineEyes,
      feederKept: feederKeptBefore,
      chickKept: chickKeptBefore,
    },
    after: {
      threshold: chosenEyes,
      feederKept: feederKeptAfter,
      chickKept: chickKeptAfter,
    },
  };
  const numericalExample =
    `Example from Brooder frame A: the feeder dish scored 41% and the dimmest chick scored 47%. ` +
    `At the starting ${pctNum(baselineEyes)} cutoff, the dish is ${feederKeptBefore ? 'counted as a chick' : 'ignored'} and the chick is ${chickKeptBefore ? 'kept' : 'missed'}. ` +
    `At ${pctNum(chosenEyes)}, the dish is ${feederKeptAfter ? 'still counted' : 'dropped'} while the 47% chick is ${chickKeptAfter ? 'kept' : 'missed'}.`;

  return {
    batch,
    labels,
    ev,
    rows: [countRow, clumpRow, dispRow, boxRow, voiceRow, distressRow],
    frameADemo,
    numericalExample,
  };
}

// Compute Clark-Evans R for each scene (useful for tests & technical disclosure).
export function tutorialSceneMetrics() {
  return TUTORIAL_SCENES.map(s => {
    const chicks = s.entities.filter(e => e.kind === 'chick').map(e => e.cm);
    return {key: s.key, chicks: chicks.length, r: Number(clarkEvansR(chicks, 100, 80).toFixed(4))};
  });
}

// ---------- In-memory UI controller (never persisted to Study localStorage) ----------
let tutSteps = buildTutorialSteps();
let tutHistory = []; // [{stepIndex, sensor, key, subcheck, boxIndex?, value}]
let tutIndex = 0;
let tutPreview = false;
let tutDemoMode = 'after'; // 'before' | 'after'
let tutRestartArmed = false;
let tutAudioUrl = null;
let tutOptionsOpen = false;

export function clearTutorialMedia() {
  const host = typeof document !== 'undefined' ? document.getElementById('tutorial') : null;
  if (host) host.querySelector('audio')?.pause();
  if (tutAudioUrl && typeof URL !== 'undefined') {
    URL.revokeObjectURL(tutAudioUrl);
    tutAudioUrl = null;
  }
}

export function resetTutorialState() {
  clearTutorialMedia();
  tutSteps = buildTutorialSteps();
  tutHistory = [];
  tutIndex = 0;
  tutPreview = false;
  tutDemoMode = 'after';
  tutRestartArmed = false;
}

export function answerTutorialStep(rawValue) {
  if (tutIndex >= tutSteps.length) return getTutorialState();
  const curStep = tutSteps[tutIndex];
  let value = 'uncertain';
  if (rawValue === 'yes' || rawValue === true) value = true;
  else if (rawValue === 'no' || rawValue === false) value = false;
  else if (rawValue !== 'uncertain') value = Number(rawValue);

  tutHistory.push({
    stepIndex: tutIndex,
    sensor: curStep.sensor,
    key: curStep.key,
    subcheck: curStep.subcheck,
    boxIndex: curStep.boxIndex,
    value,
  });
  tutIndex++;
  tutPreview = false;
  tutRestartArmed = false;
  return getTutorialState();
}

export function undoTutorialStep() {
  if (!tutHistory.length) return getTutorialState();
  const prev = tutHistory.pop();
  tutIndex = prev.stepIndex;
  tutPreview = false;
  tutRestartArmed = false;
  return getTutorialState();
}

export function previewTutorialResults() {
  if (!tutHistory.length && tutIndex < tutSteps.length) return getTutorialState();
  tutPreview = true;
  tutRestartArmed = false;
  return getTutorialState();
}

export function resumeTutorial() {
  tutPreview = false;
  tutRestartArmed = false;
  return getTutorialState();
}

export function setTutorialDemoMode(mode) {
  tutDemoMode = mode === 'before' ? 'before' : 'after';
  return getTutorialState();
}

function answeredSet() {
  return new Set(tutHistory.map(h => h.stepIndex));
}

function chapterProgress(chapterId, answered = answeredSet()) {
  const indices = tutSteps
    .map((s, i) => (s.chapter === chapterId ? i : -1))
    .filter(i => i >= 0);
  const done = indices.filter(i => answered.has(i)).length;
  return {done, total: indices.length};
}

function subcheckProgress(subcheckId, answered = answeredSet()) {
  const indices = tutSteps
    .map((s, i) => (s.subcheck === subcheckId ? i : -1))
    .filter(i => i >= 0);
  const done = indices.filter(i => answered.has(i)).length;
  return {done, total: indices.length};
}

export function getTutorialProgress() {
  const answered = answeredSet();
  const chapters = TUTORIAL_CHAPTERS.map(ch => {
    const p = chapterProgress(ch.id, answered);
    const out = {id: ch.id, num: ch.num, label: ch.label, done: p.done, total: p.total, complete: p.done >= p.total};
    if (ch.id === 'behavior') {
      out.clumping = subcheckProgress('clumping', answered);
      out.dispersion = subcheckProgress('dispersion', answered);
    }
    return out;
  });
  return {
    answered: tutHistory.length,
    total: tutSteps.length,
    ratio: tutSteps.length ? tutHistory.length / tutSteps.length : 0,
    chapters,
  };
}

export function getTutorialState() {
  const complete = tutIndex >= tutSteps.length;
  return {
    total: tutSteps.length,
    index: tutIndex,
    answered: tutHistory.length,
    done: complete,
    preview: tutPreview && !complete,
    showingResults: complete || tutPreview,
    demoMode: tutDemoMode,
    restartArmed: tutRestartArmed,
    history: tutHistory,
    progress: getTutorialProgress(),
  };
}

function renderFrameADemoHtml(demo, mode) {
  const activeMode = mode === 'before' ? 'before' : 'after';
  const cur = activeMode === 'before' ? demo.before : demo.after;
  const pct = t => `${Math.round(t * 100)}%`;
  const markerLeft = Math.max(0, Math.min(100, Math.round(cur.threshold * 100)));
  const feederPos = Math.round(demo.feederScore * 100);
  const chickPos = Math.round(demo.chickScore * 100);
  const statusLine = !demo.hasProposal
    ? `Answer at least one count question to compute a calibrated Eyes cutoff (currently showing ${pct(demo.baselineThreshold)}).`
    : demo.changed
      ? `At ${pct(cur.threshold)}, the 41% feeder dish is ${cur.feederKept ? 'counted as a chick' : 'dropped'} and the 47% chick is ${cur.chickKept ? 'kept' : 'missed'}.`
      : `Cutoff stayed at ${pct(cur.threshold)} based on your answers: the 41% feeder dish is ${cur.feederKept ? 'counted as a chick' : 'dropped'} and the 47% chick is ${cur.chickKept ? 'kept' : 'missed'}.`;

  return `
    <div class="tutDemoCard" aria-label="Interactive threshold example for Brooder frame A">
      <div class="tutDemoHead">
        <div>
          <h3>How a threshold change works (Brooder frame A)</h3>
          <p class="hint">Toggle between the starting and calibrated Eyes cutoffs to see which detections pass.</p>
        </div>
        <div class="tutDemoToggle" role="group" aria-label="Threshold comparison view">
          <button type="button" data-tut-demo="before" aria-pressed="${activeMode === 'before'}">Starting (${pct(demo.baselineThreshold)})</button>
          <button type="button" data-tut-demo="after" aria-pressed="${activeMode === 'after'}">${demo.hasProposal ? `Calibrated (${pct(demo.tunedThreshold)})` : `Current (${pct(demo.tunedThreshold)})`}</button>
        </div>
      </div>
      <div class="tutScaleWrap">
        <div class="tutScaleTrack" aria-hidden="true">
          <div class="tutScaleReject" style="width:${markerLeft}%"></div>
          <div class="tutScaleMarker" style="left:${markerLeft}%"><span>${pct(cur.threshold)}</span></div>
          <div class="tutScaleDot ${cur.feederKept ? 'kept warn' : 'dropped'}" style="left:${feederPos}%" title="Feeder dish 41%"></div>
          <div class="tutScaleDot ${cur.chickKept ? 'kept good' : 'dropped warn'}" style="left:${chickPos}%" title="Dimmest chick 47%"></div>
        </div>
        <div class="tutScaleTicks" aria-hidden="true"><span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div>
      </div>
      <div class="tutDemoOutcomes">
        <div class="tutDemoItem ${cur.feederKept ? 'warn' : 'good'}">
          <strong>Feeder dish · 41% score</strong>
          <span>${cur.feederKept ? 'Accepted (false count)' : 'Rejected (ignored)'}</span>
        </div>
        <div class="tutDemoItem ${cur.chickKept ? 'good' : 'warn'}">
          <strong>Dimmest chick · 47% score</strong>
          <span>${cur.chickKept ? 'Accepted (counted)' : 'Missed (below cutoff)'}</span>
        </div>
      </div>
      <p class="tutDemoNote">${escape(statusLine)}</p>
    </div>
  `;
}

export function renderTutorial({onSwitchToStudy, onSwitchToLegacy, onOpenPi, preserveFocus = false}) {
  const host = document.getElementById('tutorial');
  if (!host) return;
  clearTutorialMedia();

  const reviewer = getSessionReviewer();
  const state = getTutorialState();
  const isComplete = state.done;
  const showResults = state.showingResults;
  const curStep = isComplete ? null : tutSteps[tutIndex];
  const activeChapter = showResults ? 'results' : (curStep ? curStep.chapter : 'done');
  const prog = state.progress;
  const dashOffset = (1 - prog.ratio).toFixed(4);

  const railItems = prog.chapters.map(ch => {
    const current = !showResults && activeChapter === ch.id;
    const statusText = ch.complete ? 'Complete' : current ? 'Current' : ch.done > 0 ? 'In progress' : 'Upcoming';
    const subHtml = ch.id === 'behavior'
      ? `<span class="tutRailSub">Clump ${ch.clumping.done}/${ch.clumping.total} · Spread ${ch.dispersion.done}/${ch.dispersion.total}</span>`
      : '';
    return (
      `<li class="tutRailStop ${current ? 'current' : ''} ${ch.complete ? 'done' : ''}" ${current ? 'aria-current="step"' : ''}>` +
      `<span class="tutRailDot" aria-hidden="true">${ch.complete ? '✓' : ch.num}</span>` +
      `<span class="tutRailText">` +
      `<strong>${escape(ch.label)}</strong>` +
      `<span class="tutRailCount">${ch.done}/${ch.total}<span class="srOnly"> (${statusText})</span></span>` +
      subHtml +
      `</span>` +
      `</li>`
    );
  }).join('');

  const curChapterObj = curStep ? prog.chapters.find(c => c.id === curStep.chapter) : null;
  const mobileSummaryLabel = showResults
    ? (isComplete ? `Practice complete · ${prog.answered}/${prog.total}` : `Previewing results · ${prog.answered}/${prog.total} answered`)
    : `Check ${curChapterObj?.num || 1} of 5: ${curChapterObj?.label || ''} · ${prog.answered}/${prog.total}`;

  const railHtml = `
    <div class="tutRailBar" aria-label="Practice progress">
      <div class="tutRailTrackWrap" aria-hidden="true">
        <svg class="tutRailSvg" viewBox="0 0 1000 8" preserveAspectRatio="none">
          <path class="tutRailGhost" d="M 0 4 L 1000 4" pathLength="1" />
          <path class="tutRailFill" d="M 0 4 L 1000 4" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="${dashOffset}" />
        </svg>
      </div>
      <ol class="tutRailDesktop">${railItems}</ol>
      <details class="tutRailMobile">
        <summary>
          <span>${escape(mobileSummaryLabel)}</span>
          <span class="tutRailToggleHint">All 5 checks</span>
        </summary>
        <ol class="tutRailMobileList">${railItems}</ol>
      </details>
    </div>
  `;

  let bodyHtml = '';
  if (showResults) {
    const res = evaluateTutorial(tutHistory);
    const compareCards = res.rows.map(r => (
      `<div class="tutCompareRow">` +
      `<div class="tutCompareName"><strong>${escape(r.name)}</strong><span class="tutCutoffPair">${escape(r.cutoffBefore)} → ${escape(r.cutoffAfter)}</span></div>` +
      `<dl class="tutCompareMetrics">` +
      `<div><dt>Before</dt><dd>${escape(r.before)}</dd></div>` +
      `<div><dt>After</dt><dd>${escape(r.after)}</dd></div>` +
      `</dl>` +
      `<p class="tutCompareMeaning">${escape(r.meaning)}</p>` +
      `</div>`
    )).join('');
    const techList = res.rows.map(r => `<li><strong>${escape(r.name)}:</strong> ${escape(r.tech)}</li>`).join('');
    const bannerTitle = isComplete
      ? 'Practice results (simulated only)'
      : `Partial preview · ${tutHistory.length} of ${tutSteps.length} answered (simulated only)`;
    const bannerCopy = isComplete
      ? `Calculated from all ${tutHistory.length} answers using the exact same calibration engine as Study Cycle 1. No Study records, Pi files, or heater controls were changed.`
      : `Calculated from your ${tutHistory.length} answers so far. Unanswered checks keep their starting defaults until you resume.`;
    const resumeBtn = !isComplete
      ? `<button type="button" class="primary" id="tutResume">Resume at step ${tutIndex + 1}</button>`
      : '';
    const studyBtnClass = isComplete ? 'primary' : '';

    bodyHtml = `
      <div class="tutResults">
        <div class="tutResultBanner ${isComplete ? '' : 'partial'}">
          <h2 class="tutResultsTitle" tabindex="-1">${escape(bannerTitle)}</h2>
          <p>${escape(bannerCopy)}</p>
        </div>
        ${renderFrameADemoHtml(res.frameADemo, tutDemoMode)}
        <div class="tutCompareList" aria-label="Before and after calibration comparison">
          ${compareCards}
        </div>
        <p class="hint">Practice uses synthetic drawings and teaching tones, not real flock recordings. Approving and exporting a deployable v3 JSON file is only allowed in <strong>Study → Cycle 1</strong> with a real Pi bundle.</p>
        <details class="piDetails">
          <summary>View technical details</summary>
          <ul class="tutTechList">${techList}</ul>
          <p class="hint">Notes: Clumping and dispersion are evaluated independently on Clark–Evans R; Chick count and Chick box share one Eyes cutoff (box labels break ties only, no model retraining); Chick sound ratio gates clips before 3-of-5 distress voting (≥ 85% recall floor). Camera and microphone never control the heater.</p>
        </details>
        <div class="tutFooterActions">
          ${resumeBtn}
          <button type="button" id="tutUndo" ${tutHistory.length ? '' : 'disabled'}>Undo last answer</button>
          <button type="button" id="tutRestart" ${tutHistory.length ? '' : 'disabled'}>${tutRestartArmed ? 'Confirm restart?' : 'Restart practice'}</button>
          <button type="button" class="${studyBtnClass}" id="tutGoStudy">Go to Study (Cycle 1)</button>
        </div>
      </div>
    `;
  } else {
    const chInfo = TUTORIAL_CHAPTERS.find(c => c.id === curStep.chapter);
    let mediaHtml = '';
    if (curStep.scene) {
      const hl = curStep.subcheck === 'boxes' ? curStep.boxIndex : null;
      mediaHtml = `
        <div class="tutMedia">
          ${tutorialSceneSvg(curStep.scene, hl)}
          <p class="tutCaption"><strong>${escape(curStep.scene.title)}</strong> · ${escape(curStep.scene.caption)}</p>
        </div>
      `;
    } else if (curStep.clip) {
      const blob = syntheticTutorialClip(curStep.clip.kind);
      tutAudioUrl = URL.createObjectURL(blob);
      mediaHtml = `
        <div class="tutMedia sound">
          <div class="tutAudioBadge">Synthetic audio clip · ${escape(curStep.clip.title)}</div>
          <audio controls preload="metadata" src="${tutAudioUrl}" aria-label="${escape(curStep.clip.title)}"></audio>
          <p class="tutCaption">${escape(curStep.clip.hint)}</p>
        </div>
      `;
    }

    let controlsHtml = '';
    if (curStep.subcheck === 'count') {
      const nums = Array.from({length: 13}, (_, n) => (
        `<button type="button" class="tapBtn" data-tut-val="${n}">${n}</button>`
      )).join('');
      controlsHtml = `
        <div class="tapGrid tutNumGrid">
          ${nums}
          <button type="button" class="tapBtn tapBtnWarn" data-tut-val="uncertain">Uncountable</button>
        </div>
      `;
    } else {
      controlsHtml = `
        <div class="tapChoices tutChoiceGrid">
          <button type="button" class="tapBtn" data-tut-val="yes">Yes</button>
          <button type="button" class="tapBtn" data-tut-val="no">No</button>
          <button type="button" class="tapBtn tapBtnWarn" data-tut-val="uncertain">Uncertain</button>
        </div>
      `;
    }

    bodyHtml = `
      <div class="tutDesk">
        <div class="tutDeskHeader">
          <div class="tutStepMeta">
            <span>Step ${tutIndex + 1} of ${tutSteps.length} · ${escape(chInfo.label)}</span>
            <span aria-live="polite">${tutHistory.length} answered</span>
          </div>
          <h2 class="tutPrompt" tabindex="-1">${escape(curStep.prompt)}</h2>
          <p class="tutHint">${escape(chInfo.hint)}</p>
        </div>
        <div class="tutDeskMedia">
          ${mediaHtml}
        </div>
        <div class="tutDeskControls">
          <div class="tapBlock tutTapBlock">
            ${controlsHtml}
          </div>
          <div class="tutFooterActions">
            <button type="button" id="tutUndo" ${tutHistory.length ? '' : 'disabled'}>Undo</button>
            <button type="button" id="tutSkipResults" ${tutHistory.length ? '' : 'disabled'}>Preview results (${tutHistory.length})</button>
            <button type="button" id="tutRestart" class="tutSubtleBtn" ${tutHistory.length ? '' : 'disabled'}>${tutRestartArmed ? 'Confirm restart?' : 'Restart'}</button>
          </div>
        </div>
      </div>
    `;
  }

  host.innerHTML = `
    <div class="tutShell">
      ${railHtml}
      <div class="tutMain">
        ${bodyHtml}
      </div>
      <details class="tutOptions" id="tutOptions" ${tutOptionsOpen ? 'open' : ''}>
        <summary>Practice options${reviewer ? ` · Reviewer: ${escape(reviewer)}` : ''}</summary>
        <div class="tutOptionsBody">
          <div class="tutReviewerRow">
            <label for="tutReviewer">Reviewer name <span>(optional, kept for this session only)</span>
              <input id="tutReviewer" maxlength="60" autocomplete="off" placeholder="Your name or initials" value="${escape(reviewer)}">
            </label>
            <button type="button" id="tutSaveReviewer">${reviewer ? 'Update name' : 'Save name'}</button>
          </div>
          <div class="tutModeLinks">
            <button type="button" id="tutOpenPi">Open Pi bundle (practice)</button>
            <button type="button" id="tutLegacyBtn">Legacy 2-score sandbox</button>
          </div>
        </div>
      </details>
    </div>
  `;

  const optsEl = host.querySelector('#tutOptions');
  optsEl?.addEventListener('toggle', () => {
    tutOptionsOpen = optsEl.open;
  });

  const revInput = host.querySelector('#tutReviewer');
  const saveRev = () => {
    setSessionReviewer(revInput?.value || '');
    const savedName = getSessionReviewer();
    const btn = host.querySelector('#tutSaveReviewer');
    if (btn) btn.textContent = savedName ? 'Update name' : 'Save name';
    const sum = optsEl?.querySelector('summary');
    if (sum) sum.textContent = savedName ? `Practice options · Reviewer: ${savedName}` : 'Practice options';
  };
  host.querySelector('#tutSaveReviewer')?.addEventListener('click', saveRev);
  revInput?.addEventListener('change', saveRev);

  host.querySelector('#tutOpenPi')?.addEventListener('click', () => onOpenPi?.());
  host.querySelector('#tutLegacyBtn')?.addEventListener('click', () => {
    clearTutorialMedia();
    onSwitchToLegacy?.();
  });
  host.querySelector('#tutGoStudy')?.addEventListener('click', () => {
    clearTutorialMedia();
    onSwitchToStudy?.();
  });

  const rerender = (focusTarget = null) => {
    renderTutorial({onSwitchToStudy, onSwitchToLegacy, onOpenPi});
    if (focusTarget) {
      host.querySelector(focusTarget)?.focus({preventScroll: true});
    }
  };

  host.querySelector('#tutUndo')?.addEventListener('click', () => {
    if (!tutHistory.length) return;
    undoTutorialStep();
    rerender('.tutPrompt');
  });

  host.querySelector('#tutRestart')?.addEventListener('click', () => {
    if (!tutHistory.length) return;
    if (!tutRestartArmed) {
      tutRestartArmed = true;
      rerender('#tutRestart');
      return;
    }
    resetTutorialState();
    rerender('.tutPrompt');
  });

  host.querySelector('#tutSkipResults')?.addEventListener('click', () => {
    if (!tutHistory.length) return;
    previewTutorialResults();
    rerender('.tutResultsTitle');
  });

  host.querySelector('#tutResume')?.addEventListener('click', () => {
    resumeTutorial();
    rerender('.tutPrompt');
  });

  host.querySelectorAll('[data-tut-demo]').forEach(btn => {
    btn.addEventListener('click', () => {
      setTutorialDemoMode(btn.getAttribute('data-tut-demo'));
      rerender(`[data-tut-demo="${tutDemoMode}"]`);
    });
  });

  if (!showResults && curStep) {
    host.querySelectorAll('[data-tut-val]').forEach(btn => {
      btn.addEventListener('click', () => {
        answerTutorialStep(btn.getAttribute('data-tut-val'));
        rerender(tutIndex >= tutSteps.length ? '.tutResultsTitle' : '.tutPrompt');
      });
    });
  }

  if (preserveFocus) {
    host.querySelector(showResults ? '.tutResultsTitle' : '.tutPrompt')?.focus({preventScroll: true});
  }
}

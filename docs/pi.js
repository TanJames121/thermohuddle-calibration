// Pure Pi batch.v1 import, k-of-n voting, 5-check Cycle-1 calibration, paired C2-C4 holdout, and config.v3 approval.
export const pinned = Object.freeze({
  eyes: '009da90b9b796c2e284ecf90510c5e63c5e3fd8c438d0e7e6fa4b2d501d5f363',
  ears: '1182e2d693a20ae322bb5f3f937ac4dbc921b650fd71f66f4604fa85a60b7e55',
});

export const COARSE_GRID = Object.freeze([0.30, 0.35, 0.40, 0.45, 0.50]);
export const SWEEP_GRID = Object.freeze(Array.from({length: 21}, (_, i) => Number((0.30 + i * 0.01).toFixed(2))));
export const CLUMPING_GRID = Object.freeze([0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90]);
export const DISPERSION_GRID = Object.freeze([1.05, 1.10, 1.15, 1.20, 1.25, 1.30, 1.35]);
export const VOICE_RATIO_GRID = Object.freeze([0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50]);
export const EARS_RECALL_FLOOR = 0.85;

export const DEFAULT_LIGHTING = Object.freeze({
  min_mean_luma: 15.0,
  max_mean_luma: 240.0,
  min_std_luma: 5.0,
  max_dark_frac: 0.90,
  max_bright_frac: 0.85,
});

export const DEFAULT_EYES = Object.freeze({
  counting_threshold: 0.40,
  iou: 0.50,
  lighting: DEFAULT_LIGHTING,
});

export const DEFAULT_EARS = Object.freeze({
  threshold: 0.9059,
  vote_k: 3,
  vote_n: 5,
  fan_blank_s: 600,
  quiet_floor_db: -55.0,
});

export const DEFAULT_BEHAVIOR = Object.freeze({
  clumping_r_max: 0.75,
  dispersion_r_min: 1.15,
  voice_ratio_min: 0.20,
});

const SHA_RE = /^[0-9a-f]{64}$/;
const VISION_MEDIA_RE = /^media\/vision\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/i;
const AUDIO_MEDIA_RE = /^media\/audio\/[a-zA-Z0-9._-]+\.wav$/i;

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

function isPlainObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function isSha(s) {
  return typeof s === 'string' && SHA_RE.test(s);
}

function isFiniteNum(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function isProb(n) {
  return isFiniteNum(n) && n >= 0 && n <= 1;
}

function checkRange(val, lo, hi, label, {loInc = true, hiInc = true} = {}) {
  check(isFiniteNum(val), `${label} must be a finite number.`);
  const okLo = loInc ? val >= lo : val > lo;
  const okHi = hiInc ? val <= hi : val < hi;
  check(okLo && okHi, `${label} must be within ${loInc ? '[' : '('}${lo}, ${hi}${hiInc ? ']' : ')'}.`);
  return val;
}

export async function digest(input) {
  let bytes;
  if (typeof input === 'string') {
    bytes = new TextEncoder().encode(input);
  } else if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else if (input && typeof input.arrayBuffer === 'function') {
    bytes = new Uint8Array(await input.arrayBuffer());
  } else {
    throw new Error('Unsupported input for SHA-256 digest.');
  }
  const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuf), b => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyMedia(fileOrBlob, expectedSha) {
  check(isSha(expectedSha), 'Expected media SHA-256 must be 64 lowercase hex characters.');
  const actual = await digest(fileOrBlob);
  if (actual !== expectedSha) {
    throw new Error(`Media integrity hash mismatch: expected ${expectedSha.slice(0, 12)}…, got ${actual.slice(0, 12)}….`);
  }
  return actual;
}

function validateMediaPath(rel, stream) {
  check(typeof rel === 'string' && rel.length > 0, 'Media path must be a non-empty string.');
  check(!rel.startsWith('/') && !rel.includes('\\') && !rel.includes('..') && !/^[a-zA-Z]:/.test(rel),
    `Invalid media path "${rel}": relative forward-slash paths only.`);
  if (stream === 'vision') {
    check(VISION_MEDIA_RE.test(rel), `Invalid vision media path "${rel}".`);
  } else if (stream === 'audio') {
    check(AUDIO_MEDIA_RE.test(rel), `Invalid audio media path "${rel}".`);
  } else {
    check(VISION_MEDIA_RE.test(rel) || AUDIO_MEDIA_RE.test(rel), `Invalid media path "${rel}".`);
  }
}

function validateBoxRow(row, label) {
  check(Array.isArray(row) && row.length === 6, `${label}: expected [x1, y1, x2, y2, score, cls].`);
  const [x1, y1, x2, y2, score, cls] = row;
  check(isFiniteNum(x1) && isFiniteNum(y1) && isFiniteNum(x2) && isFiniteNum(y2) && x2 > x1 && y2 > y1,
    `${label}: invalid pixel box coordinates.`);
  check(isProb(score), `${label}: detection score must be in [0, 1].`);
  check(Number.isInteger(cls) && cls >= 0, `${label}: class ID must be a non-negative integer.`);
  return [x1, y1, x2, y2, score, cls];
}

export function validateSettings(settings = {}) {
  const s = settings ?? {};
  const eyesBaseline = s.eyesBaseline !== undefined
    ? checkRange(Number(s.eyesBaseline), 0.30, 0.50, 'Eyes baseline threshold')
    : DEFAULT_EYES.counting_threshold;
  const voteK = s.voteK !== undefined ? Number(s.voteK) : DEFAULT_EARS.vote_k;
  const voteN = s.voteN !== undefined ? Number(s.voteN) : DEFAULT_EARS.vote_n;
  check(Number.isInteger(voteK) && Number.isInteger(voteN) && voteK >= 1 && voteK <= voteN && voteN <= 10,
    'Ears vote k/n must be integers with 1 <= k <= n <= 10.');
  const fanBlankS = s.fanBlankS !== undefined
    ? checkRange(Number(s.fanBlankS), 0.0, 3600.0, 'ears.fan_blank_s')
    : DEFAULT_EARS.fan_blank_s;
  const quietFloorDb = s.quietFloorDb !== undefined
    ? checkRange(Number(s.quietFloorDb), -90.0, -20.0, 'ears.quiet_floor_db')
    : DEFAULT_EARS.quiet_floor_db;

  const rawL = s.lighting ?? {};
  const lighting = {
    min_mean_luma: checkRange(Number(rawL.min_mean_luma ?? DEFAULT_LIGHTING.min_mean_luma), 0.0, 100.0, 'eyes.lighting.min_mean_luma'),
    max_mean_luma: checkRange(Number(rawL.max_mean_luma ?? DEFAULT_LIGHTING.max_mean_luma), 150.0, 255.0, 'eyes.lighting.max_mean_luma'),
    min_std_luma: checkRange(Number(rawL.min_std_luma ?? DEFAULT_LIGHTING.min_std_luma), 0.0, 50.0, 'eyes.lighting.min_std_luma'),
    max_dark_frac: checkRange(Number(rawL.max_dark_frac ?? DEFAULT_LIGHTING.max_dark_frac), 0.0, 1.0, 'eyes.lighting.max_dark_frac', {loInc: false}),
    max_bright_frac: checkRange(Number(rawL.max_bright_frac ?? DEFAULT_LIGHTING.max_bright_frac), 0.0, 1.0, 'eyes.lighting.max_bright_frac', {loInc: false}),
  };
  return {
    eyesBaseline,
    voteK,
    voteN,
    fanBlankS,
    quietFloorDb,
    lighting,
    note: typeof s.note === 'string' ? s.note.trim().slice(0, 500) : '',
  };
}

export function parseBatch(raw, cycle, expectedFrozenSha = null) {
  check(isPlainObject(raw), 'Expected a JSON object for thermohuddle.batch.v1.');
  check(raw.schema === 'thermohuddle.batch.v1', 'Expected schema "thermohuddle.batch.v1".');
  check([0, 1, 2, 3, 4].includes(cycle), 'Cycle must be 0 (Practice) or 1..4 (Study).');
  const isPractice = cycle === 0;

  check(Array.isArray(raw.cycles), 'Bundle is missing cycles array.');
  if (isPractice) {
    check(raw.cycles.length === 0, 'Practice view only accepts practice bundles (cycles: []).');
  } else {
    check(raw.cycles.length === 1 && raw.cycles[0] === cycle,
      `Cycle mismatch: expected [${cycle}] for active Cycle ${cycle}, got [${raw.cycles.join(', ')}].`);
  }

  check(isPlainObject(raw.files), 'Bundle is missing files manifest.');
  const files = {};
  for (const [rel, sha] of Object.entries(raw.files)) {
    validateMediaPath(rel, null);
    check(isSha(sha), `Invalid SHA-256 hash for file "${rel}".`);
    files[rel] = sha;
  }

  const rawVision = Array.isArray(raw.vision) ? raw.vision : [];
  const rawAudio = Array.isArray(raw.audio) ? raw.audio : [];
  check(rawVision.length > 0 || rawAudio.length > 0, 'Bundle contains no vision or audio records with media.');

  const configShas = Array.isArray(raw.config_sha256s) ? raw.config_sha256s : [];
  let parentSha = null;
  if (!isPractice) {
    check(configShas.length === 1 && isSha(configShas[0]),
      'Real study bundle must have exactly one valid config_sha256 across all records.');
    parentSha = configShas[0];
    if (cycle >= 2) {
      check(isSha(expectedFrozenSha), 'Frozen Cycles 2–4 require an approved config SHA-256.');
      check(parentSha === expectedFrozenSha,
        `Frozen config mismatch: bundle used ${parentSha.slice(0, 12)}…, expected ${expectedFrozenSha.slice(0, 12)}….`);
    }
  } else if (configShas.length === 1 && isSha(configShas[0])) {
    parentSha = configShas[0];
  } else {
    for (const s of configShas) check(isSha(s), 'Malformed config_sha256 in bundle.');
  }

  let measuredEyesConf = DEFAULT_EYES.counting_threshold;
  let measuredIou = DEFAULT_EYES.iou;
  let measuredEarsThresh = DEFAULT_EARS.threshold;
  let measuredVote = [DEFAULT_EARS.vote_k, DEFAULT_EARS.vote_n];
  let measuredQuietFloor = DEFAULT_EARS.quiet_floor_db;
  let measuredFanBlank = DEFAULT_EARS.fan_blank_s;

  const seenVisionUtc = new Set();
  const vision = [];
  for (let i = 0; i < rawVision.length; i++) {
    const r = rawVision[i];
    const tag = `Vision[${i}]`;
    check(isPlainObject(r), `${tag}: expected object.`);
    check(r.schema_version === 2, `${tag}: expected schema_version 2.`);
    check(r.stream === 'vision', `${tag}: expected stream "vision".`);
    check(typeof r.utc === 'string' && r.utc.length > 0 && !seenVisionUtc.has(r.utc), `${tag}: missing or duplicate utc.`);
    seenVisionUtc.add(r.utc);

    if (isPractice) {
      check(r.cycle === null || r.cycle === undefined, `${tag}: practice bundle cannot contain non-null cycle.`);
    } else {
      check(r.cycle === cycle, `${tag}: record cycle ${r.cycle} does not match Cycle ${cycle}.`);
      check(r.config_sha256 === parentSha, `${tag}: config_sha256 does not match bundle parent SHA.`);
    }

    const cfg = isPlainObject(r.config) ? r.config : {};
    if (!isPractice) {
      check(cfg.origin !== 'practice', `${tag}: practice-origin data cannot be imported into Study.`);
      check(isPlainObject(r.model) && r.model.sha256 === pinned.eyes,
        `${tag}: Eyes model SHA-256 does not match pinned YOLO11n ONNX.`);
    } else if (isPlainObject(r.model) && r.model.sha256 != null) {
      check(isSha(r.model.sha256), `${tag}: malformed model SHA-256.`);
    }

    if (isFiniteNum(cfg.confidence) && cfg.confidence >= 0.05 && cfg.confidence <= 0.95) {
      measuredEyesConf = cfg.confidence;
    }
    if (isFiniteNum(cfg.iou) && cfg.iou > 0 && cfg.iou <= 1) {
      measuredIou = cfg.iou;
    }

    const pred = r.prediction;
    check(isPlainObject(pred), `${tag}: missing prediction object.`);
    const media = pred.media ?? null;
    if (media !== null) {
      validateMediaPath(media, 'vision');
      check(Object.hasOwn(files, media), `${tag}: media "${media}" missing from bundle files manifest.`);
    }

    let scoredBoxes = null;
    if (pred.scored_boxes !== null && pred.scored_boxes !== undefined) {
      check(Array.isArray(pred.scored_boxes), `${tag}: scored_boxes must be an array or null.`);
      scoredBoxes = pred.scored_boxes.map((row, bi) => validateBoxRow(row, `${tag}.scored_boxes[${bi}]`));
    }
    let scoredPointsCm = null;
    if (pred.scored_points_cm !== null && pred.scored_points_cm !== undefined) {
      check(Array.isArray(pred.scored_points_cm), `${tag}: scored_points_cm must be an array or null.`);
      if (scoredBoxes !== null) {
        check(pred.scored_points_cm.length === scoredBoxes.length, `${tag}: scored_points_cm length must match scored_boxes.`);
      }
      scoredPointsCm = pred.scored_points_cm.map((pt, pi) => {
        check(Array.isArray(pt) && pt.length === 2 && isFiniteNum(pt[0]) && isFiniteNum(pt[1]),
          `${tag}.scored_points_cm[${pi}]: expected finite [x_cm, z_cm].`);
        return [pt[0], pt[1]];
      });
    }
    const scoreFloor = pred.score_floor ?? null;
    if (scoreFloor !== null) check(isProb(scoreFloor), `${tag}: invalid score_floor.`);

    const lightingOk = pred.lighting_ok !== false;
    const mapped = pred.mapped === true;
    const reasons = [];
    if (!lightingOk) reasons.push(`lighting:${pred.lighting_reason || 'failed'}`);
    if (scoredBoxes === null) reasons.push('no_scored_boxes');
    if (scoreFloor === null || scoreFloor > 0.30) reasons.push('score_floor_too_high');
    if (!isPractice && !mapped) reasons.push('unmapped_aruco');

    vision.push({
      key: `v${i}`,
      utc: r.utc,
      media,
      mediaSha: media ? files[media] : null,
      scoredBoxes,
      scoredPointsCm: mapped ? scoredPointsCm : null,
      scoreFloor,
      lightingOk,
      lightingReason: pred.lighting_reason || (lightingOk ? 'ok' : 'unknown'),
      mapped,
      quality: isPlainObject(pred.quality) ? {
        luma_mean: isFiniteNum(pred.quality.luma_mean) ? pred.quality.luma_mean : null,
        luma_std: isFiniteNum(pred.quality.luma_std) ? pred.quality.luma_std : null,
        blur_var: isFiniteNum(pred.quality.blur_var) ? pred.quality.blur_var : null,
      } : null,
      eligible: reasons.length === 0,
      excludeReasons: reasons,
    });
  }

  const seenAudioUtc = new Set();
  const audio = [];
  for (let i = 0; i < rawAudio.length; i++) {
    const r = rawAudio[i];
    const tag = `Audio[${i}]`;
    check(isPlainObject(r), `${tag}: expected object.`);
    check(r.schema_version === 2, `${tag}: expected schema_version 2.`);
    check(r.stream === 'audio', `${tag}: expected stream "audio".`);
    check(typeof r.utc === 'string' && r.utc.length > 0 && !seenAudioUtc.has(r.utc), `${tag}: missing or duplicate utc.`);
    seenAudioUtc.add(r.utc);

    if (isPractice) {
      check(r.cycle === null || r.cycle === undefined, `${tag}: practice bundle cannot contain non-null cycle.`);
    } else {
      check(r.cycle === cycle, `${tag}: record cycle ${r.cycle} does not match Cycle ${cycle}.`);
      check(r.config_sha256 === parentSha, `${tag}: config_sha256 does not match bundle parent SHA.`);
    }

    const cfg = isPlainObject(r.config) ? r.config : {};
    if (!isPractice) {
      check(cfg.origin !== 'practice', `${tag}: practice-origin data cannot be imported into Study.`);
      check(isPlainObject(r.model) && r.model.sha256 === pinned.ears,
        `${tag}: Ears model SHA-256 does not match pinned TinyDistressCNN ONNX.`);
    } else if (isPlainObject(r.model) && r.model.sha256 != null) {
      check(isSha(r.model.sha256), `${tag}: malformed model SHA-256.`);
    }

    if (isFiniteNum(cfg.threshold) && cfg.threshold >= 0.5 && cfg.threshold <= 0.995) {
      measuredEarsThresh = cfg.threshold;
    }
    if (Array.isArray(cfg.vote) && cfg.vote.length === 2 &&
        Number.isInteger(cfg.vote[0]) && Number.isInteger(cfg.vote[1]) &&
        cfg.vote[0] >= 1 && cfg.vote[0] <= cfg.vote[1] && cfg.vote[1] <= 10) {
      measuredVote = [cfg.vote[0], cfg.vote[1]];
    }
    if (isFiniteNum(cfg.quiet_floor_db) && cfg.quiet_floor_db >= -90 && cfg.quiet_floor_db <= -20) {
      measuredQuietFloor = cfg.quiet_floor_db;
    }
    if (isFiniteNum(cfg.fan_blank_s) && cfg.fan_blank_s >= 0 && cfg.fan_blank_s <= 3600) {
      measuredFanBlank = cfg.fan_blank_s;
    }

    const pred = r.prediction;
    check(isPlainObject(pred), `${tag}: missing prediction object.`);
    const media = pred.media ?? null;
    if (media !== null) {
      validateMediaPath(media, 'audio');
      check(Object.hasOwn(files, media), `${tag}: media "${media}" missing from bundle files manifest.`);
    }

    const rawWins = Array.isArray(pred.cnn_windows) ? pred.cnn_windows : [];
    const cnnWindows = rawWins.map((w, wi) => {
      check(isPlainObject(w), `${tag}.cnn_windows[${wi}]: expected object.`);
      const ts = w.ts;
      check(isFiniteNum(ts), `${tag}.cnn_windows[${wi}]: ts must be finite.`);
      const p = w.probability === null || w.probability === undefined ? null : w.probability;
      if (p !== null) check(isProb(p), `${tag}.cnn_windows[${wi}]: probability must be in [0, 1].`);
      return {ts, probability: p};
    });

    const fanBlanked = pred.fan_blanked === true;
    const audioValid = pred.audio_valid !== false;
    const cnnAvailable = pred.cnn_available !== false && cnnWindows.some(w => w.probability !== null);

    audio.push({
      key: `a${i}`,
      utc: r.utc,
      media,
      mediaSha: media ? files[media] : null,
      fanBlanked,
      audioValid,
      cnnAvailable,
      cnnWindows,
      levelDb: isFiniteNum(pred.level_db) ? pred.level_db : null,
      peakHz: isFiniteNum(pred.peak_hz) ? pred.peak_hz : null,
      distressRatio: isFiniteNum(pred.distress_ratio) ? pred.distress_ratio : null,
      fanOn: isPlainObject(r.sensors) && typeof r.sensors.fan_on === 'boolean' ? r.sensors.fan_on : null,
    });
  }

  return {
    schema: 'thermohuddle.batch.v1',
    cycle,
    createdUtc: typeof raw.created_utc === 'string' ? raw.created_utc : null,
    parentSha,
    files,
    counts: isPlainObject(raw.counts) ? {...raw.counts} : null,
    summary: isPlainObject(raw.summary) ? structuredClone(raw.summary) : null,
    baseline: {
      eyes: measuredEyesConf,
      iou: measuredIou,
      ears: measuredEarsThresh,
      vote: measuredVote,
      quiet_floor_db: measuredQuietFloor,
      fan_blank_s: measuredFanBlank,
      lighting: {...DEFAULT_LIGHTING},
      behavior: {...DEFAULT_BEHAVIOR},
    },
    vision,
    audio,
  };
}

/**
 * Replays chick_distress_onnx.Vote over chronological audio clips.
 * Returns an array parallel to `records`, where each entry is the k-th largest
 * probability in the last n contiguous 1s windows ending at that clip (so
 * score >= threshold iff at least k of the last n windows are >= threshold),
 * or null when history is insufficient, masked, or reset by a timestamp gap.
 */
export function voteScores(records, k = 3, n = 5) {
  check(Number.isInteger(k) && Number.isInteger(n) && k >= 1 && k <= n && n <= 10,
    'voteScores requires integers 1 <= k <= n <= 10.');
  let history = [];
  let lastTs = null;
  const out = [];

  for (const rec of records) {
    if (!rec || rec.fanBlanked || !rec.audioValid || !rec.cnnAvailable || !Array.isArray(rec.cnnWindows) || !rec.cnnWindows.length) {
      history = [];
      lastTs = null;
      out.push(null);
      continue;
    }
    let clipScore = null;
    for (const w of rec.cnnWindows) {
      const p = w?.probability;
      const ts = w?.ts;
      if (!isProb(p) || !isFiniteNum(ts)) {
        history = [];
        lastTs = null;
        clipScore = null;
        continue;
      }
      if (lastTs !== null && Math.abs(ts - lastTs - 1) > 0.10) {
        history = [];
      }
      lastTs = ts;
      history.push(p);
      if (history.length > n) history.shift();
      if (history.length === n) {
        const sorted = [...history].sort((a, b) => b - a);
        clipScore = sorted[k - 1];
      } else {
        clipScore = null;
      }
    }
    out.push(clipScore);
  }
  return out;
}

export function clarkEvansR(pointsCm, widthCm = 100.0, depthCm = 80.0) {
  const n = Array.isArray(pointsCm) ? pointsCm.length : 0;
  if (n < 2) return 1.0;
  let sumMin = 0;
  for (let i = 0; i < n; i++) {
    let minD2 = Infinity;
    const [xi, zi] = pointsCm[i];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const dx = xi - pointsCm[j][0];
      const dz = zi - pointsCm[j][1];
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) minD2 = d2;
    }
    sumMin += Math.sqrt(minD2);
  }
  const meanNnd = sumMin / n;
  const expectedNnd = 0.5 * Math.sqrt((widthCm * depthCm) / n);
  return expectedNnd > 0 ? meanNnd / expectedNnd : 1.0;
}

export function classifySpatialState(pointsCm, clumpingRMax = DEFAULT_BEHAVIOR.clumping_r_max, dispersionRMin = DEFAULT_BEHAVIOR.dispersion_r_min) {
  const n = Array.isArray(pointsCm) ? pointsCm.length : 0;
  if (n < 3 || n > 12) {
    return {available: false, n, clarkEvansR: null, clumped: null, dispersed: null, state: null};
  }
  const r = Number(clarkEvansR(pointsCm, 100.0, 80.0).toFixed(4));
  const clumped = r < clumpingRMax;
  const dispersed = r > dispersionRMin;
  return {
    available: true,
    n,
    clarkEvansR: r,
    clumped,
    dispersed,
    state: clumped ? 'clumped' : dispersed ? 'dispersed' : 'normal',
  };
}

export function classifyChickVoice({levelDb, peakHz, distressRatio, quietFloorDb = DEFAULT_EARS.quiet_floor_db, voiceRatioMin = DEFAULT_BEHAVIOR.voice_ratio_min}) {
  if (!isFiniteNum(levelDb) || !isFiniteNum(peakHz) || !isFiniteNum(distressRatio)) return false;
  return levelDb > quietFloorDb && peakHz >= 1200.0 && peakHz <= 5500.0 && distressRatio >= voiceRatioMin;
}

function measureBinaryF1(rows, predicate, threshold) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const r of rows) {
    const pred = predicate(r, threshold);
    if (pred) r.positive ? tp++ : fp++;
    else r.positive ? fn++ : tn++;
  }
  const n = tp + fp + fn + tn;
  return {
    threshold,
    n,
    tp,
    fp,
    fn,
    tn,
    precision: tp + fp ? tp / (tp + fp) : null,
    recall: tp + fn ? tp / (tp + fn) : null,
    value: tp + fn ? (2 * tp) / (2 * tp + fp + fn) : null,
  };
}

function tuneBinaryGrid(rows, grid, baseThreshold, predicate) {
  const active = measureBinaryF1(rows, predicate, baseThreshold);
  const pos = rows.filter(r => r.positive).length;
  const neg = rows.length - pos;
  const curve = grid.map(t => measureBinaryF1(rows, predicate, t));
  if (pos === 0 || neg === 0) {
    return {
      active,
      proposal: {...active, threshold: baseThreshold},
      curve,
      n: rows.length,
      pos,
      neg,
      insufficientEvidence: true,
    };
  }
  const best = [...curve].sort((a, b) =>
    ((b.value ?? -1) - (a.value ?? -1)) ||
    ((b.recall ?? -1) - (a.recall ?? -1)) ||
    (Math.abs(a.threshold - baseThreshold) - Math.abs(b.threshold - baseThreshold)) ||
    (a.threshold - b.threshold)
  )[0];
  return {
    active,
    proposal: best,
    curve,
    n: rows.length,
    pos,
    neg,
    insufficientEvidence: false,
  };
}

function measureEyesRows(rows, threshold) {
  if (!rows.length) return {threshold, value: null, exact: 0, n: 0};
  let error = 0;
  let exact = 0;
  for (const r of rows) {
    let count = 0;
    for (const b of r.scoredBoxes) if (b[4] >= threshold) count++;
    error += Math.abs(count - r.manualCount);
    if (count === r.manualCount) exact++;
  }
  return {threshold, value: error / rows.length, exact, n: rows.length};
}

function measureEarsRows(rows, threshold) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const r of rows) {
    if (r.score >= threshold) r.distress ? tp++ : fp++;
    else r.distress ? fn++ : tn++;
  }
  const n = tp + fp + fn + tn;
  return {
    threshold,
    n,
    tp,
    fp,
    fn,
    tn,
    precision: tp + fp ? tp / (tp + fp) : null,
    recall: tp + fn ? tp / (tp + fn) : null,
    value: tp + fn ? (2 * tp) / (2 * tp + fp + fn) : null,
  };
}

function earsThresholdGrid(baselineThreshold) {
  const set = new Set();
  for (let i = 50; i <= 99; i++) set.add(Number((i / 100).toFixed(2)));
  set.add(0.995);
  set.add(DEFAULT_EARS.threshold);
  if (isFiniteNum(baselineThreshold) && baselineThreshold >= 0.5 && baselineThreshold <= 0.995) {
    set.add(baselineThreshold);
  }
  return [...set].sort((a, b) => a - b);
}

export function computeCandidates(summary) {
  const vision = summary?.vision ?? null;
  const audio = summary?.audio ?? null;
  const fanOff = audio?.level_db?.fan_on_false ?? null;
  const fanOn = audio?.level_db?.fan_on_true ?? null;
  const luma = vision?.luma_mean ?? null;
  const blur = vision?.blur_var ?? null;

  return {
    reviewOnly: true,
    quietFloorCandidateDb: fanOff && isFiniteNum(fanOff.p50) ? Number((fanOff.p50 - 3).toFixed(1)) : null,
    fanOffPercentiles: fanOff,
    fanOnPercentiles: fanOn,
    fanMaskedFrac: isFiniteNum(audio?.fan_masked_frac) ? audio.fan_masked_frac : null,
    lumaPercentiles: luma,
    blurPercentiles: blur,
    lightingReasons: vision?.lighting_reason ?? null,
    suggestedMinLuma: luma && isFiniteNum(luma.p5) ? Number(Math.max(0, Math.min(100, luma.p5 - 5)).toFixed(1)) : null,
    suggestedMaxLuma: luma && isFiniteNum(luma.p95) ? Number(Math.max(150, Math.min(255, luma.p95 + 5)).toFixed(1)) : null,
  };
}

export function evaluate(batch, labels = {}, settings = {}, frozenConfig = null) {
  const locked = batch.cycle >= 2 || Boolean(frozenConfig);
  const s = validateSettings({
    eyesBaseline: settings.eyesBaseline ?? batch.baseline.eyes,
    voteK: settings.voteK ?? batch.baseline.vote[0],
    voteN: settings.voteN ?? batch.baseline.vote[1],
    fanBlankS: settings.fanBlankS ?? batch.baseline.fan_blank_s,
    quietFloorDb: settings.quietFloorDb ?? batch.baseline.quiet_floor_db,
    lighting: settings.lighting ?? batch.baseline.lighting,
    note: settings.note ?? '',
  });

  const eyeLabels = labels?.eyes ?? {};
  const earLabels = labels?.ears ?? {};

  // Eyes Check 1 (Count): eligible frames with verified blind integer manualCount (0..12).
  // Excludes legacyUnblinded, Unsure, Uncountable, or unlabeled.
  const eyeRows = [];
  const boxRows = [];
  let eyeExcluded = 0;
  let eyeUnlabeled = 0;
  for (const v of batch.vision) {
    if (!v.eligible) { eyeExcluded++; continue; }
    const lbl = eyeLabels[v.key];
    if (lbl && lbl.legacyUnblinded === true) {
      eyeUnlabeled++;
      continue;
    }
    if (!lbl || lbl.label === 'Unsure' || lbl.uncountable === true || !Number.isInteger(lbl.manualCount) || lbl.manualCount < 0 || lbl.manualCount > 12) {
      eyeUnlabeled++;
    } else {
      eyeRows.push({key: v.key, scoredBoxes: v.scoredBoxes, scoredPointsCm: v.scoredPointsCm, mapped: v.mapped, manualCount: lbl.manualCount});
    }
    // Check 3 (Per-box chick vs not-chick)
    if (lbl && isPlainObject(lbl.boxes) && Array.isArray(v.scoredBoxes)) {
      for (const [biStr, ans] of Object.entries(lbl.boxes)) {
        const bi = Number(biStr);
        if (!Number.isInteger(bi) || bi < 0 || bi >= v.scoredBoxes.length) continue;
        if (ans === true || ans === 'yes') {
          boxRows.push({key: v.key, boxIndex: bi, score: v.scoredBoxes[bi][4], positive: true});
        } else if (ans === false || ans === 'no') {
          boxRows.push({key: v.key, boxIndex: bi, score: v.scoredBoxes[bi][4], positive: false});
        }
      }
    }
  }

  // Helper: build spatial rows (Check 2a Clumping, Check 2b Dispersion) under a given detector threshold
  const buildSpatialRows = (detThreshold) => {
    const clumpRows = [];
    const dispRows = [];
    let spatialUnavailable = 0;
    for (const v of batch.vision) {
      if (!v.eligible || !v.mapped || !Array.isArray(v.scoredPointsCm) || !Array.isArray(v.scoredBoxes) || v.scoredPointsCm.length !== v.scoredBoxes.length) {
        continue;
      }
      const lbl = eyeLabels[v.key];
      if (!lbl || lbl.legacyUnblinded === true) continue;
      const hasClump = typeof lbl.clumped === 'boolean';
      const hasDisp = typeof lbl.dispersed === 'boolean';
      if (!hasClump && !hasDisp) continue;
      const keptPts = [];
      for (let i = 0; i < v.scoredBoxes.length; i++) {
        if (v.scoredBoxes[i][4] >= detThreshold) keptPts.push(v.scoredPointsCm[i]);
      }
      const sp = classifySpatialState(keptPts);
      if (!sp.available) {
        spatialUnavailable++;
        continue;
      }
      if (hasClump) clumpRows.push({key: v.key, r: sp.clarkEvansR, positive: lbl.clumped});
      if (hasDisp) dispRows.push({key: v.key, r: sp.clarkEvansR, positive: lbl.dispersed});
    }
    return {clumpRows, dispRows, spatialUnavailable};
  };

  // Check 4 (Chick voice vs ambient noise): unmasked valid clips with acoustic features
  const voiceRows = [];
  let voiceExcluded = 0;
  for (const a of batch.audio) {
    if (a.fanBlanked || !a.audioValid || a.levelDb === null || a.peakHz === null || a.distressRatio === null) {
      voiceExcluded++;
      continue;
    }
    const lbl = earLabels[a.key];
    if (!lbl || lbl.legacyUnblinded === true || typeof lbl.chickVoice !== 'boolean') continue;
    voiceRows.push({
      key: a.key,
      levelDb: a.levelDb,
      peakHz: a.peakHz,
      distressRatio: a.distressRatio,
      positive: lbl.chickVoice,
    });
  }

  // Ears Check 5 (Distress): replay k-of-n voting on full chronological audio sequence.
  const activeK = locked && frozenConfig ? frozenConfig.ears.vote_k : s.voteK;
  const activeN = locked && frozenConfig ? frozenConfig.ears.vote_n : s.voteN;
  const calVoteScores = voteScores(batch.audio, activeK, activeN);

  const earRows = [];
  let earMasked = 0;
  let earInsufficient = 0;
  let earUnlabeled = 0;
  for (let i = 0; i < batch.audio.length; i++) {
    const a = batch.audio[i];
    if (a.fanBlanked) { earMasked++; continue; }
    const sc = calVoteScores[i];
    if (sc === null) { earInsufficient++; continue; }
    const lbl = earLabels[a.key];
    if (!lbl || lbl.legacyUnblinded === true || lbl.label === 'Unsure' || typeof lbl.distress !== 'boolean') {
      earUnlabeled++;
      continue;
    }
    earRows.push({
      key: a.key,
      index: i,
      score: sc,
      distress: lbl.distress,
      levelDb: a.levelDb,
      peakHz: a.peakHz,
      distressRatio: a.distressRatio,
    });
  }

  const audioContiguityWarning = batch.audio.length > 0 && earMasked < batch.audio.length && earInsufficient > 0 && earRows.length === 0
    ? 'Not enough contiguous audio for the chosen n-second vote window; use --window-s 5 or capture consecutive clips.'
    : null;

  const boxPredicate = (r, t) => r.score >= t;
  const clumpPredicate = (r, t) => r.r < t;
  const dispPredicate = (r, t) => r.r > t;
  const voicePredicateFor = (quietDb) => (r, t) => classifyChickVoice({
    levelDb: r.levelDb,
    peakHz: r.peakHz,
    distressRatio: r.distressRatio,
    quietFloorDb: quietDb,
    voiceRatioMin: t,
  });
  const voicePredicate = voicePredicateFor(s.quietFloorDb);
  const measureEarsWithVoice = (rows, threshold, voiceRatioMin, quietFloorDb) => {
    let tp = 0, fp = 0, fn = 0, tn = 0;
    for (const r of rows) {
      const voiceOk = classifyChickVoice({
        levelDb: r.levelDb,
        peakHz: r.peakHz,
        distressRatio: r.distressRatio,
        quietFloorDb,
        voiceRatioMin,
      });
      const pred = voiceOk && r.score >= threshold;
      if (pred) r.distress ? tp++ : fp++;
      else r.distress ? fn++ : tn++;
    }
    const n = tp + fp + fn + tn;
    return {
      threshold,
      n,
      tp,
      fp,
      fn,
      tn,
      precision: tp + fp ? tp / (tp + fp) : null,
      recall: tp + fn ? tp / (tp + fn) : null,
      value: tp + fn ? (2 * tp) / (2 * tp + fp + fn) : null,
    };
  };

  if (locked) {
    const calEyesT = frozenConfig ? frozenConfig.eyes.counting_threshold : batch.baseline.eyes;
    const baseEyesT = frozenConfig ? frozenConfig.baseline.eyes_counting_threshold : batch.baseline.eyes;
    const calEarsT = frozenConfig ? frozenConfig.ears.threshold : batch.baseline.ears;
    const baseEarsT = frozenConfig ? frozenConfig.baseline.ears_threshold : batch.baseline.ears;
    const baseVote = frozenConfig ? frozenConfig.baseline.vote : batch.baseline.vote;
    const calBeh = frozenConfig?.behavior ?? DEFAULT_BEHAVIOR;
    const calQuiet = frozenConfig?.ears?.quiet_floor_db ?? s.quietFloorDb;
    const baseQuiet = batch.baseline.quiet_floor_db;

    const baseVoteScores = voteScores(batch.audio, baseVote[0], baseVote[1]);
    const pairedCalRows = [];
    const pairedBaseRows = [];
    for (const r of earRows) {
      const bScore = baseVoteScores[r.index];
      if (bScore !== null) {
        pairedCalRows.push(r);
        pairedBaseRows.push({...r, score: bScore});
      }
    }

    const calEyes = measureEyesRows(eyeRows, calEyesT);
    const baseEyes = measureEyesRows(eyeRows, baseEyesT);
    const calBoxes = measureBinaryF1(boxRows, boxPredicate, calEyesT);
    const baseBoxes = measureBinaryF1(boxRows, boxPredicate, baseEyesT);
    const spCal = buildSpatialRows(calEyesT);
    const spBase = buildSpatialRows(baseEyesT);
    const baseClumpMap = new Map(spBase.clumpRows.map(r => [r.key, r]));
    const pairedCalClumpRows = [];
    const pairedBaseClumpRows = [];
    for (const r of spCal.clumpRows) {
      const b = baseClumpMap.get(r.key);
      if (b) {
        pairedCalClumpRows.push(r);
        pairedBaseClumpRows.push(b);
      }
    }
    const baseDispMap = new Map(spBase.dispRows.map(r => [r.key, r]));
    const pairedCalDispRows = [];
    const pairedBaseDispRows = [];
    for (const r of spCal.dispRows) {
      const b = baseDispMap.get(r.key);
      if (b) {
        pairedCalDispRows.push(r);
        pairedBaseDispRows.push(b);
      }
    }
    const calClump = measureBinaryF1(spCal.clumpRows, clumpPredicate, calBeh.clumping_r_max);
    const pairedCalClump = measureBinaryF1(pairedCalClumpRows, clumpPredicate, calBeh.clumping_r_max);
    const pairedBaseClump = measureBinaryF1(pairedBaseClumpRows, clumpPredicate, DEFAULT_BEHAVIOR.clumping_r_max);
    const calDisp = measureBinaryF1(spCal.dispRows, dispPredicate, calBeh.dispersion_r_min);
    const pairedCalDisp = measureBinaryF1(pairedCalDispRows, dispPredicate, calBeh.dispersion_r_min);
    const pairedBaseDisp = measureBinaryF1(pairedBaseDispRows, dispPredicate, DEFAULT_BEHAVIOR.dispersion_r_min);
    const calVoice = measureBinaryF1(voiceRows, voicePredicateFor(calQuiet), calBeh.voice_ratio_min);
    const baseVoice = measureBinaryF1(voiceRows, voicePredicateFor(baseQuiet), DEFAULT_BEHAVIOR.voice_ratio_min);
    const calEars = measureEarsWithVoice(earRows, calEarsT, calBeh.voice_ratio_min, calQuiet);
    const pairedCalEars = measureEarsWithVoice(pairedCalRows, calEarsT, calBeh.voice_ratio_min, calQuiet);
    const pairedBaseEars = measureEarsWithVoice(pairedBaseRows, baseEarsT, DEFAULT_BEHAVIOR.voice_ratio_min, baseQuiet);

    return {
      inSample: false,
      locked: true,
      settings: s,
      candidates: null,
      audioContiguityWarning,
      eyes: {
        active: calEyes,
        proposal: null,
        coarse: null,
        sweep: null,
        scored: eyeRows.length,
        excluded: eyeExcluded,
        unlabeled: eyeUnlabeled,
        paired: {n: eyeRows.length, baseline: baseEyes, calibrated: calEyes},
      },
      boxes: {
        active: calBoxes,
        proposal: null,
        n: boxRows.length,
        paired: {n: boxRows.length, baseline: baseBoxes, calibrated: calBoxes},
      },
      clumping: {
        active: calClump,
        proposal: null,
        n: spCal.clumpRows.length,
        unavailable: spCal.spatialUnavailable,
        paired: {n: pairedCalClumpRows.length, baseline: pairedBaseClump, calibrated: pairedCalClump},
      },
      dispersion: {
        active: calDisp,
        proposal: null,
        n: spCal.dispRows.length,
        unavailable: spCal.spatialUnavailable,
        paired: {n: pairedCalDispRows.length, baseline: pairedBaseDisp, calibrated: pairedCalDisp},
      },
      voice: {
        active: calVoice,
        proposal: null,
        n: voiceRows.length,
        excluded: voiceExcluded,
        paired: {n: voiceRows.length, baseline: baseVoice, calibrated: calVoice},
      },
      ears: {
        active: calEars,
        proposal: null,
        curve: null,
        scored: earRows.length,
        masked: earMasked,
        insufficient: earInsufficient,
        unlabeled: earUnlabeled,
        paired: {n: pairedCalRows.length, baseline: pairedBaseEars, calibrated: pairedCalEars},
      },
    };
  }

  // Calibration / Practice (in-sample search)
  const eyesBase = s.eyesBaseline;
  const activeEyes = measureEyesRows(eyeRows, eyesBase);
  const coarse = COARSE_GRID.map(t => {
    const m = measureEyesRows(eyeRows, t);
    const bx = measureBinaryF1(boxRows, boxPredicate, t);
    return {...m, boxF1: bx.value};
  });
  const sweep = SWEEP_GRID.map(t => measureEyesRows(eyeRows, t));
  const eyesProposal = eyeRows.length
    ? [...coarse].sort((a, b) =>
        (a.value - b.value) ||
        ((b.boxF1 ?? -1) - (a.boxF1 ?? -1)) ||
        (Math.abs(a.threshold - eyesBase) - Math.abs(b.threshold - eyesBase)) ||
        (a.threshold - b.threshold)
      )[0]
    : null;
  const sweepBest = eyeRows.length
    ? [...sweep].sort((a, b) =>
        (a.value - b.value) ||
        (Math.abs(a.threshold - eyesBase) - Math.abs(b.threshold - eyesBase)) ||
        (a.threshold - b.threshold)
      )[0]
    : null;

  const chosenEyesT = eyesProposal ? eyesProposal.threshold : eyesBase;
  const boxesActive = measureBinaryF1(boxRows, boxPredicate, eyesBase);
  const boxesProposal = measureBinaryF1(boxRows, boxPredicate, chosenEyesT);

  const {clumpRows, dispRows, spatialUnavailable} = buildSpatialRows(chosenEyesT);
  const clumping = {
    ...tuneBinaryGrid(clumpRows, CLUMPING_GRID, DEFAULT_BEHAVIOR.clumping_r_max, clumpPredicate),
    unavailable: spatialUnavailable,
  };
  const dispersion = {
    ...tuneBinaryGrid(dispRows, DISPERSION_GRID, DEFAULT_BEHAVIOR.dispersion_r_min, dispPredicate),
    unavailable: spatialUnavailable,
  };

  const voice = {
    ...tuneBinaryGrid(voiceRows, VOICE_RATIO_GRID, DEFAULT_BEHAVIOR.voice_ratio_min, voicePredicate),
    excluded: voiceExcluded,
  };
  const chosenVoiceRatio = voice.proposal.threshold;

  const earsBase = batch.baseline.ears;
  const activeEars = measureEarsWithVoice(earRows, earsBase, DEFAULT_BEHAVIOR.voice_ratio_min, s.quietFloorDb);
  const earGrid = earsThresholdGrid(earsBase);
  const earCurve = earGrid.map(t => measureEarsWithVoice(earRows, t, chosenVoiceRatio, s.quietFloorDb));
  const eligibleEars = earCurve.filter(x => x.recall !== null && x.recall >= EARS_RECALL_FLOOR && (x.fp + x.tn) > 0);
  const earsProposal = eligibleEars.length
    ? [...eligibleEars].sort((a, b) =>
        (b.value - a.value) ||
        (b.recall - a.recall) ||
        (Math.abs(a.threshold - earsBase) - Math.abs(b.threshold - earsBase)) ||
        (a.threshold - b.threshold)
      )[0]
    : null;

  return {
    inSample: true,
    locked: false,
    settings: s,
    candidates: computeCandidates(batch.summary),
    audioContiguityWarning,
    eyes: {
      active: activeEyes,
      proposal: eyesProposal,
      coarse,
      sweep,
      sweepBest,
      scored: eyeRows.length,
      excluded: eyeExcluded,
      unlabeled: eyeUnlabeled,
      paired: null,
    },
    boxes: {
      active: boxesActive,
      proposal: boxesProposal,
      n: boxRows.length,
      pos: boxRows.filter(r => r.positive).length,
      neg: boxRows.filter(r => !r.positive).length,
    },
    clumping,
    dispersion,
    voice,
    ears: {
      active: activeEars,
      proposal: earsProposal,
      curve: earCurve,
      scored: earRows.length,
      masked: earMasked,
      insufficient: earInsufficient,
      unlabeled: earUnlabeled,
      paired: null,
    },
  };
}

export async function approve(batch, labels, settings, reviewer, batchSha) {
  check(batch && batch.cycle === 1, 'Config approval is only allowed on a real Cycle 1 batch (not Practice or frozen cycles).');
  const approver = typeof reviewer === 'string' ? reviewer.trim() : '';
  check(approver.length > 0 && approver.length <= 60, 'Enter reviewer name or initials (1–60 characters).');
  check(isSha(batchSha), 'batchSha must be a 64-char lowercase SHA-256 hex digest of the raw batch.json bytes.');
  check(isSha(batch.parentSha), 'Cycle 1 batch must have a valid parent config SHA-256.');

  const ev = evaluate(batch, labels, settings, null);
  check(ev.eyes.proposal && ev.eyes.scored > 0, 'Label at least one eligible Eyes frame before approving.');
  check(ev.ears.proposal && ev.ears.scored > 0 && ev.ears.proposal.recall >= EARS_RECALL_FLOOR,
    'Label both unmasked distress and non-distress Ears clips (meeting >= 85% recall) before approving.');

  const now = new Date().toISOString().replace('Z', '+00:00');
  const s = ev.settings;
  const clumpingRMax = ev.clumping.proposal.threshold;
  const dispersionRMin = ev.dispersion.proposal.threshold;
  check(clumpingRMax < dispersionRMin, 'Clumping threshold must be strictly below dispersion threshold.');

  const config = {
    schema: 'thermohuddle.config.v3',
    version: 3,
    parent_sha256: batch.parentSha,
    created_utc: now,
    approved_by: approver,
    approved_utc: now,
    note: s.note,
    source: {
      cycle: 1,
      batch_sha256: batchSha,
      frames_labelled: ev.eyes.scored,
      audio_windows_labelled: ev.ears.scored,
    },
    models: {
      eyes_sha256: pinned.eyes,
      ears_sha256: pinned.ears,
    },
    eyes: {
      counting_threshold: ev.eyes.proposal.threshold,
      iou: batch.baseline.iou,
      lighting: {...s.lighting},
    },
    ears: {
      threshold: ev.ears.proposal.threshold,
      vote_k: s.voteK,
      vote_n: s.voteN,
      fan_blank_s: s.fanBlankS,
      quiet_floor_db: s.quietFloorDb,
    },
    baseline: {
      eyes_counting_threshold: s.eyesBaseline,
      ears_threshold: batch.baseline.ears,
      vote: [...batch.baseline.vote],
    },
    behavior: {
      clumping_r_max: clumpingRMax,
      dispersion_r_min: dispersionRMin,
      voice_ratio_min: ev.voice.proposal.threshold,
    },
  };

  const json = JSON.stringify(config, null, 2) + '\n';
  const sha256 = await digest(json);
  return {config, json, sha256, evaluation: ev};
}

export function piDecisionVersionLabel(event) {
  return event?.schema === 'thermohuddle.config.v3' ? 'v3' : 'v2';
}

export function describePiTap(check, patch = {}) {
  const fmtTri = val => (val === true ? 'yes' : val === false ? 'no' : 'uncertain');
  if (check === 'count') return patch.uncountable ? 'Uncountable' : `Count ${patch.manualCount}`;
  if (check === 'spatial') {
    const parts = [];
    if (patch.clumped !== undefined) parts.push(`Clumping: ${fmtTri(patch.clumped)}`);
    if (patch.dispersed !== undefined) parts.push(`Dispersion: ${fmtTri(patch.dispersed)}`);
    if (parts.length) return parts.join(' · ');
  }
  if (check === 'boxes') return `Box labels (${Object.keys(patch.boxes || {}).length})`;
  if (check === 'voice') return `Chick sound: ${fmtTri(patch.chickVoice)}`;
  if (check === 'distress') return `Distress: ${fmtTri(patch.distress)}`;
  return 'Updated';
}

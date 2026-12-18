// Presentation & controller for ThermoHuddle Pi batch.v1 bundles (Practice & Cycles 1-4).
import {
  COARSE_GRID,
  DEFAULT_EARS,
  DEFAULT_LIGHTING,
  evaluate,
  approve,
  verifyMedia,
} from './pi.js';
import {pct, labels as labelChoices} from './evidence.js';
import {metric, cutoff} from './plot.js';

const $ = id => document.getElementById(id);
const escape = text => String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

let activeUrl = null;
let renderSeq = 0;
let mediaMap = new Map(); // relPath -> File
let activeSensor = 'eyes';
let filterMode = 'priority';
let position = 0;
let lastBatchKey = '';

export function clearPiPreview() {
  renderSeq++;
  const panel = $('piPanel');
  if (panel) panel.querySelector('audio')?.pause();
  if (activeUrl) {
    URL.revokeObjectURL(activeUrl);
    activeUrl = null;
  }
}

export function setPiMediaMap(map, batchKey) {
  if (batchKey !== lastBatchKey) {
    lastBatchKey = batchKey;
    position = 0;
    filterMode = 'priority';
  }
  mediaMap = map instanceof Map ? map : new Map();
}

export function getPiMediaMap() {
  return mediaMap;
}

/**
 * Normalize a FileList from a folder picker (webkitdirectory) or multi-file picker
 * into {batchFile, mediaFiles: Map<relPath, File>}.
 */
export function indexBundleFiles(fileList) {
  const files = Array.from(fileList || []);
  let batchFile = null;
  let rootPrefix = '';

  for (const f of files) {
    const rel = (f.webkitRelativePath || f.name).replaceAll('\\', '/');
    if (rel === 'batch.json' || rel.endsWith('/batch.json')) {
      batchFile = f;
      rootPrefix = rel.slice(0, rel.length - 'batch.json'.length);
      break;
    }
  }

  const map = new Map();
  for (const f of files) {
    const rawRel = (f.webkitRelativePath || f.name).replaceAll('\\', '/');
    let rel = rawRel;
    if (rootPrefix && rel.startsWith(rootPrefix)) {
      rel = rel.slice(rootPrefix.length);
    } else if (!rootPrefix) {
      const idx = rel.indexOf('media/');
      if (idx >= 0) rel = rel.slice(idx);
    }
    if (rel.startsWith('media/vision/') || rel.startsWith('media/audio/')) {
      map.set(rel, f);
    }
  }
  return {batchFile, mediaFiles: map};
}

function formatNum(n, digits = 2) {
  return typeof n === 'number' && Number.isFinite(n) ? n.toFixed(digits) : '—';
}

function formatPct(n) {
  return typeof n === 'number' && Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : '—';
}

function buildEyeItems(batch, mode) {
  const items = [];
  for (const v of batch.vision) {
    const boxes = Array.isArray(v.scoredBoxes) ? v.scoredBoxes : [];
    const lowIndices = [];
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i][4] < 0.70) lowIndices.push(i);
    }
    if (mode === 'priority') {
      for (const bi of lowIndices) {
        items.push({kind: 'eyes', rec: v, boxIndex: bi, score: boxes[bi][4], low: true});
      }
    } else {
      if (boxes.length === 0) {
        items.push({kind: 'eyes', rec: v, boxIndex: null, score: null, low: false});
      } else {
        for (let bi = 0; bi < boxes.length; bi++) {
          items.push({kind: 'eyes', rec: v, boxIndex: bi, score: boxes[bi][4], low: boxes[bi][4] < 0.70});
        }
      }
    }
  }
  return items;
}

function buildEarItems(batch, mode) {
  const items = [];
  for (const a of batch.audio) {
    if (mode === 'priority' && a.fanBlanked) continue;
    const probs = a.cnnWindows.map(w => w.probability).filter(p => typeof p === 'number');
    const peak = probs.length ? Math.max(...probs) : null;
    items.push({kind: 'ears', rec: a, boxIndex: null, score: peak, low: !a.fanBlanked});
  }
  return items;
}

function renderCandidatesHtml(candidates, settings, locked) {
  if (locked || !candidates) return '';
  const fmtP = p => p && p.count ? `n=${p.count} · P5 ${formatNum(p.p5, 1)} · P50 ${formatNum(p.p50, 1)} · P95 ${formatNum(p.p95, 1)}` : 'Unavailable';
  const l = settings.lighting ?? DEFAULT_LIGHTING;
  return `
    <details class="piDetails">
      <summary>Noise floor, lighting quality &amp; k-of-n controls (review-only candidates)</summary>
      <p class="hint">Measured bundle distributions are review-only aids; changing lighting gates, quiet floor, or fan blanking does not replay unrecorded frames or hardware states. IoU (${formatNum(settings.iou ?? 0.50, 2)}) stays fixed because NMS is irreversible.</p>
      <div class="piCandGrid">
        <div><small>Fan-off audio level (dB)</small><strong>${escape(fmtP(candidates.fanOffPercentiles))}</strong></div>
        <div><small>Fan-on audio level (dB)</small><strong>${escape(fmtP(candidates.fanOnPercentiles))}</strong></div>
        <div><small>Fan-masked share</small><strong>${formatPct(candidates.fanMaskedFrac)}</strong></div>
        <div><small>Review-only quiet floor cue</small><strong>${candidates.quietFloorCandidateDb != null ? `${candidates.quietFloorCandidateDb} dB` : 'Unavailable'}</strong></div>
        <div><small>Vision luma mean</small><strong>${escape(fmtP(candidates.lumaPercentiles))}</strong></div>
        <div><small>Vision blur variance</small><strong>${escape(fmtP(candidates.blurPercentiles))}</strong></div>
      </div>
      <div class="piControlGrid">
        <label>Eyes comparison baseline (0.30–0.50)
          <input id="piEyesBase" type="number" step="0.05" min="0.30" max="0.50" value="${settings.eyesBaseline}">
        </label>
        <label>Ears vote k (1–n)
          <input id="piVoteK" type="number" step="1" min="1" max="10" value="${settings.voteK}">
        </label>
        <label>Ears vote n (k–10)
          <input id="piVoteN" type="number" step="1" min="1" max="10" value="${settings.voteN}">
        </label>
        <label>Fan blanking (s, 0–3600)
          <input id="piFanBlank" type="number" step="30" min="0" max="3600" value="${settings.fanBlankS}">
        </label>
        <label>Quiet floor (dB, -90 to -20)
          <input id="piQuietFloor" type="number" step="1" min="-90" max="-20" value="${settings.quietFloorDb}">
        </label>
        <label>Min mean luma (0–100)
          <input id="piMinLuma" type="number" step="1" min="0" max="100" value="${l.min_mean_luma}">
        </label>
        <label>Max mean luma (150–255)
          <input id="piMaxLuma" type="number" step="1" min="150" max="255" value="${l.max_mean_luma}">
        </label>
        <label>Min std luma (0–50)
          <input id="piMinStd" type="number" step="0.5" min="0" max="50" value="${l.min_std_luma}">
        </label>
        <label>Max dark frac (0–1)
          <input id="piMaxDark" type="number" step="0.01" min="0.01" max="1" value="${l.max_dark_frac}">
        </label>
        <label>Max bright frac (0–1)
          <input id="piMaxBright" type="number" step="0.01" min="0.01" max="1" value="${l.max_bright_frac}">
        </label>
      </div>
      <div class="actions"><button type="button" id="piApplySettings">Apply settings</button></div>
    </details>
  `;
}

function renderHoldoutTableHtml(ev, holdoutHistory) {
  const rows = [];
  for (const h of holdoutHistory || []) {
    rows.push(`<tr>
      <td>Cycle ${h.cycle}</td>
      <td>${h.eyes?.n ?? 0}</td>
      <td>${metric('eyes', h.eyes?.baseline?.value)} → ${metric('eyes', h.eyes?.calibrated?.value)}</td>
      <td>${h.ears?.n ?? 0}</td>
      <td>${metric('ears', h.ears?.baseline?.value)} → ${metric('ears', h.ears?.calibrated?.value)}</td>
      <td>${metric('ears', h.ears?.baseline?.recall)} → ${metric('ears', h.ears?.calibrated?.recall)}</td>
    </tr>`);
  }
  if (ev.locked && ev.eyes.paired && ev.ears.paired) {
    rows.push(`<tr class="currentRow">
      <td>Active cycle</td>
      <td>${ev.eyes.paired.n}</td>
      <td>${metric('eyes', ev.eyes.paired.baseline.value)} → ${metric('eyes', ev.eyes.paired.calibrated.value)}</td>
      <td>${ev.ears.paired.n}</td>
      <td>${metric('ears', ev.ears.paired.baseline.value)} → ${metric('ears', ev.ears.paired.calibrated.value)}</td>
      <td>${metric('ears', ev.ears.paired.baseline.recall)} → ${metric('ears', ev.ears.paired.calibrated.recall)}</td>
    </tr>`);
  }
  if (!rows.length) return '';
  return `
    <div class="piTableWrap">
      <h3>Paired holdout comparison (Baseline → Calibrated, same labeled intersection)</h3>
      <table class="piTable">
        <thead><tr><th>Cycle</th><th>Eyes n</th><th>Eyes MAE</th><th>Ears n</th><th>Ears F1</th><th>Ears Recall</th></tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>
  `;
}

export function renderPiPanel({
  run,
  batch,
  batchSha,
  labels,
  settings,
  frozenConfig,
  approvedRecord,
  holdoutHistory,
  onSaveLabel,
  onUpdateSettings,
  onApprove,
  onReject,
  onAttachFolder,
  notify,
}) {
  clearPiPreview();
  const root = $('piPanel');
  if (!root || !batch) return;

  const batchKey = `${run.cycle}/${batchSha || 'practice'}`;
  if (batchKey !== lastBatchKey) {
    lastBatchKey = batchKey;
    position = 0;
    filterMode = 'priority';
  }

  const practice = run.cycle === 0;
  const locked = run.cycle >= 2;
  const isApprovedHere = !practice && !locked && Boolean(approvedRecord && approvedRecord.batchSha === batchSha);
  const ev = evaluate(batch, labels, settings, locked ? frozenConfig : null);

  const eyeItemsAll = buildEyeItems(batch, 'all');
  const eyeItemsPri = buildEyeItems(batch, 'priority');
  const earItemsAll = buildEarItems(batch, 'all');
  const earItemsPri = buildEarItems(batch, 'priority');

  const isEyes = activeSensor === 'eyes';
  const priList = isEyes ? eyeItemsPri : earItemsPri;
  const allList = isEyes ? eyeItemsAll : earItemsAll;
  if (filterMode === 'priority' && !priList.length && allList.length) filterMode = 'all';
  const list = filterMode === 'priority' ? priList : allList;
  position = Math.max(0, Math.min(position, Math.max(0, list.length - 1)));

  const currentItem = list[position] || null;
  const currentLbl = currentItem
    ? (isEyes ? labels.eyes?.[currentItem.rec.key] : labels.ears?.[currentItem.rec.key])
    : null;

  const canLabelNow = !isApprovedHere; // Frozen holdout STILL allows blind ground-truth labeling!
  const missingMediaCount = (isEyes ? batch.vision : batch.audio).filter(r => r.media && !mediaMap.has(r.media)).length;

  const eyesProposalText = ev.eyes.proposal ? cutoff(ev.eyes.proposal.threshold) : 'Need labels';
  const earsProposalText = ev.ears.proposal ? ev.ears.proposal.threshold.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') : 'Need labels';

  const coarseRows = ev.eyes.coarse
    ? ev.eyes.coarse.map(c => `<tr class="${ev.eyes.proposal && c.threshold === ev.eyes.proposal.threshold ? 'currentRow' : ''}">
        <td>${cutoff(c.threshold)}</td><td>${metric('eyes', c.value)}</td><td>${c.exact} / ${c.n}</td>
      </tr>`).join('')
    : '';

  const sweepRows = ev.eyes.sweep
    ? ev.eyes.sweep.map(c => `<tr class="${ev.eyes.sweepBest && c.threshold === ev.eyes.sweepBest.threshold ? 'currentRow' : ''}">
        <td>${cutoff(c.threshold)}</td><td>${metric('eyes', c.value)}</td><td>${c.exact} / ${c.n}</td>
      </tr>`).join('')
    : '';

  root.innerHTML = `
    <section class="plot" aria-label="Pi bundle review">
      <div class="tabs" role="group" aria-label="Pi Sensor">
        <button id="piTabEyes" aria-pressed="${isEyes}">Eyes <span>${ev.eyes.scored}/${batch.vision.length} labeled</span></button>
        <button id="piTabEars" aria-pressed="${!isEyes}">Ears <span>${ev.ears.scored}/${batch.audio.length} labeled</span></button>
      </div>
      <div class="inset">
        <div id="summary" class="${ev.audioContiguityWarning ? 'warn' : isApprovedHere ? 'good' : ''}" role="status">
          <h2>${practice ? 'Practice Pi bundle (rehearsal only)' : locked ? `Cycle ${run.cycle} frozen holdout evaluation` : 'Cycle 1 calibration (in-sample)'}</h2>
          <p>${isEyes
            ? `Scored: ${ev.eyes.scored} · Unlabeled: ${ev.eyes.unlabeled} · Excluded (unmapped/lighting/floor): ${ev.eyes.excluded}.${ev.inSample ? ' Cycle 1 MAE is in-sample.' : ''}`
            : `Scored: ${ev.ears.scored} · Unlabeled: ${ev.ears.unlabeled} · Fan-masked: ${ev.ears.masked} · Insufficient contiguous windows: ${ev.ears.insufficient}.`
          }</p>
          ${ev.audioContiguityWarning ? `<p><strong>${escape(ev.audioContiguityWarning)}</strong></p>` : ''}
        </div>

        <div class="reviewBar">
          <h2>${isEyes ? 'Eyes frame review' : 'Ears clip review'}</h2>
          <button type="button" id="piReattach">Attach bundle folder${missingMediaCount ? ` (${missingMediaCount} missing)` : ''}</button>
        </div>
        <p class="hint">${isEyes
          ? 'Priority queue shows detections strictly below 70% confidence. Switch to All to inspect every frame, including zero-detection frames.'
          : 'Unmasked clips only in Priority. Media SHA-256 is verified locally before labeling.'
        }</p>

        <div class="reviewBar choices">
          <select id="piFilter" aria-label="Pi review filter">
            <option value="priority" ${priList.length ? '' : 'disabled'}>Priority (${priList.length})</option>
            <option value="all">All (${allList.length})</option>
          </select>
          <div class="pager">
            <button type="button" id="piPrev" ${position === 0 ? 'disabled' : ''}>Prev</button>
            <span>${list.length ? position + 1 : 0} / ${list.length}</span>
            <button type="button" id="piNext" ${position >= list.length - 1 ? 'disabled' : ''}>Next</button>
          </div>
        </div>

        <div id="piPreview" class="${isEyes ? 'frame' : 'sound'}"></div>
        <div id="piCaseMeta" class="caseCopy"></div>
        <div id="piLabelHost"></div>

        ${!locked && ev.eyes.coarse ? `
          <div class="piTableWrap">
            <h3>Eyes coarse grid (0.30–0.50, in-sample)</h3>
            <table class="piTable">
              <thead><tr><th>Threshold</th><th>MAE (in-sample)</th><th>Exact</th></tr></thead>
              <tbody>${coarseRows}</tbody>
            </table>
          </div>
          <details class="piDetails">
            <summary>Exploratory 0.01 sweep (0.30–0.50, not auto-selected)</summary>
            <p class="hint">For diagnostic inspection only. Approval always uses the pre-registered coarse grid unless explicitly changed.</p>
            <table class="piTable">
              <thead><tr><th>Threshold</th><th>MAE (in-sample)</th><th>Exact</th></tr></thead>
              <tbody>${sweepRows}</tbody>
            </table>
          </details>
        ` : ''}

        ${renderCandidatesHtml(ev.candidates, {...ev.settings, iou: batch.baseline.iou}, locked)}
        ${renderHoldoutTableHtml(ev, holdoutHistory)}
      </div>
    </section>

    <section class="review inset" aria-label="Pi calibration decision">
      <h2>${practice ? 'Practice summary' : locked ? 'Frozen config (v2)' : isApprovedHere ? 'Approved config (v2)' : 'Approve Cycle 1 config'}</h2>
      <div class="values">
        <div><span>Eyes ${locked ? 'frozen' : 'proposed'}</span><strong>${locked ? cutoff(frozenConfig.eyes.counting_threshold) : eyesProposalText}</strong></div>
        <div><span>Ears ${locked ? 'frozen' : 'proposed'}</span><strong>${locked ? frozenConfig.ears.threshold : earsProposalText}</strong></div>
      </div>
      <div class="piStatsCompact">
        <div><small>Eyes MAE${ev.inSample ? ' (in-sample)' : ''}</small><strong>${metric('eyes', (ev.eyes.proposal ?? ev.eyes.active).value)}</strong></div>
        <div><small>Ears F1${ev.inSample ? ' (in-sample)' : ''}</small><strong>${metric('ears', (ev.ears.proposal ?? ev.ears.active).value)}</strong></div>
        <div><small>Ears Recall</small><strong>${metric('ears', (ev.ears.proposal ?? ev.ears.active).recall)}</strong></div>
        <div><small>Vote k/n</small><strong>${locked ? `${frozenConfig.ears.vote_k}/${frozenConfig.ears.vote_n}` : `${ev.settings.voteK}/${ev.settings.voteN}`}</strong></div>
      </div>
      ${practice ? `<p class="hint">Practice bundles cannot be approved or exported as deployable config v2. Switch to Study for real Cycle 1 data.</p>` : ''}
      ${isApprovedHere ? `
        <div id="verdict">
          <strong>Approved by ${escape(approvedRecord.config.approved_by)}</strong>
          <p>SHA-256 (exact UTF-8 bytes):</p>
          <code class="piSha" id="piShaCode">${escape(approvedRecord.sha256)}</code>
          <button type="button" id="piCopySha">Copy SHA-256</button>
        </div>
      ` : ''}
      ${!practice && !locked && !isApprovedHere ? `
        <form id="piApproveForm">
          <label for="piReviewer">Reviewer</label>
          <input id="piReviewer" autocomplete="off" maxlength="60" placeholder="Name or initials" required value="${escape($('reviewer')?.value || '')}">
          <label for="piNote">Decision note <span>(optional)</span></label>
          <textarea id="piNote" rows="2" maxlength="500" placeholder="What did you verify?">${escape(ev.settings.note || '')}</textarea>
          <div class="actions">
            <button type="submit" class="primary" value="approved" ${ev.eyes.proposal && ev.ears.proposal ? '' : 'disabled'}>Approve both (v2)</button>
            <button type="submit" value="rejected">Reject</button>
          </div>
          <p class="hint">Approving locks one immutable config.v2 JSON and SHA-256 for this batch. Both Eyes and Ears need valid verified labels.</p>
        </form>
      ` : ''}
      ${locked && approvedRecord ? `
        <div id="verdict">
          <strong>Frozen SHA-256</strong>
          <code class="piSha">${escape(approvedRecord.sha256)}</code>
          <p>Holdout labeling updates paired metrics only; config parameters stay locked.</p>
        </div>
      ` : ''}
    </section>
  `;

  $('piTabEyes').onclick = () => { activeSensor = 'eyes'; position = 0; filterMode = 'priority'; renderPiPanel(arguments[0]); };
  $('piTabEars').onclick = () => { activeSensor = 'ears'; position = 0; filterMode = 'priority'; renderPiPanel(arguments[0]); };
  $('piFilter').value = filterMode;
  $('piFilter').onchange = e => { filterMode = e.target.value; position = 0; renderPiPanel(arguments[0]); };
  $('piPrev').onclick = () => { position = Math.max(0, position - 1); renderPiPanel(arguments[0]); };
  $('piNext').onclick = () => { position = Math.min(list.length - 1, position + 1); renderPiPanel(arguments[0]); };
  $('piReattach').onclick = () => onAttachFolder();

  if ($('piCopySha') && approvedRecord) {
    $('piCopySha').onclick = async () => {
      try {
        await navigator.clipboard.writeText(approvedRecord.sha256);
        notify('Config SHA-256 copied.');
      } catch {
        notify('Select and copy the SHA-256 shown in the panel.');
      }
    };
  }

  if ($('piApplySettings')) {
    $('piApplySettings').onclick = () => {
      try {
        onUpdateSettings({
          eyesBaseline: Number($('piEyesBase').value),
          voteK: Number($('piVoteK').value),
          voteN: Number($('piVoteN').value),
          fanBlankS: Number($('piFanBlank').value),
          quietFloorDb: Number($('piQuietFloor').value),
          lighting: {
            min_mean_luma: Number($('piMinLuma').value),
            max_mean_luma: Number($('piMaxLuma').value),
            min_std_luma: Number($('piMinStd').value),
            max_dark_frac: Number($('piMaxDark').value),
            max_bright_frac: Number($('piMaxBright').value),
          },
          note: $('piNote') ? $('piNote').value : '',
        });
        notify('Cycle 1 candidate settings updated.');
      } catch (err) {
        notify(err.message, true);
      }
    };
  }

  if ($('piApproveForm')) {
    $('piApproveForm').onsubmit = async e => {
      e.preventDefault();
      const actionType = e.submitter?.value;
      if (!actionType) return;
      const reviewer = $('piReviewer').value;
      const note = $('piNote').value;
      if ($('reviewer')) $('reviewer').value = reviewer;
      try {
        if (actionType === 'approved') {
          const approved = await approve(batch, labels, {...ev.settings, note}, reviewer, batchSha);
          await onApprove(approved, reviewer, note);
        } else {
          await onReject(reviewer, note);
        }
      } catch (err) {
        notify(err.message, true);
      }
    };
  }

  // Render current item preview + async SHA-256 media verification
  renderCurrentItem({
    item: currentItem,
    isEyes,
    currentLbl,
    canLabelNow,
    batch,
    onSaveLabel,
    notify,
  });
}

async function renderCurrentItem({item, isEyes, currentLbl, canLabelNow, batch, onSaveLabel, notify}) {
  const preview = $('piPreview');
  const meta = $('piCaseMeta');
  const host = $('piLabelHost');
  if (!preview || !meta || !host) return;

  if (!item) {
    preview.textContent = isEyes ? 'No Eyes frames in this filter.' : 'No Ears clips in this filter.';
    return;
  }

  const {rec, boxIndex, score} = item;
  const seq = ++renderSeq;
  const infoParts = [];
  if (isEyes) {
    const boxes = Array.isArray(rec.scoredBoxes) ? rec.scoredBoxes : [];
    infoParts.push(`${rec.key} · ${rec.utc}`);
    infoParts.push(boxIndex != null ? `Box #${boxIndex + 1} · ${pct(score)}` : `${boxes.length} detections`);
    if (!rec.eligible) infoParts.push(`Excluded (${rec.excludeReasons.join(', ')})`);
    if (rec.quality) infoParts.push(`Luma ${formatNum(rec.quality.luma_mean, 1)} · Blur ${formatNum(rec.quality.blur_var, 1)}`);
  } else {
    infoParts.push(`${rec.key} · ${rec.utc}`);
    infoParts.push(rec.fanBlanked ? 'Fan-masked (excluded)' : `Peak 1s prob: ${score != null ? pct(score) : 'unavailable'}`);
    if (rec.levelDb != null) infoParts.push(`Level ${formatNum(rec.levelDb, 1)} dB`);
  }

  meta.innerHTML = `<strong>${escape(infoParts.join(' · '))}</strong>` +
    (currentLbl ? `<p id="lastLabel">Saved: ${escape(currentLbl.label)}${isEyes && currentLbl.manualCount != null ? ` · count ${currentLbl.manualCount}` : ''} · ${escape(currentLbl.reviewer || '')}</p>` : '<p class="hint">Unlabeled.</p>');

  const file = rec.media ? mediaMap.get(rec.media) : null;
  if (!file) {
    preview.textContent = rec.media
      ? `Attach the local bundle folder to verify and view ${rec.media}.`
      : 'No media file attached to this record.';
    return;
  }

  preview.textContent = 'Verifying local media SHA-256…';
  try {
    await verifyMedia(file, rec.mediaSha);
  } catch (err) {
    if (seq !== renderSeq) return;
    preview.textContent = err.message;
    notify(err.message, true);
    return;
  }
  if (seq !== renderSeq) return;

  preview.replaceChildren();
  activeUrl = URL.createObjectURL(file);
  if (isEyes) {
    const img = document.createElement('img');
    img.alt = `Pi camera frame ${rec.key}`;
    img.src = activeUrl;
    img.onload = () => {
      if (seq !== renderSeq || !img.isConnected) return;
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (boxIndex != null && rec.scoredBoxes?.[boxIndex] && w > 0 && h > 0) {
        const [x1, y1, x2, y2, sc] = rec.scoredBoxes[boxIndex];
        const box = document.createElement('div');
        box.className = 'detection';
        Object.assign(box.style, {
          left: `${Math.max(0, (x1 / w) * 100)}%`,
          top: `${Math.max(0, (y1 / h) * 100)}%`,
          width: `${Math.max(0, ((x2 - x1) / w) * 100)}%`,
          height: `${Math.max(0, ((y2 - y1) / h) * 100)}%`,
        });
        const cap = document.createElement('span');
        cap.textContent = `#${boxIndex + 1} · ${pct(sc)}`;
        if (y1 / h < 0.1) cap.style.top = '0';
        if (x1 / w > 0.68) cap.style.right = '0';
        box.append(cap);
        preview.append(box);
      }
    };
    preview.append(img);
  } else {
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'metadata';
    audio.setAttribute('aria-label', `Audio clip ${rec.key}`);
    audio.src = activeUrl;
    preview.append(audio);
  }

  if (!canLabelNow) {
    host.innerHTML = '<p class="hint">Approved batch · read-only evidence.</p>';
    return;
  }
  if (!isEyes && rec.fanBlanked) {
    host.innerHTML = '<p class="hint">Fan-masked clips are excluded and cannot be labeled.</p>';
    return;
  }

  const choices = isEyes ? labelChoices.eyes : labelChoices.ears;
  host.innerHTML = `
    <form id="piLabelForm">
      <fieldset>
        <legend>${isEyes ? 'Verify frame count (blind human truth)' : 'Do you hear chick distress?'}</legend>
        <div class="labelOptions">
          ${choices.map(val => `<label><input type="radio" required name="piChoice" value="${val}" ${currentLbl?.label === val ? 'checked' : ''}><span>${val}</span></label>`).join('')}
        </div>
      </fieldset>
      <div class="editRow">
        ${isEyes ? `<label>Visible chicks in frame (0–12)<input id="piManualCount" type="number" min="0" max="12" required value="${currentLbl?.manualCount ?? ''}"></label>` : ''}
        <label>Reviewer<input id="piLabelReviewer" maxlength="60" placeholder="Initials" required value="${escape($('reviewer')?.value || currentLbl?.reviewer || '')}"></label>
        <button type="submit" id="piSaveLabel">Save label</button>
      </div>
    </form>
  `;

  $('piLabelForm').onsubmit = async e => {
    e.preventDefault();
    const label = new FormData(e.currentTarget).get('piChoice');
    const reviewer = $('piLabelReviewer').value.trim();
    if (!reviewer) { notify('Enter reviewer initials.', true); return; }
    if ($('reviewer')) $('reviewer').value = reviewer;
    try {
      if (isEyes) {
        const manualCount = $('piManualCount').valueAsNumber;
        if (!Number.isInteger(manualCount) || manualCount < 0 || manualCount > 12) {
          throw new Error('Enter an integer chick count from 0 to 12.');
        }
        if (label === 'Chick' && manualCount === 0) {
          throw new Error('A confirmed chick requires at least 1 visible chick.');
        }
        await onSaveLabel({sensor: 'eyes', key: rec.key, label, manualCount, reviewer});
      } else {
        await onSaveLabel({sensor: 'ears', key: rec.key, label, distress: label === 'Distress', reviewer});
      }
      notify('Label saved.');
    } catch (err) {
      notify(err.message, true);
    }
  };
}

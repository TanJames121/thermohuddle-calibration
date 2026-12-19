// Presentation & controller for ThermoHuddle Pi batch.v1 bundles (5-check blind review & config.v3).
import {
  DEFAULT_BEHAVIOR,
  DEFAULT_LIGHTING,
  evaluate,
  approve,
  verifyMedia,
} from './pi.js';
import {metric, cutoff} from './plot.js';

const $ = id => document.getElementById(id);
const escape = text => String(text ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');
const SESSION_REVIEWER_KEY = 'thermohuddle-calibration:session-reviewer';

let activeUrl = null;
let renderSeq = 0;
let mediaMap = new Map(); // relPath -> File
let activeCheck = 'count'; // 'count' | 'spatial' | 'boxes' | 'voice' | 'distress'
let filterMode = 'priority';
let position = 0;
let lastBatchKey = '';
let undoStack = []; // [{check, filterMode, position, sensor, key, prevValue}]
let sessionReviewerMem = '';
let isSavingTap = false;

export function getSessionReviewer() {
  try {
    const stored = (sessionStorage.getItem(SESSION_REVIEWER_KEY) || '').trim();
    if (stored) {
      sessionReviewerMem = stored;
      return stored;
    }
  } catch {}
  return sessionReviewerMem;
}

export function setSessionReviewer(name) {
  const cleaned = (name || '').trim().slice(0, 60);
  sessionReviewerMem = cleaned;
  try {
    sessionStorage.setItem(SESSION_REVIEWER_KEY, cleaned);
  } catch {}
}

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
    undoStack = [];
  }
  mediaMap = map instanceof Map ? map : new Map();
}

export function getPiMediaMap() {
  return mediaMap;
}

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

function buildItemsForCheck(batch, checkId, mode) {
  if (checkId === 'count' || checkId === 'spatial') {
    return batch.vision
      .filter(v => mode === 'all' || v.eligible)
      .map(v => ({kind: checkId, rec: v, boxIndex: null}));
  }
  if (checkId === 'boxes') {
    const items = [];
    for (const v of batch.vision) {
      if (mode === 'priority' && !v.eligible) continue;
      const boxes = Array.isArray(v.scoredBoxes) ? v.scoredBoxes : [];
      for (let bi = 0; bi < boxes.length; bi++) {
        if (mode === 'priority' && boxes[bi][4] >= 0.70) continue;
        items.push({kind: 'boxes', rec: v, boxIndex: bi});
      }
    }
    return items;
  }
  // voice or distress
  return batch.audio
    .filter(a => mode === 'all' || !a.fanBlanked)
    .map(a => ({kind: checkId, rec: a, boxIndex: null}));
}

function renderCandidatesHtml(candidates, settings, locked) {
  if (locked || !candidates) return '';
  const fmtP = p => p && p.count ? `n=${p.count} · P5 ${formatNum(p.p5, 1)} · P50 ${formatNum(p.p50, 1)} · P95 ${formatNum(p.p95, 1)}` : 'Unavailable';
  const l = settings.lighting ?? DEFAULT_LIGHTING;
  return `
    <details class="piDetails">
      <summary>Noise floor, lighting quality &amp; k-of-n controls (review-only candidates)</summary>
      <p class="hint">Measured bundle distributions are review-only aids. IoU (${formatNum(settings.iou ?? 0.50, 2)}) stays fixed because NMS is irreversible.</p>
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
      <td>${h.eyes?.n ?? 0}: ${metric('eyes', h.eyes?.baseline?.value)} → ${metric('eyes', h.eyes?.calibrated?.value)}</td>
      <td>${h.boxes?.n ?? 0}: ${formatPct(h.boxes?.baseline?.value)} → ${formatPct(h.boxes?.calibrated?.value)}</td>
      <td>${h.clumping?.n ?? 0}: ${formatPct(h.clumping?.baseline?.value)} → ${formatPct(h.clumping?.calibrated?.value)}</td>
      <td>${h.dispersion?.n ?? 0}: ${formatPct(h.dispersion?.baseline?.value)} → ${formatPct(h.dispersion?.calibrated?.value)}</td>
      <td>${h.voice?.n ?? 0}: ${formatPct(h.voice?.baseline?.value)} → ${formatPct(h.voice?.calibrated?.value)}</td>
      <td>${h.ears?.n ?? 0}: ${metric('ears', h.ears?.baseline?.value)} → ${metric('ears', h.ears?.calibrated?.value)} (Rec ${metric('ears', h.ears?.calibrated?.recall)})</td>
    </tr>`);
  }
  if (ev.locked && ev.eyes.paired && ev.ears.paired) {
    rows.push(`<tr class="currentRow">
      <td>Current</td>
      <td>${ev.eyes.paired.n}: ${metric('eyes', ev.eyes.paired.baseline.value)} → ${metric('eyes', ev.eyes.paired.calibrated.value)}</td>
      <td>${ev.boxes?.paired?.n ?? 0}: ${formatPct(ev.boxes?.paired?.baseline?.value)} → ${formatPct(ev.boxes?.paired?.calibrated?.value)}</td>
      <td>${ev.clumping?.paired?.n ?? 0}: ${formatPct(ev.clumping?.paired?.baseline?.value)} → ${formatPct(ev.clumping?.paired?.calibrated?.value)}</td>
      <td>${ev.dispersion?.paired?.n ?? 0}: ${formatPct(ev.dispersion?.paired?.baseline?.value)} → ${formatPct(ev.dispersion?.paired?.calibrated?.value)}</td>
      <td>${ev.voice?.paired?.n ?? 0}: ${formatPct(ev.voice?.paired?.baseline?.value)} → ${formatPct(ev.voice?.paired?.calibrated?.value)}</td>
      <td>${ev.ears.paired.n}: ${metric('ears', ev.ears.paired.baseline.value)} → ${metric('ears', ev.ears.paired.calibrated.value)} (Rec ${metric('ears', ev.ears.paired.calibrated.recall)})</td>
    </tr>`);
  }
  if (!rows.length) return '';
  return `
    <div class="piTableWrap">
      <h3>Paired frozen holdout (baseline → calibrated, same intersection)</h3>
      <table class="piTable">
        <thead><tr><th>Cycle</th><th>1. Count MAE</th><th>3. Box F1</th><th>2a. Clump F1</th><th>2b. Spread F1</th><th>4. Voice F1</th><th>5. Distress F1</th></tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
    </div>
  `;
}

export function renderPiPanel(opts) {
  const {
    run,
    batch,
    batchSha,
    labels,
    settings,
    frozenConfig,
    approvedRecord,
    holdoutHistory,
    onSaveLabel,
    onUndoLabel,
    onUpdateSettings,
    onApprove,
    onReject,
    onAttachFolder,
    notify,
  } = opts;

  clearPiPreview();
  const root = $('piPanel');
  if (!root || !batch) return;

  const batchKey = `${run.cycle}/${batchSha || 'practice'}`;
  if (batchKey !== lastBatchKey) {
    lastBatchKey = batchKey;
    position = 0;
    filterMode = 'priority';
    undoStack = [];
  }

  const practice = run.cycle === 0;
  const locked = run.cycle >= 2;
  const isApprovedHere = !practice && !locked && Boolean(approvedRecord && approvedRecord.batchSha === batchSha);
  const ev = evaluate(batch, labels, settings, locked ? frozenConfig : null);

  const priList = buildItemsForCheck(batch, activeCheck, 'priority');
  const allList = buildItemsForCheck(batch, activeCheck, 'all');
  if (filterMode === 'priority' && !priList.length && allList.length) filterMode = 'all';
  const list = filterMode === 'priority' ? priList : allList;
  position = Math.max(0, Math.min(position, Math.max(0, list.length - 1)));

  const currentItem = list[position] || null;
  const isVisionCheck = activeCheck === 'count' || activeCheck === 'spatial' || activeCheck === 'boxes';
  const currentLbl = currentItem
    ? (isVisionCheck ? labels.eyes?.[currentItem.rec.key] : labels.ears?.[currentItem.rec.key])
    : null;

  const canLabelNow = !isApprovedHere;
  const missingMediaCount = (isVisionCheck ? batch.vision : batch.audio).filter(r => r.media && !mediaMap.has(r.media)).length;
  const sessionReviewer = getSessionReviewer();

  const eyesProposalText = ev.eyes.proposal ? cutoff(ev.eyes.proposal.threshold) : 'Need labels';
  const earsProposalText = ev.ears.proposal ? ev.ears.proposal.threshold.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') : 'Need labels';
  const behActive = locked && frozenConfig?.behavior ? frozenConfig.behavior : {
    clumping_r_max: ev.clumping.proposal?.threshold ?? DEFAULT_BEHAVIOR.clumping_r_max,
    dispersion_r_min: ev.dispersion.proposal?.threshold ?? DEFAULT_BEHAVIOR.dispersion_r_min,
    voice_ratio_min: ev.voice.proposal?.threshold ?? DEFAULT_BEHAVIOR.voice_ratio_min,
  };

  const coarseRows = ev.eyes.coarse
    ? ev.eyes.coarse.map(c => `<tr class="${ev.eyes.proposal && c.threshold === ev.eyes.proposal.threshold ? 'currentRow' : ''}">
        <td>${cutoff(c.threshold)}</td><td>${metric('eyes', c.value)}</td><td>${c.exact} / ${c.n}</td><td>${formatPct(c.boxF1)}</td>
      </tr>`).join('')
    : '';

  const checkTabs = [
    {id: 'count', title: '1. Count', stat: `${ev.eyes.scored}/${batch.vision.length}`},
    {id: 'spatial', title: '2. Clump / Spread', stat: `${ev.clumping.n}c / ${ev.dispersion.n}d`},
    {id: 'boxes', title: '3. Chick Box', stat: `${ev.boxes.n} boxes`},
    {id: 'voice', title: '4. Chick Sound', stat: `${ev.voice.n}/${batch.audio.length}`},
    {id: 'distress', title: '5. Distress', stat: `${ev.ears.scored}/${batch.audio.length}`},
  ];

  root.innerHTML = `
    <section class="plot" aria-label="Pi bundle 5-check review">
      <div class="piFlowStrip" aria-label="Quick workflow">
        <span>1. Open Pi bundle</span> → <span>2. Enter name once</span> → <span>3. Tap answers (auto-next)</span> → <span>4. Approve &amp; Export v3 JSON</span> → <span>5. Paste in ThermoHuddle app</span>
      </div>

      <div class="piReviewerBar">
        <label for="piSessionReviewer"><strong>Reviewer (this session only)</strong>
          <input id="piSessionReviewer" type="text" maxlength="60" autocomplete="off" placeholder="Enter your name or initials once" value="${escape(sessionReviewer)}">
        </label>
        <button type="button" id="piUndoBtn" ${undoStack.length && canLabelNow ? '' : 'disabled'}>Undo last tap (${undoStack.length})</button>
      </div>

      <div class="piCheckTabs" role="group" aria-label="5 Calibration Checks">
        ${checkTabs.map(t => `<button type="button" data-check="${t.id}" aria-pressed="${activeCheck === t.id}">${t.title} <span>${t.stat}</span></button>`).join('')}
      </div>

      <div class="inset">
        <div id="summary" class="${ev.audioContiguityWarning ? 'warn' : isApprovedHere ? 'good' : ''}" role="status">
          <h2>${practice ? 'Practice Pi bundle (rehearsal only)' : locked ? `Cycle ${run.cycle} frozen holdout evaluation` : 'Cycle 1 calibration (5 independent checks, blind review)'}</h2>
          <p>Count scored: ${ev.eyes.scored} · Clumping: ${ev.clumping.n} · Dispersion: ${ev.dispersion.n} · Boxes: ${ev.boxes.n} · Voice: ${ev.voice.n} · Distress: ${ev.ears.scored}. No heater or fan controls exist on this site.</p>
          ${ev.audioContiguityWarning ? `<p><strong>${escape(ev.audioContiguityWarning)}</strong></p>` : ''}
        </div>

        <div class="reviewBar">
          <h2>${checkTabs.find(t => t.id === activeCheck)?.title || 'Review'}</h2>
          <button type="button" id="piReattach">Attach bundle folder${missingMediaCount ? ` (${missingMediaCount} missing)` : ''}</button>
        </div>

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

        <div id="piPreview" class="${isVisionCheck ? 'frame' : 'sound'}"></div>
        <div id="piCaseMeta" class="caseCopy"></div>
        <div id="piLabelHost"></div>

        ${!locked && ev.eyes.coarse ? `
          <div class="piTableWrap">
            <h3>1 &amp; 3. Eyes threshold grid (0.30–0.50, in-sample)</h3>
            <table class="piTable">
              <thead><tr><th>Threshold</th><th>Count MAE</th><th>Exact</th><th>Box F1</th></tr></thead>
              <tbody>${coarseRows}</tbody>
            </table>
            ${ev.eyes.sweepBest ? `<p class="hint">Exploratory 0.01 sweep (not auto-selected): best at <strong>${cutoff(ev.eyes.sweepBest.threshold)}</strong> (MAE ${metric('eyes', ev.eyes.sweepBest.value)}, exact ${ev.eyes.sweepBest.exact}/${ev.eyes.sweepBest.n}).</p>` : ''}
          </div>
        ` : ''}

        ${renderCandidatesHtml(ev.candidates, {...ev.settings, iou: batch.baseline.iou}, locked || isApprovedHere)}
        ${renderHoldoutTableHtml(ev, holdoutHistory)}
      </div>
    </section>

    <section class="review inset" aria-label="Pi calibration decision">
      <h2>${practice ? 'Practice summary' : locked ? 'Frozen config (v3)' : isApprovedHere ? 'Approved config (v3)' : 'Approve Cycle 1 config (v3)'}</h2>
      <div class="values">
        <div><span>Eyes ${locked ? 'frozen' : 'proposed'}</span><strong>${locked ? cutoff(frozenConfig.eyes.counting_threshold) : eyesProposalText}</strong></div>
        <div><span>Ears ${locked ? 'frozen' : 'proposed'}</span><strong>${locked ? frozenConfig.ears.threshold : earsProposalText}</strong></div>
      </div>
      <div class="piStatsCompact">
        <div><small>1. Count MAE</small><strong>${metric('eyes', (ev.eyes.proposal ?? ev.eyes.active).value)}</strong></div>
        <div><small>3. Box F1</small><strong>${formatPct((ev.boxes.proposal ?? ev.boxes.active).value)}</strong></div>
        <div><small>2a. Clump R &lt; ${behActive.clumping_r_max}${ev.clumping.insufficientEvidence ? ' (default)' : ''}</small><strong>${formatPct((ev.clumping.proposal ?? ev.clumping.active).value)} (n=${ev.clumping.n}${ev.clumping.insufficientEvidence ? ', need yes+no' : ''})</strong></div>
        <div><small>2b. Spread R &gt; ${behActive.dispersion_r_min}${ev.dispersion.insufficientEvidence ? ' (default)' : ''}</small><strong>${formatPct((ev.dispersion.proposal ?? ev.dispersion.active).value)} (n=${ev.dispersion.n}${ev.dispersion.insufficientEvidence ? ', need yes+no' : ''})</strong></div>
        <div><small>4. Voice ratio &ge; ${behActive.voice_ratio_min}${ev.voice.insufficientEvidence ? ' (default)' : ''}</small><strong>${formatPct((ev.voice.proposal ?? ev.voice.active).value)} (n=${ev.voice.n}${ev.voice.insufficientEvidence ? ', need yes+no' : ''})</strong></div>
        <div><small>5. Distress F1 / Rec</small><strong>${metric('ears', (ev.ears.proposal ?? ev.ears.active).value)} / ${metric('ears', (ev.ears.proposal ?? ev.ears.active).recall)}</strong></div>
      </div>
      ${practice ? `<p class="hint">Practice bundles cannot be approved or exported as deployable config v3. Switch to Study for real Cycle 1 data.</p>` : ''}
      ${isApprovedHere ? `
        <div id="verdict">
          <strong>Approved by ${escape(approvedRecord.config.approved_by)}</strong>
          <p>SHA-256 (exact UTF-8 bytes):</p>
          <code class="piSha" id="piShaCode">${escape(approvedRecord.sha256)}</code>
          <div class="actions">
            <button type="button" id="piCopyJson">Copy v3 JSON</button>
            <button type="button" id="piCopySha">Copy SHA-256</button>
          </div>
          <p class="hint">Click <strong>Export config</strong> or <strong>Copy v3 JSON</strong>, then paste it into the ThermoHuddle main app.</p>
        </div>
      ` : ''}
      ${!practice && !locked && !isApprovedHere ? `
        <form id="piApproveForm">
          <label for="piNote">Decision note <span>(optional)</span></label>
          <textarea id="piNote" rows="2" maxlength="500" placeholder="What did you verify?">${escape(ev.settings.note || '')}</textarea>
          <div class="actions">
            <button type="submit" class="primary" value="approved" ${ev.eyes.proposal && ev.ears.proposal ? '' : 'disabled'}>Approve config (v3)</button>
            <button type="submit" value="rejected">Reject</button>
          </div>
          <p class="hint">Uses your session reviewer name above. Exporting produces an immutable <code>thermohuddle.config.v3</code> JSON for the main app.</p>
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

  $('piSessionReviewer').oninput = e => {
    setSessionReviewer(e.target.value);
  };

  $('piUndoBtn').onclick = async () => {
    if (isSavingTap || !undoStack.length || !canLabelNow) return;
    isSavingTap = true;
    const prevCheck = activeCheck;
    const prevFilter = filterMode;
    const prevPos = position;
    const last = undoStack.pop();
    activeCheck = last.check;
    if (last.filterMode) filterMode = last.filterMode;
    position = last.position;
    try {
      await onUndoLabel(last);
      notify('Undid last label.');
    } catch (err) {
      undoStack.push(last);
      activeCheck = prevCheck;
      filterMode = prevFilter;
      position = prevPos;
      notify(err.message, true);
    } finally {
      isSavingTap = false;
    }
  };

  for (const btn of root.querySelectorAll('[data-check]')) {
    btn.onclick = () => {
      activeCheck = btn.dataset.check;
      position = 0;
      filterMode = 'priority';
      renderPiPanel(opts);
    };
  }
  $('piFilter').value = filterMode;
  $('piFilter').onchange = e => { filterMode = e.target.value; position = 0; renderPiPanel(opts); };
  $('piPrev').onclick = () => { position = Math.max(0, position - 1); renderPiPanel(opts); };
  $('piNext').onclick = () => { position = Math.min(list.length - 1, position + 1); renderPiPanel(opts); };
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
  if ($('piCopyJson') && approvedRecord) {
    $('piCopyJson').onclick = async () => {
      try {
        await navigator.clipboard.writeText(approvedRecord.json);
        notify('Exact thermohuddle.config.v3 JSON copied. Paste it into the ThermoHuddle main app.');
      } catch {
        notify('Clipboard unavailable — click Export config to download the .json file.');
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
      const reviewer = getSessionReviewer();
      if (!reviewer) {
        notify('Enter your reviewer name at the top first.', true);
        $('piSessionReviewer')?.focus();
        return;
      }
      const note = $('piNote').value;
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

  renderCurrentItem({
    item: currentItem,
    checkId: activeCheck,
    listLen: list.length,
    currentLbl,
    canLabelNow,
    onSaveLabel,
    notify,
  });
}

async function renderCurrentItem({item, checkId, listLen, currentLbl, canLabelNow, onSaveLabel, notify}) {
  const preview = $('piPreview');
  const meta = $('piCaseMeta');
  const host = $('piLabelHost');
  if (!preview || !meta || !host) return;

  if (!item) {
    preview.textContent = 'No items in this filter. Switch filter to All or pick another check tab.';
    meta.innerHTML = '';
    host.innerHTML = '';
    return;
  }

  const {rec, boxIndex} = item;
  const isVision = checkId === 'count' || checkId === 'spatial' || checkId === 'boxes';
  const seq = ++renderSeq;

  // Blind review: hide AI counts, AI probabilities, and AI box scores before labeling!
  const alreadyLabeled = isVision
    ? (checkId === 'count' ? (Number.isInteger(currentLbl?.manualCount) || currentLbl?.uncountable === true)
      : checkId === 'spatial' ? (typeof currentLbl?.clumped === 'boolean' && typeof currentLbl?.dispersed === 'boolean')
      : (currentLbl?.boxes && Object.hasOwn(currentLbl.boxes, String(boxIndex))))
    : (checkId === 'voice' ? typeof currentLbl?.chickVoice === 'boolean' : typeof currentLbl?.distress === 'boolean');

  const metaParts = [`Item ${position + 1} of ${listLen}`, rec.utc];
  if (isVision && !rec.eligible) metaParts.push(`Excluded (${rec.excludeReasons.join(', ')})`);
  if (!isVision && rec.fanBlanked) metaParts.push('Fan-masked (excluded)');
  if (alreadyLabeled && isVision && checkId === 'count' && Array.isArray(rec.scoredBoxes)) {
    const aiAt40 = rec.scoredBoxes.filter(b => b[4] >= 0.40).length;
    metaParts.push(`AI @ 0.40 saw ${aiAt40} (revealed after your blind label)`);
  }

  meta.innerHTML = `<strong>${escape(metaParts.join(' · '))}</strong>` +
    (alreadyLabeled ? `<p id="lastLabel">Labeled by ${escape(currentLbl?.reviewer || getSessionReviewer() || 'reviewer')}</p>` : '<p class="hint">Blind review: AI prediction hidden until after you tap.</p>');

  const file = rec.media ? mediaMap.get(rec.media) : null;
  if (!file) {
    preview.textContent = rec.media
      ? `Attach the local bundle folder to verify and view ${rec.media}.`
      : 'No media file attached to this record.';
    host.innerHTML = '';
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
  if (isVision) {
    const img = document.createElement('img');
    img.alt = `Pi camera frame ${rec.key}`;
    img.src = activeUrl;
    img.onload = () => {
      if (seq !== renderSeq || !img.isConnected) return;
      // Show single candidate box ONLY in Check 3 (without confidence score!)
      if (checkId === 'boxes' && boxIndex != null && rec.scoredBoxes?.[boxIndex] && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const [x1, y1, x2, y2] = rec.scoredBoxes[boxIndex];
        const box = document.createElement('div');
        box.className = 'detection';
        Object.assign(box.style, {
          left: `${Math.max(0, (x1 / w) * 100)}%`,
          top: `${Math.max(0, (y1 / h) * 100)}%`,
          width: `${Math.max(0, ((x2 - x1) / w) * 100)}%`,
          height: `${Math.max(0, ((y2 - y1) / h) * 100)}%`,
        });
        const cap = document.createElement('span');
        cap.textContent = `Candidate #${boxIndex + 1}`;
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
  if (!isVision && rec.fanBlanked) {
    host.innerHTML = '<p class="hint">Fan-masked clips are excluded and cannot be labeled.</p>';
    return;
  }

  const commitTap = async (patch, advanceNow = true) => {
    if (isSavingTap) return;
    const reviewer = getSessionReviewer();
    if (!reviewer) {
      notify('Enter your reviewer name at the top first (you only type it once per session).', true);
      $('piSessionReviewer')?.focus();
      return;
    }
    isSavingTap = true;
    const sensor = isVision ? 'eyes' : 'ears';
    const prevValue = currentLbl ? structuredClone(currentLbl) : null;
    const prevPos = position;
    const undoEntry = {check: checkId, filterMode, position: prevPos, sensor, key: rec.key, prevValue};
    undoStack.push(undoEntry);
    if (undoStack.length > 50) undoStack.shift();
    if (advanceNow && position < listLen - 1) {
      position++;
    }
    try {
      await onSaveLabel({
        sensor,
        check: checkId,
        key: rec.key,
        patch: {...patch, reviewer, blindReviewed: true, legacyUnblinded: false},
      });
    } catch (err) {
      if (undoStack[undoStack.length - 1] === undoEntry) undoStack.pop();
      position = prevPos;
      notify(err.message, true);
    } finally {
      isSavingTap = false;
    }
  };

  if (checkId === 'count') {
    const nums = Array.from({length: 13}, (_, n) => n);
    host.innerHTML = `
      <div class="tapBlock">
        <p class="tapPrompt"><strong>Check 1:</strong> How many chicks do you see in this raw photo? (Tap once to save &amp; advance)</p>
        <div class="tapGrid">
          ${nums.map(n => `<button type="button" class="tapBtn ${currentLbl?.manualCount === n ? 'selected' : ''}" data-count="${n}">${n}</button>`).join('')}
          <button type="button" class="tapBtn tapBtnWarn ${currentLbl?.uncountable ? 'selected' : ''}" data-uncountable="1">Uncountable</button>
        </div>
      </div>`;
    for (const b of host.querySelectorAll('[data-count]')) {
      b.onclick = () => commitTap({manualCount: Number(b.dataset.count), uncountable: false, label: 'Chick'}, true);
    }
    host.querySelector('[data-uncountable]').onclick = () => commitTap({manualCount: null, uncountable: true, label: 'Unsure'}, true);
  } else if (checkId === 'spatial') {
    const cVal = currentLbl?.clumped;
    const dVal = currentLbl?.dispersed;
    host.innerHTML = `
      <div class="tapBlock">
        <p class="tapPrompt"><strong>Check 2:</strong> Rate clumping and dispersion independently on this raw photo (auto-advances when both are answered).</p>
        <div class="tapRow">
          <span>Are chicks clumping together?</span>
          <div class="tapChoices">
            <button type="button" class="tapBtn ${cVal === true ? 'selected' : ''}" data-clump="yes">Yes</button>
            <button type="button" class="tapBtn ${cVal === false ? 'selected' : ''}" data-clump="no">No</button>
            <button type="button" class="tapBtn ${cVal === 'uncertain' ? 'selected' : ''}" data-clump="uncertain">Uncertain</button>
          </div>
        </div>
        <div class="tapRow">
          <span>Are chicks dispersed far apart / at walls?</span>
          <div class="tapChoices">
            <button type="button" class="tapBtn ${dVal === true ? 'selected' : ''}" data-disp="yes">Yes</button>
            <button type="button" class="tapBtn ${dVal === false ? 'selected' : ''}" data-disp="no">No</button>
            <button type="button" class="tapBtn ${dVal === 'uncertain' ? 'selected' : ''}" data-disp="uncertain">Uncertain</button>
          </div>
        </div>
      </div>`;
    for (const b of host.querySelectorAll('[data-clump]')) {
      b.onclick = () => {
        const val = b.dataset.clump === 'yes' ? true : b.dataset.clump === 'no' ? false : 'uncertain';
        commitTap({clumped: val}, dVal !== undefined);
      };
    }
    for (const b of host.querySelectorAll('[data-disp]')) {
      b.onclick = () => {
        const val = b.dataset.disp === 'yes' ? true : b.dataset.disp === 'no' ? false : 'uncertain';
        commitTap({dispersed: val}, cVal !== undefined);
      };
    }
  } else if (checkId === 'boxes') {
    const curAns = currentLbl?.boxes?.[String(boxIndex)];
    host.innerHTML = `
      <div class="tapBlock">
        <p class="tapPrompt"><strong>Check 3:</strong> Is Candidate #${boxIndex + 1} inside the green box a real chick? (Tap once to save &amp; advance)</p>
        <div class="tapChoices">
          <button type="button" class="tapBtn ${curAns === true ? 'selected' : ''}" data-box="yes">Yes — Chick</button>
          <button type="button" class="tapBtn ${curAns === false ? 'selected' : ''}" data-box="no">No — Not chick</button>
          <button type="button" class="tapBtn ${curAns === 'uncertain' ? 'selected' : ''}" data-box="uncertain">Uncertain</button>
        </div>
      </div>`;
    for (const b of host.querySelectorAll('[data-box]')) {
      b.onclick = () => {
        const val = b.dataset.box === 'yes' ? true : b.dataset.box === 'no' ? false : 'uncertain';
        const nextBoxes = {...(currentLbl?.boxes || {}), [String(boxIndex)]: val};
        commitTap({boxes: nextBoxes}, true);
      };
    }
  } else if (checkId === 'voice') {
    const vVal = currentLbl?.chickVoice;
    host.innerHTML = `
      <div class="tapBlock">
        <p class="tapPrompt"><strong>Check 4:</strong> Do you hear chick vocalization (chirping) in this clip? (Tap once to save &amp; advance)</p>
        <div class="tapChoices">
          <button type="button" class="tapBtn ${vVal === true ? 'selected' : ''}" data-voice="yes">Yes — Chick sound</button>
          <button type="button" class="tapBtn ${vVal === false ? 'selected' : ''}" data-voice="no">No — Noise / quiet</button>
          <button type="button" class="tapBtn ${vVal === 'uncertain' ? 'selected' : ''}" data-voice="uncertain">Uncertain</button>
        </div>
      </div>`;
    for (const b of host.querySelectorAll('[data-voice]')) {
      b.onclick = () => {
        const val = b.dataset.voice === 'yes' ? true : b.dataset.voice === 'no' ? false : 'uncertain';
        commitTap({chickVoice: val}, true);
      };
    }
  } else if (checkId === 'distress') {
    const dVal = currentLbl?.distress;
    host.innerHTML = `
      <div class="tapBlock">
        <p class="tapPrompt"><strong>Check 5:</strong> Is the chick sound in distress? (Tap once to save &amp; advance)</p>
        <div class="tapChoices">
          <button type="button" class="tapBtn ${dVal === true ? 'selected' : ''}" data-distress="yes">Yes — Distress</button>
          <button type="button" class="tapBtn ${dVal === false ? 'selected' : ''}" data-distress="no">No — Not distress</button>
          <button type="button" class="tapBtn ${currentLbl?.label === 'Unsure' ? 'selected' : ''}" data-distress="uncertain">Uncertain</button>
        </div>
      </div>`;
    for (const b of host.querySelectorAll('[data-distress]')) {
      b.onclick = () => {
        if (b.dataset.distress === 'uncertain') {
          commitTap({distress: null, label: 'Unsure'}, true);
        } else {
          const isD = b.dataset.distress === 'yes';
          commitTap({distress: isD, label: isD ? 'Distress' : 'Not distress'}, true);
        }
      };
    }
  }
}

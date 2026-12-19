import {createRun,transition,simulate,analyze,latest,reviewed,canAdvance,configuration,stages,sensors,floor,defaults,measure} from './engine.js';
import {draw,metric,cutoff} from './plot.js';
import {effective,pct} from './evidence.js';
import {showEvidence,clearPreview} from './review.js';
import {parseBatch,digest,evaluate,validateSettings,piDecisionVersionLabel,describePiTap} from './pi.js';
import {renderPiPanel,clearPiPreview,indexBundleFiles,setPiMediaMap} from './pi-review.js';
import {renderTutorial,clearTutorialMedia} from './tutorial.js';

const $ = id => document.getElementById(id);
const key = 'thermohuddle-calibration:study:v1';
const exampleID = 'EXAMPLE-ONLY';
let practice = transition(createRun(true), {type:'imported', data:simulate()});
let practicePi = null; // {batch, batchSha, labels:{eyes:{},ears:{}}, settings:{}}
let guidedPractice = true;
let studyPiMemory = {}; // cycle -> parsed batch (kept in memory if localStorage omits raw arrays)
let study, simulated = true, sensor = 'eyes', history = false, chartData, saved;

const run = () => simulated ? practice : study;
const name = s => s === 'eyes' ? 'Eyes' : 'Ears';
const escape = text => String(text ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function tell(text='',error=false) {
  $('message').className = error ? 'error' : '';
  $('message').textContent = text;
}
function report(e) {
  tell(e.name === 'QuotaExceededError' ? 'Browser storage is full. Back up now. This change was not saved.' : e.message,true);
  $('message').scrollIntoView({block:'nearest'});
}

function emptyPiState() {
  return {
    batches: {},      // cycle -> {batchSha, meta, batch?}
    labels: {},       // batchSha -> {eyes:{}, ears:{}}
    settings: {},     // Cycle 1 editable settings
    approved: null,   // {config, json, sha256, batchSha}
    holdouts: [],     // [{cycle, batchSha, eyes, ears}]
  };
}

function isPiActive() {
  if (simulated) return Boolean(practicePi);
  return study?.mode === 'pi';
}

function currentPiBatch() {
  if (simulated) return practicePi;
  if (!study || study.mode !== 'pi' || !study.pi) return null;
  const entry = study.pi.batches?.[study.cycle];
  if (!entry) return null;
  const batch = entry.batch || studyPiMemory[study.cycle] || null;
  if (!batch) return {missingRaw: true, batchSha: entry.batchSha, meta: entry.meta};
  return {
    batch,
    batchSha: entry.batchSha,
    labels: study.pi.labels?.[entry.batchSha] ?? {eyes:{}, ears:{}},
    settings: study.pi.settings ?? {},
  };
}

function canAdvanceRun(r) {
  if (!r || r.cycle === 0 || r.cycle >= 4) return false;
  if (r.mode === 'pi') {
    const pi = r.pi;
    if (!pi) return false;
    const entry = pi.batches?.[r.cycle];
    if (!entry) return false;
    if (r.cycle === 1) {
      return Boolean(pi.approved && pi.approved.batchSha === entry.batchSha);
    }
    const cur = currentPiBatch();
    if (!cur || cur.missingRaw || !pi.approved) return false;
    const ev = evaluate(cur.batch, cur.labels, {}, pi.approved.config);
    return (ev.eyes.scored > 0 || ev.ears.scored > 0);
  }
  return canAdvance(r);
}

function loadStudy() {
  try {
    saved = localStorage.getItem(key);
    study = saved === null ? createRun(false) : JSON.parse(saved);
    if (![1,2,3,4].includes(study.cycle) || !Array.isArray(study.batches) || !Array.isArray(study.events) ||
      !study.config || (study.cycle > 1 && (!study.frozen || sensors.some(s=>study.config[s] !== study.frozen[s])))) {
      throw new Error('Inconsistent records');
    }
    if (study.mode === 'pi') {
      if (!study.pi || typeof study.pi !== 'object') throw new Error('Inconsistent Pi study state');
      if (study.cycle > 1 && (!study.pi.approved || !study.pi.approved.sha256 || !study.pi.approved.config)) {
        throw new Error('Frozen Pi study is missing approved config');
      }
    }
    $('study').disabled=false;
    return true;
  } catch {
    $('study').disabled=true;
    tell('Study storage is unavailable or inconsistent. Do not clear site data. Check browser storage permissions or your backup.',true);
    return false;
  }
}

function downloadText(filename, text) {
  const url = URL.createObjectURL(new Blob([text],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url; link.download=filename; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function download(filename, payload) {
  downloadText(filename, JSON.stringify(payload,null,2));
}

async function persistStudy(nextStudy) {
  const commit = () => {
    if (localStorage.getItem(key)!==saved) throw new Error('Study changed in another tab. Reload before continuing.');
    let serialized = JSON.stringify(nextStudy);
    try {
      localStorage.setItem(key, serialized);
    } catch (err) {
      if (err.name === 'QuotaExceededError' && nextStudy.mode === 'pi' && nextStudy.pi?.batches) {
        // Strip bulky raw batch arrays from storage (kept in memory; user can reattach folder by SHA).
        const slim = structuredClone(nextStudy);
        for (const c of Object.keys(slim.pi.batches)) {
          delete slim.pi.batches[c].batch;
        }
        serialized = JSON.stringify(slim);
        localStorage.setItem(key, serialized);
        nextStudy = slim;
      } else {
        throw err;
      }
    }
    saved = serialized;
    study = nextStudy;
    render();
  };
  if (navigator.locks) await navigator.locks.request(key, commit);
  else commit();
}

async function apply(action, original=run()) {
  const commit = () => {
    if (original !== run()) throw new Error('Workspace changed. Check the active batch and try again.');
    const result = transition(original, action);
    if (simulated) practice=result;
    else {
      if (localStorage.getItem(key)!==saved) throw new Error('Study changed in another tab. Reload before continuing.');
      const serialized=JSON.stringify(result);
      localStorage.setItem(key,serialized);
      saved=serialized;
      study=result;
    }
    if(action.type!=='label') $('note').value='';
    render();
  };
  if (!simulated && navigator.locks) await navigator.locks.request(key,commit);
  else commit();
}

function protocol(r) {
  $('protocol').innerHTML=simulated ? '<div class="notice"><strong>Practice mode</strong>Simulated examples. No changes to Study or heater settings.</div>' :
    `<div class="stages">${[1,2,3,4].map(c=>`<div class="stage ${c===r.cycle?'current':''}" ${c===r.cycle?'aria-current="step"':''}><b>${c}</b><strong>${stages[c]}</strong><small>12 chicks · ${c<r.cycle?'Complete':c===1?'Review':r.frozen?'Frozen':'Locked'}</small></div>`).join('')}</div>`;
}

function renderHistory(r) {
  const records = [...r.events].reverse();
  const scopeLabel = simulated ? 'Practice (simulated)' : `Study · Cycle ${r.cycle} of 4`;
  $('ledger').innerHTML =
    `<div class="ledgerHead"><div><h2>${simulated?'Practice':'Study'} records</h2><p>${records.length ? `${records.length} recorded ${records.length===1?'event':'events'} · Most recent first. Back up regularly; media files stay outside backups.` : 'No decisions yet. Import a Pi bundle or legacy batch in Study to start recording.'}</p></div>` +
    `<div class="ledgerActions"><span class="scopePill ${simulated?'practice':'study'}">${escape(scopeLabel)}</span><button type="button" id="historyBack">Back to calibration</button></div></div>` +
    (records.length ? records.map(e=>{
    if(e.type==='label') {
      const what=e.sensor==='eyes'?`Box #${e.index+1} · count ${e.previousCount} → ${e.manualCount}`:`Distress ${e.previousDistress?'yes':'no'} → ${e.distress?'yes':'no'}`;
      return `<article class="entry"><time>${new Date(e.time).toLocaleString()}</time><div><strong>${name(e.sensor)} · ${escape(e.label)} · ${pct(e.score)}</strong><p>${stages[e.cycle]} · ${escape(e.batchId)} / ${escape(e.windowId)} · ${escape(e.reviewer)}</p><p>${what}</p></div></article>`;
    }
    if (e.type === 'pi-imported') {
      return `<article class="entry"><time>${new Date(e.time).toLocaleString()}</time><div><strong>Pi bundle loaded</strong><p>${stages[e.cycle]} · SHA ${escape(e.batchSha?.slice(0,12))}… · ${e.visionCount} vision, ${e.audioCount} audio</p></div></article>`;
    }
    if (e.type === 'pi-label') {
      const detail = e.detail
        ? e.detail
        : e.sensor === 'eyes'
          ? (e.manualCount !== undefined ? `Count ${e.manualCount}` : 'Eyes label updated')
          : (typeof e.distress === 'boolean' ? `Distress ${e.distress ? 'yes' : 'no'}` : 'Ears label updated');
      return `<article class="entry"><time>${new Date(e.time).toLocaleString()}</time><div><strong>Pi ${name(e.sensor)}${e.check ? ` (${escape(e.check)})` : ''} · ${escape(e.label)}</strong><p>${stages[e.cycle]} · ${escape(e.key)} · ${escape(e.reviewer)}</p><p>${escape(detail)}</p></div></article>`;
    }
    if (e.type === 'pi-approved' || e.type === 'pi-rejected') {
      const verLabel = piDecisionVersionLabel(e);
      return `<article class="entry"><time>${new Date(e.time).toLocaleString()}</time><div><strong>Pi config ${verLabel} ${e.type === 'pi-approved' ? 'approved' : 'rejected'}</strong><p>${stages[e.cycle]} · ${escape(e.reviewer)}</p>${e.sha256 ? `<p>SHA-256: <code>${escape(e.sha256)}</code> · Eyes ${cutoff(e.eyes)} · Ears ${e.ears} (${e.vote})</p>` : ''}${e.note ? `<p>${escape(e.note)}</p>` : ''}</div></article>`;
    }
    const heading = e.sensor ? `${name(e.sensor)} ${e.type}` : e.type==='advance'? `Entered cycle ${e.cycle+1} · settings frozen` : 'Batch loaded';
    return `<article class="entry"><time>${new Date(e.time).toLocaleString()}</time><div><strong>${heading}</strong><p>${stages[e.cycle]} · ${escape(e.batchId || e.batchSha?.slice(0,12) || '')}${e.reviewer ? ' · '+escape(e.reviewer):''}</p>${e.proposal?`<p>Current ${cutoff(e.active.threshold)}, proposed ${cutoff(e.proposal.threshold)} · ${e.sensor==='eyes'?'MAE':'F1'} ${metric(e.sensor,e.proposal.value)}${e.sensor==='ears'?' · Recall '+metric('ears',e.proposal.recall):''}</p>`:''}${e.results ? `<p>Frozen MAE ${metric('eyes',e.results.eyes.value)} · F1 ${metric('ears',e.results.ears.value)} · Recall ${metric('ears',e.results.ears.recall)}</p>` : ''}${e.note?`<p>${escape(e.note)}</p>`:''}</div></article>`;
  }).join('') : `<div class="ledgerEmpty"><p>Records stay locally in this browser. Use <strong>Back up records</strong> in the top bar before clearing browser data.</p></div>`);
  $('historyBack').onclick = () => switchView(simulated, false);
}

function paint() {
  if (chartData && !$('workspace').hidden && !$('analysis').hidden) draw($('chart'), ...chartData);
}
new ResizeObserver(paint).observe($('chart'));

function analysis(r,batch) {
  const locked = r.cycle>1, audio = sensor==='ears';
  const decision=reviewed(r,sensor);
  const rows=effective(r,batch);
  const result = analyze(sensor,rows,decision?.active.threshold ?? r.config[sensor],locked);
  const {active:a,proposal:p}=result;
  const sample=p ?? a;
  const metricName=audio?'F1':'MAE';
  const display = x=>metric(sensor,x);
  const inSampleTag = !locked && r.cycle === 1 ? ' (in-sample)' : '';
  for (const s of sensors) $(s).setAttribute('aria-pressed',s===sensor);
  $('metric').textContent = (audio?'Distress F1':'Mean absolute error')+(locked?' over time':` by threshold${inSampleTag}`);
  $('detail').textContent = (audio ? `${a.n} scored windows · ${a.masked} fan-masked excluded. ` : `${a.n} verified counts · Lower error is better. `) + (locked?'Cumulative results at the frozen cutoff.':audio?'Higher is better.':'Cycle 1 MAE is in-sample.');
  chartData=[sensor,result,rows]; paint();
  showEvidence({run:r,batch,rows,sensor,result,decision,onSave:apply,notify:tell});
  const stat = (key,value)=>`<div><small>${key}</small><strong>${value}</strong></div>`;
  let pairedHtml = '';
  if (locked) {
    const firstApproval = r.events.find(e => e.type === 'approved' && e.sensor === sensor);
    const baseT = firstApproval?.active?.threshold ?? defaults[sensor];
    const baseM = measure(sensor, rows, baseT);
    pairedHtml = stat(`Baseline ${metricName} (${cutoff(baseT)})`, display(baseM.value));
  }
  $('stats').innerHTML = stat(locked?`Frozen ${metricName}`:`Baseline ${metricName}${inSampleTag}`, display(a.value)) +
    pairedHtml +
    (p ? stat(`Proposed ${metricName}${inSampleTag}`,display(p.value)):'') +
    (audio ? stat('Recall',display(sample.recall))+stat('Precision',display(sample.precision))+stat('Missed',sample.fn) : stat('Exact counts',`${sample.exact} / ${sample.n}`));
  const values = (label,n)=>`<div><span>${label}</span><strong>${cutoff(n)}</strong></div>`;
  let explanation = locked ? 'Evaluation only. Both thresholds remain fixed at the Cycle 1 settings.' : !p ? 'Import both distress and non-distress labels outside fan-masked windows to enable review.' : audio ? 'Highest F1 with at least 85% distress recall (in-sample).' : 'Lowest average count error against manual observations (in-sample).';
  if (locked && audio && (a.recall===null || a.recall<floor)) explanation += a.recall===null ? ' Recall unavailable: no unmasked distress labels.' : ' Warning: recall is below 85%.';
  $('proposal').innerHTML=`<h2>${locked?'Frozen threshold':decision?'Reviewed threshold':'Threshold review'}</h2><div class="values">${values(locked?'Locked cutoff':decision?'Before review':'Current',a.threshold)}${p?values('Proposed',p.threshold):''}</div><p>${explanation}</p>`;
  $('review').hidden = locked || !!decision || !p;
  $('verdict').innerHTML='';
  if (decision) {
    const other = audio?'eyes':'ears';
    $('verdict').innerHTML=`<strong>${decision.type==='approved'?'Approved':'Rejected'} by ${escape(decision.reviewer)}</strong><p>Active cutoff: ${cutoff(r.config[sensor])}</p>`;
    if (!reviewed(r,other)) {
      const button = document.createElement('button'); button.textContent=`Review ${name(other)}`;
      button.onclick=()=>$(other).click(); $('verdict').append(button);
    } else if(!canAdvance(r) && !simulated) $('verdict').insertAdjacentHTML('beforeend','<p>Import a new batch to review again.</p>');
  }
}

function render() {
  const r = run();
  const piMode = isPiActive();
  const batch = piMode ? null : latest(r);
  const piCur = piMode ? currentPiBatch() : null;

  $('title').textContent=history?'Decision history':r.cycle>1?`${stages[r.cycle]} results`:'Calibration review';
  for(const [id,selected] of Object.entries({practice:simulated,study:!simulated,desk:!history,history})) $(id).setAttribute('aria-pressed',selected);
  protocol(r);
  $('workspace').hidden=history; $('ledger').hidden=!history;
  if(history || (!batch && !piCur)) { clearPreview(); clearPiPreview(); }
  if(history || !simulated || piMode || !guidedPractice) { clearTutorialMedia(); }
  if(history) return renderHistory(r);

  if (simulated && !piMode && guidedPractice) {
    $('toolbar').hidden = true;
    $('analysis').hidden = true;
    $('piPanel').hidden = true;
    $('blank').hidden = true;
    $('tutorial').hidden = false;
    $('advance').innerHTML = '';
    clearPreview();
    clearPiPreview();
    $('export').disabled = true;
    $('export').hidden = true;
    $('export').title = 'Practice mode cannot export deployable settings. Use Study → Cycle 1.';
    renderTutorial({
      onSwitchToStudy: () => switchView(false, false),
      onSwitchToLegacy: () => {
        guidedPractice = false;
        tell('Switched to legacy 2-score Practice sandbox.');
        render();
      },
      onOpenPi: () => $('piFolder').click(),
    });
    return;
  }

  $('tutorial').hidden = true;
  $('toolbar').hidden = false;
  $('export').hidden = simulated;
  $('load').textContent = simulated ? (piMode ? 'Back to Guided Practice' : 'Back to Guided Practice') : 'Import legacy JSON';
  $('load').className = '';
  $('openPi').className = simulated ? '' : 'primary';

  const hasLoadedBatch = piMode ? Boolean(piCur && !piCur.missingRaw) : Boolean(batch);

  if (piMode) {
    $('analysis').hidden = true;
    clearPreview();
    if (!piCur || piCur.missingRaw) {
      $('toolbar').hidden = !simulated;
      $('piPanel').hidden = true;
      $('blank').hidden = false;
      $('batch').textContent = `Cycle ${r.cycle} · ${stages[r.cycle]} (Pi bundle)`;
      $('description').textContent = `48 chicks across four cohorts of 12 · Cycle ${r.cycle} of 4`;
      const frozenVer = r.pi?.approved?.config?.schema === 'thermohuddle.config.v2' ? 'config v2' : 'config v3';
      $('blank').innerHTML = piCur?.missingRaw
        ? `<h2>Reattach local Pi bundle folder</h2><p>Saved labels for bundle <code>${escape(piCur.batchSha.slice(0,12))}…</code> are preserved in this browser. Select the same local folder to resume reviewing.</p><div class="blankActions"><button type="button" class="primary" data-blank-action="openPi">Open Pi bundle</button></div><p class="hint">Files stay on this device and are SHA-256 verified before labeling.</p>`
        : `<h2>${r.frozen ? `Calibration frozen (${frozenVer})` : `Cycle ${r.cycle} · Open your Pi bundle folder`}</h2><p>${r.frozen ? `Approved SHA-256 <code>${escape(r.pi?.approved?.sha256?.slice(0,12) || '')}…</code>. Load Cycle ${r.cycle} holdout data for paired evaluation.` : 'Select a local folder from <code>tools/calibration_bundle.py</code> to begin blind 5-check review.'}</p><div class="blankActions"><button type="button" class="primary" data-blank-action="openPi">Open Pi bundle</button></div><p class="hint">Files stay on this device. No heater or hardware commands are sent from this website.</p>`;
    } else {
      $('blank').hidden = true;
      $('piPanel').hidden = false;
      $('batch').textContent = simulated ? 'Practice Pi bundle' : `Pi bundle · Cycle ${r.cycle} (${piCur.batchSha.slice(0,10)}…)`;
      $('description').textContent = `${piCur.batch.vision.length} vision · ${piCur.batch.audio.length} audio` + (simulated ? ' · Rehearsal only' : ` · 12 chicks · Cycle ${r.cycle} of 4`);
      renderPiPanel({
        run: r,
        batch: piCur.batch,
        batchSha: piCur.batchSha,
        labels: piCur.labels,
        settings: piCur.settings,
        frozenConfig: r.pi?.approved?.config ?? null,
        approvedRecord: r.pi?.approved ?? null,
        holdoutHistory: r.pi?.holdouts ?? [],
        onSaveLabel: async payload => {
          const patch = payload.patch || payload;
          const mergePatch = (bag, key, nextPatch) => {
            const existing = bag[key] || {};
            // Do not let an unrelated blind tap retroactively certify a legacyUnblinded record.
            const base = existing.legacyUnblinded === true ? {} : existing;
            bag[key] = {...base, ...nextPatch};
          };
          const describeTap = () => describePiTap(payload.check, patch);
          if (simulated) {
            const bag = payload.sensor === 'eyes' ? practicePi.labels.eyes : practicePi.labels.ears;
            mergePatch(bag, payload.key, patch);
            render();
            return;
          }
          const next = structuredClone(study);
          next.pi = next.pi || emptyPiState();
          next.pi.labels[piCur.batchSha] = next.pi.labels[piCur.batchSha] || {eyes:{}, ears:{}};
          const bag = payload.sensor === 'eyes'
            ? next.pi.labels[piCur.batchSha].eyes
            : next.pi.labels[piCur.batchSha].ears;
          mergePatch(bag, payload.key, patch);
          if (next.cycle === 1 && next.pi.approved && next.pi.approved.batchSha === piCur.batchSha) {
            next.pi.approved = null;
          }
          next.events.push({
            type: 'pi-label',
            cycle: next.cycle,
            time: new Date().toISOString(),
            sensor: payload.sensor,
            check: payload.check || null,
            key: payload.key,
            label: patch.label ?? payload.check ?? 'updated',
            detail: describeTap(),
            manualCount: patch.manualCount,
            distress: patch.distress,
            reviewer: patch.reviewer,
            batchSha: piCur.batchSha,
          });
          next.revision++;
          await persistStudy(next);
        },
        onUndoLabel: async last => {
          const restore = (bag, key, prev) => {
            if (prev === null || prev === undefined) delete bag[key];
            else bag[key] = prev;
          };
          if (simulated) {
            const bag = last.sensor === 'eyes' ? practicePi.labels.eyes : practicePi.labels.ears;
            restore(bag, last.key, last.prevValue);
            render();
            return;
          }
          const next = structuredClone(study);
          next.pi = next.pi || emptyPiState();
          next.pi.labels[piCur.batchSha] = next.pi.labels[piCur.batchSha] || {eyes:{}, ears:{}};
          const bag = last.sensor === 'eyes'
            ? next.pi.labels[piCur.batchSha].eyes
            : next.pi.labels[piCur.batchSha].ears;
          restore(bag, last.key, last.prevValue);
          if (next.cycle === 1 && next.pi.approved && next.pi.approved.batchSha === piCur.batchSha) {
            next.pi.approved = null;
          }
          next.revision++;
          await persistStudy(next);
        },
        onUpdateSettings: newSettings => {
          const valid = validateSettings(newSettings);
          if (simulated) {
            practicePi.settings = valid;
            render();
            return;
          }
          const next = structuredClone(study);
          next.pi.settings = valid;
          if (next.cycle === 1 && next.pi.approved && next.pi.approved.batchSha === piCur.batchSha) {
            next.pi.approved = null;
          }
          next.revision++;
          persistStudy(next).catch(report);
        },
        onApprove: async (approved, reviewer, note) => {
          const next = structuredClone(study);
          next.pi.approved = {
            config: approved.config,
            json: approved.json,
            sha256: approved.sha256,
            batchSha: piCur.batchSha,
          };
          next.config = {
            eyes: approved.config.eyes.counting_threshold,
            ears: approved.config.ears.threshold,
          };
          next.events.push({
            type: 'pi-approved',
            schema: approved.config.schema,
            cycle: next.cycle,
            time: approved.config.approved_utc,
            reviewer: approved.config.approved_by,
            note: approved.config.note,
            sha256: approved.sha256,
            eyes: approved.config.eyes.counting_threshold,
            ears: approved.config.ears.threshold,
            vote: `${approved.config.ears.vote_k}/${approved.config.ears.vote_n}`,
            batchSha: piCur.batchSha,
          });
          next.revision++;
          await persistStudy(next);
          tell(`Cycle 1 config v3 approved (${approved.sha256.slice(0,12)}…). Export or copy it to paste into the ThermoHuddle app.`);
        },
        onReject: async (reviewer, note) => {
          const rName = (reviewer || '').trim();
          if (!rName) throw new Error('Enter reviewer name or initials.');
          const next = structuredClone(study);
          next.events.push({
            type: 'pi-rejected',
            schema: 'thermohuddle.config.v3',
            cycle: next.cycle,
            time: new Date().toISOString(),
            reviewer: rName,
            note: (note || '').trim().slice(0, 500),
            batchSha: piCur.batchSha,
          });
          next.revision++;
          await persistStudy(next);
          tell('Proposal rejected. Adjust labels or settings, or load a new bundle.');
        },
        onAttachFolder: () => $('piFolder').click(),
        notify: tell,
      });
    }
    const canExportPi = !simulated && Boolean(r.pi?.approved);
    $('export').disabled = !canExportPi;
    $('export').title = simulated ? 'Practice Pi bundles cannot export deployable config v3.' : canExportPi ? 'Download exact approved thermohuddle.config.v3 JSON.' : 'Approve Cycle 1 Eyes & Ears first.';
  } else {
    $('piPanel').hidden = true;
    clearPiPreview();
    $('batch').textContent=batch ? (simulated?'Legacy practice sandbox (2-score)':`Batch ${batch.batchId}`) : `Cycle ${r.cycle} · ${stages[r.cycle]}`;
    $('description').textContent=batch ? `${batch.windows.length} labeled windows · 12 ${simulated?'virtual ':''}chicks`+(simulated?' · Legacy rehearsal only':` · Cycle ${r.cycle} of 4`) : '48 chicks across four separate cohorts of 12.';
    $('export').disabled = simulated || (r.cycle===1 && !canAdvance(r));
    $('export').title = simulated ? 'Practice mode cannot export deployable settings. Use Study → Cycle 1.' : ($('export').disabled?'Approve both sensors on one batch first.':'');
    $('analysis').hidden=!batch; $('blank').hidden=!!batch;
    chartData=null;
    if(batch) analysis(r,batch);
    else {
      $('toolbar').hidden = !simulated;
      $('blank').innerHTML =
        `<h2>${r.frozen ? `Cycle ${r.cycle} · Calibration frozen` : `Cycle ${r.cycle} · ${stages[r.cycle]}`}</h2>` +
        `<p>${r.frozen ? `Eyes ${cutoff(r.frozen.eyes)} · Ears ${cutoff(r.frozen.ears)}. Load Cycle ${r.cycle} observations for evaluation only.` : 'Start by opening a Raspberry Pi capture folder (5-check blind review) or importing a legacy Hermes JSON batch.'}</p>` +
        `<div class="blankActions"><button type="button" class="primary" data-blank-action="openPi">Open Pi bundle</button><button type="button" data-blank-action="importLegacy">Import legacy JSON</button></div>` +
        `<p class="hint">All media and study records stay in this browser. Back up records regularly; no heater commands are ever sent from this site.</p>`;
    }
  }

  $('blank').querySelectorAll('[data-blank-action]').forEach(btn => {
    btn.onclick = () => {
      if (btn.dataset.blankAction === 'openPi') $('openPi').click();
      else if (btn.dataset.blankAction === 'importLegacy') $('load').click();
    };
  });

  $('advance').innerHTML='';
  if (!simulated && r.cycle<4 && hasLoadedBatch) {
    const nextLabel = r.cycle===1 ? 'Freeze and start cycle 2' : `Start cycle ${r.cycle+1}`;
    const promptCopy = r.cycle===1
      ? 'Approve both Eyes and Ears on Cycle 1 to export config and freeze for Cycles 2–4.'
      : `Complete Cycle ${r.cycle} holdout evaluation before starting Cycle ${r.cycle+1}. Thresholds stay frozen.`;
    $('advance').innerHTML=`<p>${promptCopy}</p><button id="next" ${canAdvanceRun(r)?'':'disabled'}>${nextLabel}</button>`;
    $('next').onclick=()=>openAdvance(r);
  }
}

function switchView(isPractice, showHistory=false) {
  if (!isPractice && !loadStudy()) return;
  if(isPractice!==simulated) {sensor='eyes'; $('review').reset();}
  simulated=isPractice; history=showHistory; tell(); render();
}

$('practice').onclick=()=>switchView(true,history);
$('study').onclick=()=>switchView(false,history);
$('desk').onclick=()=>switchView(simulated);
$('history').onclick=()=>switchView(simulated,true);
for(const s of sensors) $(s).onclick=()=>{sensor=s; $('note').value=''; tell(); render();};

$('openPi').onclick=()=>$('piFolder').click();
$('piFolder').onchange=async()=>{
  const fileList = $('piFolder').files;
  if (!fileList || !fileList.length) return;
  try {
    const {batchFile, mediaFiles} = indexBundleFiles(fileList);
    if (!batchFile) throw new Error('Selected folder does not contain batch.json. Choose the output folder from tools/calibration_bundle.py.');
    const rawText = await batchFile.text();
    const batchSha = await digest(rawText);
    const raw = JSON.parse(rawText);
    const targetCycle = simulated ? 0 : study.cycle;

    if (!simulated) {
      if (study.batches.length > 0 && study.mode !== 'pi') {
        throw new Error('This study already contains legacy Hermes v1 batches. Do not mix legacy and Pi bundles in one study.');
      }
      const expectedFrozen = targetCycle >= 2 ? study.pi?.approved?.sha256 : null;
      const parsed = parseBatch(raw, targetCycle, expectedFrozen);
      setPiMediaMap(mediaFiles, `${targetCycle}/${batchSha}`);
      studyPiMemory[targetCycle] = parsed;

      const existingEntry = study.pi?.batches?.[targetCycle];
      if (existingEntry && existingEntry.batchSha === batchSha) {
        // Reattach same bundle without duplicating import event!
        const next = structuredClone(study);
        next.pi.batches[targetCycle].batch = parsed;
        await persistStudy(next);
        tell(`Reattached Pi bundle (${batchSha.slice(0,10)}…) with ${mediaFiles.size} local media files. Saved labels restored.`);
      } else {
        const next = structuredClone(study);
        next.mode = 'pi';
        next.pi = next.pi || emptyPiState();
        next.pi.batches[targetCycle] = {
          batchSha,
          meta: {vision: parsed.vision.length, audio: parsed.audio.length, createdUtc: parsed.createdUtc},
          batch: parsed,
        };
        if (!next.pi.labels[batchSha]) next.pi.labels[batchSha] = {eyes:{}, ears:{}};
        next.events.push({
          type: 'pi-imported',
          cycle: targetCycle,
          time: new Date().toISOString(),
          batchSha,
          visionCount: parsed.vision.length,
          audioCount: parsed.audio.length,
        });
        next.revision++;
        await persistStudy(next);
        tell(`Loaded Cycle ${targetCycle} Pi bundle (${parsed.vision.length} vision, ${parsed.audio.length} audio, ${mediaFiles.size} media files).`);
      }
    } else {
      const parsed = parseBatch(raw, 0);
      setPiMediaMap(mediaFiles, `0/${batchSha}`);
      const prevLabels = practicePi && practicePi.batchSha === batchSha ? practicePi.labels : {eyes:{}, ears:{}};
      practicePi = {batch: parsed, batchSha, labels: prevLabels, settings: practicePi?.settings ?? {}};
      render();
      tell(`Practice Pi bundle loaded (${parsed.vision.length} vision, ${parsed.audio.length} audio, ${mediaFiles.size} media files). Rehearsal only.`);
    }
  } catch (err) {
    report(err instanceof SyntaxError ? new Error('Invalid JSON in batch.json.') : err);
  } finally {
    $('piFolder').value = '';
  }
};

$('load').onclick=async()=>{
  if(!simulated) {
    if (study?.mode === 'pi') {
      tell('This study uses Pi bundles. Use "Open Pi bundle" instead of legacy Hermes JSON.', true);
      return;
    }
    $('file').click();
    return;
  }
  if (practicePi) {
    practicePi = null;
    clearPiPreview();
    guidedPractice = true;
    render();
    tell('Returned to Guided 5-check Practice.');
    return;
  }
  guidedPractice = !guidedPractice;
  clearTutorialMedia();
  render();
  tell(guidedPractice ? 'Switched to Guided 5-check Practice.' : 'Switched to legacy 2-score Practice sandbox.');
};

$('file').onchange=async()=>{
  const file=$('file').files[0], original=run(); $('file').value='';
  if (!file || simulated) return;
  $('load').disabled=true;
  try {
    if(file.size>1048576) throw new Error('File exceeds 1 MiB. Split it into smaller batches.');
    const data=JSON.parse(await file.text());
    if (data?.batchId===exampleID) throw new Error('The example is synthetic. Use real observations for the study.');
    await apply({type:'imported',data},original);
    tell('Legacy batch saved in this browser. Back up your study regularly.');
  } catch(e) {report(e instanceof SyntaxError?new Error('Invalid JSON. Check the Hermes example and try again.'):e);}
  finally { $('load').disabled=false; }
};

$('review').onsubmit=async e=>{
  e.preventDefault();
  if(!e.submitter) return;
  const type=e.submitter.value;
  try {
    await apply({type,sensor,batchId:latest(run()).batchId,reviewer:$('reviewer').value,note:$('note').value});
    tell(`${name(sensor)} ${type}. ${type==='rejected'?'The previous cutoff is unchanged.':''}`);
  } catch(err) { report(err); }
};

function openAdvance(r) {
  $('question').textContent=r.cycle===1?'Freeze calibration for Cycles 2–4?':`Begin Cycle ${r.cycle+1} (${stages[r.cycle+1]})?`;
  $('consequence').textContent=`Eyes ${cutoff(r.config.eyes)} and Ears ${r.config.ears} will stay frozen. You cannot return to Cycle ${r.cycle}. Download a backup first.`;
  $('proceed').textContent=`Start cycle ${r.cycle+1}`;
  $('sign').value=$('reviewer').value;
  $('freeze').onsubmit=async e=>{
    e.preventDefault(); $('confirm').close();
    try {
      if (r.mode === 'pi') {
        const reviewer = $('sign').value.trim();
        if (!reviewer) throw new Error('Enter reviewer name or initials.');
        if (!canAdvanceRun(study)) throw new Error('Complete this cycle first.');
        const next = structuredClone(study);
        if (next.cycle === 1) {
          next.frozen = {...next.config};
        } else {
          const cur = currentPiBatch();
          const ev = evaluate(cur.batch, cur.labels, {}, next.pi.approved.config);
          next.pi.holdouts = (next.pi.holdouts || []).filter(h => h.cycle !== next.cycle);
          next.pi.holdouts.push({
            cycle: next.cycle,
            batchSha: cur.batchSha,
            eyes: ev.eyes.paired,
            boxes: ev.boxes.paired,
            clumping: ev.clumping.paired,
            dispersion: ev.dispersion.paired,
            voice: ev.voice.paired,
            ears: ev.ears.paired,
          });
        }
        next.events.push({
          type: 'advance',
          cycle: next.cycle,
          time: new Date().toISOString(),
          reviewer,
          batchSha: next.pi.batches[next.cycle]?.batchSha ?? null,
          settings: {...next.frozen},
        });
        next.cycle++;
        next.revision++;
        await persistStudy(next);
      } else {
        await apply({type:'advance',reviewer:$('sign').value,batchId:latest(r).batchId},r);
      }
      tell(`Cycle ${study.cycle} (${stages[study.cycle]}) started. Calibration is frozen.`);
    } catch(err) {report(err);}
  };
  $('confirm').showModal();
}

$('cancel').onclick=()=>$('confirm').close();
$('backup').onclick=()=>{
  if (!simulated && localStorage.getItem(key)!==saved) { tell('Reload to back up the latest study.',true); return; }
  if (simulated && !loadStudy()) return;
  const exportedAt=new Date().toISOString();
  download(`thermohuddle-records-${exportedAt.replaceAll(':','-')}.json`,{schema:'thermohuddle.records.v1',exportedAt,study,practice});
  tell('Backup requested. Check your downloads for the file containing study and separate practice records (no media files included).');
};
$('export').onclick=()=>{
  try {
    if (simulated) throw new Error('Practice mode cannot export deployable settings. Switch to Study → Cycle 1.');
    if(!simulated && localStorage.getItem(key)!==saved) throw new Error('Reload to export the latest settings.');
    if (isPiActive()) {
      if (simulated) throw new Error('Practice Pi bundles cannot export deployable config v3.');
      const appRec = study.pi?.approved;
      if (!appRec) throw new Error('Approve Cycle 1 Eyes & Ears first.');
      const verTag = appRec.config?.schema === 'thermohuddle.config.v3' ? 'v3' : 'v2';
      downloadText(`thermohuddle-config-${verTag}-${appRec.sha256.slice(0,12)}.json`, appRec.json);
      tell(`Config ${verTag} download requested (SHA-256 ${appRec.sha256.slice(0,12)}…). Paste into ThermoHuddle app or activate on Pi.`);
      return;
    }
    download(`thermohuddle-${simulated?'SIMULATED':'cycle-'+study.cycle}-config.json`,configuration(run()));
    tell(simulated?'Simulated legacy v1 configuration only. Do not use for the study.':'Legacy v1 configuration downloaded (not deployable to Pi v2/v3 config loader).');
  } catch(e){report(e);}
};
window.addEventListener('storage',event=>{
  if(event.key!==key && event.key!==null) return;
  $('confirm').close(); $('review').reset();
  if(loadStudy()) {render();tell('Study changed in another tab. Review the updated records.');}
  else {simulated=true;render();}
});
$('metrics').ontoggle=()=>{if($('metrics').open) paint();};
loadStudy(); render();

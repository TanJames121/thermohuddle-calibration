import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTutorialBatch,
  getTutorialState,
  renderTutorial,
  resetTutorialState,
} from '../tutorial.js';
import {
  clearPiPreview,
  getSessionReviewer,
  indexBundleFiles,
  renderPiPanel,
  setPiMediaMap,
  setSessionReviewer,
} from '../pi-review.js';
import {approve, digest, pinned} from '../pi.js';

// Minimal DOM harness for offline Node component/handler integration tests (zero runtime deps).
class FakeElement {
  constructor(tag = 'div', attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.attributes = {...attrs};
    this.id = attrs.id || '';
    this.className = attrs.class || '';
    this.dataset = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = v;
      }
    }
    this.value = attrs.value ?? '';
    this.disabled = Object.hasOwn(attrs, 'disabled');
    this.hidden = Object.hasOwn(attrs, 'hidden');
    this.open = Object.hasOwn(attrs, 'open');
    this.style = {};
    this.children = [];
    this.listeners = new Map();
    this.textContent = '';
    this._innerHTML = '';
    this.focused = false;
    this.isConnected = true;
    this.naturalWidth = 600;
    this.naturalHeight = 480;
  }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(html) {
    this._innerHTML = String(html ?? '');
    this.children = parseElements(this._innerHTML);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, event = {}) {
    const ev = {target: this, currentTarget: this, preventDefault() {}, ...event};
    const prop = this[`on${type}`];
    if (typeof prop === 'function') prop.call(this, ev);
    for (const fn of this.listeners.get(type) || []) fn.call(this, ev);
  }
  click() {
    if (this.disabled) return;
    this.dispatch('click');
  }
  focus() { this.focused = true; }
  pause() {}
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, val) { this.attributes[name] = String(val); }
  querySelectorAll(sel) {
    const out = [];
    const match = el => {
      if (sel.startsWith('#')) return el.id === sel.slice(1);
      if (sel.startsWith('.')) return el.className.split(/\s+/).includes(sel.slice(1));
      const attrMatch = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attrMatch) {
        const [, k, v] = attrMatch;
        return v === undefined ? Object.hasOwn(el.attributes, k) : el.attributes[k] === v;
      }
      return el.tagName.toLowerCase() === sel.toLowerCase();
    };
    const walk = list => {
      for (const el of list) {
        if (match(el)) out.push(el);
        if (el.children?.length) walk(el.children);
      }
    };
    walk(this.children);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function parseElements(html) {
  const nodes = [];
  const tagRe = /<(div|section|button|input|textarea|select|details|form|h2|p|code|audio|img|summary)\b([^>]*)>/gi;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    const rawAttrs = m[2];
    const attrs = {};
    const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
    let am;
    while ((am = attrRe.exec(rawAttrs)) !== null) {
      attrs[am[1]] = am[2] !== undefined ? am[2] : '';
    }
    nodes.push(new FakeElement(tag, attrs));
  }
  return nodes;
}

function installFakeDom(rootIds) {
  const roots = new Map(rootIds.map(id => [id, new FakeElement('div', {id})]));
  const sessionMap = new Map();
  const clipboardWrites = [];
  const createdUrls = [];
  const revokedUrls = [];

  const prevDoc = globalThis.document;
  const prevSess = globalThis.sessionStorage;
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevCreate = URL.createObjectURL;
  const prevRevoke = URL.revokeObjectURL;

  globalThis.document = {
    getElementById(id) {
      if (roots.has(id)) return roots.get(id);
      for (const r of roots.values()) {
        const found = r.querySelector(`#${id}`);
        if (found) return found;
      }
      return null;
    },
    createElement(tag) { return new FakeElement(tag); },
  };
  globalThis.sessionStorage = {
    getItem: k => (sessionMap.has(k) ? sessionMap.get(k) : null),
    setItem: (k, v) => sessionMap.set(k, String(v)),
    removeItem: k => sessionMap.delete(k),
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        async writeText(text) { clipboardWrites.push(text); },
      },
    },
  });
  URL.createObjectURL = () => {
    const u = `blob:test-${createdUrls.length + 1}`;
    createdUrls.push(u);
    return u;
  };
  URL.revokeObjectURL = u => { revokedUrls.push(u); };

  return {
    roots,
    clipboardWrites,
    createdUrls,
    revokedUrls,
    restore() {
      globalThis.document = prevDoc;
      globalThis.sessionStorage = prevSess;
      if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
      URL.createObjectURL = prevCreate;
      URL.revokeObjectURL = prevRevoke;
    },
  };
}

test('Guided Practice DOM handlers: preview/resume, 2-step restart, demo toggle, reviewer save', () => {
  const env = installFakeDom(['tutorial']);
  try {
    resetTutorialState();
    setSessionReviewer('');
    let studyClicks = 0, legacyClicks = 0, piClicks = 0;
    const opts = {
      onSwitchToStudy: () => { studyClicks++; },
      onSwitchToLegacy: () => { legacyClicks++; },
      onOpenPi: () => { piClicks++; },
    };
    renderTutorial(opts);
    const host = env.roots.get('tutorial');

    // Preview & Restart disabled at 0 answers
    assert.equal(host.querySelector('#tutSkipResults').disabled, true);
    assert.equal(host.querySelector('#tutUndo').disabled, true);
    assert.equal(host.querySelector('#tutRestart').disabled, true);

    // Save optional reviewer name
    const revInput = host.querySelector('#tutReviewer');
    revInput.value = 'JT';
    host.querySelector('#tutSaveReviewer').click();
    assert.equal(getSessionReviewer(), 'JT');

    // Answer two count questions
    host.querySelector('[data-tut-val="6"]').click();
    host.querySelector('[data-tut-val="6"]').click();
    assert.equal(getTutorialState().answered, 2);
    assert.equal(getTutorialState().index, 2);

    // Partial Preview preserves 2/27 and shows Resume button
    host.querySelector('#tutSkipResults').click();
    assert.equal(getTutorialState().preview, true);
    assert.equal(getTutorialState().index, 2);
    assert.ok(host.querySelector('#tutResume'), 'Resume button should render in partial preview');
    assert.match(host.innerHTML, /Partial preview · 2 of 27 answered/);

    // Frame A interactive Before/After toggle switches without mutating history
    host.querySelector('[data-tut-demo="before"]').click();
    assert.equal(getTutorialState().demoMode, 'before');
    assert.equal(getTutorialState().answered, 2);
    host.querySelector('[data-tut-demo="after"]').click();
    assert.equal(getTutorialState().demoMode, 'after');

    // Resume returns to Step 3
    host.querySelector('#tutResume').click();
    assert.equal(getTutorialState().preview, false);
    assert.equal(getTutorialState().index, 2);
    assert.match(host.innerHTML, /Step 3 of 27/);

    // Two-step restart protection: first click arms, second click resets
    host.querySelector('#tutRestart').click();
    assert.equal(getTutorialState().restartArmed, true);
    assert.equal(getTutorialState().answered, 2);
    host.querySelector('#tutRestart').click();
    assert.equal(getTutorialState().answered, 0);
    assert.equal(getTutorialState().index, 0);

    // Practice options links delegate to callbacks
    host.querySelector('#tutOpenPi').click();
    host.querySelector('#tutLegacyBtn').click();
    assert.equal(piClicks, 1);
    assert.equal(legacyClicks, 1);
    assert.equal(studyClicks, 0);
  } finally {
    resetTutorialState();
    env.restore();
  }
});

test('Pi panel DOM handlers: all 5 check tabs, filter/pager, settings, undo, approve, copy JSON/SHA', async () => {
  const env = installFakeDom(['piPanel']);
  try {
    setSessionReviewer('QA');
    const batch = buildTutorialBatch();
    batch.cycle = 1;
    const batchSha = 'd'.repeat(64);

    // Attach synthetic local media files with valid SHA-256 matching verifyMedia()
    const visionBytes = new Uint8Array([1, 2, 3, 4]);
    const audioBytes = new Uint8Array([5, 6, 7, 8]);
    const visionSha = await digest(visionBytes);
    const audioSha = await digest(audioBytes);
    for (const v of batch.vision) v.mediaSha = visionSha;
    for (const a of batch.audio) a.mediaSha = audioSha;

    const fakeFiles = [
      ...batch.vision.map(v => ({
        name: v.media.split('/').pop(),
        webkitRelativePath: `bundle/${v.media}`,
        async arrayBuffer() { return visionBytes.buffer; },
      })),
      ...batch.audio.map(a => ({
        name: a.media.split('/').pop(),
        webkitRelativePath: `bundle/${a.media}`,
        async arrayBuffer() { return audioBytes.buffer; },
      })),
      {
        name: 'batch.json',
        webkitRelativePath: 'bundle/batch.json',
      },
    ];
    const indexed = indexBundleFiles(fakeFiles);
    assert.ok(indexed.batchFile);
    assert.equal(indexed.mediaFiles.size, batch.vision.length + batch.audio.length);
    setPiMediaMap(indexed.mediaFiles, `1/${batchSha}`);

    const labels = {eyes: {}, ears: {}};
    let settings = {};
    let approvedRecord = null;
    let attachClicks = 0;
    const notes = [];

    const rerender = () => renderPiPanel({
      run: {cycle: 1, frozen: null},
      batch,
      batchSha,
      labels,
      settings,
      frozenConfig: null,
      approvedRecord,
      holdoutHistory: [],
      onSaveLabel: async payload => {
        const bag = payload.sensor === 'eyes' ? labels.eyes : labels.ears;
        bag[payload.key] = {...(bag[payload.key] || {}), ...payload.patch};
        rerender();
      },
      onUndoLabel: async last => {
        const bag = last.sensor === 'eyes' ? labels.eyes : labels.ears;
        if (last.prevValue == null) delete bag[last.key];
        else bag[last.key] = last.prevValue;
        rerender();
      },
      onUpdateSettings: s => { settings = s; rerender(); },
      onApprove: async rec => { approvedRecord = rec; rerender(); },
      onReject: async () => { notes.push('rejected'); },
      onAttachFolder: () => { attachClicks++; },
      notify: msg => { notes.push(msg); },
    });

    rerender();
    await new Promise(r => setTimeout(r, 15));
    const root = env.roots.get('piPanel');

    // Check 1: Count tap + Undo + Uncountable
    root.querySelector('[data-count="6"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(labels.eyes.v1.manualCount, 6);
    root.querySelector('#piUndoBtn').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(labels.eyes.v1, undefined);

    // Re-tap count on v1 and navigate with Next/Prev
    root.querySelector('[data-count="6"]').click();
    await new Promise(r => setTimeout(r, 15));
    root.querySelector('#piPrev').click();
    await new Promise(r => setTimeout(r, 15));
    root.querySelector('#piNext').click();
    await new Promise(r => setTimeout(r, 15));

    // Check 2: Clumping & Dispersion
    root.querySelector('[data-check="spatial"]').click();
    await new Promise(r => setTimeout(r, 15));
    root.querySelector('[data-clump="yes"]').click();
    await new Promise(r => setTimeout(r, 15));
    root.querySelector('[data-disp="no"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(labels.eyes.v1.clumped, true);
    assert.equal(labels.eyes.v1.dispersed, false);

    // Check 3: Chick Box
    root.querySelector('[data-check="boxes"]').click();
    await new Promise(r => setTimeout(r, 15));
    root.querySelector('[data-box="no"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(Object.values(labels.eyes.v1.boxes || {}).includes(false), true);

    // Check 4: Chick Sound
    root.querySelector('[data-check="voice"]').click();
    await new Promise(r => setTimeout(r, 15));
    root.querySelector('[data-voice="no"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(labels.ears.a1.chickVoice, false);

    // Check 5: Distress (label calm + distressed so Cycle 1 approval is valid)
    root.querySelector('[data-check="distress"]').click();
    await new Promise(r => setTimeout(r, 15));
    root.querySelector('[data-distress="no"]').click();
    await new Promise(r => setTimeout(r, 15));
    // Jump to last clip (a6) for distressed
    for (let i = 0; i < 4; i++) {
      root.querySelector('#piNext').click();
      await new Promise(r => setTimeout(r, 10));
    }
    root.querySelector('[data-distress="yes"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(labels.ears.a1.distress, false);
    assert.equal(labels.ears.a6.distress, true);

    // Filter + Reattach + Settings apply
    const filterEl = root.querySelector('#piFilter');
    filterEl.value = 'all';
    filterEl.dispatch('change');
    await new Promise(r => setTimeout(r, 10));
    root.querySelector('#piReattach').click();
    assert.equal(attachClicks, 1);
    root.querySelector('#piApplySettings').click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(settings.voteK, 3);

    // Approve Cycle 1 config v3 & verify Copy JSON / Copy SHA
    const approved = await approve(batch, labels, settings, 'QA', batchSha);
    approvedRecord = {...approved, batchSha};
    rerender();
    await new Promise(r => setTimeout(r, 10));
    root.querySelector('#piCopyJson').click();
    root.querySelector('#piCopySha').click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(env.clipboardWrites.length, 2);
    assert.equal(env.clipboardWrites[0], approved.json);
    assert.equal(env.clipboardWrites[1], approved.sha256);
    assert.equal(await digest(approved.json), approved.sha256);
    assert.equal(approved.config.models.eyes_sha256, pinned.eyes);
    assert.equal(approved.config.models.ears_sha256, pinned.ears);
  } finally {
    clearPiPreview();
    env.restore();
  }
});

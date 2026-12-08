/* Stride Coach — UI, storage, sync. Depends on engine.js (window.FE). */
{
'use strict';
const FE = window.FE, D = FE.D;
const KEY = 'stride.v1';
const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const now = () => new Date().toISOString();
const today = () => window.__STRIDE_TODAY || D.today();
const uid8 = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------------- storage ---------------- */
function loadLocal() { try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
let S = loadLocal();
let storageOK = true;
if (!S || !S.sessions) S = FE.seedState();
migrate();
function migrate() {
  S.days = S.days || {}; S.todayMode = S.todayMode || {}; S.checks = S.checks || {}; S.exclusions = S.exclusions || []; S.stageOverrides = S.stageOverrides || [];
  S.coach = S.coach || []; S.settings = Object.assign({ homeEquip: ['band', 'bench', 'step'], runModality: 'treadmill' }, S.settings || {});
  S.stageOverrides = S.stageOverrides.filter(o => o && typeof o.date === 'string').map(o => ({ date: o.date, stage: Math.max(1, Math.min(9, Math.round(+o.stage) || 1)) }));
  S.pattern = S.pattern || clone(FE.DEFAULT_PATTERN); S.coreAt = S.coreAt || S.updatedAt || now();
}
let lastCore = coreJSON();
function coreJSON() { const c = Object.assign({}, S); delete c.sessions; delete c.coreAt; delete c.updatedAt; return JSON.stringify(c); }
function save() {
  const cj = coreJSON();
  if (cj !== lastCore) { S.coreAt = now(); lastCore = cj; }
  S.updatedAt = now();
  try { localStorage.setItem(KEY, JSON.stringify(S)); storageOK = true; } catch (e) { storageOK = false; }
  queueCloud();
  setSync();
}
function touch(s) { s.updatedAt = now(); }

/* ---------------- cloud sync (Claude artifact db, private per user) ---------------- */
let cloud = null, cuid = null, syncMsg = '', pushed = {}, pushTimer = null, chain = Promise.resolve();
function setSync() { const el = $('#sync'); if (el) el.textContent = !storageOK ? 'Not saving!' : cloud ? (syncMsg || 'Synced') : 'Saved on device'; }
function monthDocs() {
  const out = {};
  for (const s of Object.values(S.sessions)) { const k = 'sess-' + s.date.slice(0, 7); (out[k] = out[k] || {})[s.id] = s; }
  return out;
}
function queueCloud() { if (!cloud) return; clearTimeout(pushTimer); pushTimer = setTimeout(pushCloud, 1200); }
function pushCloud() {
  if (!cloud) return;
  const docs = Object.assign({ core: null }, monthDocs());
  for (const [k, v] of Object.entries(docs)) {
    const body = k === 'core' ? Object.assign(JSON.parse(lastCore), { coreAt: S.coreAt }) : { items: v };
    const js = JSON.stringify(body);
    if (pushed[k] === js) continue;
    chain = chain.then(() => cloud.doc('data/users/' + cuid + '/' + k).set(JSON.parse(js)).then(() => { pushed[k] = js; syncMsg = 'Synced'; setSync(); }))
      .catch(e => { syncMsg = e && e.code === 'quota_exceeded' ? 'Cloud full' : 'Sync paused'; setSync(); });
  }
}
async function initCloud() {
  try {
    if (!window.claude || !window.claude.use) return;
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    if (!db || !user) return;
    cuid = await user.id(); if (!cuid) return;
    cloud = db; syncMsg = 'Syncing…'; setSync();
    const snap = await Promise.race([db.collection('data/users/' + cuid).get(), new Promise((_, r) => setTimeout(() => r({ code: 'timeout' }), 10000))]);
    let changed = false;
    for (const d of snap.docs) {
      const body = d.data(); if (!body) continue;
      if (d.id === 'core') {
        if (body.coreAt && body.coreAt > S.coreAt) { const keep = { sessions: S.sessions }; const b = clone(body); S = Object.assign({}, b, keep); migrate(); lastCore = coreJSON(); changed = true; }
        pushed.core = JSON.stringify(body);
      } else if (d.id.startsWith('sess-')) {
        for (const [id, s] of Object.entries(body.items || {})) {
          const mine = S.sessions[id];
          if (!mine || (s.updatedAt || '') > (mine.updatedAt || '')) { S.sessions[id] = clone(s); changed = true; }
        }
        pushed[d.id] = JSON.stringify(body);
      }
    }
    syncMsg = 'Synced';
    if (changed) { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} render(); }
    pushCloud(); setSync();
  } catch (e) { syncMsg = 'Offline — saved on device'; setSync(); }
}

/* ---------------- helpers ---------------- */
let view = 'today', ui = { sheet: null, msg: null };
const TYPE_NAME = { run: 'Run/walk', strength: 'Strength', cardio: 'Easy cardio', mobility: 'Mobility', rest: 'Rest', combo: 'Run + strength', done: 'Done', past: '' };
const STATUS = { work: 'Work', call: 'On call', postcall: 'Post-call', off: 'Day off', travel: 'Travel' };
const LOCS = { gym: 'Gym', home: 'Home', outdoor: 'Outdoors', hospital: 'Hospital' };
const FLAGS = ['sharp groin pain', 'catching/locking', 'limping'];
const fmtT = ms => { ms = Math.max(0, Math.round(ms / 1000)); const m = Math.floor(ms / 60), s = ms % 60; return m + ':' + String(s).padStart(2, '0'); };
function toast(t) { const el = document.createElement('div'); el.className = 'toast'; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 2200); }
function active() { return S.activeId && S.sessions[S.activeId] && S.sessions[S.activeId].status === 'active' ? S.sessions[S.activeId] : null; }
function cleanTodayModes() { const t = today(); for (const k of Object.keys(S.todayMode)) if (k < D.add(t, -14)) delete S.todayMode[k]; }

function ctxFor(date) {
  const info = FE.dayInfo(S, date), tm = S.todayMode[date] || {}, hipG = FE.hipStatus(S, date);
  let hip = hipG.level; if (tm.hip && hip === 'green') hip = 'amber';
  return { date, location: info.location, minutes: info.minutes || 0, energy: tm.energy || (info.status === 'postcall' ? 'low' : 'normal'), hip, extra: !!tm.extra, cardioOverride: tm.cardioOverride, forceRun: tm.forceRun, fiveK: tm.fiveK, legs: !!tm.legs, info, tm, hipG };
}
function plannedType(date) {
  // intent of the day ignoring a "limited time" choice, so limited time compresses rather than replaces the session
  const tm = S.todayMode[date];
  let saved = null;
  if (tm && tm.minutes != null) { saved = tm.minutes; delete tm.minutes; }
  const two = FE.planTwoWeeks(S, today());
  if (saved != null) tm.minutes = saved;
  const p = two.plan[date];
  return p ? p.type : 'rest';
}
function workoutFor(date) {
  const c = ctxFor(date);
  let type = c.tm.sessionType || (c.tm.rest ? 'rest' : plannedType(date));
  if (type === 'done' || type === 'past') type = c.tm.sessionType || 'rest';
  const minutes = c.minutes >= 10 ? c.minutes : 30;
  if (c.minutes < 10 && !c.tm.sessionType && !c.tm.minutes) type = 'rest';
  return FE.generate(S, type, Object.assign({}, c, { minutes }));
}
function doneOn(date) { return FE.completed(S).filter(s => s.date === date); }

/* ---------------- rendering ---------------- */
function render() {
  const h = location.hash.slice(1);
  view = ['today', 'schedule', 'workout', 'progress', 'coach'].includes(h) ? h : 'today';
  for (const a of document.querySelectorAll('nav.tabs a')) a.setAttribute('aria-current', a.dataset.v === view ? 'page' : 'false');
  $('#wtab').className = active() ? 'live' : '';
  $('#ttl').textContent = { today: 'Today', schedule: 'Schedule', workout: ui.editId ? 'Edit workout' : 'Workout', progress: 'Progress', coach: 'Coach' }[view];
  const fn = { today: vToday, schedule: vSchedule, workout: vWorkout, progress: vProgress, coach: vCoach }[view];
  try { $('#main').innerHTML = fn(); } catch (e) { console.error(e); $('#main').innerHTML = '<div class="card"><h3>Something went wrong</h3><p class="small muted">' + esc(e.message) + '</p></div>'; }
  renderSheet(); renderRest(); setSync();
  if (view === 'coach') { const l = $('#coachEnd'); if (l) l.scrollIntoView({ block: 'end' }); }
}
const pressed = b => 'aria-pressed="' + (!!b) + '"';
function scale(name, val, hip) { let h = '<div class="scale' + (hip ? ' hip' : '') + '">'; for (let i = 0; i <= 10; i++) h += '<button data-act="scale" data-k="' + name + '" data-v="' + i + '" ' + pressed(val === i) + '>' + i + '</button>'; return h + '</div>'; }

function itemLine(it) {
  if (it.kind === 'ex') {
    const dose = it.targetSets + ' × ' + (it.secs ? it.secs + ' s' : it.reps) + (it.side ? ' /side' : '');
    return '<li><div><div class="row"><span class="nm sp">' + esc(it.name) + '</span><span class="dose">' + dose + '</span></div>' +
      '<div class="small muted">' + esc(it.load) + ' · rest ' + it.rest + ' s</div>' +
      '<details class="more"><summary>How to</summary><p class="small">' + esc(it.cue) + '</p>' + (it.hipNote ? '<p class="hipn">Hip: ' + esc(it.hipNote) + '</p>' : '') +
      '<a class="small" href="' + esc(it.demo) + '" target="_blank" rel="noopener">Watch demonstrations ↗</a></details></div></li>';
  }
  if (it.kind === 'intervals' && it.mode === 'free') return '<li><div><div class="row"><span class="nm sp">' + esc(it.name) + '</span><span class="dose">' + (it.totalMin || '–') + ' min</span></div></div></li>';
  if (it.kind === 'intervals') {
    return '<li><div><div class="row"><span class="nm sp">' + esc(it.name) + '</span><span class="dose">' + it.totalMin + ' min</span></div>' +
      '<div class="small">' + it.warmupMin + ' min brisk walk → <b>' + esc(it.label) + (it.shortened ? ' (shortened to ' + (it.mode === 'intervals' ? it.reps + ' reps' : it.jogMin + ' min') + ')' : '') + '</b> → ' + it.cooldownMin + ' min walk</div>' +
      '<div class="small muted">' + esc(it.speed) + '</div></div></li>';
  }
  if (it.kind === 'cardio') return '<li><div><div class="row"><span class="nm sp">' + esc(it.name) + '</span><span class="dose">' + it.minutes + ' min</span></div><div class="small muted">' + esc(it.intensity) + '</div>' + (it.note ? '<div class="small hipn">' + esc(it.note) + '</div>' : '') + '</div></li>';
  if (it.kind === 'mob') return '<li><div><div class="row"><span class="nm sp">' + esc(it.name) + '</span><span class="dose">' + (it.secs ? it.secs + ' s' : it.reps + ' reps') + (it.side ? ' /side' : '') + '</span></div><details class="more"><summary>How to</summary><p class="small">' + esc(it.cue) + '</p>' + (it.hipNote ? '<p class="hipn">' + esc(it.hipNote) + '</p>' : '') + '</details></div></li>';
  return '';
}
function hipPill(h) { const c = h.level === 'green' ? 'g' : h.level === 'amber' ? 'a' : 'r'; return '<span class="pill ' + c + '"><span class="dot"></span>Hip ' + (h.level === 'green' ? 'OK' : h.level === 'amber' ? 'caution' : 'protect') + '</span>'; }

function vToday() {
  const t = today(), c = ctxFor(t), tm = c.tm, info = c.info;
  const wk = FE.programWeek(t), days = D.diff(t, FE.PROGRAM.race), ev = FE.evalStage(S, t);
  const act = active();
  let h = '<p class="eyebrow">' + D.label(t, { weekday: 'long', month: 'long' }) + ' · Week ' + wk + ' of 9 · ' + (days >= 0 ? days + ' days to 5K' : '5K date passed') + '</p>';
  // hip banner
  if (c.hipG.level !== 'green') h += '<div class="note ' + (c.hipG.level === 'red' ? 'bad' : 'warn') + '"><b>' + (c.hipG.level === 'red' ? 'Hip protect mode' : 'Hip caution') + ':</b> ' + esc(c.hipG.why) + '. ' + esc(FE.HIP_COPY[c.hipG.level]) + (c.hipG.assess ? ' <b>Recurring red-flag symptoms or high pain: stop provocative exercise and arrange an orthopedic/sports-medicine assessment.</b>' : '') + '</div>';
  // morning check
  const yest = D.add(t, -1);
  const needCheck = !S.checks[t] && FE.completed(S).some(s => s.date === yest || s.date === D.add(t, -2));
  if (needCheck) h += morningCard(t);
  if (act) h += '<div class="card lane"><h3>Workout in progress</h3><p class="small muted">' + esc(act.title) + ' · started ' + new Date(act.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</p><a class="btn pri" style="display:grid;place-items:center;text-decoration:none" href="#workout">Resume</a></div>';
  const done = doneOn(t);
  if (done.length && !tm.sessionType) {
    h += '<div class="card lane"><p class="eyebrow">Done today</p><h2>' + esc(done.map(s => s.title).join(' + ')) + '</h2><p class="small muted">' + done.map(s => (s.rpe != null ? 'effort ' + s.rpe + '/10' : 'effort not logged') + (s.hip && s.hip.after != null ? ' · hip after ' + s.hip.after + '/10' : '')).join(' · ') + '</p>' +
      '<div class="acts"><button class="btn sm ghost" data-act="edit" data-id="' + esc(done[0].id) + '">Edit details</button><button class="btn sm ghost" data-act="type" data-v="mobility">Optional mobility</button></div></div>';
    const tom = D.add(t, 1), tw = workoutFor(tom);
    h += '<div class="card" data-act="preview" data-d="' + tom + '" style="cursor:pointer"><p class="eyebrow">Tomorrow · ' + D.label(tom) + ' · ' + esc(STATUS[ctxFor(tom).info.status] || '') + '</p><h3>' + esc(tw.title) + ' · ~' + tw.est + ' min</h3><p class="small muted">' + esc(tw.items.filter(i => !i.warm).map(i => i.name).slice(0, 6).join(' · ') || 'Recovery') + '</p><span class="small" style="color:var(--acc2)">See workout &amp; alternatives ›</span></div>';
    return h + comingUp(t) + stopRules();
  }
  h += planCard(t, true);
  h += comingUp(t);
  if (!S.patternSet) h += '<div class="note">Your weekly schedule is a default (weekdays 45 min after work, weekends 60 min). <a href="#schedule">Set your real schedule</a> — calls, post-call days and travel change the plan automatically.</div>';
  return h + stopRules();
}
function comingUp(t) {
  let h = '';
  const two = FE.planTwoWeeks(S, t);
  h += '<div class="card"><div class="row"><h3 class="sp">Coming up</h3><a class="small" href="#schedule">Edit schedule</a></div>';
  for (let i = 1; i <= 6; i++) { const d = D.add(t, i), p = two.plan[d]; if (!p) continue; const ty = (S.todayMode[d] || {}).sessionType || p.type; h += '<button class="day" data-act="preview" data-d="' + d + '"><span class="d">' + D.label(d, { month: undefined, day: undefined }) + '<small>' + D.label(d, { weekday: undefined }) + '</small></span><span><span class="ses ' + ty + '">' + esc(TYPE_NAME[ty]) + '</span>' + ((S.todayMode[d] || {}).sessionType ? ' <span class="tag">your pick</span>' : '') + '</span><span class="tag ' + p.info.status + '">' + esc(STATUS[p.info.status]) + '</span></button>'; }
  h += '<p class="small muted" style="margin:8px 0 0">Tap a day to see the full workout and choose an alternative.</p>';
  h += '</div>';
  return h;
}
function planCard(d, isToday) {
  const c = ctxFor(d), tm = c.tm, info = c.info, w = workoutFor(d);
  const A = ' data-d="' + d + '"';
  let h = '<div class="card lane"><div class="row"><p class="eyebrow sp">' + (isToday ? '' : esc(D.label(d, { weekday: 'long', month: 'long' })) + ' · ') + esc(STATUS[info.status] || '') + (info.auto ? ' (after call)' : '') + ' · ' + esc(LOCS[c.location] || c.location) + '</p>' + hipPill(c.hipG) + '</div>' +
    '<h2>' + esc(w.title) + '</h2><p class="muted" style="margin:0">~' + w.est + ' min' + (w.type === 'run' ? ' · ' + esc(FE.STAGES[w.stage - 1].label) : '') + (tm.sessionType ? ' · your pick' : '') + '</p>';
  if (w.type !== 'run' && !tm.sessionType && c.location !== 'hospital' && c.hip === 'green' && (info.status === 'postcall' || tm.energy === 'low') && ['cardio', 'mobility', 'rest'].includes(w.type)) {
    const rw = FE.generate(S, 'run', Object.assign({}, c, { minutes: c.minutes >= 10 ? c.minutes : 30, forceRun: true }));
    if (rw.type === 'run') h += '<button class="opt" style="margin-top:10px" data-act="type"' + A + ' data-v="run"><span class="sp"><b>Feeling OK? Run instead · ~' + rw.est + ' min</b><small>' + esc(FE.STAGES[rw.stage - 1].label) + ' · easy, conversational — moves your 5K stage forward</small></span>›</button>';
  }
  if (c.location === 'hospital') h += '<p class="note">On call — in the hospital: bodyweight only, no cardio. Change the day in Schedule if your plans change.</p>';
  else h += '<div class="lbl">Where</div><div class="seg">' + ['gym', 'home', 'outdoor'].map(l => '<button data-act="tm"' + A + ' data-k="location" data-v="' + l + '" ' + pressed(c.location === l) + '>' + LOCS[l] + '</button>').join('') + '</div>';
  h += '<div class="lbl">Time available</div><div class="seg">' + [10, 20, 30, 45, 60].map(m => '<button data-act="tm"' + A + ' data-k="minutes" data-v="' + m + '" ' + pressed(c.minutes === m) + '>' + m + '</button>').join('') + '</div>';
  h += '<div class="lbl">' + (isToday ? 'How are you today?' : 'Expecting') + '</div><div class="chips"><button class="chip warn" data-act="tmt"' + A + ' data-k="energy" ' + pressed(tm.energy === 'low') + '>Low energy / post-call</button><button class="chip warn" data-act="tmt"' + A + ' data-k="hip" ' + pressed(tm.hip) + '>Hip discomfort</button><button class="chip warn" data-act="tmt"' + A + ' data-k="legs" ' + pressed(tm.legs) + '>Legs tired</button><button class="chip" data-act="tmt"' + A + ' data-k="rest" ' + pressed(tm.rest) + '>Rest day</button>' + (isToday ? '<button class="chip" data-act="tmt"' + A + ' data-k="extra" ' + pressed(tm.extra) + '>Feeling good</button>' : '') + '</div>';
  if (w.notes.length) h += w.notes.map(n => '<p class="note">' + esc(n) + '</p>').join('');
  if (w.items.length) {
    h += '<ol class="ex">' + w.items.map(itemLine).join('') + '</ol>';
    if (isToday) h += '<button class="btn pri" data-act="start" style="margin-top:12px">Start workout</button>';
  } else h += '<p class="small muted" style="margin-top:12px">Optional: 10–20 min easy walk and the mobility routine.</p>';
  h += '<div class="lbl">Alternatives for ' + (isToday ? 'today' : D.label(d)) + '</div>' + altList(d, w);
  if (Object.keys(tm).length) h += '<button class="btn sm ghost" style="margin-top:10px" data-act="tmReset"' + A + '>Back to the original plan</button>';
  return h + '</div>';
}
function altList(d, cur) {
  const c = ctxFor(d), seen = new Set([cur.title]);
  let h = '';
  const types = ['run', 'strength', 'cardio', 'mobility', 'rest'];
  if (FE.fiveKWindow(d) && FE.evalStage(S, d).stage < 9) types.unshift('fivek');
  for (const ty of types) {
    const w = FE.generate(S, ty === 'fivek' ? 'run' : ty, Object.assign({}, c, { minutes: c.minutes >= 10 ? c.minutes : 30, forceRun: ty === 'run' || ty === 'fivek', fiveK: ty === 'fivek' }));
    if (seen.has(w.title)) continue; seen.add(w.title);
    const why = (ty === 'run' || ty === 'fivek') && w.type !== 'run' ? 'Run not advisable today (hip or call) — this is the safe version. ' : ty === 'fivek' ? 'Your 5K at your current stage: planned jogging, the rest brisk walking. ' : ty === 'run' && c.energy === 'low' ? 'Your call on a post-call / low-energy day: easy, conversational. ' : ty === 'run' ? 'Moves your 5K stage forward. ' : ty === 'cardio' ? 'Aerobic base; doesn\'t count as a run. ' : ty === 'rest' ? 'Full recovery. ' : '';
    h += '<button class="opt" data-act="type" data-d="' + d + '" data-v="' + ty + '"><span class="sp"><b>' + esc(w.title) + (w.est ? ' · ~' + w.est + ' min' : '') + '</b><small>' + esc(why + (w.items.filter(i => !i.warm).map(i => i.name).slice(0, 4).join(' · ') || 'No workout')) + '</small></span>›</button>';
  }
  return h + '<p class="small muted">Picking an alternative re-balances the rest of the week, so runs and strength stay spaced out.</p>';
}
function stopRules() {
  return '<details class="card more"><summary style="color:var(--mut)">Stop rules &amp; hip precautions</summary><p class="small"><b>Stop and seek care</b> for chest pain or pressure, unusual breathlessness, dizziness, or palpitations.</p><p class="small"><b>Hip:</b> keep pain ≤2/10 during exercise and back to baseline by next morning. Stop the movement for sharp groin pain, catching/locking, or limping; recurring or persistent symptoms warrant orthopedic/sports-medicine assessment. No pain during exercise does not by itself mean progression is appropriate — the next-morning check decides.</p><p class="small"><b>Avoid / modify:</b></p><ul class="small">' + FE.AVOID.map(a => '<li>' + esc(a) + '</li>').join('') + '</ul></details>';
}
function morningCard(t) {
  const m = ui.morning || (ui.morning = { pain: null, flags: [] });
  return '<div class="card lane"><h3>Morning hip check</h3><p class="small muted">How does the hip feel this morning (0 = none, 10 = worst)? Together with your other logs, this guides progression.</p>' + scale('morning', m.pain, true) +
    '<div class="chips" style="margin-top:8px">' + FLAGS.map(f => '<button class="chip bad" data-act="mflag" data-v="' + f + '" ' + pressed(m.flags.includes(f)) + '>' + f[0].toUpperCase() + f.slice(1) + '</button>').join('') + '</div>' +
    '<button class="btn pri" data-act="saveMorning" style="margin-top:10px" ' + (m.pain == null ? 'disabled style="margin-top:10px;opacity:.5"' : '') + '>Save check</button></div>';
}

/* schedule */
function vSchedule() {
  const t = today(), two = FE.planTwoWeeks(S, t);
  let h = '<p class="eyebrow">Tap a day to see its workout, pick an alternative, or change work, call, travel, time and place. The plan rebalances instantly — missed sessions are never stacked.</p>';
  const wk = (w, title) => {
    let s = '<div class="card"><div class="row"><h3 class="sp">' + title + '</h3><span class="small muted">runs ' + Math.min(w.total.run || 0, 9) + '/' + w.targets.run + ' · strength ' + (w.total.strength || 0) + '/' + w.targets.strength + '</span></div>';
    for (let i = 0; i < 7; i++) {
      const d = D.add(w.monday, i), p = w.plan[d], info = p.info;
      if (d < t) {
        const dn = doneOn(d);
        s += '<button class="day" data-act="day" data-d="' + d + '"><span class="d muted">' + D.label(d, { month: undefined, day: undefined }) + '<small>' + D.label(d, { weekday: undefined }) + '</small></span><span class="small muted">' + (dn.length ? '✓ ' + esc(dn.map(x => x.title).join(', ')) : '—') + '</span><span></span></button>';
        continue;
      }
      const type = d === t && (S.todayMode[d] || {}).sessionType ? S.todayMode[d].sessionType : p.type;
      s += '<button class="day' + (d === t ? ' today' : '') + '" data-act="preview" data-d="' + d + '"><span class="d">' + D.label(d, { month: undefined, day: undefined }) + '<small>' + D.label(d, { weekday: undefined }) + '</small></span>' +
        '<span><span class="ses ' + type + '">' + (type === 'done' ? '✓ ' + esc(doneOn(d).map(x => x.title).join(', ')) : esc(TYPE_NAME[type])) + '</span><br><span class="small muted">' + info.minutes + ' min · ' + esc(LOCS[info.location] || info.location) + '</span></span>' +
        '<span class="tag ' + info.status + '">' + esc(STATUS[info.status]) + '</span></button>';
    }
    if (w.dropped.length && w.monday <= t) s += '<p class="note">Not enough suitable days left this week for every ' + w.dropped.join(' and ') + ' session. That\'s fine — nothing is carried over or crammed.</p>';
    return s + '</div>';
  };
  h += wk(two.w1, 'This week') + wk(two.w2, 'Next week');
  h += '<div class="card"><h3>Default week</h3><p class="small muted">Used whenever a day has no specific entry. A call automatically makes the next day post-call.</p>';
  for (let i = 1; i <= 7; i++) { const dw = i % 7, p = S.pattern[dw]; h += '<button class="day" data-act="pat" data-d="' + dw + '"><span class="d">' + ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dw] + '</span><span class="small">' + p.minutes + ' min · ' + esc(LOCS[p.location]) + '</span><span class="tag ' + p.status + '">' + esc(STATUS[p.status]) + '</span></button>'; }
  return h + '</div>';
}

/* workout */
function vWorkout() {
  const s = ui.editId ? S.sessions[ui.editId] : active();
  if (!s) {
    return '<div class="empty"><h3 style="color:var(--ink)">No workout in progress</h3><p>Start today\'s session from Today, or log something you already did.</p></div>' +
      '<a class="btn pri" style="display:grid;place-items:center;text-decoration:none" href="#today">Go to Today</a>' +
      '<button class="btn ghost" style="width:100%;margin-top:10px" data-act="logPast">Log a past or extra workout</button>';
  }
  const editing = !!ui.editId;
  let h = '';
  if (editing) {
    h += '<div class="card"><div class="grid2"><label class="field"><span class="small muted">Date</span><input type="date" data-ch="sdate" value="' + esc(s.date) + '"></label><label class="field"><span class="small muted">Title</span><input data-ch="stitle" value="' + esc(s.title) + '"></label></div>' +
      '<div class="grid2" style="margin-top:10px"><label class="field"><span class="small muted">Duration (min)</span><input inputmode="numeric" data-ch="sdur" value="' + esc(s.durationMin == null ? '' : s.durationMin) + '"></label><label class="field"><span class="small muted">Effort 0–10</span><input inputmode="numeric" data-ch="srpe" value="' + esc(s.rpe == null ? '' : s.rpe) + '"></label></div>' +
      (s.notes ? '<p class="note">' + esc(s.notes) + '</p>' : '') + '</div>';
  } else {
    const el = s.elapsedMs + (s.paused ? 0 : Date.now() - s.resumedAt);
    h += '<div class="card lane"><div class="row"><div class="sp"><p class="eyebrow">' + esc(s.title) + '</p><div class="big" id="elapsed">' + fmtT(el) + '</div></div><button class="btn sm" data-act="pause">' + (s.paused ? 'Resume' : 'Pause') + '</button></div>' +
      '<div class="lbl">Hip right now (before)</div>' + scale('hipBefore', s.hip.before, true) +
      '<button class="btn ghost" style="width:100%;margin-top:12px" data-act="quickAll">✓ Did it all as planned — finish</button><p class="small muted" style="margin:6px 0 0">One tap marks every set and interval done; then rate effort and hip. Change anything first if it differed.</p></div>';
  }
  if ((s.hip.before != null && s.hip.before >= 6) || (s.hip.during != null && s.hip.during >= 6)) h += '<p class="note bad"><b>Stop running and loaded lower-body work now.</b> Hip pain ≥6/10 is outside symptom-guided training. Finish with upper body/core only, or end the session. If this persists or recurs, arrange an orthopedic/sports-medicine assessment.</p>';
  else if ((s.hip.before != null && s.hip.before >= 3) || (s.hip.during != null && s.hip.during >= 3)) h += '<p class="note warn">Hip above 2/10: skip or replace anything that pinches (Replace offers hip-friendly options) and keep running easy or swap it for the bike/elliptical.</p>';
  s.items.forEach((it, i) => { h += itemCard(s, it, i, editing); });
  h += '<button class="btn ghost" style="width:100%" data-act="addEx">+ Add exercise</button>';
  h += '<div class="card"><div class="lbl" style="margin-top:0">Hip during exercise (worst)</div>' + scale('hipDuring', s.hip.during, true) + (editing ? '<div class="lbl">Hip after</div>' + scale('hipAfter', s.hip.after, true) + '<div class="lbl">Hip before</div>' + scale('hipBefore', s.hip.before, true) : '') + '</div>';
  h += editing ? '<button class="btn pri" data-act="doneEdit">Save changes</button><button class="btn ghost danger" style="width:100%;margin-top:10px" data-act="delSession">Delete this workout</button>'
    : '<button class="btn pri" data-act="finish">Finish workout</button><button class="btn ghost danger" style="width:100%;margin-top:10px" data-act="discard">Discard</button>';
  return h;
}
function stepper(i, j, k, val, unit, step) {
  return '<div class="stp"><button data-act="step" data-i="' + i + '" data-j="' + j + '" data-k="' + k + '" data-d="-' + step + '" aria-label="decrease">−</button><div><input inputmode="decimal" data-ch="set" data-i="' + i + '" data-j="' + j + '" data-k="' + k + '" value="' + esc(val == null ? '' : val) + '" placeholder="–"><small>' + unit + '</small></div><button data-act="step" data-i="' + i + '" data-j="' + j + '" data-k="' + k + '" data-d="' + step + '" aria-label="increase">+</button></div>';
}
function itemCard(s, it, i, editing) {
  const isDone = it.skipped || (it.kind === 'ex' ? it.sets.every(x => x.done) : it.done);
  let h = '<div class="card it' + (isDone ? ' doneit' : '') + '">';
  h += '<h3><span class="sp">' + esc(it.name) + '</span>' + (it.skipped ? '<span class="tag">skipped</span>' : '') + (it.replacedFrom ? '<span class="tag">swap</span>' : '') + '</h3>';
  if (it.kind === 'ex') {
    h += '<p class="small muted" style="margin:0">' + it.targetSets + ' × ' + (it.secs ? it.secs + ' s' : it.reps) + (it.side ? ' /side' : '') + ' · ' + esc(it.load || '') + '</p>';
    if (it.hipNote) h += '<p class="hipn" style="margin:4px 0 0">' + esc(it.hipNote) + '</p>';
    if (!it.skipped) it.sets.forEach((st, j) => {
      h += '<div class="set"><span class="n">' + (j + 1) + '</span>' + (it.secs ? stepper(i, j, 'secs', st.secs, 'sec', 5) : stepper(i, j, 'reps', st.reps, 'reps', 1)) + stepper(i, j, 'weight', st.weight, 'lb', 5) +
        '<button class="chk" data-act="setDone" data-i="' + i + '" data-j="' + j + '" ' + pressed(st.done) + ' aria-label="set done">✓</button></div>';
    });
    h += '<div class="acts">' + (!it.skipped && !it.sets.every(x => x.done) ? '<button class="btn sm" data-act="allSets" data-i="' + i + '">✓ All sets</button>' : '') + (!it.skipped ? '<button class="btn sm" data-act="addSet" data-i="' + i + '">+ Set</button>' : '') + '<button class="btn sm" data-act="replace" data-i="' + i + '">Replace</button><button class="btn sm" data-act="skip" data-i="' + i + '">' + (it.skipped ? 'Unskip' : 'Skip') + '</button>' +
      '<a class="btn sm" style="display:grid;place-items:center;text-decoration:none;color:inherit" href="' + esc(it.demo || '#') + '" target="_blank" rel="noopener">Demo ↗</a><button class="btn sm" data-act="info" data-i="' + i + '">How to</button></div>';
  } else if (it.kind === 'intervals' && it.mode === 'free') {
    const L = it.log;
    h += '<div class="grid2">' + fld(i, 'totalMin', 'Total minutes', L.totalMin) + fld(i, 'distance', 'Distance (mi)', L.distance) + fld(i, 'longestJogMin', 'Longest jog (min)', L.longestJogMin) + fld(i, 'jogDoneMin', 'Total jogging (min)', L.jogDoneMin) + fld(i, 'avgHR', 'Avg heart rate', L.avgHR) + '</div><p class="small muted" style="margin:6px 0 0">Longest jog equal to total minutes = jogged the whole time.</p>';
  } else if (it.kind === 'intervals') {
    const L = it.log;
    if (!editing && !it.skipped) h += intervalTimer(s, it, i);
    h += '<p class="small muted">' + esc(it.speed) + '</p>';
    if (it.mode === 'intervals') h += '<div class="lbl">Jog intervals completed (of ' + it.reps + ')</div><div class="row">' + stepper(i, -1, 'repsDone', L.repsDone, 'reps', 1) + '</div>';
    else if (it.mode === 'continuous') h += '<div class="lbl">Minutes jogged continuously (planned ' + it.jogMin + ')</div><div class="row">' + stepper(i, -1, 'jogDoneMin', L.jogDoneMin, 'min', 1) + '</div>';
    else h += '<div class="lbl">Finished the 5K?</div><div class="seg"><button data-act="fin5k" data-i="' + i + '" data-v="1" ' + pressed(L.finished) + '>Yes</button><button data-act="fin5k" data-i="' + i + '" data-v="0" ' + pressed(!L.finished) + '>Not yet</button></div>';
    h += '<div class="grid2" style="margin-top:10px">' + fld(i, 'jogSpeed', 'Jog speed (mph)', L.jogSpeed) + fld(i, 'walkSpeed', 'Walk speed (mph)', L.walkSpeed) + fld(i, 'distance', 'Distance (mi)', L.distance) + fld(i, 'avgHR', 'Avg heart rate', L.avgHR) + '</div>';
    h += '<div class="acts"><button class="btn sm" data-act="replace" data-i="' + i + '">Treadmill taken? Swap</button><button class="btn sm" data-act="skip" data-i="' + i + '">' + (it.skipped ? 'Unskip' : 'Skip') + '</button></div>';
  } else if (it.kind === 'cardio') {
    const L = it.log;
    h += '<p class="small muted" style="margin:0">' + esc(it.intensity || '') + '</p>' + (it.note ? '<p class="hipn">' + esc(it.note) + '</p>' : '');
    h += '<div class="grid2" style="margin-top:8px">' + fld(i, 'minutes', 'Minutes', L.minutes) + fld(i, 'resistance', 'Resistance / level', L.resistance) + fld(i, 'distance', 'Distance (mi)', L.distance) + fld(i, 'avgHR', 'Avg heart rate', L.avgHR) + '</div>';
    h += '<div class="acts"><button class="btn sm' + (it.done ? '' : ' pri') + '" style="' + (it.done ? '' : 'width:auto') + '" data-act="itemDone" data-i="' + i + '">' + (it.done ? '✓ Done' : 'Mark done') + '</button><button class="btn sm" data-act="replace" data-i="' + i + '">Swap machine</button><button class="btn sm" data-act="skip" data-i="' + i + '">' + (it.skipped ? 'Unskip' : 'Skip') + '</button></div>';
  } else if (it.kind === 'mob') {
    h += '<p class="small" style="margin:0">' + (it.secs ? it.secs + ' s' : it.reps + ' reps') + (it.side ? ' /side' : '') + ' — ' + esc(it.cue) + '</p>' + (it.hipNote ? '<p class="hipn">' + esc(it.hipNote) + '</p>' : '');
    h += '<div class="acts"><button class="btn sm" data-act="itemDone" data-i="' + i + '">' + (it.done ? '✓ Done' : 'Mark done') + '</button>' + (it.secs ? '<button class="btn sm" data-act="restT" data-v="' + it.secs + '">Timer ' + it.secs + ' s</button>' : '') + '<button class="btn sm" data-act="skip" data-i="' + i + '">' + (it.skipped ? 'Unskip' : 'Skip') + '</button></div>';
  }
  return h + '</div>';
}
function fld(i, k, label, v) { return '<label class="field"><span class="small muted">' + label + '</span><input inputmode="decimal" data-ch="log" data-i="' + i + '" data-k="' + k + '" value="' + esc(v == null ? '' : v) + '"></label>'; }

/* interval timer */
function phasesOf(it) {
  const P = [{ k: 'warm', name: 'Warm-up walk', ms: it.warmupMin * 60e3 }];
  if (it.mode === 'intervals') for (let r = 1; r <= it.reps; r++) { P.push({ k: 'jog', name: 'Jog ' + r + '/' + it.reps, ms: it.jog * 1e3, rep: r }); P.push({ k: 'walk', name: r === it.reps ? 'Walk' : 'Walk ' + r + '/' + it.reps, ms: it.walk * 1e3, rep: r }); }
  else if (it.mode === 'continuous') P.push({ k: 'jog', name: 'Easy continuous jog', ms: it.jogMin * 60e3, rep: 1 });
  else P.push({ k: 'jog', name: '5K — easy pace', ms: 60 * 60e3, rep: 1, open: true });
  P.push({ k: 'walk', name: 'Cool-down walk', ms: it.cooldownMin * 60e3, cool: true });
  return P;
}
function timerState(it) {
  const T = it.log.timer; if (!T) return null;
  const el = T.paused != null ? T.paused : Date.now() - T.t0;
  const P = phasesOf(it); let acc = 0;
  for (let k = 0; k < P.length; k++) { if (el < acc + P[k].ms) return { P, k, ph: P[k], left: acc + P[k].ms - el, el, frac: (el - acc) / P[k].ms }; acc += P[k].ms; }
  return { P, k: P.length, ph: null, left: 0, el, done: true };
}
function intervalTimer(s, it, i) {
  const st = timerState(it);
  if (!st) return '<div class="timer"><div class="ph">Guided ' + (it.mode === 'intervals' ? 'interval' : 'run') + ' timer</div><div class="t">' + fmtT(phasesOf(it).reduce((a, p) => a + (p.open ? 0 : p.ms), 0)) + '</div><div class="small muted">Beeps at each change. Keep the screen on.</div><button class="btn pri" style="margin-top:10px" data-act="tStart" data-i="' + i + '">Start timer</button></div>';
  const cls = st.done ? '' : st.ph.k;
  return '<div class="timer ' + cls + '" id="tm' + i + '"><div class="ph" data-tp>' + (st.done ? 'Complete' : esc(st.ph.name)) + '</div><div class="t" data-tt>' + (st.done ? '✓' : st.ph.open ? fmtT(st.el - st.P.slice(0, st.k).reduce((a, p) => a + p.ms, 0)) : fmtT(st.left)) + '</div>' +
    '<div class="small muted" data-tn>' + (st.done ? '' : st.P[st.k + 1] ? 'Next: ' + esc(st.P[st.k + 1].name) : '') + '</div><div class="bar"><i data-tb style="width:' + Math.round((st.done ? 1 : st.frac) * 100) + '%"></i></div>' +
    '<div class="acts" style="justify-content:center">' + (st.done ? '' : '<button class="btn sm" data-act="tPause" data-i="' + i + '">' + (it.log.timer.paused != null ? 'Resume' : 'Pause') + '</button><button class="btn sm" data-act="tSkip" data-i="' + i + '">Next phase</button>') + '<button class="btn sm" data-act="tReset" data-i="' + i + '">Reset</button></div></div>';
}
let audio = null;
function beep(n) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    for (let k = 0; k < (n || 1); k++) { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; o.connect(g); g.connect(audio.destination); const t0 = audio.currentTime + k * 0.25; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2); o.start(t0); o.stop(t0 + 0.22); }
  } catch (e) {}
}
let wake = null;
async function keepAwake() { try { if (navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) {} }
let lastPhase = {};
function tick() {
  const s = active();
  if (s && view === 'workout' && !ui.editId) {
    const el = $('#elapsed'); if (el) el.textContent = fmtT(s.elapsedMs + (s.paused ? 0 : Date.now() - s.resumedAt));
    s.items.forEach((it, i) => {
      if (it.kind !== 'intervals' || !it.log.timer) return;
      const st = timerState(it), box = $('#tm' + i); if (!box) return;
      const key = s.id + i;
      if (lastPhase[key] !== undefined && lastPhase[key] !== st.k) {
        beep(st.ph && st.ph.k === 'jog' ? 2 : 1);
        // count completed jog phases
        const jogsDone = st.P.slice(0, st.k).filter(p => p.k === 'jog').length;
        if (it.mode === 'intervals' && jogsDone > (it.log.repsDone || 0)) { it.log.repsDone = jogsDone; touch(s); save(); render(); return; }
        if (it.mode === 'continuous' && jogsDone >= 1 && !(it.log.jogDoneMin >= it.jogMin)) { it.log.jogDoneMin = it.jogMin; touch(s); save(); render(); return; }
        if (st.done) { render(); return; }
      }
      lastPhase[key] = st.k;
      if (st.done) return;
      box.className = 'timer ' + st.ph.k;
      box.querySelector('[data-tp]').textContent = st.ph.name;
      box.querySelector('[data-tt]').textContent = st.ph.open ? fmtT(st.el - st.P.slice(0, st.k).reduce((a, p) => a + p.ms, 0)) : fmtT(st.left);
      box.querySelector('[data-tn]').textContent = st.P[st.k + 1] ? 'Next: ' + st.P[st.k + 1].name : '';
      box.querySelector('[data-tb]').style.width = Math.round(st.frac * 100) + '%';
    });
  }
  if (ui.rest) {
    const left = ui.rest.end - Date.now(), b = $('#restT');
    if (left <= 0) { beep(2); ui.rest = null; renderRest(); }
    else if (b) b.textContent = fmtT(left);
  }
}
function renderRest() {
  const el = $('#rest');
  if (!ui.rest) { el.innerHTML = ''; return; }
  el.innerHTML = '<div class="restbar" role="timer"><span class="small sp" style="flex:1">Rest</span><b id="restT">' + fmtT(ui.rest.end - Date.now()) + '</b><button data-act="restAdd">+15 s</button><button data-act="restSkip">Skip</button></div>';
}

/* progress */
function vProgress() {
  const t = today(), r = FE.readiness(S, t), list = FE.completed(S);
  const days = D.diff(t, FE.PROGRAM.race), st = FE.STAGES[r.ev.stage - 1];
  let h = '<div class="card lane"><div class="row"><div class="sp"><p class="eyebrow">5K target · ' + D.label(FE.PROGRAM.race, { year: 'numeric' }) + '</p><div class="big">' + Math.max(0, days) + '<span class="small muted" style="font-weight:500;letter-spacing:0"> days</span></div></div>' + hipPill(r.hip) + '</div>' +
    '<div class="stat" style="margin-top:14px"><div><b>' + FE.programWeek(t) + '/9</b><span>program week</span></div><div><b>' + r.ev.stage + '/9</b><span>run stage</span></div><div><b>' + list.length + '</b><span>workouts</span></div></div>' +
    '<p class="small" style="margin:12px 0 0"><b>Current:</b> ' + esc(st.label) + '</p></div>';
  const g = FE.goalOutlook(S, t);
  h += '<div class="card"><div class="row"><h3 class="sp">5K outlook</h3><span class="pill ' + g.level + '"><span class="dot"></span>' + (g.level === 'g' ? 'On track' : 'Needs more runs') + '</span></div><p class="small" style="margin:0">At ~' + (Math.round(g.rate * 10) / 10) + ' runs/week (based on ' + esc(g.basis) + '), best case by ' + D.label(FE.PROGRAM.race) + ': <b>stage ' + g.projected + '</b> — ' + esc(g.projectedLabel) + '.</p><p class="small" style="margin:8px 0 0">' + esc(g.verdict) + '</p><p class="small muted" style="margin:8px 0 0">' + esc(g.note) + ' On race day the app sets up your 5K at whatever stage you have reached.</p></div>';
  // readiness
  h += '<div class="card"><h3>Ready for the next stage?</h3>' + r.items.map(i => '<div class="check"><i class="' + (i.ok ? 'y' : '') + '">' + (i.ok ? '✓' : '') + '</i><span>' + esc(i.label) + '</span></div>').join('') +
    (r.ev.gapNote ? '<p class="note">' + esc(r.ev.gapNote) + '</p>' : '') + '<details class="more"><summary>How this is decided</summary><p class="small muted">' + esc(r.rule) + '</p>' +
    (r.ev.log.length ? '<table class="t"><tr><th>Run</th><th>Stage</th><th>Result</th></tr>' + r.ev.log.slice(-8).reverse().map(x => x.note ? '<tr><td>' + D.label(x.date) + '</td><td colspan="2" class="small">' + esc(x.note) + '</td></tr>' : '<tr><td>' + D.label(x.date) + '</td><td>' + x.stage + '</td><td class="small">' + esc(x.outcome + (x.advanced ? ' → advanced' : '') + (x.reasons.length ? ': ' + x.reasons.join(', ') : '')) + '</td></tr>').join('') + '</table>' : '<p class="small muted">No runs logged yet.</p>') +
    '</details><button class="btn sm ghost" data-act="setStage">Set stage manually</button></div>';
  // weekly minutes
  const mon = D.monday(t); const weeks = [];
  for (let k = 7; k >= 0; k--) { const m = D.add(mon, -7 * k); const ss = list.filter(s => s.date >= m && s.date < D.add(m, 7)); weeks.push({ m, min: ss.reduce((a, s) => a + sessMin(s), 0), n: ss.length }); }
  const mx = Math.max(60, ...weeks.map(w => w.min));
  h += '<div class="card"><h3>Weekly exercise minutes</h3><p class="small muted" style="margin:0">This week: ' + weeks[7].min + ' min · ' + weeks[7].n + ' sessions</p><div class="bars">' + weeks.map(w => '<div><span>' + (w.min || '') + '</span><i class="' + (w.min ? '' : 'lo') + '" style="height:' + Math.max(2, Math.round(w.min / mx * 80)) + 'px"></i><span>' + D.label(w.m, { weekday: undefined }).replace(/^\w+ /, '') + '</span></div>').join('') + '</div>' +
    '<p class="small muted">Every session counts — short post-call sessions included. Minutes without a logged duration are estimated from the plan.</p></div>';
  // running
  const runs = list.filter(s => s.run);
  const jogMin = runs.reduce((a, s) => a + (s.run.mode === 'free' ? (+s.run.jogDoneMin || 0) : s.run.mode === 'intervals' ? (s.run.repsDone || 0) * (s.run.jogSec || 0) / 60 : (s.run.jogDoneMin || 0)), 0);
  const dist = runs.reduce((a, s) => a + (+s.run.distance || 0), 0);
  const longest = runs.reduce((a, s) => Math.max(a, s.run.mode === 'free' ? (+s.run.longestJogMin || 0) : s.run.mode === 'intervals' ? ((s.run.repsDone || 0) > 0 ? (s.run.jogSec || 0) / 60 : 0) : (s.run.jogDoneMin || 0)), 0);
  h += '<div class="card"><h3>Running</h3><div class="stat"><div><b>' + Math.round(jogMin) + '</b><span>min jogged</span></div><div><b>' + (dist ? dist.toFixed(1) : '0') + '</b><span>miles logged</span></div><div><b>' + (longest ? +longest.toFixed(1) : 0) + '</b><span>longest jog (min)</span></div></div><p class="small muted" style="margin-bottom:0">' + runs.length + ' run sessions. Cycling and elliptical count as cardio minutes, not running.</p></div>';
  // strength
  const ex = {};
  for (const s of list) for (const it of s.items || []) if (it.kind === 'ex' && !it.skipped && !it.warm) {
    const dn = (it.sets || []).filter(x => x.done); if (!dn.length) continue;
    const best = dn.reduce((b, x) => { const v = (+x.weight || 0) * 1000 + (+x.reps || +x.secs || 0); return v > b.v ? { v, w: +x.weight || 0, r: +x.reps || 0, sec: +x.secs || 0 } : b; }, { v: -1 });
    const e = ex[it.exId || it.name] || (ex[it.exId || it.name] = { name: it.name, first: best, last: best, n: 0 }); e.last = best; e.n++;
  }
  const fmtB = b => b.w ? b.w + ' lb × ' + b.r : b.sec ? b.sec + ' s' : (b.r || '–') + ' reps';
  const rows = Object.values(ex).sort((a, b) => b.n - a.n).slice(0, 10);
  h += '<div class="card"><h3>Strength</h3>' + (rows.length ? '<table class="t"><tr><th>Exercise</th><th class="n">First</th><th class="n">Latest</th></tr>' + rows.map(e => '<tr><td>' + esc(e.name) + '</td><td class="n">' + fmtB(e.first) + '</td><td class="n">' + fmtB(e.last) + '</td></tr>').join('') + '</table><p class="small muted">Log weights to see load progress. Day 1 weights weren\'t recorded — tap it below to add them.</p>' : '<p class="small muted">No strength sessions yet.</p>') + '</div>';
  // consistency
  const wkCount = weeks.filter(w => w.m >= D.monday(FE.PROGRAM.start));
  h += '<div class="card"><h3>Consistency</h3><p class="small">' + wkCount.map(w => '<span class="pill" style="margin:2px">' + D.label(w.m, { weekday: undefined }) + ': ' + w.n + '</span>').join('') + '</p><p class="small muted" style="margin:0">Sessions per week since Dec 1. Target is 3 run/walks + 2 strength, flexed around call.</p></div>';
  // hip trend
  const E = FE.hipEntries(S); const cells = [];
  for (let k = 13; k >= 0; k--) { const d = D.add(t, -k), es = E.filter(e => e.date === d); if (!es.length) { cells.push('<i title="' + d + ': no data"></i>'); continue; } const mxp = Math.max(...es.map(e => e.max)), fl = es.some(e => e.flags.length); cells.push('<i class="' + (fl || mxp >= 6 ? 'r' : mxp >= 3 ? 'a' : 'g') + '" title="' + d + ': ' + mxp + '/10' + (fl ? ' + red flag' : '') + '"></i>'); }
  h += '<div class="card"><div class="row"><h3 class="sp">Hip, last 14 days</h3><button class="btn sm ghost" data-act="hipCheck">Log hip check</button></div><div class="hipgrid">' + cells.join('') + '</div><p class="small muted">Green ≤2/10 · amber 3–5 · red ≥6 or a red-flag symptom · grey not logged. Baseline: ' + r.hip.base + '/10.</p></div>';
  // history
  h += '<div class="card"><h3>History</h3>' + (list.length ? list.slice().reverse().map(s => '<button class="day" data-act="edit" data-id="' + esc(s.id) + '"><span class="d">' + D.label(s.date, { month: undefined, day: undefined }) + '<small>' + D.label(s.date, { weekday: undefined }) + '</small></span><span><span class="ses">' + esc(s.title) + '</span><br><span class="small muted">' + sessMin(s) + ' min' + (s.durationMin == null ? ' (est.)' : '') + (s.rpe != null ? ' · effort ' + s.rpe : '') + (s.hip && s.hip.after != null ? ' · hip ' + s.hip.after : '') + '</span></span><span class="small muted">Edit</span></button>').join('') : '<p class="empty">Nothing logged yet.</p>') + '</div>';
  return h;
}
function sessMin(s) {
  if (s.durationMin != null && s.durationMin !== '') return +s.durationMin;
  if (s.elapsedMs > 60e3) return Math.round(s.elapsedMs / 60e3);
  return FE.estMin((s.items || []).filter(i => !i.skipped).map(i => i.kind === 'cardio' ? Object.assign({}, i, { minutes: +(i.log && i.log.minutes) || i.minutes || 10 }) : i.kind === 'ex' ? Object.assign({}, i, { targetSets: (i.sets || []).length || i.targetSets }) : i));
}

/* coach */
function vCoach() {
  let h = '';
  if (!S.coach.length) h += '<div class="msg co">I know your schedule, history, stage and hip status. Tell me in plain words what you want or what changed — “I want to run today”, “my call got cancelled”, “I biked 30 min yesterday” — and I\'ll propose the change. Nothing changes until you tap Apply.</div>';
  for (const [k, m] of S.coach.entries()) {
    h += '<div class="msg ' + (m.role === 'me' ? 'me' : 'co') + '">' + esc(m.text) + '</div>';
    if (m.actions && m.actions.length && !m.resolved) h += '<div class="acts" style="margin:-2px 0 10px">' + m.actions.map((a, j) => '<button class="btn sm' + (j === 0 ? ' pri' : '') + '" style="width:auto" data-act="capply" data-k="' + k + '" data-j="' + j + '">' + esc(a.label) + '</button>').join('') + '<button class="btn sm ghost" data-act="cdismiss" data-k="' + k + '">Not now</button></div>';
  }
  const Q = ['What should I do today?', 'I want to run today', 'My call was cancelled, I am off today', 'I ran 25 minutes yesterday', 'I would rather bike today', 'I was on call last night and only have 20 minutes', 'I cannot go to the gym today', 'The treadmill is occupied', 'My hip is uncomfortable today', 'I feel good and want to do a little more', 'I am traveling for three days', 'I missed my last two workouts', 'Am I progressing toward my 5K?'];
  h += '<div class="chips" style="margin-top:12px">' + Q.map(q => '<button class="chip" data-act="cq" data-v="' + esc(q) + '">' + esc(q) + '</button>').join('') + '</div>';
  h += '<form class="composer" data-form="coach"><input id="cin" placeholder="Tell your coach…" autocomplete="off" enterkeyhint="send"><button aria-label="Send">↑</button></form><div id="coachEnd"></div>';
  return h;
}
function askCoach(text) {
  text = text.trim(); if (!text) return;
  S.coach.push({ role: 'me', text, at: now() });
  const r = FE.coachReply(S, text, today());
  S.coach.push({ role: 'co', text: r.text, actions: r.actions, at: now() });
  if (S.coach.length > 60) S.coach = S.coach.slice(-60);
  save(); render();
}
function applyAction(a) {
  if (a.type === 'multi') { a.acts.forEach(applyAction); return; }
  if (a.type === 'logPast' && a.quick) { openQuick(a.date, a.kind, a.run || {}, 'coach'); return; }
  if (a.type === 'logPast') { createPast(a.date, a.kind, null, a.mod, a.minutes); return; }
  if (a.type === 'todayMode') { const m = S.todayMode[a.date] = Object.assign({}, S.todayMode[a.date] || {}, a.patch); for (const k of Object.keys(m)) if (m[k] == null) delete m[k]; if (!Object.keys(m).length) delete S.todayMode[a.date]; }
  else if (a.type === 'range') { for (let k = 0; k < a.days; k++) { const d = D.add(a.from, k); S.days[d] = Object.assign({}, FE.dayInfo(S, d), S.days[d] || {}, a.patch); delete S.days[d].auto; } }
  else if (a.type === 'check') { S.checks[a.date] = Object.assign({ at: now() }, S.checks[a.date] || {}, a.patch); }
}

/* ---------------- sheets ---------------- */
function openSheet(s) { ui.sheet = s; renderSheet(); }
function closeSheet() { ui.sheet = null; renderSheet(); }
function renderSheet() {
  const el = $('#sheet'), sh = ui.sheet;
  if (!sh) { el.innerHTML = ''; return; }
  let h = '';
  if (sh.kind === 'day' || sh.kind === 'pat') {
    const cur = sh.kind === 'day' ? FE.dayInfo(S, sh.d) : S.pattern[sh.d];
    const v = sh.v || (sh.v = { status: cur.status, minutes: cur.minutes, location: cur.location, n: 1 });
    h += '<h3>' + (sh.kind === 'day' ? D.label(sh.d, { weekday: 'long', month: 'long' }) : 'Every ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][sh.d]) + '</h3>';
    h += '<div class="lbl">Day type</div><div class="chips">' + Object.keys(STATUS).map(k => '<button class="chip" data-act="sv" data-k="status" data-v="' + k + '" ' + pressed(v.status === k) + '>' + STATUS[k] + '</button>').join('') + '</div>';
    if (v.status === 'call') h += '<p class="small muted">Minutes = time you could spare during the call (bodyweight only). The next day becomes post-call automatically.</p>';
    h += '<div class="lbl">Time available for exercise</div><div class="seg">' + [0, 10, 20, 30, 45, 60, 90].map(m => '<button data-act="sv" data-k="minutes" data-v="' + m + '" ' + pressed(v.minutes === m) + '>' + m + '</button>').join('') + '</div>';
    if (v.status === 'call') h += '<p class="small muted">Call day = in the hospital. The plan offers rest, mobility or a short bodyweight circuit only.</p>';
    else h += '<div class="lbl">Where</div><div class="seg">' + ['gym', 'home', 'outdoor'].map(l => '<button data-act="sv" data-k="location" data-v="' + l + '" ' + pressed(v.location === l) + '>' + LOCS[l] + '</button>').join('') + '</div>';
    if (sh.kind === 'day') h += '<div class="lbl">Apply to</div><div class="seg">' + [1, 2, 3, 5, 7].map(n => '<button data-act="sv" data-k="n" data-v="' + n + '" ' + pressed(v.n === n) + '>' + (n === 1 ? 'This day' : n + ' days') + '</button>').join('') + '</div>';
    h += '<button class="btn pri" style="margin-top:16px" data-act="saveDay">Save</button>';
    if (sh.kind === 'day' && S.days[sh.d]) h += '<button class="btn ghost" style="width:100%;margin-top:8px" data-act="clearDay">Use default week</button>';
  } else if (sh.kind === 'replace') {
    const s = curSession(), it = s.items[sh.i], loc = sh.loc || (s.ctx && s.ctx.location) || 'gym';
    h += '<h3>Replace: ' + esc(it.name) + '</h3><p class="small muted">Options keep the same training goal' + (it.pat ? ' (' + esc(FE.PAT_NAME[it.pat] || it.pat) + ')' : '') + ' and fit your equipment and hip.</p>';
    h += '<div class="seg">' + Object.keys(LOCS).map(l => '<button data-act="rloc" data-v="' + l + '" ' + pressed(loc === l) + '>' + LOCS[l] + '</button>').join('') + '</div>';
    if (it.kind === 'ex') {
      const alts = FE.alternatives(S, it.exId, { location: loc, hip: (s.ctx && s.ctx.hip) || 'green', custom: it.custom });
      h += alts.length ? alts.map(a => '<button class="opt" data-act="rpick" data-v="' + a.id + '"><span class="sp"><b>' + esc(a.name) + '</b><small>' + ['Easier', 'Similar', 'Harder'][Math.max(0, Math.min(2, a.diff - (FE.byId[it.exId] || a).diff + 1))] + (a.hip ? ' · hip: ' + (a.hip === 2 ? 'deeper flexion — caution' : 'moderate, pain-free range') : ' · hip-friendly') + ' · ' + esc(a.eq.join(', ')) + '</small></span>›</button>').join('') : '<p class="empty">No alternative with this equipment. Try another location.</p>';
      if (FE.byId[it.exId]) h += '<button class="btn ghost danger" style="width:100%;margin-top:14px" data-act="exclude">Never suggest ' + esc(it.name) + ' again</button>';
    } else {
      const mods = it.kind === 'intervals' ? ['treadmill', 'outdoor', 'bike', 'elliptical', 'walk'] : ['bike', 'elliptical', 'walk', 'incline_walk', 'treadmill', 'outdoor'];
      h += mods.filter(m => m !== it.mod).map(m => { const c = FE.CARDIO[m]; return '<button class="opt" data-act="rmod" data-v="' + m + '"><span class="sp"><b>' + esc(c.name) + '</b><small>' + (c.run ? 'Keeps run progression credit' : 'Aerobic work — counts as cardio, not as a run') + (c.note ? ' · ' + esc(c.note) : '') + '</small></span>›</button>'; }).join('');
    }
  } else if (sh.kind === 'add') {
    const s = curSession(), loc = (s.ctx && s.ctx.location) || 'gym', eq = FE.equipFor(loc, S);
    h += '<h3>Add exercise</h3><label class="field"><span class="small muted">Custom (anything not listed)</span><input id="customEx" placeholder="e.g., Hotel stair walk"></label><button class="btn sm" style="margin-top:8px" data-act="addCustom">Add custom</button>';
    h += '<div class="lbl">Cardio</div>' + ['bike', 'elliptical', 'walk', 'treadmill', 'outdoor'].map(m => '<button class="opt" data-act="addMod" data-v="' + m + '"><span class="sp"><b>' + esc(FE.CARDIO[m].name) + '</b></span>+</button>').join('');
    const groups = {};
    for (const e of FE.L) if (!(S.exclusions || []).includes(e.id)) (groups[e.pat] = groups[e.pat] || []).push(e);
    for (const [p, list] of Object.entries(groups)) h += '<div class="lbl">' + esc(FE.PAT_NAME[p]) + '</div>' + list.map(e => '<button class="opt" data-act="addPick" data-v="' + e.id + '"' + (e.eq.every(x => eq.includes(x)) ? '' : ' style="opacity:.55"') + '><span class="sp"><b>' + esc(e.name) + '</b><small>' + esc(e.eq.join(', ')) + (e.hip === 2 ? ' · FAI caution' : '') + '</small></span>+</button>').join('');
  } else if (sh.kind === 'finish') {
    const f = sh.f;
    h += '<h3>How did it go?</h3>';
    h += '<div class="lbl">Overall effort (0 rest · 3 easy · 5 moderate · 7 hard · 10 max)</div>' + scale('fRpe', f.rpe);
    h += '<div class="lbl">Energy now</div><div class="seg">' + ['Drained', 'Low', 'OK', 'Good', 'Great'].map((n, k) => '<button data-act="fv" data-k="energy" data-v="' + (k + 1) + '" ' + pressed(f.energy === k + 1) + '>' + n + '</button>').join('') + '</div>';
    h += '<div class="lbl">Hip right now (after)</div>' + scale('fHip', f.hipAfter, true);
    h += '<div class="chips" style="margin-top:8px">' + FLAGS.map(x => '<button class="chip bad" data-act="fflag" data-v="' + x + '" ' + pressed(f.flags.includes(x)) + '>' + x[0].toUpperCase() + x.slice(1) + '</button>').join('') + '</div>';
    h += '<div class="grid2" style="margin-top:12px"><label class="field"><span class="small muted">Duration (min)</span><input inputmode="numeric" id="fDur" value="' + esc(f.dur) + '"></label><label class="field"><span class="small muted">Notes</span><input id="fNote" value="' + esc(f.notes || '') + '"></label></div>';
    h += '<button class="btn pri" style="margin-top:16px" data-act="finishSave"' + (f.rpe == null || f.hipAfter == null ? ' disabled style="margin-top:16px;opacity:.5"' : '') + '>Save workout</button><p class="small muted">Effort and hip-after are needed to guide your next session.</p>';
  } else if (sh.kind === 'summary') {
    h += '<h3>Saved</h3>' + sh.lines.map(l => '<p class="' + (l.c ? 'note ' + l.c : 'small') + '">' + esc(l.t) + '</p>').join('') + '<button class="btn pri" data-act="close">Done</button>';
  } else if (sh.kind === 'info') {
    const it = curSession().items[sh.i];
    h += '<h3>' + esc(it.name) + '</h3><p>' + esc(it.cue) + '</p>' + (it.hipNote ? '<p class="hipn">Hip: ' + esc(it.hipNote) + '</p>' : '') + (it.demo ? '<a class="btn sm" style="display:inline-grid;place-items:center;text-decoration:none;color:inherit" href="' + esc(it.demo) + '" target="_blank" rel="noopener">Watch demonstrations ↗</a>' : '') + '<button class="btn pri" style="margin-top:14px" data-act="close">Close</button>';
  } else if (sh.kind === 'preview') {
    const d = sh.d;
    h += planCard(d, d === today()).replace('class="card lane"', 'class="lane" style="margin-top:4px"');
    h += '<div class="acts"><button class="btn sm" data-act="editAvail" data-d="' + d + '">Change availability (work, call, travel…)</button><button class="btn sm ghost" data-act="close">Close</button></div>';
  } else if (sh.kind === 'type') {
    h += '<h3>Change today\'s session</h3>' + ['run', 'strength', 'cardio', 'mobility', 'rest'].map(k => '<button class="opt" data-act="type" data-v="' + k + '"><span class="sp"><b>' + TYPE_NAME[k] + '</b></span>›</button>').join('') + '<button class="opt" data-act="type" data-v=""><span class="sp"><b>Back to the plan</b></span>›</button>';
  } else if (sh.kind === 'past') {
    const v = sh.v || (sh.v = { date: today(), type: 'strength', location: 'gym' });
    h += '<h3>Log a past or extra workout</h3><label class="field"><span class="small muted">Date</span><input type="date" id="pDate" value="' + esc(v.date) + '"></label><div class="lbl">Type</div><div class="chips">' + ['run', 'strength', 'cardio', 'mobility'].map(k => '<button class="chip" data-act="pv" data-k="type" data-v="' + k + '" ' + pressed(v.type === k) + '>' + TYPE_NAME[k] + '</button>').join('') + '</div>' +
      '<div class="lbl">Where</div><div class="seg">' + Object.keys(LOCS).map(l => '<button data-act="pv" data-k="location" data-v="' + l + '" ' + pressed(v.location === l) + '>' + LOCS[l] + '</button>').join('') + '</div><button class="btn pri" style="margin-top:16px" data-act="pastCreate">Create and edit</button>';
  } else if (sh.kind === 'quick') {
    h += quickSheet(sh.v);
  } else if (sh.kind === 'hipcheck') {
    const m = sh.m;
    h += '<h3>Hip check</h3><label class="field"><span class="small muted">Date</span><input type="date" id="hcDate" value="' + esc(m.date) + '"></label><div class="lbl">Morning / current hip pain</div>' + scale('hc', m.pain, true) + '<div class="chips" style="margin-top:8px">' + FLAGS.map(x => '<button class="chip bad" data-act="hcflag" data-v="' + x + '" ' + pressed(m.flags.includes(x)) + '>' + x[0].toUpperCase() + x.slice(1) + '</button>').join('') + '</div><button class="btn pri" style="margin-top:14px" data-act="hcSave">Save</button>';
  } else if (sh.kind === 'stage') {
    h += '<h3>Set run stage manually</h3><p class="small muted">Use only to correct the record (e.g., you already run comfortably). Progression rules resume from here.</p>' + FE.STAGES.map(s => '<button class="opt" data-act="stagePick" data-v="' + s.n + '"><span class="sp"><b>Stage ' + s.n + '</b><small>' + esc(s.label) + '</small></span>›</button>').join('') + ((S.stageOverrides || []).length ? '<button class="btn ghost" style="width:100%;margin-top:10px" data-act="stageClear">Remove manual overrides</button>' : '');
  } else if (sh.kind === 'settings') {
    h += settingsSheet();
  } else if (sh.kind === 'confirm') {
    h += '<h3>' + esc(sh.title) + '</h3><p class="small">' + esc(sh.body) + '</p><button class="btn pri" style="background:var(--bad);color:#fff" data-act="confirmYes">' + esc(sh.yes) + '</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Cancel</button>';
  }
  el.innerHTML = '<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>' + h + '</div></div>';
}
function settingsSheet() {
  const eqs = { band: 'Resistance band', dumbbell: 'Dumbbells', bench: 'Bench / sturdy chair', step: 'Step / stair', bike: 'Stationary bike', treadmill: 'Treadmill', elliptical: 'Elliptical' };
  let h = '<h3>Settings</h3><div class="lbl">Home equipment</div><div class="chips" style="flex-wrap:wrap">' + Object.entries(eqs).map(([k, n]) => '<button class="chip" data-act="heq" data-v="' + k + '" ' + pressed(S.settings.homeEquip.includes(k)) + '>' + n + '</button>').join('') + '</div>';
  h += '<div class="lbl">Preferred running surface</div><div class="seg">' + ['treadmill', 'outdoor'].map(k => '<button data-act="rmodPref" data-v="' + k + '" ' + pressed(S.settings.runModality === k) + '>' + (k === 'treadmill' ? 'Treadmill' : 'Outdoors') + '</button>').join('') + '</div>';
  h += '<div class="lbl">Max heart rate (for easy-zone guide; default 208 − 0.7 × age)</div><div class="field"><input inputmode="numeric" data-ch="maxhr" value="' + esc(S.profile.maxHR) + '"></div>';
  h += '<div class="lbl">Excluded exercises</div>' + ((S.exclusions || []).length ? S.exclusions.map(id => '<button class="opt" data-act="unexclude" data-v="' + esc(id) + '"><span class="sp"><b>' + esc((FE.byId[id] || FE.CARDIO[id] || { name: id }).name) + '</b><small>Tap to allow again</small></span>×</button>').join('') : '<p class="small muted">None.</p>');
  h += '<div class="lbl">Your data</div><p class="small muted" style="margin-top:0">' + (cloud ? 'Saved on this device and synced privately to your Claude account (only you can read it).' : 'Saved on this device only. Export regularly as a backup.') + '</p>';
  h += '<div class="acts"><button class="btn sm" data-act="export">Export backup</button><button class="btn sm" data-act="copyData">Copy data</button><label class="btn sm" style="display:inline-grid;place-items:center">Import<input type="file" accept="application/json,.json" id="importFile" hidden></label></div>';
  h += '<details class="more"><summary>Paste data instead</summary><textarea id="pasteData" rows="4" class="field" style="border-radius:12px;background:var(--sf2);border:1px solid var(--ln);padding:10px"></textarea><button class="btn sm" data-act="pasteImport">Import pasted data</button></details>';
  h += '<button class="btn ghost danger" style="width:100%;margin-top:16px" data-act="resetAll">Reset everything</button><p class="small muted">Stride Coach · deterministic training rules, no AI calls, no tracking. Educational guidance — not a substitute for individual medical assessment.</p>';
  return h;
}
function curSession() { return ui.editId ? S.sessions[ui.editId] : active(); }

/* ---------------- session lifecycle ---------------- */
function toLog(it) {
  const x = clone(it);
  if (x.kind === 'ex') {
    const lp = FE.lastPerformance(S, x.exId);
    const lw = lp ? Math.max(0, ...lp.item.sets.filter(s => s.done).map(s => +s.weight || 0)) || null : null;
    x.sets = Array.from({ length: x.targetSets }, () => ({ reps: x.reps, secs: x.secs, weight: lw, done: false }));
  } else if (x.kind === 'intervals') x.log = { repsDone: 0, jogDoneMin: 0, finished: false, jogSpeed: null, walkSpeed: null, distance: null, avgHR: null, timer: null };
  else if (x.kind === 'cardio') { x.log = { minutes: x.minutes, resistance: null, distance: null, avgHR: null }; x.done = false; }
  else x.done = false;
  return x;
}
function markAllDone(items) {
  for (const i of items) {
    if (i.skipped) continue;
    if (i.kind === 'ex') i.sets.forEach(x => x.done = true);
    else if (i.kind === 'intervals') { if (i.mode === 'free') { i.done = true; continue; } if (i.mode === 'intervals') i.log.repsDone = i.reps; else if (i.mode === 'continuous') i.log.jogDoneMin = i.jogMin; else i.log.finished = true; i.done = true; }
    else i.done = true;
  }
}
/* one-screen log for a run (or walk) done on your own, prefilled from the coach */
function openQuick(date, kind, R, from) {
  R = R || {};
  const v = { date: date || today(), kind: kind === 'walk' ? 'walk' : 'run', surface: R.surface || (S.settings.runModality === 'outdoor' ? 'outdoor' : 'treadmill'), minutes: R.minutes || null, distance: R.distance || null,
    pattern: kind === 'walk' ? 'walk' : (R.pattern || null), longest: R.longest || null, jogMin: R.jogMin || null, rpe: R.rpe != null ? R.rpe : null, hipDuring: R.hipDuring != null ? R.hipDuring : null, hipAfter: null, flags: (R.flags || []).slice(), avgHR: R.avgHR || null, notes: '' };
  openSheet({ kind: 'quick', v, from: from || 'workout' });
}
function qSync() {
  const v = ui.sheet && ui.sheet.v; if (!v) return;
  const n = id => { const e = $(id); if (!e) return undefined; const x = e.value.trim(); return x === '' ? null : (isNaN(+x) ? null : +x); };
  const d = $('#qDate'); if (d && d.value) v.date = d.value;
  for (const [id, k] of [['#qMin', 'minutes'], ['#qDist', 'distance'], ['#qLong', 'longest'], ['#qJog', 'jogMin'], ['#qHR', 'avgHR']]) { const x = n(id); if (x !== undefined) v[k] = x; }
  const nt = $('#qNote'); if (nt) v.notes = nt.value.slice(0, 300);
}
function qScale(k, val) { let h = '<div class="scale hip">'; for (let i = 0; i <= 10; i++) h += '<button data-act="qscale" data-k="' + k + '" data-v="' + i + '" ' + pressed(val === i) + '>' + i + '</button>'; return h + '</div>'; }
function qIn(id, label, v, mode) { return '<label class="field"><span class="small muted">' + label + '</span><input id="' + id + '" inputmode="' + (mode || 'decimal') + '" value="' + esc(v == null ? '' : v) + '"></label>'; }
function quickSheet(v) {
  const pace = v.minutes && v.distance ? FE.fmtPace(v.minutes / v.distance) : '';
  let h = '<h3>Log a ' + (v.kind === 'walk' ? 'walk' : 'run') + '</h3><div class="grid2"><label class="field"><span class="small muted">Date</span><input type="date" id="qDate" value="' + esc(v.date) + '"></label>' + qIn('qMin', 'Total minutes', v.minutes, 'numeric') + '</div>';
  h += '<div class="grid2" style="margin-top:10px">' + qIn('qDist', 'Distance (mi)', v.distance) + qIn('qHR', 'Avg heart rate (optional)', v.avgHR, 'numeric') + '</div>' + (pace ? '<p class="small muted" style="margin:6px 0 0">Pace ' + pace + '</p>' : '');
  h += '<div class="lbl">Where</div><div class="seg">' + [['treadmill', 'Treadmill'], ['outdoor', 'Outdoors']].map(([k, n]) => '<button data-act="qv" data-k="surface" data-v="' + k + '" ' + pressed(v.surface === k) + '>' + n + '</button>').join('') + '</div>';
  if (v.kind === 'run') {
    h += '<div class="lbl">How much did you jog?</div><div class="seg">' + [['continuous', 'All jogging'], ['mixed', 'Jog + walk'], ['walk', 'Mostly walked']].map(([k, n]) => '<button data-act="qv" data-k="pattern" data-v="' + k + '" ' + pressed(v.pattern === k) + '>' + n + '</button>').join('') + '</div>';
    if (v.pattern === 'mixed') h += '<div class="grid2" style="margin-top:10px">' + qIn('qLong', 'Longest jog without walking (min)', v.longest, 'numeric') + qIn('qJog', 'Total jogging (min, approx.)', v.jogMin, 'numeric') + '</div><p class="small muted" style="margin:6px 0 0">The longest jog is what decides whether this run counts toward your next stage. A rough estimate is fine; leave blank if you don\'t know (it still counts as a run).</p>';
    if (v.pattern === 'walk') h += '<p class="small muted" style="margin:6px 0 0">Saved as a walk: counts as cardio, not as a run.</p>';
  }
  h += '<div class="lbl">Effort 0–10</div>' + qScale('rpe', v.rpe) + '<div class="lbl">Hip during (worst)</div>' + qScale('hipDuring', v.hipDuring) + '<div class="lbl">Hip now</div>' + qScale('hipAfter', v.hipAfter);
  h += '<div class="chips" style="margin-top:8px">' + FLAGS.map(x => '<button class="chip bad" data-act="qflag" data-v="' + x + '" ' + pressed(v.flags.includes(x)) + '>' + x[0].toUpperCase() + x.slice(1) + '</button>').join('') + '</div>';
  h += '<label class="field" style="margin-top:10px"><span class="small muted">Note (optional)</span><input id="qNote" value="' + esc(v.notes || '') + '"></label>';
  return h + '<button class="btn pri" style="margin-top:14px" data-act="qSave">Save</button><button class="btn ghost" style="width:100%;margin-top:8px" data-act="close">Cancel</button>';
}
function freeRunOf(it) {
  const L = it.log, tot = +L.totalMin || 0, cont = !!L.continuous && (L.longestJogMin == null || +L.longestJogMin >= tot);
  return { stage: it.stage, mode: 'free', totalMin: tot || null, continuous: cont, jogDoneMin: L.jogDoneMin != null && L.jogDoneMin !== '' ? +L.jogDoneMin : (cont ? tot : null), longestJogMin: L.longestJogMin != null && L.longestJogMin !== '' ? +L.longestJogMin : (cont ? tot : null), distance: L.distance, avgHR: L.avgHR, jogSpeed: L.jogSpeed || null, walkSpeed: null, mod: it.mod, finished: true };
}
function saveQuick(v, from) {
  const walk = v.kind === 'walk' || v.pattern === 'walk', mod = v.surface === 'outdoor' ? 'outdoor' : 'treadmill';
  const base = { id: 's' + uid8(), date: v.date, planned: false, status: 'completed', startedAt: now(), endedAt: now(), elapsedMs: 0, durationMin: v.minutes, rpe: Math.max(0, Math.min(10, v.rpe)),
    hip: { before: null, during: v.hipDuring, after: v.hipAfter != null ? v.hipAfter : v.hipDuring, flags: v.flags }, ctx: { location: v.surface === 'outdoor' ? 'outdoor' : 'gym', hip: 'green' }, notes: v.notes || '', logged: 'quick', updatedAt: now() };
  let s;
  if (walk) {
    s = Object.assign(base, { type: 'cardio', title: 'Walk' + (v.surface === 'outdoor' ? ' (outdoors)' : ' (treadmill)'), items: [{ kind: 'cardio', mod: 'walk', name: 'Brisk walk', minutes: v.minutes, intensity: 'Logged walk', log: { minutes: v.minutes, resistance: null, distance: v.distance, avgHR: v.avgHR }, done: true }] });
  } else {
    const stage = FE.evalStage(S, v.date).stage, cont = v.pattern === 'continuous';
    const it = { kind: 'intervals', mode: 'free', stage, mod, name: 'Run · self-paced (' + (mod === 'outdoor' ? 'outdoors' : 'treadmill') + ')', label: 'Self-paced run', totalMin: v.minutes, warmupMin: 0, cooldownMin: 0, speed: '', done: true,
      log: { totalMin: v.minutes, distance: v.distance, longestJogMin: cont ? v.minutes : v.longest, jogDoneMin: cont ? v.minutes : v.jogMin, continuous: cont, avgHR: v.avgHR, jogSpeed: null } };
    s = Object.assign(base, { type: 'run', title: 'Run · self-paced', items: [it] });
    s.run = freeRunOf(it);
  }
  S.sessions[s.id] = s; save(); closeSheet();
  const bits = [v.minutes + ' min', v.distance ? v.distance + ' mi' : null, v.distance ? FE.fmtPace(v.minutes / v.distance) : null, walk ? 'walk' : v.pattern === 'continuous' ? 'all jogging' : 'jog/walk' + (v.longest ? ', longest jog ' + v.longest + ' min' : ''), 'effort ' + v.rpe, 'hip ' + v.hipDuring + '/10'].filter(Boolean);
  const lines = summaryLines(s).map(l => l.t);
  if (s.run) {
    const demo = FE.freeRunStage(s.run), cur = s.run.stage;
    if (!demo && v.pattern === 'mixed') lines.unshift('Without the longest-jog time I can count this as a run but not toward the next stage. Edit it from Progress if you remember roughly.');
    else if (demo && demo < cur) lines.unshift('Less jogging than your current stage (' + FE.STAGES[cur - 1].label + ') — still a useful run; your stage holds.');
    else if (demo > cur) lines.unshift('You jogged more than your stage asks (' + FE.STAGES[cur - 1].label + '). It counts fully; progression still moves one stage at a time so the hip and tendons keep up.');
  }
  const two = FE.planTwoWeeks(S, today()).w1;
  lines.push('This week: ' + (two.done.run || 0) + ' run' + ((two.done.run || 0) === 1 ? '' : 's') + ' done (target ' + two.targets.run + '); the remaining days are re-planned around it — see Schedule.');
  S.coach.push({ role: 'co', text: 'Logged ' + (walk ? 'walk' : 'run') + ' on ' + (v.date === today() ? 'today' : D.label(v.date)) + ': ' + bits.join(' · ') + '.\n\n' + lines.join('\n\n'), at: now() });
  save(); location.hash = 'coach'; render(); toast('Saved');
}
function createPast(date, type, location, mod, minutes) {
  const c = ctxFor(date), loc = location || (c.location === 'hospital' ? 'home' : c.location);
  const w = FE.generate(S, type, Object.assign({}, c, { location: loc, minutes: type === 'run' ? (minutes || 90) : (minutes || 45), energy: 'normal', hip: 'green', forceRun: type === 'run', fiveK: date === FE.PROGRAM.race, cardioOverride: mod || undefined, extra: false }));
  const ns = { id: 's' + uid8(), date, type: w.type, planned: w.planned, template: w.template, title: w.title, status: 'draft', startedAt: now(), elapsedMs: 0, durationMin: minutes || null, hip: { before: null, during: null, after: null, flags: [] }, rpe: null, ctx: { location: loc, hip: 'green' }, items: w.items.filter(i => !i.warm).map(toLog), notes: '', updatedAt: now() };
  markAllDone(ns.items);
  if (minutes) { const cd = ns.items.find(i => i.kind === 'cardio'); if (cd) { cd.log.minutes = minutes; cd.minutes = minutes; ns.items = ns.items.filter(i => i.kind !== 'mob'); } }
  S.sessions[ns.id] = ns; ui.editId = ns.id;
  return ns;
}
function startSession() {
  const t = today(), w = workoutFor(t), c = ctxFor(t);
  const s = { id: 's' + uid8(), date: t, type: w.type, planned: w.planned, template: w.template, title: w.title, status: 'active', startedAt: now(), resumedAt: Date.now(), elapsedMs: 0, paused: false,
    hip: { before: null, during: null, after: null, flags: [] }, rpe: null, energy: null, notes: '', ctx: { location: c.location, minutes: c.minutes, energy: c.energy, hip: w.hip }, items: w.items.map(toLog), updatedAt: now() };
  S.sessions[s.id] = s; S.activeId = s.id; ui.editId = null;
  beep(0); save(); location.hash = 'workout'; render();
}
function finalize(s) {
  const iv = s.items.find(i => i.kind === 'intervals' && !i.skipped);
  const strDone = s.items.filter(i => i.kind === 'ex' && !i.skipped && !i.warm && (i.sets || []).some(x => x.done)).length;
  const cardioDone = s.items.some(i => i.kind === 'cardio' && !i.skipped && (i.done || +(i.log && i.log.minutes)));
  let hasRun = false;
  if (iv && iv.mode === 'free') { s.run = freeRunOf(iv); hasRun = (s.run.totalMin || 0) > 0; if (!hasRun) delete s.run; }
  else if (iv) {
    const L = iv.log; hasRun = (L.repsDone || 0) > 0 || (L.jogDoneMin || 0) > 0 || L.finished;
    s.run = { stage: iv.stage, mode: iv.mode, repsPlanned: iv.mode === 'intervals' ? iv.reps : null, repsFull: iv.repsFull || null, repsDone: L.repsDone || 0, jogSec: iv.jog || null, jogPlannedMin: iv.mode === 'continuous' ? iv.jogMin : null, jogDoneMin: +L.jogDoneMin || 0, finished: !!L.finished, event: !!iv.event, shortened: !!iv.shortened, mod: iv.mod, jogSpeed: L.jogSpeed, walkSpeed: L.walkSpeed, distance: L.distance, avgHR: L.avgHR };
    if (!hasRun) delete s.run;
  } else delete s.run;
  s.type = hasRun && strDone >= 3 ? 'combo' : hasRun ? 'run' : strDone >= 3 ? 'strength' : cardioDone ? 'cardio' : strDone ? 'strength' : 'mobility';
}
function summaryLines(s) {
  const lines = []; const t = s.date;
  const hipS = FE.hipStatus(S, today());
  if ((s.hip.flags || []).length) lines.push({ c: 'bad', t: 'Red-flag hip symptom logged. Stop provocative exercise; next sessions are in protect mode. If it persists or recurs, arrange an orthopedic/sports-medicine assessment.' });
  else if (hipS.level !== 'green') lines.push({ c: 'warn', t: 'Hip ' + hipS.level + ': ' + FE.HIP_COPY[hipS.level] });
  if (s.run) {
    const j = FE.evalStage(S, D.add(t, 0)).log.filter(x => x.id === s.id).pop();
    if (j) lines.push({ t: j.outcome === 'pending' ? 'Run looks on track. Tomorrow morning, log the hip check on Today — that confirms whether it counts toward the next stage.' : j.outcome === 'hold' ? 'This run holds your stage (' + j.reasons.join(', ') + '). That is normal.' : j.outcome === 'regress' ? 'Next run steps back one stage (' + j.reasons.join(', ') + '). Easier now beats injured later.' : 'Qualifying run.' + (j.advanced ? ' Next run moves up a stage.' : '') });
  }
  if (s.rpe != null && s.rpe >= 8) lines.push({ t: 'Effort ' + s.rpe + '/10 is high for this phase. Next session keeps loads the same.' });
  const two = FE.planTwoWeeks(S, today()); const nxt = Object.keys(two.plan).filter(d => d > today() && !['rest', 'past', 'done'].includes(two.plan[d].type)).sort()[0];
  if (nxt) lines.push({ t: 'Next: ' + TYPE_NAME[two.plan[nxt].type] + ' on ' + D.label(nxt) + '.' });
  return lines;
}

/* ---------------- events ---------------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'scrim') { if (e.target === b) closeSheet(); return; }
  const t = today();
  const s = curSession();
  const dd = b.dataset.d && /^\d{4}-\d{2}-\d{2}$/.test(b.dataset.d) ? b.dataset.d : t;
  const tmSet = (patch) => { S.todayMode[dd] = Object.assign({}, S.todayMode[dd] || {}, patch); for (const k of Object.keys(S.todayMode[dd])) if (S.todayMode[dd][k] == null || S.todayMode[dd][k] === false) delete S.todayMode[dd][k]; if (!Object.keys(S.todayMode[dd]).length) delete S.todayMode[dd]; save(); render(); };
  switch (a) {
    case 'tm': tmSet({ [b.dataset.k]: b.dataset.k === 'minutes' ? +b.dataset.v : b.dataset.v }); break;
    case 'tmt': { const k = b.dataset.k, cur = (S.todayMode[dd] || {})[k]; tmSet({ [k]: k === 'energy' ? (cur === 'low' ? null : 'low') : (cur ? null : true) }); break; }
    case 'tmReset': delete S.todayMode[dd]; save(); render(); break;
    case 'pickType': openSheet({ kind: 'preview', d: t }); break;
    case 'preview': openSheet({ kind: 'preview', d: b.dataset.d }); break;
    case 'editAvail': openSheet({ kind: 'day', d: b.dataset.d }); break;
    case 'type': tmSet({ sessionType: b.dataset.v === 'fivek' ? 'run' : (b.dataset.v || null), rest: b.dataset.v === 'rest' ? true : null, forceRun: b.dataset.v === 'run' || b.dataset.v === 'fivek' ? true : null, fiveK: b.dataset.v === 'fivek' ? true : null }); if (dd === t && !(ui.sheet && ui.sheet.kind === 'preview')) { closeSheet(); location.hash = 'today'; } else { toast((dd === t ? 'Today' : D.label(dd)) + ': ' + (TYPE_NAME[b.dataset.v] || 'plan')); window.scrollTo(0, 0); const sc = document.querySelector('.sheet'); if (sc) sc.scrollTop = 0; } break;
    case 'start': if (active()) { location.hash = 'workout'; return; } startSession(); break;
    case 'scale': {
      const k = b.dataset.k, v = +b.dataset.v;
      if (k === 'morning') { ui.morning.pain = v; render(); }
      else if (k === 'hipBefore' || k === 'hipDuring' || k === 'hipAfter') { s.hip[{ hipBefore: 'before', hipDuring: 'during', hipAfter: 'after' }[k]] = v; touch(s); save(); render(); }
      else if (k === 'fRpe') { ui.sheet.f.rpe = v; renderSheet(); } else if (k === 'fHip') { ui.sheet.f.hipAfter = v; renderSheet(); }
      else if (k === 'hc') { ui.sheet.m.pain = v; renderSheet(); }
      break;
    }
    case 'mflag': { const f = ui.morning.flags, v = b.dataset.v; ui.morning.flags = f.includes(v) ? f.filter(x => x !== v) : f.concat(v); render(); break; }
    case 'saveMorning': if (ui.morning.pain == null) return; S.checks[t] = { pain: ui.morning.pain, flags: ui.morning.flags, at: now() }; ui.morning = null; save(); render(); toast('Hip check saved'); break;
    case 'hipCheck': openSheet({ kind: 'hipcheck', m: { date: t, pain: (S.checks[t] || {}).pain ?? null, flags: ((S.checks[t] || {}).flags || []).slice() } }); break;
    case 'hcflag': { const m = ui.sheet.m, v = b.dataset.v; m.flags = m.flags.includes(v) ? m.flags.filter(x => x !== v) : m.flags.concat(v); renderSheet(); break; }
    case 'hcSave': { const m = ui.sheet.m; m.date = $('#hcDate').value || t; if (m.pain == null) return; S.checks[m.date] = { pain: m.pain, flags: m.flags, at: now() }; save(); closeSheet(); render(); toast('Hip check saved'); break; }
    case 'day': openSheet({ kind: 'day', d: b.dataset.d }); break;
    case 'pat': openSheet({ kind: 'pat', d: +b.dataset.d }); break;
    case 'sv': ui.sheet.v[b.dataset.k] = b.dataset.k === 'minutes' || b.dataset.k === 'n' ? +b.dataset.v : b.dataset.v; if (b.dataset.k === 'status' && b.dataset.v === 'postcall' && ui.sheet.v.minutes > 30) ui.sheet.v.minutes = 20; renderSheet(); break;
    case 'saveDay': {
      const sh = ui.sheet, v = sh.v;
      if (sh.kind === 'pat') { S.pattern[sh.d] = { status: v.status, minutes: v.minutes, location: v.location }; S.patternSet = true; }
      else for (let k = 0; k < (v.n || 1); k++) S.days[D.add(sh.d, k)] = { status: v.status, minutes: v.minutes, location: v.location };
      if (sh.kind === 'day' && sh.d === t) { const tm = S.todayMode[t]; if (tm) { delete tm.minutes; delete tm.location; } }
      S.patternSet = S.patternSet || sh.kind === 'day';
      save(); closeSheet(); render(); toast('Plan updated'); break;
    }
    case 'clearDay': delete S.days[ui.sheet.d]; save(); closeSheet(); render(); break;
    case 'pause': if (s.paused) { s.paused = false; s.resumedAt = Date.now(); } else { s.elapsedMs += Date.now() - s.resumedAt; s.paused = true; } touch(s); save(); render(); break;
    case 'step': {
      const it = s.items[+b.dataset.i], j = +b.dataset.j, k = b.dataset.k, d = +b.dataset.d;
      const tgt = j >= 0 ? it.sets[j] : it.log;
      tgt[k] = Math.max(0, Math.round(((+tgt[k] || 0) + d) * 10) / 10);
      if (j >= 0 && k === 'weight') for (let q = j + 1; q < it.sets.length; q++) if (!it.sets[q].done) it.sets[q].weight = tgt[k];
      touch(s); save(); render(); break;
    }
    case 'setDone': {
      const it = s.items[+b.dataset.i], st = it.sets[+b.dataset.j]; st.done = !st.done; touch(s); save();
      if (st.done && !ui.editId && it.rest) { ui.rest = { end: Date.now() + it.rest * 1000 }; }
      render(); break;
    }
    case 'allSets': { const it = s.items[+b.dataset.i]; it.sets.forEach(x => x.done = true); touch(s); save(); if (!ui.editId && it.rest) ui.rest = { end: Date.now() + it.rest * 1000 }; render(); break; }
    case 'quickAll': { markAllDone(s.items); if (!s.paused) { s.elapsedMs += Date.now() - s.resumedAt; s.resumedAt = Date.now(); } touch(s); save(); render(); openSheet({ kind: 'finish', f: { rpe: null, energy: null, hipAfter: null, flags: [], dur: Math.max(1, Math.round(s.elapsedMs / 60e3)), notes: '' } }); break; }
    case 'addSet': { const it = s.items[+b.dataset.i], l = it.sets[it.sets.length - 1] || {}; it.sets.push({ reps: l.reps ?? it.reps, secs: l.secs ?? it.secs, weight: l.weight ?? null, done: false }); touch(s); save(); render(); break; }
    case 'skip': { const it = s.items[+b.dataset.i]; it.skipped = !it.skipped; touch(s); save(); render(); break; }
    case 'itemDone': { const it = s.items[+b.dataset.i]; it.done = !it.done; touch(s); save(); render(); break; }
    case 'info': openSheet({ kind: 'info', i: +b.dataset.i }); break;
    case 'replace': openSheet({ kind: 'replace', i: +b.dataset.i }); break;
    case 'rloc': ui.sheet.loc = b.dataset.v; renderSheet(); break;
    case 'rpick': {
      const it = s.items[ui.sheet.i], ex = FE.byId[b.dataset.v];
      const n = toLog({ kind: 'ex', exId: ex.id, name: ex.name, pat: ex.pat, targetSets: it.targetSets, reps: ex.reps || null, secs: ex.secs || null, side: !!ex.side, rest: ex.rest, cue: ex.cue, hipNote: ex.hipNote, hipLevel: ex.hip, demo: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(ex.name + ' exercise form'), load: FE.loadSuggestion(S, ex, { hip: (s.ctx && s.ctx.hip) || 'green' }) });
      n.replacedFrom = it.exId; s.items[ui.sheet.i] = n; touch(s); save(); closeSheet(); render(); toast('Replaced with ' + ex.name); break;
    }
    case 'rmod': {
      const i = ui.sheet.i, it = s.items[i], m = b.dataset.v, c = FE.CARDIO[m];
      if (c.run && it.kind === 'intervals') { it.mod = m; it.name = c.name + ' · Stage ' + it.stage; }
      else if (c.run) { const w = FE.generate(S, 'run', Object.assign({}, ctxFor(s.date), { location: m === 'outdoor' ? 'outdoor' : 'gym', cardioOverride: m, minutes: (s.ctx && s.ctx.minutes) || 45 })); const iv = w.items.find(x => x.kind === 'intervals'); if (iv) s.items[i] = Object.assign(toLog(iv), { replacedFrom: it.mod }); }
      else { const mins = it.kind === 'intervals' ? Math.max(20, it.totalMin) : it.minutes; s.items[i] = Object.assign(toLog({ kind: 'cardio', mod: m, name: c.name, minutes: mins, intensity: 'Easy aerobic: effort 3–4/10', note: (c.note || '') + (it.kind === 'intervals' ? ' Counts as cardio, not as a run — your stage holds.' : '') }), { replacedFrom: it.mod }); }
      touch(s); save(); closeSheet(); render(); break;
    }
    case 'exclude': { const it = s.items[ui.sheet.i]; if (!S.exclusions.includes(it.exId)) S.exclusions.push(it.exId); save(); toast(it.name + ' excluded'); renderSheet(); break; }
    case 'unexclude': S.exclusions = S.exclusions.filter(x => x !== b.dataset.v); save(); renderSheet(); break;
    case 'addEx': openSheet({ kind: 'add' }); break;
    case 'addPick': { const ex = FE.byId[b.dataset.v]; s.items.push(toLog({ kind: 'ex', exId: ex.id, name: ex.name, pat: ex.pat, targetSets: 2, reps: ex.reps || null, secs: ex.secs || null, side: !!ex.side, rest: ex.rest, cue: ex.cue, hipNote: ex.hipNote, hipLevel: ex.hip, demo: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(ex.name + ' exercise form'), load: FE.loadSuggestion(S, ex, {}), added: true })); touch(s); save(); closeSheet(); render(); break; }
    case 'addMod': { const c = FE.CARDIO[b.dataset.v]; s.items.push(toLog({ kind: 'cardio', mod: b.dataset.v, name: c.name, minutes: 15, intensity: 'Easy aerobic', note: c.note || '', added: true })); touch(s); save(); closeSheet(); render(); break; }
    case 'addCustom': { const n = ($('#customEx').value || '').trim(); if (!n) return; s.items.push({ kind: 'ex', exId: null, name: n.slice(0, 60), custom: true, targetSets: 2, reps: 10, secs: null, rest: 60, cue: 'Custom exercise.', hipNote: '', load: '', demo: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(n), sets: [{ reps: 10, weight: null, done: false }, { reps: 10, weight: null, done: false }], added: true }); touch(s); save(); closeSheet(); render(); break; }
    case 'fin5k': { const it = s.items[+b.dataset.i]; it.log.finished = b.dataset.v === '1'; touch(s); save(); render(); break; }
    case 'tStart': { const it = s.items[+b.dataset.i]; it.log.timer = { t0: Date.now(), paused: null }; beep(1); keepAwake(); touch(s); save(); render(); break; }
    case 'tPause': { const T = s.items[+b.dataset.i].log.timer; if (T.paused != null) { T.t0 = Date.now() - T.paused; T.paused = null; keepAwake(); } else T.paused = Date.now() - T.t0; touch(s); save(); render(); break; }
    case 'tSkip': { const it = s.items[+b.dataset.i], st = timerState(it); if (st && !st.done) { const shift = st.left + 5; if (it.log.timer.paused != null) it.log.timer.paused += shift; else it.log.timer.t0 -= shift; } touch(s); save(); tick(); render(); break; }
    case 'tReset': { const it = s.items[+b.dataset.i]; it.log.timer = null; delete lastPhase[s.id + b.dataset.i]; touch(s); save(); render(); break; }
    case 'restT': ui.rest = { end: Date.now() + (+b.dataset.v) * 1000 }; renderRest(); break;
    case 'restAdd': if (ui.rest) ui.rest.end += 15000; tick(); break;
    case 'restSkip': ui.rest = null; renderRest(); break;
    case 'finish': { if (!s.paused) { s.elapsedMs += Date.now() - s.resumedAt; s.resumedAt = Date.now(); } openSheet({ kind: 'finish', f: { rpe: null, energy: null, hipAfter: null, flags: [], dur: Math.max(1, Math.round(s.elapsedMs / 60e3)), notes: '' } }); break; }
    case 'fv': ui.sheet.f[b.dataset.k] = +b.dataset.v; renderSheet(); break;
    case 'fflag': { const f = ui.sheet.f, v = b.dataset.v; f.flags = f.flags.includes(v) ? f.flags.filter(x => x !== v) : f.flags.concat(v); renderSheet(); break; }
    case 'finishSave': {
      const f = ui.sheet.f; if (f.rpe == null || f.hipAfter == null) return;
      f.dur = $('#fDur').value; f.notes = $('#fNote').value;
      s.rpe = f.rpe; s.energy = f.energy; s.hip.after = f.hipAfter; s.hip.flags = f.flags; s.durationMin = f.dur === '' ? null : +f.dur; s.notes = f.notes; s.status = 'completed'; s.endedAt = now();
      finalize(s); touch(s); S.activeId = null; ui.rest = null;
      if (wake) { try { wake.release(); } catch (er) {} }
      if (S.todayMode[s.date]) { for (const k of ['sessionType', 'extra', 'forceRun', 'fiveK']) delete S.todayMode[s.date][k]; if (!Object.keys(S.todayMode[s.date]).length) delete S.todayMode[s.date]; }
      save(); openSheet({ kind: 'summary', lines: summaryLines(s) }); location.hash = 'today'; break;
    }
    case 'discard': openSheet({ kind: 'confirm', title: 'Discard this workout?', body: 'Everything logged in this session will be removed.', yes: 'Discard', run: () => { S.sessions[s.id] = { id: s.id, date: s.date, deleted: true, updatedAt: now() }; S.activeId = null; ui.rest = null; } }); break;
    case 'edit': ui.editId = b.dataset.id; closeSheet(); location.hash = 'workout'; render(); window.scrollTo(0, 0); break;
    case 'doneEdit': finalize(s); s.status = 'completed'; touch(s); ui.editId = null; save(); location.hash = 'progress'; render(); toast('Saved'); break;
    case 'delSession': openSheet({ kind: 'confirm', title: 'Delete this workout?', body: 'It will be removed from your history and progress.', yes: 'Delete', run: () => { S.sessions[s.id] = { id: s.id, date: s.date, deleted: true, updatedAt: now() }; ui.editId = null; location.hash = 'progress'; } }); break;
    case 'confirmYes': { const r = ui.sheet.run; ui.sheet = null; r(); save(); render(); break; }
    case 'logPast': openSheet({ kind: 'past' }); break;
    case 'pv': ui.sheet.v[b.dataset.k] = b.dataset.v; renderSheet(); break;
    case 'qv': { qSync(); const v = ui.sheet.v; v[b.dataset.k] = v[b.dataset.k] === b.dataset.v && b.dataset.k === 'pattern' ? null : b.dataset.v; renderSheet(); break; }
    case 'qscale': { qSync(); ui.sheet.v[b.dataset.k] = +b.dataset.v; renderSheet(); break; }
    case 'qflag': { qSync(); const v = ui.sheet.v, f = b.dataset.v; v.flags = v.flags.includes(f) ? v.flags.filter(x => x !== f) : v.flags.concat(f); renderSheet(); break; }
    case 'qSave': { qSync(); const v = ui.sheet.v, miss = [];
      if (!(v.minutes > 0)) miss.push('minutes'); if (v.kind === 'run' && !v.pattern) miss.push('how much you jogged'); if (v.rpe == null) miss.push('effort'); if (v.hipDuring == null) miss.push('hip');
      if (miss.length) { toast('Add ' + miss.join(', ')); break; }
      saveQuick(v, ui.sheet.from); break; }
    case 'pastCreate': {
      const v = ui.sheet.v; v.date = $('#pDate').value || t;
      if (v.type === 'run') { openQuick(v.date, 'run', { surface: v.location === 'outdoor' ? 'outdoor' : 'treadmill' }, 'workout'); break; }
      createPast(v.date, v.type, v.location); save(); closeSheet(); location.hash = 'workout'; render(); toast('Adjust what you actually did, then Save'); break;
    }
    case 'setStage': openSheet({ kind: 'stage' }); break;
    case 'stagePick': S.stageOverrides = (S.stageOverrides || []).filter(o => o.date !== t).concat({ date: t, stage: +b.dataset.v }); save(); closeSheet(); render(); break;
    case 'stageClear': S.stageOverrides = []; save(); closeSheet(); render(); break;
    case 'settings': openSheet({ kind: 'settings' }); break;
    case 'heq': { const v = b.dataset.v, h = S.settings.homeEquip; S.settings.homeEquip = h.includes(v) ? h.filter(x => x !== v) : h.concat(v); save(); renderSheet(); render(); break; }
    case 'rmodPref': S.settings.runModality = b.dataset.v; save(); renderSheet(); render(); break;
    case 'export': doExport(); break;
    case 'copyData': navigator.clipboard.writeText(JSON.stringify(S)).then(() => toast('Copied all data'), () => toast('Copy blocked — use Export')); break;
    case 'pasteImport': importText($('#pasteData').value); break;
    case 'resetAll': openSheet({ kind: 'confirm', title: 'Reset everything?', body: 'All workouts, schedule and settings on this device' + (cloud ? ' and in your synced copy' : '') + ' return to the starting state. Export a backup first if unsure.', yes: 'Reset', run: () => { const keepCoreAt = now(); S = FE.seedState(); S.coreAt = keepCoreAt; migrate(); for (const id of Object.keys(pushedSessionIds())) if (!S.sessions[id]) S.sessions[id] = { id, date: pushedSessionIds()[id], deleted: true, updatedAt: now() }; lastCore = ''; } }); break;
    case 'cq': askCoach(b.dataset.v); break;
    case 'capply': { const m = S.coach[+b.dataset.k], ac = m.actions[+b.dataset.j]; applyAction(ac.act); m.resolved = true; if (ac.act.type === 'logPast' && ac.act.quick) { save(); render(); break; } if (ac.act.type === 'logPast') { S.coach.push({ role: 'co', text: 'Opened it for you — check the details, then Save.', at: now() }); save(); location.hash = 'workout'; render(); toast('Adjust what you actually did, then Save'); break; } S.coach.push({ role: 'co', text: 'Done — ' + ac.label.toLowerCase() + '. Today and Schedule are updated.', at: now() }); save(); render(); break; }
    case 'cdismiss': S.coach[+b.dataset.k].resolved = true; save(); render(); break;
    case 'close': closeSheet(); render(); break;
  }
});
function pushedSessionIds() { const out = {}; for (const [k, js] of Object.entries(pushed)) if (k.startsWith('sess-')) { try { for (const [id, s] of Object.entries(JSON.parse(js).items || {})) out[id] = s.date; } catch (e) {} } return out; }
document.addEventListener('change', e => {
  const el = e.target, k = el.dataset.ch;
  if (el.id === 'importFile' && el.files[0]) { el.files[0].text().then(importText); return; }
  if (!k) return;
  if (k === 'maxhr') { const v = parseInt(el.value, 10); if (v > 100 && v < 230) { S.profile.maxHR = v; save(); } return; }
  const s = curSession(); if (!s) return;
  const num = v => v === '' ? null : (isNaN(+v) ? v : +v);
  if (k === 'set') { const it = s.items[+el.dataset.i]; it.sets[+el.dataset.j][el.dataset.k] = num(el.value); }
  else if (k === 'log') { const it = s.items[+el.dataset.i]; it.log[el.dataset.k] = num(el.value); }
  else if (k === 'sdate' && el.value) s.date = el.value;
  else if (k === 'stitle') s.title = el.value.slice(0, 80);
  else if (k === 'sdur') s.durationMin = num(el.value);
  else if (k === 'srpe') { const v = num(el.value); s.rpe = v == null ? null : Math.max(0, Math.min(10, v)); }
  touch(s); save();
});
document.addEventListener('submit', e => { if (e.target.dataset.form === 'coach') { e.preventDefault(); const i = $('#cin'); askCoach(i.value); } });
window.addEventListener('hashchange', () => { if (location.hash !== '#workout') { const e = ui.editId && S.sessions[ui.editId]; if (e && e.status === 'draft') { S.sessions[e.id] = { id: e.id, date: e.date, deleted: true, updatedAt: now() }; save(); } ui.editId = null; } render(); window.scrollTo(0, 0); });

async function doExport() {
  const data = JSON.stringify(S, null, 1), name = 'stride-backup-' + today() + '.json';
  try {
    const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
    if (dl) { await dl.save({ filename: name, data }); toast('Backup saved'); return; }
  } catch (e) { if (e && e.code) { toast('Download declined — use Copy data'); return; } }
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('Backup downloaded'); }
  catch (e) { toast('Download blocked — use Copy data'); }
}
function importText(txt) {
  let d; try { d = JSON.parse(txt); } catch (e) { toast('That is not valid backup data'); return; }
  if (!d || typeof d !== 'object' || !d.sessions || typeof d.sessions !== 'object') { toast('Backup is missing workout data'); return; }
  openSheet({ kind: 'confirm', title: 'Import backup?', body: 'Merge keeps the newer version of each workout and adds missing ones. Your schedule and settings are replaced by the backup\'s.', yes: 'Merge import', run: () => {
    const sess = S.sessions;
    for (const [id, s] of Object.entries(d.sessions)) { if (!s || typeof s !== 'object' || typeof s.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.date)) continue; if (!sess[id] || (s.updatedAt || '') >= (sess[id].updatedAt || '')) sess[id] = s; }
    const keep = ['profile', 'settings', 'pattern', 'days', 'exclusions', 'stageOverrides', 'patternSet'];
    for (const k of keep) if (d[k] != null) S[k] = d[k];
    for (const [dt, c] of Object.entries(d.checks || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && c && (!S.checks[dt] || (c.at || '') >= (S.checks[dt].at || ''))) S.checks[dt] = c;
    migrate(); toast('Imported');
  } });
}

/* ---------------- boot ---------------- */
cleanTodayModes();
render();
setInterval(tick, 250);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); if (active()) keepAwake(); } });
initCloud();
if ('serviceWorker' in navigator && location.protocol === 'https:' && !/claude|anthropic/.test(location.hostname)) { try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {} }
window.__stride = { get S() { return S; }, render, save };
}

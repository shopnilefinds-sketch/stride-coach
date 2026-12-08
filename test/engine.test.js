const FE = require('../engine.js');
const assert = require('assert');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, '\n   ', e.message); } }
const clone = o => JSON.parse(JSON.stringify(o));
const S0 = FE.seedState();
const T = '2026-12-01';
function runS(date, stage, o = {}) {
  const st = FE.STAGES[stage - 1];
  return Object.assign({ id: 'r' + date, date, type: 'run', status: 'completed', rpe: 5, hip: { before: 0, during: 1, after: 1, flags: [] },
    run: { stage, mode: st.mode, repsPlanned: st.reps, repsDone: st.reps, jogPlannedMin: st.jog / 60, jogDoneMin: st.jog / 60 } }, o);
}
function add(s, ...ss) { s = clone(s); ss.forEach(x => s.sessions[x.id] = x); return s; }

t('program week + cap', () => { assert.equal(FE.programWeek('2026-12-01'), 1); assert.equal(FE.programWeek('2026-12-08'), 2); assert.equal(FE.programWeek('2027-01-31'), 9); assert.equal(FE.stageCap('2027-01-19'), 9); assert.equal(FE.stageCap('2026-12-10'), 2); });
t('seed: day 1 counted as strength, today done', () => { const p = FE.planWeek(S0, T); assert.equal(p.plan[T].type, 'done'); assert.equal(p.done.strength, 1); });
t('week 1 plan: 3 runs not on consecutive days, no strength next day', () => {
  const p = FE.planWeek(S0, '2026-12-02', { today: '2026-12-02' });
  const types = Object.entries(p.plan).filter(([d]) => d >= '2026-12-02').map(([d, v]) => [d, v.type]);
  const runs = types.filter(([, t]) => t === 'run' || t === 'combo').map(([d]) => d);
  console.log('     ', types.map(x => x.join(':')).join(' '));
  assert.equal(runs.length, 3);
  for (let i = 1; i < runs.length; i++) assert.ok(FE.D.diff(runs[i - 1], runs[i]) >= 2, 'runs spaced');
  assert.notEqual(p.plan['2026-12-02'].type, 'strength');
});
t('call + post-call: no run/strength on post-call day', () => {
  const s = clone(S0); s.days['2026-12-03'] = { status: 'call', minutes: 30, location: 'gym' };
  const info = FE.dayInfo(s, '2026-12-04'); assert.equal(info.status, 'postcall'); assert.ok(info.minutes <= 30);
  const p = FE.planWeek(s, '2026-12-02', { today: '2026-12-02' });
  assert.ok(['rest', 'mobility', 'cardio'].includes(p.plan['2026-12-04'].type), p.plan['2026-12-04'].type);
});
t('missed workouts: plan rebalances without back-to-back runs and without cramming', () => {
  // it's Friday Dec 4, nothing done since Tue
  const p = FE.planWeek(S0, '2026-12-04', { today: '2026-12-04' });
  const tl = ['2026-12-04', '2026-12-05', '2026-12-06'].map(d => p.plan[d].type);
  console.log('      Fri-Sun:', tl.join(','), 'dropped:', p.dropped.join(','));
  for (let i = 1; i < tl.length; i++) assert.ok(!(/run|combo/.test(tl[i]) && /run|combo/.test(tl[i - 1])), 'no consecutive runs');
});
t('changing schedule changes plan (0 min day becomes rest)', () => {
  const s = clone(S0); s.days['2026-12-02'] = { status: 'work', minutes: 0, location: 'gym' };
  const p = FE.planWeek(s, '2026-12-02', { today: '2026-12-02' }); assert.equal(p.plan['2026-12-02'].type, 'rest');
});
t('travel: location defaults to home', () => { const s = clone(S0); s.days['2026-12-05'] = { status: 'travel', minutes: 30 }; assert.equal(FE.dayInfo(s, '2026-12-05').location, 'home'); });
t('stage: two qualifying runs w/ morning checks advance; calendar caps', () => {
  let s = add(S0, runS('2026-12-02', 1), runS('2026-12-04', 1)); s.checks['2026-12-03'] = { pain: 0 }; s.checks['2026-12-05'] = { pain: 0 };
  let ev = FE.evalStage(s, '2026-12-06'); assert.equal(ev.stage, 1, 'capped in week 1'); assert.equal(ev.wins, 2);
  ev = FE.evalStage(s, '2026-12-08'); assert.equal(ev.stage, 2, 'unlocks in week 2');
});
t('stage: pending without next-morning check', () => {
  const s = add(S0, runS('2026-12-08', 1)); const ev = FE.evalStage(s, '2026-12-08'); assert.ok(ev.pending); assert.equal(ev.wins, 0);
});
t('stage: hip pain 4 regresses', () => {
  let s = add(S0, runS('2026-12-08', 1), runS('2026-12-10', 1), runS('2026-12-15', 2, { hip: { before: 0, during: 4, after: 3, flags: [] } }));
  s.checks['2026-12-09'] = { pain: 0 }; s.checks['2026-12-11'] = { pain: 0 };
  const ev = FE.evalStage(s, '2026-12-16'); assert.equal(ev.stage, 1);
});
t('stage: high RPE holds/regresses, missing RPE holds', () => {
  let s = add(S0, runS('2026-12-08', 1, { rpe: null }), runS('2026-12-10', 1, { rpe: 7 })); s.checks['2026-12-09'] = { pain: 0 }; s.checks['2026-12-11'] = { pain: 0 };
  const ev = FE.evalStage(s, '2026-12-14'); assert.equal(ev.stage, 1); assert.equal(ev.wins, 0);
});
t('stage: 10+ day gap steps back', () => {
  let s = add(S0, runS('2026-12-08', 1), runS('2026-12-10', 1), runS('2026-12-15', 2), runS('2026-12-17', 2));
  ['2026-12-09', '2026-12-11', '2026-12-16', '2026-12-18'].forEach(d => s.checks[d] = { pain: 0 });
  assert.equal(FE.evalStage(s, '2026-12-22').stage, 3);
  const ev = FE.evalStage(s, '2026-12-30'); assert.equal(ev.stage, 2); assert.ok(ev.gapNote);
});
t('hip status: amber, red, assessment', () => {
  const s = clone(S0); s.checks['2026-12-05'] = { pain: 3 }; assert.equal(FE.hipStatus(s, '2026-12-06').level, 'amber');
  s.checks['2026-12-06'] = { pain: 2, flags: ['catching/locking'] }; assert.equal(FE.hipStatus(s, '2026-12-06').level, 'red');
  s.checks['2026-12-08'] = { pain: 2, flags: ['limping'] }; assert.ok(FE.hipStatus(s, '2026-12-08').assess);
  assert.equal(FE.hipStatus(s, '2026-12-14').level, 'green');
});
t('hip red: planner removes runs; generator removes lower-body loading', () => {
  const s = clone(S0); s.checks['2026-12-02'] = { pain: 6 };
  const p = FE.planWeek(s, '2026-12-02', { today: '2026-12-02' });
  assert.ok(!Object.values(p.plan).some(v => v.type === 'run' || v.type === 'combo'));
  const w = FE.generate(s, 'strength', { date: '2026-12-02', location: 'gym', minutes: 45, hip: 'red' });
  assert.ok(w.items.every(i => i.kind !== 'ex' || !['squat', 'hinge', 'single', 'abd'].includes(i.pat)), w.items.map(i => i.name).join());
});
t('run generation stage 1 at gym = treadmill intervals 8 reps', () => {
  const w = FE.generate(S0, 'run', { date: '2026-12-02', location: 'gym', minutes: 45, hip: 'green' });
  const r = w.items.find(i => i.kind === 'intervals'); assert.equal(r.reps, 8); assert.equal(r.mod, 'treadmill'); assert.ok(!r.shortened);
  console.log('      est', w.est, 'min:', w.items.map(i => i.name).join(' | '));
});
t('run with 20 min is shortened (no progression credit)', () => {
  const w = FE.generate(S0, 'run', { date: '2026-12-02', location: 'gym', minutes: 20, hip: 'green' }); const r = w.items.find(i => i.kind === 'intervals'); assert.ok(r.shortened); assert.ok(w.est <= 22, 'est ' + w.est);
});
t('hip amber converts run to low-impact cardio', () => { const w = FE.generate(S0, 'run', { date: '2026-12-02', location: 'gym', minutes: 45, hip: 'amber' }); assert.equal(w.type, 'cardio'); assert.ok(!w.items.some(i => i.kind === 'intervals')); });
t('post-call low energy defers run', () => { const w = FE.generate(S0, 'run', { date: '2026-12-02', location: 'gym', minutes: 20, energy: 'low', hip: 'green' }); assert.equal(w.type, 'cardio'); });
t('strength fits time budgets 10/20/30/45/60', () => {
  for (const m of [10, 20, 30, 45, 60]) { const w = FE.generate(S0, 'strength', { date: '2026-12-03', location: 'gym', minutes: m, hip: 'green' }); console.log('      ' + m + ' min -> est ' + w.est + ' (' + w.items.length + ' items) ' + w.title); assert.ok(w.est <= m + 3, m + ' -> ' + w.est); assert.ok(w.items.length >= 3); }
});
t('home strength substitutes machines (no machine/cable items)', () => {
  const w = FE.generate(S0, 'strength', { date: '2026-12-03', location: 'home', minutes: 45, hip: 'green' });
  for (const i of w.items.filter(i => i.kind === 'ex')) { const e = FE.byId[i.exId]; assert.ok(!e.eq.includes('machine') && !e.eq.includes('cable'), i.name); }
  console.log('      home:', w.items.map(i => i.name).join(' | '));
});
t('template alternates A -> B after day 1', () => { const w = FE.generate(S0, 'strength', { date: '2026-12-03', location: 'gym', minutes: 45, hip: 'green' }); assert.equal(w.template, 'B'); });
t('substitution: chest press home alternatives, keeps objective', () => {
  const a = FE.alternatives(S0, 'machine_chest_press', { location: 'home', hip: 'green' }); assert.ok(a.length >= 2); assert.ok(a.every(x => x.pat === 'push'));
  const b = FE.alternatives(S0, 'seated_cable_row', { location: 'home', hip: 'green' }).map(x => x.id); assert.ok(b.includes('band_row'));
  const c = FE.alternatives(S0, 'forearm_plank', { location: 'home', hip: 'green' }).map(x => x.id); assert.ok(c.includes('elevated_plank'));
  const d = FE.alternatives(S0, 'machine_abd', { location: 'home', hip: 'green' }).map(x => x.id); assert.ok(d.includes('standing_abd'));
});
t('exclusions respected in generation + alternatives', () => {
  const s = clone(S0); s.exclusions.push('step_up');
  const w = FE.generate(s, 'strength', { date: '2026-12-03', location: 'gym', minutes: 45, hip: 'green' }); assert.ok(!w.items.some(i => i.exId === 'step_up'));
  assert.ok(!FE.alternatives(s, 'split_squat', { location: 'gym', hip: 'green' }).some(x => x.id === 'step_up'));
});
t('load suggestion progresses after all reps at top with RPE<=7', () => {
  const s = clone(S0); const d1 = s.sessions['s-2026-12-01-day1']; d1.rpe = 6; d1.items.find(i => i.exId === 'machine_chest_press').sets.forEach(x => x.weight = 50);
  const sug = FE.loadSuggestion(s, FE.byId.machine_chest_press, { date: '2026-12-03', hip: 'green' }); assert.ok(/60 lb/.test(sug), sug);
  const sug2 = FE.loadSuggestion(s, FE.byId.machine_chest_press, { date: '2026-12-03', hip: 'amber' }); assert.ok(/Repeat/.test(sug2), sug2);
});
t('coach intents', () => {
  const r1 = FE.coachReply(S0, 'I was on call last night and only have 20 minutes', '2026-12-02'); assert.ok(r1.intents.postcall && r1.intents.minutes === 20); assert.equal(r1.actions[0].act.patch.energy, 'low');
  const r2 = FE.coachReply(S0, "I can't go to the gym today", '2026-12-02'); assert.equal(r2.actions[0].act.patch.location, 'home');
  const r3 = FE.coachReply(S0, 'The treadmill is occupied', '2026-12-02'); assert.ok(r3.actions.some(a => a.act.patch && a.act.patch.cardioOverride === 'outdoor'));
  const r4 = FE.coachReply(S0, 'My hip is uncomfortable today', '2026-12-02'); assert.ok(r4.actions[0].act.patch.hip);
  const r4b = FE.coachReply(S0, 'sharp groin pain and my hip is catching', '2026-12-02'); assert.ok(/assessment/.test(r4b.text));
  const r5 = FE.coachReply(S0, 'I feel good and want to do a little more', '2026-12-02'); assert.ok(r5.actions[0].act.patch.extra);
  const r6 = FE.coachReply(S0, 'I am traveling for three days', '2026-12-02'); assert.ok(r6.actions.some(a => a.act.type === 'range' && a.act.days === 3));
  const r7 = FE.coachReply(S0, 'I missed my last two workouts', '2026-12-04'); assert.ok(/No penalty/.test(r7.text));
  const r8 = FE.coachReply(S0, 'What should I do today?', '2026-12-02'); assert.ok(/Today:/.test(r8.text));
  const r9 = FE.coachReply(S0, 'Am I progressing toward my 5K?', '2026-12-02'); assert.ok(/stage 1 of 9/.test(r9.text));
  console.log('      sample:', r1.text.slice(0, 140).replace(/\n/g, ' '), '…');
});
t('two-week plan exists for 14 days', () => { const p = FE.planTwoWeeks(S0, '2026-12-02'); assert.ok(Object.keys(p.plan).length >= 13); });
t('plan speed (worst-case 7 free days)', () => { const s = clone(S0); s.sessions = {}; const t0 = Date.now(); for (let i = 0; i < 5; i++) FE.planWeek(s, '2026-12-07', { today: '2026-12-07' }); const ms = (Date.now() - t0) / 5; console.log('      ' + ms.toFixed(1) + ' ms/plan'); assert.ok(ms < 400); });

t('review: completed shortened run does not regress', () => {
  const r = runS('2026-12-08', 1); r.run.repsPlanned = 4; r.run.repsDone = 4; r.run.shortened = true;
  const s = add(S0, r); s.checks['2026-12-09'] = { pain: 0 }; const j = FE.evalStage(s, '2026-12-10').log.pop(); assert.equal(j.outcome, 'hold', JSON.stringify(j));
});
t('review: stage 9 with <45 min or recent 5K -> stage-8 run', () => {
  const s = clone(S0); s.stageOverrides = [{ date: '2027-01-18', stage: 9 }];
  const w = FE.generate(s, 'run', { date: '2027-01-20', location: 'gym', minutes: 30, hip: 'green' }); const r = w.items.find(i => i.kind === 'intervals'); assert.equal(r.mode, 'continuous'); assert.ok(w.est <= 33, w.est);
  const w2 = FE.generate(s, 'run', { date: '2027-01-20', location: 'gym', minutes: 60, hip: 'green' }); assert.equal(w2.items.find(i => i.kind === 'intervals').mode, '5k');
});
t('review: negations + no fabricated pain', () => {
  assert.ok(!FE.parseCoach("I don't feel good").more); assert.ok(FE.parseCoach("I don't feel good").low);
  assert.ok(!FE.parseCoach('no hip pain, feel fine').hip);
  const r = FE.coachReply(S0, 'hip stiff after a long night', '2026-12-02'); assert.ok(!/Stop provocative/.test(r.text)); assert.ok(!r.actions.some(a => a.act.type === 'check'));
  assert.ok(FE.parseCoach("I'm on call tonight").precall && !FE.parseCoach("I'm on call tonight").postcall);
  assert.ok(!FE.parseCoach('I will go right away').travel); assert.ok(!FE.parseCoach('parking was full').outdoor);
  assert.ok(!FE.parseCoach('I already ran').progress); assert.equal(FE.parseCoach('I have 2 hours').minutes, 120);
});
t('review: stable baseline 3 stays green; high pre-pain counts', () => {
  const s = clone(S0); for (const d of ['2026-12-02', '2026-12-04', '2026-12-06']) s.sessions['x' + d] = { id: 'x' + d, date: d, type: 'strength', status: 'completed', hip: { before: 3, during: 3, after: 3, flags: [] }, items: [] };
  assert.equal(FE.hipStatus(s, '2026-12-06').level, 'green');
  s.sessions.y = { id: 'y', date: '2026-12-07', type: 'strength', status: 'completed', hip: { before: 8, flags: [] }, items: [] }; assert.equal(FE.hipStatus(s, '2026-12-07').level, 'red');
});
t('review: continuous run respects small budget', () => { const s = clone(S0); s.stageOverrides = [{ date: '2026-12-01', stage: 7 }]; const w = FE.generate(s, 'run', { date: '2026-12-20', location: 'gym', minutes: 15, hip: 'green' }); assert.ok(w.est <= 15, w.est); });
t('review: amber mobility excludes windshield wipers', () => { const w = FE.generate(S0, 'mobility', { date: '2026-12-02', minutes: 20, hip: 'amber' }); assert.ok(!w.items.some(i => i.mobId === 'hip_ir_er_supine')); });

t('call tomorrow: coach marks call day, plan has no run that day, next day post-call', () => {
  for (const msg of ["I'm on call tomorrow", 'I am on call tomorrow night', 'I have call on Friday']) {
    const r = FE.coachReply(S0, msg, '2026-12-01'); assert.ok(r.intents.precall && !r.intents.postcall, msg);
    const a = r.actions.find(x => x.act.type === 'range'); assert.ok(a, msg);
    const s = clone(S0); s.days[a.act.from] = Object.assign({}, a.act.patch);
    const p = FE.planTwoWeeks(s, '2026-12-01').plan; const cd = a.act.from, nd = FE.D.add(cd, 1);
    assert.ok(!['run', 'combo'].includes(p[cd].type), msg + ' call day ' + p[cd].type);
    assert.equal(p[nd].info.status, 'postcall'); assert.ok(!['run', 'combo', 'strength'].includes(p[nd].type));
    console.log('      ' + msg + ' -> ' + cd + ' ' + r.text.split('\n\n').pop().slice(0, 150));
  }
  const r2 = FE.coachReply(S0, 'I was on call last night', '2026-12-02'); assert.ok(r2.intents.postcall && !r2.intents.precall);
});

t('call day = hospital: bodyweight strength/mobility/rest only, no cardio', () => {
  const s = clone(S0); s.days['2026-12-02'] = { status: 'call', minutes: 45, location: 'gym' };
  const info = FE.dayInfo(s, '2026-12-02'); assert.equal(info.location, 'hospital'); assert.ok(info.minutes <= 15);
  const p = FE.planTwoWeeks(s, '2026-12-02').plan['2026-12-02'].type; assert.ok(['rest', 'mobility', 'strength'].includes(p), p);
  for (const ty of ['strength', 'run', 'cardio']) {
    const w = FE.generate(s, ty, { date: '2026-12-02', location: 'hospital', minutes: 15, hip: 'green' });
    assert.ok(!w.items.some(i => i.kind === 'cardio' || i.kind === 'intervals'), ty);
    for (const i of w.items.filter(i => i.kind === 'ex')) assert.ok(FE.byId[i.exId].eq.every(e => ['none', 'bench'].includes(e)), i.name);
    assert.ok(w.est <= 16, ty + ' ' + w.est);
  }
  console.log('      call-day circuit:', FE.generate(s, 'strength', { date: '2026-12-02', location: 'hospital', minutes: 15, hip: 'green' }).items.map(i => i.name).join(' | '));
});
// ---- v2 flexibility ----
const SC = (() => { const s = clone(S0); s.days['2026-12-04'] = { status: 'call', minutes: 15, location: 'hospital' }; return s; })();
t('v2: post-call run on request is a full, unshortened stage run', () => {
  const c = FE.ctxOf(SC, '2026-12-05'); assert.equal(c.info.status, 'postcall');
  const w = FE.generate(SC, 'run', Object.assign({}, c, { forceRun: true }));
  const iv = w.items.find(i => i.kind === 'intervals'); assert.ok(iv && !iv.shortened, 'full run'); assert.equal(iv.reps, 8);
  const d = FE.generate(SC, 'run', c); assert.ok(!d.items.some(i => i.kind === 'intervals'), 'default still defers');
});
t('v2: coach understands run requests in many phrasings', () => {
  for (const m of ['I need to run today', 'I was post call, I want to run today', 'can I go for a run?', 'run today please', "I'd like to jog today", 'Let me do a run/walk']) {
    const r = FE.coachReply(SC, m, '2026-12-05'); assert.equal(r.intents.want, 'run', m); assert.ok(r.actions[0].act.patch.forceRun, m);
  }
  assert.notEqual(FE.coachReply(SC, 'my hip hurt after my last run', '2026-12-05').intents.want, 'run');
  assert.equal(FE.coachReply(SC, "I can't run today", '2026-12-05').intents.want, 'cardio');
});
t('v2: hip caution blocks a requested run', () => {
  const s = clone(SC); s.checks['2026-12-05'] = { pain: 5, flags: [] };
  const r = FE.coachReply(s, 'I want to run today', '2026-12-05'); assert.ok(/not putting a run in/.test(r.text), r.text); assert.equal(r.actions[0].act.patch.sessionType, 'cardio');
});
t('v2: schedule changes in plain words', () => {
  const s = clone(S0); s.days['2026-12-08'] = { status: 'call', minutes: 15, location: 'hospital' };
  const r = FE.coachReply(s, 'my call got cancelled, I am off', '2026-12-08'); assert.equal(r.actions[0].act.patch.status, 'off');
  const r2 = FE.coachReply(S0, "I'm off tomorrow", '2026-12-08'); assert.equal(r2.actions[0].act.from, '2026-12-09');
  const r3 = FE.coachReply(S0, 'I want to run on Thursday', '2026-12-08'); assert.equal(r3.actions[0].act.date, '2026-12-10');
});
t('v2: natural-language logging', () => {
  const r = FE.coachReply(S0, 'I ran 25 minutes yesterday', '2026-12-08'); assert.deepEqual([r.actions[0].act.type, r.actions[0].act.kind, r.actions[0].act.date, r.actions[0].act.minutes], ['logPast', 'run', '2026-12-07', 25]);
  const r2 = FE.coachReply(S0, 'I did a 30 min bike on Saturday', '2026-12-08'); assert.equal(r2.actions[0].act.mod, 'bike'); assert.equal(r2.actions[0].act.date, '2026-12-05');
});
t('v2: 5K is available at any stage and never jumps jogging volume', () => {
  const w = FE.generate(S0, 'run', { date: '2027-01-30', minutes: 60, location: 'gym' });
  assert.ok(/5K run\/walk/.test(w.title)); const iv = w.items.find(i => i.mode === '5k'); assert.ok(iv.event); assert.ok(/8 jogs/.test(iv.label), iv.label);
  const s = add(S0, Object.assign(runS('2027-01-30', 1), { run: { stage: 1, mode: '5k', event: true, finished: false } }));
  const ev = FE.evalStage(s, '2027-02-01'); assert.equal(ev.log.slice(-1)[0].outcome, 'hold', 'unfinished event 5K does not regress');
});
t('v2: goal outlook is computed and explained', () => {
  const g = FE.goalOutlook(S0, '2026-12-06'); assert.ok(g.projected >= 1 && g.projected <= 9); assert.ok(/Best case/.test(g.note));
  const few = FE.goalOutlook(add(S0, runS('2026-12-16', 1)), '2026-12-28'); assert.ok(few.projected <= 3, 'one run in 2 weeks projects low: ' + few.projected); assert.equal(few.level, 'a');
});
t('v2.2: tired legs -> upper body + core, legs only light hip-stabilizer work', () => {
  let s = add(S0, runS('2026-12-05', 1));
  const r = FE.coachReply(s, 'Today I feel like I need to do some strength, but my legs are tired because I did a run yesterday', '2026-12-06');
  assert.ok(r.intents.legs && !r.intents.low && !r.intents.logPast, JSON.stringify(r.intents));
  assert.equal(r.actions[0].act.patch.legs, true); assert.equal(r.actions[0].act.patch.sessionType, 'strength');
  for (const loc of ['gym', 'home', 'outdoor']) {
    const w = FE.generate(s, 'strength', { date: '2026-12-06', location: loc, minutes: 45, hip: 'green', legs: true });
    const lower = w.items.filter(i => ['squat', 'single', 'calf'].includes(i.pat) || i.exId === 'db_rdl');
    assert.equal(lower.length, 0, loc + ': ' + lower.map(i => i.name)); assert.ok(!w.items.some(i => i.kind === 'cardio'), 'no leg cardio finisher');
    assert.ok(w.items.filter(i => ['push', 'pull', 'vpull', 'vpush'].includes(i.pat)).length >= (loc === 'outdoor' ? 1 : 3), loc);
  }
  assert.equal(FE.coachReply(s, 'I ran 20 minutes yesterday', '2026-12-06').actions.length, 0, 'already logged');
});
// v3: hip-focused strength templates
const HIPPATS = ['hinge', 'abd', 'add', 'hflex', 'balance', 'single', 'squat'];
const UPPER = ['push', 'pull', 'vpull', 'vpush'];
const SA = (() => { const s = clone(S0); s.sessions.xb = { id: 'xb', date: '2026-12-05', type: 'strength', template: 'B', status: 'completed', items: [] }; return s; })();
t('v3: every library exercise in a template exists, and new patterns are LOWER-protected', () => {
  for (const k of ['A', 'B', 'U']) for (const id of FE.TEMPLATES[k].ids.concat(FE.TEMPLATES[k].pri)) assert.ok(FE.byId[id], id);
  for (const p of ['add', 'hflex', 'balance']) assert.ok(FE.PAT_NAME[p], p);
});
t('v3: A and B each train adductors or flexors plus abductors/ER, and hip work comes before upper body', () => {
  for (const [st, tpl] of [[S0, 'B'], [SA, 'A']]) {
    const w = FE.generate(st, 'strength', { date: '2026-12-07', location: 'gym', minutes: 45, hip: 'green' });
    assert.equal(w.template, tpl);
    const pats = w.items.filter(i => i.kind === 'ex').map(i => i.pat);
    assert.ok(pats.includes('add'), tpl + ' adductors');
    assert.ok(pats.includes('abd'), tpl + ' abductors/ER');
    const lastHip = Math.max(...pats.map((p, i) => HIPPATS.includes(p) ? i : -1)), firstUp = pats.findIndex(p => UPPER.includes(p));
    assert.ok(firstUp === -1 || lastHip < firstUp, tpl + ' order');
    assert.ok(w.notes.some(n => /Hip-focused/.test(n)));
  }
});
t('v3: short sessions keep the hip block and drop upper body first', () => {
  for (const st of [S0, SA]) {
    const w = FE.generate(st, 'strength', { date: '2026-12-07', location: 'gym', minutes: 20, hip: 'green' });
    assert.ok(w.items.every(i => i.kind !== 'ex' || !UPPER.includes(i.pat)), w.template);
    assert.ok(w.items.some(i => i.pat === 'add' || i.pat === 'abd'), w.template);
  }
});
t('v3: no hip exercise above level 0 on amber; no lower-body hip work on red; hip flexion never above 90° cue', () => {
  for (const st of [S0, SA]) for (const loc of ['gym', 'home', 'hospital']) {
    const a = FE.generate(st, 'strength', { date: '2026-12-07', location: loc, minutes: 45, hip: 'amber' });
    assert.ok(a.items.filter(i => i.kind === 'ex').every(i => FE.byId[i.exId].hip === 0), loc + ' amber');
    const r = FE.generate(st, 'strength', { date: '2026-12-07', location: loc, minutes: 45, hip: 'red' });
    assert.ok(r.items.every(i => i.kind !== 'ex' || !['add', 'hflex', 'balance', 'abd', 'hinge', 'squat', 'single'].includes(i.pat)), loc + ' red');
  }
  for (const e of FE.L.filter(x => x.pat === 'hflex')) assert.ok(/below hip/i.test(e.cue + e.hipNote), e.id);
});
t('v3: excluded Copenhagen is replaced by another adductor exercise', () => {
  const s = clone(SA); s.exclusions = ['copenhagen_short'];
  const w = FE.generate(s, 'strength', { date: '2026-12-07', location: 'home', minutes: 45, hip: 'green' });
  const ids = w.items.map(i => i.exId);
  assert.ok(!ids.includes('copenhagen_short'));
  assert.ok(w.items.some(i => i.pat === 'add'));
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

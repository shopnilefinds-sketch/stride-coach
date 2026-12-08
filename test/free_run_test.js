// v4: self-paced runs logged through the coach
const FE = require('../engine.js'); const assert = require('assert');
let pass = 0, fail = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ', n); } catch (e) { fail++; console.log('FAIL', n, '\n   ', e.message); } };
const clone = o => JSON.parse(JSON.stringify(o)); const S0 = FE.seedState(); const T = '2026-12-07';
function free(date, run, o = {}) { return Object.assign({ id: 'f' + date, date, type: 'run', status: 'completed', rpe: 5, hip: { before: null, during: 0, after: 0, flags: [] }, items: [], run: Object.assign({ mode: 'free', stage: 1 }, run) }, o); }
const add = (s, ...x) => { s = clone(s); x.forEach(y => s.sessions[y.id] = y); return s; };

t('parse: his exact message', () => { const I = FE.parseCoach('I already did 22 minutes of running, I did 1.2 miles, and the pace whatever'); assert.equal(I.logPast, 'run'); assert.equal(I.run.minutes, 22); assert.equal(I.run.distance, 1.2); assert.ok(Math.abs(I.run.paceMin - 18.33) < 0.01); });
t('parse: full detail', () => { const R = FE.parseCoach('Ran 30 min on the treadmill, 1.8 miles, jog/walk, longest jog 6 minutes, effort 5, hip 1/10').run; assert.deepEqual([R.minutes, R.distance, R.pattern, R.longest, R.rpe, R.hipDuring, R.surface], [30, 1.8, 'mixed', 6, 5, 1, 'treadmill']); });
t('parse: pace and km', () => { const R = FE.parseCoach('I ran 3 km at 9:00 per km').run; assert.ok(Math.abs(R.distance - 1.86) < 0.01); assert.ok(Math.abs(R.paceMin - 14.48) < 0.05, R.paceMin); });
t('parse: "18 minutes per mile" is pace, not total', () => { const R = FE.parseCoach('I ran 1.2 miles at 18 minutes per mile').run; assert.equal(R.paceMin, 18); assert.ok(Math.abs(R.minutes - 22) <= 0.5, R.minutes); });
t('parse: continuous', () => { assert.equal(FE.parseCoach('just got back from a run, 25 min nonstop').run.pattern, 'continuous'); });
t('parse: requests still requests', () => { const I = FE.parseCoach('I want to run 20 minutes today'); assert.equal(I.want, 'run'); assert.ok(!I.logPast); assert.ok(FE.parseCoach('I had a run planned but skipped it').missed); });
t('coach: quick log action, prefilled, with pace note', () => { const r = FE.coachReply(S0, 'I already did 22 minutes of running, 1.2 miles', T); const a = r.actions[0].act; assert.equal(a.type, 'logPast'); assert.ok(a.quick); assert.equal(a.run.minutes, 22); assert.ok(/jog\/walk mix/.test(r.text), r.text); });
t('free stage: unknown split proves nothing', () => { assert.equal(FE.freeRunStage({ totalMin: 22 }), 0); });
t('free stage: longest 3 min, 15 jogging = stage 3', () => { assert.equal(FE.freeRunStage({ totalMin: 22, longestJogMin: 3, jogDoneMin: 15 }), 3); });
t('free stage: 22 min continuous = stage 7', () => { assert.equal(FE.freeRunStage({ totalMin: 22, continuous: true }), 7); });
t('free run counts as a run this week, no run tomorrow', () => {
  const s = add(S0, free(T, { totalMin: 22, longestJogMin: 2, jogDoneMin: 12 }));
  const p = FE.planWeek(s, T, { today: T }); assert.equal(p.plan[T].type, 'done'); assert.ok(p.done.run >= 1);
  assert.ok(!['run', 'combo'].includes(p.plan['2026-12-08'].type), p.plan['2026-12-08'].type);
});
t('free run unknown split: holds, never regresses', () => { const s = add(S0, free(T, { totalMin: 22 })); const ev = FE.evalStage(s, '2026-12-09'); const l = ev.log.filter(x => x.id).pop(); assert.equal(l.outcome, 'hold'); assert.equal(ev.stage, 1); });
t('free run at/above stage + morning check qualifies; two advance one stage only', () => {
  let s = add(S0, free('2026-12-07', { totalMin: 22, continuous: true }), free('2026-12-09', { totalMin: 22, continuous: true }));
  s.checks['2026-12-08'] = { pain: 0, flags: [] }; s.checks['2026-12-10'] = { pain: 0, flags: [] };
  const ev = FE.evalStage(s, '2026-12-10'); assert.equal(ev.stage, 2, 'one stage, capped by week 2');
});
t('free run with hip 4/10 regresses', () => { const s = add(S0, free(T, { totalMin: 22, continuous: true }, { hip: { during: 4, after: 3, flags: [] } })); assert.equal(FE.evalStage(s, '2026-12-08').log.filter(x => x.id).pop().outcome, 'regress'); });
t('free run effort 8 regresses', () => { const s = add(S0, free(T, { totalMin: 22, continuous: true }, { rpe: 8 })); assert.equal(FE.evalStage(s, '2026-12-08').log.filter(x => x.id).pop().outcome, 'regress'); });
t('already logged: no duplicate', () => { const s = add(S0, free(T, { totalMin: 22 })); const r = FE.coachReply(s, 'I ran 22 minutes today', T); assert.ok(/already in your log/.test(r.text)); });
console.log('\n' + pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);

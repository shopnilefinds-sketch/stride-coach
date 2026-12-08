/* Stride — deterministic training engine (no network, no LLM).
   Pure functions over app state. Works in browser (window.FE) and Node (module.exports). */
(function (root) {
'use strict';

/* ---------------- dates (local YYYY-MM-DD, day arithmetic in UTC) ---------------- */
const DAY = 864e5;
const D = {
  p(s) { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); },
  f(n) { return new Date(n * DAY).toISOString().slice(0, 10); },
  add(s, k) { return D.f(D.p(s) + k); },
  diff(a, b) { return D.p(b) - D.p(a); },
  dow(s) { return new Date(D.p(s) * DAY).getUTCDay(); },
  monday(s) { return D.add(s, -((D.dow(s) + 6) % 7)); },
  today() { const t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); },
  label(s, o) { return new Date(D.p(s) * DAY).toLocaleDateString('en-US', Object.assign({ weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }, o || {})); },
};

/* ---------------- program ---------------- */
const PROGRAM = { start: '2026-12-01', race: '2027-01-31', weeks: 9 };

// Run progression. Stages follow the user's provisional framework; stage 7 (20 min continuous) is inserted
// because jumping from 2x12 min to 25-30 min continuous is a ~doubling of the longest bout.
const STAGES = [
  { n: 1, mode: 'intervals', jog: 60, walk: 90, reps: 8, label: '1 min jog / 90 s walk × 8' },
  { n: 2, mode: 'intervals', jog: 120, walk: 90, reps: 6, label: '2 min jog / 90 s walk × 6' },
  { n: 3, mode: 'intervals', jog: 180, walk: 90, reps: 5, label: '3 min jog / 90 s walk × 5' },
  { n: 4, mode: 'intervals', jog: 300, walk: 120, reps: 3, label: '5 min jog / 2 min walk × 3' },
  { n: 5, mode: 'intervals', jog: 480, walk: 120, reps: 2, label: '8 min jog / 2 min walk × 2' },
  { n: 6, mode: 'intervals', jog: 720, walk: 150, reps: 2, label: '12 min jog / 2.5 min walk × 2' },
  { n: 7, mode: 'continuous', jog: 1200, label: '20 min continuous easy jog' },
  { n: 8, mode: 'continuous', jog: 1650, label: '25–30 min continuous easy jog' },
  { n: 9, mode: '5k', jog: 0, label: 'Comfortable 5K (3.1 mi), walk breaks allowed' },
];
function programWeek(date) { return Math.max(1, Math.min(PROGRAM.weeks, Math.floor(D.diff(PROGRAM.start, date) / 7) + 1)); }
function stageCap(date) { const w = programWeek(date); return w >= 8 ? 9 : w; }

/* ---------------- exercise library ---------------- */
// hip: 0 = low hip-flexion demand, 1 = moderate (use pain-free range), 2 = deeper flexion (FAI caution)
const yt = q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q + ' exercise form');
const L = [
  // squat / sit-to-stand
  { id: 'sit_to_stand_high', name: 'High-box sit-to-stand', pat: 'squat', eq: ['bench'], hip: 0, diff: 1, sets: 2, reps: 10, rest: 75, cue: 'Seat at or above knee height. Stand tall, sit back slowly (3 s), touch lightly, stand.', hipNote: 'Box height keeps hip flexion under ~90°. Raise the box if you feel a front-of-hip pinch.' },
  { id: 'goblet_box_squat', name: 'Goblet squat to high box', pat: 'squat', eq: ['dumbbell', 'bench'], hip: 1, diff: 2, sets: 2, reps: 10, rest: 90, cue: 'Hold a dumbbell at the chest, feet shoulder-width, toes slightly out, sit to the box.', hipNote: 'Keep the box high; no butt-wink or pinching.' },
  { id: 'wall_sit', name: 'High wall sit', pat: 'squat', eq: ['none'], hip: 0, diff: 1, sets: 2, secs: 30, rest: 60, cue: 'Back on wall, knees ~60° bent (not 90°). Breathe.', hipNote: 'Stay high — shallow angle keeps the hip open.' },
  { id: 'leg_press', name: 'Leg press (limited depth)', pat: 'squat', eq: ['machine'], hip: 2, diff: 2, sets: 2, reps: 12, rest: 90, cue: 'Feet high on the platform, controlled range.', hipNote: 'Set the stop so knees never come toward the chest. Deep flexion on this machine is a common FAI provoker.' },
  // hinge / glutes
  { id: 'glute_bridge', name: 'Glute bridge', pat: 'hinge', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 12, rest: 60, cue: 'Feet flat, ribs down, squeeze glutes to lift; 2 s hold at top.', hipNote: 'Hip-friendly. Push through heels; avoid arching the low back.' },
  { id: 'sl_bridge', name: 'Single-leg glute bridge', pat: 'hinge', eq: ['none'], hip: 0, diff: 2, sets: 2, reps: 8, side: true, rest: 60, cue: 'One foot down, other knee bent in the air (not pulled to chest). Hips level.', hipNote: 'Keep the free leg at ~90°, not pulled in.' },
  { id: 'db_rdl', name: 'Dumbbell Romanian deadlift (partial)', pat: 'hinge', eq: ['dumbbell'], hip: 1, diff: 2, sets: 2, reps: 10, rest: 90, cue: 'Soft knees, push hips back, dumbbells slide down thighs to mid-shin, stand by squeezing glutes.', hipNote: 'Stop at a hamstring stretch — do not chase depth.' },
  { id: 'cable_pull_through', name: 'Cable pull-through', pat: 'hinge', eq: ['cable'], hip: 1, diff: 2, sets: 2, reps: 12, rest: 75, cue: 'Face away from the cable, hinge back, drive hips forward.', hipNote: 'Moderate hinge only.' },
  // single leg
  { id: 'step_up', name: 'Low step-up', pat: 'single', eq: ['step'], hip: 1, diff: 2, sets: 2, reps: 8, side: true, rest: 75, cue: 'Step below knee height. Whole foot on step, drive up, control down.', hipNote: 'Lower the step if the lead hip pinches.' },
  { id: 'split_squat', name: 'Supported split squat (partial)', pat: 'single', eq: ['none'], hip: 1, diff: 2, sets: 2, reps: 8, side: true, rest: 75, cue: 'Hold a rail, short stance, lower halfway, torso upright.', hipNote: 'Upright torso; stay in a pain-free depth.' },
  // hip abductors
  { id: 'standing_abd', name: 'Standing hip abduction', pat: 'abd', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 12, side: true, rest: 45, cue: 'Hold support, lift leg sideways with toes forward; slow down.', hipNote: 'Keep toes forward, small range, no trunk lean.' },
  { id: 'side_lying_abd', name: 'Side-lying hip abduction', pat: 'abd', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 12, side: true, rest: 45, cue: 'Top leg slightly behind the body line, heel leads.', hipNote: 'Hip-friendly.' },
  { id: 'band_walk', name: 'Banded lateral walk', pat: 'abd', eq: ['band'], hip: 0, diff: 2, sets: 2, reps: 12, side: true, rest: 45, cue: 'Band above knees, slight bend, step sideways keeping tension.', hipNote: 'Stay tall; small knee bend only.' },
  { id: 'machine_abd', name: 'Hip abduction machine', pat: 'abd', eq: ['machine'], hip: 1, diff: 1, sets: 2, reps: 12, rest: 60, cue: 'Controlled out-and-in, 2 s return.', hipNote: 'Sit tall; stop if seated flexion pinches.' },
  { id: 'clamshell', name: 'Clamshell', pat: 'abd', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 15, side: true, rest: 45, cue: 'Side-lying, knees bent ~45°, open top knee without rolling back.', hipNote: 'Keep hips only mildly bent.' },
  // hip adductors (often the weakest group in symptomatic FAI)
  { id: 'adductor_squeeze', name: 'Adductor squeeze (ball/pillow)', pat: 'add', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 10, rest: 45, cue: 'Lie on your back, knees bent, pillow or ball between the knees. Squeeze 5 s at a firm but pain-free effort, relax.', hipNote: 'Gentle start for the adductors. Groin pain means ease off.' },
  { id: 'side_lying_add', name: 'Side-lying hip adduction', pat: 'add', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 12, side: true, rest: 45, cue: 'Lie on your side, top foot on the floor in front of the bottom knee. Lift the straight bottom leg, 2 s down.', hipNote: 'Bottom hip stays straight (neutral) — hip-friendly.' },
  { id: 'copenhagen_short', name: 'Short-lever Copenhagen plank', pat: 'add', eq: ['bench'], hip: 1, diff: 2, sets: 2, secs: 15, side: true, rest: 60, cue: 'Side plank on your forearm with the top KNEE on a bench (short lever), bottom leg free. Lift hips into a straight line and hold.', hipNote: 'Hip stays straight. Groin pain or pinch: switch to side-lying adduction. Do not progress to the long-lever (foot on bench) version yet.' },
  { id: 'cable_adduction', name: 'Standing cable adduction', pat: 'add', eq: ['cable'], hip: 0, diff: 2, sets: 2, reps: 12, side: true, rest: 60, cue: 'Ankle strap on the near leg, hold the frame, sweep the leg across to midline only.', hipNote: 'Stop at midline — never cross the leg in front of the other (adduction + flexion).' },
  // hip flexors, strengthened BELOW 90° (flexor weakness is common in FAI; deep flexion is the provocative range)
  { id: 'standing_hip_flex', name: 'Standing hip flexion (knee below hip)', pat: 'hflex', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 10, side: true, rest: 45, cue: 'Hold support, stand tall. Lift one knee to just BELOW hip height, hold 2 s, lower slowly.', hipNote: 'Stop short of hip height — flexion past 90° is the impingement zone. Any front-of-hip pinch: lower the lift.' },
  { id: 'band_hip_flex', name: 'Banded standing hip flexion', pat: 'hflex', eq: ['band'], hip: 0, diff: 2, sets: 2, reps: 10, side: true, rest: 45, cue: 'Light band around both feet, hold support, lift the knee to just below hip height against the band, 2 s down.', hipNote: 'Knee stays below hip height. Use the lightest band first.' },
  { id: 'cable_hip_flex', name: 'Standing cable hip flexion', pat: 'hflex', eq: ['cable'], hip: 0, diff: 2, sets: 2, reps: 10, side: true, rest: 60, cue: 'Ankle strap, face away from the cable, drive the knee forward to just below hip height, 2 s back.', hipNote: 'Knee below hip height, upright trunk.' },
  // single-leg balance / pelvic control (impaired in FAI; also prepares for the single-leg stance of running)
  { id: 'sl_balance', name: 'Single-leg balance', pat: 'balance', eq: ['none'], hip: 0, diff: 1, sets: 2, secs: 30, side: true, rest: 30, cue: 'Near a support, stand on one leg, soft knee, pelvis level, tall. Progress: eyes closed or slow arm reaches.', hipNote: 'Keep the knee over the foot and the pelvis level; do not let the hip drop.' },
  { id: 'sl_reach', name: 'Single-leg balance with reach', pat: 'balance', eq: ['none'], hip: 0, diff: 2, sets: 2, reps: 6, side: true, rest: 30, cue: 'On one leg, slowly reach the free foot forward, sideways and back, touching lightly.', hipNote: 'Small reaches; no deep bending of the standing hip.' },
  // calves
  { id: 'calf_raise', name: 'Standing calf raise', pat: 'calf', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 15, rest: 45, cue: 'Hold support, rise high, 2 s lower.', hipNote: '' },
  { id: 'calf_raise_machine', name: 'Calf raise machine', pat: 'calf', eq: ['machine'], hip: 0, diff: 2, sets: 2, reps: 12, rest: 60, cue: 'Full range, pause at top.', hipNote: '' },
  { id: 'sl_calf_raise', name: 'Single-leg calf raise', pat: 'calf', eq: ['none'], hip: 0, diff: 2, sets: 2, reps: 10, side: true, rest: 45, cue: 'Hold support, one leg, slow down. Builds running-specific calf capacity.', hipNote: '' },
  // push
  { id: 'machine_chest_press', name: 'Machine chest press', pat: 'push', eq: ['machine'], hip: 0, diff: 1, sets: 2, reps: 12, rest: 75, cue: 'Handles mid-chest, press, 2 s return.', hipNote: '' },
  { id: 'db_floor_press', name: 'Dumbbell floor press', pat: 'push', eq: ['dumbbell'], hip: 0, diff: 1, sets: 2, reps: 12, rest: 75, cue: 'Lie on floor, knees bent, elbows touch floor lightly each rep.', hipNote: '' },
  { id: 'band_chest_press', name: 'Band chest press', pat: 'push', eq: ['band'], hip: 0, diff: 1, sets: 2, reps: 15, rest: 60, cue: 'Band anchored behind, staggered stance, press forward.', hipNote: '' },
  { id: 'incline_pushup', name: 'Incline push-up (counter/bench)', pat: 'push', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 10, rest: 60, cue: 'Hands on a stable counter, body straight, chest to edge.', hipNote: '' },
  { id: 'wall_pushup', name: 'Wall push-up', pat: 'push', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 15, rest: 45, cue: 'Hands on wall at shoulder height, body straight.', hipNote: '' },
  // pull
  { id: 'seated_cable_row', name: 'Seated cable row', pat: 'pull', eq: ['cable'], hip: 1, diff: 1, sets: 2, reps: 12, rest: 75, cue: 'Sit tall, pull to lower ribs, shoulder blades back.', hipNote: 'Use a chest pad or bend knees more if the hips pinch while seated.' },
  { id: 'chest_supported_row', name: 'Chest-supported row machine', pat: 'pull', eq: ['machine'], hip: 0, diff: 1, sets: 2, reps: 12, rest: 75, cue: 'Chest on pad, pull elbows back.', hipNote: '' },
  { id: 'band_row', name: 'Resistance band row', pat: 'pull', eq: ['band'], hip: 0, diff: 1, sets: 2, reps: 15, rest: 60, cue: 'Anchor band at chest height, stand tall, pull elbows back.', hipNote: '' },
  { id: 'db_row_supported', name: 'Supported one-arm dumbbell row', pat: 'pull', eq: ['dumbbell', 'bench'], hip: 1, diff: 2, sets: 2, reps: 10, side: true, rest: 60, cue: 'Hand on bench, flat back, row to hip.', hipNote: 'Stand with a staggered stance rather than kneeling on the bench.' },
  // vertical pull / push
  { id: 'lat_pulldown', name: 'Lat pulldown', pat: 'vpull', eq: ['cable'], hip: 0, diff: 1, sets: 2, reps: 12, rest: 75, cue: 'Pull bar to upper chest, slight lean back.', hipNote: '' },
  { id: 'band_pulldown', name: 'Band pulldown', pat: 'vpull', eq: ['band'], hip: 0, diff: 1, sets: 2, reps: 15, rest: 60, cue: 'Anchor high, pull elbows to ribs.', hipNote: '' },
  { id: 'machine_shoulder_press', name: 'Machine shoulder press', pat: 'vpush', eq: ['machine'], hip: 0, diff: 1, sets: 2, reps: 12, rest: 75, cue: 'Press overhead without arching the back.', hipNote: '' },
  { id: 'db_shoulder_press', name: 'Seated dumbbell shoulder press', pat: 'vpush', eq: ['dumbbell', 'bench'], hip: 0, diff: 2, sets: 2, reps: 10, rest: 75, cue: 'Back supported, press up and slightly in.', hipNote: '' },
  { id: 'band_overhead_press', name: 'Band overhead press', pat: 'vpush', eq: ['band'], hip: 0, diff: 1, sets: 2, reps: 12, rest: 60, cue: 'Stand on band, press overhead.', hipNote: '' },
  // core
  { id: 'forearm_plank', name: 'Forearm plank', pat: 'core_a', eq: ['none'], hip: 0, diff: 2, sets: 2, secs: 30, rest: 45, cue: 'Elbows under shoulders, ribs down, squeeze glutes.', hipNote: '' },
  { id: 'elevated_plank', name: 'Elevated plank (bench/counter)', pat: 'core_a', eq: ['none'], hip: 0, diff: 1, sets: 2, secs: 30, rest: 45, cue: 'Forearms on a bench or counter, straight line.', hipNote: '' },
  { id: 'dead_bug', name: 'Dead bug', pat: 'core_a', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 8, side: true, rest: 45, cue: 'Low back flat, extend opposite arm and leg slowly.', hipNote: 'Hold hips at 90°; never pull knees toward the chest.' },
  { id: 'side_plank_knee', name: 'Side plank (knees)', pat: 'core_l', eq: ['none'], hip: 0, diff: 1, sets: 2, secs: 20, side: true, rest: 45, cue: 'Elbow under shoulder, hips forward, straight line knee to head.', hipNote: '' },
  { id: 'side_plank', name: 'Side plank', pat: 'core_l', eq: ['none'], hip: 0, diff: 2, sets: 2, secs: 25, side: true, rest: 45, cue: 'Feet stacked or staggered, lift hips.', hipNote: '' },
  { id: 'suitcase_carry', name: 'Suitcase carry', pat: 'core_l', eq: ['dumbbell'], hip: 0, diff: 1, sets: 2, secs: 40, side: true, rest: 60, cue: 'One heavy dumbbell, walk tall without leaning.', hipNote: '' },
  { id: 'pallof_press', name: 'Pallof press', pat: 'core_r', eq: ['cable'], hip: 0, diff: 1, sets: 2, reps: 10, side: true, rest: 45, cue: 'Side-on to cable, press out from chest, resist rotation.', hipNote: '' },
  { id: 'band_pallof', name: 'Band Pallof press', pat: 'core_r', eq: ['band'], hip: 0, diff: 1, sets: 2, reps: 10, side: true, rest: 45, cue: 'Band anchored at chest height, press out, hold 2 s.', hipNote: '' },
  { id: 'bird_dog', name: 'Bird dog', pat: 'core_r', eq: ['none'], hip: 0, diff: 1, sets: 2, reps: 8, side: true, rest: 45, cue: 'On hands and knees, reach opposite arm and leg, hold 2 s.', hipNote: 'Do not sit back onto the heels.' },
  { id: 'farmer_carry', name: 'Farmer carry', pat: 'carry', eq: ['dumbbell'], hip: 0, diff: 1, sets: 2, secs: 40, rest: 60, cue: 'Heavy dumbbells, tall posture, short quick steps.', hipNote: '' },
  { id: 'march_hold', name: 'Standing march with band', pat: 'carry', eq: ['none'], hip: 0, diff: 1, sets: 2, secs: 30, rest: 45, cue: 'Tall posture, alternate small knee lifts (below hip height).', hipNote: 'Keep knee lift below hip height.' },
];
// cardio modalities
const CARDIO = {
  treadmill: { name: 'Treadmill', eq: ['treadmill'], run: true, hip: 0 },
  outdoor: { name: 'Outdoor run/walk', eq: ['outdoor'], run: true, hip: 0 },
  bike: { name: 'Stationary bike (upright)', eq: ['bike'], run: false, hip: 1, note: 'Raise the seat so the knee is almost straight at the bottom — a low seat increases hip flexion at the top of the stroke. Avoid recumbent bikes if they pinch.' },
  elliptical: { name: 'Elliptical', eq: ['elliptical'], run: false, hip: 0, note: 'Upright posture, moderate stride.' },
  walk: { name: 'Brisk walk', eq: ['none'], run: false, hip: 0, note: 'Outdoors, treadmill or hotel corridor.' },
  incline_walk: { name: 'Incline treadmill walk', eq: ['treadmill'], run: false, hip: 1, note: 'Keep incline ≤6% if steep grades pinch.' },
  rower: { name: 'Rowing machine', eq: ['rower'], run: false, hip: 2, note: 'The catch position is deep hip flexion — FAI caution. Excluded by default.' },
};
const MOBILITY = [
  { id: 'hf_stretch', name: 'Half-kneeling hip flexor stretch', secs: 40, side: true, cue: 'Tuck pelvis under, squeeze back glute, shift forward a little. Cushion the knee.', hipNote: 'Hip extension — generally well tolerated with FAI.' },
  { id: 'calf_stretch', name: 'Wall calf stretch (straight + bent knee)', secs: 30, side: true, cue: '30 s straight knee, 30 s bent knee.', hipNote: '' },
  { id: 'ham_strap', name: 'Supine hamstring strap stretch', secs: 40, side: true, cue: 'Leg straight, lift with a strap to a mild stretch.', hipNote: 'Stop at mild stretch; no groin pinch.' },
  { id: 'open_book', name: 'Side-lying open book', reps: 8, side: true, cue: 'Knees together, rotate the top arm open, follow with eyes.', hipNote: 'Keep knees at a comfortable bend.' },
  { id: 'cat_camel', name: 'Cat–camel', reps: 10, cue: 'Slow spinal flexion/extension on hands and knees.', hipNote: 'Do not rock back toward the heels.' },
  { id: 'prone_lie', name: 'Prone lying / prone press-up', secs: 60, cue: 'Lie face down, relax, gentle press-up optional.', hipNote: 'Hip extension position; very hip-friendly.' },
  { id: 'glute_bridge_hold', name: 'Glute bridge hold', secs: 30, cue: 'Hold the top of a bridge, breathe.', hipNote: '' },
  { id: 'hip_ir_er_supine', hip: 1, name: 'Supine windshield wipers (small)', reps: 10, cue: 'Knees bent, feet wide, let knees drop gently side to side.', hipNote: 'Small pain-free range only; skip if it pinches.' },
];
const AVOID = [
  'Deep squats below parallel and full-depth leg press',
  'Pulling knees to chest; deep "child\'s pose" rock-backs',
  'Pigeon pose and aggressive figure-4 stretches into a pinch',
  'Rowing machine at full catch; recumbent bike or a low saddle',
  'End-range flexion + adduction + internal rotation (e.g., crossing a bent knee across the body)',
];
const PAT_NAME = { squat: 'Squat / sit-to-stand', hinge: 'Hip hinge / glutes', single: 'Single-leg', abd: 'Hip abductors', calf: 'Calves', push: 'Horizontal push', pull: 'Horizontal pull', vpull: 'Vertical pull', vpush: 'Overhead push', core_a: 'Core (anti-extension)', core_l: 'Core (lateral)', core_r: 'Core (anti-rotation)', carry: 'Carry', add: 'Hip adductors', hflex: 'Hip flexors (below 90°)', balance: 'Single-leg balance' };
const LOWER = ['squat', 'hinge', 'single', 'abd', 'add', 'hflex', 'balance'];
const byId = Object.fromEntries(L.map(e => [e.id, e]));

// Strength templates: [exerciseId] in execution order; PRI = trim priority (keep first)
// v3 (Dec 7 2026): hip-focused. The hip block (glutes, abductors/external rotators, adductors, flexors below 90°,
// single-leg control) comes first and is trimmed last; upper body is kept but trimmed first when time is short.
// Rationale: symptomatic FAI shows weakness in adduction, flexion, external rotation and abduction, plus poorer
// single-leg balance (Casartelli 2011; Freke 2016 BJSM review), and non-operative protocols (Personalised Hip
// Therapy, FASHIoN) centre on hip/pelvic control and strengthening in the pain-free range.
const HIP_FOCUS_NOTE = 'Hip-focused session: glutes, side-hip, adductors, hip flexors (kept below 90°) and single-leg control first — the muscle groups most often weak with FAI. Upper body comes last and is the first thing trimmed when time is short.';
const TEMPLATES = {
  A: { name: 'Strength A · hip focus', ids: ['glute_bridge', 'standing_abd', 'copenhagen_short', 'standing_hip_flex', 'sit_to_stand_high', 'calf_raise', 'seated_cable_row', 'machine_chest_press', 'forearm_plank'],
       pri: ['glute_bridge', 'standing_abd', 'copenhagen_short', 'sit_to_stand_high', 'standing_hip_flex', 'calf_raise', 'seated_cable_row', 'forearm_plank', 'machine_chest_press'] },
  B: { name: 'Strength B · hip focus', ids: ['sl_balance', 'step_up', 'db_rdl', 'clamshell', 'side_lying_add', 'sl_calf_raise', 'side_plank_knee', 'lat_pulldown', 'machine_shoulder_press'],
       pri: ['step_up', 'clamshell', 'db_rdl', 'side_lying_add', 'sl_balance', 'sl_calf_raise', 'side_plank_knee', 'lat_pulldown', 'machine_shoulder_press'] },
  U: { name: 'Upper body + core (legs recovering)', ids: ['machine_chest_press', 'seated_cable_row', 'machine_shoulder_press', 'lat_pulldown', 'glute_bridge', 'side_lying_abd', 'dead_bug', 'pallof_press', 'side_plank_knee'],
       pri: ['machine_chest_press', 'seated_cable_row', 'lat_pulldown', 'machine_shoulder_press', 'dead_bug', 'pallof_press', 'glute_bridge', 'side_lying_abd', 'side_plank_knee'] },
};

const LOC_EQ = {
  hospital: ['none', 'bench'],
  gym: ['none', 'band', 'dumbbell', 'bench', 'step', 'machine', 'cable', 'treadmill', 'bike', 'elliptical', 'outdoor'],
  outdoor: ['none', 'bench', 'step', 'outdoor'],
};
function equipFor(location, state) {
  if (location === 'home') return ['none', 'outdoor'].concat((state && state.settings && state.settings.homeEquip) || []);
  return LOC_EQ[location] || LOC_EQ.gym;
}
const hasEq = (ex, eq) => ex.eq.every(e => eq.includes(e));

/* ---------------- history helpers ---------------- */
function sessionsList(state) {
  return Object.values(state.sessions || {}).filter(s => s && !s.deleted).sort((a, b) => (a.date + (a.startedAt || '')).localeCompare(b.date + (b.startedAt || '')));
}
function completed(state) { return sessionsList(state).filter(s => s.status === 'completed'); }
function lastPerformance(state, exId, beforeDate) {
  const list = completed(state).filter(s => !beforeDate || s.date < beforeDate).reverse();
  for (const s of list) for (const it of s.items || []) {
    if (it.exId === exId && !it.skipped && it.sets && it.sets.some(x => x.done)) return { session: s, item: it };
  }
  return null;
}
function loadSuggestion(state, ex, opts) {
  const lp = lastPerformance(state, ex.id, opts && opts.date);
  if (!lp) return ex.secs ? 'Start where form stays perfect.' : 'Choose a load you could lift 3–4 more reps (effort ~6/10).';
  const done = lp.item.sets.filter(x => x.done);
  const w = Math.max(...done.map(x => +x.weight || 0));
  const targetReps = ex.reps || 0;
  const allTop = ex.secs ? done.every(x => (+x.secs || 0) >= ex.secs) : done.length >= (lp.item.targetSets || 2) && done.every(x => (+x.reps || 0) >= targetReps);
  const rpe = lp.session.rpe;
  const hold = opts && (opts.lowEnergy || opts.hip !== 'green');
  if (ex.secs) {
    const best = Math.max(...done.map(x => +x.secs || 0));
    if (allTop && !hold && (rpe == null || rpe <= 7)) return 'Last: ' + best + ' s. Add 5–10 s today.';
    return 'Last: ' + best + ' s. Repeat.';
  }
  if (!w) {
    if (allTop && !hold && (rpe == null || rpe <= 7)) return 'Last: all reps done. Add 2 reps or a harder variation.';
    return 'Last: bodyweight. Repeat.';
  }
  if (allTop && !hold && (rpe == null || rpe <= 7)) return 'Last: ' + w + ' lb. Try ' + (w + (w >= 50 ? 10 : 5)) + ' lb (or next pin).';
  if (rpe != null && rpe >= 9) return 'Last: ' + w + ' lb felt very hard. Use ' + Math.max(0, w - 5) + ' lb.';
  return 'Last: ' + w + ' lb. Repeat and own every rep.';
}

/* ---------------- hip status ---------------- */
function hipEntries(state) {
  const out = [];
  for (const s of sessionsList(state)) {
    const h = s.hip || {};
    const vals = [h.before, h.during, h.after].filter(v => v != null);
    if (vals.length || (h.flags && h.flags.length)) out.push({ date: s.date, kind: 'session', max: vals.length ? Math.max(...vals) : 0, before: h.before, during: h.during, after: h.after, flags: h.flags || [], id: s.id });
  }
  for (const [date, c] of Object.entries(state.checks || {})) {
    if (c && (c.pain != null || (c.flags && c.flags.length))) out.push({ date, kind: 'morning', max: c.pain || 0, pain: c.pain, flags: c.flags || [] });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
function hipBaseline(state) {
  const pre = sessionsList(state).map(s => s.hip && s.hip.before).filter(v => v != null).slice(-10).sort((a, b) => a - b);
  return pre.length ? pre[Math.floor(pre.length / 2)] : 0;
}
function hipStatus(state, today) {
  const E = hipEntries(state);
  const base = hipBaseline(state);
  const within = (e, n) => D.diff(e.date, today) >= 0 && D.diff(e.date, today) < n;
  const flags5 = E.filter(e => within(e, 5) && e.flags.length);
  const flagDays14 = new Set(E.filter(e => within(e, 14) && e.flags.length).map(e => e.date));
  const high3 = E.filter(e => within(e, 3) && e.max >= 6);
  const amberAt = Math.max(3, base + 2);
  const mid3 = E.filter(e => within(e, 3) && e.max >= amberAt);
  const morningUp = E.filter(e => within(e, 3) && e.kind === 'morning' && e.pain != null && e.pain > base + 1);
  const assess = flagDays14.size >= 2 || E.filter(e => within(e, 14) && e.max >= 6).length >= 2;
  if (flags5.length || high3.length) return { level: 'red', base, assess, why: flags5.length ? 'Red-flag symptom logged (' + flags5[flags5.length - 1].flags.join(', ') + ')' : 'Hip pain ≥6/10 in the last 3 days' };
  if (mid3.length || morningUp.length) return { level: 'amber', base, assess, why: mid3.length ? 'Hip pain ' + amberAt + '+/10 in the last 3 days (baseline ' + base + ')' : 'Morning hip symptoms above your baseline' };
  return { level: 'green', base, assess, why: 'Symptoms at baseline' };
}
const HIP_COPY = {
  green: 'Hip at baseline. Normal progression.',
  amber: 'Caution: no impact progression. Runs become low-impact cardio and deeper hip-flexion exercises are swapped until symptoms settle.',
  red: 'Protect mode: no running or loaded lower-body work. Upper body, core and only pain-free low-impact cardio.',
};

/* ---------------- run stage evaluation (event-sourced from logs) ---------------- */
function runSessions(state) { return completed(state).filter(s => s.type === 'run' || s.type === 'combo').filter(s => s.run); }
function morningAfter(state, s) { return (state.checks || {})[D.add(s.date, 1)] || null; }
// Self-paced run logged after the fact ("I ran 22 min, 1.2 mi"): the highest stage whose longest
// jog bout AND total jogging it matched. 0 = jog/walk split unknown, so it can't prove a stage.
function freeJog(r) {
  const tot = +r.totalMin || 0;
  const longest = r.longestJogMin != null && r.longestJogMin !== '' ? +r.longestJogMin : (r.continuous ? (+r.jogDoneMin || tot) : null);
  const total = r.jogDoneMin != null && r.jogDoneMin !== '' && +r.jogDoneMin > 0 ? +r.jogDoneMin : (r.continuous ? tot : null);
  return { longest, total };
}
function freeRunStage(r) {
  const j = freeJog(r); if (!j.longest || !j.total) return 0;
  let n = 0;
  for (const st of STAGES) { if (st.mode === '5k') break; const bout = st.jog / 60, tot = st.mode === 'intervals' ? bout * st.reps : bout; if (j.longest >= bout && Math.max(j.total, j.longest) >= tot) n = st.n; }
  return n;
}
function judgeRun(state, s, next, curStage) {
  const r = s.run, h = s.hip || {};
  const free = r.mode === 'free', demo = free ? freeRunStage(r) : 0, at = curStage || r.stage || 1;
  const planned = r.mode === 'intervals' ? r.repsPlanned : r.mode === 'continuous' ? r.jogPlannedMin : 1;
  const done = r.mode === 'intervals' ? (r.repsDone || 0) : r.mode === 'continuous' ? (r.jogDoneMin || 0) : (r.finished ? 1 : 0);
  const completion = free ? (demo ? Math.min(1, demo / at) : 0) : planned ? done / planned : 0;
  const before = h.before != null ? h.before : hipBaseline(state);
  const m = morningAfter(state, s);
  const flags = (h.flags || []).length || (m && (m.flags || []).length);
  const reasons = [];
  if (flags) reasons.push('red-flag hip symptom');
  if ((h.during || 0) >= 4 || (h.after || 0) >= 4) reasons.push('hip pain ≥4/10');
  if (m && m.pain != null && m.pain >= before + 2) reasons.push('next-morning hip worse');
  if (s.rpe != null && s.rpe >= 8) reasons.push('effort ≥8/10');
  if (completion < 0.7 && !r.event && !free) reasons.push('completed <70% of the jogging');
  if (reasons.length) return { outcome: 'regress', reasons, completion };
  if (r.event) return r.finished ? { outcome: 'hold', reasons: ['5K completed — event run, stage unchanged'], completion: 1 } : { outcome: 'hold', reasons: ['5K not finished — no penalty'], completion };
  const q = [];
  if (free && !demo) q.push('jog/walk split not logged');
  else if (free && demo < at) q.push('less jogging than your current stage');
  else if (!free && completion < 1) q.push('not all jogging completed');
  if (s.run.shortened) q.push('shortened session');
  if (s.rpe == null) q.push('effort not logged');
  else if (s.rpe > 6) q.push('effort above 6/10');
  if ((h.during || 0) > 2) q.push('hip during >2/10');
  if ((h.after || 0) > Math.max(2, before + 1)) q.push('hip after above baseline');
  if (q.length) return { outcome: 'hold', reasons: q, completion };
  // the next-morning check (or the next session's pre-exercise rating) must confirm recovery
  if (m && m.pain != null) return m.pain <= before + 1 ? { outcome: 'qualify', reasons: [], completion } : { outcome: 'hold', reasons: ['next-morning hip above baseline'], completion };
  if (next && next.hip && next.hip.before != null) return next.hip.before <= Math.max(1, before) ? { outcome: 'qualify', reasons: ['recovery confirmed by next session'], completion } : { outcome: 'hold', reasons: ['hip not back to baseline by next session'], completion };
  return { outcome: 'pending', reasons: ['log the next-morning hip check'], completion };
}
function evalStage(state, today) {
  const runs = runSessions(state);
  const overrides = (state.stageOverrides || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  let stage = 1, wins = 0, last = null; const log = [];
  let oi = 0;
  for (let i = 0; i < runs.length; i++) {
    const s = runs[i];
    while (oi < overrides.length && overrides[oi].date <= s.date) { stage = overrides[oi].stage; wins = 0; oi++; }
    if (last) {
      const gap = D.diff(last, s.date);
      if (gap >= 21) { stage = Math.max(1, stage - 2); wins = 0; log.push({ date: s.date, note: gap + '-day break: stepped back 2 stages' }); }
      else if (gap >= 10) { stage = Math.max(1, stage - 1); wins = 0; log.push({ date: s.date, note: gap + '-day break: stepped back 1 stage' }); }
    }
    const j = judgeRun(state, s, runs[i + 1], stage);
    const easier = s.run.mode === 'free' ? false : (s.run.stage || stage) < stage;
    if (j.outcome === 'regress') { stage = Math.max(1, stage - 1); wins = 0; }
    else if (j.outcome === 'qualify' && !easier) {
      wins++;
      if (wins >= 2 && stage < stageCap(s.date) && stage < 9) { stage++; wins = 0; j.advanced = true; }
    }
    log.push({ date: s.date, id: s.id, stage: s.run.stage, outcome: easier && j.outcome === 'qualify' ? 'hold' : j.outcome, reasons: easier && j.outcome === 'qualify' ? ['easier than current stage'] : j.reasons, advanced: !!j.advanced });
    last = s.date;
  }
  while (oi < overrides.length && overrides[oi].date <= today) { stage = overrides[oi].stage; wins = 0; oi++; }
  // cap may have risen since the last run
  if (wins >= 2 && stage < stageCap(today) && stage < 9) { stage++; wins = 0; log.push({ date: today, note: 'New week unlocked the next stage' }); }
  let gapNote = '';
  if (last) {
    const gap = D.diff(last, today);
    if (gap >= 21) { stage = Math.max(1, stage - 2); wins = 0; gapNote = 'Last run was ' + gap + ' days ago, so today restarts 2 stages back. No penalty — this protects tendons and the hip.'; }
    else if (gap >= 10) { stage = Math.max(1, stage - 1); wins = 0; gapNote = 'Last run was ' + gap + ' days ago, so today restarts 1 stage back.'; }
  }
  const pending = log.filter(x => x.outcome === 'pending').slice(-1)[0];
  return { stage, wins, cap: stageCap(today), last, log, gapNote, pending: pending || null };
}
function readiness(state, today) {
  const ev = evalStage(state, today), hip = hipStatus(state, today);
  const lastJ = ev.log.filter(x => x.outcome).slice(-1)[0];
  const items = [
    { ok: ev.wins >= 2 || (ev.stage === 9), label: 'Two qualifying runs at stage ' + ev.stage + ' (' + ev.wins + '/2)' },
    { ok: hip.level === 'green', label: 'Hip at baseline (' + hip.level + ')' },
    { ok: ev.stage < ev.cap || ev.stage === 9, label: ev.stage < ev.cap ? 'Calendar allows stage ' + (ev.stage + 1) : 'Stage ' + (ev.stage + 1) + ' unlocks in program week ' + (ev.stage + 1 >= 9 ? 8 : ev.stage + 1) },
  ];
  if (ev.pending) items.push({ ok: false, label: 'Pending: next-morning hip check after ' + D.label(ev.pending.date) });
  return { ev, hip, items, lastJ, rule: 'A run qualifies when all jogging is completed as prescribed, effort ≤6/10, hip ≤2/10 during, back near baseline after, and next morning ≤ baseline +1 with no sharp pain, catching or limping. Two qualifying runs advance one stage (never faster than the program week). Pain ≥4/10, effort ≥8/10, a red-flag symptom, or <70% completion steps back one stage. A 10-day gap steps back one stage; 21 days, two.' };
}

/* ---------------- scheduling ---------------- */
const DEFAULT_PATTERN = {
  0: { status: 'off', minutes: 60, location: 'gym' }, 1: { status: 'work', minutes: 45, location: 'gym' }, 2: { status: 'work', minutes: 45, location: 'gym' },
  3: { status: 'work', minutes: 45, location: 'gym' }, 4: { status: 'work', minutes: 45, location: 'gym' }, 5: { status: 'work', minutes: 45, location: 'gym' },
  6: { status: 'off', minutes: 60, location: 'gym' },
};
function dayInfo(state, date) {
  const pat = (state.pattern || DEFAULT_PATTERN)[D.dow(date)] || DEFAULT_PATTERN[D.dow(date)];
  const ov = (state.days || {})[date];
  let info = Object.assign({}, pat, ov || {});
  info.auto = false;
  if (!ov || !ov.status) {
    const prev = dayInfo0(state, D.add(date, -1));
    if (prev.status === 'call') { info.status = 'postcall'; info.minutes = Math.min(info.minutes, 30); info.auto = true; }
  }
  const tm = (state.todayMode || {})[date];
  if (tm) {
    if (tm.location) info.location = tm.location;
    if (tm.minutes != null) info.minutes = tm.minutes;
    if (tm.rest) info.minutes = 0;
  }
  if (info.status === 'call') { info.location = 'hospital'; info.minutes = Math.min(info.minutes || 0, tm && tm.minutes != null ? tm.minutes : 15); }
  if (info.status === 'travel' && info.location === 'gym' && !(ov && ov.location) && !(tm && tm.location)) info.location = 'home';
  return info;
}
function dayInfo0(state, date) {
  const pat = (state.pattern || DEFAULT_PATTERN)[D.dow(date)] || DEFAULT_PATTERN[D.dow(date)];
  return Object.assign({}, pat, (state.days || {})[date] || {});
}
const TARGETS = { run: 3, strength: 2, cardio: 1 };
const VALUE = { run: 10, strength: 8, cardio: 3, mobility: 1 };
function optionsFor(info) {
  const m = info.minutes || 0, st = info.status;
  if (m < 10) return ['rest'];
  const o = ['rest', 'mobility'];
  if (st === 'postcall') { if (m >= 15) o.push('cardio'); return o; }
  if (st === 'call') { o.push('strength'); return o; } // in hospital: bodyweight only
  if (m >= 15) o.push('cardio', 'strength');
  if (m >= 20 && st !== 'call') o.push('run');
  if (m >= 55 && st !== 'call') o.push('combo');
  return o;
}
function countsOf(t) { return t === 'combo' ? ['run', 'strength'] : (t === 'rest' ? [] : [t]); }
function sessionKind(s) { return s.type === 'walk' ? 'cardio' : s.type; }
function planWeek(state, fromDate, opt) {
  opt = opt || {};
  const mon = D.monday(fromDate);
  const today = opt.today || fromDate;
  const hip = opt.hip || hipStatus(state, today);
  const targets = Object.assign({}, TARGETS);
  if (hip.level === 'red') { targets.run = 0; targets.cardio = 2; }
  const done = { run: 0, strength: 0, cardio: 0, mobility: 0 };
  const doneDays = {};
  const assumed = opt.assumed || {};
  for (const s of completed(state)) {
    if (s.date >= mon && s.date < D.add(mon, 7)) {
      if (s.date < fromDate || (s.date === fromDate)) { for (const k of countsOf(sessionKind(s))) done[k] = (done[k] || 0) + 1; doneDays[s.date] = (doneDays[s.date] || []).concat(countsOf(sessionKind(s))); }
    }
  }
  // most recent run / strength dates before the window (for spacing)
  let lastRun = null, lastStr = null;
  for (const s of completed(state)) {
    if (s.date < fromDate || doneDays[s.date]) {
      const k = countsOf(sessionKind(s));
      if (k.includes('run')) lastRun = s.date; if (k.includes('strength')) lastStr = s.date;
    }
  }
  if (assumed.lastRun && (!lastRun || assumed.lastRun > lastRun)) lastRun = assumed.lastRun;
  if (assumed.lastStr && (!lastStr || assumed.lastStr > lastStr)) lastStr = assumed.lastStr;
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = D.add(mon, i);
    const info = dayInfo(state, date);
    let opts;
    if (date < fromDate) opts = null;
    else if (doneDays[date]) opts = ['done'];
    else {
      const pick = ((state.todayMode || {})[date] || {}).sessionType;
      opts = pick ? [pick] : optionsFor(info);
      if (hip.level === 'red') opts = opts.map(o => o === 'run' || o === 'combo' ? 'cardio' : o).filter((o, i, a) => a.indexOf(o) === i);
    }
    days.push({ date, info, opts });
  }
  const free = days.filter(d => d.opts && d.opts[0] !== 'done');
  // fast exhaustive search over the remaining days (bitmask scoring)
  const BIT = { run: 1, strength: 2, cardio: 4, mobility: 8, combo: 3, rest: 0 };
  const N = days.length, fixed = new Int8Array(N), freeIdx = [];
  days.forEach((d, i) => { if (doneDays[d.date]) for (const k of doneDays[d.date]) fixed[i] |= (BIT[k] || 0); if (d.opts && d.opts[0] !== 'done') freeIdx.push(i); });
  const prevRun = lastRun && D.diff(lastRun, mon) === 1, prevStr = lastStr && D.diff(lastStr, mon) === 1;
  const fOpts = free.map(d => d.opts.map(o => ({ o, b: BIT[o], bonus: (() => {
    let b = 0; const st = d.info.status;
    if (o === 'combo') b -= 3;
    if ((o === 'run' || o === 'combo') && st === 'off') b += 1.5;
    if ((o === 'run' || o === 'strength' || o === 'combo') && st === 'call') b -= 2;
    if ((o === 'run' || o === 'strength' || o === 'combo') && st === 'travel') b -= 1;
    return b; })() })));
  const tg = [targets.run, targets.strength, targets.cardio, 2], val = [VALUE.run, VALUE.strength, VALUE.cardio, VALUE.mobility];
  const base = [done.run || 0, done.strength || 0, done.cardio || 0, done.mobility || 0];
  const mask = new Int8Array(N), pick = new Array(free.length);
  let best = null, bestScore = -1e9;
  function score() {
    for (let i = 0; i < N; i++) mask[i] = fixed[i];
    let sc = 0; const c = base.slice();
    for (let j = 0; j < free.length; j++) { const p = pick[j]; mask[freeIdx[j]] = p.b; sc += p.bonus; if (p.b & 7) sc -= 0.01 * j;
      for (let k = 0; k < 4; k++) if (p.b & (1 << k)) { c[k]++; sc += c[k] <= tg[k] ? val[k] : -6; } }
    let streak = 0, rests = 0;
    for (let i = 0; i < N; i++) {
      const m = mask[i], pm = i ? mask[i - 1] : ((prevRun ? 1 : 0) | (prevStr ? 2 : 0));
      if ((m & 1) && (pm & 1)) sc -= 14;
      if ((m & 2) && (pm & 2)) sc -= 10;
      if ((m & 3) && (pm & 3) && !((m & 1) && (pm & 1)) && !((m & 2) && (pm & 2))) sc -= 1.5;
      if (days[i].opts) { if (m & 7) { streak++; if (streak >= 4) sc -= 4; } else { streak = 0; rests++; } }
    }
    if (rests >= 1) sc += 2;
    return sc;
  }
  (function dfs(j) {
    if (j === free.length) { const s = score(); if (s > bestScore + 1e-9) { bestScore = s; best = pick.map(p => p.o); } return; }
    for (const p of fOpts[j]) { pick[j] = p; dfs(j + 1); }
  })(0);
  const plan = {};
  days.forEach(d => {
    if (!d.opts) plan[d.date] = { type: 'past', info: d.info };
    else if (d.opts[0] === 'done') plan[d.date] = { type: 'done', info: d.info, kinds: doneDays[d.date] };
  });
  free.forEach((d, i) => { plan[d.date] = { type: best ? best[i] : 'rest', info: d.info }; });
  // what was dropped
  const total = Object.assign({}, done);
  free.forEach((d, i) => countsOf(best ? best[i] : 'rest').forEach(k => total[k] = (total[k] || 0) + 1));
  const dropped = [];
  for (const k of ['run', 'strength']) if ((total[k] || 0) < targets[k]) dropped.push(k);
  const lastRunPlanned = Object.keys(plan).filter(k => plan[k].type === 'run' || plan[k].type === 'combo').sort().pop();
  const lastStrPlanned = Object.keys(plan).filter(k => plan[k].type === 'strength' || plan[k].type === 'combo').sort().pop();
  return { monday: mon, plan, done, targets, total, dropped, lastRunPlanned, lastStrPlanned, hip };
}
function planTwoWeeks(state, today) {
  const w1 = planWeek(state, today, { today });
  const nextMon = D.add(w1.monday, 7);
  const w2 = planWeek(state, nextMon, { today, hip: w1.hip, assumed: { lastRun: w1.lastRunPlanned, lastStr: w1.lastStrPlanned } });
  return { w1, w2, plan: Object.assign({}, w1.plan, w2.plan) };
}

/* ---------------- workout generation ---------------- */
function nextTemplate(state, date) {
  const last = completed(state).filter(s => (s.type === 'strength' || s.type === 'combo') && s.date <= date && s.template !== 'U').pop();
  return last && last.template === 'A' ? 'B' : (last ? 'A' : 'A');
}
function strengthSets(state) {
  const n = completed(state).filter(s => s.type === 'strength' || s.type === 'combo').length;
  return n >= 4 ? 3 : 2;
}
function allowedHip(hip) { return hip === 'red' ? -1 : hip === 'amber' ? 0 : 1; }
function alternatives(state, exId, ctx) {
  const ex = byId[exId] || (ctx && ctx.custom);
  if (!ex) return [];
  const eq = equipFor(ctx.location, state);
  const ex2 = new Set(state.exclusions || []);
  const maxHip = ctx.hip === 'amber' ? 0 : ctx.hip === 'red' ? 0 : 2;
  const used = new Set(completed(state).flatMap(s => (s.items || []).map(i => i.exId)));
  return L.filter(e => e.pat === ex.pat && e.id !== exId && hasEq(e, eq) && !ex2.has(e.id) && e.hip <= maxHip && !(ctx.hip === 'red' && LOWER.includes(e.pat)))
    .sort((a, b) => (a.hip - b.hip) * (ctx.hip === 'green' ? 0.5 : 2) + Math.abs(a.diff - ex.diff) - Math.abs(b.diff - ex.diff) + (used.has(b.id) - used.has(a.id)) * 0.5 || a.name.localeCompare(b.name));
}
function resolveExercise(state, id, ctx) {
  const ex = byId[id];
  const eq = equipFor(ctx.location, state);
  const excl = new Set(state.exclusions || []);
  const maxHip = allowedHip(ctx.hip);
  if (ctx.hip === 'red' && LOWER.includes(ex.pat)) return null;
  if (hasEq(ex, eq) && !excl.has(ex.id) && ex.hip <= Math.max(maxHip, 0)) return ex;
  const alts = alternatives(state, id, ctx).filter(a => a.hip <= Math.max(maxHip, 0));
  return alts[0] || null;
}
function mkItem(state, ex, ctx, sets) {
  return {
    kind: 'ex', exId: ex.id, name: ex.name, pat: ex.pat, targetSets: sets, reps: ex.reps || null, secs: ex.secs || null, side: !!ex.side,
    rest: ex.rest, cue: ex.cue, hipNote: ex.hipNote, hipLevel: ex.hip, demo: yt(ex.name),
    load: loadSuggestion(state, ex, { date: ctx.date, lowEnergy: ctx.energy === 'low', hip: ctx.hip }),
  };
}
function estMin(items) {
  let s = 0;
  for (const it of items) {
    if (it.kind === 'ex') { const work = it.secs ? it.secs * (it.side ? 2 : 1) : (it.reps || 10) * 3.5 * (it.side ? 2 : 1); s += it.targetSets * (work + it.rest) + 30; }
    else if (it.kind === 'cardio') s += it.minutes * 60;
    else if (it.kind === 'intervals') s += it.totalMin * 60;
    else if (it.kind === 'mob') s += (it.secs ? it.secs * (it.side ? 2 : 1) : (it.reps || 8) * 4) + 15;
  }
  return Math.round(s / 60);
}
function pickCardio(state, ctx, preferRun) {
  const eq = equipFor(ctx.location, state);
  const excl = new Set(state.exclusions || []);
  const order = preferRun ? [(state.settings && state.settings.runModality) || 'treadmill', 'treadmill', 'outdoor'] : ['bike', 'elliptical', 'walk', 'incline_walk'];
  for (const k of order) { const c = CARDIO[k]; if (c && hasEq(c, eq) && !excl.has(k) && !(ctx.hip !== 'green' && c.hip > 0 && !preferRun)) return k; }
  return preferRun ? 'outdoor' : 'walk';
}
function cardioItem(state, mod, minutes, ctx, why) {
  const c = CARDIO[mod];
  const hr = Math.round(((state.profile && state.profile.maxHR) || 170) * 0.6) + '–' + Math.round(((state.profile && state.profile.maxHR) || 170) * 0.7);
  return { kind: 'cardio', mod, name: c.name, minutes: Math.max(5, Math.round(minutes)), intensity: ctx.energy === 'low' ? 'Very easy: effort 2–3/10, nasal breathing' : 'Easy aerobic: effort 3–4/10, full sentences possible (~' + hr + ' bpm if you track HR)', note: [c.note, why].filter(Boolean).join(' '), countsAsRun: false };
}
function mobilityItems(n, hip) { return MOBILITY.filter(m => !hip || hip === 'green' || !m.hip).slice(0, n).map(m => Object.assign({ kind: 'mob', name: m.name, mobId: m.id }, m)); }
function lastRunSpeeds(state) {
  const r = runSessions(state).filter(s => s.run && (s.run.jogSpeed || s.run.walkSpeed)).pop();
  return r ? { jog: r.run.jogSpeed, walk: r.run.walkSpeed } : null;
}
function runBlock(state, ctx, stage, budget) {
  let st = STAGES[stage - 1];
  const mod = ctx.cardioOverride && CARDIO[ctx.cardioOverride] && CARDIO[ctx.cardioOverride].run ? ctx.cardioOverride : pickCardio(state, ctx, true);
  const sp = lastRunSpeeds(state);
  const speed = mod === 'treadmill' ? (sp ? 'Last: jog ' + sp.jog + ' mph, walk ' + (sp.walk || '—') + ' mph. Keep the jog conversational.' : 'Start jog ~4.5–5.0 mph, walk ~3.3–3.6 mph. Adjust to stay conversational (effort 4–5/10). 1% incline optional.') : 'Easy conversational pace (effort 4–5/10). Flat route.';
  let warm = 5, cool = 3;
  let it, note5k = '';
  if (stage === 9) {
    const recent = runSessions(state).some(s => s.run.mode === '5k' && D.diff(s.date, ctx.date) < 7 && D.diff(s.date, ctx.date) >= 0);
    if (ctx.date !== PROGRAM.race && !ctx.fiveK && (recent || (budget && budget < 45))) { note5k = recent ? 'One 5K attempt per week — today is an easy stage-8 run.' : 'Not enough time for the 5K attempt — easy stage-8 run instead.'; stage = 8; st = STAGES[7]; }
  }
  if (budget && budget < 20) { warm = 3; cool = 2; }
  if (st.mode === 'intervals') {
    const per = (st.jog + st.walk) / 60;
    let reps = st.reps, shortened = false;
    const fullMin = warm + reps * per + cool;
    if (budget && fullMin > budget) { reps = Math.max(2, Math.floor((budget - warm - cool) / per)); shortened = reps < st.reps; }
    it = { kind: 'intervals', mode: 'intervals', stage, mod, name: CARDIO[mod].name + ' · Stage ' + stage, jog: st.jog, walk: st.walk, reps, repsFull: st.reps, warmupMin: warm, cooldownMin: cool, shortened, speed, totalMin: Math.round(warm + reps * per + cool), label: st.label };
  } else if (st.mode === 'continuous') {
    let jogMin = st.jog / 60; let shortened = false;
    if (stage === 8) { const prior = runSessions(state).some(s => s.run.stage === 8 && (s.run.jogDoneMin || 0) >= 25); jogMin = prior ? 30 : 25; }
    if (budget && warm + jogMin + cool > budget) { jogMin = Math.max(5, budget - warm - cool); shortened = true; }
    it = { kind: 'intervals', mode: 'continuous', stage, mod, name: CARDIO[mod].name + ' · Stage ' + stage, jogMin, warmupMin: warm, cooldownMin: cool, shortened, speed, totalMin: Math.round(warm + jogMin + cool), label: jogMin + ' min continuous easy jog' };
  } else {
    it = { kind: 'intervals', mode: '5k', stage, mod, name: '5K attempt', distanceMi: 3.1, warmupMin: warm, cooldownMin: cool, shortened: false, speed: 'Start slower than you think. Walk breaks are fine (e.g., 1 min walk every 10 min).', totalMin: 45, label: st.label };
  }
  if (note5k) it.speed = note5k + ' ' + it.speed;
  return it;
}
// Event-day 5K at whatever stage has been reached: the stage's jogging is the core of the session,
// the rest of the 3.1 miles is covered by brisk walking. Jogging volume never jumps beyond the stage.
function fiveKInfo(stage) {
  const st = STAGES[Math.min(stage, 8) - 1];
  if (stage >= 9) return null;
  if (st.mode === 'intervals') return { jogMin: st.reps * st.jog / 60, plan: 'Repeat ' + (st.jog / 60) + ' min jog / ' + (st.walk >= 60 ? st.walk / 60 + ' min' : st.walk + ' s') + ' brisk walk (' + st.reps + ' jogs, as in training), then brisk-walk the rest of the 3.1 mi.' };
  return { jogMin: st.jog / 60, plan: 'Jog ' + Math.round(st.jog / 60) + ' min easy, then alternate 3 min walk / 3 min jog until 3.1 mi.' };
}
function fiveKBlock(state, ctx, stage) {
  const f = fiveKInfo(stage);
  const mod = ctx.cardioOverride && CARDIO[ctx.cardioOverride] && CARDIO[ctx.cardioOverride].run ? ctx.cardioOverride : pickCardio(state, ctx, true);
  const totalMin = stage <= 3 ? 55 : stage <= 6 ? 50 : 45;
  return { kind: 'intervals', mode: '5k', event: true, stage, mod, name: '5K run/walk (Stage ' + stage + ' pattern)', distanceMi: 3.1, warmupMin: 5, cooldownMin: 3, shortened: false, totalMin,
    label: f.plan, speed: 'Start slower than you think. If you feel good after the planned jogging, add more of the same — stop adding at effort 6/10 or hip pain above 2/10. Walking the rest is a full success.' };
}
function goalOutlook(state, today) {
  const ev = evalStage(state, today);
  const daysLeft = D.diff(today, PROGRAM.race);
  const since = Math.max(1, D.diff(PROGRAM.start, today) + 1);
  const runs = runSessions(state).filter(s => s.date <= today);
  const recent = runs.filter(s => D.diff(s.date, today) < 14).length;
  let rate, basis;
  if (since >= 14) { rate = recent / 2; basis = 'your last 2 weeks (' + recent + ' runs)'; }
  else { const two = planTwoWeeks(state, today); rate = ((two.w1.total.run || 0) + (two.w2.total.run || 0)) / 2; basis = 'your planned schedule'; }
  // best case: every run qualifies, calendar cap respected
  let stage = ev.stage, q = ev.wins;
  for (let d = D.add(today, 1); d < PROGRAM.race;) {
    let end = D.add(D.monday(d), 6); if (end >= PROGRAM.race) end = D.add(PROGRAM.race, -1);
    q += rate * (D.diff(d, end) + 1) / 7;
    while (q >= 2 && stage < stageCap(end) && stage < 9) { stage++; q -= 2; }
    d = D.add(end, 1);
  }
  const proj = Math.min(9, stage);
  const pl = STAGES[proj - 1].label;
  let verdict, level;
  if (proj >= 9) { level = 'g'; verdict = 'On track for the full 5K attempt (continuous jogging, walk breaks allowed).'; }
  else if (proj >= 5) { level = 'g'; verdict = 'On track to complete the 5K comfortably as a run/walk. Continuous running may not be reached by ' + D.label(PROGRAM.race) + ', and that is fine for your goal.'; }
  else if (proj >= 3) { level = 'a'; verdict = 'You will finish the 5K, but as mostly brisk walking with short jogs. Getting to ~3 runs/week (easy post-call runs count) would move this up.'; }
  else { level = 'a'; verdict = 'At this pace the 5K is mainly a brisk walk. Two or three short run/walks a week — even 20 minutes — is what changes this.'; }
  return { stage: ev.stage, wins: ev.wins, daysLeft, rate, basis, projected: proj, projectedLabel: pl, level, verdict,
    runsForFull: Math.max(0, 2 * (9 - ev.stage) - ev.wins),
    note: 'Best case: assumes every run qualifies (effort ≤6/10, hip settled next morning) and at most one stage per program week. Bike, elliptical and strength keep you fit but don\'t move the run stage.' };
}
function fiveKWindow(date) { const d = D.diff(date, PROGRAM.race); return d <= 10 && d >= -21; }
function activation(state, ctx) {
  const ids = ['glute_bridge', 'standing_abd', 'calf_raise'];
  return ids.map(id => { const ex = resolveExercise(state, id, ctx); if (!ex) return null; const it = mkItem(state, ex, ctx, 1); it.rest = 15; it.warm = true; it.load = 'Activation — easy'; return it; }).filter(Boolean);
}
function generate(state, type, ctx) {
  ctx = Object.assign({ location: 'gym', minutes: 45, energy: 'normal', hip: 'green' }, ctx);
  const ev = evalStage(state, ctx.date);
  const stage = ev.stage;
  const budget = Math.max(10, ctx.minutes || 45);
  const notes = [];
  let items = [], title = '', kind = type, template = null;
  const low = ctx.energy === 'low';
  if (ctx.hip === 'red') notes.push(HIP_COPY.red);
  else if (ctx.hip === 'amber') notes.push(HIP_COPY.amber);
  if (ctx.location === 'hospital' && (type === 'run' || type === 'combo' || type === 'cardio')) type = 'strength';
  if (ctx.legs && (type === 'run' || type === 'combo')) notes.push('Heavy legs the day after a run are normal and an easy run is still fine. If they feel sore rather than just tired, pick the upper-body + core session under Alternatives (Strength) instead.');
  const chosenRun = low && ctx.forceRun && ctx.hip === 'green' && (type === 'run' || type === 'combo');
  if (chosenRun) notes.push('Run on a post-call / low-energy day (your call): same stage, keep it conversational (effort ≤5/10). Stop early if your legs feel heavy or your heart rate runs high — a shorter run still counts for consistency.');
  else if (low) notes.push('Low-energy / post-call version: effort capped at 5/10, no load increases, no run progression.');
  if (type === 'run' || type === 'combo') {
    if (ctx.hip !== 'green' || (low && !ctx.forceRun)) {
      const mod = pickCardio(state, ctx, false);
      kind = 'cardio';
      title = ctx.hip !== 'green' ? 'Low-impact cardio (run swapped)' : 'Easy aerobic session (run deferred)';
      items.push(cardioItem(state, mod, Math.min(budget - 5, low ? 25 : 35), ctx, ctx.hip !== 'green' ? 'Replaces today\'s run while the hip settles.' : 'Your run moves to a better-rested day.'));
      items.push(...mobilityItems(3, ctx.hip));
      if (type === 'combo' && ctx.hip !== 'red' && !low) { const t = buildStrength(state, ctx, Math.max(10, budget - estMin(items))); items.push(...t.items); template = t.template; }
    } else {
      const runBudget = type === 'combo' ? Math.min(budget, 45) : budget;
      let warmItems = budget >= 25 ? activation(state, ctx) : [];
      // the activation drills are optional: drop them before cutting any jogging
      if (warmItems.length && runBlock(state, ctx, stage, runBudget - estMin(warmItems)).shortened && !runBlock(state, ctx, stage, runBudget).shortened) warmItems = [];
      const wMin = estMin(warmItems);
      const fiveK = (ctx.fiveK || ctx.date === PROGRAM.race) && stage < 9 && type === 'run';
      const run = fiveK ? fiveKBlock(state, ctx, stage) : runBlock(state, ctx, stage, runBudget - wMin);
      items.push(...warmItems, run);
      title = fiveK ? '5K run/walk at your Stage ' + stage : (run.mode === '5k' ? '5K attempt' : 'Run/walk · Stage ' + run.stage);
      if (fiveK && budget < 50) notes.push('A 5K run/walk takes about ' + run.totalMin + ' min — pick a day with more time if you can.');
      if (run.shortened) notes.push('Shortened to fit your time — great for consistency, but it will not count toward advancing a stage.');
      if (ev.gapNote) notes.push(ev.gapNote);
      if (type === 'combo') {
        const rem = budget - estMin(items);
        if (rem >= 12) { const t = buildStrength(state, ctx, rem, true); items.push(...t.items); template = t.template; title += ' + strength'; }
        else kind = 'run';
      }
      if (budget - estMin(items) >= 8) items.push(...mobilityItems(2, ctx.hip));
    }
  } else if (type === 'strength') {
    const t = buildStrength(state, ctx, budget);
    items = t.items; template = t.template; title = ctx.location === 'hospital' ? 'Bodyweight strength (call day)' : (TEMPLATES[t.template] || {}).name || 'Strength';
    if (ctx.location === 'hospital') notes.push('Call day: optional, bodyweight only, effort ≤5/10. Skipping it is fine.');
    if (t.template !== 'U' && ctx.hip !== 'red') notes.push(HIP_FOCUS_NOTE);
    if (ctx.legs) notes.push('Legs recovering: upper body and core at normal effort; legs get only light bodyweight hip-stabilizer work. No squats, step-ups, deadlifts or calf raises today.');
    if (t.circuit) { title = 'Express strength circuit'; notes.push('Circuit: move between exercises with ~20 s rest, rest 60 s between rounds.'); }
    const rem = budget - estMin(items);
    if (rem >= 12 && !low && !ctx.legs && ctx.location !== 'hospital') { const mod = pickCardio(state, ctx, false); items.push(cardioItem(state, mod, Math.min(20, rem - 2), ctx, 'Aerobic finisher — counts toward cardio, not running.')); }
    if (ctx.hip === 'red') notes.push('Lower-body loading removed today. Calf raises stay only if pain-free.');
  } else if (type === 'cardio') {
    const mod = ctx.cardioOverride && !CARDIO[ctx.cardioOverride].run ? ctx.cardioOverride : pickCardio(state, ctx, false);
    title = 'Easy aerobic cardio';
    const m = Math.min(low ? 25 : 45, budget - (budget >= 20 ? 5 : 0));
    items.push(cardioItem(state, mod, m, ctx, 'Builds the aerobic base. It does not replace running for tendon and bone adaptation.'));
    if (budget >= 20) items.push(...mobilityItems(3, ctx.hip));
  } else if (type === 'mobility') {
    title = 'Mobility (FAI-friendly)';
    items = mobilityItems(budget >= 15 ? 8 : 5, ctx.hip);
    if (budget >= 25) items.unshift(cardioItem(state, 'walk', 10, Object.assign({}, ctx, { energy: 'low' }), 'Optional easy walk.'));
  } else {
    title = 'Rest day';
    items = [];
    notes.push('Recovery is training. Optional: an easy 10–20 min walk and 5 min of the mobility list.');
  }
  if (ctx.extra && items.length && ctx.hip === 'green' && !low) {
    let added = 0;
    for (const it of items) if (it.kind === 'ex' && !it.warm && added < 3 && it.targetSets < 4) { it.targetSets++; added++; }
    const mod = pickCardio(state, ctx, false);
    if (ctx.location !== 'hospital') items.push(cardioItem(state, mod, 10, ctx, 'Extra easy minutes (not extra jogging — running volume follows your stage).'));
    notes.push('“A little more” added: +1 set on up to 3 exercises and 10 easy minutes. Jogging volume stays at your stage.');
  }
  const est = estMin(items);
  return { type: kind, planned: type, title, items, notes, template, stage, est, ctx, hip: ctx.hip };
}
function buildStrength(state, ctx, budget, short) {
  const template = ctx.legs ? 'U' : ctx.location === 'hospital' ? 'A' : nextTemplate(state, ctx.date);
  const T = TEMPLATES[template];
  let sets = strengthSets(state);
  if (ctx.energy === 'low') sets = Math.min(sets, 2);
  if (short) sets = Math.min(sets, 2);
  const chosen = [];
  const seen = new Set();
  for (const id of T.pri) {
    const ex = resolveExercise(state, id, ctx);
    if (!ex || seen.has(ex.id)) continue;
    seen.add(ex.id);
    chosen.push({ id, ex });
  }
  // keep execution order, drop lowest priority until it fits
  const order = T.ids;
  let keep = chosen.slice();
  const build = (k, s) => order.map(id => k.find(c => c.id === id)).filter(Boolean).map(c => mkItem(state, c.ex, ctx, s));
  const light = it => { if (template === 'U' && LOWER.includes(it.pat)) { it.targetSets = Math.min(it.targetSets, 2); it.load = 'Bodyweight only, easy — keeps the hip stabilizers active without tiring the legs'; } return it; };
  const build0 = build; const buildL = (k, s2) => build0(k, s2).map(light);
  let items = buildL(keep, sets);
  while (estMin(items) > budget && sets > 2) { sets--; items = buildL(keep, sets); }
  while (estMin(items) > budget && keep.length > 4) { keep = keep.slice(0, -1); items = buildL(keep, sets); }
  let circuit = false;
  if (estMin(items) > budget) {
    circuit = true;
    const rounds = budget <= 12 ? 1 : 2;
    keep = keep.slice(0, budget <= 12 ? 4 : 5);
    items = buildL(keep, rounds).map(it => Object.assign(it, { rest: 20 }));
    while (estMin(items) > budget && items.length > 3) items.pop();
  }
  return { items, template, circuit };
}

/* ---------------- coach (rule-based intent engine) ---------------- */
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, a: 1 };
const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WANT = "(?:want|need|like|wanna|gonna|going|plan(?:ning)?|let'?s|let me|can i|could i|should i|may i|i'?ll|i will|i'?d|try|do|go for|get|fit in|squeeze|prefer|rather|switch to|change to|instead|okay to|ok to|fine to)";
const wantRe = w => new RegExp('\\b' + WANT + "\\b[^.?!]{0,30}?\\b(?:" + w + ')\\b');
function parseCoach(text) {
  const t = ' ' + text.toLowerCase().replace(/[’‘]/g, "'") + ' ';
  const I = {};
  const has = re => { const m = t.match(re); if (!m) return false; const pre = t.slice(Math.max(0, m.index - 14), m.index); return !/(\bnot|\bno|\bnever|n't|\bwithout)\s+(\w+\s+)?$/.test(pre); };
  const hm = t.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/); if (hm) I.minutes = Math.round(+hm[1] * 60);
  const mm = t.match(/(\d{1,3})\s*(?:-|\s)?\s*(?:min|mins|minutes)\b/); if (mm) I.minutes = hm && mm.index > hm.index ? I.minutes + +mm[1] : +mm[1];
  if (/\bhalf an hour\b/.test(t)) I.minutes = 30;
  if (/\b(an|one) hour\b/.test(t)) I.minutes = /hour and a half/.test(t) ? 90 : 60;
  // which day the message is about
  const refs = [];
  const dre = /\b(yesterday|today|tonight|tomorrow|(?:this |next |on |last )?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?)\b/g;
  let dm; while ((dm = dre.exec(t))) refs.push(dm[1]);
  I.refs = refs;
  // schedule changes
  if (!/\bcall (?:was |got |is |has been )?(?:moved|switched|swapped|changed) to\b/.test(t) && /\bnot on call\b|\bno(?:t| longer)? (?:on )?call (?:today|tonight|tomorrow|anymore)\b|\bcall (?:was |got |is |has been )?(?:cancel+ed|moved|swapped|switched|changed|covered)|\b(?:swapped|traded|gave away) my call\b|\bsomeone (?:took|covered) my call\b/.test(t)) I.callOff = true;
  const mv = t.match(/\bcall (?:was |got |is |has been )?(?:moved|switched|swapped|changed) to ((?:this |next |on )?(?:tonight|today|tomorrow|(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?))\b/);
  if (mv) { I.callMoved = mv[1]; I.callOff = false; }
  if (/\b(?:i'?m|i am|im|i'?ll be|i will be)\s+(?:actually\s+)?off\s+(?:today|tomorrow|this|on|all day|sun|mon|tue|wed|thu|fri|sat)|\b(?:have|got|getting|it'?s|it is|my)\s+(?:a\s+|the\s+)?(?:day|today|tomorrow)\s+off\b|\b(?:i'?m |i am |im )?not working (?:today|tomorrow|on|this|sun|mon|tue|wed|thu|fri|sat)/.test(t)) I.dayOff = true;
  if (I.callOff && /\b(?:i'?m|i am|im)\s+(?:now\s+)?(?:off|free)\b(?! to)/.test(t)) I.dayOff = true;
  if (/\b(?:i'?m|i am|im|i'?ll be|i will be)\s+(?:back\s+)?(?:at work|working)\s+(?:today|tomorrow|on|this|sun|mon|tue|wed|thu|fri|sat|days?)\b/.test(t) && !I.dayOff) I.workDay = true;
  const callPast = /last night|was on call|post.?call|just (got off|finished)|after (my |the |a )?call|no sleep|didn't sleep|slept/.test(t);
  const when = t.match(/\b(tonight|today|tomorrow|(?:this |next |on )?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?)\b/);
  if (!I.callOff && /\b(on call|call|night shift|overnight shift|working overnight)\b/.test(t) && !callPast && (when || /going on call|before (my|the) call/.test(t))) { I.precall = true; I.callWhen = when ? when[1] : 'tonight'; }
  else if (!I.callOff && /on call|post.?call|overnight|no sleep|didn't sleep|night shift/.test(t)) I.postcall = true;
  const legsRe = /\b(?:my )?(?:legs?|quads?|calves|hamstrings?) (?:are |is |feel |feels |are feeling |still )*(?:tired|heavy|sore|dead|fatigued|achy|tight|beat|stiff)|\b(?:tired|heavy|sore|dead|achy) legs\b|\bupper[- ]body(?: only)?\b|\b(?:spare|rest|easy on|go easy on|save) (?:my |the )?legs\b|\bno legs?\b|\bskip legs\b/;
  if (legsRe.test(t)) I.legs = true;
  if (/tired|exhausted|wiped|low energy|drained|fatigued/.test(t.replace(legsRe, ' '))) I.low = true;
  if (/(can't|cannot|can not|not able to|unable to|won't|no) (go to |get to |make it to )?(the )?gym|at home|from home/.test(t)) I.home = true;
  else if (/\b(?:at|to|in|going to|hit) the gym\b|\bgym today\b/.test(t)) I.gym = true;
  if (/\b(outside|outdoors|park)\b/.test(t)) I.outdoor = true;
  if (/treadmill/.test(t) && /(occupied|taken|busy|broken|in use|not available|unavailable|full)/.test(t)) I.treadmill = true;
  const hipNum = (t.match(/(\d{1,2})\s*(?:\/|out of)\s*10/) || [])[1];
  const hipOk = /\bno (hip|groin) (pain|issues?|problems?)|hip (is |feels |pain is )?(fine|good|great|ok|okay|better|gone)\b|hip (doesn'?t|does not|didn'?t) hurt/.test(t) || (hipNum != null && +hipNum <= 2 && !/sharp|catch|lock|limp/.test(t));
  if (/\b(hip|groin)\b/.test(t) && hipOk && hipNum != null) I.hipOkPain = +hipNum;
  if (has(/\b(hip|groin)\b/) && !hipOk) {
    I.hip = true;
    const p = t.match(/(\d{1,2})\s*(?:\/|out of)\s*10/); if (p) I.hipPain = +p[1];
    I.flags = [];
    if (/sharp/.test(t)) I.flags.push('sharp groin pain');
    if (/catch|lock|click|clunk|giv(e|es|ing) way/.test(t)) I.flags.push('catching/locking');
    if (/limp/.test(t)) I.flags.push('limping');
    if (/night pain|pain at night|at rest|while resting|wakes? me( up)?/.test(t)) I.restPain = true;
  }
  if (has(/feel(ing)? (good|great|strong|fresh)|do (a little |a bit |a little bit )?more|\bextra\b|push (it|harder)/)) I.more = true;
  else if (/(don't|do not|not) feel(ing)? (good|great|well)/.test(t)) I.low = true;
  if (/travel|\btrip\b|\baway\b(?<!right away)|hotel|conference|out of town/.test(t)) {
    I.travel = true;
    const d = t.match(/(\d+|one|two|three|four|five|six|seven|a)\s*(?:-|\s)?\s*(day|days|night|nights|week)\b/);
    if (d) { const n = NUMW[d[1]] || +d[1]; I.travelDays = /week/.test(d[2]) ? 7 * n : n; }
    if (/\bnext week\b/.test(t)) I.travelNextWeek = true;
  }
  if (/missed|skipped|didn't (work ?out|train|go|exercise|run)|fell off|been (busy|slacking)/.test(t)) {
    I.missed = true; const d = t.match(/(?:missed|skipped)\s+(?:my\s+)?(?:last\s+)?(\d+|one|two|three|four|five|a)\s/); if (d) I.missedN = NUMW[d[1]] || +d[1];
  }
  // logging something already done (past tense)
  const past = /\bhad (?:a |my )?\w+ planned\b/.test(t) ? null : (t.match(/(?:\bi |^\s*)(?:just |already |also )?(ran(?! (?:out|late|into|over|behind|around|errands|short))|jogged|biked|cycled|rode|walked|lifted|stretched|swam)\b|(?:\b(?:i |already |just )|^\s*)(?:just |already )?(?:did|done|finished|completed|had|logged|got in|went for|went on) (?:a |my |some |an |the |today'?s )?(?:(\d{1,3}(?:\.\d)?) ?(?:-| )?(?:min(?:ute)?s?|mi(?:les?)?|km) (?:of |worth of )?)?(run(?:ning)?|jog(?:ging)?|workout|strength|weights|lift|bike|biking|cycling|spin|cardio|elliptical|walk(?:ing)?|mobility|stretch(?:ing)?|session)\b/) || t.match(/\b(?:i |already |just )(?:just |already )?(?:did|finished|completed|got in|went) [^.?!]{0,40}?\b(running|jogging|run|jog)\b/) || t.match(/\bjust (?:got back|came back|back) from (?:a |my )?(run|jog|walk)\b/));
  if (past && /\b(?:because|since|as|after|from)\s+(?:i\s+)?(?:just\s+|already\s+)?$/.test(t.slice(Math.max(0, past.index - 16), past.index + (t.slice(past.index, past.index + 2) === 'i ' ? 0 : 0)) + ' ') ) I.pastReason = true;
  if (past && !I.missed && !I.pastReason) {
    const w = past[1] || past[3];
    I.logPast = /ran|jog|run/.test(w || '') ? 'run' : /bik|cycl|rode|spin/.test(w) ? 'bike' : /ellip/.test(w) ? 'elliptical' : /walk/.test(w) ? 'walk' : /lift|strength|weight/.test(w) ? 'strength' : /stretch|mobil/.test(w) ? 'mobility' : /cardio/.test(w) ? 'bike' : /swam/.test(w) ? 'cardio' : 'strength';
  }
  if (!I.logPast && !I.missed && /(?:\b(?:i |already |just )|^\s*)(?:just |already )?(?:did|ran|covered|finished|completed|went)\b[^.?!]{0,30}?\d+(?:\.\d+)?\s*(?:mi\b|miles?\b|km\b)/.test(t)) I.logPast = 'run';
  if (I.logPast === 'run' || I.logPast === 'walk') I.run = parseRunDetails(t, I);
  // session requests
  if (/(?:can't|cannot|can not|won't|don't want to|do not want to|don't feel like|do not feel like|not in the mood (?:to|for)|rather not|not going to|not gonna|not able to|unable to|shouldn't|no)\s+(?:go for a |do a |do my |do any |a |)(?:run|jog|running|jogging)\b|\bskip (?:my |the |today'?s |this )?run\b/.test(t)) I.noRun = true;
  const tw = t.replace(/\binstead of (?:a |my |the |going for a )?\w+/g, ' ');
  const wantRe2 = w => ({ test: () => wantRe(w).test(tw) });
  {
    if (/\b(?:do|run|try|attempt|go for) (?:my |the |a )?5k\b|\b5k (?:today|tomorrow|this weekend|on )|\brace (?:today|tomorrow)\b/.test(t)) I.want = 'fivek';
    else if (!I.noRun && (wantRe2('run|jog|running|jogging|run/walk').test() || /^\s*(run|jog|running)\b/.test(t))) I.want = 'run';
    else if (wantRe2('strength|lift|lifting|weights|weight training|resistance training|upper body|lower body').test()) I.want = 'strength';
    else if (wantRe2('bike|biking|cycle|cycling|spin|elliptical|cardio|swim').test() || (I.noRun && !I.treadmill)) { I.want = 'cardio'; I.mod = /ellip/.test(tw) ? 'elliptical' : /bike|cycl|spin/.test(tw) ? 'bike' : null; }
    else if (wantRe2('walk|walking').test()) { I.want = 'cardio'; I.mod = 'walk'; }
    else if (wantRe2('stretch|stretching|mobility|yoga').test()) I.want = 'mobility';
  }
  if (/what should i do|today'?s workout|what('s| is) (on )?(for )?today|plan for today|what.*today/.test(t)) I.today = true;
  // a request after "and/but/so" beats a past-tense aside ("I walked to the gym and want to run")
  if (I.want && I.logPast) { if (/\b(?:and|but|so|now)\b[^.?!]*\b(?:want|need|like|can i|could i|let me|wanna|gonna|i'?ll)\b/.test(t)) delete I.logPast; else delete I.want; }
  if (I.want !== 'fivek' && /progress|on track|\b5k\b|\bready\b|how am i doing/.test(t)) I.progress = true;
  if (/rest day|skip today|take (today|the day|tomorrow) off|need (a )?rest\b|just rest/.test(t)) I.rest = true;
  if (/tomorrow/.test(t)) I.tomorrow = true;
  return I;
}
function parseRunDetails(t, I) {
  const R = {};
  // total minutes, ignoring a pace written as "18 minutes per mile"
  const mre = /(\d{1,3})\s*(?:-|\s)?\s*(?:min|mins|minutes?)\b(?!\s*(?:per|\/|a)\s*(?:mi|mile|km))/g; let m;
  while ((m = mre.exec(t))) { const pre = t.slice(Math.max(0, m.index - 30), m.index); if (/longest\D{0,14}$|jogg?ed (?:for )?(?:about |around |~)?$/.test(pre) || /^\s*(?:-|\s)?\s*(?:min|mins|minutes?)\s+(?:of\s+jog(?:ging)?|jogging)\b/.test(t.slice(m.index + m[1].length))) continue; R.minutes = +m[1]; break; }
  const hm = t.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/); if (hm) R.minutes = Math.round(+hm[1] * 60) + (R.minutes && !/hours?\s+(?:and\s+)?\d/.test(t) ? 0 : (R.minutes || 0));
  if (!R.minutes && /\bhalf an hour\b/.test(t)) R.minutes = 30;
  const mi = t.match(/(\d+(?:\.\d+)?)\s*(?:mi\b|miles?\b)/), km = t.match(/(\d+(?:\.\d+)?)\s*(?:km\b|kilomet(?:er|re)s?\b)/);
  if (mi) R.distance = +mi[1]; else if (km) R.distance = Math.round(+km[1] * 0.621371 * 100) / 100;
  else if (/\b(?:ran|did|finished|completed) (?:a |my |the )?5k\b/.test(t)) R.distance = 3.1;
  const pc = t.match(/(\d{1,2})[:'](\d{2})\s*(?:min(?:utes?)?\s*)?(?:\/|per|a)\s*(mi|mile|km)/) || t.match(/\bpace (?:of |was |about |around |~|at )*(\d{1,2})(?:[:'.](\d{2}))?(?:\s*(?:min(?:utes?)?)?\s*(?:\/|per|a)\s*(mi|mile|km))?/) || t.match(/(\d{1,2})\s*(?:min(?:utes?)?)\s*(?:\/|per|a)\s*(mi|mile|km)/);
  if (pc) { let p = +pc[1] + (pc[2] && /^\d{2}$/.test(pc[2]) ? +pc[2] / 60 : 0); if (/km/.test(pc[3] || '')) p = p / 0.621371; if (p >= 6 && p <= 30) R.paceMin = Math.round(p * 100) / 100; }
  const sp = t.match(/(\d+(?:\.\d+)?)\s*mph\b/); if (sp) R.mph = +sp[1];
  if (!R.distance && R.minutes && R.paceMin) R.distance = Math.round(R.minutes / R.paceMin * 100) / 100;
  if (!R.minutes && R.distance && R.paceMin) R.minutes = Math.round(R.distance * R.paceMin);
  if (!R.paceMin && R.distance && R.minutes) R.paceMin = Math.round(R.minutes / R.distance * 100) / 100;
  if (!R.paceMin && R.mph) R.paceMin = Math.round(60 / R.mph * 100) / 100;
  const ef = t.match(/\b(?:effort|rpe|exertion|intensity)\b[^\d]{0,14}(\d{1,2})(?!\s*(?:min|mi|km))/) || t.match(/(\d{1,2})\s*(?:\/|out of)\s*10\s*(?:effort|rpe|exertion)/);
  if (ef && +ef[1] <= 10) R.rpe = +ef[1];
  else if (/\b(?:felt |was |pretty |very |really |quite )(?:easy|comfortable)\b/.test(t)) R.rpeHint = 'easy';
  else if (/\b(?:felt |was |pretty |very |really |quite )(?:hard|tough|difficult|exhausting)\b/.test(t)) R.rpeHint = 'hard';
  if (I.hipOkPain != null) R.hipDuring = I.hipOkPain;
  else if (I.hipPain != null) R.hipDuring = I.hipPain;
  else if (/\bno (?:hip|groin) (?:pain|issues?|problems?)|hip (?:is |was |felt |feels |pain is )?(?:fine|good|great|ok|okay|perfect)\b|hip (?:doesn'?t|does not|didn'?t) hurt/.test(t)) R.hipDuring = 0;
  if (I.flags && I.flags.length) R.flags = I.flags.slice();
  if (/without (?:stopping|walking|a break|breaks)|non-?stop|continuous(?:ly)?|\bstraight\b|whole (?:time|way)|all the way|no walk(?:ing)?(?: breaks?)?\b|never walked|didn'?t (?:stop|walk)/.test(t)) R.pattern = 'continuous';
  else if (/walk(?:ing)? breaks?|run[- \/]?walk|jog[- \/]?walk|with (?:some )?walking|walked (?:some|part|a bit|in between)|\bintervals?\b|\bmix(?:ed)?\b|on and off|stopped to walk/.test(t)) R.pattern = 'mixed';
  else if (/mostly walk|walked most|mainly walk/.test(t)) R.pattern = 'walk';
  const lg = t.match(/longest (?:jog|run|stretch|bout|block)[^\d]{0,14}(\d{1,2})/) || t.match(/(\d{1,2})\s*min(?:ute)?s? (?:straight|continuous(?:ly)?|without stopping|non-?stop)/);
  if (lg && (!R.minutes || +lg[1] < R.minutes)) { R.longest = +lg[1]; if (R.pattern !== 'walk') R.pattern = R.pattern === 'continuous' && R.longest < (R.minutes || 0) ? 'mixed' : (R.pattern || 'mixed'); }
  const jg = t.match(/\bjogg?ed (?:for )?(?:about |around |~)?(\d{1,2})\s*min/) || t.match(/(\d{1,2})\s*min(?:ute)?s? (?:of )?jogging\b/);
  if (jg && R.minutes && +jg[1] < R.minutes) { R.jogMin = +jg[1]; if (!R.pattern) R.pattern = 'mixed'; }
  if (/treadmill/.test(t)) R.surface = 'treadmill'; else if (/\b(?:outside|outdoors?|park|track|street|road|neighbou?rhood|trail|beach)\b/.test(t)) R.surface = 'outdoor';
  if (/avg (?:hr|heart rate)|heart rate|\bhr\b|bpm/.test(t)) { const hr = t.match(/(\d{2,3})\s*bpm/) || t.match(/(?:hr|heart rate)[^\d]{0,12}(\d{2,3})/); if (hr && +hr[1] >= 60 && +hr[1] <= 200) R.avgHR = +hr[1]; }
  return R;
}
function fmtPace(p) { if (!p) return ''; let m = Math.floor(p), sec = Math.round((p - m) * 60); if (sec === 60) { m++; sec = 0; } return m + ':' + String(sec).padStart(2, '0') + '/mi'; }
function callDate(w, today) {
  if (!w || w === 'tonight' || w === 'today') return today;
  if (w === 'tomorrow') return D.add(today, 1);
  if (w === 'yesterday') return D.add(today, -1);
  const k = WD.findIndex(n => w.replace(/^(this|next|on|last) /, '').startsWith(n));
  if (k < 0) return today;
  let d = (k - D.dow(today) + 7) % 7; if (/^next /.test(w) && d === 0) d = 7;
  return D.add(today, d);
}
function pastDate(w, today) {
  if (!w || w === 'today' || w === 'tonight') return today;
  if (w === 'yesterday') return D.add(today, -1);
  const k = WD.findIndex(n => w.replace(/^(this|next|on|last) /, '').startsWith(n));
  if (k < 0) return today;
  let d = (D.dow(today) - k + 7) % 7; if (d === 0 && /^last /.test(w)) d = 7;
  return D.add(today, -d);
}
function ctxOf(state, date) {
  const info = dayInfo(state, date), tm = (state.todayMode || {})[date] || {};
  let hip = hipStatus(state, date).level; if (tm.hip && hip === 'green') hip = 'amber';
  return { date, location: info.location, minutes: info.minutes || 0, energy: tm.energy || (info.status === 'postcall' ? 'low' : 'normal'), hip, extra: !!tm.extra, legs: !!tm.legs, cardioOverride: tm.cardioOverride, forceRun: tm.forceRun, fiveK: tm.fiveK, info, tm };
}
function previewDay(state, date, today) {
  const c = ctxOf(state, date), tm = c.tm;
  const p = planTwoWeeks(state, today || date).plan[date];
  let type = tm.sessionType || (tm.rest ? 'rest' : p ? p.type : 'rest');
  if (type === 'done') type = 'mobility'; if (type === 'past') type = 'rest';
  if (c.minutes < 10 && !tm.sessionType && !tm.minutes) type = 'rest';
  return generate(state, type, Object.assign({}, c, { minutes: c.minutes >= 10 ? c.minutes : 30 }));
}
const KIND = { run: 'run/walk', strength: 'strength', cardio: 'easy cardio', mobility: 'mobility', rest: 'rest', combo: 'run + strength', done: 'done' };
function coachReply(state, text, today) {
  const I = parseCoach(text);
  const out = []; const actions = [];
  const hip = hipStatus(state, today);
  const two = planTwoWeeks(state, today);
  const todayPlan = two.plan[today] || { type: 'rest' };
  const futureRef = I.refs.filter(r => r !== 'yesterday' && !/^last /.test(r) && !(I.precall && r === I.callWhen) && r !== I.callMoved)[0];
  const date = (I.want || I.callOff || I.dayOff || I.workDay) && futureRef ? callDate(futureRef, today) : (I.tomorrow && !I.precall && !I.callMoved ? D.add(today, 1) : today);
  const precallDate = I.precall ? callDate(I.callWhen, today) : null;
  const dl = date === today ? 'today' : D.label(date);
  let any = false, showPlan = false;
  const tm = {};
  const primary = []; // actions bundled into the main Apply button
  const sim = JSON.parse(JSON.stringify(state)); sim.days = sim.days || {}; sim.todayMode = sim.todayMode || {};

  // 1) schedule changes said in passing ("my call was cancelled", "I'm off tomorrow")
  if (I.callMoved) {
    any = true; showPlan = true;
    const to = callDate(I.callMoved, today);
    let from = null; for (let k = 0; k < 8 && !from; k++) { const d = D.add(today, k); if (d !== to && dayInfo(state, d).status === 'call') from = d; }
    const acts = [{ type: 'range', from: to, days: 1, patch: { status: 'call', minutes: 15, location: 'hospital' } }];
    sim.days[to] = Object.assign({}, sim.days[to] || {}, acts[0].patch);
    if (from) { const pat = (state.pattern || DEFAULT_PATTERN)[D.dow(from)] || {}; const fp = { status: pat.status === 'off' ? 'off' : 'work', minutes: pat.minutes || 45, location: 'gym' }; acts.push({ type: 'range', from, days: 1, patch: fp }); sim.days[from] = Object.assign({}, sim.days[from] || {}, fp); }
    primary.push(...acts);
    out.push('Call moved to ' + D.label(to) + (from ? ' (from ' + D.label(from) + ', which goes back to a normal ' + acts[1].patch.status + ' day)' : '') + '. ' + D.label(D.add(to, 1)) + ' becomes post-call, and the week re-balances.');
  }
  const curStatus = dayInfo(state, date).status;
  if ((I.dayOff || I.workDay) && !I.callOff && curStatus === 'call') {
    any = true;
    out.push((date === today ? 'Today' : D.label(date)) + ' is marked as a call day, so I\'ve left it as is. If the call is off, tell me “my call was cancelled”.');
    I.dayOff = I.workDay = false;
  }
  if (I.callOff || I.dayOff || I.workDay) {
    any = true; showPlan = true;
    const cur = dayInfo(state, date);
    const pat = (state.pattern || DEFAULT_PATTERN)[D.dow(date)] || {};
    const status = I.dayOff ? 'off' : 'work';
    const minutes = I.minutes || (status === 'off' ? Math.max(60, pat.status === 'off' ? pat.minutes : 60) : (pat.status === 'work' ? pat.minutes : 45));
    const location = cur.location === 'hospital' || !cur.location ? 'gym' : cur.location;
    const patch = { status, minutes, location };
    sim.days[date] = Object.assign({}, sim.days[date] || {}, patch);
    primary.push({ type: 'range', from: date, days: 1, patch });
    out.push((I.callOff ? 'Call is off — ' : '') + (date === today ? (I.callOff ? 'today' : 'Today') : D.label(date)) + ' is now a ' + (status === 'off' ? 'day off' : 'work day') + ' with ' + minutes + ' min available' + (cur.status === 'call' && D.add(date, 1) ? ', and ' + D.label(D.add(date, 1)) + ' is no longer a post-call day' : '') + '. The week re-balances around it.');
  }
  // 2) "was on call last night" when the schedule doesn't know about it
  if (I.postcall && dayInfo(state, today).status !== 'postcall' && !I.callOff) {
    actions.push({ label: 'Also mark yesterday as a call day', act: { type: 'range', from: D.add(today, -1), days: 1, patch: { status: 'call', minutes: 15, location: 'hospital' } } });
  }
  if (I.precall) {
    any = true;
    const cd = callDate(I.callWhen, today);
    const ci = dayInfo(state, cd);
    const mins = I.minutes || 15;
    const s2 = JSON.parse(JSON.stringify(state)); s2.days = s2.days || {}; s2.days[cd] = Object.assign({}, s2.days[cd] || {}, { status: 'call', minutes: mins, location: ci.location });
    const p2 = planTwoWeeks(s2, today).plan;
    const prev = [0, 1, 2, 3, 4].map(k => D.add(cd, k - 1)).filter(d => d >= today && p2[d]).map(d => D.label(d) + ': ' + (KIND[p2[d].type] || p2[d].type) + (d === cd ? ' (call)' : p2[d].info.status === 'postcall' ? ' (post-call)' : '')).join(' · ');
    out.push('Call on ' + (cd === today ? 'tonight' : D.label(cd)) + '. You\'re in the hospital, so no running or cardio — just an optional ' + mins + '-min bodyweight strength circuit (or rest), and the next day becomes a post-call recovery day automatically. If you feel fine post-call, you can still choose an easy run that day. Runs move to better-rested days.\n\nNew plan if you apply: ' + prev);
    actions.push({ label: 'Mark ' + (cd === today ? 'today' : D.label(cd)) + ' as a call day', act: { type: 'range', from: cd, days: 1, patch: { status: 'call', minutes: mins, location: ci.location } } });
  }
  if (I.postcall || I.low) {
    any = true;
    tm.energy = 'low';
    if (I.minutes) tm.minutes = I.minutes;
    if (I.want === 'run' || I.want === 'fivek') out.push((I.postcall ? 'Post-call' : 'Low energy') + ' noted. A run is still reasonable if you feel up to it — sleep loss mainly raises how hard it feels, so the rule is effort, not pace.');
    else {
      out.push((I.postcall ? 'Post-call is a recovery day first. ' : 'Low energy noted. ') + 'Sleep loss raises perceived effort and blunts strength and heart-rate response, so today is capped at an easy effort with no load increases.' + (I.minutes ? ' I\'ll fit it into ' + I.minutes + ' minutes.' : ''));
      if (!I.want && (todayPlan.type === 'run' || todayPlan.type === 'combo')) out.push('Your planned run moves to a better-rested day. If you\'d rather run anyway, tell me “I want to run today”.');
      else if (!I.want) out.push('Want to run anyway? Say “I want to run today” — an easy post-call run/walk is fine if you feel up to it.');
    }
  } else if (I.minutes && !I.travel && !(I.callOff || I.dayOff || I.workDay) && !I.logPast) { any = true; tm.minutes = I.minutes; out.push('Got it — ' + I.minutes + ' minutes. I\'ll trim to the highest-value pieces' + (I.minutes < 25 ? '; a shortened run keeps the habit but won\'t count toward advancing a stage.' : '.')); }
  if (I.home) { any = true; tm.location = 'home'; out.push('Switching to your home equipment. Machines are replaced with band, dumbbell or bodyweight options that keep the same training goal.'); }
  if (I.outdoor && !I.home) { any = true; tm.location = 'outdoor'; out.push('Outdoor version: run/walk on a flat route; strength uses bodyweight.'); }
  if (I.gym && !I.outdoor && dayInfo(sim, date).status === 'call') { any = true; out.push((date === today ? 'Today' : D.label(date)) + ' is marked as a call day (in the hospital). If that changed, tell me “my call was cancelled”.'); }
  else if (I.gym && !I.outdoor && dayInfo(sim, date).location !== 'gym') { any = true; tm.location = 'gym'; out.push('Gym it is — machines and treadmill back in.'); }
  if (I.treadmill) {
    any = true;
    out.push('Treadmill taken. Best option: run the same intervals outdoors (or an indoor track) — that keeps progression credit. If neither works, do 25–30 min on the bike or elliptical as aerobic work; it counts as cardio, not as a run, because cycling doesn\'t load bones and tendons the way running does.');
    actions.push({ label: 'Swap to outdoor run', act: { type: 'todayMode', date, patch: { cardioOverride: 'outdoor', sessionType: 'run', forceRun: true } } });
    actions.push({ label: 'Do bike/elliptical instead', act: { type: 'todayMode', date, patch: { sessionType: 'cardio', forceRun: null } } });
  }
  if (I.hip) {
    any = true;
    const p = I.hipPain;
    if ((I.flags && I.flags.length) || I.restPain || (p != null && p >= 6)) {
      out.push('Stop provocative exercise today. ' + ((I.flags && I.flags.length) ? 'Sharp groin pain, catching/locking or limping' : I.restPain ? 'Pain at rest or at night' : 'Pain at this level') + ' is outside what symptom-guided training should push through. If it persists beyond 1–2 weeks, recurs, or limits walking, get an orthopedic or sports-medicine assessment (exam ± imaging, physical therapy). Today: upper body, core, and only pain-free movement.');
      if (p != null || (I.flags && I.flags.length)) actions.push({ label: 'Log hip check' + (p != null ? ' (' + p + '/10)' : '') + ' + protect mode', act: { type: 'check', date: today, patch: Object.assign({ flags: I.flags || [] }, p != null ? { pain: p } : {}) } });
      else out.push('Tell me a number (e.g., “hip 4/10”) so I can log it accurately.');
      tm.hip = true;
    } else {
      if (p != null) actions.push({ label: 'Log hip check (' + p + '/10)', act: { type: 'check', date: today, patch: { pain: p, flags: [] } } });
      out.push('Hip discomfort noted' + (p != null ? ' (' + p + '/10)' : '') + '. Today\'s plan drops running and deeper hip-flexion work and keeps pain-free strength and low-impact cardio. Rule of thumb: ≤2/10 during exercise and back to baseline by the next morning. Tell me tomorrow how it feels.');
      tm.hip = true;
    }
  }
  // 3) explicit session request
  if (I.want) {
    any = true; showPlan = true;
    const ci = dayInfo(sim, date);
    const hipLvl = (tm.hip || ((state.todayMode || {})[date] || {}).hip) ? (hip.level === 'red' ? 'red' : 'amber') : hipStatus(state, date).level;
    const ranDay = d => completed(state).some(s => s.date === d && (s.type === 'run' || s.type === 'combo'));
    if (I.want === 'run' || I.want === 'fivek') {
      if (precallDate === date) {
        out.push('You\'re marking ' + (date === today ? 'today' : D.label(date)) + ' as a call day, so I won\'t schedule a run in it. If you have time before the call starts, an easy 20–30 min run/walk is fine off-plan — log it afterwards (“I ran 25 minutes today”).');
        showPlan = false;
      } else if (ci.status === 'call') {
        out.push((date === today ? 'Today' : D.label(date)) + ' is marked as a call day (in the hospital), so there\'s no run slot. If the call changed, apply below and I\'ll put the run in.');
        actions.unshift({ label: 'Not on call — run ' + dl, act: { type: 'multi', acts: [{ type: 'range', from: date, days: 1, patch: { status: 'work', minutes: I.minutes || 45, location: 'gym' } }, { type: 'todayMode', date, patch: { sessionType: 'run', forceRun: true, fiveK: I.want === 'fivek' ? true : null, rest: null } }] } });
        showPlan = false;
      } else if (hipLvl !== 'green') {
        out.push('I\'m not putting a run in ' + dl + ': hip status is ' + hipLvl + (hip.why ? ' (' + hip.why + ')' : '') + '. With FAI, impact is the first thing to drop while symptoms settle; low-impact cardio keeps the aerobic work going. Runs come back once the hip is back near baseline.');
        tm.sessionType = 'cardio'; tm.forceRun = null;
      } else if (ranDay(date)) {
        out.push('You already logged a run ' + dl + '. One run a day is plenty at this stage — optional mobility instead.');
        tm.sessionType = 'mobility';
      } else {
        tm.sessionType = 'run'; tm.forceRun = true; tm.rest = null;
        tm.fiveK = I.want === 'fivek' ? true : null;
        const ev = evalStage(state, date);
        const lines = [];
        if (I.want === 'fivek') lines.push(ev.stage >= 9 ? 'Your 5K attempt is set.' : 'Your 5K is set as a run/walk at your current stage (' + ev.stage + '): your normal jogging, the rest of the 3.1 mi brisk walking. Jogging volume stays at your stage, so this is safe at any point.' + (fiveKWindow(date) ? '' : ' It\'s earlier than the planned final week, so treat it as a dress rehearsal — it won\'t change your stage.'));
        else lines.push('Yes — run ' + dl + ' at your current stage (' + STAGES[ev.stage - 1].label + ').');
        if (ci.status === 'postcall' || tm.energy === 'low') lines.push('On a post-call day keep it conversational (effort ≤5/10) and stop early if your legs feel heavy — a shorter run still counts for consistency.');
        if (ranDay(D.add(date, -1))) lines.push('You ran yesterday. Back-to-back run days raise injury risk at this stage — go ahead only if your legs and hip feel fresh; otherwise the bike is the better call today.');
        lines.push('The rest of the week re-balances so runs stay spaced out.');
        out.push(lines.join(' '));
      }
    } else {
      tm.sessionType = I.want; tm.forceRun = null; tm.fiveK = null; tm.rest = null;
      if (I.want === 'cardio' && I.mod) tm.cardioOverride = I.mod;
      out.push(({ strength: 'Strength ' + dl + ' it is.', cardio: (I.mod ? ({ bike: 'Bike', elliptical: 'Elliptical', walk: 'Brisk walk' }[I.mod]) : 'Easy cardio') + ' ' + dl + ' — good aerobic work. For the 5K, remember it counts as cardio, not as a run; your run stage moves only with run/walks.', mobility: 'Mobility ' + dl + ' — a good recovery choice.' })[I.want] + ' The week re-balances around it.');
    }
  }
  if (I.legs) {
    any = true; showPlan = true; tm.legs = true;
    if (!I.want || I.want === 'strength') {
      if (!I.want) { tm.sessionType = 'strength'; tm.forceRun = null; tm.fiveK = null; tm.rest = null; }
      out.push('Legs get the day off: upper body and core at normal effort, plus only light bodyweight glute bridges and side-lying abduction to keep the hip stabilizers working. ' + (completed(state).some(s => s.date === D.add(date, -1) && s.run) ? 'Heavy legs the day after a run are expected — this lets them recover for the next one. ' : '') + 'If the legs are sore rather than just tired, or the hip joins in, tell me.');
    }
  }
  // 4) logging something already done
  if (I.logPast) {
    any = true;
    const pd = pastDate(I.refs.filter(r => r === 'yesterday' || r === 'today' || /^(last |on )?(sun|mon|tue|wed|thu|fri|sat)/.test(r))[0], today);
    const type = I.logPast === 'run' ? 'run' : I.logPast === 'strength' ? 'strength' : I.logPast === 'mobility' ? 'mobility' : 'cardio';
    const mod = ['bike', 'elliptical', 'walk'].includes(I.logPast) ? I.logPast : null;
    const already = completed(state).some(s => s.date === pd && (type === 'run' ? !!s.run : sessionKind(s) === type));
    if (already) { out.push('That ' + KIND[type] + ' on ' + (pd === today ? 'today' : D.label(pd)) + ' is already in your log.'); }
    else {
    if (type === 'run' || (I.logPast === 'walk' && I.run && I.run.distance)) {
      const R = I.run || {}; const ev = evalStage(state, pd), st = STAGES[ev.stage - 1];
      const bits = [R.minutes ? R.minutes + ' min' : null, R.distance ? R.distance + ' mi' : null, R.paceMin ? fmtPace(R.paceMin) + (R.mph ? '' : ' (~' + (Math.round(600 / R.paceMin) / 10) + ' mph)') : null].filter(Boolean);
      const lines = ['Got it — ' + (I.logPast === 'walk' ? 'walk' : 'run') + ' on ' + (pd === today ? 'today' : D.label(pd)) + (bits.length ? ': ' + bits.join(', ') : '') + '.'];
      if (I.logPast !== 'walk' && R.paceMin && R.paceMin >= 15 && R.pattern !== 'walk') lines.push('That average pace is brisk-walking speed, so this was most likely a jog/walk mix rather than continuous jogging — that\'s fine, and exactly what this phase calls for.');
      if (R.pattern === 'continuous' && R.minutes && st.mode !== '5k' && R.minutes >= 2 * Math.max(1, st.jog / 60) && R.minutes >= 8) lines.push('If you really jogged all ' + R.minutes + ' min without walking, that is far beyond your current stage (' + st.label + '). It counts as a strong run, but I still move you up one stage at a time: tendons, bone and the hip adapt slower than heart and lungs, and that gap is where returning runners at 55 get hurt.');
      const need = []; if (!R.pattern) need.push('how much was jogging vs walking'); if (R.rpe == null) need.push('effort'); if (R.hipDuring == null) need.push('hip');
      lines.push('Tap Log it — one screen, prefilled' + (need.length ? '; just add ' + need.join(', ') : '') + ', then Save. ' + (I.logPast === 'walk' ? 'It counts as cardio.' : 'It counts as one of this week\'s runs, and if the jogging matches your stage with effort ≤6 and a quiet hip, it counts toward the next stage. The rest of the week re-plans around it (no run tomorrow).'));
      out.push(lines.join(' '));
      actions.unshift({ label: 'Log it', act: { type: 'logPast', date: pd, kind: I.logPast === 'walk' ? 'walk' : 'run', quick: true, minutes: (I.run && I.run.minutes) || I.minutes || null, run: Object.assign({}, R, { minutes: R.minutes || I.minutes || null }) } });
    } else {
    out.push('Let\'s log it: ' + KIND[type] + (mod ? ' (' + mod + ')' : '') + ' on ' + (pd === today ? 'today' : D.label(pd)) + (I.minutes ? ', ' + I.minutes + ' min' : '') + '. Tap below — it opens prefilled so you can confirm the details and effort.');
    actions.unshift({ label: 'Log it', act: { type: 'logPast', date: pd, kind: type, mod, minutes: I.minutes || null } });
    }
    }
  }
  if (I.travel) {
    any = true;
    const n = I.travelDays || (I.travelNextWeek ? 7 : 3);
    const start = I.travelNextWeek ? D.add(D.monday(today), 7) : I.tomorrow ? D.add(today, 1) : today;
    out.push('Travel mode for ' + n + ' day' + (n > 1 ? 's' : '') + ' from ' + D.label(start) + ': home/hotel equipment, ' + (I.minutes || 30) + ' min available. Expect short bodyweight strength, outdoor or hotel-treadmill run/walks, and no catch-up cramming afterwards.');
    actions.push({ label: 'Mark ' + n + ' travel day' + (n > 1 ? 's' : ''), act: { type: 'range', from: start, days: n, patch: { status: 'travel', location: 'home', minutes: I.minutes || 30 } } });
  }
  if (I.missed) {
    any = true;
    const ev = evalStage(state, today);
    out.push('No penalty and no make-up sessions. The plan already redistributed what\'s left of this week without stacking runs on back-to-back days' + (two.w1.dropped.length ? ' (dropped this week: ' + two.w1.dropped.join(', ') + ' — better than cramming)' : '') + '. ' + (ev.gapNote || ('You stay at run stage ' + ev.stage + '. A step back happens only after a 10-day running gap.')));
  }
  if (I.rest && !I.want) { any = true; tm.rest = true; tm.sessionType = null; out.push('Rest day it is. The remaining sessions shift to your other available days.'); }
  if (I.more) {
    any = true;
    if (hip.level !== 'green') out.push('I\'d hold off: your hip status is ' + hip.level + '. Feeling good is a reason to keep today clean, not to add load.');
    else {
      const lastRpe = completed(state).slice(-1)[0];
      out.push('Fine to add a little: +1 set on up to three exercises and 10 extra easy minutes. I won\'t add jogging volume beyond your stage — cardiovascular fitness improves faster than tendons, bone and the hip adapt, which is where returning runners usually get hurt.' + (lastRpe && lastRpe.rpe >= 8 ? ' Note: your last session was logged at ' + lastRpe.rpe + '/10, so keep the extra genuinely easy.' : ''));
      tm.extra = true;
    }
  }
  if (Object.keys(tm).length) { primary.push({ type: 'todayMode', date, patch: tm }); sim.todayMode[date] = Object.assign({}, sim.todayMode[date] || {}, tm); for (const k of Object.keys(sim.todayMode[date])) if (sim.todayMode[date][k] == null) delete sim.todayMode[date][k]; }
  if (primary.length) actions.unshift({ label: 'Apply to ' + dl, act: primary.length === 1 ? primary[0] : { type: 'multi', acts: primary } });
  if (I.progress) {
    any = true;
    const r = readiness(state, today), g = goalOutlook(state, today);
    out.push('Program week ' + programWeek(today) + ' of 9, run stage ' + g.stage + ' of 9 (' + STAGES[g.stage - 1].label + '), ' + g.daysLeft + ' days to your 5K. At ~' + (Math.round(g.rate * 10) / 10) + ' runs/week (based on ' + g.basis + '), best case you reach stage ' + g.projected + ' (' + g.projectedLabel + ') by race day. ' + g.verdict + '\n\nNext-stage checklist: ' + r.items.map(i => (i.ok ? '✓ ' : '○ ') + i.label).join('; ') + '.');
  }
  if (I.today || !any || showPlan) {
    const w = previewDay(sim, date, today);
    const tp = (planTwoWeeks(sim, today).plan[date] || {}).type;
    if (I.today || any) out.push((date === today ? 'Today' : D.label(date)) + ': ' + w.title + ' (~' + w.est + ' min). ' + w.items.filter(i => !i.warm).slice(0, 6).map(i => i.kind === 'intervals' ? i.label : i.name).join(' · ') + (tp === 'done' && !(sim.todayMode[date] || {}).sessionType ? ' — you already trained today; this is optional.' : ''));
    else out.push('I can change today\'s session, your schedule and your logs. Try: “I want to run today”, “My call was cancelled, I\'m off”, “On call last night, 20 minutes”, “I\'d rather bike”, “I ran 22 min, 1.2 miles, jog/walk, effort 5, hip fine”, “Can\'t get to the gym”, “Hip is sore 3/10”, “Traveling 3 days”, “Am I on track for the 5K?”');
    if ((I.today || any) && !I.want && w.type !== 'run' && dayInfo(sim, date).status === 'postcall' && hipStatus(state, date).level === 'green' && !tm.hip) out.push('Feeling up to a run? An easy post-call run/walk is fine — tell me “I want to run today” or pick it under Alternatives on Today.');
  }
  return { text: out.join('\n\n'), actions, intents: I };
}


/* ---------------- initial state ---------------- */
function seedState() {
  const now = new Date().toISOString();
  const day1 = {
    id: 's-2026-12-01-day1', date: '2026-12-01', type: 'strength', planned: 'strength', template: 'A', status: 'completed', title: 'Day 1 — full body + stationary cycling',
    startedAt: '2026-12-01T12:00:00.000Z', endedAt: null, elapsedMs: 0, durationMin: null, rpe: null, energy: null, updatedAt: now,
    hip: { before: null, during: null, after: null, flags: [] },
    notes: 'Initial workout. Not yet recorded: cycling duration and resistance, heart rate, weights, hip symptoms. Tap Edit to add them.',
    items: [
      { kind: 'cardio', mod: 'bike', name: 'Stationary bike (seated, in place of treadmill)', minutes: null, log: { minutes: null, resistance: null, avgHR: null, distance: null }, done: true },
      ...[['glute_bridge', 2, 12], ['standing_abd', 2, 12], ['sit_to_stand_high', 2, 10], ['machine_chest_press', 2, 12], ['seated_cable_row', 2, 12], ['calf_raise', 2, 15]].map(([id, n, r]) => {
        const e = byId[id]; return { kind: 'ex', exId: id, name: e.name, pat: e.pat, targetSets: n, reps: r, secs: null, side: !!e.side, rest: e.rest, cue: e.cue, hipNote: e.hipNote, hipLevel: e.hip, demo: yt(e.name), sets: Array.from({ length: n }, () => ({ reps: r, weight: null, done: true })) };
      }),
      (() => { const e = byId.forearm_plank; return { kind: 'ex', exId: 'forearm_plank', name: e.name, pat: e.pat, targetSets: 2, reps: null, secs: 30, side: false, rest: e.rest, cue: e.cue, hipNote: '', hipLevel: 0, demo: yt(e.name), sets: [{ secs: 30, done: true }, { secs: 30, done: true }] }; })(),
    ],
  };
  return {
    v: 1, updatedAt: now,
    profile: { name: '', age: 55, sex: 'M', condition: 'FAI', start: PROGRAM.start, race: PROGRAM.race, maxHR: 170 },
    settings: { homeEquip: ['band', 'bench', 'step'], runModality: 'treadmill' },
    pattern: JSON.parse(JSON.stringify(DEFAULT_PATTERN)), days: {}, todayMode: {}, exclusions: ['rower'], stageOverrides: [],
    sessions: { [day1.id]: day1 }, checks: {}, activeId: null, coach: [], patternSet: false,
  };
}

const API = { seedState, D, PROGRAM, STAGES, L, byId, CARDIO, MOBILITY, AVOID, PAT_NAME, TEMPLATES, DEFAULT_PATTERN, HIP_COPY,
  programWeek, stageCap, equipFor, sessionsList, completed, lastPerformance, loadSuggestion, hipEntries, hipBaseline, hipStatus,
  evalStage, judgeRun, readiness, dayInfo, planWeek, planTwoWeeks, generate, alternatives, estMin, parseCoach, coachReply, countsOf, sessionKind,
  goalOutlook, fiveKWindow, fiveKInfo, ctxOf, previewDay, freeRunStage, freeJog, parseRunDetails, fmtPace };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.FE = API;
})(typeof window !== 'undefined' ? window : globalThis);

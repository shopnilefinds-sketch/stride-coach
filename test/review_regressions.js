const FE=require('../engine.js');
const T='2026-12-05'; const base=()=>{const s=FE.seedState(); return s;};
const call=()=>{const s=base(); s.days[T]={status:'call',minutes:15,location:'hospital'}; return s;};
let F=0; const chk=(name,cond,info='')=>{ if(!cond)F++; console.log((cond?'ok  ':'FAIL')+' '+name+(cond?'':'  '+info)); };
process.on('exit',()=>{ console.log(F?F+' failed':'all passed'); process.exitCode=F?1:0; });
const top=r=>r.actions[0]&&r.actions[0].act; const flat=a=>!a?[]:a.type==='multi'?a.acts:[a];
const runs=r=>flat(top(r)).some(a=>a.patch&&a.patch.sessionType==='run');
const statusCh=r=>flat(top(r)).some(a=>a.type==='range'&&a.from===T&&a.patch.status!=='call');
// #1
for (const m of ["I'm free for 20 minutes, can I run?","I'm off now, want to run","I'm working tonight but want to run","After a long work day I want to run"]) { const r=FE.coachReply(call(),m,T); chk('#1 call kept: '+m, (r.actions[0] && /^Not on call/.test(r.actions[0].label)) || (!statusCh(r) && !runs(r)), r.text.slice(0,90)); }
{ const r=FE.coachReply(base(),"I'm off to the gym",T); chk('#1 off to the gym not day off', !flat(top(r)).some(a=>a.type==='range')); }
// #2
for (const m of ["I don't feel like running today","I'd rather not run today","Should I skip my run today?"]) { const r=FE.coachReply(base(),m,T); chk('#2 no run: '+m, !runs(r), JSON.stringify(top(r))); }
{ const r=FE.coachReply(base(),"I'd like to bike instead of running",T); chk('#2 bike instead of running', r.intents.want==='cardio'&&r.intents.mod==='bike', JSON.stringify(r.intents)); }
// #3
{ const r=FE.coachReply(base(),"I ran late at work, only have 20 minutes",T); chk('#3 ran late -> 20 min, no log', !r.intents.logPast && top(r).patch.minutes===20, JSON.stringify(top(r))); }
{ const r=FE.coachReply(base(),"I ran out of time today",T); chk('#3 ran out of time no log', !r.intents.logPast); }
{ const r=FE.coachReply(base(),"I had a run planned but I'm exhausted",T); chk('#3 had a run planned no log', !r.intents.logPast); }
{ const r=FE.coachReply(base(),"I walked to the gym and want to run",T); chk('#3 walked + want run', r.intents.want==='run' && !r.intents.logPast); }
// #6
{ const r=FE.coachReply(base(),"I'm on call tomorrow so I want to run today",T); const a=flat(top(r)).find(a=>a.type==='todayMode'); chk('#6 run today not on call day', a&&a.date===T&&a.patch.sessionType==='run', JSON.stringify(top(r))); }
{ const r=FE.coachReply(base(),"I'm on call tonight, can I run before?",T); chk('#6 call tonight: no contradictory run apply', !runs(r), JSON.stringify(r.actions.map(a=>a.label))); }
// #7
{ const s=call(); const r=FE.coachReply(s,"My call was moved to Thursday",T); const a=flat(top(r)); chk('#7 call moved', a.some(x=>x.from==='2026-12-10'&&x.patch.status==='call') && a.some(x=>x.from===T&&x.patch.status!=='call'), JSON.stringify(a)); }
// #8
{ let s=base(); s.stageOverrides=[{date:'2027-01-20',stage:9}]; s.sessions.x={id:'x',date:'2027-01-27',type:'run',status:'completed',rpe:5,hip:{before:0,during:0,after:0,flags:[]},run:{stage:9,mode:'5k',finished:true}};
  const w=FE.generate(s,'run',{date:'2027-01-30',minutes:60,location:'gym'}); chk('#8 race day 5K not downgraded', w.items.some(i=>i.mode==='5k'), w.title); }
// #9
{ const r=FE.coachReply(base(),"My hip pain is 0/10 today, want to run",T); chk('#9 hip 0/10 allows run', runs(r), r.text.slice(0,80)); }
{ const r=FE.coachReply(base(),"My hip feels better, can I run?",T); chk('#9 hip better allows run', runs(r)); }
{ const r=FE.coachReply(base(),"hip is sore 4/10",T); chk('#9 hip 4 logs check', r.actions.some(a=>a.act.type==='check'&&a.act.patch.pain===4)); }
// #10
{ const s=base(); s.todayMode[T]={hip:true}; const r=FE.coachReply(s,"I want to run today",T); chk('#10 hip toggle respected', !runs(r)); }
// #11
{ const s=base(); s.sessions.r={id:'r',date:T,type:'run',status:'completed',run:{stage:1,mode:'intervals',repsDone:8,repsPlanned:8}}; const r=FE.coachReply(s,"I want to do my 5K today",T); chk('#11 no second run via 5K', !runs(r)); }
// #12
{ chk('#12 1 hour 30 minutes', FE.parseCoach('I have 1 hour 30 minutes').minutes===90); }
// #13
{ const r=FE.coachReply(base(),"going away next week for a conference",T); const a=r.actions.find(a=>a.act.type==='range'); chk('#13 travel next week', a&&a.act.from==='2026-12-07'&&a.act.days===7, JSON.stringify(a&&a.act)); }
// #14
{ const r=FE.coachReply(call(),"I'm going to the gym today",T); chk('#14 gym on call day', !/Gym it is/.test(r.text)); }
// regressions
{ const r=FE.coachReply(base(),"I need to run today",T); chk('reg: run request', runs(r)); }
{ const r=FE.coachReply(call(),"My call was cancelled, I'm off today",T); chk('reg: cancel', flat(top(r)).some(a=>a.patch&&a.patch.status==='off')); }
{ const r=FE.coachReply(base(),"I'm off tomorrow",T); chk('reg: off tomorrow', flat(top(r)).some(a=>a.from==='2026-12-06'&&a.patch.status==='off')); }
{ const r=FE.coachReply(base(),"I ran 25 minutes yesterday",T); chk('reg: log run', top(r).type==='logPast'&&top(r).minutes===25); }

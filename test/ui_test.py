import asyncio, json, sys
from playwright.async_api import async_playwright
BASE='http://localhost:8765/index.html'
errs=[]; results=[]
def ok(name, cond, info=''):
    results.append((name, bool(cond))); print(('ok  ' if cond else 'FAIL'), name, info)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, color_scheme='dark', is_mobile=True, has_touch=True)
        await ctx.add_init_script("window.__STRIDE_TODAY = localStorage.getItem('fakeToday') || undefined;")
        pg = await ctx.new_page()
        pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE); await pg.evaluate("localStorage.setItem('fakeToday','2026-12-01')"); await pg.reload(); await pg.wait_for_timeout(400)
        await pg.evaluate("if (window.__STRIDE_TODAY !== '2026-12-01') { window.__STRIDE_TODAY = '2026-12-01'; window.__stride.render(); }")
        await pg.screenshot(path='shots/01_today_day1.png', full_page=True)
        txt = await pg.inner_text('main'); ok('Day 1 shown as done today', 'Done today' in txt and 'Day 1' in txt)
        # move to Dec 2
        await pg.evaluate("localStorage.setItem('fakeToday','2026-12-02')"); await pg.reload(); await pg.wait_for_timeout(400)
        txt = await pg.inner_text('main'); ok('Dec 2 plan is a run (stage 1)', 'Run/walk · Stage 1' in txt, txt[:200].replace('\n',' | '))
        await pg.screenshot(path='shots/02_today_run.png', full_page=True)
        # morning check prompt visible (Dec 1 session yesterday)
        ok('morning check prompt shown', 'Morning hip check' in txt)
        await pg.click('.card.lane [data-act=scale][data-k=morning][data-v="1"]'); await pg.click('[data-act=saveMorning]')
        st = await pg.evaluate("window.__stride.S.checks['2026-12-02']"); ok('morning check saved', st and st['pain']==1)
        # limited time 20
        await pg.click('[data-act=tm][data-k=minutes][data-v="20"]'); txt = await pg.inner_text('main')
        ok('20-min run is shortened', 'shortened' in txt.lower() or 'Shortened' in txt, '')
        # home
        await pg.click('[data-act=tm][data-k=location][data-v=home]'); txt = await pg.inner_text('main'); ok('home -> outdoor run', 'Outdoor run/walk' in txt)
        # hip discomfort
        await pg.click('[data-act=tmt][data-k=hip]'); txt = await pg.inner_text('main'); ok('hip discomfort swaps run to low-impact', 'Low-impact cardio' in txt and 'Stage 1' not in txt.split('Next days')[0])
        await pg.screenshot(path='shots/03_today_hip_home.png', full_page=True)
        await pg.click('[data-act=tmt][data-k=hip]')
        # low energy
        await pg.click('[data-act=tmt][data-k=energy]'); txt = await pg.inner_text('main'); ok('low energy defers run', 'run deferred' in txt)
        await pg.click('[data-act=tmReset]'); txt = await pg.inner_text('main'); ok('reset restores run', 'Run/walk · Stage 1' in txt)
        # start workout
        await pg.click('[data-act=start]'); await pg.wait_for_timeout(200)
        ok('workout view active', '#workout' in pg.url)
        await pg.click('[data-act=scale][data-k=hipBefore][data-v="0"]')
        await pg.click('[data-act=setDone][data-i="0"][data-j="0"]'); rest = await pg.inner_text('#rest'); ok('rest timer appears', 'Rest' in rest)
        await pg.click('[data-act=restSkip]')
        # interval timer
        idx = await pg.evaluate("window.__stride.S.sessions[window.__stride.S.activeId].items.findIndex(i=>i.kind==='intervals')")
        await pg.click(f'[data-act=tStart][data-i="{idx}"]'); await pg.wait_for_timeout(600)
        t1 = await pg.inner_text(f'#tm{idx}'); ok('interval timer running (warm-up)', 'Warm-up' in t1, t1.replace('\n',' '))
        await pg.click(f'[data-act=tSkip][data-i="{idx}"]'); await pg.wait_for_timeout(500)
        t2 = await pg.inner_text(f'#tm{idx}'); ok('timer advances to Jog 1/8', 'Jog 1/8' in t2, t2.replace('\n',' '))
        await pg.click(f'[data-act=tSkip][data-i="{idx}"]'); await pg.wait_for_timeout(700)
        rd = await pg.evaluate(f"window.__stride.S.sessions[window.__stride.S.activeId].items[{idx}].log.repsDone"); ok('completed jog counted', rd==1, str(rd))
        await pg.screenshot(path='shots/04_workout.png', full_page=True)
        # set reps to all 8 manually via stepper
        for _ in range(7): await pg.click(f'[data-act=step][data-i="{idx}"][data-k=repsDone][data-d="1"]')
        # treadmill swap -> outdoor keeps intervals
        await pg.click(f'[data-act=replace][data-i="{idx}"]'); sh = await pg.inner_text('#sheet'); ok('swap sheet shows outdoor + bike note', 'Outdoor run/walk' in sh and 'not as a run' in sh)
        await pg.click('[data-act=rmod][data-v=outdoor]'); nm = await pg.evaluate(f"window.__stride.S.sessions[window.__stride.S.activeId].items[{idx}]"); ok('swap to outdoor kept intervals', nm['kind']=='intervals' and nm['mod']=='outdoor' and nm['log']['repsDone']==8)
        # replace an exercise (glute bridge index 0) at home
        await pg.click('[data-act=replace][data-i="0"]'); await pg.click('[data-act=rloc][data-v=home]'); sh = await pg.inner_text('#sheet')
        ok('glute bridge alternatives listed', 'Single-leg glute bridge' in sh)
        await pg.click('[data-act=rpick][data-v=sl_bridge]'); it0 = await pg.evaluate("window.__stride.S.sessions[window.__stride.S.activeId].items[0]"); ok('replacement applied', it0['exId']=='sl_bridge' and it0['replacedFrom']=='glute_bridge')
        # add exercise
        await pg.click('[data-act=addEx]'); await pg.click('[data-act=addPick][data-v=dead_bug]'); n = await pg.evaluate("window.__stride.S.sessions[window.__stride.S.activeId].items.slice(-1)[0].exId"); ok('added exercise', n=='dead_bug')
        # pause
        await pg.click('[data-act=pause]'); pz = await pg.evaluate("window.__stride.S.sessions[window.__stride.S.activeId].paused"); ok('paused', pz)
        await pg.click('[data-act=pause]')
        # persistence mid-workout
        await pg.reload(); await pg.wait_for_timeout(400); txt = await pg.inner_text('main'); ok('in-progress workout survives reload', 'Hip right now' in txt)
        await pg.click('[data-act=scale][data-k=hipDuring][data-v="1"]')
        await pg.click('[data-act=finish]'); await pg.click('[data-act=scale][data-k=fRpe][data-v="5"]'); await pg.click('[data-act=scale][data-k=fHip][data-v="1"]')
        await pg.click('[data-act=finishSave]'); await pg.wait_for_timeout(300); sh = await pg.inner_text('#sheet'); ok('summary shown with pending morning check', 'morning' in sh.lower(), sh.replace('\n',' | ')[:300])
        await pg.screenshot(path='shots/05_summary.png')
        await pg.click('[data-act=close]')
        s = await pg.evaluate("Object.values(window.__stride.S.sessions).filter(s=>s.date==='2026-12-02')[0]"); ok('session saved as run', s['type']=='run' and s['run']['repsDone']==8 and s['status']=='completed', s['type'])
        # next morning check -> qualifies
        await pg.evaluate("localStorage.setItem('fakeToday','2026-12-03')"); await pg.reload(); await pg.wait_for_timeout(300)
        await pg.click('.card.lane [data-act=scale][data-k=morning][data-v="0"]'); await pg.click('[data-act=saveMorning]')
        ev = await pg.evaluate("FE.evalStage(window.__stride.S,'2026-12-03')"); ok('run qualified after morning check', ev['wins']==1, str(ev['log'][-1]))
        # schedule: mark Dec 4 call -> Dec 5 post-call
        await pg.goto(BASE+'#schedule'); await pg.wait_for_timeout(300)
        await pg.click('[data-act=preview][data-d="2026-12-04"]'); await pg.click('#sheet [data-act=editAvail]'); await pg.click('[data-act=sv][data-k=status][data-v=call]'); await pg.click('[data-act=sv][data-k=minutes][data-v="20"]'); await pg.click('[data-act=saveDay]')
        info = await pg.evaluate("FE.dayInfo(window.__stride.S,'2026-12-05')"); ok('call -> next day post-call', info['status']=='postcall')
        pl = await pg.evaluate("FE.planTwoWeeks(window.__stride.S,'2026-12-03').plan['2026-12-05'].type"); ok('post-call day light', pl in ('rest','mobility','cardio'), pl)
        await pg.screenshot(path='shots/06_schedule.png', full_page=True)
        # default pattern edit
        await pg.click('[data-act=pat][data-d="3"]'); await pg.click('[data-act=sv][data-k=minutes][data-v="0"]'); await pg.click('[data-act=saveDay]')
        ok('pattern edit saved', await pg.evaluate("window.__stride.S.pattern[3].minutes")==0)
        # coach
        await pg.goto(BASE+'#coach'); await pg.wait_for_timeout(200)
        await pg.fill('#cin', 'I was on call last night and only have 20 minutes'); await pg.press('#cin','Enter'); await pg.wait_for_timeout(200)
        txt = await pg.inner_text('main'); ok('coach replies', 'Post-call' in txt)
        await pg.click('[data-act=capply][data-j="0"]'); tm = await pg.evaluate("window.__stride.S.todayMode['2026-12-03']"); ok('coach action applied', tm.get('energy')=='low' and tm.get('minutes')==20, str(tm))
        await pg.click('[data-act=cq][data-v="I am traveling for three days"]'); await pg.wait_for_timeout(100)
        btns = await pg.query_selector_all('[data-act=capply]'); await btns[-1].click() if btns else None
        tr = await pg.evaluate("[0,1,2].map(k=>FE.dayInfo(window.__stride.S, FE.D.add('2026-12-03',k)).status)"); ok('travel range applied', tr==['travel']*3, str(tr))
        await pg.click('[data-act=cq][data-v="Am I progressing toward my 5K?"]')
        await pg.screenshot(path='shots/07_coach.png', full_page=True)
        # progress + edit day 1
        await pg.goto(BASE+'#progress'); await pg.wait_for_timeout(300); txt = await pg.inner_text('main'); ok('progress renders', 'days' in txt and 'Ready for the next stage' in txt)
        await pg.screenshot(path='shots/08_progress.png', full_page=True)
        await pg.click('[data-act=edit][data-id="s-2026-12-01-day1"]'); await pg.wait_for_timeout(200)
        await pg.fill('[data-ch=log][data-i="0"][data-k=minutes]', '15'); await pg.press('[data-ch=log][data-i="0"][data-k=minutes]','Tab')
        await pg.fill('[data-ch=set][data-i="4"][data-j="0"][data-k=weight]', '50'); await pg.press('[data-ch=set][data-i="4"][data-j="0"][data-k=weight]','Tab')
        await pg.screenshot(path='shots/09_edit_day1.png', full_page=True)
        await pg.click('[data-act=doneEdit]'); d1 = await pg.evaluate("window.__stride.S.sessions['s-2026-12-01-day1']")
        ok('day 1 corrected', d1['items'][0]['log']['minutes']==15 and d1['items'][4]['sets'][0]['weight']==50 and d1['type']=='strength', d1['type'])
        # settings / export
        await pg.click('[data-act=settings]'); sh = await pg.inner_text('#sheet'); ok('settings open', 'Home equipment' in sh)
        await pg.screenshot(path='shots/10_settings.png')
        # import roundtrip
        data = await pg.evaluate("JSON.stringify(window.__stride.S)")
        await pg.fill('#pasteData', data) if await pg.is_visible('#pasteData') else None
        # light theme render check
        await pg.evaluate("document.documentElement.dataset.theme='light'"); await pg.click('[data-act=close]') if await pg.query_selector('[data-act=close]') else None
        await pg.goto(BASE+'#today'); await pg.evaluate("document.documentElement.dataset.theme='light'"); await pg.wait_for_timeout(200); await pg.screenshot(path='shots/11_light.png')

        # preview a future day and pick an alternative
        await pg.evaluate("localStorage.setItem('fakeToday','2026-12-02')"); await pg.goto(BASE+'#today'); await pg.reload(); await pg.wait_for_timeout(300)
        await pg.click('main [data-act=preview][data-d="2026-12-04"]', timeout=5000); await pg.wait_for_timeout(150)
        sh = await pg.inner_text('#sheet'); ok('preview shows full workout + alternatives', 'Alternatives for' in sh and 'min' in sh, sh[:160].replace('\n',' | '))
        await pg.screenshot(path='shots/12_preview.png', full_page=False)
        await pg.click('#sheet [data-act=type][data-v=strength]'); await pg.wait_for_timeout(150)
        tm = await pg.evaluate("window.__stride.S.todayMode['2026-12-04']"); ok('future pick stored', tm and tm.get('sessionType')=='strength', str(tm))
        pl = await pg.evaluate("(()=>{const p=FE.planTwoWeeks(window.__stride.S,'2026-12-02').plan; return [p['2026-12-03'].type,p['2026-12-04'].type,p['2026-12-05'].type,p['2026-12-06'].type]})()")
        ok('planner honors pick and keeps spacing', pl[1]=='strength' and not (pl[0] in ('strength','combo')) and not (pl[2] in ('strength','combo')), str(pl))
        sh = await pg.inner_text('#sheet'); ok('sheet now shows picked strength', 'Strength' in sh.split('Alternatives')[0])
        await pg.click('#sheet [data-act=tmReset]'); tm = await pg.evaluate("window.__stride.S.todayMode['2026-12-04']"); ok('back to original plan', not tm)
        await pg.click('#sheet [data-act=close]')
        await pg.goto(BASE+'#schedule'); await pg.wait_for_timeout(200); await pg.click('[data-act=preview][data-d="2026-12-05"]'); sh = await pg.inner_text('#sheet'); ok('schedule row opens preview', 'Alternatives' in sh)
        await pg.click('#sheet [data-act=close]')
        # horizontal overflow check across views
        for v in ['today','schedule','workout','progress','coach']:
            await pg.goto(BASE+'#'+v); await pg.wait_for_timeout(150)
            ow = await pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1"); ok('no horizontal overflow: '+v, not ow)
        await b.close()
asyncio.run(main())
print('console errors:', errs)
print(sum(r for _,r in results), '/', len(results), 'passed')

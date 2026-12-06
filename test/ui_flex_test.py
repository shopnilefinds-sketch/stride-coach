# Journeys for v2 flexibility: post-call run, coach session requests, schedule changes, quick logging, 5K at any stage.
import asyncio
from playwright.async_api import async_playwright
BASE='http://localhost:8765/index.html'
errs=[]; results=[]
def ok(name, cond, info=''):
    results.append((name, bool(cond))); print(('ok  ' if cond else 'FAIL'), name, info)
S = "window.__stride.S"
async def day(pg, d, hash=''):
    await pg.evaluate(f"localStorage.setItem('fakeToday','{d}')"); await pg.goto(BASE+hash); await pg.reload(); await pg.wait_for_timeout(350)
async def coach(pg, msg):
    await pg.goto(BASE+'#coach'); await pg.wait_for_timeout(200)
    await pg.fill('#cin', msg); await pg.press('#cin', 'Enter'); await pg.wait_for_timeout(250)
    return await pg.evaluate(f"{S}.coach.slice(-1)[0]")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2, color_scheme='dark', is_mobile=True, has_touch=True)
        await ctx.add_init_script("window.__STRIDE_TODAY = localStorage.getItem('fakeToday') || undefined;")
        pg = await ctx.new_page()
        pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE); await pg.evaluate("localStorage.clear()"); await day(pg, '2026-12-04', '#schedule')
        # Mark Fri Dec 4 as call via state (schedule UI covered by ui_test.py)
        await pg.evaluate(f"{S}.days['2026-12-04']={{status:'call',minutes:15,location:'hospital'}}; localStorage.setItem('stride.v1', JSON.stringify({S}))")
        # --- Journey 1: post-call Saturday, wants to run (the reported problem)
        await day(pg, '2026-12-05')
        txt = await pg.inner_text('main')
        ok('Sat is post-call, default is not a run', 'Post-call' in txt and 'Run/walk · Stage' not in txt.split('Alternatives')[0], txt[:160].replace('\n',' | '))
        alt = await pg.inner_text('.card.lane')
        ok('Alternatives offer a real run on post-call day', 'Run/walk · Stage 1' in alt.split('Alternatives')[1], '')
        await pg.screenshot(path='shots/v2_01_postcall_today.png', full_page=True)
        ok('Post-call: "Run instead" shown near the top', 'Run instead' in txt.split('Where')[0], '')
        await pg.click('.card.lane [data-act=type][data-v=run]'); await pg.wait_for_timeout(250)
        txt = await pg.inner_text('main')
        ok('Picking run alternative puts run in today', 'Run/walk · Stage 1' in txt.split('Alternatives')[0] and 'your call' in txt.lower(), '')
        await pg.screenshot(path='shots/v2_02_postcall_run_picked.png', full_page=True)
        await pg.click('.card.lane [data-act=tmReset]'); await pg.wait_for_timeout(200)
        # same via coach
        m = await coach(pg, 'I was post call, I need to run today')
        ok('Coach agrees to post-call run', 'Yes — run today' in m['text'] and m['actions'][0]['act']['patch'].get('forceRun'), m['text'][:200].replace('\n',' '))
        await pg.screenshot(path='shots/v2_03_coach_run.png', full_page=True)
        await pg.click('[data-act=capply][data-j="0"]'); await pg.wait_for_timeout(200)
        await pg.goto(BASE+'#today'); await pg.wait_for_timeout(250); txt = await pg.inner_text('main')
        ok('After Apply, Today shows the run', 'Run/walk · Stage 1' in txt.split('Alternatives')[0], '')
        # quick logging: start, one tap complete, finish
        await pg.click('[data-act=start]'); await pg.wait_for_timeout(200)
        await pg.click('[data-act=scale][data-k=hipBefore][data-v="0"]')
        await pg.click('[data-act=quickAll]'); await pg.wait_for_timeout(200)
        sh = await pg.inner_text('#sheet'); ok('One-tap complete opens finish sheet', 'ffort' in sh, sh[:80])
        await pg.click('[data-act=scale][data-k=fRpe][data-v="5"]'); await pg.click('[data-act=scale][data-k=fHip][data-v="1"]'); await pg.click('[data-act=finishSave]'); await pg.wait_for_timeout(250)
        s = await pg.evaluate(f"Object.values({S}.sessions).filter(s=>s.date==='2026-12-05' && !s.deleted)[0]")
        ok('Post-call run saved as a full run', s['type']=='run' and s['run']['repsDone']==8, str(s.get('run')))
        await pg.click('[data-act=close]')
        # planner rebalanced: no run tomorrow (Sun) after Sat run
        nxt = await pg.evaluate(f"FE.planTwoWeeks({S},'2026-12-05').plan['2026-12-06'].type"); ok('No back-to-back run planned next day', nxt not in ('run','combo'), nxt)
        # --- Journey 2: per-exercise "All sets"
        await day(pg, '2026-12-07')
        m = await coach(pg, 'I want to do strength today')
        await pg.click('[data-act=capply][data-j="0"]'); await pg.goto(BASE+'#today'); await pg.wait_for_timeout(200)
        await pg.click('[data-act=start]'); await pg.wait_for_timeout(200)
        await pg.click('[data-act=allSets][data-i="0"]'); await pg.wait_for_timeout(150)
        it0 = await pg.evaluate(f"{S}.sessions[{S}.activeId].items[0].sets.every(x=>x.done)"); ok('"All sets" marks every set of an exercise', it0)
        await pg.click('[data-act=restSkip]') if await pg.locator('[data-act=restSkip]').count() else None
        await pg.click('[data-act=discard]'); await pg.click('[data-act=confirmYes]'); await pg.wait_for_timeout(150)
        # --- Journey 2b: Legs tired chip -> upper body + core
        await day(pg, '2026-12-07')
        await pg.click('.card.lane [data-act=tmt][data-k=legs]'); await pg.wait_for_timeout(200)
        txt = await pg.inner_text('main')
        if 'Upper body + core' not in txt.split('Alternatives')[0]:
            await pg.click('.card.lane .opt[data-act=type][data-v=strength]'); await pg.wait_for_timeout(200); txt = await pg.inner_text('main')
        ok('Legs tired chip gives upper body + core', 'Upper body + core' in txt.split('Alternatives')[0] and 'Low step-up' not in txt.split('Alternatives')[0], '')
        await pg.screenshot(path='shots/v2_06_legs_tired.png', full_page=True)
        await pg.click('.card.lane [data-act=tmReset]'); await pg.wait_for_timeout(150)
        # --- Journey 3: call cancelled
        await pg.evaluate(f"{S}.days['2026-12-08']={{status:'call',minutes:15,location:'hospital'}}; localStorage.setItem('stride.v1', JSON.stringify({S}))")
        await day(pg, '2026-12-08')
        m = await coach(pg, 'My call was cancelled, I am off today')
        await pg.click('[data-act=capply][data-j="0"]'); await pg.wait_for_timeout(150)
        st = await pg.evaluate(f"[FE.dayInfo({S},'2026-12-08').status, FE.dayInfo({S},'2026-12-09').status]")
        ok('Call cancelled -> day off, next day not post-call', st == ['off','work'], str(st))
        # --- Journey 4: run requested on a call day offers combined fix
        await pg.evaluate(f"{S}.days['2026-12-10']={{status:'call',minutes:15,location:'hospital'}}; localStorage.setItem('stride.v1', JSON.stringify({S}))")
        await day(pg, '2026-12-10')
        m = await coach(pg, 'I need to run today')
        ok('Run on call day: explains + offers not-on-call fix', 'call day' in m['text'] and m['actions'][0]['act']['type']=='multi', m['actions'][0]['label'])
        await pg.click('[data-act=capply][data-j="0"]'); await pg.goto(BASE+'#today'); await pg.wait_for_timeout(200); txt = await pg.inner_text('main')
        ok('Combined fix puts a run in', 'Run/walk · Stage' in txt.split('Alternatives')[0], txt[:120].replace('\n',' | '))
        # --- Journey 5: natural-language past log counts as a run
        await day(pg, '2026-12-12')
        m = await coach(pg, 'I ran 25 minutes yesterday')
        await pg.click('[data-act=capply][data-j="0"]'); await pg.wait_for_timeout(250)
        ok('Log-it opens the editor', '#workout' in pg.url and 'Save changes' in await pg.inner_text('main'))
        await pg.click('[data-act=doneEdit]'); await pg.wait_for_timeout(200)
        s = await pg.evaluate(f"Object.values({S}.sessions).filter(s=>s.date==='2026-12-11' && !s.deleted)[0]")
        ok('Past run counts as a run (bug fixed)', s and s['type']=='run' and s['run']['repsDone']>0 and s['durationMin']==25, str(s and s.get('run')))
        # past log from the sheet also counts
        await pg.goto(BASE+'#workout'); await pg.wait_for_timeout(150)
        await pg.click('[data-act=logPast]'); await pg.click('[data-act=pv][data-k=type][data-v=run]'); await pg.fill('#pDate','2026-12-09'); await pg.click('[data-act=pastCreate]'); await pg.click('[data-act=doneEdit]'); await pg.wait_for_timeout(150)
        s = await pg.evaluate(f"Object.values({S}.sessions).filter(s=>s.date==='2026-12-09' && !s.deleted && s.run)[0]")
        ok('"Log a past workout" run counts as a run', s and s['run']['repsDone']>0)
        # --- Journey 6: 5K at whatever stage, race window + progress outlook
        await day(pg, '2027-01-24')
        txt = await pg.inner_text('main')
        ok('Race window offers 5K run/walk at current stage', '5K run/walk at your Stage' in txt, '')
        await pg.goto(BASE+'#progress'); await pg.wait_for_timeout(200); txt = await pg.inner_text('main')
        ok('Progress shows 5K outlook', '5K outlook' in txt and 'best case' in txt, '')
        await pg.screenshot(path='shots/v2_04_progress.png', full_page=True)
        await day(pg, '2027-01-31')
        txt = await pg.inner_text('main'); pl = await pg.evaluate(f"FE.planTwoWeeks({S},'2027-01-31').plan['2027-01-31'].type")
        m = await coach(pg, 'I want to do my 5K today')
        ok('Race day: coach sets the 5K', 'Your 5K is set' in m['text'] and m['actions'][0]['act']['patch'].get('fiveK'), m['text'][:120])
        await pg.click('[data-act=capply][data-j="0"]'); await pg.goto(BASE+'#today'); await pg.wait_for_timeout(200); txt = await pg.inner_text('main')
        ok('Race day Today shows 5K session', '5K run/walk' in txt.split('Alternatives')[0], '')
        await pg.screenshot(path='shots/v2_05_raceday.png', full_page=True)
        for v in ['today','workout','progress','coach']:
            await pg.goto(BASE+'#'+v); await pg.wait_for_timeout(150)
            w = await pg.evaluate("document.documentElement.scrollWidth"); ok('no horizontal overflow: '+v, w <= 392, str(w))
        print('console errors:', errs)
        print(sum(1 for _,c in results if c), '/', len(results), 'passed')
        await b.close()
asyncio.run(main())

#!/usr/bin/env python3
"""Expected values for the V3 audit, worked out from the stored files alone.
This is separate code: it imports nothing from public/ and shares no helper with the page.
Usage: python3 -I tools/audit/oracle.py FROZEN_DIR > expected.json
It prints counts, sums and hashes. The files it reads are private and are never copied into the repository."""
import hashlib, json, math, statistics as st, sys
from collections import Counter

D = sys.argv[1].rstrip('/') + '/data/'


def load(n):
    with open(D + n) as f:
        return json.load(f)


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


L = load('signals.json')
sig, asof, ema, uni = L['sig'], L['asOf'], load('ema-signals.json')['sig'], {x['s']: x for x in load('universe.json')['stocks']}


def digest(ids):
    return hashlib.sha256('\n'.join(sorted(ids)).encode()).hexdigest()[:16]


# ---- one record, read from the raw fields ----
def wave_level(r):
    """The published correction of 23 Dec 2026: a target or invalidation that is not a positive price is not a level."""
    bad = r.get('lq') or (r.get('t1') is not None and not r['t1'] > 0) or (r.get('inv') is not None and not r['inv'] > 0)
    return not bad and r.get('t1') is not None and r.get('inv') is not None


def rec(r, is_ema):
    good = (num(r.get('tr')) and num(r.get('ir'))) if is_ema else wave_level(r)
    o = r.get('o') if good and r.get('o') in ('T', 'I', 'N') else ('P' if good else 'Z')
    u, get = uni.get(r['s'], {}), lambda d, k: d[k] if num(d.get(k)) else None
    return dict(id='%s|%s' % (r['s'], r['d']), s=r['s'], d=r['d'], o=o, sd=-1 if r.get('sd') == -1 else 1, tf=r.get('tf') or '', k=r['k'],
                org='start' if r.get('i') else 'recount' if r.get('rc') else 'new', flag=bool(r.get('mq')),
                mc=get(r, 'mc'), adv=get(r, 'adv'), mcn=get(u, 'mc'), advn=get(u, 'adv'), **{h: get(r, h) for h in ('r1', 'r5', 'r21', 'rl')})


W, E = [rec(r, False) for r in sig], [rec(r, True) for r in ema]


def tally(a):
    c = Counter(x['o'] for x in a)
    dec = c['T'] + c['I']
    return dict(n=len(a), stocks=len({x['s'] for x in a}), T=c['T'], I=c['I'], P=c['P'], Z=c['Z'], N=c['N'], decided=dec,
                share=round(100 * c['T'] / dec, 1) if dec >= 20 else None, ids=digest(x['id'] for x in a),
                byOutcome={o: digest(x['id'] for x in a if x['o'] == o) for o in 'TIPZN'})


CAP, LIQ = [100, 500, 1000, 5000, 10000, 50000], [50, 5, 1, 0]


def cap_group(v):
    return 'x' if v is None or v < 0 else str(sum(1 for e in CAP if v >= e))


def liq_group(v):
    return 'x' if v is None or v < 0 else str(next(i for i, e in enumerate(LIQ) if v >= e))


def key(x, by, est):
    if by == 'cap':
        return cap_group(x['mc'] if x['mc'] is not None else x['mcn'] if est else None)
    if by == 'liq':
        return liq_group(x['adv'] if x['adv'] is not None else x['advn'] if est else None)
    return (x['tf'] or 'x') if by == 'tf' else x['k']


def groups(a, by, est=False):
    m = {}
    for x in a:
        m.setdefault(key(x, by, est), []).append(x)
    return {g: tally(v) for g, v in sorted(m.items())}


def horizon(a):
    out = {}
    for h in ('r1', 'r5', 'r21'):
        v = [x[h] for x in a if x[h] is not None]
        out[h] = dict(known=len(v), pending=len(a) - len(v), median=round(100 * st.median(v), 2) if len(v) >= 30 else None,
                      up=round(100 * sum(1 for y in v if y > 0) / len(v)) if len(v) >= 30 else None)
    return out


def scoped(eng, org, side, noflag):
    return [x for x in (W if eng == 'nw' else E) if (eng == 'ema' or not org or x['org'] == org)
            and (not side or x['sd'] == (1 if side == 'bull' else -1)) and not (eng == 'nw' and noflag and x['flag'])]


perf = {}
for eng in ('nw', 'ema'):
    for org in (('new', 'start', 'recount', '') if eng == 'nw' else ('',)):
        for side in ('bull', 'bear', ''):
            for nf in ((False, True) if eng == 'nw' else (False,)):
                a = scoped(eng, org, side, nf)
                perf['|'.join([eng, org, side, '1' if nf else '0'])] = dict(
                    tally=tally(a), horizons=horizon(a), cap=groups(a, 'cap'), capEst=groups(a, 'cap', True), liq=groups(a, 'liq'),
                    liqEst=groups(a, 'liq', True), tf=groups(a, 'tf'), setup=groups(a, 'setup'),
                    recorded=dict(cap=sum(1 for x in a if x['mc'] is not None), capEst=sum(1 for x in a if x['mc'] is None and x['mcn'] is not None),
                                  liq=sum(1 for x in a if x['adv'] is not None), liqEst=sum(1 for x in a if x['adv'] is None and x['advn'] is not None)))
lev = [x for x in W if x['o'] != 'Z']


def core(x):
    m, a = (x['mc'] if x['mc'] is not None else x['mcn']), (x['adv'] if x['adv'] is not None else x['advn'])
    return m is not None and a is not None and m >= 1000 and a >= 1


all_origins = dict(levels=len(lev), core=tally([x for x in lev if core(x)]), recordedCap=sum(1 for x in lev if x['mc'] is not None),
                   estimated=sum(1 for x in lev if x['mc'] is None), origins=Counter(x['org'] for x in W))
rl = [(x['id'], round(100 * x['rl'], 8)) for x in scoped('nw', 'new', 'bull', False) if x['rl'] is not None]
strict = {n: dict(n=len(v), ids=digest(v)) for n, v in dict(gt5=[i for i, v in rl if v > 5], ltm5=[i for i, v in rl if v < -5], mid=[i for i, v in rl if 2 <= v <= 5]).items()}

# ---- the paper books: whole shares, one equal slot each, bought at the stored fill plus 0.2% ----
F, paper = load('top-forward.json'), {}
days = sorted({d for b in F['books'].values() for p in b['pos'] for d, _ in p.get('dr') or []})
for size in (10, 25, 50):
    P = sorted((p for p in F['books'][str(size)]['pos'] if p.get('ed') and (p.get('ep') or 0) > 0 and p.get('dr')), key=lambda p: (p['ed'], p['rk']))
    cash, book, nav = 1e7, [], []
    for d in days:
        for p in P:
            if p['ed'] == d:
                px = p['ep'] * 1.002
                n = math.floor(min(1e7 / size, cash) / px)
                if n >= 1:
                    cash -= n * px
                    book.append([p, n * px, True])
        for b in book:
            if b[2]:
                b[1] *= 1 + dict(map(tuple, b[0]['dr'])).get(d, 0)
                if b[0].get('xd') and b[0]['xd'] <= d and b[0]['st'] != 'open':
                    cash += b[1]
                    b[2] = False
        nav.append(cash + sum(b[1] for b in book if b[2]))
    peak, fall = 1e7, 0.0
    for v in nav:
        peak = max(peak, v)
        fall = min(fall, v / peak - 1)
    s = F['summary'][str(size)]
    paper[size] = dict(days=len(days), nav=round(nav[-1]) if nav else None, net=round(nav[-1] - 1e7) if nav else None, pct=round(100 * (nav[-1] / 1e7 - 1), 2) if nav else None,
                       fall=round(100 * fall, 2), open=sum(1 for b in book if b[2]), closed=sum(1 for p in F['books'][str(size)]['pos'] if p['st'] not in ('open', 'wait') and p.get('xd')), storedClosed=s['closed'], need=s['need'])

# ---- the Pattern Radar list ----
R = load('structure-radar.json')
rows = [dict(zip(R['cols'], r)) for r in R['rows']]
for r in rows:
    u = uni.get(r['s'], {})
    same = u.get('d') == r['last'] and 'D' in (r['tf'], r['evtf'])
    C, T = r.get('cl') or (u.get('p') if same and num(u.get('p')) else None), r['trig']
    r['to'] = r['past'] = None
    if C and T:
        if r['st'] == 'Forming':
            r['to'] = T / C - 1
        elif r['st'] in ('After a break', 'Daily close above', 'Window complete'):
            r['past'] = (-1 if r['dir'] == -1 else 1) * (C / T - 1)


def fresh(r):
    a = r['st'] == 'After a break' and r['state'] in ('breakout', 'breakdown') and r['resn'] is not None and r['resn'] <= (2 if r['tf'] == 'D' else 0)
    return a or (r['st'] == 'Daily close above' and r['resn'] is not None and r['resn'] <= 2)


Q = dict(fresh=fresh, near=lambda r: r['st'] == 'Forming' and r['to'] is not None and abs(r['to']) <= 0.03,
         retest=lambda r: r['st'] == 'After a break' and r['state'] == 'held retest', failed=lambda r: r['st'] == 'Failed', all=lambda r: True)
radar = {}
for k, f in Q.items():
    m = [r for r in rows if f(r)]
    radar[k] = dict(setups=len(m), stocks=len({r['s'] for r in m}), rows=len({(r['s'], r['tf']) for r in m}), ids=digest(r['id'] for r in m))
flt = [r for r in rows if fresh(r) and r['dir'] == 1 and r['rv'] is not None and r['rv'] >= 1.5]
radar['freshBullVol'] = dict(setups=len(flt), ids=digest(r['id'] for r in flt))
radar['values'] = {r['id']: dict(s=r['s'], tf=r['tf'], st=r['st'], trig=r['trig'], to=None if r['to'] is None else round(100 * r['to'], 2),
                                 past=None if r['past'] is None else round(100 * r['past'], 2)) for r in rows if r['s'] in ('SBIN', 'ADVENTHTL', 'AEGISVOPAK')}

wave = [s for s in load('exit-research.json')['summary']['all'] if s['policy'] == 'wave'][0]
print(json.dumps(dict(asOf=asof, perf=perf, allOrigins=all_origins, strict=strict, paper=paper, radar=radar, exit=dict(studied=wave['signals'], filled=wave['filled']))))

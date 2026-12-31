#!/usr/bin/env python3
"""Independent audit of the second reading of the signal logs. Imports nothing from public/ or scripts/: every rule is written again here from its description.
python3 -I tools/audit/preipo.py FROZEN_DIR CSV_DIR RESULT.json    (CSV_DIR comes from tools/e2e/pi-files.cjs). Exit 1 when any check fails."""
import csv, datetime as dt, glob, hashlib, json, os, sys
from collections import Counter
from decimal import Decimal as D, ROUND_HALF_UP
F, CSVS, OUT = sys.argv[1].rstrip('/'), sys.argv[2], sys.argv[3]
def load(p):
    with open(p, encoding='utf-8') as f: return json.load(f)
U = {x['s']: x for x in load(F + '/data/universe.json')['stocks']}; NW = load(F + '/data/signals.json'); EM = load(F + '/data/ema-signals.json'); ASOF = NW['asOf']
SPLIT = {('BOSCHLTD', '2026-12-23'): 20}  # 1 share into 5, then 3 bonus shares for 1: 5 x 4. Company action reported 27 Nov 2026
FIX = '2026-12-22'  # last signal day on which weekly candles could still pass as months
coarse = {s for s, x in U.items() if x.get('mq')} | {r['s'] for r in NW['sig'] if r.get('mq')}
res = []
def check(cid, ok, what, got=''): res.append(dict(id=cid, ok=bool(ok), what=what, got=str(got)[:400])); print('ok  ' if ok else 'FAIL', cid, what, '' if ok else '| ' + str(got)[:300])
def num(v): return isinstance(v, (int, float)) and not isinstance(v, bool)
def key(r, ema): return f"ema|{r['s']}|{r['d']}|{r['tf']}{r['n']}|{r['k']}" if ema else f"nw|{r['s']}|{r['d']}|{r['k']}"
def levels(r, ema):
    if ema: return (r['p'] * r['tr'], r['p'] * r['ir']) if num(r.get('tr')) and num(r.get('ir')) else (None, None)
    return (r['t1x'] if 't1x' in r else r.get('t1')), r.get('inv')
def judge(r, ema):
    """original outcome, outcome after checks, and why"""
    t, i = levels(r, ema); sd = -1 if r.get('sd') == -1 else 1; o = r.get('o0', r.get('ox', r.get('o'))); o = o if o in ('T', 'I', 'N') else 'open'
    first = r['po'] if not ema and r.get('po') is not None and not r.get('adj') else r['p']; why = []
    if (r['tf'] == 'M' and r['d'] <= FIX and (r.get('mq') or r['s'] in coarse)) if ema else r.get('mq'): why.append('input')
    if t is None or i is None: return 'none', 'none', why
    if t <= 0 or i <= 0: return ('none' if not ema else o), 'none', why + ['impossible']
    lo, hi = (i, t) if sd == 1 else (t, i)
    if not lo < first < hi:
        fac = next((f for (s, ex), f in SPLIT.items() if s == r['s'] and ex > r['d']), None)
        if fac and lo / fac < r['p'] < hi / fac: why.append('restated')
        else: return o, 'none', why + ['order']
    n = r.get('nb' if ema else 'n') or 0; u = U.get(r['s'])
    if o == 'open' and u and num(u.get('p')) and r['d'] < ASOF and ((n == 0 and u['d'] > r['d']) or (n and r.get('ld') and r['ld'] < u['d'])): return o, 'cannot', why
    return o, o, why
T = {}
for name, rows, ema in (('nw', NW['sig'], False), ('ema', EM['sig'], True)):
    ids = [key(r, ema) for r in rows]; check('ID-' + name, len(ids) == len(set(ids)), f'{len(ids)} {name} records, every ID once', len(ids) - len(set(ids)))
    T[name] = [(key(r, ema), r, *judge(r, ema)) for r in rows]
# --- downloaded files: every strategy, direction and basis against the lists made here
WORD = {'T': 'Target first', 'I': 'Invalidation first', 'N': 'Ended with neither', 'open': 'Open', 'none': 'No usable levels', 'cannot': 'Cannot be scored'}
def readcsv(p):
    with open(p, encoding='utf-8-sig', newline='') as f: rows = list(csv.reader(f))
    h = next(i for i, r in enumerate(rows) if 'Record ID' in r); return dict((r[0], r[1] if len(r) > 1 else '') for r in rows[:h] if r), [dict(zip(rows[h], r)) for r in rows[h + 1:] if len(r) == len(rows[h])]
summary, FILES = {}, {}
for name in ('nw', 'ema'):
    for d, sd in (('bull', 1), ('bear', -1)):
        full = [x for x in T[name] if (x[1].get('sd') or 1) == sd]; kept = [x for x in full if 'input' not in x[4]]
        cnt = lambda a, k: dict(Counter(x[k] for x in a)); b, a = cnt(full, 2), cnt(kept, 3)
        summary[f'{name}-{d}'] = dict(before=dict(rows=len(full), **b), after=dict(rows=len(kept), **a), leftOut=len(full) - len(kept), wrongOrder=[x[0] for x in full if 'order' in x[4]], impossible=sum('impossible' in x[4] for x in full), orderAndInput=sum('order' in x[4] and 'input' in x[4] for x in full))
        for basis, want in (('checked', kept), ('original', full)):
            head, rows = readcsv(f'{CSVS}/{name}-{d}-{basis}.csv'); FILES[name, d, basis] = {r['Record ID']: r for r in rows}; got = FILES[name, d, basis]; tag = f'{name} {d} {basis}'
            check('CSV-SET', len(rows) == len(got) == len(want) and set(got) == {x[0] for x in want}, f'{tag}: the file holds exactly the {len(want)} expected IDs', (len(rows), len(want), list(set(got) ^ {x[0] for x in want})[:5]))
            bad = [x[0] for x in want if x[0] in got and (got[x[0]]['Outcome in the original log'], got[x[0]]['Outcome after checks']) != (WORD[x[2]], WORD[x[3]])]
            check('CSV-OUT', not bad, f'{tag}: outcome before and after checks agree on every row', bad[:6]); check('CSV-HEAD', head.get('Strategy') and head.get('Basis') and head.get('Prices to the close of') == ASOF, f'{tag}: strategy, basis and date stand in the file', head)
        o, c = set(FILES[name, d, 'original']), set(FILES[name, d, 'checked']); check('CSV-SUB', c <= o and all(FILES[name, d, 'original'][i]['In quality-checked view'] == ('yes' if i in c else 'no') for i in o), f'{name} {d}: the checked file is part of the full log and the full log marks which')
# --- returns: signed change at full precision from the two prices, and never a zero that stands for "missing"
worst = []; compared = 0
for name, ema in (('nw', False), ('ema', True)):
    allr = {**FILES[name, 'bull', 'original'], **FILES[name, 'bear', 'original']}; col = 'Since signal %' if name == 'nw' else 'Return since signal %'
    for i, r, *_ in T[name]:
        g, u = allr[i], U.get(r['s']); n = r.get('nb' if ema else 'n') or 0; sd = -1 if r.get('sd') == -1 else 1
        if n == 0 and g[col] in ('0', '-0', '0.00'): worst.append((i, 'zero without a session'))
        if g[col] == '' or not u or not num(u.get('p')) or g['Date of that close'] != u.get('d'): continue
        compared += 1; want = sd * (D(str(u['p'])) / D(str(r['p'])) - 1) * 100
        if abs(want - D(g[col])) > D('0.011') + D('0.6') / D(str(r['p'])): worst.append((i, g[col], str(want)[:8]))
check('RET', not worst, f'{compared} returns equal the signed change between the two prices; none is a stand-in zero', worst[:6])
# --- exact sessions: the number stored against the number of trading days between the two dates
hol = {'2026-12-25'}; ses = []; d0 = dt.date(2026, 12, 1)
while d0.isoformat() <= ASOF:
    if d0.weekday() < 5 and d0.isoformat() not in hol: ses.append(d0.isoformat())
    d0 += dt.timedelta(1)
bad = []; cn = 0
for name, ema in (('nw', False), ('ema', True)):
    for i, r, *_ in T[name]:
        n = r.get('nb' if ema else 'n') or 0; u = U.get(r['s']); end = r.get('ld') or (u or {}).get('d')
        if not n or r['d'] not in ses or end not in ses: continue
        cn += 1
        if ses.index(end) - ses.index(r['d']) != n: bad.append((i, end, n))
check('SES', not bad, f'{cn - len(bad)} of {cn} session counts equal the trading days between the two dates', bad[:8])
# --- first level reached, from the candles themselves, for the stocks whose candles are kept
bad = []; cn = 0
for p in glob.glob(F + '/api/chart_*_1d.json'):
    s = os.path.basename(p)[6:-8]; bars = [((dt.datetime.fromtimestamp(b['t'] / 1000, dt.timezone.utc) + dt.timedelta(hours=5.5)).date().isoformat(), b) for b in load(p)['bars']]
    for name, ema in (('nw', False), ('ema', True)):
        for i, r, o0, o1, why in T[name]:
            t, v = levels(r, ema)
            if r['s'] != s or t is None or v is None or t <= 0 or v <= 0: continue
            sd = -1 if r.get('sd') == -1 else 1; hit = 'open'
            for d, b in bars:
                if d <= r['d'] or d > ASOF: continue
                stop = b['l'] <= v if sd == 1 else b['h'] >= v; tgt = b['h'] >= t if sd == 1 else b['l'] <= t
                if stop or tgt: hit = 'I' if stop else 'T'; break
            cn += 1
            if hit != o0: bad.append((i, hit, o0))
check('PATH', cn and not bad, f'{cn} records of the stocks with stored candles: the first level reached is the one in the log (both on one day counts as invalidation)', bad[:8])
# --- the size group of the brief, on whatever day the files are from
g = [x for x in T['nw'] if x[1]['sd'] == 1 and not x[1].get('i') and not x[1].get('rc') and num(x[1].get('mc')) and 1000 <= x[1]['mc'] < 5000]
grp = dict(rows=len(g), stocks=len({x[1]['s'] for x in g}), withoutLevels=sum(x[2] == 'none' for x in g), above10=[x[1]['s'] for x in g if num(x[1].get('rl')) and x[1]['rl'] > 0.10])
check('GRP', {x[0] for x in g} <= set(FILES['nw', 'bull', 'original']), f"group of ₹1,000 to under ₹5,000 crore: {grp['rows']} rows, all inside the full log", grp)
# --- paper books in whole paise, from the stored positions
X = load(F + '/data/top-forward.json'); books = {}
for size in (10, 25, 50):
    P = X['books'][str(size)]['pos']; ids = [(p['s'], p['ld']) for p in P]; act = [p for p in P if p.get('ed') and p['st'] != 'no-fill' and p.get('dr')]
    books[size] = dict(positions=len(P), entered=len(act), open=sum(p['st'] == 'open' for p in act)); s = X['summary'][str(size)]
    check('BOOK', len(ids) == len(set(ids)) and s['open'] == books[size]['open'] and s['closed'] == s['target'] + s['invalidation'] + s['timeExit'] and s['listed'] == len(P), f'Top {size}: no position twice, and open and closed counts add up', (books[size], {k: s[k] for k in ('listed', 'open', 'closed')}))
out = dict(asOf=ASOF, summary=summary, group=grp, books=books, checks=res); json.dump(out, open(OUT, 'w'), indent=1)
print(json.dumps(summary, indent=None)); fail = sum(not r['ok'] for r in res); print(f'checks {len(res)} failed {fail}'); sys.exit(1 if fail else 0)

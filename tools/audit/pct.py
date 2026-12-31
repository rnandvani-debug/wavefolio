#!/usr/bin/env python3
"""Second calculation of the percentage study. Written apart from public/pct/: reads the stored logs and candles itself, chooses the signals itself,
works in exact decimals (no tolerance), and compares with the files and tables the page produced.
Usage: pct.py FROZEN_DIR CAPTURE_DIR RESULT.json"""
import csv, json, os, re, sys
from decimal import Decimal as D, getcontext
getcontext().prec = 40
FZ, CAP, OUT = sys.argv[1:4]
load = lambda p: json.load(open(p, encoding='utf-8'), parse_float=D, parse_int=D)
nw = load(FZ + '/data/signals.json')['sig']; ema = load(FZ + '/data/ema-signals.json')['sig']; uni = load(FZ + '/data/universe.json')['stocks']
ix = load(FZ + '/data/paths/index.json'); mon = {m: load(f'{FZ}/data/paths/{m}.json') for m in ix['months']}; days = ix['days']; assert not ix['splits'], 'this frozen record has no splits'
cand = {}
for m in mon.values():
    for s, L in m['s'].items():
        for d, b in zip(m['days'], L): cand.setdefault(s, {})[d] = b if b and len(b) == 4 else None
weekly = {u['s'] for u in uni if u.get('mq')} | {r['s'] for r in nw if r.get('mq')}
def usable(b): return b and all(v > 0 for v in b) and b[1] * D('1.000001') >= max(b[0], b[2], b[3]) and b[2] <= min(b[0], b[1], b[3]) * D('1.000001')
def one(r, dr, t, s, h):
    c = cand.get(r['s'], {}); b0 = c.get(r['d'])
    if r['d'] not in days or not b0 or not b0[3] > 0: return dict(st='Reference not usable')
    R = b0[3]; ps = [D(r[k]) for k in ('p', 'po', 'p1') if r.get(k)]
    if not any(abs(R - p) <= max(D('0.0051'), p * D('0.0005')) for p in ps): return dict(st='Reference not usable')
    after = [d for d in days if d > r['d']][:h]; tg = R * (100 + dr * t) / 100; sp = None if s is None else R * (100 - dr * s) / 100
    first = None; hole = None; hi = lo = last = None; anyhole = None
    for k, d in enumerate(after, 1):
        b = c.get(d)
        if not usable(b):
            anyhole = anyhole or d
            if first is None and hole is None: hole = d
            continue
        o, H, L, C = b; good = (lambda v: v >= tg) if dr > 0 else (lambda v: v <= tg); bad = (lambda v: False) if sp is None else (lambda v: v <= sp) if dr > 0 else (lambda v: v >= sp)
        if first is None and hole is None:
            G = H if dr > 0 else L; B = L if dr > 0 else H
            e = 'T' if good(o) else 'S' if bad(o) else 'U' if good(G) and bad(B) else 'T' if good(G) else 'S' if bad(B) else None
            if e: first = (e, d, k)
        hi = H if hi is None else max(hi, H); lo = L if lo is None else min(lo, L); last = C
    full = len(after) == h
    st = 'Missing data' if hole else 'Still waiting' if not full else {None: 'Neither' if s is not None else 'Not reached', 'T': 'Target first', 'S': 'Stop first', 'U': 'Order unclear'}[first and first[0]]
    mv = None if anyhole or last is None else dict(fav=max(D(0), (hi / R - 1) if dr > 0 else 1 - lo / R) * 100, adv=max(D(0), (1 - lo / R) if dr > 0 else hi / R - 1) * 100, chg=dr * (last / R - 1) * 100)
    return dict(st=st, first=first, R=R, tg=tg, sp=sp, mv=mv, full=full)
res = []; ck = lambda i, what, ok, x='': res.append([i, bool(ok), what, str(x)[:300]])
def pick(z):
    out = []
    for r in (nw if z['s'] == 'nw' else ema):
        dr = -1 if r.get('sd') == -1 else 1
        if z['d'] != 'both' and dr != (1 if z['d'] == 'bull' else -1): continue
        if z['s'] == 'nw' and (r.get('i') or r.get('rc') or r.get('mq')): continue
        if z['s'] == 'ema' and r['tf'] == 'M' and r['d'] <= '2026-12-22' and (r.get('mq') or r['s'] in weekly): continue
        rid = f"nw|{r['s']}|{r['d']}|{r['k']}" if z['s'] == 'nw' else f"ema|{r['s']}|{r['d']}|{r['tf']}{r['n']}|{r['k']}"
        out.append((rid, r, dr))
    return out
total = 0
for i, z in enumerate(json.load(open(CAP + '/selections.json'))):
    t, s, h = D(str(z['t'])), None if z['x'] == 'off' else D(str(z['x'])), int(z['h']); rows = list(csv.reader(open(f"{CAP}/{z['name']}.csv", encoding='utf-8-sig')))
    j = next(k for k, r in enumerate(rows) if r and r[0] == 'Record ID'); H = rows[j]; F = {r[0]: dict(zip(H, r)) for r in rows[j + 1:]}; mine = pick(z); name = z['name']
    ck(f'O{i}1', f'{name}: the file holds exactly the chosen records, once', len(rows) - j - 1 == len(F) == len(mine) and set(F) == {m[0] for m in mine}, f'{len(F)} in the file, {len(mine)} chosen independently')
    bad = []; T = {}
    for rid, r, dr in mine:
        a = one(r, dr, t, s, h); f = F.get(rid); T[a['st']] = T.get(a['st'], 0) + 1; total += 1
        if not f: continue
        num = lambda k: D(f[k]) if f[k] != '' else None; near = lambda x, y: (x is None) == (y is None) and (x is None or abs(x - y) <= D('0.0000011'))
        e = f['Result'] != a['st'] or (a.get('R') is not None and (abs(num('Target INR') - a['tg']) > D('1e-9') * a['tg'] or (s is not None and abs(num('Stop INR') - a['sp']) > D('1e-9') * a['sp']) or num('Reference price INR (close on the signal day)') != a['R']))
        if a.get('R') is not None and a['st'] != 'Missing data': e = e or (f['Date of the first touch'] or None) != (a['first'][1] if a['first'] else None) or (f['Trading day of the first touch'] or None) != (str(a['first'][2]) if a['first'] else None)
        mv = a.get('mv'); e = e or not near(num('Best move %'), mv and mv['fav']) or not near(num('Worst move %'), mv and -mv['adv']) or not near(num('Close change in the predicted direction %'), mv and mv['chg'])
        if e: bad.append((rid, f['Result'], a['st'], f['Best move %'], mv and str(mv['fav'])[:9]))
    ck(f'O{i}2', f'{name}: result, levels, dates and moves of every record', not bad, bad[:3] or f'{len(mine)} records')
    pg = z['page']; el = sum(T.get(k, 0) for k in ('Target first', 'Stop first', 'Neither', 'Not reached')); want = {k: v for k, v in T.items()}
    ck(f'O{i}3', f'{name}: counts on the page', all(pg['counts'].get(k, 0) == v for k, v in want.items()) and sum(pg['counts'].values()) == len(mine), f"page {pg['counts']} mine {want}")
    hd = pg['head']; v = T.get('Target first', 0); ck(f'O{i}4', f'{name}: headline', (el < 20 and '%' not in hd) or (el >= 20 and hd.startswith((f'{100 * v / el:.1f}%' if (1000 * v) % (el * 10) else f'{100 * v // el}%'))), f'{hd[:80]} | {v} of {el}')
    if pg.get('grid'):
        off = []
        for tt, line in pg['grid'].items():
            for ss, cell in line.items():
                c = [one(r, dr, D(tt), D(ss), h)['st'] for _, r, dr in mine]; a1, b1 = c.count('Target first'), sum(c.count(k) for k in ('Target first', 'Stop first', 'Neither')); total += len(c)
                if f'{a1} of {b1}' not in cell.replace(',', ''): off.append((tt, ss, cell, a1, b1))
        ck(f'O{i}5', f'{name}: all {sum(len(x) for x in pg["grid"].values())} cells of the target and stop table', not off and len(pg['grid']) == 8, off[:3])
    if pg.get('cum'):
        A = [one(r, dr, D(5), None, h) for _, r, dr in mine]; M = [a['mv']['fav'] for a in A if a.get('mv') and a['full']]; w = [sum(m >= x for m in M) for x in (3, 5, D('7.5'), 10, 15, 20)] + [sum(m > 20 for m in M)] + [sum(m >= x for m in M) for x in (25, 30)]; e = [0, 3, 5, D('7.5'), 10, 15, 20, 10 ** 9]; bk = [sum(e[k] <= m < e[k + 1] for m in M) for k in range(7)]
        ck(f'O{i}6', f'{name}: how far it moved, nine thresholds and seven ranges', pg['cum'] == w and pg['bkt'][:7] == bk and pg['bkt'][7] == len(M), f"{pg['cum']} {w} {pg['bkt']} {bk}")
json.dump(dict(checks=res, compared=total), open(OUT, 'w'), indent=1)
for r in res:
    if not r[1]: print('FAIL', *r)
print(f'checks {len(res)} failed {sum(not r[1] for r in res)} ({total:,} single results compared)'); sys.exit(any(not r[1] for r in res))

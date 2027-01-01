#!/usr/bin/env python3
"""Separate calculation of Value Radar from the raw CSV files and the stock list. It shares no code with the site.
   oracle.py FIXTURE_DIR OUT.json"""
import csv, json, sys, os, statistics, datetime as dt
from fractions import Fraction as Fr
D, OUT = sys.argv[1:3]; TODAY = dt.date(2026, 12, 31)
uni = json.load(open(f'{D}/data/universe.json')); man = json.load(open(f'{D}/src/manifest.json'))
F = lambda x: None if x is None else Fr(repr(x)) if isinstance(x, float) else Fr(x)
def eom(y, m): return (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(1))
ends = []; y, m = 2026, 12
for _ in range(120): ends.insert(0, eom(y, m)); y, m = (y - 1, 12) if m == 1 else (y, m - 1)
close, earn = {}, {}
for r in csv.DictReader(open(f'{D}/src/earnings/closes.csv')): close.setdefault(r['isin'], {})[r['date']] = Fr(r['close'])
for r in csv.DictReader(open(f'{D}/src/earnings/earnings.csv')): earn.setdefault(r['isin'], []).append((r['period_end'], r['published_at'], Fr(r['eps_ttm_diluted'])))
def med(i, yrs):
    c = close.get(i)
    if not c or min(c) > str(ends[-12 * yrs]): return None
    v = []
    for d in ends[-12 * yrs:]:
        p = c.get(str(d)); e = [x for x in earn[i] if x[1] <= str(d)]
        if p is None or not e: continue
        e = max(e)
        if (d.year - int(e[0][:4])) * 12 + d.month - int(e[0][5:7]) > 15 or e[2] <= 0: continue
        v.append(p / e[2])
    return statistics.median(v) if len(v) * 10 >= 8 * 12 * yrs else None
S, seen = {}, set()
for r in uni['stocks']:
    if r['isin'] in seen: continue
    seen.add(r['isin']); p, e = F(r['p']), F(r['eps']); st = 'noprice' if p is None else 'missing' if e is None else 'nm' if e <= 0 else 'ok'
    if st == 'ok' and ((TODAY - dt.date.fromisoformat(r['d'])).days > 10 or (2026 - int(r['pas'][:4])) * 12 + 12 - int(r['pas'][5:7]) > 15): st = 'stale'
    if st in ('ok', 'stale') and r.get('spl'): st = 'split'
    S[r['isin']] = dict(r=r, st=st, pe=p / e if st in ('ok', 'stale') else None)
disc = lambda a, b: None if a is None or b is None else 100 * (1 - a / b)
g = {}
for i, x in S.items():
    if x['st'] == 'ok': g.setdefault(x['r']['ind'], []).append((x['pe'], i))
for i, x in S.items():
    r = x['r']; L = [v for v, k in g.get(r['ind'], []) if k != i]; x['pm'] = statistics.median(L) if len(L) >= 5 else None; x['pn'] = len(L); cur = x['pe'] if x['st'] == 'ok' else None
    x['h'] = {n: med(i, n) for n in (3, 5, 10)}; x['du'] = disc(cur, x['h'][5]); x['dp'] = disc(cur, x['pm']); hx = F(r['hx']); p = F(r['p']); x['hb'] = None if p is None or hx < p else 100 * (1 - p / hx); x['rec'] = None if p is None or hx < p else 100 * (hx / p - 1)
    ni = r['nm']; cf = r['cfp']; x['cfo'] = 0 if cf == 0 else (1 if cf * ni > 0 else -1); t = r['pfc']; x['nd'] = t == 'TA' or (r['pch'] is not None and r['pch'] >= 0)
SCR = {'all': lambda x: True, 'usual': lambda x: x['du'] is not None and x['du'] > 0, 'peers': lambda x: None not in (x['du'], x['dp']) and x['du'] > 0 and x['dp'] > 0, 'over20': lambda x: x['du'] is not None and x['du'] > 20,
       'quality': lambda x: x['r']['fin'] == 0 and x['st'] == 'ok' and x['du'] is not None and x['du'] >= 20 and x['dp'] is not None and x['dp'] > 0 and x['cfo'] == 1 and x['nd']}
ni_over_sales = lambda x: x['r']['nm'] is not None and F(x['r']['nm']) > 1
def risky(x):
    r = x['r']; b = r['pfb']; f = r['fin']; hx, p = F(r['hx']), F(r['p'])
    return x['st'] in ('noprice', 'stale', 'nm', 'split') or (x['st'] == 'ok' and (x['pe'] < 3 or (not f and ni_over_sales(x)))) or r['pfc'] in ('LR', 'LI', 'LP', 'NL', 'LU', 'DE') or bool(b) or (not f and x['cfo'] == -1) or r['de'] < 0 or (not f and r['de'] > 1) or r['adv'] < 1 or (p is not None and (hx < p or p / hx < Fr(15, 100))) or r['hxn'] < 240
SCR['risks'] = risky
out = {'stocks': {i: {k: None if v is None else float(v) for k, v in dict(pe=x['pe'], du=x['du'], dp=x['dp'], pm=x['pm'], pn=x['pn'], hb=x['hb'], rec=x['rec'], m3=x['h'][3], m5=x['h'][5], m10=x['h'][10]).items()} | {'st': x['st']} for i, x in S.items()}, 'index': {}, 'all': {k: sorted(i for i, x in S.items() if f(x)) for k, f in SCR.items()}}
sets = {}
for e in man:
    R = list(csv.DictReader(open(f"{D}/src/{e['file']}"))); ids = [r['ISIN Code'] for r in R]; u = list(dict.fromkeys(ids)); sets[e['index']] = set(u); ins = [i for i in u if i in S]
    out['index'][e['index']] = dict(received=len(ids), distinct=len(u), expected=e['expected'], unmatched=sorted(set(u) - set(S)), members=sorted(u), pe=sum(S[i]['st'] == 'ok' for i in ins), screens={k: sorted([i for i in ins if f(S[i])] + ([i for i in u if i not in S] if k in ('all', 'risks') else [])) for k, f in SCR.items()})
out['pairs'] = [dict(a=a, b=b, any=sorted(sets[a] | sets[b]), every=sorted(sets[a] & sets[b])) for a, b in [('nifty-50', 'nifty-bank'), ('nifty-500', 'bse-sensex'), ('nifty-it', 'nifty-total-market')]]
out['distinct'] = len(set().union(*sets.values())); out['memberships'] = sum(map(len, sets.values())); json.dump(out, open(OUT, 'w')); print(len(S), 'securities', out['memberships'], 'memberships', out['distinct'], 'distinct', {k: len(v) for k, v in out['all'].items()})

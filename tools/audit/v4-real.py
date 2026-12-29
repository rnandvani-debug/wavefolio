"""The VCP record of the replay, checked by code that shares nothing with it: reads the candles, looks at every breakout and near-pivot record again.
python3 -I tools/audit/v4-real.py CANDLES RECORD OUT.json"""
import json, sys, datetime, os
C, R, OUT = sys.argv[1:4]; rec = json.load(open(R)); day = lambda t: (datetime.datetime.utcfromtimestamp(t / 1000) + datetime.timedelta(minutes=330)).strftime('%Y-%m-%d'); res = []; memo = {}
def ck(ok, what): res.append(dict(id='R01', ok=bool(ok), what=what))
def bars(s):
    if s not in memo: memo[s] = [(day(b['t']), b['o'], b['h'], b['l'], b['c'], b.get('v') or 0) for b in json.load(open(os.path.join(C, s + '.json')))['1d'] if day(b['t']) <= rec['asOf']]
    return memo[s]
near = lambda a, b, e=1e-9: a is not None and b is not None and abs(a - b) <= e * max(1, abs(a), abs(b)); idx = bars(next(f[:-5] for f in os.listdir(C) if f.startswith('IDX_'))); sess = [b[0] for b in idx]
B = [e for e in rec['events'] if e['y'] == 'B']; hs = 0; wins = 0
for e in B:
    b = bars(e['s']); i = [x[0] for x in b].index(e['d']); vol = [x[5] for x in b[i - 50:i] if x[5] > 0]; vr = b[i][5] / (sum(vol) / len(vol)); ck(e['c'] == b[i][4] and b[i][4] > e['pv'] >= b[i - 1][4] and e['first'] < e['d'], f"{e['s']} {e['d']}: first close above a pivot known the evening before"); ck(near(e['vr'], vr, 1e-6) and e['vst'] == ('confirmed' if vr >= 1.4 else 'below'), f"{e['s']} {e['d']}: volume {vr:.4f} times the 50 sessions before it")
    t = sess.index(e['d']); by = {x[0]: x for x in b}
    for h, o in e['out']['h'].items():
        k = t + int(h)
        if o['st'] == 'ok': hs += 1; ck(sess[k] == o['d'] and near(by[sess[k]][4] / b[i][4] - 1, o['r'], 1e-6), f"{e['s']} {e['d']}: change after {h} sessions {100 * o['r']:.2f}%")
        elif k < len(sess) and sess[k] in by: ck(False, f"{e['s']} {e['d']}: {h} sessions have passed but it is {o['st']}")
for e in (e for e in rec['events'] if e['y'] == 'A'): b = {x[0]: x for x in bars(e['s'])}; ck(0.95 * e['pv'] - 1e-6 <= b[e['d']][4] <= e['pv'], f"{e['s']} {e['d']}: close from 5% below the pivot up to the pivot")
ck(len(B) >= 10 and len({(e['s'], e['base']) for e in B}) == len(B), f'{len(B)} breakouts, one for each base; {hs} later changes recomputed'); json.dump(res, open(OUT, 'w')); bad = [r['what'] for r in res if not r['ok']]; print('\n'.join(bad)); print('checks', len(res), 'failed', len(bad)); sys.exit(bool(bad))

#!/usr/bin/env python3
"""Expected values for the V4 audit, worked out from raw files alone. Imports nothing from public/ or scripts/.
Usage: python3 -I tools/audit/oracle_v4.py FROZEN_DIR DEMO_RECORD REPLAY_RECORD"""
import hashlib, json, statistics as st, sys
from collections import Counter
F, DEMO, REPLAY = sys.argv[1].rstrip('/') + '/data/', sys.argv[2], sys.argv[3]
def load(p):
    with open(p) as f:
        return json.load(f)
num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
dig = lambda ids: hashlib.sha256('\n'.join(sorted(ids)).encode()).hexdigest()[:16]
U = load(F + 'universe.json'); S = U['stocks']
# --- the VCP page, from the rows of the list
chk = [x for x in S if x.get('tt')]; s2 = [x for x in chk if x['tt']['a']]
state = lambda x: (x.get('vc') or {}).get('st')
page = dict(all=len(S), priced=sum(1 for x in S if num(x.get('p'))), checked=len(chk), short=len(S) - len(chk), stage2=len(s2), PIV=sum(state(x) == 'PIV' for x in s2), fresh=sum(state(x) in ('BO', 'BOW') for x in s2), FORM=sum(state(x) == 'FORM' for x in s2), EXT=sum(state(x) == 'EXT' for x in s2), none=sum(not state(x) for x in s2), tight=sum(bool(state(x)) for x in chk if not x['tt']['a']), shortBase=sum(bool(state(x)) for x in S if not x.get('tt')), withBase=sum(bool(state(x)) for x in S))
page['pe'] = sum(1 for x in S if num(x.get('pe')) and x['pe'] > 0)
# --- a VCP record
def tal(rows, h):
    c, v = Counter(), []
    for e in rows:
        x = e['out']['h'][str(h)]
        k = 'pending' if x['st'] == 'pending' else 'none' if x['st'] != 'ok' else 'up' if x['r'] > 0 else 'down' if x['r'] < 0 else 'flat'
        c[k] += 1
        if x['st'] == 'ok': v.append(x['r'])
    n = c['up'] + c['flat'] + c['down']
    return dict(n=len(rows), stocks=len({e['s'] for e in rows}), up=c['up'], flat=c['flat'], down=c['down'], pending=c['pending'], none=c['none'], scored=n, share=round(100 * c['up'] / n, 1) if n >= 20 else None, median=round(100 * st.median(v), 2) if v else None, ids=dig(e['id'] for e in rows))
def record(p):
    ev = load(p)['events']; live = [e for e in ev if e['y'] == 'B' and e['o'] == 'live' and e['s2'] == 1]; near = [e for e in ev if e['y'] == 'A' and e['o'] == 'live']; full = Counter(e['out']['conv']['st'] for e in near if e['out']['conv'].get('full')); early = Counter(e['out']['conv']['st'] for e in near if not e['out']['conv'].get('full'))
    cap = lambda v: 'none' if v is None else '100' if v < 500 else '500' if v < 1000 else '1000'
    lo = Counter(e['out']['low20'] for e in live if e['out']['n'] >= 20)
    return dict(h={h: tal(live, h) for h in (1, 5, 10, 20, 60)}, vol={k: tal([e for e in live if e['vst'] == k], 20) for k in ('confirmed', 'below', 'unknown')}, cap=Counter(cap(e.get('mc')) for e in live), near=dict(n=len(near), broke=full['broke out'], failed=full['failed first'], neither=full['neither'], early=early['broke out'], pending=early['pending'], unavailable=full['unavailable']), low=dict(failed=lo['failed'], held=lo['held'], both=sum(1 for e in live if e['out'].get('fail') and e['out']['h']['20'].get('r', 0) > 0 and e['out']['h']['20']['st'] == 'ok')), apart=dict(nos2=sum(e['y'] == 'B' and e['o'] == 'live' and e['s2'] != 1 for e in ev), late=sum(e['y'] == 'B' and e['o'] == 'late' for e in ev), before=sum(e['y'] == 'E' for e in ev)), upIds=dig(e['id'] for e in live if e['out']['h']['20']['st'] == 'ok' and e['out']['h']['20']['r'] > 0))
# --- what was known about size and turnover on the signal day, new bullish wave signals
sig = load(F + 'signals.json')['sig']; new = [r for r in sig if not r.get('i') and not r.get('rc') and r.get('sd') != -1]
cover = dict(n=len(new), mc=sum(num(r.get('mc')) for r in new), adv=sum(num(r.get('adv')) for r in new)); u = {x['s']: x for x in S}
cover['mcToday'] = sum(1 for r in new if not num(r.get('mc')) and num((u.get(r['s']) or {}).get('mc')))
# --- Top 10/25/50: whole shares against equal daily slices
X = load(F + 'top-forward.json'); bridge = {}
for size in (10, 25, 50):
    P = [p for p in X['books'][str(size)]['pos'] if p.get('dr')]; days = sorted({d for p in P for d, _ in p['dr']}); acc = 1.0
    for d in days: acc *= 1 + sum(r for p in P if p['st'] != 'CA' for q, r in p['dr'] if q == d) / size
    bridge[size] = dict(sliced=round(acc - 1, 6), published=X['summary'][str(size)]['bookReturn'])
print(json.dumps(dict(asOf='2026-12-28', page=page, demo=record(DEMO), replay=record(REPLAY), cover=cover, bridge=bridge)))

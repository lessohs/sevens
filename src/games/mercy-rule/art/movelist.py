"""Every attack's timing and effect, in one table: the game's rules read it (moves.json) and so does moves.py, which
fits the animation to it. Frames are sixtieths of a second.
s startup (the hit lands on frame s), a active, r recovery; d damage; v level (H high, M mid, L low, O overhead);
rch reach (m); hs/bs frames the victim is stuck on hit/block; kb push (m); lg lunge (m); limb what hits."""
import json, os

def m(s, a, r, d, v='H', rch=1.55, hs=20, bs=13, kb=.25, lg=.15, limb='rh', **k): return dict(s=s, a=a, r=r, d=d, v=v, rch=rch, hs=hs, bs=bs, kb=kb, lg=lg, limb=limb, **k)

MOVES = {
 'cormac': {
  'l1': m(8, 3, 11, 28, limb='lh', name='Jab', hs=19), 'l2': m(9, 3, 14, 36, limb='rh', name='Cross', hs=23), 'l3': m(11, 3, 18, 44, limb='lh', name='Hook', hs=26, side=1),
  'h': m(18, 3, 22, 92, limb='rh', name='Overhand Right', hs=30, bs=17, kb=.6, lg=.35, crush=1), 'e1': m(13, 4, 24, 88, limb='rh', name='Amen', launch=1, hs=40, kb=.5, lg=.25),
  'k': m(13, 3, 18, 48, 'L', limb='rf', name='Shin Kick', hs=22, rch=1.45), 'e2': m(12, 3, 22, 84, 'M', limb='lh', name='Liver Shot', hs=48, kb=.2, crumple=1),
  'low': m(10, 3, 14, 34, 'L', limb='lh', name='Body Jab', hs=18, rch=1.5), 'up': m(11, 4, 26, 76, 'M', limb='rh', name='Uppercut', launch=1, hs=40, rch=1.4), 'ov': m(21, 3, 20, 80, 'O', limb='rh', name='Corkscrew', hs=30, kb=.4, lg=.35),
  's1': m(9, 40, 26, 18, limb='rh', name='Confession', hits=[9, 17, 25, 34, 45], last=70, hs=22, kb=.12, lg=.5, knock=1, bs=14), 's2': m(4, 26, 20, 120, limb='rh', name='Turn the Other Cheek', counter=1, rch=2.2, hs=40, knock=1),
  'sup': m(12, 64, 30, 44, limb='rh', name='LAST RITES', hits=[12, 22, 32, 42, 52, 72], last=150, hs=30, kb=.05, lg=.5, knock=1, bs=16), 'thr': m(8, 4, 26, 130, limb='lh', name='Hip Toss', throw=1, rch=1.35, dur=92, hits=[30, 44, 78], split=[.25, .25, .5], end=[-.9, .1])},
 'nightjar': {
  'l1': m(7, 3, 10, 25, limb='lh', name='Jab', hs=18), 'l2': m(8, 3, 13, 34, limb='rh', name='Cross', hs=23), 'l3': m(10, 3, 17, 49, limb='le', name='Hook Elbow', hs=25, rch=1.35, side=1, cut=1),
  'h': m(20, 4, 22, 102, limb='re', name='Spinning Elbow', hs=32, bs=17, kb=.55, lg=.45, rch=1.45, cut=1), 'e1': m(12, 3, 22, 83, limb='re', name='Rising Elbow', hs=40, launch=1, rch=1.35, lg=.25, cut=1),
  'k': m(14, 4, 20, 70, 'M', limb='rf', name='Rib Roundhouse', hs=25, rch=1.8, kb=.4, bs=15), 'e2': m(15, 4, 26, 104, limb='rf', name='Night Fall', hs=40, rch=1.8, kb=.8, knock=1, lg=.2),
  'low': m(11, 3, 16, 42, 'L', limb='rf', name='Thigh Cutter', hs=21, rch=1.65), 'up': m(12, 4, 24, 78, 'M', limb='rk', name='Rising Knee', launch=1, hs=40, rch=1.35, lg=.35), 'ov': m(22, 4, 20, 87, 'O', limb='re', name='Axe Elbow', hs=30, kb=.35, lg=.5, rch=1.4, cut=1),
  's1': m(19, 6, 24, 125, 'M', limb='rk', name='Night Dive', hs=40, kb=1.1, lg=1.5, rch=1.4, knock=1, air=1, bs=20), 's2': m(13, 4, 20, 64, 'M', limb='lf', name='Updraft', hs=30, kb=1.9, lg=.1, rch=1.9, bs=18, wall=1),
  'sup': m(12, 70, 30, 59, 'M', limb='rk', name='DEAD OF NIGHT', hits=[12, 30, 48, 76], last=160, hs=34, kb=.04, lg=.6, knock=1, bs=16, rch=1.45), 'thr': m(7, 4, 26, 127, limb='lh', name='Clinch and Dump', throw=1, rch=1.35, dur=96, hits=[26, 44, 84], split=[.3, .3, .4], end=[.75, .2])},
 'anvil': {
  'l1': m(11, 3, 13, 32, limb='lh', name='Shield Slap', hs=21, bs=14, kb=.3), 'l2': m(12, 4, 16, 42, limb='rh', name='Spear Hand', hs=28, bs=15, kb=.35), 'l3': m(14, 4, 21, 53, limb='rh', name='Chain Backhand', hs=28, side=-1, kb=.4, bs=16),
  'h': m(25, 4, 25, 115, limb='rh', name='Wrecking Ball', hs=36, bs=20, kb=1.1, lg=.45, armor=1, knock=1, rch=1.7), 'e1': m(19, 4, 26, 100, 'O', limb='rh', name='Hammerfall', hs=40, bs=18, kb=.3, bounce=1, knock=1),
  'k': m(17, 4, 21, 66, 'M', limb='rf', name='Boot', hs=28, rch=1.75, kb=1.3, bs=18, wall=1), 'e2': m(14, 4, 22, 73, 'M', limb='rk', name='Keel Breaker', hs=46, crumple=1, rch=1.35),
  'low': m(15, 4, 20, 46, 'L', limb='rf', name='Shin Stomp', hs=26, rch=1.5), 'up': m(15, 5, 28, 78, 'M', limb='rh', name='Crane Hook', launch=1, hs=42, rch=1.5), 'ov': m(27, 4, 24, 95, 'O', limb='rh', name='Double Hammer', hs=36, kb=.5, lg=.35, armor=1, bs=20),
  's1': m(20, 18, 28, 106, 'M', limb='rs', name='Freight', hs=40, kb=1.8, lg=2.6, rch=1.2, knock=1, armor=2, bs=22, wall=1), 's2': m(18, 5, 28, 38, 'M', limb='rh', name='Reel In', hs=44, rch=4.2, pull=1, lg=0, kb=0, bs=16),
  'sup': m(16, 66, 34, 66, 'M', limb='rh', name='SCUTTLE', hits=[16, 44, 84], last=175, hs=46, kb=.05, lg=.7, knock=1, bs=20, armor=1, bounce=1), 'thr': m(10, 5, 28, 140, limb='lh', name='Dry Dock Slam', throw=1, rch=1.5, dur=104, hits=[34, 82], split=[.25, .75], end=[0, -.55])},
 'blackout': {
  'l1': m(6, 3, 10, 27, limb='rh', name='Snap Palm', hs=17), 'l2': m(8, 3, 12, 36, limb='lh', name='Static Cross', hs=24), 'l3': m(11, 3, 18, 52, limb='rh', name='Spinning Backfist', hs=25, side=-1, lg=.3),
  'h': m(16, 4, 21, 103, 'M', limb='rf', name='Side Kick', hs=30, kb=1.2, rch=2.0, bs=17, wall=1), 'e1': m(17, 4, 26, 113, limb='lf', name='Tornado', hs=40, rch=1.8, kb=.9, knock=1, lg=.5, air=1),
  'k': m(12, 4, 18, 67, limb='lf', name='Hook Kick', hs=24, rch=1.8, side=1), 'e2': m(15, 5, 24, 98, 'M', limb='lf', name='Flash Kick', hs=42, launch=1, rch=1.6, air=1, lg=.2),
  'low': m(13, 4, 19, 56, 'L', limb='rf', name='Sweep', hs=34, rch=1.8, trip=1), 'up': m(12, 4, 27, 86, 'M', limb='lf', name='Flip Kick', launch=1, hs=42, rch=1.5, air=1), 'ov': m(21, 4, 19, 94, 'O', limb='rf', name='Axe Kick', hs=30, rch=1.75, lg=.35),
  's1': m(17, 3, 26, 96, 'M', limb='lh', name='Arc Flash', hs=34, rch=5.5, kb=.5, lg=0, zap=1, bs=16), 's2': m(14, 4, 22, 79, limb='rh', name='Short Circuit', blink=1, hs=32, rch=1.6, kb=.4, zap=1, lg=0),
  'sup': m(14, 70, 30, 56, limb='rh', name='LIGHTS OUT', hits=[14, 28, 42, 56, 80], last=165, hs=34, kb=.04, lg=.7, knock=1, bs=16, zap=1), 'thr': m(7, 4, 26, 154, limb='rh', name='Live Wire', throw=1, rch=1.4, dur=98, hits=[24, 40, 56, 80], split=[.2, .2, .2, .4], end=[0, -.7], zap=1)},
}
# how closed each hand is (left, right): 1 a fist, 0 open
GRIP = {'cormac': {'*': [1, 1], 'intro': [.35, .1], 'win': [1, .3], 's2': [.2, .3], 'par': [.3, 1]}, 'nightjar': {'*': [.9, .9], 'intro': [0, 0], 'win': [0, 0], 'par': [.1, .1], 'thr': [.3, .3], 'sup': [.4, .4], 's2': [.7, .7]},
 'anvil': {'*': [.12, 1], 'thr': [.3, .8], 'par': [0, 1], 'win': [1, 1], 'ov': [.7, 1], 'intro': [.3, 1], 's1': [.5, 1]}, 'blackout': {'*': [.55, .45], 'l1': [.6, 0], 's1': [0, .8], 'thr': [.6, .2], 'win': [.1, .1], 'l3': [.6, 1], 'l2': [1, .5], 's2': [.4, 1], 'sup': [.8, 1]}}

MOVES['cormac']['ctr'] = m(12, 3, 30, 130, limb='rh', name='Judgement', hs=44, kb=1.2, lg=.3, knock=1, rch=2.2, wall=1)

if __name__ == '__main__':
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'movedata.ts'); rows = lambda d: ''.join(f"    {k}: {json.dumps(v)},\n" for k, v in d.items())
    open(p, 'w').write('// Written by art/movelist.py: change it there, then run it.\n/* eslint-disable */\nexport const MOVE_DATA = {\n' + ''.join(f"  {w}: {{\n{rows(d)}  }},\n" for w, d in MOVES.items()) + '};\n/** How closed each hand is (left, right) in each clip: 1 a fist, 0 open. `*` is the default. */\nexport const GRIP: Record<string, Record<string, number[]>> = ' + json.dumps(GRIP) + ';\n')

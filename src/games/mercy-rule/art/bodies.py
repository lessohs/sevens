"""Who the four fighters are, as body and face shapes."""
E = 'expression/units/caucasian/'
BODIES = {
 'anvil': dict(gender='male', race=dict(african=1.0), old=.12, muscle=1., weight=.70, height=.64, ideal=.70, extra=[
    ('torso/torso-scale-horiz-incr', .6), ('torso/torso-vshape-incr', .7), ('torso/torso-muscle-dorsi-incr', 1.), ('torso/torso-muscle-pectoral-incr', .8),
    ('arms/LR/lowerarm-muscle-incr', 1.1), ('arms/LR/upperarm-muscle-incr', 1.), ('arms/LR/upperarm-shoulder-muscle-incr', 1.1), ('hands/LR/hand-scale-incr', .8), ('hands/LR/hand-fingers-diameter-incr', .8),
    ('neck/neck-scale-horiz-incr', 1.1), ('neck/neck-scale-depth-incr', .7), ('head/head-rectangular', .5), ('head/head-scale-horiz-incr', .2), ('head/head-fat-incr', .12),
    ('forehead/forehead-nubian-incr', .25), ('nose/nose-scale-horiz-incr', .25), ('nose/nose-hump-incr', .4), ('nose/nose-trans-in', 0), ('nose/nose-width1-incr', .4), ('chin/chin-width-incr', .4), ('chin/chin-bones-incr', .3), ('chin/chin-prominent-incr', .15),
    ('cheek/LR/cheek-bones-incr', .4), ('eyes/LR/eye-scale-decr', .25)]),
 'nightjar': dict(gender='female', race=dict(asian=1.0), old=0, muscle=.80, weight=.36, height=.62, ideal=.8, extra=[
    ('breast/BREAST', 0), ('arms/LR/upperarm-shoulder-muscle-incr', .5), ('arms/LR/lowerarm-muscle-incr', .4), ('torso/torso-vshape-incr', .35), ('legs/LR/upperleg-muscle-incr', .5), ('legs/LR/lowerleg-muscle-incr', .45), ('hands/LR/hand-scale-incr', .2), ('stomach/stomach-tone-incr', .7),
    ('head/head-oval', .35), ('cheek/LR/cheek-bones-incr', .5), ('cheek/LR/cheek-volume-decr', .35), ('chin/chin-width-decr', .2), ('chin/chin-prominent-incr', .15),
    ('nose/nose-scale-horiz-decr', .15), ('nose/nose-hump-incr', .15), ('eyes/LR/eye-corner1-up', .45), ('eyes/LR/eye-scale-incr', .30), ('eyebrows/eyebrows-angle-up', .35), ('eyebrows/eyebrows-trans-forward', .25), ('cheek/LR/cheek-bones-incr', .3), ('mouth/mouth-lowerlip-volume-incr', .2), ('mouth/mouth-upperlip-volume-incr', .1)]),
 'cormac': dict(gender='male', race=dict(caucasian=1.0), old=.55, muscle=.86, weight=.38, height=.62, ideal=.70, extra=[
    ('arms/LR/lowerarm-muscle-incr', .8), ('arms/LR/upperarm-muscle-incr', .4), ('arms/LR/upperarm-shoulder-muscle-incr', .6), ('hands/LR/hand-scale-incr', .55), ('hands/LR/hand-fingers-diameter-incr', .6), ('torso/torso-vshape-incr', .55), ('torso/torso-muscle-dorsi-incr', .5), ('torso/torso-muscle-pectoral-incr', .3),
    ('head/head-rectangular', .4), ('head/head-fat-decr', .25), ('nose/nose-hump-incr', .7), ('nose/nose-scale-vert-incr', .2), ('nose/nose-point-down', .2), ('nose/nose-trans-out', 0), ('asym/asym-nose-1-l', .6),
    ('chin/chin-width-incr', .25), ('chin/chin-prominent-incr', .3), ('chin/chin-cleft-incr', .4), ('cheek/LR/cheek-bones-incr', .5), ('cheek/LR/cheek-volume-decr', .4), ('eyes/LR/eye-bag-incr', .15), ('eyes/LR/eye-scale-incr', .12), ('eyebrows/eyebrows-trans-forward', .7), ('eyebrows/eyebrows-angle-up', .3), ('ears/LR/ear-scale-incr', .3)]),
 'blackout': dict(gender='male', race=dict(asian=.6, caucasian=.4), old=0, muscle=.74, weight=.30, height=.56, ideal=.8, extra=[
    ('torso/torso-vshape-incr', .6), ('stomach/stomach-tone-incr', .5), ('arms/LR/lowerarm-muscle-incr', .5), ('arms/LR/upperarm-shoulder-muscle-incr', .6), ('arms/LR/upperarm-muscle-incr', .35), ('hands/LR/hand-scale-incr', .3), ('head/head-invertedtriangular', .35), ('cheek/LR/cheek-bones-incr', .3), ('cheek/LR/cheek-volume-decr', .25),
    ('nose/nose-scale-horiz-decr', .3), ('chin/chin-width-decr', .15), ('chin/chin-prominent-incr', .2), ('mouth/mouth-scale-horiz-decr', .1), ('eyes/LR/eye-scale-incr', .35), ('eyes/LR/eye-corner1-up', .3), ('eyebrows/eyebrows-angle-up', .45), ('eyebrows/eyebrows-trans-forward', .5)]),
}

"""Authored fight moves, richer than the first set. Same conventions as clips_combat.py (hand targets in the chest frame, blade direction as yaw/pitch/roll, feet as ground
targets, markers w = end of wind-up and a = end of active phase). What makes these read as fighting rather than as an arm moving:
  - ANTICIPATION: every move first goes the other way (a dip, a small counter-turn) before the real coil;
  - ORDER: the hips lead, the chest follows a beat later, the shoulder, then the hand (keys for hip_y precede sp_y, ch_y, then the hand target);
  - WEIGHT: root_x and root_z shift onto the back foot in the wind-up and over the front foot at the blow; the back foot pivots (RF_yaw) and the front foot steps;
  - the off-hand (shield or free hand) counter-moves, the head looks at the target through the whole move;
  - OVERSHOOT and a settle: the arm and blade carry through past the blow, hang a beat, then come back to the guard.
Yaw sign: hips and spine yaw NEGATIVE coils the right shoulder back, POSITIVE drives it forward (right-handed fighter, left foot forward)."""
from body import *

SW = dict(LF_x=0.17, LF_z=0.30, LF_yaw=-8, RF_x=-0.17, RF_z=-0.20, RF_yaw=-50, root_y=-0.07, hip_y=-24, hip_p=4, sp_y=-4, ch_y=-4, sp_p=3, nk_p=-3, hd_y=26, LG=0.5, RG=0.95, root_z=0.0)
FI = dict(LF_x=0.16, LF_z=0.28, LF_yaw=-6, RF_x=-0.18, RF_z=-0.22, RF_yaw=-45, root_y=-0.08, hip_y=-22, hip_p=6, sp_y=-4, ch_y=-4, sp_p=6, nk_p=-6, hd_y=24, LG=0.95, RG=0.95)
GUARD_BODY = dict(root_y=-0.07, root_z=0.0, root_x=0.0, hip_y=-24, hip_p=4, sp_y=-4, ch_y=-4, sp_p=3, ch_p=0, hd_y=26, LF_z=0.30, RF_z=-0.20, RF_pitch=0, LF_x=0.17, RF_x=-0.17, RF_yaw=-50, LF_yaw=-8, sp_r=0, hip_r=0)
S_GUARD = dict(RH_x=-0.12, RH_y=-0.12, RH_z=0.33, RW_yaw=14, RW_pitch=72, RW_roll=0, LH_x=0.19, LH_y=-0.13, LH_z=0.30)
T_GUARD = dict(RH_x=-0.08, RH_y=-0.22, RH_z=0.22, RW_yaw=18, RW_pitch=48)
F_GUARD = dict(LH_x=0.19, LH_y=-0.10, LH_z=0.32, RH_x=-0.16, RH_y=-0.02, RH_z=0.26)
FB = dict(GUARD_BODY, root_y=-0.08, hip_y=-22, hip_p=6, sp_p=6)
FB_KICK = dict(FB, RF_x=-0.18, RF_y=0.0, RF_z=-0.22, RF_yaw=-45)


def G(*ds, **kw):
    d = {}
    for x in ds: d.update(x)
    d.update(kw); return d


class FClip(Clip):
    """Clip with limits on stance width and crouch depth: the kurta and dhoti are tubes skinned to the legs, and a stride wider than about 0.62 m or a pelvis lower than 0.20 m stretches them."""
    LIM = {'LF_z': (-9, 0.44), 'root_y': (-0.20, 9), 'RF_z': (-0.26, 0.9), 'sp_p': (-30, 24), 'hip_p': (-12, 14)}

    def at(self, t, mode='flow', **ch):
        for k, (lo, hi) in self.LIM.items():
            if k in ch: ch[k] = max(lo, min(hi, ch[k]))
        return Clip.at(self, t, mode, **ch)


def wclip(name, dur, w, a, base, propR=None, propL=None, **meta):
    K = FClip(name, dur, stretch=1.45, w=w, a=a, propR=propR, propL=propL, **meta); K.default(**base); K.default(RH_w=1, RW_w=1, LH_w=1)
    return K


def sword_clip(name, dur, w, a, **meta):
    K = wclip(name, dur, w, a, SW, propR='sword', propL='shield', **meta); K.default(LE_b=0); return K


def staff_clip(name, dur, w, a, **meta):
    K = wclip(name, dur, w, a, SW, propR='staff', **meta); K.default(grip2=0.20, LH_w=1); return K


def fist_clip(name, dur, w, a, **meta):
    K = FClip(name, dur, stretch=1.5, w=w, a=a, **meta); K.default(**FI); K.default(RH_w=1, LH_w=1); K.meta['propR'] = None; return K


# ------------------------------------------------------------------------------------------------------------------ sword and shield
def sword_light_1():
    """Diagonal cut from high on the right to low on the left. Dip, coil onto the back foot, hips fire first, then the chest, then the blade; the shield hand snaps back."""
    K = sword_clip('sword_light_1', 1.35, 0.5, 0.72)
    K.at(0.0, 'stop', **S_GUARD, **GUARD_BODY)
    K.at(0.09, root_y=-0.11, root_z=-0.03, hip_p=7, hip_y=-20, RH_y=-0.18, RH_z=0.28, RW_pitch=60, hd_y=26)                                                    # anticipation: sink, blade dips
    K.at(0.30, RH_x=-0.14, RH_y=0.10, RH_z=0.16, RW_yaw=-2, RW_pitch=98, RW_roll=12, hip_y=-38, sp_y=-9, ch_y=-8, root_x=-0.012, root_z=-0.05, root_y=-0.10, hd_y=36, RF_yaw=-58)
    K.at(0.50, 'stop', RH_x=-0.22, RH_y=0.31, RH_z=-0.03, RW_yaw=-14, RW_pitch=124, RW_roll=25, root_y=-0.09, root_z=-0.08, root_x=-0.03, hip_y=-50, sp_y=-17, ch_y=-15, sp_p=-7, hip_p=3, hd_y=46,
         LH_x=0.20, LH_y=-0.09, LH_z=0.27, LF_z=0.30, RF_yaw=-62, hip_r=2, sp_r=-2)                                                                                # the coil: weight back, blade cocked behind the head
    K.at(0.57, root_y=-0.12, root_z=0.04, root_x=-0.005, hip_y=-14, sp_y=-4, ch_y=-9, RH_x=-0.16, RH_y=0.20, RH_z=0.22, RW_yaw=4, RW_pitch=96, RW_roll=15, LF_z=0.38, hd_y=30, hip_r=-1)  # hips fire first, the hand is still high
    K.at(0.64, root_y=-0.13, root_z=0.12, root_x=0.012, hip_y=6, sp_y=9, ch_y=2, sp_p=12, hip_p=8, RH_x=-0.02, RH_y=0.02, RH_z=0.40, RW_yaw=32, RW_pitch=14, RW_roll=0, LF_z=0.46, RF_yaw=-40, hd_y=18,
         LH_x=0.22, LH_y=-0.06, LH_z=0.18, RF_pitch=16)                                                                                                          # the cut passes the line of the body; shield hand pulls back
    K.at(0.72, 'stop', RH_x=0.16, RH_y=-0.27, RH_z=0.36, RW_yaw=58, RW_pitch=-38, root_y=-0.14, root_z=0.17, root_x=0.03, hip_y=16, sp_y=22, ch_y=15, sp_p=17, hip_p=9, hd_y=9, LH_x=0.23, LH_y=-0.06, LH_z=0.14)
    K.at(0.80, RH_x=0.21, RH_y=-0.33, RH_z=0.31, RW_yaw=68, RW_pitch=-50, root_z=0.18, hip_y=19, sp_y=24, ch_y=17, hd_y=6)                                                # overshoot, a beat of follow-through
    K.at(0.98, RH_x=0.06, RH_y=-0.22, RH_z=0.36, RW_yaw=40, RW_pitch=-10, root_y=-0.10, root_z=0.10, hip_y=2, sp_y=8, ch_y=4, hd_y=22, LH_x=0.20, LH_y=-0.11, LH_z=0.26, LF_z=0.40)
    K.at(1.35, 'stop', **S_GUARD, **GUARD_BODY)
    return K.render()


def sword_light_2():
    """Backhand return cut, low-left to high-right across the body: the blade comes up from the opposite hip, the body unwinds the other way, a small hop-step."""
    K = sword_clip('sword_light_2', 1.2, 0.46, 0.66)
    K.at(0.0, 'stop', **S_GUARD, **GUARD_BODY)
    K.at(0.08, root_y=-0.10, root_z=-0.02, hip_p=6, RH_y=-0.20, RH_z=0.30, RW_pitch=50, hip_y=-28)
    K.at(0.26, RH_x=0.14, RH_y=-0.22, RH_z=0.28, RW_yaw=46, RW_pitch=-12, RW_roll=-10, hip_y=-4, sp_y=6, ch_y=8, root_x=0.014, root_y=-0.11, hd_y=18)
    K.at(0.46, 'stop', RH_x=0.17, RH_y=-0.30, RH_z=0.26, RW_yaw=62, RW_pitch=-30, RW_roll=-22, root_y=-0.11, root_z=-0.03, root_x=0.02, hip_y=10, sp_y=16, ch_y=14, sp_p=6, hd_y=8, LH_x=0.19, LH_y=-0.11, LH_z=0.31, LF_z=0.28)  # load low and left
    K.at(0.52, hip_y=-20, sp_y=-4, ch_y=4, root_z=0.06, root_x=0.0, RH_x=0.0, RH_y=-0.08, RH_z=0.38, RW_yaw=14, RW_pitch=26, RW_roll=0, LF_z=0.36, hd_y=32)
    K.at(0.58, RH_x=-0.14, RH_y=0.06, RH_z=0.38, RW_yaw=-8, RW_pitch=54, RW_roll=14, root_y=-0.12, root_z=0.12, root_x=-0.012, hip_y=-36, sp_y=-12, ch_y=-9, sp_p=10, hd_y=42, LF_z=0.42, LH_x=0.20, LH_y=-0.10, LH_z=0.22)
    K.at(0.66, 'stop', RH_x=-0.20, RH_y=0.20, RH_z=0.22, RW_yaw=-30, RW_pitch=72, RW_roll=22, root_y=-0.12, root_z=0.14, root_x=-0.02, hip_y=-46, sp_y=-19, ch_y=-15, sp_p=8, hd_y=50)
    K.at(0.76, RH_x=-0.22, RH_y=0.26, RH_z=0.17, RW_yaw=-38, RW_pitch=82, RW_roll=26, hip_y=-50, sp_y=-21, ch_y=-17, hd_y=52)
    K.at(0.95, RH_x=-0.15, RH_y=-0.04, RH_z=0.30, RW_yaw=0, RW_pitch=70, RW_roll=6, root_y=-0.09, root_z=0.05, hip_y=-34, sp_y=-8, ch_y=-6, hd_y=38)
    K.at(1.2, 'stop', **S_GUARD, **GUARD_BODY)
    return K.render()


def sword_light_3():
    """Lunging thrust: sink, draw the blade back beside the ribs, then the back leg drives, the front foot slides out and the whole body follows the point in; the shield trails."""
    K = sword_clip('sword_light_3', 1.3, 0.5, 0.7)
    K.at(0.0, 'stop', **S_GUARD, **GUARD_BODY)
    K.at(0.10, root_y=-0.11, root_z=-0.04, hip_y=-30, RH_y=-0.15, RH_z=0.27, hd_y=30)
    K.at(0.30, RH_x=-0.16, RH_y=-0.16, RH_z=0.08, RW_yaw=10, RW_pitch=24, hip_y=-40, sp_y=-9, ch_y=-9, root_z=-0.08, root_x=-0.012, root_y=-0.14, hd_y=42, LH_x=0.18, LH_y=-0.12, LH_z=0.24)
    K.at(0.50, 'stop', RH_x=-0.17, RH_y=-0.15, RH_z=0.04, RW_yaw=12, RW_pitch=16, root_y=-0.15, root_z=-0.12, root_x=-0.014, hip_y=-48, sp_y=-13, ch_y=-12, sp_p=2, hd_y=46, LH_x=0.17, LH_y=-0.10, LH_z=0.22, RF_yaw=-58, RF_x=-0.19)
    K.at(0.58, RH_x=-0.13, RH_y=-0.10, RH_z=0.26, RW_yaw=6, RW_pitch=8, root_z=0.12, root_y=-0.16, hip_y=-18, sp_y=-3, ch_y=-3, LF_z=0.55, hd_y=30, sp_p=10, RF_pitch=14)
    K.at(0.70, 'stop', RH_x=-0.10, RH_y=-0.07, RH_z=0.46, RW_yaw=4, RW_pitch=-2, root_y=-0.18, root_z=0.30, hip_y=-4, sp_y=2, ch_y=4, sp_p=16, hip_p=10, hd_y=22, LF_z=0.72, RF_z=-0.14, RF_pitch=24, LH_x=0.24, LH_y=-0.06, LH_z=0.10)
    K.at(0.80, RH_x=-0.09, RH_y=-0.07, RH_z=0.48, root_z=0.32, hip_y=-2, hd_y=20, LF_z=0.74)
    K.at(1.0, RH_x=-0.10, RH_y=-0.10, RH_z=0.40, RW_pitch=14, root_y=-0.14, root_z=0.22, hip_y=-12, sp_y=-2, ch_y=-2, hd_y=26, LF_z=0.62, LH_x=0.20, LH_y=-0.10, LH_z=0.22)
    K.at(1.3, 'stop', **S_GUARD, **GUARD_BODY)
    return K.render()


def sword_heavy():
    """Overhead cleave: the blade goes up and back with the whole body rising and leaning, a pause at the top (the readable tell), then everything falls through the target."""
    K = sword_clip('sword_heavy', 1.8, 0.85, 1.07)
    K.at(0.0, 'stop', **S_GUARD, **GUARD_BODY)
    K.at(0.16, root_y=-0.15, root_z=-0.05, hip_p=9, RH_y=-0.20, RH_z=0.28, hip_y=-26, sp_p=6, hd_y=28)                                                            # crouch to load
    K.at(0.45, RH_x=-0.14, RH_y=0.16, RH_z=0.10, RW_yaw=2, RW_pitch=96, root_y=-0.06, root_z=-0.07, hip_y=-34, sp_y=-8, sp_p=-6, hip_p=2, ch_p=-4, hd_y=34, LH_x=0.21, LH_y=0.02, LH_z=0.22)   # rise
    K.at(0.70, RH_x=-0.14, RH_y=0.38, RH_z=0.02, RW_yaw=0, RW_pitch=112, root_y=-0.02, root_z=-0.10, hip_y=-40, sp_y=-8, sp_p=-15, ch_p=-8, hip_p=0, hd_y=36, RF_pitch=24)
    K.at(0.85, 'stop', RH_x=-0.14, RH_y=0.42, RH_z=-0.02, RW_yaw=0, RW_pitch=118, root_y=-0.02, root_z=-0.11, hip_y=-40, sp_p=-18, ch_p=-10, hd_y=36, LH_x=0.22, LH_y=0.06, LH_z=0.18)         # the top: held a beat
    K.at(0.92, root_y=-0.12, root_z=0.10, hip_p=8, sp_p=6, ch_p=2, RH_x=-0.08, RH_y=0.16, RH_z=0.30, RW_pitch=64, hip_y=-14, LF_z=0.48, hd_y=26)
    K.at(1.00, RH_x=-0.06, RH_y=-0.22, RH_z=0.42, RW_yaw=4, RW_pitch=-34, root_y=-0.20, root_z=0.30, hip_y=-2, sp_y=4, ch_y=4, sp_p=26, hip_p=14, ch_p=8, hd_y=20, LF_z=0.62, RF_z=-0.10, RF_pitch=14, LH_x=0.20, LH_y=-0.12, LH_z=0.18)
    K.at(1.07, 'stop', RH_x=-0.04, RH_y=-0.30, RH_z=0.40, RW_pitch=-52, root_y=-0.23, root_z=0.34, sp_p=31, hip_p=16, ch_p=10)
    K.at(1.28, RH_x=-0.04, RH_y=-0.30, RH_z=0.40, RW_pitch=-52, root_y=-0.23, root_z=0.34)                                                                      # stuck in: a hold on impact
    K.at(1.55, RH_x=-0.10, RH_y=-0.15, RH_z=0.33, RW_pitch=10, root_y=-0.12, root_z=0.12, sp_p=12, hip_p=8, ch_p=4, LH_x=0.19, LH_y=-0.12, LH_z=0.28, LF_z=0.44)
    K.at(1.8, 'stop', **S_GUARD, **GUARD_BODY)
    return K.render()


def sword_finisher():
    """Finisher: a quick cut, a pivot turning the back to the target with the blade circling, then a downward stab with both feet planted and the shield thrown wide for balance."""
    K = sword_clip('sword_finisher', 1.5, 0.55, 0.78)
    K.at(0.0, 'stop', **S_GUARD, **GUARD_BODY)
    K.at(0.12, root_y=-0.12, root_z=-0.03, hip_y=-34, RH_y=-0.18, RH_z=0.28, hd_y=34)
    K.at(0.34, RH_x=0.12, RH_y=-0.22, RH_z=0.30, RW_yaw=52, RW_pitch=-14, RW_roll=-15, hip_y=-6, sp_y=6, root_x=0.015, hd_y=20, root_y=-0.12)
    K.at(0.55, 'stop', RH_x=-0.10, RH_y=0.30, RH_z=0.05, RW_yaw=0, RW_pitch=100, RW_roll=20, hip_y=-52, sp_y=-18, ch_y=-14, sp_p=-10, root_y=-0.06, root_z=-0.06, hd_y=48, LH_x=0.28, LH_y=0.0, LH_z=0.10, LF_z=0.30)   # blade overhead point-down, shield thrown wide
    K.at(0.64, RH_x=-0.06, RH_y=0.16, RH_z=0.34, RW_yaw=2, RW_pitch=48, hip_y=-18, sp_y=-4, ch_y=0, sp_p=8, root_y=-0.14, root_z=0.10, LF_z=0.46, hd_y=30, LH_x=0.30, LH_y=-0.02, LH_z=0.16)
    K.at(0.78, 'stop', RH_x=-0.04, RH_y=-0.30, RH_z=0.40, RW_yaw=2, RW_pitch=-74, root_y=-0.26, root_z=0.26, hip_y=0, sp_y=4, ch_y=4, sp_p=30, hip_p=14, ch_p=10, hd_y=18, LF_z=0.55, RF_z=-0.10, RF_pitch=18, LH_x=0.32, LH_y=-0.08, LH_z=0.06)
    K.at(0.95, RH_x=-0.04, RH_y=-0.32, RH_z=0.38, RW_pitch=-78, root_y=-0.27, root_z=0.26)
    K.at(1.2, RH_x=-0.08, RH_y=-0.18, RH_z=0.34, RW_pitch=-20, root_y=-0.14, root_z=0.12, sp_p=12, hip_p=8, ch_p=3, LH_x=0.19, LH_y=-0.12, LH_z=0.28)
    K.at(1.5, 'stop', **S_GUARD, **GUARD_BODY)
    return K.render()


def parry():
    """Parry and riposte: the blade sweeps the incoming blow aside to the left (0.12), the weight rolls onto the front foot, then a quick short cut back across (0.25 to 0.38)."""
    K = sword_clip('parry', 0.75, 0.12, 0.38)
    K.at(0.0, 'stop', **S_GUARD, **GUARD_BODY)
    K.at(0.12, 'stop', RH_x=-0.14, RH_y=-0.02, RH_z=0.34, RW_yaw=-16, RW_pitch=64, RW_roll=-6, root_y=-0.10, hip_y=-34, sp_y=-10, ch_y=-8, hd_y=36, root_z=-0.02, LH_x=0.17, LH_y=-0.10, LH_z=0.32)   # beat it aside
    K.at(0.2, RH_x=0.06, RH_y=0.0, RH_z=0.38, RW_yaw=34, RW_pitch=60, hip_y=-14, sp_y=2, ch_y=4, root_z=0.04, LF_z=0.36, hd_y=26)
    K.at(0.3, 'stop', RH_x=0.14, RH_y=-0.12, RH_z=0.36, RW_yaw=56, RW_pitch=14, hip_y=6, sp_y=14, ch_y=10, root_y=-0.12, root_z=0.10, root_x=0.012, LF_z=0.42, hd_y=14, LH_x=0.22, LH_y=-0.08, LH_z=0.20)   # riposte cut
    K.at(0.38, 'stop', RH_x=0.16, RH_y=-0.18, RH_z=0.34, RW_yaw=60, RW_pitch=-6, hip_y=10, sp_y=18, ch_y=12, root_z=0.11)
    K.at(0.55, RH_x=0.02, RH_y=-0.14, RH_z=0.34, RW_yaw=26, RW_pitch=48, hip_y=-10, sp_y=2, ch_y=0, root_z=0.05, root_x=0.0, hd_y=24)
    K.at(0.75, 'stop', **S_GUARD, **GUARD_BODY)
    return K.render()


def block_hold():
    K = sword_clip('block_hold', 0.6, 0.2, 0.55); K.default(root_y=-0.10)
    K.at(0.0, 'stop', **S_GUARD, **GUARD_BODY)
    K.at(0.12, 'stop', LH_x=0.07, LH_y=0.0, LH_z=0.37, RH_x=-0.10, RH_y=-0.06, RH_z=0.30, RW_yaw=40, RW_pitch=60, root_y=-0.12, root_z=-0.03, sp_p=8, ch_p=4, hip_p=8, hd_y=24, hd_p=4, LF_z=0.30)
    K.at(0.2, LH_x=0.06, LH_y=0.01, LH_z=0.375, root_z=-0.04, sp_p=9)           # the shield settles in under the blow
    K.at(0.6, 'stop', LH_x=0.06, LH_y=0.0, LH_z=0.37, root_y=-0.12, root_z=-0.03)
    return K.render()


def shield_bash():
    """Shield bash: the shield arm draws back with a hip turn to the left (anticipation), then the shoulder and shield drive forward as the back leg pushes."""
    K = sword_clip('shield_bash', 1.35, 0.55, 0.75)
    K.at(0.0, 'stop', **S_GUARD, **GUARD_BODY)
    K.at(0.14, root_y=-0.11, root_z=-0.04, LH_z=0.24, hip_y=-18, hip_p=6)
    K.at(0.38, LH_x=0.22, LH_y=-0.08, LH_z=0.12, RH_x=-0.13, RH_y=-0.14, RH_z=0.30, hip_y=-4, sp_y=6, ch_y=8, root_x=0.012, root_z=-0.07, root_y=-0.12, hd_y=14, LF_z=0.28)
    K.at(0.55, 'stop', LH_x=0.18, LH_y=-0.10, LH_z=0.06, root_y=-0.13, root_z=-0.10, hip_y=8, sp_y=16, ch_y=18, hd_y=8, RF_yaw=-58, RF_pitch=6)                   # shield cocked back at the hip, left shoulder dropped back
    K.at(0.62, root_y=-0.14, root_z=0.12, hip_y=-14, sp_y=-8, ch_y=-4, LH_x=0.14, LH_y=-0.04, LH_z=0.38, sp_p=12, hip_p=10, hd_y=26, LF_z=0.55, RF_pitch=22)
    K.at(0.75, 'stop', LH_x=0.11, LH_y=-0.02, LH_z=0.46, root_y=-0.15, root_z=0.26, hip_y=-24, sp_y=-12, ch_y=-8, sp_p=14, hip_p=12, hd_y=28, LF_z=0.60)
    K.at(0.92, LH_x=0.11, LH_y=-0.02, LH_z=0.45, root_z=0.26)
    K.at(1.15, LH_x=0.16, LH_y=-0.08, LH_z=0.34, root_y=-0.09, root_z=0.10, LF_z=0.40)
    K.at(1.35, 'stop', **S_GUARD, **GUARD_BODY)
    return K.render()


# ------------------------------------------------------------------------------------------------------------------ staff (two hands)
def staff_swing():
    """Staff sweep, right to left at chest height. Anticipation drop, the staff cocked out to the right, the hips then the arms sweep it round; the back hand slides toward the middle."""
    K = staff_clip('staff_swing', 1.25, 0.5, 0.68)
    K.at(0.0, 'stop', **T_GUARD, **GUARD_BODY)
    K.at(0.10, root_y=-0.11, root_z=-0.03, RW_pitch=40, hip_y=-30, hd_y=30)
    K.at(0.30, RH_x=-0.14, RH_y=-0.14, RH_z=0.12, RW_yaw=-34, RW_pitch=24, hip_y=-40, sp_y=-8, ch_y=-7, root_x=-0.012, hd_y=40, RF_yaw=-58)
    K.at(0.50, 'stop', RH_x=-0.22, RH_y=-0.10, RH_z=0.02, RW_yaw=-72, RW_pitch=12, root_y=-0.10, root_z=-0.07, root_x=-0.03, hip_y=-54, sp_y=-15, ch_y=-13, hd_y=50, RF_pitch=16, hip_r=2)
    K.at(0.57, RW_yaw=-30, RH_x=-0.12, RH_z=0.20, hip_y=-18, sp_y=-4, ch_y=-4, root_z=0.04, root_y=-0.12, LF_z=0.40, hd_y=34)                                  # hips lead
    K.at(0.62, RH_x=-0.02, RH_y=-0.10, RH_z=0.38, RW_yaw=18, RW_pitch=8, root_y=-0.13, root_z=0.13, hip_y=2, sp_y=10, ch_y=6, sp_p=10, hd_y=24, LF_z=0.46)
    K.at(0.68, 'stop', RH_x=0.07, RH_y=-0.12, RH_z=0.31, RW_yaw=80, RW_pitch=6, root_z=0.15, root_x=0.025, hip_y=16, sp_y=21, ch_y=15, hd_y=9)
    K.at(0.78, RH_x=0.10, RH_y=-0.12, RH_z=0.27, RW_yaw=96, RW_pitch=4, hip_y=20, sp_y=24, ch_y=17)
    K.at(1.0, RH_x=-0.02, RH_y=-0.18, RH_z=0.26, RW_yaw=40, RW_pitch=30, root_y=-0.09, root_z=0.06, hip_y=-4, sp_y=0, ch_y=0, hd_y=24)
    K.at(1.25, 'stop', **T_GUARD, **GUARD_BODY)
    return K.render()


def staff_back():
    """Backsweep with a twirl: the staff spins overhead like a windmill (a full turn) as the body unwinds, then comes across the other way, left to right, low."""
    K = staff_clip('staff_back', 1.4, 0.55, 0.76)
    K.at(0.0, 'stop', **T_GUARD, **GUARD_BODY)
    K.at(0.10, root_y=-0.10, RW_pitch=40)
    K.at(0.20, RH_x=-0.04, RH_y=0.14, RH_z=0.20, RW_yaw=40, RW_pitch=84, hip_y=-18, sp_y=2, root_x=0.008, hd_y=24)                                               # lift the staff flat above
    K.at(0.35, RH_x=0.0, RH_y=0.26, RH_z=0.14, RW_yaw=200, RW_pitch=88, hip_y=-8, sp_y=8, ch_y=6, root_x=0.015, root_y=-0.07, hd_y=18)                            # half a turn overhead
    K.at(0.55, 'stop', RH_x=0.12, RH_y=-0.10, RH_z=0.22, RW_yaw=360 + 78, RW_pitch=10, root_y=-0.12, root_z=-0.05, root_x=0.025, hip_y=12, sp_y=20, ch_y=14, sp_p=6, hd_y=6, RF_yaw=-40, LF_z=0.30)   # loaded on the left
    K.at(0.62, RH_x=0.0, RH_y=-0.12, RH_z=0.36, RW_yaw=360 + 20, RW_pitch=6, root_z=0.10, hip_y=-8, sp_y=0, ch_y=0, root_x=0.0, LF_z=0.44, hd_y=30)
    K.at(0.76, 'stop', RH_x=-0.24, RH_y=-0.14, RH_z=0.12, RW_yaw=360 - 72, RW_pitch=-8, root_y=-0.15, root_z=0.12, root_x=-0.03, hip_y=-52, sp_y=-18, ch_y=-14, sp_p=12, hd_y=50, RF_pitch=16, hip_r=-2)
    K.at(0.90, RH_x=-0.26, RH_y=-0.14, RH_z=0.08, RW_yaw=360 - 86, RW_pitch=-10, hip_y=-56, sp_y=-20, ch_y=-16)
    K.at(1.15, RH_x=-0.12, RH_y=-0.18, RH_z=0.22, RW_yaw=360 - 20, RW_pitch=30, root_y=-0.09, root_z=0.04, hip_y=-34, sp_y=-8, ch_y=-6, hd_y=36)
    K.at(1.4, 'stop', **G(T_GUARD, GUARD_BODY, RW_yaw=360 + 18))
    K.meta['spin'] = True
    return K.render()


def staff_thrust():
    """Long two-handed thrust: the staff is drawn back along the hip, then the back leg drives and the front foot slides, the rear hand pushes the butt through the front hand."""
    K = staff_clip('staff_thrust', 1.3, 0.55, 0.72)
    K.at(0.0, 'stop', **T_GUARD, **GUARD_BODY)
    K.at(0.12, root_y=-0.11, root_z=-0.04, hip_y=-30, RH_y=-0.24, RW_pitch=40, hd_y=30)
    K.at(0.34, RH_x=-0.14, RH_y=-0.22, RH_z=0.04, RW_yaw=8, RW_pitch=16, hip_y=-42, sp_y=-9, ch_y=-9, root_z=-0.08, root_x=-0.012, root_y=-0.14, hd_y=44)
    K.at(0.55, 'stop', RH_x=-0.15, RH_y=-0.22, RH_z=-0.02, RW_yaw=8, RW_pitch=12, root_y=-0.15, root_z=-0.14, root_x=-0.014, hip_y=-48, sp_y=-13, ch_y=-12, sp_p=2, hd_y=46, RF_yaw=-58, RF_x=-0.19)
    K.at(0.62, RH_x=-0.12, RH_y=-0.16, RH_z=0.24, RW_yaw=6, RW_pitch=8, root_z=0.12, hip_y=-18, sp_y=-3, ch_y=-3, LF_z=0.55, hd_y=30, sp_p=10, RF_pitch=14)
    K.at(0.72, 'stop', RH_x=-0.10, RH_y=-0.14, RH_z=0.44, RW_yaw=4, RW_pitch=1, root_y=-0.18, root_z=0.30, hip_y=-4, sp_y=2, ch_y=4, sp_p=16, hip_p=10, hd_y=22, LF_z=0.74, RF_z=-0.14, RF_pitch=24)
    K.at(0.85, RH_x=-0.10, RH_y=-0.14, RH_z=0.46, root_z=0.33, LF_z=0.76)
    K.at(1.05, RH_x=-0.10, RH_y=-0.18, RH_z=0.32, RW_pitch=18, root_y=-0.12, root_z=0.18, hip_y=-14, sp_y=-3, ch_y=-3, hd_y=28, LF_z=0.58)
    K.at(1.3, 'stop', **T_GUARD, **GUARD_BODY)
    return K.render()


def staff_heavy():
    """Overhead smash: the staff rises vertical behind the head with the body arching back, then falls with a big lunge and the rear hand riding down the shaft."""
    K = staff_clip('staff_heavy', 1.6, 0.7, 0.9)
    K.at(0.0, 'stop', **T_GUARD, **GUARD_BODY)
    K.at(0.16, root_y=-0.13, root_z=-0.04, hip_p=8, RW_pitch=40, hip_y=-24)
    K.at(0.42, RH_x=-0.10, RH_y=0.12, RH_z=0.10, RW_yaw=4, RW_pitch=88, root_y=-0.05, root_z=-0.06, hip_y=-28, sp_p=-6, hd_y=30)
    K.at(0.70, 'stop', RH_x=-0.10, RH_y=0.32, RH_z=0.02, RW_yaw=0, RW_pitch=108, root_y=-0.02, root_z=-0.10, hip_y=-32, sp_y=-6, sp_p=-17, ch_p=-8, hip_p=0, hd_y=32, RF_pitch=20)
    K.at(0.78, RH_x=-0.08, RH_y=0.18, RH_z=0.26, RW_pitch=60, root_y=-0.12, root_z=0.06, sp_p=2, hip_p=6, LF_z=0.46)
    K.at(0.84, RH_x=-0.06, RH_y=-0.14, RH_z=0.38, RW_yaw=6, RW_pitch=-6, root_y=-0.20, root_z=0.26, hip_y=-2, sp_y=2, sp_p=24, hip_p=12, ch_p=6, hd_y=18, LF_z=0.60, RF_pitch=10)
    K.at(0.90, 'stop', RH_x=-0.05, RH_y=-0.22, RH_z=0.36, RW_yaw=6, RW_pitch=-34, root_y=-0.22, root_z=0.30, sp_p=30, hip_p=14)
    K.at(1.1, RH_x=-0.05, RH_y=-0.22, RH_z=0.36, RW_pitch=-34, root_y=-0.22, root_z=0.30)
    K.at(1.35, RH_x=-0.08, RH_y=-0.20, RH_z=0.28, RW_pitch=14, root_y=-0.12, root_z=0.10, sp_p=10, hip_p=6, LF_z=0.42)
    K.at(1.6, 'stop', **T_GUARD, **GUARD_BODY)
    return K.render()


def staff_finisher():
    """Finisher: the staff whirled in a flat circle overhead as the body winds up, then planted and brought down on the target in a full-body smash."""
    K = staff_clip('staff_finisher', 1.5, 0.55, 0.78)
    K.at(0.0, 'stop', **T_GUARD, **GUARD_BODY)
    K.at(0.10, root_y=-0.10, RW_pitch=40, hip_y=-30)
    K.at(0.24, RH_x=0.02, RH_y=0.22, RH_z=0.16, RW_yaw=-60, RW_pitch=80, hip_y=-10, sp_y=4, hd_y=20, root_x=0.01)
    K.at(0.40, RH_x=0.02, RH_y=0.30, RH_z=0.10, RW_yaw=-250, RW_pitch=86, hip_y=-30, sp_y=-6, hd_y=40, root_x=-0.012, root_y=-0.07)
    K.at(0.55, 'stop', RH_x=-0.10, RH_y=0.36, RH_z=0.02, RW_yaw=-380, RW_pitch=106, hip_y=-44, sp_y=-12, ch_y=-9, sp_p=-14, ch_p=-6, root_y=-0.03, root_z=-0.09, root_x=-0.02, hd_y=44, RF_pitch=18)
    K.at(0.66, RH_x=-0.08, RH_y=0.16, RH_z=0.30, RW_yaw=-380, RW_pitch=60, root_y=-0.13, root_z=0.08, hip_y=-14, sp_p=4, hip_p=8, LF_z=0.48, hd_y=26)
    K.at(0.78, 'stop', RH_x=-0.05, RH_y=-0.30, RH_z=0.40, RW_yaw=-380, RW_pitch=-52, root_y=-0.25, root_z=0.30, hip_y=0, sp_y=3, sp_p=32, hip_p=15, ch_p=10, hd_y=16, LF_z=0.62, RF_pitch=14)
    K.at(1.0, RH_x=-0.05, RH_y=-0.31, RH_z=0.40, RW_pitch=-54, root_y=-0.26, root_z=0.31)
    K.at(1.25, RH_x=-0.08, RH_y=-0.18, RH_z=0.30, RW_pitch=10, root_y=-0.13, root_z=0.12, sp_p=10, hip_p=6)
    K.at(1.5, 'stop', **G(T_GUARD, GUARD_BODY, RW_yaw=-360 + 18))
    return K.render()


# ------------------------------------------------------------------------------------------------------------------ fists and kicks
def fists_jab():
    """Lead jab: a flick of the lead shoulder and hip, the rear hand held at the chin, the arm snaps out and comes straight back."""
    K = fist_clip('fists_jab', 0.95, 0.45, 0.6)
    K.at(0.0, 'stop', **F_GUARD, **FB, LH_w=1)
    K.at(0.10, LH_z=0.26, LH_y=-0.14, root_z=-0.03, hip_y=-28, sp_y=-7, root_y=-0.10, RH_y=0.02, RH_z=0.24)
    K.at(0.45, 'stop', LH_x=0.18, LH_y=-0.12, LH_z=0.14, RH_x=-0.15, RH_y=0.02, RH_z=0.24, root_z=-0.05, hip_y=-34, sp_y=-10, ch_y=-8, hd_y=34, RF_pitch=8)
    K.at(0.50, LH_x=0.13, LH_y=-0.04, LH_z=0.36, hip_y=-18, sp_y=2, ch_y=0, root_z=0.04, LF_z=0.34)
    K.at(0.55, LH_x=0.10, LH_y=0.0, LH_z=0.46, root_z=0.11, hip_y=-8, sp_y=8, ch_y=8, sp_p=9, hd_y=22, LF_z=0.40, RF_pitch=16)
    K.at(0.62, 'stop', LH_x=0.09, LH_y=0.0, LH_z=0.47, root_z=0.12, hip_y=-4, sp_y=10, ch_y=10)
    K.at(0.72, LH_x=0.09, LH_y=0.0, LH_z=0.46)
    K.at(0.95, 'stop', **F_GUARD, **FB)
    return K.render()


def fists_cross():
    """Rear cross: the back heel pivots, hip and shoulder turn through the target, the rear fist drives past the lead hand, the lead hand guards the chin."""
    K = fist_clip('fists_cross', 1.05, 0.5, 0.66)
    K.at(0.0, 'stop', **F_GUARD, **FB)
    K.at(0.12, root_y=-0.11, root_z=-0.04, hip_y=-30, RH_y=-0.04)
    K.at(0.34, RH_x=-0.17, RH_y=-0.05, RH_z=0.16, LH_x=0.18, LH_y=-0.04, LH_z=0.28, hip_y=-42, sp_y=-11, ch_y=-9, root_x=-0.012, root_z=-0.06, hd_y=40)
    K.at(0.5, 'stop', RH_x=-0.18, RH_y=-0.06, RH_z=0.10, LH_x=0.18, LH_y=-0.06, LH_z=0.28, root_y=-0.11, root_z=-0.08, hip_y=-50, sp_y=-14, ch_y=-12, sp_p=3, hd_y=44, RF_yaw=-60, RF_pitch=10)
    K.at(0.56, hip_y=-20, sp_y=-2, ch_y=0, RH_x=-0.14, RH_y=0.0, RH_z=0.30, root_z=0.06, root_x=0.0, LF_z=0.34, hd_y=30)                                          # hip leads, the fist is still coming
    K.at(0.62, RH_x=-0.10, RH_y=0.02, RH_z=0.45, LH_x=0.20, LH_y=-0.04, LH_z=0.22, root_y=-0.13, root_z=0.14, hip_y=6, sp_y=14, ch_y=12, sp_p=10, hd_y=18, LF_z=0.36, RF_pitch=30, root_x=0.01)
    K.at(0.68, 'stop', RH_x=-0.09, RH_y=0.02, RH_z=0.47, hip_y=12, sp_y=18, ch_y=14, root_z=0.16)
    K.at(0.80, RH_x=-0.09, RH_y=0.02, RH_z=0.46)
    K.at(1.05, 'stop', **F_GUARD, **FB)
    return K.render()


def fists_kick():
    """Front push-kick: weight onto the left, the back knee drives up, hips tilt back, then the leg snaps straight at hip height with the heel leading; arms open for balance."""
    K = fist_clip('fists_kick', 1.3, 0.55, 0.78)
    K.at(0.0, 'stop', **F_GUARD, **FB_KICK)
    K.at(0.16, root_y=-0.10, root_z=-0.02, root_x=0.02, LF_yaw=14, hip_y=-26)
    K.at(0.40, RF_x=-0.20, RF_y=0.30, RF_z=0.04, RF_yaw=-34, RF_pitch=50, LF_yaw=34, root_x=0.035, root_y=-0.08, hip_y=-30, sp_p=-6, hip_p=-2, LH_x=0.28, LH_y=-0.12, LH_z=0.16, RH_x=-0.22, RH_y=-0.12, RH_z=0.20, hd_y=26)
    K.at(0.55, 'stop', RF_x=-0.20, RF_y=0.46, RF_z=0.16, RF_yaw=-30, RF_pitch=64, LF_yaw=40, root_x=0.04, root_y=-0.07, hip_y=-34, sp_p=-10, hip_p=-4, LH_x=0.32, LH_y=-0.14, LH_z=0.12, RH_x=-0.32, RH_y=-0.16, RH_z=0.10)   # knee high, chambered
    K.at(0.62, RF_x=-0.12, RF_y=0.62, RF_z=0.52, RF_yaw=-10, RF_pitch=-4, root_y=-0.06, root_z=0.0, hip_y=-14, sp_p=-16, hip_p=-8, ch_p=-4, hd_y=18)
    K.at(0.70, 'stop', RF_x=-0.10, RF_y=0.76, RF_z=0.79, RF_yaw=-6, RF_pitch=-14, root_z=0.03, hip_y=-8, sp_p=-20, hip_p=-9, LH_x=0.34, LH_y=-0.10, LH_z=0.20, RH_x=-0.34, RH_y=-0.14, RH_z=0.16)
    K.at(0.80, RF_x=-0.10, RF_y=0.76, RF_z=0.79, RF_pitch=-14)
    K.at(0.96, RF_x=-0.18, RF_y=0.44, RF_z=0.34, RF_yaw=-30, RF_pitch=40, sp_p=-6, hip_p=-2, LH_x=0.24, LH_y=-0.10, LH_z=0.26, RH_x=-0.22, RH_y=-0.10, RH_z=0.22, root_x=0.03)
    K.at(1.3, 'stop', **F_GUARD, **FB_KICK)
    return K.render()


def fists_haymaker():
    """Heavy hook: the fist loops wide from behind the hip, the whole body winds back on the rear foot and uncoils through the target; the lead hand drops and pulls back."""
    K = fist_clip('fists_haymaker', 1.5, 0.7, 0.92)
    K.at(0.0, 'stop', **F_GUARD, **FB)
    K.at(0.16, root_y=-0.14, root_z=-0.04, hip_y=-30, sp_p=10, RH_y=-0.10)
    K.at(0.45, RH_x=-0.26, RH_y=-0.14, RH_z=-0.04, LH_x=0.18, LH_y=-0.06, LH_z=0.26, root_y=-0.15, root_z=-0.10, root_x=-0.022, hip_y=-52, sp_y=-18, ch_y=-14, sp_p=-2, hd_y=48, RF_yaw=-62)
    K.at(0.70, 'stop', RH_x=-0.32, RH_y=0.02, RH_z=-0.12, LH_x=0.20, LH_y=-0.04, LH_z=0.24, root_y=-0.12, root_z=-0.12, root_x=-0.03, hip_y=-62, sp_y=-24, ch_y=-18, sp_p=-6, hip_p=2, hd_y=52, RF_pitch=14, hip_r=-3)
    K.at(0.80, RH_x=-0.28, RH_y=0.06, RH_z=0.18, root_y=-0.15, root_z=0.04, hip_y=-14, sp_y=-4, ch_y=-4, LF_z=0.40, hd_y=34)
    K.at(0.86, RH_x=-0.14, RH_y=0.06, RH_z=0.40, root_z=0.16, hip_y=10, sp_y=14, ch_y=10, sp_p=14, hip_p=10, hd_y=18, LF_z=0.48, LH_x=0.24, LH_y=-0.12, LH_z=0.12)
    K.at(0.92, 'stop', RH_x=0.06, RH_y=0.04, RH_z=0.44, root_y=-0.17, root_z=0.22, hip_y=22, sp_y=26, ch_y=20, sp_p=18, hip_p=12, hd_y=8)
    K.at(1.1, RH_x=0.10, RH_y=0.02, RH_z=0.40, hip_y=26, sp_y=28, ch_y=22)
    K.at(1.5, 'stop', **F_GUARD, **FB)
    return K.render()


def fists_finisher():
    """Finisher: a feint jab, then a spinning heel kick: the body turns away on the front foot, the back leg whips round at chest height and snaps through the target."""
    K = fist_clip('fists_finisher', 1.5, 0.55, 0.8)
    K.at(0.0, 'stop', **F_GUARD, **FB_KICK)
    K.at(0.14, root_y=-0.11, hip_y=-14, LH_z=0.40, LH_y=-0.04, LH_x=0.10)                                                                                      # feint with the lead hand
    K.at(0.34, root_y=-0.10, hip_y=-60, sp_y=-24, ch_y=-14, hd_y=60, LH_x=0.20, LH_y=-0.10, LH_z=0.26, RH_x=-0.26, RH_y=-0.10, RH_z=0.20, LF_yaw=40, root_x=0.03)
    K.at(0.55, 'stop', hip_y=-96, sp_y=-34, ch_y=-20, hd_y=88, sp_p=8, hip_p=6, root_y=-0.14, LF_yaw=70, LH_x=0.30, LH_y=-0.14, LH_z=0.10, RH_x=-0.30, RH_y=-0.08, RH_z=0.14, RF_x=-0.20, RF_y=0.06, RF_z=-0.26, root_x=0.035)   # back to the target, looking over the shoulder
    K.at(0.66, hip_y=-40, sp_y=-12, ch_y=-8, hd_y=50, RF_x=-0.12, RF_y=0.30, RF_z=0.04, RF_yaw=-40, RF_pitch=40, LF_yaw=50, root_y=-0.10, sp_p=-6, hip_p=-4)
    K.at(0.78, 'stop', hip_y=-4, sp_y=0, ch_y=0, hd_y=16, RF_x=-0.10, RF_y=0.76, RF_z=0.79, RF_yaw=0, RF_pitch=-14, LF_yaw=30, sp_p=-18, hip_p=-8, ch_p=-4, root_y=-0.07, LH_x=0.30, LH_y=-0.10, LH_z=0.20, RH_x=-0.32, RH_y=-0.10, RH_z=0.16)
    K.at(0.98, RF_x=-0.10, RF_y=0.76, RF_z=0.79, RF_pitch=-14)
    K.at(1.2, RF_x=-0.18, RF_y=0.30, RF_z=0.20, RF_yaw=-30, RF_pitch=30, hip_y=-20, sp_y=-4, sp_p=0, hip_p=2, LF_yaw=10, **F_GUARD)
    K.at(1.5, 'stop', **F_GUARD, **FB_KICK)
    return K.render()


def shove():
    """Shove: both hands come up to the chest, then the hips drive and both palms push, the rear foot following; a lean in, a small recoil."""
    K = FClip('shove', 1.0, stretch=1.5, w=0.45, a=0.62); K.default(**FI); K.default(RH_w=1, LH_w=1, LG=0.3, RG=0.3)
    K.at(0.0, 'stop', LH_x=0.19, LH_y=-0.10, LH_z=0.32, RH_x=-0.17, RH_y=-0.10, RH_z=0.30, root_y=-0.07, hip_y=-8, sp_y=0, ch_y=0, hd_y=8)
    K.at(0.12, root_y=-0.10, root_z=-0.04, LH_y=-0.04, RH_y=-0.04, LH_z=0.22, RH_z=0.20, sp_p=-2)
    K.at(0.45, 'stop', LH_x=0.17, LH_y=-0.02, LH_z=0.12, RH_x=-0.17, RH_y=-0.02, RH_z=0.12, root_y=-0.12, root_z=-0.09, sp_p=-6, hip_p=0, LF_z=0.28, RF_z=-0.22, hip_y=-14, sp_y=-4)
    K.at(0.53, LH_x=0.16, LH_y=0.0, LH_z=0.36, RH_x=-0.16, RH_y=0.0, RH_z=0.36, root_y=-0.14, root_z=0.12, sp_p=14, hip_p=10, LF_z=0.48, hip_y=-4, sp_y=2)
    K.at(0.62, 'stop', LH_x=0.15, LH_y=0.01, LH_z=0.46, RH_x=-0.15, RH_y=0.01, RH_z=0.46, root_z=0.22, sp_p=19, RF_pitch=22, hip_y=0)
    K.at(0.75, LH_x=0.15, LH_y=0.0, LH_z=0.45, RH_x=-0.15, RH_y=0.0, RH_z=0.45)
    K.at(1.0, 'stop', LH_x=0.19, LH_y=-0.10, LH_z=0.32, RH_x=-0.17, RH_y=-0.10, RH_z=0.30, root_y=-0.07, root_z=0, sp_p=6, hip_p=6, LF_z=0.28, RF_pitch=0, hip_y=-22, hd_y=24)
    return K.render()


def all_clips():
    return [sword_light_1(), sword_light_2(), sword_light_3(), sword_heavy(), sword_finisher(), parry(), block_hold(), shield_bash(),
            staff_swing(), staff_back(), staff_thrust(), staff_heavy(), staff_finisher(),
            fists_jab(), fists_cross(), fists_kick(), fists_haymaker(), fists_finisher(), shove()]

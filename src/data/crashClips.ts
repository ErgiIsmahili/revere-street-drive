/**
 * Where each recording sits in src/assets/crashes.wav: its first sample and how many there are. Those in one list are the same
 * thing once more. Where there are three lists, they are a nudge, a hit and a hard hit. Written by scripts/crash-sounds.py.
 */
export type Clip = readonly [at: number, length: number];

export const CRASH_RATE = 24000;

export type ClipName = 'crumple' | 'metal' | 'stone' | 'wood' | 'sheet' | 'loose' | 'torn' | 'lands' | 'clatter' | 'lamp' | 'shards' | 'whole' | 'grinds' | 'rubs';

export const CRASH_CLIPS: Readonly<Record<ClipName, readonly (readonly Clip[])[]>> = {
  crumple: [[[0, 19133], [19197, 18717], [37978, 19462]], [[57504, 25128], [82696, 25874], [108634, 26021]], [[134719, 35227], [170010, 35562], [205636, 35399], [241099, 34114]]],
  metal: [[[275277, 9709], [285050, 9721]], [[294835, 12884], [307783, 11294]], [[319141, 16366], [335571, 15350]]],
  stone: [[[350985, 8204], [359253, 6084]], [[365401, 12401], [377866, 12747]], [[390677, 15721], [406462, 14299]]],
  wood: [[[420825, 12667], [433556, 12661]], [[446281, 9082], [455427, 9714]], [[465205, 14160], [479429, 14508]]],
  sheet: [[[494001, 15287], [509352, 13049], [522465, 13635]]],
  loose: [[[536164, 14090], [550318, 12744], [563126, 12531]]],
  torn: [[[575721, 11496], [587281, 11807], [599152, 10529]]],
  lands: [[[609745, 17252], [627061, 13877]]],
  clatter: [[[641002, 12854], [653920, 9557], [663541, 11344]]],
  lamp: [[[674949, 9712], [684725, 10039], [694828, 10247]]],
  shards: [[[705139, 15948], [721151, 17990], [739205, 18974]]],
  whole: [[[758243, 36951], [795258, 21360]]],
  grinds: [[[816682, 57600]]],
  rubs: [[[874346, 52800]]],
};

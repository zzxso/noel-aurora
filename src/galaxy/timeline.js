/**
 * 星河篇 · 18.2 秒时间轴
 * Beat grid measured from the reference clip: ≈118 BPM, first beat at 0.60 s.
 * Every impact, ring wave, camera punch and typography reveal is cued to this map.
 */

export const GALAXY_DURATION = 18.2;
/** Fallback length of the supplied 50-second song (the live value comes from audio metadata). */
export const GALAXY_SONG_DURATION = 50.273;
export const GALAXY_BPM = 118;
export const GALAXY_BEAT = 60 / GALAXY_BPM;
export const GALAXY_BEAT0 = 0.6;
export const TITLE_START = 13.42;

export const beatTime = (beat) => GALAXY_BEAT0 + beat * GALAXY_BEAT;

/**
 * 双星织树 · 两个带拖尾的光点从金色光锥起飞，沿锥形螺旋缓慢爬升。
 * 拖尾扫过的路径就是树：静态树体只在光点经过后留下，升至树顶即完整成形。
 * WEAVE_END 之后，最后一批粒子的方位延迟仍会补全树冠；BLAST_TIME 之前整棵树
 * 已经完整、树顶原子星环已经点亮，然后只爆一次。
 */
export const WEAVE_START = 2.62;
export const WEAVE_END = 7.3;
export const WEAVE_TURNS = 7;
export const TREE_READY = 7.68;
export const BLAST_TIME = beatTime(15); // 8.227 s

const grooveKicks = Array.from({ length: 11 }, (_, k) => beatTime(k));

// 8-hit sixteenth-note kick roll from beat 15.0 to 16.75 → 8.227 s … 9.118 s.
const rollKicks = [];
for (let k = 15; k <= 16; k += 1) {
  for (const sub of [0, 0.25, 0.5, 0.75]) rollKicks.push(beatTime(k + sub));
}

const mainKicks = Array.from({ length: 17 }, (_, i) => beatTime(17 + i));

export const KICK_CUES = [...grooveKicks, ...rollKicks, ...mainKicks];

/** Big cinematic hits taken from the reference energy envelope. */
export const IMPACT_CUES = [
  { t: beatTime(5), strength: 0.72 }, // 3.14 s — the two weavers flare out
  { t: BLAST_TIME, strength: 1.0 }, // 8.23 s — one explosion after the tree is complete
  { t: beatTime(25), strength: 1.0 }, // 13.31 s — title impact
  { t: beatTime(29), strength: 0.62 }, // 15.35 s
  { t: beatTime(31), strength: 0.6 }, // 16.36 s
  { t: beatTime(33), strength: 0.52 }, // 17.38 s
];

/** Each beat sends a ring of light across the galaxy floor. */
export const RING_CUES = [
  beatTime(15),
  beatTime(16),
  beatTime(17),
  beatTime(18),
  beatTime(19),
  beatTime(20),
  beatTime(21),
  beatTime(22),
  beatTime(23),
  beatTime(24),
  beatTime(25),
  beatTime(26),
  beatTime(27),
  beatTime(28),
  beatTime(29),
  beatTime(30),
  beatTime(31),
  beatTime(32),
  beatTime(33),
  // After the story beat grid ends the chapter stays on the finished tree while
  // the newly supplied song continues. These slow, unquantised rings keep the
  // galaxy pool breathing without pretending to be beat-synced.
  22.8,
  28.6,
  34.4,
  40.2,
  46.0,
];

/** One and only one blast: fired after the complete tree has settled. */
export const BURST_CUES = [
  { t: BLAST_TIME, strength: 1.0, origin: [0, 3.5, 0], kind: 'gold' },
];

export const PHASES = [
  { start: 0, name: '星环苏醒', label: 'GENESIS' },
  { start: 1.62, name: '星池凝光', label: 'CONVERGENCE' },
  { start: WEAVE_START, name: '双星织树', label: 'WEAVING' },
  { start: WEAVE_END, name: '星树初成', label: 'COMPLETION' },
  { start: BLAST_TIME, name: '星河盛放', label: 'RADIANCE' },
  { start: 13.36, name: '圣夜定格', label: 'ETERNITY' },
];

export const clamp01 = (value) => Math.min(1, Math.max(0, value));
export const lerp = (a, b, t) => a + (b - a) * t;

export function smooth01(edge0, edge1, value) {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(value) {
  const t = clamp01(value);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeOutCubic(value) {
  const t = 1 - clamp01(value);
  return 1 - t * t * t;
}

export function easeOutBack(value, overshoot = 1.35) {
  const t = clamp01(value);
  const c3 = overshoot + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + overshoot * Math.pow(t - 1, 2);
}

export function kickEnvelope(t) {
  let sum = 0;
  for (const cue of KICK_CUES) {
    const age = t - cue;
    if (age < 0) continue;
    if (age > 0.52) continue;
    sum += (1 - Math.exp(-age * 48)) * Math.exp(-age * 8.8);
  }
  return Math.min(1.25, sum);
}

export function impactEnvelope(t) {
  let sum = 0;
  for (const cue of IMPACT_CUES) {
    const age = t - cue.t;
    if (age < 0) continue;
    if (age > 1.25) continue;
    sum += cue.strength * Math.exp(-age * 4.4) * (1 - Math.exp(-age * 52));
  }
  return Math.min(1.25, sum);
}

export function phaseAt(t) {
  let index = 0;
  for (let i = 0; i < PHASES.length; i += 1) {
    if (t >= PHASES[i].start) index = i;
  }
  return { index, ...PHASES[index] };
}

export function segmentProgress(t, start, end) {
  return clamp01((t - start) / Math.max(0.0001, end - start));
}

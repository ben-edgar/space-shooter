// FIXED jsfxr sound parameters (v5-M6 Task 1). PURE DATA — no Phaser, no
// audio imports, no vendor require: hand-tuned slider-schema JSON objects
// (the sfxr-me serialize format, see docs/jsfxr-README.md) that src/audio/
// Sfx.js feeds to sfxr.toWave(params) so every sound renders IDENTICALLY on
// every page load. v4 randomized them with sfxr.generate(preset) at load, so
// sounds changed every session and some came out shrill.
//
// Tuning method (ear-through-the-numbers, shots/m6a-tune.mjs): candidates
// were searched from the vendor's own randomizer under a seeded RNG and
// scored on rendered-waveform stats — spectral centroid, energy above 2 kHz,
// duration, RMS. Every entry here renders warm: centroid under ~900 Hz,
// under ~5% energy above 2 kHz, no extreme sweeps.
//
// SCHEMA: every field the vendor's Params uses (jsfxr.parameters.order plus
// sound_vol/sample_rate/sample_size), all finite numbers. sound_vol is a
// 0.25 placeholder — Sfx.js overrides it with its per-sound spec.vol times
// the master volume at render time (M10), so the RELATIVE mix lives in
// Sfx.js and these literals never change.
//
// The keys match the SFX table in src/audio/Sfx.js one-for-one; tests/
// sfxParams.test.js enforces that and the byte-identical determinism.
// The 'algorithm' field in Sfx.js records which vendor preset each entry was
// tuned from (provenance only — nothing plays it anymore).

/** The full fixed-parameter schema (vendor slider units + render settings). */
export const SFX_PARAM_FIELDS = [
  'wave_type',
  'p_env_attack', 'p_env_sustain', 'p_env_punch', 'p_env_decay',
  'p_base_freq', 'p_freq_limit', 'p_freq_ramp', 'p_freq_dramp',
  'p_vib_strength', 'p_vib_speed', 'p_arp_mod', 'p_arp_speed',
  'p_duty', 'p_duty_ramp', 'p_repeat_speed',
  'p_pha_offset', 'p_pha_ramp',
  'p_lpf_freq', 'p_lpf_ramp', 'p_lpf_resonance',
  'p_hpf_freq', 'p_hpf_ramp',
  'sound_vol', 'sample_rate', 'sample_size',
];

/**
 * sfx key -> frozen fixed jsfxr parameter object. Frozen so nothing can
 * drift at runtime; Sfx.js copies before applying the master volume.
 */
export const SFX_PARAMS = Object.freeze({
  shoot: Object.freeze({ // from "laserShoot — quick sine pew, high-passed thin end, ~0.16 s"
    wave_type: 2,
    p_env_attack: 0,
    p_env_sustain: 0.187879,
    p_env_punch: 0.061203,
    p_env_decay: 0.193176,
    p_base_freq: 0.595948,
    p_freq_limit: 0.2,
    p_freq_ramp: -0.231985,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 0.078869,
    p_duty_ramp: 0.054623,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0.17575,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  explosion: Object.freeze({ // from "explosion — noise boom, low rumble (centroid ~400 Hz), ~0.6 s"
    wave_type: 3,
    p_env_attack: 0,
    p_env_sustain: 0.344615,
    p_env_punch: 0.713931,
    p_env_decay: 0.375743,
    p_base_freq: 0.078748,
    p_freq_limit: 0,
    p_freq_ramp: -0.267901,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 0,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0.121245,
    p_pha_ramp: -0.070682,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  playerDeath: Object.freeze({ // from "hitHurt — heavy square fall, ~0.13 s"
    wave_type: 0,
    p_env_attack: 0,
    p_env_sustain: 0.085599,
    p_env_punch: 0,
    p_env_decay: 0.229699,
    p_base_freq: 0.777958,
    p_freq_limit: 0,
    p_freq_ramp: -0.492858,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 0.046744,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  waveStart: Object.freeze({ // from "blipSelect — soft low saw blip (v5-M6: warm, sits under the wave-clear pad)"
    wave_type: 1,
    p_env_attack: 0,
    p_env_sustain: 0.196606,
    p_env_punch: 0,
    p_env_decay: 0.061756,
    p_base_freq: 0.341846,
    p_freq_limit: 0,
    p_freq_ramp: 0,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 1,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0.1,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  hueFlip: Object.freeze({ // from "jump — short square hop, distinct from every other blip"
    wave_type: 0,
    p_env_attack: 0,
    p_env_sustain: 0.22225,
    p_env_punch: 0,
    p_env_decay: 0.196403,
    p_base_freq: 0.47628,
    p_freq_limit: 0,
    p_freq_ramp: 0.126398,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 0.001716,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 0.918429,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  upgradePick: Object.freeze({ // from "blipSelect — warm low confirm (v5-M6: sits under the wave-clear pad)"
    wave_type: 1,
    p_env_attack: 0,
    p_env_sustain: 0.195638,
    p_env_punch: 0,
    p_env_decay: 0.179825,
    p_base_freq: 0.222813,
    p_freq_limit: 0,
    p_freq_ramp: 0,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 1,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0.1,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  shardPickup: Object.freeze({ // from "pickupCoin — gentle saw chime"
    wave_type: 1,
    p_env_attack: 0,
    p_env_sustain: 0.068312,
    p_env_punch: 0.324115,
    p_env_decay: 0.320912,
    p_base_freq: 0.498784,
    p_freq_limit: 0,
    p_freq_ramp: 0,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0.307651,
    p_arp_speed: 0.503066,
    p_duty: 0,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  purchase: Object.freeze({ // from "pickupCoin — richer saw chime"
    wave_type: 1,
    p_env_attack: 0,
    p_env_sustain: 0.063617,
    p_env_punch: 0.350942,
    p_env_decay: 0.338167,
    p_base_freq: 0.497697,
    p_freq_limit: 0,
    p_freq_ramp: 0,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 0,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  denied: Object.freeze({ // from "hitHurt — dull noise thud, falls away"
    wave_type: 3,
    p_env_attack: 0,
    p_env_sustain: 0.022479,
    p_env_punch: 0,
    p_env_decay: 0.251112,
    p_base_freq: 0.263619,
    p_freq_limit: 0,
    p_freq_ramp: -0.668105,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 0,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
  abilityReady: Object.freeze({ // from "powerUp — soft rising saw chime"
    wave_type: 1,
    p_env_attack: 0,
    p_env_sustain: 0.299331,
    p_env_punch: 0,
    p_env_decay: 0.307926,
    p_base_freq: 0.229228,
    p_freq_limit: 0,
    p_freq_ramp: 0.134022,
    p_freq_dramp: 0,
    p_vib_strength: 0,
    p_vib_speed: 0,
    p_arp_mod: 0,
    p_arp_speed: 0,
    p_duty: 1,
    p_duty_ramp: 0,
    p_repeat_speed: 0,
    p_pha_offset: 0,
    p_pha_ramp: 0,
    p_lpf_freq: 1,
    p_lpf_ramp: 0,
    p_lpf_resonance: 0,
    p_hpf_freq: 0,
    p_hpf_ramp: 0,
    sound_vol: 0.25,
    sample_rate: 44100,
    sample_size: 8
  }),
});

/**
 * The fixed noise seed. jsfxr fills its noise buffer with Math.random() AT
 * RENDER TIME (vendor/sfxr.js), so even identical parameters would render a
 * different noise texture on every load — the randomized-sound bug's last
 * hiding place. src/audio/Sfx.js swaps Math.random for this seeded generator
 * around every sfxr.toWave() call, so a sound's noise is part of its identity
 * too: the same on every page load, every volume change, every render.
 */
export const SFX_NOISE_SEED = 0x5eedc0de;

/**
 * A deterministic uniform-random generator (LCG) for the vendor's noise
 * buffer — the same sequence on every call with the same seed, independent
 * of the platform Math.random. PURE — tested.
 * @param {number} [seed=SFX_NOISE_SEED] any 32-bit-ish seed
 * @returns {() => number} a generator yielding 0..1
 */
export function sfxNoiseRandom(seed = SFX_NOISE_SEED) {
  let s = (Number.isFinite(seed) ? Math.floor(seed) : SFX_NOISE_SEED) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

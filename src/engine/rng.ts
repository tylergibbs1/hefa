/** Deterministic seeded PRNG (xoshiro128**) */
export class SeededRng {
  private s: Uint32Array;

  constructor(seed: number) {
    // Initialize state from seed using splitmix32
    this.s = new Uint32Array(4);
    let z = seed | 0;
    for (let i = 0; i < 4; i++) {
      z += 0x9e3779b9;
      let t = z ^ (z >>> 16);
      t = Math.imul(t, 0x21f0aaad);
      t ^= t >>> 15;
      t = Math.imul(t, 0x735a2d97);
      t ^= t >>> 15;
      this.s[i] = t >>> 0;
    }
  }

  /** Returns a float in [0, 1) */
  next(): number {
    const s = this.s;
    const result = Math.imul(s[1] * 5, 1 << 7 | 1) >>> 0;
    const t = s[1] << 9;
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = (s[3] << 11 | s[3] >>> 21) >>> 0;
    return (result >>> 0) / 0x100000000;
  }

  /** Returns an integer in [min, max] inclusive */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Returns a float in [min, max] */
  float(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Returns true with given probability */
  chance(probability: number): boolean {
    return this.next() < probability;
  }

  /** Fork a child RNG from a combined seed */
  fork(extra: number): SeededRng {
    return new SeededRng(Math.floor(this.next() * 0x7fffffff) ^ extra);
  }
}

// The SimplexCore icon (D35): the SimplexIT mark in black on a black tile, seen only by the light on its edges. SimplexIT's
// own logo stays plain white on black or black on white. `renderIcon(path, size)` returns a square PNG with no transparency.
// The edge light is worked out from the mark's shape rather than drawn as an outline, so it catches the upper left edges
// most, the lower right ones a little, and fades between. Change the look with the numbers in LOOK.
import sharp from 'sharp';

export const LOOK = {
  tileTop: 0x21, tileBottom: 0x0e, // the tile's grey, top to bottom
  markTop: 0x1f, markBottom: 0x17, // the mark's own grey: nearly the tile's
  glare: 0xa0, // the brightest an edge gets
  ambient: 0.30, key: 0.70, back: 0.32, // light on every edge; more from the upper left; some back from the lower right
  scale: 3.05, // the mark's size: this many of the tile's 512 per unit of the traced path
  edgePx: 1.15, // the lit edge's width in output pixels, at 180 px or less; it grows with the icon above that
};
// Inside the console the tile is shown at 32 to 56 px, so its mark is larger and its edge wider and brighter, to look the same.
export const SMALL = { scale: 3.6, edgePx: 2.3, glare: 0xc8, ambient: 0.4 };
const LIGHT = [-0.5, -0.866]; // toward the light: up and to the left

export async function renderIcon(path, size, changes = {}) {
  const look = { ...LOOK, ...changes };
  const N = size <= 512 ? 2048 : 4096;
  const k = N / size;
  // The mark, centred on (62, 57.5).
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${N}" height="${N}" viewBox="0 0 512 512"><rect width="512" height="512" fill="#000"/>`
    + `<g transform="translate(256 256) scale(${look.scale}) translate(-62 -57.5)"><path fill="#fff" d="${path}"/></g></svg>`;
  // The mark was traced from a small logo: blur, then a hard edge, takes the trace's wobble off. Each step is its own
  // pipeline, because sharp would otherwise reorder them.
  const soft = await sharp(Buffer.from(svg)).greyscale().blur(N * 0.0044).png().toBuffer();
  const shape = await sharp(soft).threshold(105).png().toBuffer();
  const raw = (buf, sigma) => sharp(buf).blur(sigma).greyscale().raw().toBuffer();
  const width = look.edgePx * Math.max(1, size / 180) * k;
  const field = await raw(shape, width / 2);
  const fill = await raw(shape, Math.max(0.5, k * 0.3));
  const peak = 255 / (Math.sqrt(2 * Math.PI) * (width / 2)); // the slope of a straight blurred edge

  const out = Buffer.alloc(N * N);
  for (let y = 0; y < N; y++) {
    const t = y / (N - 1);
    const tile = look.tileTop + (look.tileBottom - look.tileTop) * t;
    const mark = look.markTop + (look.markBottom - look.markTop) * t;
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      let v = tile + (mark - tile) * (fill[i] / 255);
      if (x && y && x < N - 1 && y < N - 1) {
        const gx = (field[i + 1] - field[i - 1]) / 2;
        const gy = (field[i + N] - field[i - N]) / 2;
        const slope = Math.hypot(gx, gy);
        if (slope > 0) {
          const facing = -(gx * LIGHT[0] + gy * LIGHT[1]) / slope; // 1: the edge faces the light
          const light = look.ambient + (facing > 0 ? look.key * facing ** 1.5 : look.back * (-facing) ** 1.5);
          v += (look.glare - v) * Math.min(1, slope / peak) * light;
        }
      }
      out[i] = Math.round(v);
    }
  }
  const big = await sharp(out, { raw: { width: N, height: N, channels: 1 } }).png().toBuffer();
  return sharp(big).resize(size, size).toColourspace('srgb').removeAlpha().png().toBuffer();
}

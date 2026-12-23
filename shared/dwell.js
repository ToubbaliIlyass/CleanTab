// Pictures you linger on — how evidence adds up to a block.
//
// Nothing here looks at a picture you scroll past. A picture is only classified after it
// has stayed on screen, mostly visible, with the page still, for a couple of seconds
// (content.js). And one picture never stops a page by itself: a single result is a
// swimsuit, a statue, a skin-toned object, or an ad that loaded where you did not ask.
// A pause needs two different pictures, and the same one at another size or address is
// not a second one.
//
// Evidence is counted in points, per page:
//   a flagged picture you lingered on            1 point
//   a near-certain one                           2 points
//   staying on that same picture                 +1 for each further stretch of lingering
//                                                (up to +2 if near-certain, +1 otherwise)
// The page is paused at DWELL_BLOCK_POINTS, from at least DWELL_BLOCK_PICTURES pictures.
// So what blocks is a pattern: stopping on several flagged ones. Points fade after two minutes,
// so an article with the occasional beach photo does not creep toward a block.
//
// Pure functions: no DOM, no chrome.*, covered by tests/dwell.test.mjs.

const DWELL_CERTAIN = 0.9;
const DWELL_BLOCK_POINTS = 3;
const DWELL_BLOCK_PICTURES = 2;
const DWELL_EVIDENCE_MS = 2 * 60 * 1000;
const DWELL_LINGER_STEP_MS = 4000;

// Points for one classified picture. `score` is predictionUnsafeScore() from the worker.
function dwellPoints(score, profile) {
  if (!(score > 0)) return 0;
  if (score >= DWELL_CERTAIN) return 2;
  return score > profile.unsafeProb ? 1 : 0;
}

function dwellLingerCap(points) {
  return points >= 2 ? 2 : 1;
}

function dwellFresh(evidence, now = Date.now()) {
  return (evidence || []).filter((e) => now - e.ts < DWELL_EVIDENCE_MS);
}

// ── Is it the same picture? ───────────────────────────────────────────────────
//
// The address cannot say: one site puts the size in the query, another puts which picture
// it is there. So two pictures are compared by what they look like: which way the
// brightness steps across a 9x8 grid, and the average colour. Both survive resizing and
// recompression.
// shortcut: a crop of a picture counts as another picture, and two shots from one series
// can count as one; match on more than this only if that shows up in real use.

const LOOK_BITS_APART = 6; // of 64
const LOOK_COLOR_APART = 12; // of 255, per channel

// `rgba` is the picture scaled to `width` x `height`, four bytes a pixel.
function pictureLook(rgba, width, height) {
  const cells = new Array(72).fill(0);
  const rgb = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) rgb[c] += rgba[i + c];
      cells[Math.floor((y * 8) / height) * 9 + Math.floor((x * 9) / width)] +=
        rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
    }
  }
  let bits = "";
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) bits += cells[row * 9 + col] < cells[row * 9 + col + 1] ? "1" : "0";
  }
  return { bits, rgb: rgb.map((sum) => Math.round(sum / (width * height))) };
}

function samePicture(a, b) {
  if (!a || !b) return false;
  let apart = 0;
  for (let i = 0; i < a.bits.length; i++) if (a.bits[i] !== b.bits[i]) apart += 1;
  return apart <= LOOK_BITS_APART && a.rgb.every((v, c) => Math.abs(v - b.rgb[c]) <= LOOK_COLOR_APART);
}

// The key this picture is already counted under, if it has been seen, else its own.
function dwellKeyFor(evidence, key, look, now = Date.now()) {
  const fresh = dwellFresh(evidence, now);
  const seen = fresh.find((e) => e.key === key) || fresh.find((e) => samePicture(e.look, look));
  return seen ? seen.key : key;
}

// Record a classified picture. One entry per picture: seeing the same one again (a
// carousel coming round, a re-render) refreshes it rather than counting it twice.
function dwellAdd(evidence, key, points, now = Date.now(), look = null) {
  const fresh = dwellFresh(evidence, now);
  if (points <= 0) return fresh;
  const existing = fresh.find((e) => e.key === key);
  if (existing) {
    return fresh.map((e) => (e === existing ? { ...e, points: Math.max(e.points, points), ts: now } : e));
  }
  return [...fresh, { key, points, linger: 0, ts: now, look }];
}

// The reader is still on a flagged picture one linger step later.
function dwellLinger(evidence, key, now = Date.now()) {
  return dwellFresh(evidence, now).map((e) => (
    e.key === key && e.linger < dwellLingerCap(e.points) ? { ...e, linger: e.linger + 1, ts: now } : e
  ));
}

function dwellCanLinger(evidence, key, now = Date.now()) {
  const e = dwellFresh(evidence, now).find((x) => x.key === key);
  return Boolean(e) && e.linger < dwellLingerCap(e.points);
}

function dwellTotal(evidence, now = Date.now()) {
  return dwellFresh(evidence, now).reduce((sum, e) => sum + e.points + e.linger, 0);
}

function dwellBlocks(evidence, now = Date.now()) {
  return dwellFresh(evidence, now).length >= DWELL_BLOCK_PICTURES &&
    dwellTotal(evidence, now) >= DWELL_BLOCK_POINTS;
}

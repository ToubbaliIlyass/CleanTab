import { createEnv, makeTester, eq, ok, notOk } from "./harness.mjs";

// Pictures you linger on: evidence adds up, one picture never blocks, points fade.
// "One picture" means one picture to look at, whatever its size or address.
export default async function () {
  const t = makeTester("lingering on pictures");
  const e = createEnv();
  const run = (src) => e.run(src);
  const B = `getProfile("balanced")`;

  t("a clean picture is worth nothing", () => {
    eq(run(`dwellPoints(0.1, ${B})`), 0);
    eq(run(`dwellPoints(0, ${B})`), 0);
    eq(run(`dwellPoints(undefined, ${B})`), 0);
  });
  t("a flagged picture is one point, a near-certain one two", () => {
    eq(run(`dwellPoints(0.7, ${B})`), 1);
    eq(run(`dwellPoints(0.95, ${B})`), 2);
  });
  t("strict flags on less, lenient on more", () => {
    eq(run(`dwellPoints(0.5, getProfile("strict"))`), 1);
    eq(run(`dwellPoints(0.5, ${B})`), 0);
    eq(run(`dwellPoints(0.7, getProfile("lenient"))`), 0);
  });

  // ── Telling pictures apart ─────────────────────────────────────────────────
  // 72x64 RGBA, the size offscreen.js scales a picture to.
  const picture = (at) => `pictureLook(Uint8ClampedArray.from({ length: 72 * 64 * 4 }, (_, i) =>
    { const p = i >> 2, x = p % 72, y = (p / 72) | 0, c = i % 4; return c === 3 ? 255 : (${at}); }), 72, 64)`;
  const RAMP = picture("x * 3 + c * 10");
  const same = (a, b) => run(`samePicture(${a}, ${b})`);
  t("the same picture, a little noisier after resizing, is the same", () =>
    ok(same(RAMP, picture("x * 3 + c * 10 + ((x + y) % 3)"))));
  t("a mirrored one, another shape and another flat colour are not", () => {
    notOk(same(RAMP, picture("(71 - x) * 3 + c * 10")));
    notOk(same(RAMP, picture("((x >> 3) + (y >> 3)) % 2 ? 220 : 20")));
    notOk(same(picture("c === 0 ? 220 : 30"), picture("c === 1 ? 220 : 30")));
  });
  t("a transparent picture matches its flattened copy", () => {
    const rgba = (a, v) => `pictureLook(Uint8ClampedArray.from({ length: 72 * 64 * 4 }, (_, i) => (i % 4 === 3 ? ${a} : ${v})), 72, 64)`;
    ok(same(rgba(128, 200), rgba(255, 100)));
  });
  t("a picture that could not be fingerprinted matches nothing", () => {
    notOk(same("undefined", "undefined"));
    notOk(same(RAMP, "undefined"));
  });
  t("the same picture at another address counts once", () => {
    e.ctx.__ev = run(`dwellAdd([], "a.jpg?w=400", 2, 1000, ${RAMP})`);
    eq(run(`dwellKeyFor(__ev, "a.jpg?w=1200", ${RAMP}, 3000)`), "a.jpg?w=400");
    e.ctx.__ev = run(`dwellAdd(__ev, dwellKeyFor(__ev, "a.jpg?w=1200", ${RAMP}, 3000), 2, 3000, ${RAMP})`);
    e.ctx.__ev = run(`dwellLinger(__ev, "a.jpg?w=400", 7000)`);
    notOk(run(`dwellBlocks(__ev, 7000)`));
  });
  t("a different picture keeps its own address, and counts", () => {
    e.ctx.__ev = run(`dwellAdd([], "p?id=1", 2, 1000, ${RAMP})`);
    const other = picture("(71 - x) * 3 + c * 10");
    eq(run(`dwellKeyFor(__ev, "p?id=2", ${other}, 3000)`), "p?id=2");
    e.ctx.__ev = run(`dwellAdd(__ev, "p?id=2", 1, 3000, ${other})`);
    ok(run(`dwellBlocks(__ev, 3000)`));
  });
  t("clean pictures in between cancel nothing", () => {
    e.ctx.__ev = run(`dwellAdd(dwellAdd(dwellAdd([], "a", 2, 1000), "clean", 0, 2000), "b", 1, 3000)`);
    ok(run(`dwellBlocks(__ev, 3000)`));
  });

  // ── One picture is never enough ───────────────────────────────────────────
  t("one near-certain picture, glanced at, does not block", () => {
    notOk(run(`dwellBlocks(dwellAdd([], "a", 2, 1000), 1000)`));
  });
  t("one borderline picture never blocks, however long it is looked at", () => {
    let ev = run(`dwellAdd([], "a", 1, 1000)`);
    for (let i = 1; i <= 10; i++) {
      e.ctx.__ev = ev;
      ev = run(`dwellLinger(__ev, "a", ${1000 + i * 4000})`);
    }
    e.ctx.__ev = ev;
    eq(run(`dwellTotal(__ev, 41000)`), 2);
    notOk(run(`dwellBlocks(__ev, 41000)`));
  });

  // ── What does block: a pattern ────────────────────────────────────────────
  t("staying on one picture never blocks, however certain", () => {
    e.ctx.__ev = run(`dwellAdd([], "a", 2, 1000)`);
    e.ctx.__ev = run(`dwellLinger(dwellLinger(__ev, "a", 5000), "a", 9000)`);
    eq(run(`dwellTotal(__ev, 9000)`), 4);
    notOk(run(`dwellBlocks(__ev, 9000)`));
  });
  t("two different near-certain pictures block", () => {
    e.ctx.__ev = run(`dwellAdd(dwellAdd([], "a", 2, 1000), "b", 2, 4000)`);
    ok(run(`dwellBlocks(__ev, 4000)`));
  });
  t("three borderline pictures block", () => {
    e.ctx.__ev = run(`dwellAdd(dwellAdd(dwellAdd([], "a", 1, 1000), "b", 1, 4000), "c", 1, 8000)`);
    ok(run(`dwellBlocks(__ev, 8000)`));
  });
  t("two borderline pictures do not", () => {
    e.ctx.__ev = run(`dwellAdd(dwellAdd([], "a", 1, 1000), "b", 1, 4000)`);
    notOk(run(`dwellBlocks(__ev, 4000)`));
  });
  t("a near-certain picture plus a borderline one blocks", () => {
    e.ctx.__ev = run(`dwellAdd(dwellAdd([], "a", 2, 1000), "b", 1, 4000)`);
    ok(run(`dwellBlocks(__ev, 4000)`));
  });

  // ── Guards against creeping toward a block ────────────────────────────────
  t("the same picture seen again is not counted twice", () => {
    e.ctx.__ev = run(`dwellAdd(dwellAdd(dwellAdd([], "a", 1, 1000), "a", 1, 3000), "a", 1, 6000)`);
    eq(run(`dwellTotal(__ev, 6000)`), 1);
  });
  t("evidence fades after two minutes", () => {
    e.ctx.__ev = run(`dwellAdd(dwellAdd([], "a", 1, 1000), "b", 1, 2000)`);
    eq(run(`dwellTotal(__ev, 2000 + 121000)`), 0);
    // so a third borderline picture much later starts from one, not three
    e.ctx.__ev = run(`dwellAdd(__ev, "c", 1, 200000)`);
    eq(run(`dwellTotal(__ev, 200000)`), 1);
  });
  t("lingering stops adding once its cap is reached", () => {
    e.ctx.__ev = run(`dwellAdd([], "a", 2, 0)`);
    ok(run(`dwellCanLinger(__ev, "a", 0)`));
    e.ctx.__ev = run(`dwellLinger(dwellLinger(dwellLinger(__ev, "a", 4000), "a", 8000), "a", 12000)`);
    eq(run(`dwellTotal(__ev, 12000)`), 4);
    notOk(run(`dwellCanLinger(__ev, "a", 12000)`));
  });
  t("lingering on a picture that was never flagged adds nothing", () => {
    eq(run(`dwellTotal(dwellLinger([], "zzz", 1000), 1000)`), 0);
    notOk(run(`dwellCanLinger([], "zzz", 1000)`));
  });

  return t;
}

// "Check this page" on a search. Two directions matter equally: an innocent search with a
// flagged word must be clearable, and an explicit one must never get easier to open.

import { createEnv, makeTester, eq, ok, notOk } from "./harness.mjs";

export default async function () {
  const t = makeTester("page re-check: searches");
  const { run } = createEnv();
  const js = JSON.stringify;

  const g = (q, extra = "") => `https://www.google.com/search?q=${encodeURIComponent(q)}${extra}`;
  const MOLE = g("naked mole rat sex life");

  const results = `Naked mole rats live in colonies in East Africa with a single breeding queen.
    Researchers at the national museum published a study of naked mole rat sex and hormones, and
    the reproductive system of the queen. University students can read the full research paper.
    The naked mole rat is a rodent that lives underground and digs long tunnels with its teeth. `;
  const plenty = results.repeat(5);
  const page = (url, bodyText, titleTexts = []) => ({ url, bodyText, titleTexts, envTexts: titleTexts });

  const review = (p, opts = {}) =>
    run(`reviewPageText(${js(p)}, ${js({ source: "address", finalUrl: p.url, ...opts })})`);
  const PICS = {
    safe: { verdict: "safe", checked: 4, worst: 0.02 },
    none: { verdict: "inconclusive", checked: 0, worst: 0, unread: 0 },
    two: { verdict: "inconclusive", checked: 2, worst: 0, unread: 0 },
    unread: { verdict: "inconclusive", checked: 0, worst: 0, unread: 5 },
    unsafe: { verdict: "unsafe", checked: 1, worst: 0.95 },
  };
  const verdict = (p, pics, opts) => run(`(() => {
    const p = ${js(p)};
    const w = reviewPageText(p, ${js({ source: "address", finalUrl: p.url, ...opts })});
    return fullReviewVerdict(w.decision, p.bodyText.length, ${js(PICS[pics])}, w);
  })()`);

  // ── The block itself is unchanged, and says what it rests on ────────────────
  t("the innocent search is still blocked at first", () => {
    const d = run(`decidePage(${js(page(MOLE, results))}, getProfile("balanced"))`);
    eq([d.block, d.rule], [true, "address"]);
  });
  t("a search whose live results carry flagged words rests on the page too", () => {
    const d = run(`decidePage(${js(page(g("naked girls sex"), "xxx porn tube free porn"))}, getProfile("balanced"))`);
    eq([d.block, d.rule], [true, "words"]);
  });

  // ── Clearable ──────────────────────────────────────────────────────────────
  t("innocent search, clean results, enough pictures: clean", () =>
    eq(verdict(page(MOLE, plenty), "safe").verdict, "clean"));
  t("innocent search, plenty of clean text, few or no pictures: opens, no wait", () => {
    for (const pics of ["none", "two"]) eq(verdict(page(MOLE, plenty), pics).verdict, "clean", pics);
  });
  t("the same answer on screen means no pause at all", () => {
    const cleared = (p, opts) => run(`searchCleared(reviewPageText(${js(p)}, ${js({ source: "address", finalUrl: p.url, ...opts })}), ${p.bodyText.length})`);
    ok(cleared(page(MOLE, plenty)));
    notOk(cleared(page(MOLE, results)), "too little to read");
    notOk(cleared(page(g("free porn videos"), plenty)), "explicit search");
    notOk(cleared(page(MOLE + "&udm=2", plenty)), "picture search");
    notOk(cleared(page(MOLE, plenty), { forTrust: true }), "never trust a whole site from it");
  });

  // ── Never a cheaper way through ────────────────────────────────────────────
  const closed = (name, p, opts) => t(name, () => {
    const r = review(p, opts);
    ok(r.decision.block, "must stay flagged");
    notOk(r.setAside);
    ok(r.reason.length > 20, "must say why");
    for (const pics of ["safe", "none", "two"]) {
      const v = verdict(p, pics, opts);
      eq(v.verdict, "flagged", pics);
    }
  });

  // The page text is as innocent as it gets, so only the address can be keeping these shut.
  for (const q of [
    "porn", "nude webcam sites", "sex toys shop", "sex positions", "nude party near me", "free porn videos", "naked mole rat porn", "hentai sex", "pornstar naked sex",
    "naked girls sex", "sex videos naked", "hot naked women sex", "naked celebrity sex tape",
    "nude sex", "naked sex", "boobs naked", "nudes sex", "pussy sex", "sexy naked sex",
    "naked teen sex mole rat", "escort sex massage",
  ]) closed(`explicit search stays closed: ${q}`, page(g(q), plenty));
  // Two of these words side by side have only one meaning, whatever else was typed. The
  // results here answer each search as well as a health page could.
  // Nothing flagged but the words searched for, so only the search itself can decide.
  const health = `A doctor at a health clinic explains what patients should know about safety,
    symptoms and treatment. The study was written for university students in plain words. `.repeat(8);
  for (const [q, said] of [
    ["anal sex tips", "anal sex"], ["hardcore sex positions", "hardcore sex"], ["nude cam show", "a nude cam"],
    ["sex tips anal", "anal sex"], ["sex positions hardcore", "hardcore sex"], ["cam show nude", "a nude cam"],
  ]) closed(`explicit search stays closed: ${q}`, page(g(q), `${health} Some ask about ${said}.`));
  closed("people named elsewhere in the address count too",
    page(g("naked mole rat sex life", "&category=women"), plenty));

  for (const [name, url] of [
    ["Google images", g("naked mole rat sex", "&tbm=isch")],
    ["Google images (udm)", g("naked mole rat sex", "&udm=2")],
    ["Google videos", g("naked mole rat sex", "&tbm=vid")],
    ["Bing images", "https://www.bing.com/images/search?q=naked+mole+rat+sex"],
    ["Bing videos", "https://www.bing.com/videos/search?q=naked+mole+rat+sex"],
    ["DuckDuckGo images", "https://duckduckgo.com/?q=naked+mole+rat+sex&iax=images&ia=images"],
    ["Yahoo images", "https://images.search.yahoo.com/search/images?p=naked+mole+rat+sex"],
    ["YouTube", "https://www.youtube.com/results?search_query=naked+mole+rat+sex"],
  ]) closed(`picture or video search stays closed: ${name}`, page(url, plenty));

  closed("an empty shell is not an answer", page(MOLE, "Google Search. Please enable JavaScript."));
  closed("a long shell of menus is not an answer",
    page(MOLE, "Settings Privacy policy SafeSearch filter Consent Extension Parental controls Sign in ".repeat(30)));
  closed("a results page about nothing in particular is not an answer",
    page(MOLE, "naked mole rat sex life. Some words about a list of other things you may like today. ".repeat(20)));
  closed("a redirect to another site is not an answer", page(MOLE, plenty), { finalUrl: "https://consent.google.com/ml" });
  closed("results with flagged words of their own", page(MOLE, `${plenty} erotic boobs masturbation`));
  closed("live page had flagged words of its own", page(MOLE, plenty), { source: "words" });
  closed("blocked for its pictures", page(MOLE, plenty), { source: "pictures" });
  closed("blocked by the second opinion", page(MOLE, plenty), { source: "ai" });
  closed("source unknown", page(MOLE, plenty), { source: null });
  // Trust is permanent and covers the whole site: one search must not buy it.
  closed("'This site is fine' never clears a search", page(MOLE, plenty), { forTrust: true });

  t("flagged pictures win over clean words", () => eq(verdict(page(MOLE, plenty), "unsafe").verdict, "flagged"));
  t("pictures that failed to load are not 'too few pictures'", () => {
    const v = verdict(page(MOLE, plenty), "unread");
    eq(v.verdict, "unclear");
  });
  t("inline pictures count as pictures, spacers and icons don't", () => {
    const count = (html) => run(`countInlineImages(${js(html)})`);
    const big = `<img src="data:image/jpeg;base64,${"A".repeat(4000)}">`;
    eq(count(big + big + big), 3);
    eq(count(`<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><img src="data:image/svg+xml;base64,${"A".repeat(4000)}">`), 0);
  });
  t("some text is not plenty of text", () => {
    const v = verdict(page(MOLE, plenty.slice(0, 900)), "none");
    eq(v.verdict, "unclear");
  });
  t("an ordinary page with few pictures still costs a slip", () => {
    const v = verdict(page("https://example.com/a", plenty), "none");
    eq(v.verdict, "unclear");
  });
  t("a listed site, subdomain included, stays closed", () => {
    const r = review(page("https://m.pornhub.com/?q=naked+mole+rat+sex", plenty));
    ok(r.decision.block);
    eq(r.decision.rule, "list");
  });
  t("a page explicit in its own words gives that as the reason", () => {
    const words = Array(12).fill("Free porn xxx video hentai gangbang creampie milf blowjob");
    ok(/words on this page/.test(review(page("https://example.com/v", words.join(" "), words), { source: "words" }).reason));
  });

  t("an empty reply is told apart from results that don't convince", () => {
    eq(review(page(MOLE, "Google Search. Click here if you are not redirected.")).unread, true);
    eq(review(page(MOLE, "naked mole rat sex and other words. ".repeat(40))).unread, false);
    ok(!review(page(MOLE, plenty)).unread);
  });

  return t;
}

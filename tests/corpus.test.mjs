// Runs tests/corpus.mjs through decidePage(). Every benign page must pass; every flagged
// page must block. Also prints the false-positive rate per sensitivity so a loosening or
// tightening shows up in the numbers, not just in pass/fail.

import { createEnv, makeTester, eq, ok } from "./harness.mjs";
import { BENIGN, FLAGGED } from "./corpus.mjs";

export default async function () {
  const t = makeTester("detection corpus");
  const env = createEnv();

  const decide = (c, level) => env.run(`decidePage(${JSON.stringify({
    url: c.u, bodyText: c.b, titleTexts: [c.t, ...c.l], envTexts: c.l,
  })}, getProfile("${level}"))`);

  t("corpus is large enough", () => {
    ok(BENIGN.length >= 150, `benign cases: ${BENIGN.length}`);
    ok(FLAGGED.length >= 20, `flagged cases: ${FLAGGED.length}`);
  });

  for (const c of BENIGN) {
    t(`benign: ${c.n}`, () => {
      const d = decide(c, "balanced");
      ok(!d.block, `blocked as "${d.reason}" (url ${d.scores.url}, title ${d.scores.title}, env ${d.environmentScore})`);
    });
  }
  for (const c of FLAGGED) {
    t(`flagged: ${c.n}`, () => {
      const d = decide(c, "balanced");
      ok(d.block, `not blocked (url ${d.scores.url}, title ${d.scores.title}, env ${d.environmentScore})`);
    });
  }

  // Strict is allowed to be twitchier; it is not allowed to be unusable.
  t("strict stays under 8% false positives", () => {
    const fp = BENIGN.filter((c) => decide(c, "strict").block).length;
    ok(fp / BENIGN.length < 0.08, `strict FP ${fp}/${BENIGN.length}`);
  });
  t("lenient blocks no benign page", () => {
    eq(BENIGN.filter((c) => decide(c, "lenient").block).map((c) => c.n), []);
  });
  t("strict and balanced catch every flagged page", () => {
    eq(FLAGGED.filter((c) => !decide(c, "strict").block).map((c) => c.n), []);
  });

  // CleanTab's own guides, as Chrome sees them. They were paused for their headings.
  const own = [
    ["guides list", "https://cleantab.acture.co/guides", [
      "How to stop watching porn: the psychology, and a process that holds up",
      "Does Incognito get around a porn blocker? Here's the fix", "Watch out for these permissions"]],
    ["permissions guide", "https://cleantab.acture.co/guides/chrome-extension-permissions", [
      "What Chrome extension permissions really let an extension do",
      "Content and NSFW blockers. To read a page before deciding whether to show it",
      "A porn blocker that doesn't send your browsing anywhere"]],
    ["incognito guide", "https://cleantab.acture.co/guides/incognito-porn-blocker", [
      "Does Incognito get around a porn blocker? Here's the fix",
      "How to stop watching porn: the full process"]],
  ];
  for (const [name, u, l] of own) {
    t(`own site passes at every level: ${name}`, () => {
      for (const level of ["strict", "balanced", "lenient"]) {
        const d = decide({ u, t: l[0], l, b: l.join("\n") + " words about browsing".repeat(80) }, level);
        ok(!d.block, `${level}: ${d.reason} (title ${d.scores.title}, env ${d.environmentScore})`);
      }
    });
  }
  // Every result repeats the word. This is the search this product must never stand in front of.
  const results = ["How to Stop Watching Porn: 10 tips", "Porn addiction: signs and treatment",
    "I quit porn for a year", "Porn and your brain", "Overcoming porn, step by step"];
  const search = (url, level = "strict") => decide({ u: url, t: "Search", l: results, b: results.join("\n") }, level).block;
  t("searches for a way out open on every search engine", () => {
    for (const u of ["https://www.google.com/search?q=", "https://www.google.co.ma/search?q=", "https://www.bing.com/search?q=",
      "https://duckduckgo.com/?q=", "https://search.yahoo.com/search?p="]) {
      for (const q of ["how to stop watching porn", "quit porn", "porn addiction help", "effects of porn", "is porn bad for you"]) {
        ok(!search(u + encodeURIComponent(q)), u + q);
      }
    }
  });
  t("borrowing those words opens nothing else", () => {
    const g = "https://www.google.com/search?q=";
    for (const q of ["porn", "stop watching porn xxx milf", "porn addiction hentai", "help porn"]) ok(search(g + encodeURIComponent(q)), q);
    ok(search(g + "quit+porn&udm=2"), "picture search");
    ok(search("https://tube.example/search?q=quit+porn"), "not a search engine");
    ok(search("https://google.com.tube.example/search?q=quit+porn"), "lookalike address");
  });
  t("recovery and health sites are not judged by their subject", () => {
    for (const u of ["https://fightthenewdrug.org/", "https://www.psychologytoday.com/us/basics/pornography", "https://my.clevelandclinic.org/x"]) ok(!search(u), u);
    ok(search("https://fightthenewdrug.org.tube.example/"), "lookalike");
    ok(search("https://notnofap.com/"), "longer name");
  });
  t("a blocker link does not excuse the rest of an adult page", () => {
    for (const c of FLAGGED) {
      const l = [...c.l, "Parents: get a porn blocker", "How to stop watching porn"];
      ok(decide({ ...c, l }, "balanced").block, c.n);
    }
  });
  t("adult titles that borrow the words still count", () => {
    for (const x of ["can't stop watching this porn star", "porn addicted milf", "help me stop, xxx video"]) {
      ok(env.run(`environmentScoreOf([${JSON.stringify(x)}])`) > 0, x);
    }
  });

  return t;
}

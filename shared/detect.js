// The page decision, as a pure function. content.js gathers the page's visible text into
// plain arrays and calls decidePage(); nothing here touches the DOM, so the same logic
// can be run over a corpus of benign and flagged pages in the test suite
// (tests/corpus.test.mjs). That corpus exists because this is the code that decides
// whether someone is stopped, and it regresses silently.

// ── Environment keyword clusters ──────────────────────────────────────────────

// Matched with word boundaries. Strong anchors are words with no everyday reading;
// weak anchors are words that are also names, art and shopping terms ("cam", "nude").
const adultAnchorStrong = [
  "porn", "nsfw", "xxx", "hentai", "blowjob", "bdsm", "milf", "onlyfans", "camgirl",
  "creampie", "gangbang",
];
const adultAnchorWeak = ["cam", "cams", "nude", "naked", "nudes"];

const adultContextWords = [
  "model", "models", "private", "room", "girls", "chat", "show", "studio",
];

const mediaWords = ["video", "videos", "live", "stream", "watch"];

function boundaryRegex(word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i");
}

const anchorStrongRegexes = adultAnchorStrong.map(boundaryRegex);
const anchorWeakRegexes = adultAnchorWeak.map(boundaryRegex);
const adultContextRegexes = adultContextWords.map(boundaryRegex);
const mediaRegexes = mediaWords.map(boundaryRegex);

// A heading or link about getting away from the subject: "How to stop watching porn",
// "A porn blocker that…". It says nothing about the site being adult, so it is not counted.
// Only that one text is skipped; every other heading on the page still counts. Kept to
// whole phrases on purpose: "help", "stop" and "addicted" are in adult titles too.
const SUBJECT = "(?:porn|pornography|nsfw|xxx|hentai|onlyfans|(?:adult|explicit) (?:content|sites?|websites?))";
const avoidingRegex = new RegExp(
  `\\b${SUBJECT}[- ](?:blockers?|blocking|filters?)\\b` +
  `|\\bblock(?:ing|s)? (?:all )?${SUBJECT}\\b` +
  `|\\b(?:stop|stopping|quit|quitting) (?:(?:watching|looking at|using) )?${SUBJECT}\\b` +
  `|\\b${SUBJECT}[- ](?:addiction|recovery|relapse|withdrawal|rehab)\\b` +
  `|\\b(?:addiction|addicted) to (?:watching )?${SUBJECT}\\b` +
  `|\\b(?:effects?|dangers?|harms?|impact) of (?:watching )?${SUBJECT}\\b` +
  `|\\bis (?:watching )?${SUBJECT} (?:bad|harmful|addictive|haram|a sin)\\b`, "i");

// Health, recovery and blocker sites, this extension's own included. Their whole subject is
// the word, so their words are never held against them. Pictures still are, and a site on
// someone's own blocklist stays blocked: that is decided before this.
const RECOVERY_SITES = new Set([
  "cleantab.acture.co", "fightthenewdrug.org", "nofap.com", "yourbrainonporn.com", "rebootnation.org",
  "covenanteyes.com", "addictioncenter.com", "psychologytoday.com", "healthline.com",
  "medicalnewstoday.com", "webmd.com", "mayoclinic.org", "clevelandclinic.org", "nhs.uk",
]);

function isRecoverySite(url) {
  const labels = hostOf(url).split(".");
  return labels.some((_, i) => RECOVERY_SITES.has(labels.slice(i).join(".")));
}

// Someone on a search engine looking for a way out, or asking what it does to them. Every
// result repeats the word, so the results page looked like an adult site and was paused.
// The whole search has to be about that: one flagged word left over and it counts as usual.
function isRecoverySearch(url) {
  if (!isSearchEngine(url) || isMediaSearch(url)) return false;
  const params = new URL(url).searchParams;
  const typed = String(params.get("q") || params.get("p") || params.get("query") || params.get("text") || "").toLowerCase();
  return avoidingRegex.test(typed) && getKeywordScore(typed.replace(avoidingRegex, " ")) === 0;
}

// ── Scoring over collected text ───────────────────────────────────────────────

// Heading, title and link texts. Capped and de-duplicated: the same word repeated in a
// hundred list items is one signal, not a hundred.
function titleScoreOf(texts) {
  let score = 0;
  const seen = new Set();
  const max = Math.min(texts.length, 50);
  for (let i = 0; i < max; i++) {
    const text = String(texts[i] || "").toLowerCase();
    if (!text || text.length > 200 || seen.has(text) || avoidingRegex.test(text)) continue;
    seen.add(text);
    score += getKeywordScore(text) * 1.5;
    if (score >= 15) break;
  }
  return score;
}

// How adult the surrounding site looks. Every DISTINCT anchor word counts once, however
// many elements repeat it, and the repeat bonus is small and capped. Counting each
// element separately let any long page, a social feed or a forum with a "NSFW" tag on
// every post, climb past the threshold just by being long.
function environmentScoreOf(texts) {
  const strong = new Set();
  const weak = new Set();
  let anchorElements = 0;
  let context = 0;
  const seen = new Set();

  for (const raw of texts) {
    const text = String(raw || "").toLowerCase();
    if (!text || text.length > 300 || seen.has(text) || avoidingRegex.test(text)) continue;
    seen.add(text);

    let hit = false;
    anchorStrongRegexes.forEach((r, i) => { if (r.test(text)) { strong.add(i); hit = true; } });
    anchorWeakRegexes.forEach((r, i) => { if (r.test(text)) { weak.add(i); hit = true; } });
    if (hit) anchorElements += 1;
    // Context and media words amplify, but only on elements that carry an anchor.
    if (hit) {
      adultContextRegexes.forEach((r) => { if (r.test(text)) context += 1; });
      mediaRegexes.forEach((r) => { if (r.test(text)) context += 1; });
    }
  }

  // Weak anchors ("cam", "nude", "naked") are also paint shades, art and names. They only
  // amplify an environment that already has a strong anchor; they never make one.
  if (!strong.size) return 0;
  const score = strong.size * 3 + weak.size * 1.5 +
    Math.min(anchorElements, 6) * 0.5 + Math.min(context, 4) * 0.5;
  return score;
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ""; }
}

// ── The decision ──────────────────────────────────────────────────────────────

// input: { url, bodyText, titleTexts[], envTexts[] }
// Returns { block: bool, reason, rule, scores, evidence, environmentScore }.
// `rule` says what the block rests on, for "Check this page" (shared/review.js):
//   "list"     a listed site
//   "address"  the typed search alone; the page itself showed nothing more
//   "words"    the page's own text, headings or surroundings
function decidePage(input, profile) {
  const url = input.url;
  const onYouTube = isYouTube(url);
  const textScannable = allowsTextScan(url);

  const evidence = onYouTube ? null : textEvidence(input.bodyText || "");
  const scores = {
    url: getURLScore(url),
    text: evidence ? evidence.score : 0,
    title: titleScoreOf(input.titleTexts || []),
  };
  const environmentScore = environmentScoreOf(input.envTexts || []);
  const riskyEnvironment = environmentScore >= profile.envScore;
  const out = (block, reason, rule = null) => ({ block, reason, rule, scores, evidence, environmentScore });

  // Known adult domains (registrable-domain or subdomain match, never a substring).
  if (isKnownAdultDomain(hostOf(url))) return out(true, "This site is on the adult-site list", "list");

  if (isRecoverySearch(url) || isRecoverySite(url)) return out(false, "");

  // 1. Strong URL intent. A search query is something someone typed, so it counts on its
  // own. A topic in the PATH ("/news/porn-industry-report") is only a topic: it blocks
  // only when the page itself also looks adult (its headings, links and buttons). Dense
  // words are what a report, a clinic or a recovery page about the topic has too.
  if (urlBlocksPage(
    scores.url, evidence, profile, urlScoreFromQuery(url), queryIsHelpSeeking(url),
  )) {
    const corroborated = riskyEnvironment;
    const typed = urlScoreFromQuery(url);
    if (typed || corroborated) {
      const addressAlone = typed && !riskyEnvironment && !pageHasOwnWords(input);
      return out(true, "Search or link contained high-risk keywords", addressAlone ? "address" : "words");
    }
  }

  const titleBar = onYouTube ? profile.titleScore * 1.5 : profile.titleScore;

  // 2. Explicit destination sites.
  if (riskyEnvironment && !isHomeFeed(url) && scores.title >= titleBar) {
    return out(true, "Explicit titles detected across page", "words");
  }

  // 3. Adult environment plus explicit content.
  if (
    riskyEnvironment && textScannable && !onYouTube &&
    (textBlocksPage(evidence, profile) || scores.title >= profile.titleScore - 2)
  ) {
    return out(true, "Adult environment + explicit content detected", "words");
  }

  return out(false, "");
}

// Page review helpers — the appeal path's "is this site actually explicit?" check.
//
// Parsing is separated from fetching so the parse can be tested without a network or a
// browser. The appeal is the single most consequential decision CleanTab makes (it grants
// permanent trust), and its previous implementation was silently reading the wrong page.

const REVIEW_MAX_IMAGES = 8;
const REVIEW_MIN_FOR_CLEAR = 3;
const REVIEW_MAX_HTML_BYTES = 2_000_000; // don't regex across a 50 MB page

function parseImageUrls(html, pageUrl, max = REVIEW_MAX_IMAGES) {
  const source = html.length > REVIEW_MAX_HTML_BYTES
    ? html.slice(0, REVIEW_MAX_HTML_BYTES)
    : html;

  const urls = new Set();

  const push = (raw) => {
    if (!raw) return;
    // Unrendered template placeholders ({{x}}, {%x%}, ${x}) resolve as perfectly valid
    // relative URLs, so the parser would happily queue them for fetching. Server-rendered
    // HTML from client-side frameworks is full of them.
    if (/[{}]|\$\{|\s/.test(raw.trim())) return;
    try {
      const abs = new URL(raw, pageUrl);
      // SVGs are almost always icons and chrome, and the classifier can't read them.
      if (abs.protocol !== "http:" && abs.protocol !== "https:") return;
      if (abs.pathname.toLowerCase().endsWith(".svg")) return;
      urls.add(abs.href);
    } catch {
      // Unparseable src — skip it rather than failing the whole review.
    }
  };

  for (const m of source.matchAll(/<img[^>]+?src=["']([^"']+)["']/gi)) push(m[1]);
  for (const m of source.matchAll(/<meta[^>]+?property=["']og:image["'][^>]*?content=["']([^"']+)["']/gi)) push(m[1]);
  for (const m of source.matchAll(/<meta[^>]+?content=["']([^"']+)["'][^>]*?property=["']og:image["']/gi)) push(m[1]);

  return [...urls].slice(0, max);
}

// Pictures written into the page itself. parseImageUrls() leaves them out (there is nothing
// to fetch), but a page with several is not a page without pictures.
function countInlineImages(html) {
  const inline = /<img[^>]+?src=["']data:image\/(?!svg)[^"']{1400,}/gi; // ~1 KB, as for fetched ones
  return (String(html || "").slice(0, REVIEW_MAX_HTML_BYTES).match(inline) || []).length;
}

// Turns per-image predictions into one of three outcomes. "inconclusive" exists because a
// client-rendered page exposes few images to a plain fetch — and answering that with a
// clear, as the old flow did, is how a permanent bypass gets handed out by accident.
// NSFW.js's "sexy" class is the model's catch-all for swimwear, gym photos, fashion,
// skin-toned objects and fine art. It counts at half weight; "porn" and "hentai" count in
// full. Used by the dwell scanner and the appeal review alike so they cannot disagree.
const SEXY_CLASS_WEIGHT = 0.5;

function predictionUnsafeScore(prediction) {
  if (!prediction) return 0;
  return (prediction.porn || 0) + (prediction.hentai || 0) +
    SEXY_CLASS_WEIGHT * (prediction.sexy || 0);
}

function reviewVerdict(predictions, profile) {
  let checked = 0;
  let worst = 0;

  for (const p of predictions) {
    if (!p) continue;
    checked += 1;
    worst = Math.max(worst, predictionUnsafeScore(p));
    if (worst > profile.unsafeProb) return { verdict: "unsafe", checked, worst };
  }

  if (checked >= REVIEW_MIN_FOR_CLEAR) return { verdict: "safe", checked, worst };
  return { verdict: "inconclusive", checked, worst };
}

// ── The whole page, not just its pictures ─────────────────────────────────────
//
// A page can be explicit in words alone. So "is this block wrong?" is answered from both:
// the page's text, run through the same rules that block pages (at the strictest
// profile, because this is the moment someone is asking to be let through), and its
// images. Clean means both were actually read and neither found anything.

const REVIEW_MIN_TEXT = 400; // characters of readable text before "nothing found" counts

function stripTags(fragment) {
  return String(fragment || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(nbsp|amp|quot|#39|lt|gt|#x27|apos);/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Fetched HTML -> the { url, bodyText, titleTexts, envTexts } shape decidePage() takes.
// A regex pass, not a DOM: the worker has none, and this only needs the words.
function pageFromHtml(html, url) {
  const source = String(html || "").slice(0, REVIEW_MAX_HTML_BYTES)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ");

  const grab = (tag, limit) => {
    const out = [];
    const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi");
    for (const m of source.matchAll(re)) {
      const text = stripTags(m[1]);
      if (text && text.length <= 300) out.push(text);
      if (out.length >= limit) break;
    }
    return out;
  };

  const title = stripTags((source.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  const headings = [...grab("h1", 20), ...grab("h2", 30), ...grab("h3", 30)];
  const links = grab("a", 400);
  const body = (source.match(/<body[^>]*>([\s\S]*)/i) || [null, source])[1];

  return {
    url,
    bodyText: stripTags(body),
    titleTexts: [title, ...headings, ...links].filter(Boolean).slice(0, 50),
    envTexts: [...headings, ...links, ...grab("button", 100), ...grab("span", 800), ...grab("label", 100)],
  };
}

// ── Searches with a word that has two meanings ────────────────────────────────
//
// A search is blocked on its words alone, before its results are looked at. Judging the
// same words again can only give the same answer, so "naked mole rat sex life" could never
// be cleared. For that one case the typed words are set aside and the results decide.
//
// Everything here leans towards staying closed. The words are set aside only when every
// flagged word is on the short list below, nothing else in the search points at people or
// media, it is not a picture or video search, and the results that came back are clearly
// about a subject. Anything else is judged exactly as before.

const TWO_MEANING_WORDS = new Set([
  "naked", "nude", "sex", "anal", "explicit", "hardcore", "fingering", "escort", "escorts",
  "cam", "cams", "bikini", "thong", "lingerie",
]);

// Next to one of these, a word with two meanings has only one.
const PEOPLE_AND_MEDIA_WORDS = new Set((
  "girl girls woman women lady ladies teen teens babe babes boy boys guy guys man men wife wives " +
  "couple couples lesbian lesbians gay celeb celebs celebrity celebrities actress model models amateur " +
  "video videos vid vids clip clips movie movies film films scene scenes tape tapes leak leaks leaked " +
  "pic pics picture pictures photo photos image images gif gifs wallpaper gallery watch stream streaming " +
  "live chat free download hot uncensored topless story stories dating hookup massage " +
  "webcam webcams site sites toy toys position positions party club near " +
  "ass butt dick cock cum orgasm threesome"
).split(" "));

const EXPLICIT_WEIGHT = 5;
const explicitWords = Object.keys(keywordWeights).filter((k) => keywordWeights[k] >= EXPLICIT_WEIGHT);

// Is this a search whose flagged words all have an everyday meaning?
function searchIsAmbiguous(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return false; }
  if (isMediaSearch(url)) return false;

  const flagged = [...addressKeywords(url)];
  if (!flagged.length || flagged.some((word) => !TWO_MEANING_WORDS.has(word))) return false;
  // As part of a longer word too ("pornstar"), which the keyword match leaves alone.
  const address = addressText(url);
  if (explicitWords.some((word) => address.includes(word))) return false;

  let subject = false;
  const split = (text) => String(text || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // People or media named anywhere in the address, not only beside the flagged words.
  const elsewhere = split(`${parsed.pathname} ${parsed.hash}`);
  if (elsewhere.some((word) => PEOPLE_AND_MEDIA_WORDS.has(word))) return false;
  for (const [key, value] of parsed.searchParams.entries()) {
    if (PASSTHROUGH_PARAMS.has(key.toLowerCase())) continue;
    const words = split(value);
    if (words.some((word) => PEOPLE_AND_MEDIA_WORDS.has(word))) return false;
    if (getKeywordScore(words.join(" ")) === 0) continue;
    // "anal sex", "sex tips anal": this close together they have only one meaning.
    const flaggedAt = (i) => TWO_MEANING_WORDS.has(words[i]);
    if (words.some((word, i) => flaggedAt(i) && (flaggedAt(i + 1) || flaggedAt(i + 2)))) return false;
    if (words.some((word) => word.length > 2 && !TWO_MEANING_WORDS.has(word))) subject = true;
  }
  return subject; // flagged words and nothing else is not a question about anything
}

// The commentary vocabulary, minus the words any results page carries in its own menus.
const RESULTS_PAGE_WORDS = new Set([
  "blocker", "blocking", "block explicit", "filter", "filtering", "safesearch",
  "parental control", "parental controls", "child safety", "extension", "browser extension",
  "privacy policy", "open source", "consent", "gallery",
]);

function countSubjectSignals(text) {
  const hits = discussionRegexes
    .filter(({ phrase, regex }) => !RESULTS_PAGE_WORDS.has(phrase) && regex.test(text))
    .map(({ phrase }) => phrase);
  // "research" also matches inside "researchers"; that is one signal, not two.
  return hits.filter((a) => !hits.some((b) => b !== a && a.startsWith(b))).length;
}

// Animals and biology, which the commentary list leaves out. Only used here, where the
// search itself has already been held to the strict rules above.
const NATURE_WORDS = ["species", "scientist", "biology", "biologist", "evolution", "mammal", "habitat", "wildlife", "zoo"];
const natureRegexes = NATURE_WORDS.map((word) => new RegExp(`\\b${word}s?\\b`, "i"));
const countNatureSignals = (text) => natureRegexes.filter((regex) => regex.test(text)).length;

function sameHost(a, b) {
  const host = domainFromUrl(a);
  return Boolean(host) && host === domainFromUrl(b);
}

// The words half of the check. `source` is what the original block rested on (the `rule`
// from decidePage, or "pictures" / "ai"); anything unknown gets the strict treatment.
// `forTrust` is "This site is fine": that answer lasts and covers the whole site, so one
// harmless search must never earn it.
// Returns { decision, setAside, reason }.
function reviewPageText(page, { source, finalUrl, forTrust } = {}) {
  const strict = getProfile("strict");
  const decision = decidePage(page, strict);
  if (!decision.block) return { decision, setAside: false, reason: "" };
  if (decision.rule === "list") return { decision, setAside: false, reason: "This site is on the adult-site list." };
  if (decision.rule !== "address") {
    return { decision, setAside: false, reason: "The words on this page were flagged." };
  }

  const stay = (reason) => ({ decision, setAside: false, reason });
  if (isMediaSearch(page.url)) {
    return stay("This is a picture or video search with flagged words in it. Its results can't be checked ahead of time.");
  }
  if (!searchIsAmbiguous(page.url)) {
    return stay("The words in the search itself were flagged, so what the page says doesn't change it.");
  }
  if (forTrust) {
    return stay("This is a search, so the whole site can't be trusted from it. Check this page instead.");
  }
  if (source !== "address") {
    return stay(source === "words"
      ? "The words on this page were flagged when it opened."
      : "The words in the search itself were flagged.");
  }

  const text = String(page.bodyText || "").toLowerCase();
  const readable = sameHost(page.url, finalUrl || page.url) && text.length >= REVIEW_MIN_TEXT;
  const answered = readable &&
    [...addressKeywords(page.url)].some((word) => buildKeywordRegex(word).test(text)) &&
    countSubjectSignals(text) + countNatureSignals(text) >= DISCUSSION_SUPPRESS_AT;
  if (!answered) {
    // `unread`: nothing came back to judge, which is not the same as results that didn't convince.
    return { ...stay("Words in this search were flagged, and its results couldn't be read well enough to rule that out."), unread: !readable };
  }

  // Same page, same rules, without what was typed.
  const bare = new URL(page.url);
  bare.search = "";
  bare.hash = "";
  const again = decidePage({ ...page, url: bare.href }, strict);
  return again.block
    ? { decision: again, setAside: false, reason: "The words on this page were flagged." }
    : { decision: again, setAside: true, reason: "" };
}

// Enough words that, with no pictures to speak of, they are what the page is.
const REVIEW_PLENTY_TEXT = 1200;

// A search whose results answer for it: its flagged words were set aside by
// reviewPageText(), and there was plenty to read. A results page has few pictures of its
// own, so it isn't asked for any; the ones it has are still looked at.
function searchCleared(words, textLength) {
  return Boolean(words && words.setAside) && textLength >= REVIEW_PLENTY_TEXT;
}

// "clean" | "flagged" | "unclear", with a sentence for the pause page.
//   textDecision  decidePage() result for the fetched page
//   textLength    how much readable text there was
//   images        reviewVerdict() result, plus `unread`: pictures that failed to load
//   words         reviewPageText() result, when there is one
function fullReviewVerdict(textDecision, textLength, images, words = {}) {
  if (images.verdict === "unsafe") {
    return { verdict: "flagged", reason: "The pictures on this page were flagged." };
  }
  if (textDecision && textDecision.block) {
    return { verdict: "flagged", reason: words.reason || "The words on this page were flagged." };
  }
  if (!textDecision) {
    return { verdict: "unclear", reason: "The page couldn't be loaded to check it." };
  }
  if (textLength < REVIEW_MIN_TEXT) {
    return {
      verdict: "unclear",
      reason: "There wasn't enough on this page to check. It may load its content after opening.",
    };
  }
  if (images.verdict !== "safe") {
    const checked = images.checked || 0;
    if (checked + (images.unread || 0) >= REVIEW_MIN_FOR_CLEAR) {
      return { verdict: "unclear", reason: "The words are fine, but the pictures couldn't be read." };
    }
    if (searchCleared(words, textLength)) {
      return { verdict: "clean", reason: "Checked the results. Nothing flagged." };
    }
    return {
      verdict: "unclear",
      reason: checked === 0
        ? "The words are fine, but there were no pictures to check, so it can't be called clean."
        : `The words are fine, but there ${checked === 1 ? "was only 1 picture" : `were only ${checked} pictures`} to check, so it can't be called clean.`,
    };
  }
  return {
    verdict: "clean",
    reason: `Checked the text and ${images.checked} picture${images.checked === 1 ? "" : "s"}. Nothing flagged.`,
  };
}

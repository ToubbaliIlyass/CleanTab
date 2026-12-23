<p align="center">
  <img src="Assets/icon128.png" alt="CleanTab" width="96"/>
</p>

<h1 align="center">CleanTab</h1>
<p align="center"><i>A CleanTab for a ClearMind.</i></p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/blbmippmilpnclaepcafjpamlnkimdmo"><b>Add to Chrome</b></a> ·
  <a href="https://cleantab.acture.co">Website</a> ·
  <a href="https://cleantab.acture.co/privacy">Privacy</a> ·
  <a href="https://github.com/ToubbaliIlyass/CleanTab/releases/latest">Latest release</a>
</p>

**CleanTab** is a free, open-source NSFW blocker and focus mode for Chrome. When a page looks explicit, it pauses the tab and asks one question: *what is going on right now?* It is hard to turn off, and kind when it catches you.

Everything runs on your device. There is no account, no CleanTab server and no analytics.

<p align="center">
  <img src="store/screenshot-1-pause.png" alt="The CleanTab pause screen" width="720"/>
</p>

---

## 🌿 Why I built it

I struggled with this for years. Every tool that could have helped was paid, and back then I couldn't afford one, so I kept spiraling. So I built the tool I needed, and its core features will always be free.

To break a habit you need friction between you and it, but if adding that friction is itself hard, it works against you. CleanTab makes the friction easy to set up and hard to take down.

---

## ✨ Features

### How it blocks
- **Known adult sites**, from a built-in list, plus your own blocklist.
- **The words on the page:** the address, title, links and visible text, matched as whole words, so "Essex" doesn't trigger anything.
- **The pictures you stop on.** A picture is checked only after you stay on it for about two seconds, by a model that ships inside the extension. Pictures you scroll past are never looked at, and one picture alone never blocks a page.
- **Three sensitivity levels:** Strict, Balanced (the default) and Lenient.
- **Optional on-device AI.** Chrome's built-in Gemini Nano gives a second opinion on pages the rules are unsure about. It can never clear a page the rules blocked on strong evidence.

### A pause, not a wall
- The pause screen asks what you're feeling, then shows the plan you wrote for that feeling. A short breathing exercise is one tap away.
- Blocked by mistake? **Check this page** reads it again, and a clean page opens straight away.
- A page that still reads as explicit can be opened anyway after a wait that doubles each time, up to three times per site per day. That day counts as a slip. Sites on the built-in list or your own blocklist never open this way.

### Focus mode
- Start 25, 50 or 90 minutes, or set the hours once and let it start by itself.
- Streaming (Netflix, Twitch, Prime Video…) and endless feeds (TikTok, Instagram, X, Reddit, Shorts…) close until the timer ends. Everything else stays open.
- It doesn't rely on a list alone. A site nobody listed still closes when it plays a film, a show or live TV, when you flick through short videos one after another, or when a page of posts keeps loading more as you scroll.
- A normal YouTube video stays open, so tutorials and music keep working.
- Need a site for work? Open it for five minutes, up to three times a day. Focus never counts against your protected days.

### A ring, not a streak
- The ring counts **protected days out of the last 14**. A slip lowers it by one, then it recovers. Nothing resets to zero.
- Every week you get one page: your week day by day, how often you walked away, your hardest hour and what you were feeling. It's built on your device and goes nowhere.

### Hard to turn off
- **Lock hours:** pick the hours when the off switch doesn't exist.
- **Accountability partner:** someone else keeps a passphrase. Only a one-way hash is stored, on your device.
- **A typed phrase and a cooldown** that starts at one hour and doubles on repeat use.
- Making CleanTab stricter is instant. Making it looser always takes a wait, a phrase or another person.
- On devices you own or manage, Chrome's policy settings can also prevent removal: [deployment guide](https://cleantab.acture.co/deploy).

---

## 🔒 Private by design

- Nothing CleanTab reads leaves your device. The NSFW.js model, fonts and everything else ship inside the extension.
- It makes two kinds of request, both to the site you are already on: re-downloading a picture you stopped on so the bundled model can check it, and re-fetching a blocked page when you press **Check this page**.
- Your counts, reflections and settings are stored in Chrome on your device. Export them at any time, or erase your history from the popup after a short wait (your locks apply). Removing CleanTab deletes everything it stored.
- Every permission is explained on the [privacy page](https://cleantab.acture.co/privacy).

## ⚖️ Honest limits

- It will miss some explicit pages and flag some harmless ones. It's a tool, not a guarantee and not a treatment.
- Word detection is English only. The picture model is less reliable on swimwear, lingerie and art.
- It covers Chrome on a computer. It works in Incognito only if you allow it on the extensions page (setup walks you through it).
- Any browser extension can be got round with enough effort. For fuller coverage, add DNS filtering on your network: [how](https://cleantab.acture.co/block-adult-content-in-chrome).

---

## 🚀 Install

**From the Chrome Web Store (recommended):** [Add CleanTab to Chrome](https://chromewebstore.google.com/detail/blbmippmilpnclaepcafjpamlnkimdmo). It updates by itself.

**From a release zip** (for testing): download `cleantab-x.y.z.zip` from the [latest release](https://github.com/ToubbaliIlyass/CleanTab/releases/latest), unzip it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the folder. A copy installed this way doesn't update itself, and its settings are separate from the store version.

---

## 🛠 Development

No build step: plain JavaScript, HTML and CSS on Manifest V3.

```sh
node tests/run.mjs      # unit and structural tests, zero dependencies
sh tools/package.sh     # builds dist/cleantab-<version>.zip for the store
```

To try your changes, load the folder itself with **Load unpacked**.

| Path | What it is |
|---|---|
| `background.js` | Service worker: verdicts, focus sessions, protected days, alarms |
| `content.js` | Reads each page and reports what it finds |
| `shared/` | Detection, scoring, storage and lock logic shared by every page |
| `offscreen/` | Runs the bundled NSFW.js / TensorFlow.js model |
| `popup/`, `redirect/`, `onboarding/` | The popup, the pause screen and setup |
| `managed_schema.json` | Chrome policy settings for managed devices |

Bug reports and false positives are very welcome: [open an issue](https://github.com/ToubbaliIlyass/CleanTab/issues).

---

## 💬 Future plans

- [ ] SafeSearch enforcement on Google, Bing and YouTube, with YouTube Restricted Mode as an option
- [ ] Microsoft Edge Add-ons store
- [ ] A code your accountability partner can give you from their phone (no server)
- [ ] Word detection beyond English
- [ ] Firefox, later

There are no analytics and none are planned.

---

## 💖 Support the project

CleanTab's core features will always be free. If it helps you, you can support it:

☕ [**Buy Me a Coffee**](https://Ko-fi.com/ilyasstoubbali) · 💸 [**PayPal.me/ilyasstoubbali**](https://paypal.me/ilyasstoubbali)

---

## 📜 License

MIT License © 2025 [**Ilyass Toubbali**](https://github.com/ToubbaliIlyass). Feel free to use, modify and share with credit.

## 🌐 Links

- 🌍 [**cleantab.acture.co**](https://cleantab.acture.co), with [guides](https://cleantab.acture.co/guides)
- 📬 **Contact:** toubbaliilyasse@gmail.com
- 📸 [**Instagram: @ilyasstoubbali**](https://instagram.com/ilyasstoubbali)

---

> "Clean your tabs, clear your mind. Every click can be a choice toward focus." 🌿

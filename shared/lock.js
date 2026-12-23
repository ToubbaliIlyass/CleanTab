// Lock strength — everything that governs how hard CleanTab is to switch off.
//
// The design rule: every way of getting less protection costs something (see
// shared/friction.js). This file holds the pieces that cost is built from: the partner's
// passphrase, the escalating cooldown and the locked hours. A wrong block is never a dead
// end, because a page can always be re-checked and a clean one opens; but opening a page
// that did not check out clean goes through the same lock as everything else.
//
// Nothing in this file is security. A determined user with devtools open defeats any
// client-side lock, and the only true uninstall protection is an OS-level admin policy
// (ExtensionInstallForcelist). This is friction aimed at impulse, plus an honest
// mechanism for handing the key to someone else.

// ── Partner-held passphrase ───────────────────────────────────────────────────
//
// A second person sets a phrase at setup and keeps it. CleanTab stores only a SHA-256
// hash, locally. No server, no email, no stored contact details — the social cost is
// what makes this work, and it does not require a backend to produce it.

const PARTNER_MIN_LENGTH = 8;

// Typed recall by a human, not a credential: case and spacing should not decide it.
function normalizePassphrase(text) {
  return String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
}

async function hashPassphrase(text) {
  const normalized = normalizePassphrase(text);
  if (!normalized) return null;
  const bytes = new TextEncoder().encode(`cleantab:v1:${normalized}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function isValidPartnerPassphrase(text) {
  return normalizePassphrase(text).length >= PARTNER_MIN_LENGTH;
}

async function partnerPassphraseMatches(text, storedHash) {
  if (!storedHash) return false;
  const candidate = await hashPassphrase(text);
  return Boolean(candidate) && candidate === storedHash;
}

// ── Escalating cooldown ───────────────────────────────────────────────────────
//
// A flat one-hour wait treats the first disable of the month and the fourth of the day
// identically. Repeat impulse is the actual failure mode, so each disable inside the
// window doubles the next wait.

const COOLDOWN_BASE_MS = 60 * 60 * 1000;      // 1 hour
const COOLDOWN_MAX_MS = 24 * 60 * 60 * 1000;  // 24 hours
const ESCALATION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function recentDisableCount(disableEvents, now = Date.now()) {
  const cutoff = now - ESCALATION_WINDOW_MS;
  return (disableEvents || []).filter((ts) => typeof ts === "number" && ts > cutoff).length;
}

function computeCooldownMs(disableEvents, now = Date.now()) {
  const recent = recentDisableCount(disableEvents, now);
  return Math.min(COOLDOWN_BASE_MS * Math.pow(2, recent), COOLDOWN_MAX_MS);
}

// Kept trimmed to the escalation window so the list cannot grow without bound.
function recordDisableEvent(disableEvents, now = Date.now()) {
  const cutoff = now - ESCALATION_WINDOW_MS;
  return [...(disableEvents || []).filter((ts) => typeof ts === "number" && ts > cutoff), now];
}

function describeCooldown(ms) {
  const hours = ms / (60 * 60 * 1000);
  if (hours < 1) return `${Math.round(ms / 60000)}-minute`;
  if (Number.isInteger(hours)) return `${hours}-hour`;
  return `${hours.toFixed(1)}-hour`;
}

// A finished cooldown is permission to switch off now, not a voucher to keep. Unused for
// this long, it is gone and the next attempt starts again.
const COOLDOWN_UNUSED_MS = 60 * 60 * 1000;

// Where a switch-off stands: "none" | "running" | "ready" | "stale".
//   cooldownUntil    when the wait ends
//   cooldownPartner  the partner hash that approved it, if there was one
// A partner lock that was set or changed since makes the wait stale: that person has not
// agreed to anything.
function cooldownState({ cooldownUntil, cooldownPartner, partnerLockHash }, now = Date.now()) {
  if (!cooldownUntil) return "none";
  if (partnerLockHash && cooldownPartner !== partnerLockHash) return "stale";
  if (cooldownUntil > now) return "running";
  return now - cooldownUntil < COOLDOWN_UNUSED_MS ? "ready" : "stale";
}

// ── Lock window ───────────────────────────────────────────────────────────────
//
// The off switch simply does not exist during hours the user nominated in advance —
// late night, typically. Choosing this while calm is the point; it is a Ulysses
// contract, not a restriction imposed from outside.

function isWithinLockWindow(lockWindow, now = Date.now()) {
  if (!lockWindow?.enabled) return false;
  const start = Number(lockWindow.startHour);
  const end = Number(lockWindow.endHour);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) return false;

  const hour = new Date(now).getHours();
  // A window like 22 → 6 wraps past midnight, so the comparison has to invert.
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

// How long something that loosens protection may last: `ms`, cut short where the locked
// hours begin. Otherwise half an hour off taken just before them would run on into them.
function untilLockWindow(lockWindow, ms, now = Date.now()) {
  const startHour = Number(lockWindow?.startHour);
  if (!lockWindow?.enabled || !Number.isFinite(startHour) || startHour === Number(lockWindow.endHour)) return now + ms;
  const start = new Date(now);
  start.setHours(startHour, 0, 0, 0);
  if (start.getTime() <= now) start.setDate(start.getDate() + 1);
  return Math.min(now + ms, start.getTime());
}

function formatHour(hour) {
  const h = ((Number(hour) % 24) + 24) % 24;
  const suffix = h < 12 ? "am" : "pm";
  const display = h % 12 === 0 ? 12 : h % 12;
  return `${display}${suffix}`;
}

function describeLockWindow(lockWindow) {
  if (!lockWindow?.enabled) return "";
  return `${formatHour(lockWindow.startHour)}–${formatHour(lockWindow.endHour)}`;
}

// Lasting trust in a site loosens protection long after the moment it was given, so it
// follows the off switch, plus the administrator's lock on the trust list. `needsPartner`
// means: ask for their passphrase, or refuse.
function trustPermission(settings, managed, now = Date.now()) {
  if (isSettingManaged(managed, "allowTrustSites") && managed.allowTrustSites === false) {
    return { allowed: false, reason: "Your administrator has locked the trusted sites list." };
  }
  const off = disablePermission(settings, managed, now);
  if (off.reason === "window") {
    return { allowed: false, reason: "Trusting a site waits until your locked hours end." };
  }
  if (!off.allowed) return { allowed: false, reason: off.detail };
  return { allowed: true, needsPartner: off.reason === "partner" };
}

// ── Managed settings (chrome.storage.managed) ─────────────────────────────────
//
// An administrator's values are authoritative and read-only. Presenting a control that
// silently refuses to change is worse than presenting a locked one, so the UI asks
// isSettingManaged() and says who set it.

const MANAGEABLE_KEYS = [
  "sensitivity",
  "enableDwellDetection",
  "allowDisable",
  "allowAppeals",
  "allowTrustSites",
  "lockedTrustedSites",
];

function isSettingManaged(managed, key) {
  return Boolean(managed) && Object.prototype.hasOwnProperty.call(managed, key);
}

// Managed values win over local ones. Anything the administrator left unset stays the
// user's own choice, which is what makes one build serve both install paths.
function effectiveSettings(local, managed) {
  const merged = { ...(local || {}) };
  for (const key of MANAGEABLE_KEYS) {
    if (isSettingManaged(managed, key)) merged[key] = managed[key];
  }
  return merged;
}

// One place to ask "may the user turn this off right now, and if not, why not".
function disablePermission(settings, managed, now = Date.now()) {
  if (isSettingManaged(managed, "allowDisable") && managed.allowDisable === false) {
    return { allowed: false, reason: "managed", detail: "Your administrator has locked this setting." };
  }
  if (isWithinLockWindow(settings?.lockWindow, now)) {
    return {
      allowed: false,
      reason: "window",
      detail: `You set a lock window for ${describeLockWindow(settings.lockWindow)}. The off switch is unavailable until it ends.`,
    };
  }
  if (settings?.partnerLockHash) {
    return {
      allowed: true,
      reason: "partner",
      detail: settings.partnerLockLabel
        ? `${settings.partnerLockLabel} holds the passphrase.`
        : "Your accountability partner holds the passphrase.",
    };
  }
  return { allowed: true, reason: "self" };
}

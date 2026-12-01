// Settings live in chrome.storage.sync; run statistics in chrome.storage.local.

export const DEFAULTS = Object.freeze({
  autoEnabled: false,
  autoIntervalMinutes: 15,
  // Only auto-discard tabs not viewed for at least this many minutes (0 = any).
  autoMinIdleMinutes: 0,
  // "all" = every window, "current" = last focused window only.
  autoScope: "all",
  skipPinned: true,
  skipAudible: true,
  excludedSites: [],
});

export const INTERVAL_MIN = 1;
export const INTERVAL_MAX = 1440;

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

export async function saveSettings(patch) {
  await chrome.storage.sync.set(patch);
}

export async function getStats() {
  const { stats } = await chrome.storage.local.get({
    stats: { lastRunAt: null, lastRunCount: 0, totalDiscarded: 0 },
  });
  return stats;
}

export async function recordRun(count, { auto }) {
  const stats = await getStats();
  stats.totalDiscarded += count;
  if (auto) {
    stats.lastRunAt = Date.now();
    stats.lastRunCount = count;
  }
  await chrome.storage.local.set({ stats });
}

export function clampInterval(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULTS.autoIntervalMinutes;
  return Math.min(INTERVAL_MAX, Math.max(INTERVAL_MIN, n));
}

// Accepts "https://www.example.com/path", "example.com", "*.example.com".
// Returns a bare lowercase hostname, or "" if the input is not usable.
export function normalizeSite(input) {
  let s = String(input || "").trim().toLowerCase();
  if (!s) return "";
  s = s.replace(/^\*\./, "");
  try {
    const url = new URL(s.includes("://") ? s : `http://${s}`);
    s = url.hostname;
  } catch {
    return "";
  }
  s = s.replace(/^www\./, "");
  const valid = /^[a-z0-9.-]+$/.test(s) && (s.includes(".") || s === "localhost");
  return valid ? s : "";
}

export function hostnameOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

// A site entry matches its own host and any subdomain.
export function isExcluded(url, excludedSites) {
  const host = hostnameOf(url);
  if (!host) return false;
  return excludedSites.some((site) => host === site || host.endsWith(`.${site}`));
}

// Protected-site entries that cover this URL (exact host or a parent domain).
export function protectingSites(url, excludedSites) {
  const host = hostnameOf(url);
  if (!host) return [];
  return excludedSites.filter((site) => host === site || host.endsWith(`.${site}`));
}

// Protect the URL's site, or remove every entry that currently protects it.
export async function toggleSiteProtection(url) {
  const { excludedSites } = await getSettings();
  const covering = protectingSites(url, excludedSites);
  if (covering.length) {
    await saveSettings({ excludedSites: excludedSites.filter((s) => !covering.includes(s)) });
    return { protected: false, sites: covering };
  }
  const site = normalizeSite(hostnameOf(url));
  if (!site) throw new Error("This page has no site to protect.");
  await saveSettings({ excludedSites: [...excludedSites, site].sort() });
  return { protected: true, sites: [site] };
}

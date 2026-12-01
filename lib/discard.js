import { getSettings, isExcluded, recordRun } from "./settings.js";

// Chrome cannot discard the active tab of a window, so "discard current"
// first switches to the most recently used other tab, then discards.

const SKIP_REASONS = ["active", "pinned", "audible", "excluded", "idle", "unsupported", "failed"];

function emptyResult() {
  const skipped = Object.fromEntries(SKIP_REASONS.map((r) => [r, 0]));
  return { discarded: 0, skipped, error: null };
}

function isDiscardableUrl(url) {
  return /^(https?|file|ftp):/i.test(url || "");
}

async function discardOne(tab) {
  try {
    return Boolean(await chrome.tabs.discard(tab.id));
  } catch {
    return false;
  }
}

// Discard tabs concurrently; returns how many succeeded.
async function discardMany(tabs) {
  const results = await Promise.all(tabs.map(discardOne));
  return results.filter(Boolean).length;
}

// Apply protection rules (used by bulk and automatic discards, not by
// explicit per-tab choices). Returns a skip reason or null.
function ruleSkipReason(tab, settings, { minIdleMs = 0, now = Date.now() } = {}) {
  if (tab.active) return "active";
  if (!isDiscardableUrl(tab.url)) return "unsupported";
  if (settings.skipPinned && tab.pinned) return "pinned";
  if (settings.skipAudible && tab.audible) return "audible";
  if (isExcluded(tab.url, settings.excludedSites)) return "excluded";
  if (minIdleMs > 0 && tab.lastAccessed && now - tab.lastAccessed < minIdleMs) return "idle";
  return null;
}

async function discardWithRules(tabs, settings, opts) {
  const result = emptyResult();
  const candidates = [];
  for (const tab of tabs) {
    // The visible tab of each window is kept by design, not "skipped".
    if (tab.discarded || tab.active) continue;
    const reason = ruleSkipReason(tab, settings, opts);
    if (reason) result.skipped[reason]++;
    else candidates.push(tab);
  }
  result.discarded = await discardMany(candidates);
  result.skipped.failed += candidates.length - result.discarded;
  return result;
}

async function focusedWindowId() {
  const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
  return win?.id;
}

export async function discardCurrent({ windowId } = {}) {
  const result = emptyResult();
  windowId ??= await focusedWindowId();
  const tabs = await chrome.tabs.query({ windowId });
  const current = tabs.find((t) => t.active);
  if (!current) {
    result.error = "No active tab found.";
    return result;
  }
  if (!isDiscardableUrl(current.url)) {
    result.error = "This page cannot be discarded.";
    return result;
  }
  const fallback = tabs
    .filter((t) => !t.active)
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  if (!fallback) {
    result.error = "This is the only tab in the window.";
    return result;
  }
  await chrome.tabs.update(fallback.id, { active: true });
  if (await discardOne(current)) result.discarded = 1;
  else result.skipped.failed = 1;
  await recordRun(result.discarded, { auto: false });
  return result;
}

export async function discardOthers({ allWindows = false, windowId } = {}) {
  const settings = await getSettings();
  const query = allWindows ? {} : { windowId: windowId ?? (await focusedWindowId()) };
  const tabs = await chrome.tabs.query(query);
  const result = await discardWithRules(tabs, settings);
  await recordRun(result.discarded, { auto: false });
  return result;
}

// Explicit selection: the user chose these tabs, so pinned / audible /
// excluded rules do not apply. Active tabs are handled specially.
export async function discardSelected(tabIds, { windowId } = {}) {
  const result = emptyResult();
  const tabs = (await Promise.all(tabIds.map((id) => chrome.tabs.get(id).catch(() => null)))).filter(Boolean);
  const focusedId = windowId ?? (await focusedWindowId());
  let currentSelected = false;
  const candidates = [];

  for (const tab of tabs) {
    if (tab.discarded) continue;
    if (tab.active) {
      if (tab.windowId === focusedId) currentSelected = true;
      else result.skipped.active++;
    } else if (!isDiscardableUrl(tab.url)) {
      result.skipped.unsupported++;
    } else {
      candidates.push(tab);
    }
  }
  result.discarded = await discardMany(candidates);
  result.skipped.failed += candidates.length - result.discarded;
  await recordRun(result.discarded, { auto: false });

  // Do the current tab last: switching tabs may close the popup.
  if (currentSelected) {
    const r = await discardCurrent({ windowId: focusedId });
    result.discarded += r.discarded;
    result.skipped.failed += r.skipped.failed;
    if (r.error) result.error = r.error;
  }
  return result;
}

export async function runAutoDiscard() {
  const settings = await getSettings();
  if (!settings.autoEnabled) return emptyResult();
  const query = settings.autoScope === "current" ? { windowId: await focusedWindowId() } : {};
  const tabs = await chrome.tabs.query(query);
  const result = await discardWithRules(tabs, settings, {
    minIdleMs: settings.autoMinIdleMinutes * 60_000,
  });
  await recordRun(result.discarded, { auto: true });
  return result;
}

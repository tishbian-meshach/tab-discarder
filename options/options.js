import { hydrateIcons, icon } from "../lib/icons.js";
import { getSettings, getStats, saveSettings, clampInterval, normalizeSite } from "../lib/settings.js";
import { describeResult, relativeTime, toast, send, debounce, plural } from "../lib/ui.js";

const $ = (id) => document.getElementById(id);
let settings;

const COMMAND_LABELS = {
  "discard-current": "Discard the current tab",
  "discard-others": "Discard all other tabs in this window",
};

function clampIdle(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(1440, Math.max(0, n)) : 0;
}

async function save(patch) {
  await saveSettings(patch);
  toast("Settings saved");
}

/* ---------- Render ---------- */

function renderForm() {
  $("auto-enabled").checked = settings.autoEnabled;
  if (document.activeElement !== $("auto-interval")) $("auto-interval").value = settings.autoIntervalMinutes;
  if (document.activeElement !== $("auto-idle")) $("auto-idle").value = settings.autoMinIdleMinutes;
  for (const r of document.querySelectorAll('input[name="auto-scope"]')) r.checked = r.value === settings.autoScope;
  $("skip-pinned").checked = settings.skipPinned;
  $("skip-audible").checked = settings.skipAudible;
  $("run-now").disabled = !settings.autoEnabled;
  renderSites();
}

function renderSites() {
  const list = $("site-list");
  list.replaceChildren(
    ...settings.excludedSites.map((site) => {
      const li = document.createElement("li");
      const fav = document.createElement("img");
      fav.className = "favicon";
      fav.alt = "";
      const favUrl = new URL(chrome.runtime.getURL("/_favicon/"));
      favUrl.searchParams.set("pageUrl", `https://${site}`);
      favUrl.searchParams.set("size", "32");
      fav.src = favUrl.toString();

      const name = document.createElement("span");
      name.className = "site-name";
      name.textContent = site;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "icon-btn sm";
      remove.title = "Remove";
      remove.setAttribute("aria-label", `Remove ${site}`);
      remove.innerHTML = icon("trash-2", 14);
      remove.addEventListener("click", () => {
        save({ excludedSites: settings.excludedSites.filter((s) => s !== site) });
        $("site-input").focus();
      });

      li.append(fav, name, remove);
      return li;
    })
  );
  $("sites-empty").hidden = settings.excludedSites.length > 0;
}

async function renderStatus() {
  const [alarm, stats, discarded] = await Promise.all([
    chrome.alarms.get("auto-discard"),
    getStats(),
    chrome.tabs.query({ discarded: true }),
  ]);
  const status = $("auto-status");
  if (!settings.autoEnabled) status.textContent = "Off";
  else status.textContent = alarm ? `On. Next run ${relativeTime(alarm.scheduledTime)}.` : "On. Scheduling...";

  $("stat-total").textContent = stats.totalDiscarded.toLocaleString();
  $("stat-now").textContent = discarded.length.toLocaleString();
  $("stat-last").textContent = stats.lastRunAt
    ? `${relativeTime(stats.lastRunAt)}, ${plural(stats.lastRunCount, "tab")}`
    : "Never";
}

async function renderShortcuts() {
  const commands = (await chrome.commands.getAll()).filter((c) => COMMAND_LABELS[c.name]);
  $("shortcut-list").replaceChildren(
    ...commands.map((c) => {
      const li = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = COMMAND_LABELS[c.name];
      const key = document.createElement(c.shortcut ? "kbd" : "span");
      key.textContent = c.shortcut || "Not set";
      if (!c.shortcut) key.className = "unset";
      li.append(label, key);
      return li;
    })
  );
}

/* ---------- Events ---------- */

function setSiteError(message) {
  $("site-error").textContent = message;
  $("site-error").hidden = !message;
  $("site-input").setAttribute("aria-invalid", String(Boolean(message)));
}

function bindEvents() {
  $("auto-enabled").addEventListener("change", (e) => save({ autoEnabled: e.target.checked }));

  const saveInterval = debounce((v) => save({ autoIntervalMinutes: clampInterval(v) }), 600);
  $("auto-interval").addEventListener("input", (e) => e.target.value !== "" && saveInterval(e.target.value));
  $("auto-interval").addEventListener("change", (e) => (e.target.value = clampInterval(e.target.value)));

  const saveIdle = debounce((v) => save({ autoMinIdleMinutes: clampIdle(v) }), 600);
  $("auto-idle").addEventListener("input", (e) => e.target.value !== "" && saveIdle(e.target.value));
  $("auto-idle").addEventListener("change", (e) => (e.target.value = clampIdle(e.target.value)));

  for (const r of document.querySelectorAll('input[name="auto-scope"]')) {
    r.addEventListener("change", () => save({ autoScope: r.value }));
  }

  $("skip-pinned").addEventListener("change", (e) => save({ skipPinned: e.target.checked }));
  $("skip-audible").addEventListener("change", (e) => save({ skipAudible: e.target.checked }));

  $("site-input").addEventListener("input", () => setSiteError(""));
  $("site-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const raw = $("site-input").value;
    if (!raw.trim()) return;
    const site = normalizeSite(raw);
    if (!site) return setSiteError("Enter a domain such as example.com.");
    if (settings.excludedSites.includes(site)) return setSiteError(`${site} is already protected.`);
    save({ excludedSites: [...settings.excludedSites, site].sort() });
    $("site-input").value = "";
  });

  $("run-now").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try {
      const { text, error } = describeResult(await send("runAutoNow"));
      toast(text, { error });
    } catch (err) {
      toast(err.message, { error: true });
    } finally {
      $("run-now").disabled = !settings.autoEnabled;
      renderStatus();
    }
  });

  $("edit-shortcuts").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));

  chrome.storage.onChanged.addListener(async () => {
    settings = await getSettings();
    renderForm();
    setTimeout(renderStatus, 250);
  });
  // Shortcuts may be edited in another tab.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      renderShortcuts();
      renderStatus();
    }
  });
  setInterval(renderStatus, 15_000);
}

async function init() {
  hydrateIcons();
  settings = await getSettings();
  renderForm();
  bindEvents();
  await Promise.all([renderStatus(), renderShortcuts()]);
}

init();

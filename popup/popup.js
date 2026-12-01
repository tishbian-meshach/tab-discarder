import { hydrateIcons, icon } from "../lib/icons.js";
import { getSettings, hostnameOf, protectingSites, toggleSiteProtection } from "../lib/settings.js";
import { describeResult, toast, send, debounce, plural, shortcutFor } from "../lib/ui.js";

const $ = (id) => document.getElementById(id);

const state = {
  windowId: null,
  query: "",
  selected: new Set(),
  settings: null,
  visibleSelectable: [],
  filter: "all",
  expanded: new Set(), // open tab groups
};

function isDiscardableUrl(url) {
  return /^(https?|file|ftp):/i.test(url || "");
}

function faviconUrl(pageUrl) {
  const url = new URL(chrome.runtime.getURL("/_favicon/"));
  url.searchParams.set("pageUrl", pageUrl || "about:blank");
  url.searchParams.set("size", "32");
  return url.toString();
}

function displayHost(url) {
  return hostnameOf(url).replace(/^www\./, "");
}

function isProtected(url) {
  return protectingSites(url, state.settings.excludedSites).length > 0;
}

async function toggleProtection(url) {
  try {
    const { protected: on, sites } = await toggleSiteProtection(url);
    toast(on ? `${sites[0]} is protected.` : `Removed protection for ${sites.join(", ")}.`);
  } catch (err) {
    toast(err.message, { error: true });
  }
}

/* ---------- Current site ---------- */

async function renderSiteBar() {
  const [tab] = await chrome.tabs.query({ active: true, windowId: state.windowId });
  const bar = $("site-bar");
  const host = tab && displayHost(tab.url);
  bar.hidden = !host || !isDiscardableUrl(tab.url);
  if (bar.hidden) return;
  state.currentUrl = tab.url;
  const on = isProtected(tab.url);
  $("site-favicon").src = faviconUrl(tab.url);
  $("site-host").textContent = host;
  $("protect-label").textContent = on ? "Protected" : "Protect site";
  $("protect-icon").innerHTML = icon(on ? "shield-check" : "shield", 14);
  const btn = $("protect-site");
  btn.setAttribute("aria-pressed", String(on));
  btn.title = on ? `Stop protecting ${protectingSites(tab.url, state.settings.excludedSites).join(", ")}` : `Never discard ${host} automatically`;
}

/* ---------- Tab list ---------- */

// Chrome's tab group colors.
const GROUP_COLORS = {
  grey: "#5f6368",
  blue: "#1a73e8",
  red: "#d93025",
  yellow: "#f9ab00",
  green: "#188038",
  pink: "#d01884",
  purple: "#a142f4",
  cyan: "#007b83",
  orange: "#fa903e",
};

const FILTERS = {
  all: () => true,
  active: (t) => !t.discarded,
  discarded: (t) => t.discarded,
};

// Why a tab cannot be chosen, or "" if it can.
function unavailableReason(tab) {
  if (tab.discarded) return "Already discarded";
  if (!isDiscardableUrl(tab.url)) return "Browser pages cannot be discarded";
  if (tab.active && tab.windowId !== state.windowId) return "Active tab in another window";
  return "";
}

function matchesQuery(tab) {
  if (!state.query) return true;
  const q = state.query.toLowerCase();
  return (tab.title || "").toLowerCase().includes(q) || (tab.url || "").toLowerCase().includes(q);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function setSelected(ids, on) {
  for (const id of ids) {
    if (on) state.selected.add(id);
    else state.selected.delete(id);
  }
}

function buildRow(tab) {
  const reason = unavailableReason(tab);
  const li = el("li", "tab-row");
  li.dataset.tabId = tab.id;
  li.classList.toggle("discarded", tab.discarded);
  li.classList.toggle("unavailable", Boolean(reason));
  li.classList.toggle("selected", state.selected.has(tab.id));

  const label = el("label");
  if (reason) label.title = reason;

  let control;
  if (reason) {
    // Keep the column aligned without showing a dead checkbox.
    control = el("span", "slot");
    control.dataset.icon = "";
    if (tab.discarded) control.innerHTML = icon("snowflake", 14);
  } else {
    control = el("input");
    control.type = "checkbox";
    control.dataset.key = `tab:${tab.id}:check`;
    control.checked = state.selected.has(tab.id);
    control.setAttribute("aria-label", `Select ${tab.title || "tab"}`);
    control.addEventListener("change", () => {
      setSelected([tab.id], control.checked);
      li.classList.toggle("selected", control.checked);
      updateSelectionUi();
    });
  }

  const fav = el("img", "favicon");
  fav.alt = "";
  fav.src = faviconUrl(tab.url);

  const main = el("span", "tab-main");
  const meta = el("span", "tab-meta");
  meta.append(el("span", "tab-host", displayHost(tab.url) || (tab.url || "").split(":")[0]));

  const flags = el("span", "tab-flags");
  const addTag = (text, accent = false) => flags.append(el("span", accent ? "tag accent" : "tag", text));
  const addIcon = (name, text) => {
    const s = el("span");
    s.dataset.icon = name;
    s.title = text;
    s.setAttribute("aria-label", text);
    s.innerHTML = icon(name, 12);
    flags.append(s);
  };
  if (tab.active && tab.windowId === state.windowId) addTag("Current", true);
  else if (tab.active) addTag("Active");
  if (tab.discarded) addTag("Discarded");
  const tabProtected = isProtected(tab.url);
  if (tabProtected) addTag("Protected");
  if (tab.pinned) addIcon("pin", "Pinned");
  if (tab.audible) addIcon("volume-2", "Playing audio");
  if (flags.childElementCount) meta.append(flags);

  main.append(el("span", "tab-title", tab.title || tab.url || "Untitled"), meta);
  label.append(control, fav, main);

  const actions = el("div", "row-actions");
  const host = displayHost(tab.url);
  if (host && isDiscardableUrl(tab.url)) {
    const protect = el("button", "icon-btn sm protect");
    protect.type = "button";
    protect.dataset.key = `tab:${tab.id}:protect`;
    protect.setAttribute("aria-pressed", String(tabProtected));
    protect.title = tabProtected ? `Stop protecting ${host}` : `Protect ${host}`;
    protect.setAttribute("aria-label", protect.title);
    protect.innerHTML = icon(tabProtected ? "shield-check" : "shield", 14);
    protect.addEventListener("click", () => toggleProtection(tab.url));
    actions.append(protect);
  }
  const go = el("button", "icon-btn sm go");
  go.type = "button";
  go.dataset.key = `tab:${tab.id}:go`;
  go.title = "Go to tab";
  go.setAttribute("aria-label", `Go to ${tab.title || "tab"}`);
  go.innerHTML = icon("arrow-up-right", 14);
  go.addEventListener("click", async () => {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    window.close();
  });
  actions.append(go);

  li.append(label, actions);
  return li;
}

function selectableIds(tabs) {
  return tabs.filter((t) => !unavailableReason(t)).map((t) => t.id);
}

function syncTriState(box, ids) {
  const chosen = ids.filter((id) => state.selected.has(id)).length;
  box.disabled = ids.length === 0;
  box.checked = ids.length > 0 && chosen === ids.length;
  box.indeterminate = chosen > 0 && chosen < ids.length;
}

function buildGroup(group, tabs, allGroupTabs) {
  const li = el("li", "group");
  li.style.setProperty("--group-color", GROUP_COLORS[group.color] || GROUP_COLORS.grey);
  // Groups start closed; a search opens the ones with matches.
  const expanded = state.query ? true : state.expanded.has(group.id);

  const head = el("div", "group-head");
  const ids = selectableIds(tabs);
  const box = el("input");
  box.type = "checkbox";
  box.dataset.key = `group:${group.id}:check`;
  box.setAttribute("aria-label", `Select tabs in ${group.title || "group"}`);
  syncTriState(box, ids);
  box.addEventListener("change", () => {
    setSelected(ids, box.checked);
    renderTabs();
  });

  const toggle = el("button", "group-toggle");
  toggle.type = "button";
  toggle.dataset.key = `group:${group.id}:toggle`;
  toggle.setAttribute("aria-expanded", String(expanded));
  const chevron = el("span", "group-chevron");
  chevron.dataset.icon = "";
  chevron.innerHTML = icon("chevron-right", 14);
  const discarded = allGroupTabs.filter((t) => t.discarded).length;
  let count = plural(allGroupTabs.length, "tab");
  if (tabs.length !== allGroupTabs.length) count = `${tabs.length} of ${count}`;
  else if (discarded) count += `, ${discarded} discarded`;
  toggle.append(el("span", "group-dot"), el("span", "group-title", group.title || "Unnamed group"), el("span", "group-count", count), chevron);
  toggle.addEventListener("click", () => {
    if (state.expanded.has(group.id)) state.expanded.delete(group.id);
    else state.expanded.add(group.id);
    renderTabs();
  });

  head.append(box, toggle);
  li.append(head);
  if (expanded) {
    const inner = el("ul", "group-tabs");
    for (const tab of tabs) inner.append(buildRow(tab));
    li.append(inner);
  }
  return li;
}

async function renderTabs() {
  const [allTabs, groups] = await Promise.all([chrome.tabs.query({}), chrome.tabGroups.query({})]);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const discardedCount = allTabs.filter((t) => t.discarded).length;
  $("summary").textContent = `${plural(allTabs.length, "tab")} open, ${discardedCount} discarded`;

  // Forget selections for tabs that closed or became unavailable.
  const byId = new Map(allTabs.map((t) => [t.id, t]));
  for (const id of state.selected) {
    const t = byId.get(id);
    if (!t || unavailableReason(t)) state.selected.delete(id);
  }

  const searched = allTabs.filter(matchesQuery);
  $("count-all").textContent = searched.length;
  $("count-active").textContent = searched.filter(FILTERS.active).length;
  $("count-discarded").textContent = searched.filter(FILTERS.discarded).length;
  const visible = searched.filter(FILTERS[state.filter]);
  state.visibleSelectable = selectableIds(visible);

  // This window first, then others; tabs in strip order.
  const windowIds = [...new Set(visible.map((t) => t.windowId))].sort(
    (a, b) => (b === state.windowId) - (a === state.windowId) || a - b
  );
  const fragment = document.createDocumentFragment();
  windowIds.forEach((wid, i) => {
    if (windowIds.length > 1) {
      const label = el("li", "window-label", wid === state.windowId ? "This window" : `Other window ${i}`);
      label.setAttribute("role", "presentation");
      fragment.append(label);
    }
    const inWindow = visible.filter((t) => t.windowId === wid).sort((a, b) => a.index - b.index);
    const done = new Set();
    for (const tab of inWindow) {
      const group = tab.groupId !== -1 && groupById.get(tab.groupId);
      if (!group) {
        fragment.append(buildRow(tab));
      } else if (!done.has(group.id)) {
        done.add(group.id);
        const all = allTabs.filter((t) => t.groupId === group.id);
        fragment.append(buildGroup(group, inWindow.filter((t) => t.groupId === group.id), all));
      }
    }
  });

  // Preserve keyboard focus across re-renders.
  const focusKey = document.activeElement?.dataset?.key;
  $("tab-list").replaceChildren(fragment);
  if (focusKey) document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();

  const empty = $("empty");
  empty.hidden = visible.length > 0;
  empty.textContent = state.query
    ? "No tabs match your search."
    : { all: "No tabs.", active: "No active tabs.", discarded: "No discarded tabs." }[state.filter];

  updateSelectionUi();
}

function updateSelectionUi() {
  const n = state.selected.size;
  const count = $("selection-count");
  count.textContent = n ? `${plural(n, "tab")} selected` : "No tabs selected";
  count.classList.toggle("has-selection", n > 0);
  $("discard-selected").disabled = n === 0;
  $("clear-selection").disabled = n === 0;
  syncTriState($("select-all"), state.visibleSelectable);
}

/* ---------- Action hints ---------- */

function renderActionHints() {
  const keep = [];
  if (state.settings.skipPinned) keep.push("pinned");
  if (state.settings.skipAudible) keep.push("audio");
  $("others-sub").textContent = keep.length ? `Skips ${keep.join(", ")}` : "In this window";
}

/* ---------- Actions ---------- */

async function runAction(button, type, payload) {
  button.disabled = true;
  try {
    const result = await send(type, { windowId: state.windowId, ...payload });
    const { text, error } = describeResult(result);
    toast(text, { error });
    if (type === "discardSelected") state.selected.clear();
  } catch (err) {
    toast(err.message, { error: true });
  } finally {
    button.disabled = false;
    await renderTabs();
  }
}

function bindEvents() {
  $("open-options").addEventListener("click", () => chrome.runtime.openOptionsPage());

  $("discard-current").addEventListener("click", (e) => runAction(e.currentTarget, "discardCurrent"));
  $("discard-others").addEventListener("click", (e) => runAction(e.currentTarget, "discardOthers"));
  $("discard-selected").addEventListener("click", (e) =>
    runAction(e.currentTarget, "discardSelected", { tabIds: [...state.selected] })
  );
  $("clear-selection").addEventListener("click", () => {
    state.selected.clear();
    renderTabs();
  });

  $("select-all").addEventListener("change", (e) => {
    setSelected(state.visibleSelectable, e.target.checked);
    renderTabs();
  });

  for (const btn of document.querySelectorAll("[data-filter]")) {
    btn.addEventListener("click", () => {
      state.filter = btn.dataset.filter;
      for (const b of document.querySelectorAll("[data-filter]")) {
        b.setAttribute("aria-pressed", String(b === btn));
      }
      renderTabs();
    });
  }

  $("protect-site").addEventListener("click", () => state.currentUrl && toggleProtection(state.currentUrl));

  const search = $("search");
  search.addEventListener(
    "input",
    debounce(() => {
      state.query = search.value.trim();
      renderTabs();
    }, 80)
  );

  document.addEventListener("keydown", (e) => {
    const typing = e.target instanceof HTMLInputElement && e.target.type !== "checkbox";
    if (e.key === "/" && !typing) {
      e.preventDefault();
      search.focus();
    } else if (e.key === "Escape" && e.target === search && search.value) {
      // Clear the search instead of closing the popup.
      e.preventDefault();
      search.value = "";
      state.query = "";
      renderTabs();
    }
  });

  // Keep the UI live while the popup is open.
  const refresh = debounce(renderTabs, 120);
  chrome.tabs.onCreated.addListener(refresh);
  chrome.tabs.onRemoved.addListener(refresh);
  chrome.tabs.onUpdated.addListener(refresh);
  chrome.tabs.onActivated.addListener(refresh);
  chrome.tabs.onActivated.addListener(renderSiteBar);
  chrome.tabGroups.onCreated.addListener(refresh);
  chrome.tabGroups.onUpdated.addListener(refresh);
  chrome.tabGroups.onRemoved.addListener(refresh);

  chrome.storage.onChanged.addListener(async () => {
    state.settings = await getSettings();
    renderActionHints();
    renderTabs();
    renderSiteBar();
  });
}

async function init() {
  hydrateIcons();
  const [win, settings, kbdCurrent, kbdOthers] = await Promise.all([
    chrome.windows.getCurrent(),
    getSettings(),
    shortcutFor("discard-current"),
    shortcutFor("discard-others"),
  ]);
  state.windowId = win.id;
  state.settings = settings;
  const tips = [
    ["discard-current", "Discard this tab and switch to the tab you used before it", kbdCurrent],
    ["discard-others", "Discard every other tab in this window", kbdOthers],
  ];
  for (const [id, text, key] of tips) $(id).title = key ? `${text} (${key})` : text;

  bindEvents();
  renderActionHints();
  await Promise.all([renderTabs(), renderSiteBar()]);
}

init();

import { icon } from "./icons.js";

export function plural(n, word, pluralWord = `${word}s`) {
  return `${n} ${n === 1 ? word : pluralWord}`;
}

const SKIP_LABELS = {
  active: "active in another window",
  pinned: "pinned",
  audible: "playing audio",
  excluded: "on protected sites",
  idle: "used recently",
  unsupported: "browser pages",
  failed: "could not be discarded",
};

// Turn a discard result into one short sentence.
export function describeResult(result) {
  if (result.error) return { text: result.error, error: true };
  const skips = Object.entries(result.skipped)
    .filter(([, n]) => n > 0)
    .map(([reason, n]) => `${n} ${SKIP_LABELS[reason]}`);
  let text = result.discarded > 0 ? `Discarded ${plural(result.discarded, "tab")}.` : "No tabs to discard.";
  if (skips.length) text += ` Skipped: ${skips.join(", ")}.`;
  return { text, error: false };
}

export function relativeTime(ts, now = Date.now()) {
  const diff = Math.round((ts - now) / 60_000);
  const abs = Math.abs(diff);
  if (abs < 1) return diff >= 0 ? "in under a minute" : "just now";
  const unit = abs < 60 ? plural(abs, "min", "min") : plural(Math.round(abs / 60), "hour");
  return diff > 0 ? `in ${unit}` : `${unit} ago`;
}

let toastTimer;
export function toast(text, { error = false } = {}) {
  let el = document.querySelector(".toast");
  if (!el) {
    el = document.createElement("div");
    el.className = "toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.append(el);
  }
  el.classList.toggle("error", error);
  el.innerHTML = `<span data-icon>${icon(error ? "circle-alert" : "check", 14)}</span><span></span>`;
  el.lastElementChild.textContent = text;
  // Force reflow so repeated toasts animate.
  el.classList.remove("show");
  void el.offsetWidth;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), error ? 5000 : 3500);
}

export function send(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, ...payload }).then((res) => {
    if (!res?.ok) throw new Error(res?.error || "Unknown error");
    return res.data;
  });
}

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export async function shortcutFor(commandName) {
  const commands = await chrome.commands.getAll();
  return commands.find((c) => c.name === commandName)?.shortcut || "";
}

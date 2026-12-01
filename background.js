import { discardCurrent, discardOthers, discardSelected, runAutoDiscard } from "./lib/discard.js";
import { getSettings, clampInterval } from "./lib/settings.js";

const ALARM = "auto-discard";

async function syncAlarm() {
  const settings = await getSettings();
  const existing = await chrome.alarms.get(ALARM);
  if (!settings.autoEnabled) {
    if (existing) await chrome.alarms.clear(ALARM);
    return;
  }
  const period = clampInterval(settings.autoIntervalMinutes);
  // Recreating an alarm resets its countdown, so only do it when needed.
  if (existing && existing.periodInMinutes === period) return;
  await chrome.alarms.create(ALARM, { delayInMinutes: period, periodInMinutes: period });
}

chrome.runtime.onInstalled.addListener(syncAlarm);
chrome.runtime.onStartup.addListener(syncAlarm);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  if ("autoEnabled" in changes || "autoIntervalMinutes" in changes) syncAlarm();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) runAutoDiscard();
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "discard-current") discardCurrent();
  else if (command === "discard-others") discardOthers();
});

const handlers = {
  discardCurrent: (msg) => discardCurrent({ windowId: msg.windowId }),
  discardOthers: (msg) => discardOthers({ windowId: msg.windowId, allWindows: msg.allWindows }),
  discardSelected: (msg) => discardSelected(msg.tabIds, { windowId: msg.windowId }),
  runAutoNow: () => runAutoDiscard(),
  getAlarm: () => chrome.alarms.get(ALARM),
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  Promise.resolve(handler(msg))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true; // async response
});

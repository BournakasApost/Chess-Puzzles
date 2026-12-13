// The Hardcore switch is shown on the home page and on the Experimental corner menu.
// Both switches share one setting, remembered in this browser.
const KEY = "experimental-hardcore";

export function getHardcore() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setHardcore(on) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* private mode etc.: the switch still works for this visit */
  }
}

// Keep a checkbox in step with the setting, including when the page is
// restored with the browser's Back button.
export function bindHardcoreSwitch(checkbox) {
  if (!checkbox) return;
  checkbox.checked = getHardcore();
  checkbox.addEventListener("change", () => setHardcore(checkbox.checked));
  window.addEventListener("pageshow", () => (checkbox.checked = getHardcore()));
}

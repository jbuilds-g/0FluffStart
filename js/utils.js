/**
 * Pure Utility Functions
 */

/**
 * Generates a unique identifier using crypto.randomUUID if available,
 * with a fallback timestamp/random string generator.
 * @returns {string} Unique identifier
 */
export const generateId = () =>
  typeof crypto?.randomUUID === "function"
    ? crypto.randomUUID()
    : "id_" +
      Date.now() +
      "_" +
      Math.floor(performance.now() * 1000) +
      "_" +
      Math.random().toString(36).substring(2, 15) +
      Math.random().toString(36).substring(2, 15);

/**
 * Creates a debounced version of a function that delays execution.
 * @param {Function} fn - Function to debounce
 * @param {number} delay - Delay in milliseconds
 * @returns {Function} Debounced function
 */
export function debounce(fn, delay = 300) {
  let timeout;
  return (...args) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => fn(...args), delay);
  };
}

/**
 * Validates and sanitizes URLs against malicious schemes.
 * @param {string} url - Raw URL string
 * @returns {string} Sanitized URL string
 */
export function sanitizeUrl(url) {
  if (!url) return "#";
  const trimmed = url.trim();
  if (/^(https?:\/\/|mailto:|tel:|\/|\.\/)/i.test(trimmed)) {
    return trimmed;
  }
  if (/^[a-z0-9+-.]+:/i.test(trimmed)) {
    return "#";
  }
  return `https://${trimmed}`;
}

export function scrollBehavior() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "instant"
    : "smooth";
}

export function focusDialog(dialog, initialControl, cancel) {
  const opener = document.activeElement;
  function onKey(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    } else if (event.key === "Tab") {
      const controls = [
        ...dialog.querySelectorAll(
          "button, input, select, textarea, a[href], [tabindex]",
        ),
      ].filter(
        (el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length,
      );
      const first = controls[0],
        last = controls.at(-1);
      const target =
        event.shiftKey && document.activeElement === first
          ? last
          : !event.shiftKey && document.activeElement === last
            ? first
            : null;
      if (target) {
        event.preventDefault();
        target.focus();
      }
    }
  }
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  if (
    !dialog.hasAttribute("aria-labelledby") &&
    !dialog.hasAttribute("aria-label")
  ) {
    const title = dialog.querySelector("h2, h3");
    if (title) dialog.setAttribute("aria-label", title.textContent.trim());
  }
  dialog.addEventListener("keydown", onKey);
  initialControl?.focus({ preventScroll: true });
  return () => {
    dialog.removeEventListener("keydown", onKey);
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
}

(function () {
  const THEMES = [
    "dark",
    "amoled",
    "light",
    "material-you",
    "cyberpunk",
    "sunset",
    "forest",
    "paper",
    "luminous",
    "nord",
    "dracula",
    "retro",
    "rose",
    "night-glow",
    "heatwave",
    "slate",
    "toxic-tide",
    "evergreen-archive",
  ];

  const PALETTE_KEYS = [
    "--bg",
    "--card",
    "--card-hover",
    "--border",
    "--text",
    "--dim",
    "--accent",
    "--md-sys-color-primary",
    "--md-sys-color-on-primary",
    "--md-sys-color-primary-container",
    "--md-sys-color-on-primary-container",
    "--md-sys-color-secondary",
    "--md-sys-color-on-secondary",
    "--md-sys-color-secondary-container",
    "--md-sys-color-on-secondary-container",
    "--md-sys-color-tertiary",
    "--md-sys-color-on-tertiary",
    "--md-sys-color-tertiary-container",
    "--md-sys-color-on-tertiary-container",
    "--md-sys-color-surface",
    "--md-sys-color-on-surface",
    "--md-sys-color-on-surface-variant",
    "--md-sys-color-surface-container-lowest",
    "--md-sys-color-surface-container-low",
    "--md-sys-color-surface-container",
    "--md-sys-color-surface-container-high",
    "--md-sys-color-surface-container-highest",
    "--md-sys-color-outline",
    "--md-sys-color-outline-variant",
    "--md-sys-color-error",
    "--md-sys-color-on-error",
    "--md-sys-color-error-container",
    "--md-sys-color-on-error-container",
    "--md-sys-color-positive",
    "--md-sys-color-inverse-surface",
    "--md-sys-color-inverse-on-surface",
    "--md-sys-color-inverse-primary",
  ];

  const SAFE_COLOR_RE =
    /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl|oklch)a?\([^;{}()]+\))$/i;

  const root = document.documentElement;
  root.classList.add("theme-pending");

  function parseSettingsObject(raw) {
    if (!raw) return null;
    if (typeof raw === "string") {
      return JSON.parse(raw);
    }
    return typeof raw === "object" ? raw : null;
  }

  function sanitizePalette(palette) {
    if (!palette || typeof palette !== "object" || Array.isArray(palette)) {
      return null;
    }
    const clean = {};
    let hasEntries = false;
    for (const key of PALETTE_KEYS) {
      const value = palette[key];
      if (typeof value === "string" && SAFE_COLOR_RE.test(value.trim())) {
        clean[key] = value.trim();
        hasEntries = true;
      }
    }
    return hasEntries ? clean : null;
  }

  function readLocalThemeState() {
    try {
      const settings = parseSettingsObject(
        localStorage.getItem("0fluff_settings"),
      );
      return {
        theme: THEMES.includes(settings?.theme) ? settings.theme : "dark",
        natural: settings?.materialYouStyle === "natural",
        palette: sanitizePalette(settings?.materialYouPalette),
      };
    } catch (error) {
      return { theme: "dark", palette: null };
    }
  }

  function getStoredThemeState(result, fallbackState) {
    try {
      const settings = parseSettingsObject(result?.["0fluff_settings"]);
      if (!settings) return fallbackState;
      return {
        theme: THEMES.includes(settings?.theme)
          ? settings.theme
          : fallbackState.theme,
        natural: settings.materialYouStyle === "natural",
        palette:
          sanitizePalette(settings?.materialYouPalette) ||
          fallbackState.palette,
      };
    } catch (error) {
      return fallbackState;
    }
  }

  function applyThemeState({ theme, natural, palette }) {
    const apply = () => {
      if (!document.body) return;

      document.body.classList.remove(...THEMES, "material-you-natural");
      const themeClass = theme;
      document.body.classList.add(themeClass);
      if (theme === "material-you" && natural) {
        document.body.classList.add("material-you-natural");
      }
      document.body.dataset.themeClass =
        theme === "material-you" && natural ? "material-you-natural" : theme;

      if (theme === "material-you" && palette) {
        for (const [key, value] of Object.entries(palette)) {
          document.body.style.setProperty(key, value);
        }
      } else {
        for (const key of PALETTE_KEYS) {
          document.body.style.removeProperty(key);
        }
      }

      root.classList.remove("theme-pending");
    };

    if (document.body) {
      apply();
    } else {
      document.addEventListener("DOMContentLoaded", apply, { once: true });
    }
  }

  const fallbackState = readLocalThemeState();
  const extensionStorage =
    typeof chrome !== "undefined" && chrome?.storage?.local;

  if (!extensionStorage) {
    applyThemeState(fallbackState);
    return;
  }

  try {
    chrome.storage.local
      .get(["0fluff_settings"])
      .then((result) =>
        applyThemeState(getStoredThemeState(result, fallbackState)),
      )
      .catch(() => applyThemeState(fallbackState));
  } catch (error) {
    applyThemeState(fallbackState);
  }
})();

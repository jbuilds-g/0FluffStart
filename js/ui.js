import { store } from "./store.js";
import { sanitizeUrl, focusDialog, debounce } from "./utils.js";
import { saveBgToDB, getBgFromDB, clearBgFromDB } from "./storage.js";
import { MaterialYouEngine } from "./material-you-engine.js";
import { APP_VERSION } from "./version.js";
import {
  searchEngines,
  getAvailableEngines,
  resolveSearchQueryAndEngine,
  executeSearch,
  handleSearch,
  selectSuggestion,
} from "./search.js";

const materialYouEngine = new MaterialYouEngine();

let customBackgroundPreviewUrl = null;
let customBackgroundPreviewGeneration = 0;

function revokeCustomBackgroundPreviewUrl() {
  if (customBackgroundPreviewUrl) {
    URL.revokeObjectURL(customBackgroundPreviewUrl);
    customBackgroundPreviewUrl = null;
  }
}

function isVideoMedia(media) {
  return (
    (media?.type && media.type.startsWith("video/")) ||
    (typeof media === "string" &&
      /\.(mp4|webm|ogg|mov|m4v)(?:$|[?#])/i.test(media))
  );
}

function getRemoteBackgroundName(url) {
  try {
    const parsed = new URL(url);
    const name = decodeURIComponent(
      parsed.pathname.split("/").pop() || "",
    ).trim();
    return name || parsed.hostname;
  } catch {
    return "Remote media";
  }
}

function normalizeBackgroundUrl(value) {
  const safeUrl = sanitizeUrl(value);
  if (safeUrl === "#") return null;

  try {
    const parsed = new URL(safeUrl, window.location.href);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function setCustomBackgroundPreviewAspect(card, width, height) {
  if (!width || !height) return;
  card.style.setProperty("--bg-preview-ratio", width / height);
}

async function createCompressedImagePreview(file) {
  const bitmap = await createImageBitmap(file);
  const maxDimension = 1280;
  const scale = Math.min(
    1,
    maxDimension / Math.max(bitmap.width, bitmap.height),
  );
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d", { alpha: true });
  if (!context) {
    bitmap.close();
    throw new Error("Preview canvas is unavailable");
  }

  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) =>
        result ? resolve(result) : reject(new Error("Preview encoding failed")),
      "image/webp",
      0.72,
    );
  });

  return {
    url: URL.createObjectURL(blob),
    width,
    height,
  };
}

export async function renderCustomBackgroundPreview(media = null) {
  const card = document.getElementById("bgPreviewCard");
  const image = document.getElementById("bgPreviewImage");
  const video = document.getElementById("bgPreviewVideo");
  const fileNameEl = document.getElementById("bgFileName");

  if (!card || !image || !video) return;

  const generation = ++customBackgroundPreviewGeneration;
  revokeCustomBackgroundPreviewUrl();
  image.onload = null;
  image.onerror = null;
  video.onloadedmetadata = null;
  video.onerror = null;
  image.classList.add("hidden");
  video.classList.add("hidden");
  image.removeAttribute("src");
  video.removeAttribute("src");
  card.style.removeProperty("--bg-preview-ratio");

  if (!media) {
    card.classList.add("hidden");
    fileNameEl?.classList.remove("hidden");
    return;
  }

  const isVideo = isVideoMedia(media);
  const url =
    media instanceof Blob || media instanceof File
      ? URL.createObjectURL(media)
      : typeof media === "string"
        ? media
        : null;

  if (!url) {
    card.classList.add("hidden");
    fileNameEl?.classList.remove("hidden");
    return;
  }

  if (media instanceof Blob || media instanceof File) {
    customBackgroundPreviewUrl = url;
  }

  const name =
    typeof media === "string"
      ? media.split("/").pop()?.split(/[?#]/)[0] || "Remote media"
      : media.name || "Custom media";

  if (isVideo) {
    video.onloadedmetadata = () => {
      setCustomBackgroundPreviewAspect(
        card,
        video.videoWidth,
        video.videoHeight,
      );
    };
    video.src = url;
    video.classList.remove("hidden");
    video.load();
    video.play().catch(() => {});
  } else {
    if (media instanceof Blob || media instanceof File) {
      try {
        const compressed = await createCompressedImagePreview(media);
        if (generation !== customBackgroundPreviewGeneration) {
          URL.revokeObjectURL(compressed.url);
          return;
        }

        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        customBackgroundPreviewUrl = compressed.url;
        setCustomBackgroundPreviewAspect(
          card,
          compressed.width,
          compressed.height,
        );
        image.src = compressed.url;
      } catch {
        if (generation !== customBackgroundPreviewGeneration) return;
        image.src = url;
      }
    } else {
      image.onload = () => {
        if (generation !== customBackgroundPreviewGeneration) return;
        setCustomBackgroundPreviewAspect(
          card,
          image.naturalWidth,
          image.naturalHeight,
        );
      };
      image.src = url;
    }
    image.classList.remove("hidden");
  }

  if (fileNameEl) {
    fileNameEl.textContent = name;
    fileNameEl.classList.remove("hidden");
  }
  card.classList.remove("hidden");
}

const GENERIC_SEARCH_ICON = `<span class="icon-mask icon-search"></span>`;

export {
  searchEngines,
  getAvailableEngines,
  resolveSearchQueryAndEngine,
  executeSearch,
  handleSearch,
  selectSuggestion,
};

let cachedHour = null;
let cachedUserName = null;
let clockEl = null;
let greetingEl = null;
let cachedTimeString = null;

export function initCustomSelects() {
  document.querySelectorAll(".custom-select").forEach((cs) => {
    if (cs.matches("[role=radiogroup]")) return;
    const trigger = cs.querySelector(".select-trigger");
    const dropdown = cs.querySelector(".select-dropdown");
    const options = cs.querySelectorAll(".select-option");

    if (trigger) {
      trigger.setAttribute("role", "combobox");
      trigger.setAttribute("aria-haspopup", "listbox");
      trigger.setAttribute("aria-expanded", "false");
      trigger.setAttribute("tabindex", "0");
    }
    if (dropdown) {
      dropdown.setAttribute("role", "listbox");
    }
    options.forEach((opt) => {
      opt.setAttribute("role", "option");
      opt.setAttribute(
        "aria-selected",
        opt.classList.contains("selected") ? "true" : "false",
      );
    });
  });

  document.addEventListener("click", (e) => {
    const trigger = e.target.closest(".select-trigger");
    const selectContainer = e.target.closest(".custom-select");

    document.querySelectorAll(".custom-select").forEach((cs) => {
      if (cs !== selectContainer) {
        cs.classList.remove("open");
        const csDropdown = cs.querySelector(".select-dropdown");
        const csTrigger = cs.querySelector(".select-trigger");
        csDropdown?.classList.add("hidden");
        csTrigger?.setAttribute("aria-expanded", "false");
      }
    });

    if (trigger && selectContainer) {
      const dropdown = selectContainer.querySelector(".select-dropdown");
      const isOpening = dropdown?.classList.contains("hidden");
      selectContainer.classList.toggle("open", isOpening);
      dropdown?.classList.toggle("hidden");
      trigger.setAttribute("aria-expanded", isOpening ? "true" : "false");
      return;
    }

    const option = e.target.closest(".select-option");
    if (
      option &&
      selectContainer &&
      option.getAttribute("aria-disabled") !== "true"
    ) {
      const value = option.dataset.value;
      const dropdown = selectContainer.querySelector(".select-dropdown");
      const currentTrigger = selectContainer.querySelector(".select-trigger");
      setCustomSelectValue(selectContainer.id, value);

      selectContainer.classList.remove("open");
      dropdown?.classList.add("hidden");
      currentTrigger?.setAttribute("aria-expanded", "false");
      selectContainer.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  document.addEventListener("keydown", (e) => {
    const activeTrigger = document.activeElement?.closest(".select-trigger");
    if (!activeTrigger) return;
    const selectContainer = activeTrigger.closest(".custom-select");
    if (!selectContainer) return;

    const dropdown = selectContainer.querySelector(".select-dropdown");
    const options = Array.from(
      selectContainer.querySelectorAll(".select-option"),
    );
    let selectedIdx = options.findIndex((opt) =>
      opt.classList.contains("selected"),
    );

    if (["ArrowDown", "ArrowUp", "Enter", "Escape"].includes(e.key)) {
      e.preventDefault();

      if (e.key === "Escape") {
        selectContainer.classList.remove("open");
        dropdown?.classList.add("hidden");
        activeTrigger.setAttribute("aria-expanded", "false");
      } else if (e.key === "Enter") {
        const isClosed = dropdown?.classList.contains("hidden");
        if (isClosed) {
          selectContainer.classList.add("open");
          dropdown?.classList.remove("hidden");
          activeTrigger.setAttribute("aria-expanded", "true");
        } else if (selectedIdx >= 0) {
          options[selectedIdx].click();
        }
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (dropdown?.classList.contains("hidden")) {
          selectContainer.classList.add("open");
          dropdown?.classList.remove("hidden");
          activeTrigger.setAttribute("aria-expanded", "true");
        }
        if (e.key === "ArrowDown") {
          selectedIdx = (selectedIdx + 1) % options.length;
        } else {
          selectedIdx = (selectedIdx - 1 + options.length) % options.length;
        }
        options[selectedIdx].click();
      }
    }
  });
}

export function setCustomSelectValue(selectId, value) {
  const selectEl = document.getElementById(selectId);
  if (!selectEl) return;
  const option = selectEl.querySelector(
    `.select-option[data-value="${value}"]`,
  );
  if (option) {
    selectEl.querySelectorAll(".select-option").forEach((item) => {
      const selected = item === option;
      item.classList.toggle("selected", selected);
      if (selectEl.classList.contains("clock-style-picker")) {
        item.removeAttribute("aria-selected");
        item.setAttribute("aria-checked", String(selected));
      } else {
        item.setAttribute("aria-selected", String(selected));
      }
    });
    const labelEl = selectEl.querySelector(".selected-text");
    if (labelEl) labelEl.textContent = option.textContent.trim();
    selectEl.dataset.value = value;
  }
}

export function getCustomSelectValue(selectId) {
  const selectEl = document.getElementById(selectId);
  return selectEl ? selectEl.dataset.value || "" : "";
}

export function getGreeting(userName, hour) {
  let greeting = "Hello";
  if (hour < 5) greeting = "Good Night";
  else if (hour < 12) greeting = "Good Morning";
  else if (hour < 17) greeting = "Good Afternoon";
  else if (hour < 22) greeting = "Good Evening";
  else greeting = "Good Night";
  const name = userName ? `, ${userName}` : "";
  return `${greeting}${name}.`;
}

export function updateClock() {
  const settings = store.getState().settings || {};

  if (!clockEl || !document.body.contains(clockEl)) {
    clockEl = document.getElementById("clockDisplay");
  }
  if (!greetingEl || !document.body.contains(greetingEl)) {
    greetingEl = document.getElementById("greetingDisplay");
  }
  if (!clockEl || !greetingEl) return;

  const now = new Date();
  const currentHour = now.getHours();
  let h = currentHour;
  let m = String(now.getMinutes()).padStart(2, "0");
  let s = String(now.getSeconds()).padStart(2, "0");
  let suffix = "";

  if (settings.clockFormat === "12h") {
    suffix = h >= 12 ? " PM" : " AM";
    h = h % 12 || 12;
    if (h < 10) h = String(h).replace(/^0+/, "");
  } else {
    h = String(h).padStart(2, "0");
  }

  const showSeconds = settings.showSeconds !== false;
  const timeString = `${showSeconds ? `${h}:${m}:${s}` : `${h}:${m}`}${suffix}`;

  if (cachedTimeString !== timeString) {
    clockEl.textContent = timeString;
    cachedTimeString = timeString;
  }

  if (cachedHour !== currentHour || cachedUserName !== settings.userName) {
    greetingEl.textContent = getGreeting(settings.userName, currentHour);
    cachedHour = currentHour;
    cachedUserName = settings.userName;
  }
}

export function applyClockStyle() {
  const settings = store.getState().settings || {};
  const clock = document.getElementById("clockDisplay");
  if (clock) {
    clock.className = "clock";
    clock.classList.add(`clock-style-${settings.clockStyle || "default"}`);
  }
}

export function renderEngineDropdown() {
  const switcher = document.querySelector(".engine-switcher");
  if (switcher) switcher.style.display = "";

  const settings = store.getState().settings || {};
  const dropdown = document.getElementById("engineDropdown");
  if (!dropdown) return;
  dropdown.innerHTML = "";

  const available = getAvailableEngines();
  let current = available.find((s) => s.name === settings.searchEngine);

  if (!current) {
    current = available[0];
    if (settings.searchEngine !== current.name) {
      autoSaveSettings({ searchEngine: current.name });
    }
  }

  const iconEl = document.getElementById("currentEngineIcon");
  if (iconEl) iconEl.innerHTML = current.icon;

  available.forEach((e) => {
    const div = document.createElement("div");
    div.className = `engine-option ${e.name === settings.searchEngine ? "selected" : ""}`;
    div.innerHTML = `<span class="engine-icon">${e.icon}</span> <span>${e.name}</span>`;

    div.addEventListener("click", () => {
      autoSaveSettings({ searchEngine: e.name });
      renderEngineDropdown();
      toggleEngineDropdown();
    });
    dropdown.appendChild(div);
  });
}

export function toggleEngineDropdown() {
  document.getElementById("engineDropdown")?.classList.toggle("hidden");
}

// Search functions are now managed via js/search.js

/**
 * Declarative specification mapping setting keys to DOM element attributes and control types.
 */
const SETTINGS_MAP = [
  {
    key: "clockStyle",
    id: "clockStyleSelect",
    type: "custom-select",
    defaultVal: "default",
  },
  { key: "userName", id: "userNameInput", type: "input-text", defaultVal: "" },
  {
    key: "showSeconds",
    id: "showSecondsToggle",
    type: "checkbox",
    defaultVal: true,
  },
  {
    key: "clockFormat",
    id: "clockFormatToggle",
    type: "clock-format-toggle",
    defaultVal: "24h",
  },
  {
    key: "externalSuggest",
    id: "externalSuggestToggle",
    type: "checkbox",
    defaultVal: false,
  },
  {
    key: "cacheSuggestions",
    id: "cacheSuggestToggle",
    type: "checkbox",
    defaultVal: true,
  },
  {
    key: "suggestProvider",
    id: "suggestProviderSelect",
    type: "custom-select",
    defaultVal: "auto",
  },
  {
    key: "enabledEngines",
    type: "custom-array",
    defaultVal: searchEngines.map((e) => e.name),
  },
  {
    key: "customEngines",
    type: "custom-array",
    defaultVal: [],
  },
  {
    key: "customProxyUrl",
    id: "customProxyInput",
    type: "input-text",
    defaultVal: "",
  },
  {
    key: "historyEnabled",
    id: "historyEnabledToggle",
    type: "checkbox",
    defaultVal: true,
  },
  {
    key: "showTitles",
    id: "showTitlesToggle",
    type: "checkbox",
    defaultVal: false,
  },
  {
    key: "forceDesktop",
    id: "forceDesktopToggle",
    type: "checkbox",
    defaultVal: false,
  },
  {
    key: "openInNewTab",
    id: "openNewTabToggle",
    type: "checkbox",
    defaultVal: false,
  },
  {
    key: "shadowIntensity",
    id: "shadowSlider",
    type: "range",
    defaultVal: 100,
  },
  {
    key: "showAllSearchControls",
    id: "showAllSearchControlsToggle",
    type: "checkbox",
    defaultVal: true,
  },
  {
    key: "showEngineDropdown",
    id: "showEngineDropdownToggle",
    type: "checkbox",
    defaultVal: true,
  },
  {
    key: "showQuickSuggest",
    id: "showQuickSuggestToggle",
    type: "checkbox",
    defaultVal: true,
  },
  {
    key: "showSearchSubmit",
    id: "showSearchSubmitToggle",
    type: "checkbox",
    defaultVal: true,
  },
  {
    key: "searchBarLayout",
    id: "searchBarLayoutSelect",
    type: "custom-select",
    defaultVal: "unified",
  },
];

// Save only the control that fired. Other controls may reflect an older tab.
export function bindPreferenceInputs() {
  for (const { key, id, type } of SETTINGS_MAP) {
    const el = document.getElementById(id);
    if (!el || key === "externalSuggest" || key === "shadowIntensity") continue;
    const save = (value) => autoSaveSettings({ [key]: value });
    if (type === "input-text") {
      const saveLater = debounce(save, 400);
      el.addEventListener("input", () => saveLater(el.value.trim()));
    } else if (type === "custom-select") {
      el.addEventListener("change", () => save(getCustomSelectValue(id)));
    } else if (type === "clock-format-toggle") {
      el.addEventListener("change", () => {
        const label = document.getElementById("clockFormatValue");
        if (label) label.textContent = el.checked ? "12-Hour" : "24-Hour";
        save(el.checked ? "12h" : "24h");
      });
    } else if (type === "checkbox") {
      el.addEventListener("change", () => save(el.checked));
    }
  }
}

export async function updateBackgroundMedia(sourceType, data) {
  const fileNameEl = document.getElementById("bgFileName");
  const resetBtn = document.getElementById("resetBgBtn");
  const bgImageInput = document.getElementById("bgImageInput");
  const bgUrlInput = document.getElementById("bgUrlInput");
  const overlay = document.getElementById("bgOverlay");
  const bgImage = document.getElementById("bgImage");
  const bgVideo = document.getElementById("bgVideo");

  if (sourceType === "file" && data) {
    try {
      await saveBgToDB(data);
      autoSaveSettings({ backgroundImage: "indexeddb" });

      const objectUrl = materialYouEngine.createMediaObjectUrl(data);
      const isVideo = data.type && data.type.startsWith("video/");

      if (isVideo) {
        if (bgImage) {
          bgImage.style.backgroundImage = "";
          bgImage.classList.add("hidden");
          bgImage.classList.remove("active");
        }
        if (bgVideo) {
          bgVideo.src = objectUrl;
          bgVideo.classList.remove("hidden");
          bgVideo.classList.add("active");
          bgVideo
            .play()
            .catch((err) => console.warn("Playback prevented:", err));
        }
      } else {
        if (bgVideo) {
          bgVideo.src = "";
          bgVideo.classList.add("hidden");
          bgVideo.classList.remove("active");
        }
        if (bgImage) {
          bgImage.style.backgroundImage = `url('${objectUrl}')`;
          bgImage.classList.remove("hidden");
          bgImage.classList.add("active");
        }
      }

      if (bgUrlInput) bgUrlInput.value = "";
      if (fileNameEl) fileNameEl.innerText = data.name || "Custom Media Active";
      renderCustomBackgroundPreview(data);
      if (resetBtn) resetBtn.classList.remove("hidden");
      if (overlay) overlay.classList.add("bg-overlay-active");
    } catch (e) {
      console.error("Failed to save media to DB", e);
      showToast("Failed to save background media. Database error.", "error");
    }
  } else if (sourceType === "url" && data) {
    const url = normalizeBackgroundUrl(data);
    if (!url) {
      showToast("Enter a valid HTTP(S) image or video URL.", "error");
      return false;
    }

    try {
      autoSaveSettings({ backgroundImage: url });
      materialYouEngine.revokeActiveObjectUrl();
      const isVideo = isVideoMedia(url);

      if (isVideo) {
        if (bgImage) {
          bgImage.style.backgroundImage = "";
          bgImage.classList.add("hidden");
          bgImage.classList.remove("active");
        }
        if (bgVideo) {
          bgVideo.src = url;
          bgVideo.classList.remove("hidden");
          bgVideo.classList.add("active");
          bgVideo
            .play()
            .catch((err) => console.warn("Playback prevented:", err));
        }
      } else {
        if (bgVideo) {
          bgVideo.src = "";
          bgVideo.classList.add("hidden");
          bgVideo.classList.remove("active");
        }
        if (bgImage) {
          bgImage.style.backgroundImage = `url('${url}')`;
          bgImage.classList.remove("hidden");
          bgImage.classList.add("active");
        }
      }

      if (fileNameEl) fileNameEl.innerText = getRemoteBackgroundName(url);
      if (bgUrlInput) bgUrlInput.value = url;
      renderCustomBackgroundPreview(url);
      if (resetBtn) resetBtn.classList.remove("hidden");
      if (overlay) overlay.classList.add("bg-overlay-active");
      materialYouEngine.triggerMaterialYou(
        store.getState().settings,
        getBgFromDB,
      );
      return true;
    } catch (e) {
      console.error("Failed to apply background URL", e);
      showToast("Failed to apply background URL.", "error");
      return false;
    }
  } else {
    autoSaveSettings({ backgroundImage: null, materialYouPalette: null });
    await clearBgFromDB();
    materialYouEngine.revokeActiveObjectUrl();

    if (bgImage) {
      bgImage.style.backgroundImage = "";
      bgImage.classList.remove("hidden");
      bgImage.classList.add("active");
    }
    if (bgVideo) {
      bgVideo.src = "";
      bgVideo.classList.add("hidden");
      bgVideo.classList.remove("active");
    }

    if (bgImageInput) bgImageInput.value = "";
    if (bgUrlInput) bgUrlInput.value = "";
    if (fileNameEl) fileNameEl.innerText = "Default CSS Vibe Active";
    renderCustomBackgroundPreview(null);
    if (resetBtn) resetBtn.classList.add("hidden");
    if (overlay) overlay.classList.remove("bg-overlay-active");
  }

  const settings = store.getState().settings || {};
  materialYouEngine.triggerMaterialYou(settings, getBgFromDB);
  return true;
}

export async function handleImageUpload(input) {
  const file = input.files[0];
  if (
    file &&
    (file.type.startsWith("image/") || file.type.startsWith("video/"))
  ) {
    await updateBackgroundMedia("file", file);
  } else {
    await updateBackgroundMedia("clear", null);
  }
}

export async function clearBackground() {
  await updateBackgroundMedia("clear", null);
}

function applyThemeClass(settings) {
  document.body.classList.remove(
    ...(document.body.dataset.themeClass
      ? [document.body.dataset.themeClass]
      : []),
    "material-you",
    "material-you-natural",
  );
  const baseTheme =
    typeof settings.theme === "string" && /^[a-z0-9-]+$/.test(settings.theme)
      ? settings.theme
      : "dark";
  const isNatural =
    baseTheme === "material-you" && settings.materialYouStyle === "natural";

  document.body.classList.add(baseTheme);
  if (isNatural) {
    document.body.classList.add("material-you-natural");
  }
  document.body.dataset.themeClass = isNatural
    ? "material-you-natural"
    : baseTheme;
}

export async function autoSaveSettings(updates) {
  await store.updateSettings(updates);

  const newSettings = store.getState().settings;

  applyThemeClass(newSettings);
  document.body.classList.toggle(
    "force-desktop-mode",
    !!newSettings.forceDesktop,
  );
  document
    .getElementById("linkGrid")
    ?.classList.toggle("show-titles", !!newSettings.showTitles);

  const rawVal = newSettings.shadowIntensity ?? 100;
  const shadowVal = rawVal / 100;
  document.documentElement.style.setProperty("--shadow-factor", shadowVal);
  document.documentElement.classList.toggle("no-shadows", rawVal === 0);

  const sliderEl = document.getElementById("shadowSlider");
  const numInputEl = document.getElementById("shadowInputNumber");
  if (sliderEl && parseInt(sliderEl.value, 10) !== rawVal)
    sliderEl.value = rawVal;
  if (numInputEl && parseInt(numInputEl.value, 10) !== rawVal)
    numInputEl.value = rawVal;

  const searchBar = document.querySelector(".search-bar");
  if (searchBar) {
    searchBar.classList.toggle(
      "segmented",
      newSettings.searchBarLayout === "segmented",
    );
  }

  // Sub-control settings are preserved independently as configured by the user.
  const showAll = newSettings.showAllSearchControls !== false;
  const showEngine = showAll && newSettings.showEngineDropdown !== false;
  const showSuggest = showAll && newSettings.showQuickSuggest !== false;
  const showSubmit = showAll && newSettings.showSearchSubmit !== false;

  const engineDropdownBtn = document.getElementById("engineDropdownBtn");
  if (engineDropdownBtn) {
    engineDropdownBtn.classList.toggle("hidden", !showEngine);
  }

  const quickSuggestBtn = document.getElementById("quickSuggestToggleBtn");
  if (quickSuggestBtn) {
    quickSuggestBtn.classList.toggle("hidden", !showSuggest);
  }

  const engineSwitcher = document.getElementById("engineSwitcher");
  if (engineSwitcher) {
    engineSwitcher.classList.toggle("hidden", !showEngine && !showSuggest);
  }

  const searchSubmitBtn = document.getElementById("searchSubmitBtn");
  if (searchSubmitBtn) {
    searchSubmitBtn.classList.toggle("hidden", !showSubmit);
  }

  // Pure master collapse: Group only hides when Master Toggle is explicitly turned OFF
  const individualGroup = document.getElementById(
    "individualSearchControlsGroup",
  );
  if (individualGroup) {
    individualGroup.classList.toggle("hidden", !showAll);
  }

  // Style select grays out only if master toggle is OFF or all sub-controls are OFF
  const layoutSelect = document.getElementById("searchBarLayoutSelect");
  if (layoutSelect) {
    const hasActiveControls =
      showAll && (showEngine || showSuggest || showSubmit);
    layoutSelect.classList.toggle("disabled", !hasActiveControls);
    layoutSelect.style.opacity = hasActiveControls ? "1" : "0.5";
    layoutSelect.style.pointerEvents = hasActiveControls ? "auto" : "none";
  }

  applyClockStyle();
  updateClock();
  await materialYouEngine.triggerMaterialYou(newSettings, getBgFromDB);
  updateSuggestSettingsVisibility();
  renderEngineSelectionList();
}

export function updateSuggestSettingsVisibility() {
  const isEnabled = store.getState().settings.externalSuggest === true;
  const checkbox = document.getElementById("externalSuggestToggle");
  if (checkbox) checkbox.checked = isEnabled;
  const proxyGroup = document.getElementById("customProxyContainer");
  const cacheGroup = document
    .getElementById("cacheSuggestToggle")
    ?.closest(".setting-option");
  const providerGroup = document
    .getElementById("suggestProviderSelect")
    ?.closest(".setting-option");
  const quickToggle = document.getElementById("quickSuggestToggleBtn");

  if (proxyGroup) proxyGroup.classList.toggle("hidden", !isEnabled);
  if (cacheGroup) cacheGroup.classList.toggle("hidden", !isEnabled);
  if (providerGroup) providerGroup.classList.toggle("hidden", !isEnabled);
  if (quickToggle) {
    quickToggle.classList.toggle("active", isEnabled);
    quickToggle.setAttribute("aria-pressed", String(isEnabled));
    quickToggle.title = isEnabled
      ? "Disable Live Suggestions"
      : "Enable Live Suggestions";
  }
}

export function applyVersionToUI() {
  document.querySelectorAll("[data-version]").forEach((el) => {
    el.textContent = `v${APP_VERSION}`;
  });
}

store.subscribe((previous, current, fromStorage) => {
  if (fromStorage && previous.settings !== current.settings) {
    loadSettings(previous.settings);
  }
});

export async function loadSettings(previous) {
  const settings = store.getState().settings || {};
  applyVersionToUI();
  // initNotes(); -- FEATURE DISABLED: Unhooked for future potential use

  SETTINGS_MAP.forEach((item) => {
    if (previous && previous[item.key] === settings[item.key]) return;
    const val =
      settings[item.key] !== undefined ? settings[item.key] : item.defaultVal;

    if (item.type === "custom-select") {
      setCustomSelectValue(item.id, val);
    } else if (item.type === "input-text") {
      const el = document.getElementById(item.id);
      if (el) el.value = val;
    } else if (item.type === "checkbox") {
      const el = document.getElementById(item.id);
      if (el) el.checked = !!val;
    } else if (item.type === "range") {
      const el = document.getElementById(item.id);
      if (el) el.value = val;
    } else if (item.type === "clock-format-toggle") {
      const el = document.getElementById(item.id);
      if (el) el.checked = val === "12h";
      const label = document.getElementById("clockFormatValue");
      if (label) label.textContent = val === "12h" ? "12-Hour" : "24-Hour";
    }
  });

  applyThemeClass(settings);
  document.body.classList.toggle("force-desktop-mode", !!settings.forceDesktop);

  const rawVal = settings.shadowIntensity ?? 100;
  document.documentElement.style.setProperty("--shadow-factor", rawVal / 100);
  document.documentElement.classList.toggle("no-shadows", rawVal === 0);
  const numInputEl = document.getElementById("shadowInputNumber");
  if (
    numInputEl &&
    (!previous || previous.shadowIntensity !== settings.shadowIntensity)
  )
    numInputEl.value = rawVal;

  applyClockStyle();

  const searchBar = document.querySelector(".search-bar");
  if (searchBar) {
    searchBar.classList.toggle(
      "segmented",
      settings.searchBarLayout === "segmented",
    );
  }

  const showAll = settings.showAllSearchControls !== false;
  const showEngine = showAll && settings.showEngineDropdown !== false;
  const showSuggest = showAll && settings.showQuickSuggest !== false;
  const showSubmit = showAll && settings.showSearchSubmit !== false;

  const engineDropdownBtn = document.getElementById("engineDropdownBtn");
  if (engineDropdownBtn) {
    engineDropdownBtn.classList.toggle("hidden", !showEngine);
  }

  const quickSuggestBtn = document.getElementById("quickSuggestToggleBtn");
  if (quickSuggestBtn) {
    quickSuggestBtn.classList.toggle("hidden", !showSuggest);
  }

  const engineSwitcher = document.getElementById("engineSwitcher");
  if (engineSwitcher) {
    engineSwitcher.classList.toggle("hidden", !showEngine && !showSuggest);
  }

  const searchSubmitBtn = document.getElementById("searchSubmitBtn");
  if (searchSubmitBtn) {
    searchSubmitBtn.classList.toggle("hidden", !showSubmit);
  }

  const individualGroup = document.getElementById(
    "individualSearchControlsGroup",
  );
  if (individualGroup) {
    individualGroup.classList.toggle("hidden", !showAll);
  }

  const layoutSelect = document.getElementById("searchBarLayoutSelect");
  if (layoutSelect) {
    const hasActiveControls =
      showAll && (showEngine || showSuggest || showSubmit);
    layoutSelect.classList.toggle("disabled", !hasActiveControls);
    layoutSelect.style.opacity = hasActiveControls ? "1" : "0.5";
    layoutSelect.style.pointerEvents = hasActiveControls ? "auto" : "none";
  }

  if (!previous || previous.backgroundImage !== settings.backgroundImage) {
    await loadBackground(settings);
  }
  updateClock();
  renderEngineDropdown();
  renderEngineSelectionList();
  materialYouEngine.triggerMaterialYou(settings, getBgFromDB);
  updateSuggestSettingsVisibility();
}

async function loadBackground(settings) {
  const overlay = document.getElementById("bgOverlay");
  const bgVideo = document.getElementById("bgVideo");
  const bgUrlInput = document.getElementById("bgUrlInput");

  if (bgUrlInput) {
    bgUrlInput.value =
      typeof settings.backgroundImage === "string" &&
      settings.backgroundImage.startsWith("http")
        ? settings.backgroundImage
        : "";
  }

  if (settings.backgroundImage === "indexeddb") {
    try {
      const bgData = await getBgFromDB();
      if (bgData) {
        const url = materialYouEngine.createMediaObjectUrl(bgData);
        const bgImage = document.getElementById("bgImage");
        const isVideo = bgData.type && bgData.type.startsWith("video/");

        if (isVideo) {
          if (bgImage) {
            bgImage.style.backgroundImage = "";
            bgImage.classList.add("hidden");
            bgImage.classList.remove("active");
          }
          if (bgVideo) {
            bgVideo.src = url;
            bgVideo.classList.remove("hidden");
            bgVideo.classList.add("active");
            bgVideo
              .play()
              .catch((err) => console.warn("Playback prevented:", err));
          }
        } else {
          if (bgVideo) {
            bgVideo.src = "";
            bgVideo.classList.add("hidden");
            bgVideo.classList.remove("active");
          }
          if (bgImage) {
            bgImage.style.backgroundImage = `url('${url}')`;
            bgImage.classList.remove("hidden");
            bgImage.classList.add("active");
          }
        }

        if (overlay) overlay.classList.add("bg-overlay-active");
        renderCustomBackgroundPreview(bgData);
      }
    } catch (e) {
      console.error("Background load fail:", e);
    }
  } else if (
    typeof settings.backgroundImage === "string" &&
    settings.backgroundImage.startsWith("http")
  ) {
    const url = settings.backgroundImage;
    const isVideo = isVideoMedia(url);
    materialYouEngine.revokeActiveObjectUrl();

    if (isVideo) {
      const bgImage = document.getElementById("bgImage");
      if (bgImage) {
        bgImage.style.backgroundImage = "";
        bgImage.classList.add("hidden");
        bgImage.classList.remove("active");
      }
      if (bgVideo) {
        bgVideo.src = url;
        bgVideo.classList.remove("hidden");
        bgVideo.classList.add("active");
        bgVideo.play().catch((err) => console.warn("Playback prevented:", err));
      }
    } else {
      if (bgVideo) {
        bgVideo.src = "";
        bgVideo.classList.add("hidden");
        bgVideo.classList.remove("active");
      }
      const bgImage = document.getElementById("bgImage");
      if (bgImage) {
        bgImage.style.backgroundImage = `url('${url}')`;
        bgImage.classList.remove("hidden");
        bgImage.classList.add("active");
      }
    }

    const fileNameEl = document.getElementById("bgFileName");
    if (fileNameEl) fileNameEl.innerText = getRemoteBackgroundName(url);
    if (overlay) overlay.classList.add("bg-overlay-active");
    renderCustomBackgroundPreview(url);
  } else {
    materialYouEngine.revokeActiveObjectUrl();
    const bgImage = document.getElementById("bgImage");
    if (bgImage) {
      bgImage.style.backgroundImage = "";
      bgImage.classList.remove("hidden");
      bgImage.classList.add("active");
    }
    if (bgVideo) {
      bgVideo.src = "";
      bgVideo.classList.add("hidden");
      bgVideo.classList.remove("active");
    }
    if (overlay) overlay.classList.remove("bg-overlay-active");
  }
}

export function customConfirm(message, title = "Are you sure?") {
  return new Promise((resolve) => {
    const modal = document.getElementById("customDialogModal");
    const titleEl = document.getElementById("customDialogTitle");
    const messageEl = document.getElementById("customDialogMessage");
    const cancelBtn = document.getElementById("customDialogCancelBtn");
    const confirmBtn = document.getElementById("customDialogConfirmBtn");

    if (!modal || !titleEl || !messageEl || !cancelBtn || !confirmBtn) {
      return resolve(false);
    }

    titleEl.innerText = title;
    messageEl.innerText = message;
    modal.classList.add("active");
    document.body.classList.add("modal-open");

    modal.setAttribute("aria-labelledby", titleEl.id);
    const cleanup = () => {
      modal.classList.remove("active");
      releaseFocus();
      if (!document.querySelector(".modal.active")) {
        document.body.classList.remove("modal-open");
      }
      cancelBtn.removeEventListener("click", onCancel);
      confirmBtn.removeEventListener("click", onConfirm);
    };

    const onCancel = () => {
      cleanup();
      resolve(false);
    };

    const onConfirm = () => {
      cleanup();
      resolve(true);
    };

    const releaseFocus = focusDialog(modal, cancelBtn, onCancel);
    cancelBtn.addEventListener("click", onCancel);
    confirmBtn.addEventListener("click", onConfirm);
  });
}

window.addEventListener("0fluff-save-error", (event) => {
  showToast("Changes could not be saved. " + event.detail, "error");
});

export function showToast(message, type = "info", duration = 3000) {
  const container = document.getElementById("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerText = message;
  container.appendChild(toast);

  requestAnimationFrame(() => toast.classList.add("show"));

  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 300);
  }, duration);
}

export function renderEngineSelectionList() {
  const container = document.getElementById("engineSelectionList");
  if (!container) return;

  const parentCategory = container.closest(".category-panel");
  if (parentCategory) parentCategory.style.display = "";

  container.innerHTML = "";

  const settings = store.getState().settings || {};
  const enabledNames =
    settings.enabledEngines || searchEngines.map((e) => e.name);
  const custom = settings.customEngines || [];

  searchEngines.forEach((engine) => {
    const item = document.createElement("div");
    item.className = "engine-list-item";

    const left = document.createElement("div");
    left.className = "engine-item-left";

    const iconSpan = document.createElement("span");
    iconSpan.className = "engine-icon";
    iconSpan.innerHTML = engine.icon;

    const nameSpan = document.createElement("span");
    nameSpan.className = "engine-item-name";
    nameSpan.textContent = engine.name;

    left.appendChild(iconSpan);
    left.appendChild(nameSpan);

    const actions = document.createElement("div");
    actions.className = "engine-item-actions";

    const showDropdown = settings.showEngineDropdown !== false;
    const checkbox = document.createElement("input");
    checkbox.type = showDropdown ? "checkbox" : "radio";
    if (showDropdown) checkbox.setAttribute("role", "switch");
    if (!showDropdown) checkbox.name = "defaultEngineRadio";
    checkbox.checked = showDropdown
      ? enabledNames.includes(engine.name)
      : (settings.searchEngine || "Google") === engine.name;
    checkbox.setAttribute(
      "aria-label",
      showDropdown
        ? `Enable ${engine.name}`
        : `Set ${engine.name} as the default search engine`,
    );

    checkbox.addEventListener("change", () => {
      if (!showDropdown) {
        autoSaveSettings({ searchEngine: engine.name });
        renderEngineSelectionList();
        renderEngineDropdown();
        return;
      }
      const currentEnabled =
        store.getState().settings?.enabledEngines ||
        searchEngines.map((e) => e.name);
      let updated;
      if (checkbox.checked) {
        updated = [...new Set([...currentEnabled, engine.name])];
      } else {
        if (
          currentEnabled.length <= 1 &&
          (store.getState().settings?.customEngines || []).length === 0
        ) {
          checkbox.checked = true;
          return showToast(
            "At least one search engine must remain active.",
            "error",
          );
        }
        updated = currentEnabled.filter((n) => n !== engine.name);
      }
      autoSaveSettings({ enabledEngines: updated });
      renderEngineDropdown();
    });

    if (showDropdown) {
      const switchLabel = document.createElement("label");
      switchLabel.className = "switch";
      const track = document.createElement("span");
      track.className = "switch-track";
      track.setAttribute("aria-hidden", "true");
      const thumb = document.createElement("span");
      thumb.className = "switch-thumb";
      const check = document.createElement("span");
      check.className = "icon-mask icon-check";
      thumb.appendChild(check);
      track.appendChild(thumb);
      switchLabel.append(checkbox, track);
      actions.appendChild(switchLabel);
    } else {
      actions.appendChild(checkbox);
    }
    item.appendChild(left);
    item.appendChild(actions);
    container.appendChild(item);
  });

  custom.forEach((eng) => {
    const item = document.createElement("div");
    item.className = "engine-list-item";

    const left = document.createElement("div");
    left.className = "engine-item-left";

    const iconSpan = document.createElement("span");
    iconSpan.className = "engine-icon";
    iconSpan.innerHTML = GENERIC_SEARCH_ICON;

    const nameSpan = document.createElement("span");
    nameSpan.className = "engine-item-name";
    nameSpan.textContent = eng.name;

    left.appendChild(iconSpan);
    left.appendChild(nameSpan);

    const actions = document.createElement("div");
    actions.className = "engine-item-actions";

    const delBtn = document.createElement("button");
    delBtn.className = "engine-delete-btn";
    delBtn.title = "Delete custom engine";
    delBtn.innerHTML = `<span class="icon-mask icon-delete" style="width:16px; height:16px;"></span>`;

    delBtn.addEventListener("click", () => {
      const updated = (store.getState().settings?.customEngines || []).filter(
        (c) => c.id !== eng.id,
      );
      autoSaveSettings({ customEngines: updated });
      renderEngineSelectionList();
      renderEngineDropdown();
      showToast("Custom engine deleted", "info");
    });

    actions.appendChild(delBtn);
    item.appendChild(left);
    item.appendChild(actions);
    container.appendChild(item);
  });
}

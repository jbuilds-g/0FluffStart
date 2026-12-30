import { scrollBehavior } from "./utils.js";
import "./main.js";
import { autoSaveSettings, setCustomSelectValue } from "./ui.js";
import { store } from "./store.js";
import { renderLinkManager } from "./links.js";
import { initSettingsPageSearch } from "./settings-search.js";
import { searchEngines } from "./search.js";
import { APP_VERSION } from "./version.js";

const CHEVRON_ICON_SVG =
  '<svg class="picker-arrow-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

function addVerticalScrollControls(list) {
  const frame = document.createElement("div");
  frame.className = "vertical-scroll-frame";
  list.before(frame);
  frame.appendChild(list);

  const label = list.getAttribute("aria-label") || "engine list";
  const makeArrow = (side, direction) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vertical-scroll-arrow scroll-" + side;
    button.setAttribute("aria-label", "Scroll " + label + " " + side);
    button.innerHTML = CHEVRON_ICON_SVG;
    button.hidden = true;
    button.addEventListener("click", () => {
      list.scrollBy({
        top: direction * Math.max(1, list.clientHeight - 48),
        behavior: scrollBehavior(),
      });
    });
    frame.appendChild(button);
    return button;
  };

  const up = makeArrow("up", -1);
  const down = makeArrow("down", 1);
  const update = () => {
    const height = list.clientHeight;
    up.hidden = !height || list.scrollTop <= 1;
    down.hidden = !height || list.scrollHeight - height - list.scrollTop <= 1;
    list.classList.toggle("fade-top", !up.hidden);
    list.classList.toggle("fade-bottom", !down.hidden);
  };
  list.addEventListener("scroll", update, { passive: true });
  new ResizeObserver(update).observe(list);
  new MutationObserver(update).observe(list, {
    childList: true,
    subtree: true,
  });
  update();
}

document.addEventListener("DOMContentLoaded", async () => {
  const controlStyles = document.createElement("link");
  controlStyles.rel = "stylesheet";
  controlStyles.href = "css/settings-controls.css";
  document.head.appendChild(controlStyles);

  document.documentElement.classList.add("settings-page");

  const isMobileDevice =
    navigator.userAgentData?.mobile === true ||
    /Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent,
    ) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  document.documentElement.classList.toggle(
    "settings-mobile-context",
    isMobileDevice,
  );
  document.documentElement.classList.toggle(
    "settings-desktop-context",
    !isMobileDevice,
  );

  const footerVersion = document.querySelector(
    ".settings-page-footer [data-version]",
  );
  if (footerVersion) footerVersion.textContent = `v${APP_VERSION}`;

  const scrollAnchor = document.createElement("button");
  scrollAnchor.type = "button";
  scrollAnchor.id = "settingsModalScrollAnchor";
  scrollAnchor.className = "settings-modal-scroll-anchor hidden";
  scrollAnchor.setAttribute("aria-label", "Return upward");
  scrollAnchor.innerHTML =
    '<span class="icon-mask icon-arrow-up" aria-hidden="true"></span>';
  document.body.appendChild(scrollAnchor);

  const scrollAnchorStyle = document.createElement("style");
  scrollAnchorStyle.textContent = `
    html.settings-page .settings-modal-scroll-anchor {
      position:fixed !important;
      right:calc(36px + env(safe-area-inset-right)) !important;
      bottom:96px !important;
      z-index:90 !important;
      display:inline-flex !important;
      align-items:center !important;
      justify-content:center !important;
      width:40px !important;
      height:40px !important;
      min-width:40px !important;
      min-height:40px !important;
      padding:0 !important;
      opacity:1 !important;
      pointer-events:auto !important;
      visibility:visible !important;
    }
    html.settings-page .settings-modal-scroll-anchor.hidden {
      display:none !important;
    }
    @media (max-width:900px) {
      html.settings-page .settings-modal-scroll-anchor {
        right:calc(16px + env(safe-area-inset-right)) !important;
        bottom:calc(120px + env(safe-area-inset-bottom)) !important;
      }
    }

    html.settings-page body.material-you .settings-modal-scroll-anchor {
      width: 38px !important;
      height: 38px !important;
      min-width: 38px !important;
      min-height: 38px !important;
      border: none !important;
      border-radius: 19px !important;
      background: var(--md-sys-color-secondary-container) !important;
      color: var(--md-sys-color-on-secondary-container) !important;
      box-shadow: var(--md-sys-elevation-level2-shadow) !important;
      transition:
        opacity 200ms
          var(--md-sys-motion-effects-default, cubic-bezier(0.2, 0, 0, 1)),
        border-radius 280ms
          var(--md-sys-motion-effects-default, cubic-bezier(0.2, 0, 0, 1)),
        transform 320ms
          var(--md-sys-motion-spatial-default, cubic-bezier(0.34, 1.45, 0.64, 1)),
        background-color 220ms
          var(--md-sys-motion-effects-default, cubic-bezier(0.2, 0, 0, 1)),
        color 220ms
          var(--md-sys-motion-effects-default, cubic-bezier(0.2, 0, 0, 1)),
        box-shadow 220ms
          var(--md-sys-motion-effects-default, cubic-bezier(0.2, 0, 0, 1)) !important;
    }
    html.settings-page body.material-you .settings-modal-scroll-anchor:hover {
      background: var(--md-sys-color-primary) !important;
      color: var(--md-sys-color-on-primary) !important;
      border-radius: 13px !important;
      box-shadow: var(--md-sys-elevation-level3-shadow) !important;
      transform: scale(1.06) !important;
    }
    html.settings-page body.material-you .settings-modal-scroll-anchor:active {
      border-radius: 10px !important;
      transform: scale(0.94) !important;
    }
    html.settings-page body.material-you .settings-modal-scroll-anchor.hidden {
      opacity: 0 !important;
      pointer-events: none !important;
      transform: translateY(10px) scale(0.85) !important;
    }
    html.settings-page body.material-you .settings-modal-scroll-anchor:focus-visible {
      outline: 2px solid var(--md-sys-color-primary) !important;
      outline-offset: 2px !important;
    }
  `;
  document.head.appendChild(scrollAnchorStyle);

  const updateSettingsScrollAnchor = () => {
    scrollAnchor.classList.toggle("hidden", window.scrollY <= 360);
  };
  window.addEventListener("scroll", updateSettingsScrollAnchor, {
    passive: true,
  });
  scrollAnchor.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  });
  updateSettingsScrollAnchor();

  const backgroundPreviewCard = document.getElementById("bgPreviewCard");
  const backgroundPreviewModal = document.getElementById(
    "customBackgroundPreviewModal",
  );
  const backgroundPreviewClose = document.getElementById(
    "customBackgroundPreviewClose",
  );
  const backgroundFullImage = document.getElementById(
    "customBackgroundFullImage",
  );
  const backgroundFullVideo = document.getElementById(
    "customBackgroundFullVideo",
  );

  const closeBackgroundPreview = () => {
    if (!backgroundPreviewModal) return;
    backgroundPreviewModal.classList.add("hidden");
    backgroundPreviewModal.setAttribute("aria-hidden", "true");
    backgroundPreviewModal.classList.remove("is-video-preview");
    backgroundFullImage?.classList.add("hidden");
    backgroundFullVideo?.classList.add("hidden");
    if (backgroundFullVideo) {
      backgroundFullVideo.pause();
      backgroundFullVideo.removeAttribute("src");
      backgroundFullVideo.load();
    }
    document.body.classList.remove("modal-open");
  };

  const openBackgroundPreview = () => {
    if (!backgroundPreviewCard || !backgroundPreviewModal) return;

    const previewImage = document.getElementById("bgPreviewImage");
    const previewVideo = document.getElementById("bgPreviewVideo");
    const activeMedia =
      previewImage && !previewImage.classList.contains("hidden")
        ? previewImage
        : previewVideo && !previewVideo.classList.contains("hidden")
          ? previewVideo
          : null;

    if (!activeMedia?.src) return;

    backgroundFullImage?.classList.add("hidden");
    backgroundFullVideo?.classList.add("hidden");

    const isVideoPreview = activeMedia === previewVideo;
    backgroundPreviewModal.classList.toggle("is-video-preview", isVideoPreview);

    if (activeMedia === previewImage && backgroundFullImage) {
      backgroundFullImage.src = activeMedia.src;
      backgroundFullImage.classList.remove("hidden");
    } else if (backgroundFullVideo) {
      backgroundFullVideo.src = activeMedia.src;
      backgroundFullVideo.preload = "metadata";
      backgroundFullVideo.classList.remove("hidden");
      backgroundFullVideo.play().catch(() => {});
    }

    backgroundPreviewModal.classList.remove("hidden");
    backgroundPreviewModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    backgroundPreviewClose?.focus();
  };

  if (backgroundPreviewCard) {
    backgroundPreviewCard.setAttribute("role", "button");
    backgroundPreviewCard.setAttribute("tabindex", "0");
    backgroundPreviewCard.setAttribute(
      "aria-label",
      "Open full custom background preview",
    );
    backgroundPreviewCard.addEventListener("click", openBackgroundPreview);
    backgroundPreviewCard.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openBackgroundPreview();
      }
    });
  }

  backgroundPreviewClose?.addEventListener("click", closeBackgroundPreview);
  backgroundPreviewModal?.addEventListener("click", (event) => {
    if (event.target === backgroundPreviewModal) closeBackgroundPreview();
  });
  document.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      backgroundPreviewModal &&
      !backgroundPreviewModal.classList.contains("hidden")
    ) {
      closeBackgroundPreview();
    }
  });

  const nav = document.querySelector(".settings-section-nav");
  const sections = Array.from(document.querySelectorAll(".settings-section"));
  if (!nav || !sections.length) return;

  const navLinks = Array.from(nav.querySelectorAll("a[href^='#']"));
  const setActiveSection = (id) => {
    navLinks.forEach((link) => {
      const active = link.getAttribute("href") === `#${id}`;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };

  const updateFromHash = () => {
    const id = window.location.hash.slice(1);
    setActiveSection(
      id && sections.some((section) => section.id === id) ? id : sections[0].id,
    );
  };

  navLinks.forEach((link) => {
    link.addEventListener("click", () => {
      const id = link.getAttribute("href")?.slice(1);
      if (id) setActiveSection(id);
    });
  });

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) setActiveSection(visible.target.id);
    },
    { rootMargin: "-96px 0px -55% 0px", threshold: [0.05, 0.2, 0.5] },
  );
  sections.forEach((section) => observer.observe(section));

  const engineSelectionList = document.getElementById("engineSelectionList");
  if (engineSelectionList) {
    let engineListScrollIntent = false;

    engineSelectionList.addEventListener("pointerdown", () => {
      engineListScrollIntent = true;
    });

    engineSelectionList.addEventListener("pointerleave", () => {
      engineListScrollIntent = false;
    });

    engineSelectionList.addEventListener(
      "wheel",
      (event) => {
        if (engineListScrollIntent || event.ctrlKey || event.deltaY === 0) {
          return;
        }

        const deltaMultiplier =
          event.deltaMode === WheelEvent.DOM_DELTA_LINE
            ? 16
            : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
              ? window.innerHeight
              : 1;

        event.preventDefault();
        window.scrollBy({
          top: event.deltaY * deltaMultiplier,
          behavior: "auto",
        });
      },
      { passive: false },
    );
  }

  const syncScrollbarTheme = () => {
    const styles = getComputedStyle(document.body);
    const accent = styles.getPropertyValue("--accent").trim();
    const card = styles.getPropertyValue("--card").trim();
    if (!accent || !card) return;

    const root = document.documentElement;
    root.style.setProperty(
      "--settings-scrollbar-thumb",
      `color-mix(in srgb, ${accent} 58%, ${card})`,
    );
    root.style.setProperty(
      "--settings-scrollbar-thumb-hover",
      `color-mix(in srgb, ${accent} 78%, ${card})`,
    );
  };

  const scrollbarThemeObserver = new MutationObserver(() => {
    syncScrollbarTheme();
  });

  scrollbarThemeObserver.observe(document.body, {
    attributes: true,
    attributeFilter: ["class", "style"],
  });

  const themePreviewColors = {
    dark: ["#000000", "#141418", "#00aaff"],
    amoled: ["#000000", "#000000", "#ffffff"],
    light: ["#f2f2f7", "#ffffff", "#007aff"],
    cyberpunk: ["#050505", "#121212", "#f0e600"],
    sunset: ["#2d1b2e", "#442646", "#ef476f"],
    forest: ["#1a2f1a", "#2d4c2d", "#c3e6c3"],
    paper: ["#f9f7f2", "#ffffff", "#222222"],
    luminous: ["#0f172a", "#1e293b", "#38bdf8"],
    nord: ["#2e3440", "#3b4252", "#88c0d0"],
    dracula: ["#282a36", "#44475a", "#bd93f9"],
    retro: ["#0d0202", "#1a0505", "#ffb000"],
    rose: ["#191724", "#1f1d2e", "#ebbcba"],
    "night-glow": ["#000000", "#0a0a0a", "#ffffff"],
    heatwave: ["#1f0a00", "#2d0f02", "#ff4500"],
    slate: ["#1a1a1a", "#252525", "#ffd700"],
    "toxic-tide": ["#041614", "#09201d", "#2fbfa2"],
    "evergreen-archive": ["#1a2416", "#253321", "#d9c588"],
  };

  const setupVisualPicker = (selectId, previewBuilder) => {
    const picker = document.getElementById(selectId);
    if (!picker) return;

    picker.classList.add("clock-style-picker");
    picker.setAttribute("role", "radiogroup");
    picker.setAttribute(
      "aria-label",
      picker.dataset.label ||
        picker
          .closest(".setting-row")
          ?.querySelector("h3")
          ?.textContent.trim() ||
        "Settings option",
    );
    picker
      .querySelector(".select-trigger")
      ?.setAttribute("aria-hidden", "true");

    const dropdown = picker.querySelector(".select-dropdown");
    dropdown?.classList.remove("hidden");
    dropdown?.removeAttribute("role");

    if (
      dropdown &&
      [
        "themeSelect",
        "clockStyleSelect",
        "searchBarLayoutSelect",
        "suggestProviderSelect",
      ].includes(selectId)
    ) {
      picker.classList.add("scrollable-picker");
      const makeArrow = (side, direction) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "picker-arrow picker-arrow-" + side;
        button.setAttribute(
          "aria-label",
          "Scroll " + picker.getAttribute("aria-label") + " " + side,
        );
        button.innerHTML = CHEVRON_ICON_SVG;
        button.addEventListener("click", () => {
          dropdown.scrollBy({
            left: direction * Math.max(1, dropdown.clientWidth - 48),
            behavior: scrollBehavior(),
          });
        });
        picker.appendChild(button);
        return button;
      };
      const left = makeArrow("left", -1);
      const right = makeArrow("right", 1);
      const updateEdges = () => {
        left.hidden = dropdown.scrollLeft <= 1;
        right.hidden =
          dropdown.scrollWidth - dropdown.clientWidth - dropdown.scrollLeft <=
          1;
        dropdown.classList.toggle("fade-left", !left.hidden);
        dropdown.classList.toggle("fade-right", !right.hidden);
      };
      dropdown.addEventListener("scroll", updateEdges, { passive: true });
      new ResizeObserver(updateEdges).observe(dropdown);
      updateEdges();
    }

    const options = Array.from(picker.querySelectorAll(".select-option"));
    options.forEach((option) => {
      const label = option.textContent.trim();
      const preview = previewBuilder(option, label);
      const labelEl = document.createElement("span");
      labelEl.className = "settings-clock-label";
      labelEl.textContent = label;
      option.replaceChildren(preview, labelEl);
      option.removeAttribute("aria-selected");
      option.setAttribute("role", "radio");
      option.setAttribute("tabindex", "0");
      option.setAttribute("aria-label", label);
      option.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          option.click();
          return;
        }
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const index = options.indexOf(option);
        const next =
          event.key === "ArrowRight"
            ? (index + 1) % options.length
            : (index - 1 + options.length) % options.length;
        options[next]?.focus({ preventScroll: true });
        options[next]?.scrollIntoView({
          behavior: scrollBehavior(),
          block: "nearest",
          inline: "center",
        });
      });
    });

    const syncSelection = () => {
      const value = picker.dataset.value;
      options.forEach((option) =>
        option.setAttribute(
          "aria-checked",
          option.dataset.value === value ? "true" : "false",
        ),
      );
    };
    picker.addEventListener("change", syncSelection);
    syncSelection();
  };

  const buildThemePreviewGradient = (colors) => {
    const [base, secondary, accent, extra] = colors;
    const fallback = base || "#141418";
    const glowA = secondary || accent || fallback;
    const glowB = accent || secondary || fallback;
    const glowC = extra || glowA || fallback;

    return [
      `radial-gradient(circle at 22% 50%, ${glowA} 0%, transparent 62%)`,
      `radial-gradient(circle at 78% 50%, ${glowB} 0%, transparent 62%)`,
      `radial-gradient(circle at 50% 50%, ${glowC} 0%, transparent 72%)`,
      `linear-gradient(135deg, ${fallback}, ${fallback})`,
    ].join(", ");
  };

  const createThemePreview = (option) => {
    const value = option.dataset.value || "dark";
    const colors = themePreviewColors[value] || themePreviewColors.dark;
    const preview = document.createElement("span");
    preview.className = "settings-clock-preview settings-theme-preview";
    preview.setAttribute("aria-hidden", "true");
    preview.style.background = buildThemePreviewGradient(colors);
    return preview;
  };

  setupVisualPicker("themeSelect", createThemePreview);

  setupVisualPicker("searchBarLayoutSelect", (option) => {
    const preview = document.createElement("span");
    const layout = option.dataset.value || "unified";
    preview.className = `settings-clock-preview settings-searchbar-preview settings-searchbar-preview-${layout}`;
    preview.setAttribute("aria-hidden", "true");
    preview.innerHTML = `
      <span class="searchbar-mock-engine">G</span>
      <span class="searchbar-mock-input"></span>
      <span class="searchbar-mock-submit"><span class="icon-mask icon-search"></span></span>
    `;
    return preview;
  });

  const providerPicker = document.getElementById("suggestProviderSelect");
  if (providerPicker) {
    providerPicker.dataset.label = "Suggestion Provider";
  }

  setupVisualPicker("suggestProviderSelect", (option) => {
    const value = option.dataset.value;
    const name = value === "auto" ? "Browser Default" : value;
    const engine = searchEngines.find((item) => item.name === name);
    const preview = document.createElement("span");
    preview.className = "settings-clock-preview settings-provider-preview";
    preview.setAttribute("aria-hidden", "true");
    preview.innerHTML =
      engine?.icon || '<span class="icon-mask icon-search"></span>';
    return preview;
  });

  const themeSelect = document.getElementById("themeSelect");
  const modeToggle = document.getElementById("materialYouToggle");
  const styles = document.getElementById("materialYouStyles");
  const themeHelp = document.getElementById("themePickerHelp");
  const regularThemeHelp = themeHelp.textContent;
  const themeOptions = Array.from(
    themeSelect.querySelectorAll(".select-option"),
  );
  const regularTheme = (settings) => {
    const value =
      settings.theme === "material-you"
        ? settings.previousTheme
        : settings.theme;
    return themeOptions.some((option) => option.dataset.value === value)
      ? value
      : "dark";
  };

  const materialStyle = (settings) => {
    if (["natural", "expressive"].includes(settings.materialYouStyle))
      return settings.materialYouStyle;
    return settings.theme === "material-you" ? "expressive" : "natural";
  };

  const materialColorMode = (settings) =>
    ["system", "light", "dark", "amoled"].includes(settings.materialYouMode)
      ? settings.materialYouMode
      : "dark";

  const BASIC_PRESET_HEXES = [
    "#3b82f6", // Blue
    "#10b981", // Emerald
    "#8b5cf6", // Violet
    "#f59e0b", // Amber
    "#ef4444", // Coral
    "#ec4899", // Rose
  ];

  const wallpaperSwatches = document.getElementById(
    "materialWallpaperSwatches",
  );
  const basicSwatches = document.getElementById("materialBasicSwatches");
  const customColorInput = document.getElementById("materialCustomColor");
  const customColorLabel = document.querySelector(".material-swatch-custom");
  const paletteHint = document.getElementById("materialPaletteHint");
  const paletteScroller = document.getElementById("materialPaletteScroller");
  const paletteTabs = Array.from(
    document.querySelectorAll(".material-palette-tab"),
  );
  let activePaletteTab = null;
  let customColorTimer = null;

  const getActiveSwatchRow = () =>
    activePaletteTab === "basic" ? basicSwatches : wallpaperSwatches;

  const makePaletteArrow = (side, direction) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "picker-arrow picker-arrow-" + side;
    button.setAttribute("aria-label", `Scroll color palettes ${side}`);
    button.innerHTML = CHEVRON_ICON_SVG;
    button.hidden = true;
    button.addEventListener("click", () => {
      const row = getActiveSwatchRow();
      row.scrollBy({
        left: direction * Math.max(56, row.clientWidth - 48),
        behavior: scrollBehavior(),
      });
    });
    paletteScroller.appendChild(button);
    return button;
  };
  const paletteArrowLeft = makePaletteArrow("left", -1);
  const paletteArrowRight = makePaletteArrow("right", 1);

  const updatePaletteArrows = () => {
    const row = getActiveSwatchRow();
    paletteArrowLeft.hidden = row.scrollLeft <= 1;
    paletteArrowRight.hidden =
      row.scrollWidth - row.clientWidth - row.scrollLeft <= 1;
  };
  wallpaperSwatches.addEventListener("scroll", updatePaletteArrows, {
    passive: true,
  });
  basicSwatches.addEventListener("scroll", updatePaletteArrows, {
    passive: true,
  });
  new ResizeObserver(updatePaletteArrows).observe(paletteScroller);

  const setPaletteTab = (tab) => {
    activePaletteTab = tab;
    for (const btn of paletteTabs) {
      btn.setAttribute("aria-selected", String(btn.dataset.paletteTab === tab));
    }
    wallpaperSwatches.hidden = tab !== "wallpaper";
    basicSwatches.hidden = tab !== "basic";
    if (paletteHint) {
      paletteHint.textContent =
        tab === "basic"
          ? "Choose a preset or custom color"
          : "Extracted from your background";
    }
    requestAnimationFrame(updatePaletteArrows);
  };

  const makeSwatchButton = (palette, label, checked, onClick) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "material-swatch";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(checked));
    btn.setAttribute("aria-label", label);
    btn.style.setProperty(
      "--swatch-primary",
      palette["--md-sys-color-primary"],
    );
    btn.style.setProperty(
      "--swatch-secondary",
      palette["--md-sys-color-secondary"],
    );
    btn.style.setProperty(
      "--swatch-tertiary",
      palette["--md-sys-color-tertiary"],
    );
    btn.innerHTML =
      '<span class="icon-mask icon-check" aria-hidden="true"></span>';
    btn.addEventListener("click", onClick);
    return btn;
  };

  const syncPaletteSwatches = async (settings) => {
    const { generateMaterialYouPalette, seedsFromHex } = await import(
      "./material-you-engine.js"
    );
    const seedPref = settings.materialYouSeed || {
      source: "wallpaper",
      index: 0,
    };
    const mode =
      materialColorMode(settings) === "system"
        ? window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : materialColorMode(settings);
    const style = materialStyle(settings);

    const candidates =
      Array.isArray(settings.materialYouCandidates) &&
      settings.materialYouCandidates.length
        ? settings.materialYouCandidates
        : [
            {
              primaryHue: 210,
              secondaryHue: 242,
              tertiaryHue: 278,
              chroma: 0.13,
            },
          ];

    wallpaperSwatches.innerHTML = "";
    candidates.forEach((seeds, index) => {
      const p = generateMaterialYouPalette(seeds, mode, style);
      const isSelected =
        seedPref.source === "wallpaper" && (seedPref.index ?? 0) === index;
      wallpaperSwatches.appendChild(
        makeSwatchButton(
          p,
          `Wallpaper palette ${index + 1}`,
          isSelected,
          () => {
            autoSaveSettings({
              materialYouSeed: { source: "wallpaper", index },
            });
          },
        ),
      );
    });

    basicSwatches
      .querySelectorAll(".material-swatch")
      .forEach((el) => el.remove());
    BASIC_PRESET_HEXES.forEach((hex) => {
      const p = generateMaterialYouPalette(seedsFromHex(hex), mode, style);
      const isSelected =
        seedPref.source === "preset" &&
        seedPref.hex?.toLowerCase() === hex.toLowerCase();
      basicSwatches.appendChild(
        makeSwatchButton(p, `Preset color ${hex}`, isSelected, () => {
          autoSaveSettings({ materialYouSeed: { source: "preset", hex } });
        }),
      );
    });

    const isCustom = seedPref.source === "custom" && Boolean(seedPref.hex);
    customColorLabel.dataset.active = String(isCustom);
    if (isCustom) {
      customColorInput.value = seedPref.hex;
      const customPalette = generateMaterialYouPalette(
        seedsFromHex(seedPref.hex),
        mode,
        style,
      );
      customColorLabel.style.setProperty(
        "--swatch-custom",
        customPalette["--md-sys-color-primary"],
      );
    }

    if (activePaletteTab === null) {
      setPaletteTab(
        seedPref.source === "preset" || seedPref.source === "custom"
          ? "basic"
          : "wallpaper",
      );
    } else {
      requestAnimationFrame(updatePaletteArrows);
    }
  };

  for (const btn of paletteTabs) {
    btn.addEventListener("click", () => setPaletteTab(btn.dataset.paletteTab));
  }
  customColorInput.addEventListener("input", (event) => {
    const hex = event.target.value;
    if (customColorTimer) clearTimeout(customColorTimer);
    customColorTimer = setTimeout(() => {
      autoSaveSettings({ materialYouSeed: { source: "custom", hex } });
    }, 100);
  });

  const syncThemeControls = (settings) => {
    const enabled = settings.theme === "material-you";
    modeToggle.checked = enabled;
    styles.hidden = !enabled;
    styles.querySelector(
      `input[name="materialYouStyle"][value="${materialStyle(settings)}"]`,
    ).checked = true;
    styles.querySelector(
      `input[name="materialYouMode"][value="${materialColorMode(settings)}"]`,
    ).checked = true;
    themeHelp.textContent = enabled
      ? "Turn off Material You below to choose a theme."
      : regularThemeHelp;
    setCustomSelectValue("themeSelect", regularTheme(settings));
    for (const option of themeOptions) {
      option.setAttribute("aria-disabled", String(enabled));
      option.tabIndex = enabled ? -1 : 0;
    }
    if (enabled) syncPaletteSwatches(settings);
  };

  modeToggle.addEventListener("change", () => {
    const settings = store.getState().settings;
    const previousTheme = regularTheme(settings);
    autoSaveSettings({
      previousTheme,
      theme: modeToggle.checked ? "material-you" : previousTheme,
      materialYouStyle: materialStyle(settings),
      materialYouMode: materialColorMode(settings),
    });
  });
  styles.addEventListener("change", (event) => {
    if (modeToggle.checked && event.target.name === "materialYouStyle") {
      autoSaveSettings({ materialYouStyle: event.target.value });
    } else if (modeToggle.checked && event.target.name === "materialYouMode") {
      autoSaveSettings({ materialYouMode: event.target.value });
    }
  });
  themeSelect.addEventListener("change", () => {
    if (!modeToggle.checked)
      autoSaveSettings({ theme: themeSelect.dataset.value });
  });

  const clockPreviewOptions = [];

  const formatPreviewTime = (date, settings) => {
    const format = settings.clockFormat || "24h";
    const showSeconds = settings.showSeconds !== false;
    let hours = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, "0");
    const seconds = String(date.getSeconds()).padStart(2, "0");
    let suffix = "";

    if (format === "12h") {
      suffix = hours >= 12 ? " PM" : " AM";
      hours = hours % 12 || 12;
    } else {
      hours = String(hours).padStart(2, "0");
    }

    return `${showSeconds ? `${hours}:${minutes}:${seconds}` : `${hours}:${minutes}`}${suffix}`;
  };

  const updateClockStylePreviews = (
    settings = store.getState().settings || {},
  ) => {
    if (!clockPreviewOptions.length) return;
    const time = formatPreviewTime(new Date(), settings);
    clockPreviewOptions.forEach((preview) => {
      preview.textContent = time;
    });
  };

  setupVisualPicker("clockStyleSelect", (option) => {
    const preview = document.createElement("span");
    preview.className = `clock clock-style-${option.dataset.value || "default"} settings-clock-preview`;
    preview.setAttribute("aria-hidden", "true");
    clockPreviewOptions.push(preview);
    return preview;
  });

  await store.init();
  renderLinkManager();

  store.subscribe((prevState, currentState) => {
    if (prevState.settings !== currentState.settings) {
      syncScrollbarTheme();
      syncThemeControls(currentState.settings || {});
      updateClockStylePreviews(currentState.settings || {});
    }
    if (
      prevState.links !== currentState.links ||
      prevState.expandedFolderIds !== currentState.expandedFolderIds
    ) {
      renderLinkManager();
    }
  });

  syncScrollbarTheme();
  syncThemeControls(store.getState().settings);
  updateClockStylePreviews();
  window.setInterval(() => updateClockStylePreviews(), 1000);
  initSettingsPageSearch();
  document
    .querySelectorAll(".engine-selection-list, .settings-search-results")
    .forEach(addVerticalScrollControls);

  const overlay = document.getElementById("bgOverlay");
  overlay?.classList.remove("bg-overlay-active");

  updateFromHash();
  window.addEventListener("hashchange", updateFromHash);
});

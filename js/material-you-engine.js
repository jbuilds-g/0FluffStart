/**
 * @fileoverview Material You dynamic OKLCH multi-seed theming engine.
 *
 * Execution Flow:
 * Media Source (File / Blob / URL)
 *   └─> Render frame to 48x48 Canvas Context
 *         └─> Quantize chroma-weighted hue clusters (Primary / Secondary / Tertiary)
 *               └─> Map perceptual OKLCH tones with WCAG AA contrast checks
 *                     └─> Apply M3 Expressive tokens & legacy palette variables to DOM & Storage
 */

import { store } from "./store.js";

/** Default Hue angle (blue-slate) applied when no media is active. */
const DEFAULT_HUE = 210;

/** Default expressive chroma for fallback palettes. */
const DEFAULT_CHROMA = 0.13;

/** Offscreen sampling dimension for quantized color extraction. */
const SAMPLE_SIZE = 48;

/** Debounce delay (ms) to avoid layout thrashing during video frame seeks. */
const VIDEO_SEEK_DEBOUNCE_MS = 150;

/** CSS variables managed by the Material You engine on document.body. */
export const MATERIAL_YOU_CSS_KEYS = [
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

/**
 * @typedef {Object} AppSettings
 * @property {string} [theme] Active theme identifier (e.g. "material-you").
 * @property {string} [backgroundImage] Background mode ("indexeddb", URL, or null).
 */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeHue(hue) {
  return ((hue % 360) + 360) % 360;
}

function hueDistance(a, b) {
  const diff = Math.abs(normalizeHue(a) - normalizeHue(b));
  return diff > 180 ? 360 - diff : diff;
}

function srgbChannelToLinear(channel255) {
  const c = clamp(channel255 / 255, 0, 1);
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(linear) {
  const c = clamp(linear, 0, 1);
  const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(clamp(srgb, 0, 1) * 255);
}

/**
 * Converts 8-bit sRGB channels to OKLCH { L, C, H }.
 */
export function rgbToOklch(r, g, b) {
  const lr = srgbChannelToLinear(r);
  const lg = srgbChannelToLinear(g);
  const lb = srgbChannelToLinear(b);

  const l = Math.cbrt(
    0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb,
  );
  const m = Math.cbrt(
    0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb,
  );
  const s = Math.cbrt(
    0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb,
  );

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bLab = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const C = Math.hypot(a, bLab);
  const H = C > 1e-6 ? normalizeHue((Math.atan2(bLab, a) * 180) / Math.PI) : 0;

  return { L, C, H };
}

function oklchToLinearRgb(L, C, H) {
  const rad = (normalizeHue(H) * Math.PI) / 180;
  const a = C * Math.cos(rad);
  const bLab = C * Math.sin(rad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * bLab;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * bLab;
  const s_ = L - 0.0894841775 * a - 1.291485548 * bLab;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return {
    r: +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

function isInGamut({ r, g, b }) {
  const eps = -0.0005;
  const max = 1.0005;
  return r >= eps && r <= max && g >= eps && g <= max && b >= eps && b <= max;
}

/**
 * Converts OKLCH to a gamut-mapped sRGB hex color + linear luminance.
 */
export function oklchToHexInfo(L, C, H) {
  const clampedL = clamp(L, 0, 1);
  let low = 0;
  let high = Math.max(0, C);
  let best = oklchToLinearRgb(clampedL, 0, H);

  if (high > 0) {
    const full = oklchToLinearRgb(clampedL, high, H);
    if (isInGamut(full)) {
      best = full;
    } else {
      for (let i = 0; i < 12; i++) {
        const mid = (low + high) * 0.5;
        const candidate = oklchToLinearRgb(clampedL, mid, H);
        if (isInGamut(candidate)) {
          best = candidate;
          low = mid;
        } else {
          high = mid;
        }
      }
    }
  }

  const r = linearChannelToSrgb(best.r);
  const g = linearChannelToSrgb(best.g);
  const b = linearChannelToSrgb(best.b);
  const luminance =
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b);
  const hex =
    "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");

  return { hex, luminance };
}

function contrastRatio(lumA, lumB) {
  const bright = Math.max(lumA, lumB);
  const dark = Math.min(lumA, lumB);
  return (bright + 0.05) / (dark + 0.05);
}

/**
 * Picks an OKLCH tone that guarantees at least `minContrast` against `targetLum`.
 */
function pickContrastingTone(
  preferredL,
  chroma,
  hue,
  targetLum,
  minContrast = 4.5,
  preferLighter = true,
) {
  let L = clamp(preferredL, 0.08, 0.96);
  let info = oklchToHexInfo(L, chroma, hue);
  const step = preferLighter ? 0.025 : -0.025;

  for (let i = 0; i < 24; i++) {
    if (contrastRatio(info.luminance, targetLum) >= minContrast) {
      return info;
    }
    const nextL = clamp(L + step, 0.06, 0.98);
    if (nextL === L) break;
    L = nextL;
    info = oklchToHexInfo(L, chroma, hue);
  }

  return info;
}

/**
 * Extracts Primary, Secondary, and Tertiary seed hues from RGBA pixel data.
 * Uses a 72-bin hue histogram weighted by perceptual chroma and coverage.
 */
export function extractSeedsFromImageData(rgbaData) {
  const BIN_COUNT = 72; // 5-degree bins
  const binWeights = new Float64Array(BIN_COUNT);
  const binCos = new Float64Array(BIN_COUNT);
  const binSin = new Float64Array(BIN_COUNT);
  const binChroma = new Float64Array(BIN_COUNT);

  let chromaticWeightTotal = 0;
  let totalVisiblePixels = 0;

  for (let i = 0; i < rgbaData.length; i += 4) {
    const alpha = rgbaData[i + 3];
    if (alpha < 128) continue;

    totalVisiblePixels++;
    const r = rgbaData[i];
    const g = rgbaData[i + 1];
    const b = rgbaData[i + 2];

    const { L, C, H } = rgbToOklch(r, g, b);
    // Ignore near-black shadows, blown highlights, and near-neutral grays
    if (C < 0.032 || L < 0.1 || L > 0.95) continue;

    const weight = 0.35 + C * 3.0;
    const bin = Math.floor(H / 5) % BIN_COUNT;
    const rad = (H * Math.PI) / 180;

    binWeights[bin] += weight;
    binCos[bin] += Math.cos(rad) * weight;
    binSin[bin] += Math.sin(rad) * weight;
    binChroma[bin] += C * weight;
    chromaticWeightTotal += weight;
  }

  // Fallback for grayscale/monochrome wallpapers: neutral expressive slate
  if (
    totalVisiblePixels === 0 ||
    chromaticWeightTotal < totalVisiblePixels * 0.03
  ) {
    return {
      primaryHue: DEFAULT_HUE,
      secondaryHue: DEFAULT_HUE,
      tertiaryHue: normalizeHue(DEFAULT_HUE + 35),
      chroma: 0.025,
      isNeutral: true,
    };
  }

  // Smooth over a +/- 15 degree window to merge split clusters
  const smoothed = [];
  for (let b = 0; b < BIN_COUNT; b++) {
    let w = 0;
    let cos = 0;
    let sin = 0;
    let cSum = 0;
    for (let offset = -3; offset <= 3; offset++) {
      const idx = (b + offset + BIN_COUNT) % BIN_COUNT;
      const kernel = offset === 0 ? 1 : 1 - Math.abs(offset) * 0.2;
      w += binWeights[idx] * kernel;
      cos += binCos[idx] * kernel;
      sin += binSin[idx] * kernel;
      cSum += binChroma[idx] * kernel;
    }
    if (w > 0) {
      smoothed.push({
        bin: b,
        score: w,
        hue: normalizeHue((Math.atan2(sin, cos) * 180) / Math.PI),
        chroma: cSum / w,
      });
    }
  }

  smoothed.sort((a, b) => b.score - a.score);
  const primary = smoothed[0];
  if (!primary) {
    return {
      primaryHue: DEFAULT_HUE,
      secondaryHue: normalizeHue(DEFAULT_HUE + 30),
      tertiaryHue: normalizeHue(DEFAULT_HUE + 65),
      chroma: DEFAULT_CHROMA,
      isNeutral: false,
    };
  }

  const secondaryCandidate = smoothed.find(
    (entry) =>
      hueDistance(entry.hue, primary.hue) >= 40 &&
      entry.score >= primary.score * 0.18,
  );
  const secondaryHue = secondaryCandidate
    ? secondaryCandidate.hue
    : normalizeHue(primary.hue + 32);

  const tertiaryCandidate = smoothed.find(
    (entry) =>
      hueDistance(entry.hue, primary.hue) >= 75 &&
      hueDistance(entry.hue, secondaryHue) >= 40 &&
      entry.score >= primary.score * 0.14,
  );
  const tertiaryHue = tertiaryCandidate
    ? tertiaryCandidate.hue
    : normalizeHue(primary.hue + 68);

  return {
    primaryHue: Math.round(primary.hue),
    secondaryHue: Math.round(secondaryHue),
    tertiaryHue: Math.round(tertiaryHue),
    chroma: clamp(primary.chroma, 0.08, 0.18),
    isNeutral: false,
  };
}

/**
 * Extracts up to `maxCount` distinct seed clusters from RGBA pixel data.
 */
export function extractSeedCandidatesFromImageData(rgbaData, maxCount = 4) {
  const BIN_COUNT = 72;
  const binWeights = new Float64Array(BIN_COUNT);
  const binCos = new Float64Array(BIN_COUNT);
  const binSin = new Float64Array(BIN_COUNT);
  const binChroma = new Float64Array(BIN_COUNT);

  let chromaticWeightTotal = 0;
  let totalVisiblePixels = 0;

  for (let i = 0; i < rgbaData.length; i += 4) {
    if (rgbaData[i + 3] < 128) continue;
    totalVisiblePixels++;
    const { L, C, H } = rgbToOklch(
      rgbaData[i],
      rgbaData[i + 1],
      rgbaData[i + 2],
    );
    if (C < 0.032 || L < 0.1 || L > 0.95) continue;

    const weight = 0.35 + C * 3.0;
    const bin = Math.floor(H / 5) % BIN_COUNT;
    const rad = (H * Math.PI) / 180;
    binWeights[bin] += weight;
    binCos[bin] += Math.cos(rad) * weight;
    binSin[bin] += Math.sin(rad) * weight;
    binChroma[bin] += C * weight;
    chromaticWeightTotal += weight;
  }

  if (
    totalVisiblePixels === 0 ||
    chromaticWeightTotal < totalVisiblePixels * 0.03
  ) {
    return [
      {
        primaryHue: DEFAULT_HUE,
        secondaryHue: DEFAULT_HUE,
        tertiaryHue: normalizeHue(DEFAULT_HUE + 35),
        chroma: 0.025,
        isNeutral: true,
      },
    ];
  }

  const smoothed = [];
  for (let b = 0; b < BIN_COUNT; b++) {
    let w = 0;
    let cos = 0;
    let sin = 0;
    let cSum = 0;
    for (let offset = -3; offset <= 3; offset++) {
      const idx = (b + offset + BIN_COUNT) % BIN_COUNT;
      const kernel = offset === 0 ? 1 : 1 - Math.abs(offset) * 0.2;
      w += binWeights[idx] * kernel;
      cos += binCos[idx] * kernel;
      sin += binSin[idx] * kernel;
      cSum += binChroma[idx] * kernel;
    }
    if (w > 0) {
      smoothed.push({
        score: w,
        hue: normalizeHue((Math.atan2(sin, cos) * 180) / Math.PI),
        chroma: cSum / w,
      });
    }
  }

  smoothed.sort((a, b) => b.score - a.score);
  const picks = [];
  for (const entry of smoothed) {
    if (picks.length >= maxCount) break;
    if (picks.every((p) => hueDistance(p.hue, entry.hue) >= 42)) {
      picks.push(entry);
    }
  }

  if (!picks.length) return [extractSeedsFromImageData(rgbaData)];

  return picks.map((p, idx) => {
    const sec = picks.find((c) => hueDistance(c.hue, p.hue) >= 40);
    const ter = picks.find(
      (c) =>
        hueDistance(c.hue, p.hue) >= 75 &&
        (!sec || hueDistance(c.hue, sec.hue) >= 40),
    );
    return {
      primaryHue: Math.round(p.hue),
      secondaryHue: Math.round(
        sec ? sec.hue : normalizeHue(p.hue + 32 + idx * 8),
      ),
      tertiaryHue: Math.round(ter ? ter.hue : normalizeHue(p.hue + 68)),
      chroma: clamp(p.chroma, 0.08, 0.18),
      isNeutral: false,
    };
  });
}

/**
 * Converts a #rrggbb hex string into Material You seed hues.
 */
export function seedsFromHex(hex) {
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex.trim())) {
    return null;
  }
  const clean = hex.trim().slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const { C, H } = rgbToOklch(r, g, b);
  const isNeutral = C < 0.025;
  return {
    primaryHue: Math.round(H),
    secondaryHue: Math.round(normalizeHue(H + (isNeutral ? 0 : 32))),
    tertiaryHue: Math.round(normalizeHue(H + (isNeutral ? 35 : 68))),
    chroma: isNeutral ? 0.025 : clamp(C, 0.08, 0.18),
    isNeutral,
  };
}

/**
 * Generates a full Material 3 Expressive palette from seed hues.
 * Supports "dark", "light", and "amoled" surface modes.
 */
export function generateMaterialYouPalette(
  seeds = {},
  mode = "dark",
  style = "expressive",
) {
  const primaryHue = normalizeHue(seeds.primaryHue ?? DEFAULT_HUE);
  const secondaryHue = normalizeHue(seeds.secondaryHue ?? primaryHue + 32);
  const tertiaryHue = normalizeHue(seeds.tertiaryHue ?? primaryHue + 68);
  const isNeutral = Boolean(seeds.isNeutral);
  const isLight = mode === "light";
  const isAmoled = mode === "amoled";
  const styleChromaMultiplier = style === "natural" ? 0.55 : 1.2;

  const baseChromaScale = isNeutral
    ? 0.18
    : clamp((seeds.chroma ?? DEFAULT_CHROMA) / 0.13, 0.78, 1.22);
  const chromaScale = baseChromaScale * styleChromaMultiplier;

  // Neutral / Surface tones softly tinted with primary hue
  const surfaceLowest = isAmoled
    ? oklchToHexInfo(0, 0, primaryHue)
    : oklchToHexInfo(isLight ? 1.0 : 0.13, 0.011 * chromaScale, primaryHue);
  const surfaceBase = isAmoled
    ? oklchToHexInfo(0, 0, primaryHue)
    : oklchToHexInfo(isLight ? 0.98 : 0.16, 0.014 * chromaScale, primaryHue);
  const surfaceLow = oklchToHexInfo(
    isLight ? 0.96 : isAmoled ? 0.17 : 0.2,
    (isAmoled ? 0.01 : 0.016) * chromaScale,
    primaryHue,
  );
  const surfaceContainer = oklchToHexInfo(
    isLight ? 0.94 : isAmoled ? 0.19 : 0.22,
    (isAmoled ? 0.012 : 0.019) * chromaScale,
    primaryHue,
  );
  const surfaceHigh = oklchToHexInfo(
    isLight ? 0.91 : isAmoled ? 0.22 : 0.255,
    (isAmoled ? 0.015 : 0.023) * chromaScale,
    primaryHue,
  );
  const surfaceHighest = oklchToHexInfo(
    isLight ? 0.88 : isAmoled ? 0.26 : 0.295,
    (isAmoled ? 0.018 : 0.027) * chromaScale,
    primaryHue,
  );

  const outlineVariant = oklchToHexInfo(
    isLight ? 0.82 : 0.35,
    0.026 * chromaScale,
    primaryHue,
  );
  const outline = oklchToHexInfo(
    isLight ? 0.52 : 0.56,
    0.03 * chromaScale,
    primaryHue,
  );

  const onSurface = pickContrastingTone(
    isLight ? 0.16 : 0.92,
    0.016 * chromaScale,
    primaryHue,
    surfaceHigh.luminance,
    7.0,
    !isLight,
  );
  // Checked against surfaceHigh so muted text maintains AA on cards & hover states
  const onSurfaceVariant = pickContrastingTone(
    isLight ? 0.36 : 0.74,
    0.03 * chromaScale,
    primaryHue,
    surfaceHigh.luminance,
    4.5,
    !isLight,
  );

  // Primary Expressive Role
  const primaryChroma = isNeutral ? 0.022 : 0.142 * chromaScale;
  const primary = pickContrastingTone(
    isLight ? 0.44 : 0.78,
    primaryChroma,
    primaryHue,
    surfaceHigh.luminance,
    4.5,
    !isLight,
  );
  const onPrimary = pickContrastingTone(
    isLight ? 0.97 : 0.24,
    primaryChroma * 0.45,
    primaryHue,
    primary.luminance,
    4.5,
    isLight,
  );
  const primaryContainer = oklchToHexInfo(
    isLight ? 0.89 : 0.345,
    isNeutral ? 0.022 : 0.105 * chromaScale,
    primaryHue,
  );
  const onPrimaryContainer = pickContrastingTone(
    isLight ? 0.22 : 0.9,
    isNeutral ? 0.016 : 0.045 * chromaScale,
    primaryHue,
    primaryContainer.luminance,
    4.5,
    !isLight,
  );

  // Secondary Role
  const secondaryChroma = isNeutral ? 0.016 : 0.072 * chromaScale;
  const secondary = pickContrastingTone(
    isLight ? 0.46 : 0.77,
    secondaryChroma,
    secondaryHue,
    surfaceHigh.luminance,
    4.5,
    !isLight,
  );
  const onSecondary = pickContrastingTone(
    isLight ? 0.97 : 0.24,
    secondaryChroma * 0.45,
    secondaryHue,
    secondary.luminance,
    4.5,
    isLight,
  );
  const secondaryContainer = oklchToHexInfo(
    isLight ? 0.9 : 0.32,
    isNeutral ? 0.018 : 0.055 * chromaScale,
    secondaryHue,
  );
  const onSecondaryContainer = pickContrastingTone(
    isLight ? 0.24 : 0.9,
    isNeutral ? 0.014 : 0.032 * chromaScale,
    secondaryHue,
    secondaryContainer.luminance,
    4.5,
    !isLight,
  );

  // Tertiary Expressive Role
  const tertiaryChroma = isNeutral ? 0.024 : 0.115 * chromaScale;
  const tertiary = pickContrastingTone(
    isLight ? 0.45 : 0.79,
    tertiaryChroma,
    tertiaryHue,
    surfaceHigh.luminance,
    4.5,
    !isLight,
  );
  const onTertiary = pickContrastingTone(
    isLight ? 0.97 : 0.24,
    tertiaryChroma * 0.45,
    tertiaryHue,
    tertiary.luminance,
    4.5,
    isLight,
  );
  const tertiaryContainer = oklchToHexInfo(
    isLight ? 0.89 : 0.335,
    isNeutral ? 0.02 : 0.088 * chromaScale,
    tertiaryHue,
  );
  const onTertiaryContainer = pickContrastingTone(
    isLight ? 0.22 : 0.91,
    isNeutral ? 0.014 : 0.04 * chromaScale,
    tertiaryHue,
    tertiaryContainer.luminance,
    4.5,
    !isLight,
  );

  // Semantic & Inverse Roles
  const error = pickContrastingTone(
    isLight ? 0.48 : 0.74,
    0.16,
    25,
    surfaceHigh.luminance,
    4.5,
    !isLight,
  );
  const onError = pickContrastingTone(
    isLight ? 0.97 : 0.22,
    0.06,
    25,
    error.luminance,
    4.5,
    isLight,
  );
  const errorContainer = oklchToHexInfo(isLight ? 0.91 : 0.31, 0.1, 25);
  const onErrorContainer = pickContrastingTone(
    isLight ? 0.24 : 0.92,
    0.04,
    25,
    errorContainer.luminance,
    4.5,
    !isLight,
  );
  const positive = pickContrastingTone(
    isLight ? 0.46 : 0.78,
    0.13,
    148,
    surfaceHigh.luminance,
    4.5,
    !isLight,
  );

  const inverseSurface = oklchToHexInfo(
    isLight ? 0.22 : 0.91,
    0.016 * chromaScale,
    primaryHue,
  );
  const inverseOnSurface = pickContrastingTone(
    isLight ? 0.94 : 0.2,
    0.012 * chromaScale,
    primaryHue,
    inverseSurface.luminance,
    4.5,
    isLight,
  );
  const inversePrimary = pickContrastingTone(
    isLight ? 0.78 : 0.44,
    primaryChroma,
    primaryHue,
    inverseSurface.luminance,
    4.5,
    isLight,
  );

  return {
    "--bg": surfaceBase.hex,
    "--card": surfaceLow.hex,
    "--card-hover": surfaceHigh.hex,
    "--border": outlineVariant.hex,
    "--text": onSurface.hex,
    "--dim": onSurfaceVariant.hex,
    "--accent": primary.hex,
    "--md-sys-color-primary": primary.hex,
    "--md-sys-color-on-primary": onPrimary.hex,
    "--md-sys-color-primary-container": primaryContainer.hex,
    "--md-sys-color-on-primary-container": onPrimaryContainer.hex,
    "--md-sys-color-secondary": secondary.hex,
    "--md-sys-color-on-secondary": onSecondary.hex,
    "--md-sys-color-secondary-container": secondaryContainer.hex,
    "--md-sys-color-on-secondary-container": onSecondaryContainer.hex,
    "--md-sys-color-tertiary": tertiary.hex,
    "--md-sys-color-on-tertiary": onTertiary.hex,
    "--md-sys-color-tertiary-container": tertiaryContainer.hex,
    "--md-sys-color-on-tertiary-container": onTertiaryContainer.hex,
    "--md-sys-color-surface": surfaceBase.hex,
    "--md-sys-color-on-surface": onSurface.hex,
    "--md-sys-color-on-surface-variant": onSurfaceVariant.hex,
    "--md-sys-color-surface-container-lowest": surfaceLowest.hex,
    "--md-sys-color-surface-container-low": surfaceLow.hex,
    "--md-sys-color-surface-container": surfaceContainer.hex,
    "--md-sys-color-surface-container-high": surfaceHigh.hex,
    "--md-sys-color-surface-container-highest": surfaceHighest.hex,
    "--md-sys-color-outline": outline.hex,
    "--md-sys-color-outline-variant": outlineVariant.hex,
    "--md-sys-color-error": error.hex,
    "--md-sys-color-on-error": onError.hex,
    "--md-sys-color-error-container": errorContainer.hex,
    "--md-sys-color-on-error-container": onErrorContainer.hex,
    "--md-sys-color-positive": positive.hex,
    "--md-sys-color-inverse-surface": inverseSurface.hex,
    "--md-sys-color-inverse-on-surface": inverseOnSurface.hex,
    "--md-sys-color-inverse-primary": inversePrimary.hex,
  };
}

/**
 * Encapsulates dynamic color extraction, palette generation, and CSS variable updates.
 */
export class MaterialYouEngine {
  constructor() {
    this._activeBgObjectUrl = null;
    this._sharedColorVideo = null;
    this._offscreenCanvas =
      typeof document !== "undefined" ? document.createElement("canvas") : null;
    if (this._offscreenCanvas) {
      this._offscreenCanvas.width = SAMPLE_SIZE;
      this._offscreenCanvas.height = SAMPLE_SIZE;
    }
    this._offscreenCanvasCtx = this._offscreenCanvas
      ? this._offscreenCanvas.getContext("2d", { willReadFrequently: true })
      : null;
    this._extractionTimer = null;
    this._colorLoadedHandler = null;
    this._colorSeekedHandler = null;
    this._colorErrorHandler = null;
    this._extractionGeneration = 0;
    this._lastExtractionKey = null;
    this._activeMode = "dark";
    this._activeStyle = "expressive";
    this._activeSeedOverride = null;
    this._lastSeedCandidates = [];
    this._colorSchemeMql =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: light)")
        : null;
    this._colorSchemeListener = null;
    this._lastSettings = null;
    this._lastGetBgFromDB = null;
  }

  _ensureSystemColorSchemeListener() {
    if (!this._colorSchemeMql || this._colorSchemeListener) return;
    this._colorSchemeListener = () => {
      if (
        this._lastSettings?.theme === "material-you" &&
        this._lastSettings?.materialYouMode === "system"
      ) {
        this.triggerMaterialYou(this._lastSettings, this._lastGetBgFromDB);
      }
    };
    this._colorSchemeMql.addEventListener("change", this._colorSchemeListener);
  }

  revokeActiveObjectUrl() {
    if (this._activeBgObjectUrl) {
      URL.revokeObjectURL(this._activeBgObjectUrl);
      this._activeBgObjectUrl = null;
      this._lastExtractionKey = null;
    }
  }

  createMediaObjectUrl(blobOrFile) {
    this.revokeActiveObjectUrl();
    if (blobOrFile instanceof Blob || blobOrFile instanceof File) {
      this._activeBgObjectUrl = URL.createObjectURL(blobOrFile);
      this._lastExtractionKey = null;
      return this._activeBgObjectUrl;
    }
    this._activeBgObjectUrl = null;
    this._lastExtractionKey = null;
    return typeof blobOrFile === "string" ? blobOrFile : null;
  }

  _extractSeedsFromSource(mediaElement) {
    if (!this._offscreenCanvasCtx) return null;
    try {
      this._offscreenCanvasCtx.clearRect(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
      this._offscreenCanvasCtx.drawImage(
        mediaElement,
        0,
        0,
        SAMPLE_SIZE,
        SAMPLE_SIZE,
      );
      const imageData = this._offscreenCanvasCtx.getImageData(
        0,
        0,
        SAMPLE_SIZE,
        SAMPLE_SIZE,
      ).data;
      const candidates = extractSeedCandidatesFromImageData(imageData, 4);
      this._lastSeedCandidates = candidates;
      return candidates[0] || extractSeedsFromImageData(imageData);
    } catch (error) {
      console.warn("Unable to extract color from background media:", error);
      return null;
    }
  }

  _applyPalette(
    seeds = { primaryHue: DEFAULT_HUE, chroma: DEFAULT_CHROMA },
    generation = this._extractionGeneration,
    extractionKey = null,
  ) {
    if (generation !== this._extractionGeneration) return;

    const effectiveSeeds = this._activeSeedOverride || seeds;
    const palette = generateMaterialYouPalette(
      effectiveSeeds,
      this._activeMode,
      this._activeStyle,
    );
    const target = document.body;

    for (const [key, value] of Object.entries(palette)) {
      target.style.setProperty(key, value);
    }

    if (extractionKey !== null) {
      this._lastExtractionKey = extractionKey;
    }

    store.updateSettings({
      materialYouPalette: palette,
      materialYouCandidates: this._lastSeedCandidates,
    });
  }

  _clearThemeProperties() {
    const target = document.body;
    for (const key of MATERIAL_YOU_CSS_KEYS) {
      target.style.removeProperty(key);
    }
    this._lastExtractionKey = null;
  }

  _extractImageColor(
    url,
    generation = this._extractionGeneration,
    extractionKey = null,
  ) {
    if (generation !== this._extractionGeneration) return;

    const img = new Image();
    img.crossOrigin = "Anonymous";
    let handled = false;

    const cleanup = () => {
      img.removeEventListener("load", handleImageLoad);
      img.removeEventListener("error", handleImageError);
    };

    const handleImageLoad = () => {
      if (handled) return;
      handled = true;
      cleanup();
      if (generation !== this._extractionGeneration) return;
      const seeds = this._extractSeedsFromSource(img) || {
        primaryHue: DEFAULT_HUE,
        chroma: DEFAULT_CHROMA,
      };
      this._applyPalette(seeds, generation, extractionKey);
    };

    const handleImageError = (err) => {
      if (handled) return;
      handled = true;
      cleanup();
      console.warn("Material You image extraction fallback:", err);
      if (generation !== this._extractionGeneration) return;
      this._applyPalette(
        { primaryHue: DEFAULT_HUE, chroma: DEFAULT_CHROMA },
        generation,
        extractionKey,
      );
    };

    img.addEventListener("load", handleImageLoad);
    img.addEventListener("error", handleImageError);
    img.src = url;

    if (img.complete && img.naturalWidth > 0) {
      handleImageLoad();
    }
  }

  _cleanupVideoListeners() {
    if (!this._sharedColorVideo) return;
    if (this._colorLoadedHandler) {
      this._sharedColorVideo.removeEventListener(
        "loadeddata",
        this._colorLoadedHandler,
      );
      this._colorLoadedHandler = null;
    }
    if (this._colorSeekedHandler) {
      this._sharedColorVideo.removeEventListener(
        "seeked",
        this._colorSeekedHandler,
      );
      this._colorSeekedHandler = null;
    }
    if (this._colorErrorHandler) {
      this._sharedColorVideo.removeEventListener(
        "error",
        this._colorErrorHandler,
      );
      this._colorErrorHandler = null;
    }
  }

  _extractVideoColor(
    url,
    generation = this._extractionGeneration,
    extractionKey = null,
  ) {
    if (generation !== this._extractionGeneration) return;

    this._cleanupVideoListeners();

    if (this._extractionTimer) {
      clearTimeout(this._extractionTimer);
      this._extractionTimer = null;
    }

    if (!this._sharedColorVideo) {
      this._sharedColorVideo = document.createElement("video");
      this._sharedColorVideo.muted = true;
      this._sharedColorVideo.playsInline = true;
      this._sharedColorVideo.crossOrigin = "Anonymous";
    }

    this._colorLoadedHandler = () => {
      if (generation !== this._extractionGeneration) return;
      if (this._sharedColorVideo) {
        const duration = this._sharedColorVideo.duration;
        const seekTime =
          Number.isFinite(duration) && duration > 0
            ? Math.min(1, duration / 2)
            : 0;
        try {
          this._sharedColorVideo.currentTime = seekTime;
        } catch (error) {
          console.warn(
            "Unable to seek background video for color extraction:",
            error,
          );
          const seeds = this._extractSeedsFromSource(
            this._sharedColorVideo,
          ) || {
            primaryHue: DEFAULT_HUE,
            chroma: DEFAULT_CHROMA,
          };
          this._applyPalette(seeds, generation, extractionKey);
        }
      }
    };

    this._colorSeekedHandler = () => {
      if (generation !== this._extractionGeneration) return;
      if (this._extractionTimer) clearTimeout(this._extractionTimer);

      this._extractionTimer = setTimeout(() => {
        if (generation !== this._extractionGeneration) return;
        if (!this._sharedColorVideo) return;
        const seeds = this._extractSeedsFromSource(this._sharedColorVideo) || {
          primaryHue: DEFAULT_HUE,
          chroma: DEFAULT_CHROMA,
        };
        this._applyPalette(seeds, generation, extractionKey);
      }, VIDEO_SEEK_DEBOUNCE_MS);
    };

    this._colorErrorHandler = (err) => {
      console.warn("Material You video extraction fallback:", err);
      if (generation !== this._extractionGeneration) return;
      this._applyPalette(
        { primaryHue: DEFAULT_HUE, chroma: DEFAULT_CHROMA },
        generation,
        extractionKey,
      );
    };

    this._sharedColorVideo.addEventListener(
      "loadeddata",
      this._colorLoadedHandler,
    );
    this._sharedColorVideo.addEventListener("seeked", this._colorSeekedHandler);
    this._sharedColorVideo.addEventListener("error", this._colorErrorHandler);

    if (this._sharedColorVideo.src !== url) {
      this._sharedColorVideo.src = url;
    } else if (this._sharedColorVideo.readyState >= 2) {
      const seeds = this._extractSeedsFromSource(this._sharedColorVideo) || {
        primaryHue: DEFAULT_HUE,
        chroma: DEFAULT_CHROMA,
      };
      this._applyPalette(seeds, generation, extractionKey);
    }
  }

  _getExtractionKey(settings) {
    if (settings?.backgroundImage === "indexeddb") {
      return `indexeddb:${this._activeBgObjectUrl || "pending"}`;
    }
    if (
      typeof settings?.backgroundImage === "string" &&
      /^https?:\/\//i.test(settings.backgroundImage)
    ) {
      return `url:${settings.backgroundImage}`;
    }
    return "default";
  }

  async triggerMaterialYou(settings, getBgFromDB) {
    this._lastSettings = settings;
    this._lastGetBgFromDB = getBgFromDB;
    this._ensureSystemColorSchemeListener();

    if (settings?.theme !== "material-you") {
      this._extractionGeneration++;
      this._cleanupVideoListeners();
      if (this._extractionTimer) {
        clearTimeout(this._extractionTimer);
        this._extractionTimer = null;
      }
      // The background media URL belongs to the background renderer, not to
      // Material You. Keep it alive when switching to another theme.
      this._clearThemeProperties();
      return;
    }

    const rawMode = ["system", "light", "dark", "amoled"].includes(
      settings?.materialYouMode,
    )
      ? settings.materialYouMode
      : "dark";
    const mode =
      rawMode === "system"
        ? this._colorSchemeMql?.matches
          ? "light"
          : "dark"
        : rawMode;
    this._activeMode = mode;

    const style =
      settings?.materialYouStyle === "natural" ? "natural" : "expressive";
    this._activeStyle = style;

    const seedPref = settings?.materialYouSeed;
    let seedKey = "wallpaper:0";
    this._activeSeedOverride = null;
    if (
      (seedPref?.source === "preset" || seedPref?.source === "custom") &&
      seedPref?.hex
    ) {
      const override = seedsFromHex(seedPref.hex);
      if (override) {
        this._activeSeedOverride = override;
        seedKey = `${seedPref.source}:${seedPref.hex.toLowerCase()}`;
      }
    } else if (
      seedPref?.source === "wallpaper" &&
      Number.isInteger(seedPref?.index) &&
      seedPref.index >= 0 &&
      this._lastSeedCandidates[seedPref.index]
    ) {
      this._activeSeedOverride = this._lastSeedCandidates[seedPref.index];
      seedKey = `wallpaper:${seedPref.index}`;
    }

    const extractionKey = `${this._getExtractionKey(settings)}:${mode}:${style}:${seedKey}`;
    const hasAppliedPalette = Boolean(
      document.body.style.getPropertyValue("--md-sys-color-primary"),
    );
    if (
      this._lastExtractionKey === extractionKey &&
      extractionKey !== "indexeddb:pending" &&
      hasAppliedPalette
    ) {
      return;
    }

    const generation = ++this._extractionGeneration;
    this._cleanupVideoListeners();

    if (this._extractionTimer) {
      clearTimeout(this._extractionTimer);
      this._extractionTimer = null;
    }

    if (settings.backgroundImage === "indexeddb") {
      try {
        const bgData =
          typeof getBgFromDB === "function" ? await getBgFromDB() : null;

        if (generation !== this._extractionGeneration) return;

        if (bgData) {
          let url = this._activeBgObjectUrl;
          if (!url) {
            url =
              bgData instanceof Blob || bgData instanceof File
                ? URL.createObjectURL(bgData)
                : bgData;
            if (bgData instanceof Blob || bgData instanceof File) {
              this._activeBgObjectUrl = url;
            }
          }

          const resolvedKey = `indexeddb:${url || "db"}`;
          const isVideo =
            (bgData.type && bgData.type.startsWith("video/")) ||
            (typeof bgData === "string" &&
              bgData.match(/\.(mp4|webm|ogg)($|\?)/i));

          if (generation !== this._extractionGeneration) return;

          if (isVideo) {
            this._extractVideoColor(url, generation, resolvedKey);
          } else {
            this._extractImageColor(url, generation, resolvedKey);
          }
        } else {
          this._applyPalette(
            { primaryHue: DEFAULT_HUE, chroma: DEFAULT_CHROMA },
            generation,
            "default",
          );
        }
      } catch (e) {
        console.error("Material You engine failed:", e);
        this._applyPalette(
          { primaryHue: DEFAULT_HUE, chroma: DEFAULT_CHROMA },
          generation,
          "default",
        );
      }
    } else if (
      typeof settings.backgroundImage === "string" &&
      /^https?:\/\//i.test(settings.backgroundImage)
    ) {
      if (generation !== this._extractionGeneration) return;

      const url = settings.backgroundImage;
      const isVideo = /\.(mp4|webm|ogg|mov|m4v)(?:$|[?#])/i.test(url);

      if (isVideo) {
        this._extractVideoColor(url, generation, extractionKey);
      } else {
        this._extractImageColor(url, generation, extractionKey);
      }
    } else {
      if (generation !== this._extractionGeneration) return;
      this._clearThemeProperties();
      this._applyPalette(
        { primaryHue: DEFAULT_HUE, chroma: DEFAULT_CHROMA },
        generation,
        "default",
      );
    }
  }
}

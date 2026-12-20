const ext = globalThis.browser ?? globalThis.chrome;

const STORAGE_KEYS = {
  links: "0fluff_links",
  settings: "0fluff_settings",
};

// Optional: add your companion extension's Chrome/Firefox ID(s) here to restrict access.
// Leave empty during local development to allow any installed companion build.
const ALLOWED_COMPANION_IDS = new Set([]);

function generateId() {
  if (typeof crypto?.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "id_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
}

function sanitizeUrl(url) {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (/^(https?:\/\/|mailto:|tel:|\/|\.\/)/i.test(trimmed)) {
    return trimmed;
  }
  if (/^[a-z0-9+-.]+:/i.test(trimmed)) {
    return "";
  }
  return `https://${trimmed}`;
}

function normalizeUrlForCompare(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const withScheme = /^[a-z0-9+-.]+:/i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    const host = parsed.host.toLowerCase().replace(/^www\./, "");
    const pathname =
      parsed.pathname.length > 1
        ? parsed.pathname.replace(/\/+$/, "")
        : parsed.pathname === "/"
          ? ""
          : parsed.pathname;
    return `${parsed.protocol.toLowerCase()}//${host}${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }
}

function parseStoredValue(raw, fallback) {
  if (raw === undefined || raw === null) return fallback;
  try {
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return fallback;
  }
}

async function getState() {
  const res = await ext.storage.local.get([STORAGE_KEYS.links]);
  const links = parseStoredValue(res[STORAGE_KEYS.links], []);

  const folders = Array.isArray(links)
    ? links
        .filter((item) => item && item.isFolder === true)
        .map(({ id, name, parentId }) => ({
          id,
          name,
          parentId: parentId || null,
        }))
    : [];

  return {
    ok: true,
    folders,
  };
}

async function saveLink(payload) {
  const rawName = typeof payload?.name === "string" ? payload.name.trim() : "";
  const cleanUrl = sanitizeUrl(payload?.url);
  if (!cleanUrl) {
    return { ok: false, error: "Enter a valid http(s) URL." };
  }

  let fallbackName = "Saved Link";
  try {
    fallbackName = new URL(cleanUrl).hostname || fallbackName;
  } catch {
    // Keep default fallback
  }
  const linkName = rawName || fallbackName;

  const res = await ext.storage.local.get([STORAGE_KEYS.links]);
  const parsed = parseStoredValue(res[STORAGE_KEYS.links], []);
  const links = Array.isArray(parsed) ? [...parsed] : [];

  const normalizedCandidate = normalizeUrlForCompare(cleanUrl);
  const duplicate = links.find(
    (item) =>
      item &&
      item.isFolder !== true &&
      item.url &&
      normalizeUrlForCompare(item.url) === normalizedCandidate,
  );
  if (duplicate) {
    return {
      ok: false,
      error: `Already exists as "${duplicate.name}".`,
    };
  }

  let targetParentId =
    typeof payload?.parentId === "string" && payload.parentId
      ? payload.parentId
      : null;

  if (
    targetParentId &&
    !links.some((item) => item.id === targetParentId && item.isFolder === true)
  ) {
    targetParentId = null;
  }

  const newFolderName =
    typeof payload?.newFolderName === "string"
      ? payload.newFolderName.trim()
      : "";

  let createdFolder = null;
  if (newFolderName) {
    createdFolder = {
      id: generateId(),
      name: newFolderName,
      isFolder: true,
      parentId: targetParentId,
    };
    links.push(createdFolder);
    targetParentId = createdFolder.id;
  }

  const newLink = {
    id: generateId(),
    name: linkName,
    url: cleanUrl,
    isFolder: false,
    parentId: targetParentId,
  };
  links.push(newLink);

  await ext.storage.local.set({
    [STORAGE_KEYS.links]: JSON.stringify(links),
  });

  return {
    ok: true,
    link: newLink,
    createdFolder,
  };
}

ext.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  if (
    ALLOWED_COMPANION_IDS.size > 0 &&
    (!sender?.id || !ALLOWED_COMPANION_IDS.has(sender.id))
  ) {
    sendResponse({ ok: false, error: "Unauthorized sender." });
    return false;
  }

  (async () => {
    try {
      if (message?.type === "GET_STATE") {
        sendResponse(await getState());
      } else if (message?.type === "SAVE_LINK") {
        sendResponse(await saveLink(message.payload));
      } else {
        sendResponse({ ok: false, error: "Unknown message type." });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err?.message || "Unexpected storage error.",
      });
    }
  })();

  return true;
});

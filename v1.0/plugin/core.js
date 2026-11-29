(function attachEagleInboxHubCore(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.EagleInboxHubCore = api;
  }
})(typeof window !== "undefined" ? window : globalThis, function createCore() {
  "use strict";

  const fs = require("fs");
  const path = require("path");
  const os = require("os");
  const crypto = require("crypto");
  const { pathToFileURL } = require("url");

const CLOUD_TARGET_LIB = "I:\\我的云端硬盘\\AIGC视觉参考库.library";
const CLOUD_DEFAULT_INBOX = "I:\\我的云端硬盘\\Eagle收件箱";
const CLOUD_DEFAULT_INDEX = "I:\\我的云端硬盘\\AIGC视觉参考库_索引";

const IMAGE_PREVIEW_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".avif"
]);

const VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv"]);
const AUDIO_EXTS = new Set([".mp3", ".wav", ".flac"]);

const SUPPORTED_EXTS = new Set([
  ...IMAGE_PREVIEW_EXTS,
  ".tiff", ".tif",
  ...VIDEO_EXTS,
  ...AUDIO_EXTS,
  ".pdf", ".psd", ".ai"
]);

function getMediaKind(filePath) {
  const ext = path.extname(String(filePath || "")).toLowerCase();
  if (IMAGE_PREVIEW_EXTS.has(ext) || ext === ".tiff" || ext === ".tif") return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  return "doc";
}

function toPreviewFileUrl(filePath) {
  if (!filePath) return "";
  const ext = path.extname(String(filePath)).toLowerCase();
  if (!IMAGE_PREVIEW_EXTS.has(ext)) return "";
  try {
    return pathToFileURL(path.resolve(String(filePath))).href;
  } catch {
    return "";
  }
}

function getDefaultConfigPath() {
  return path.join(os.homedir(), "AppData", "Roaming", "Eagle", "eagle-ai-inbox-hub-config.json");
}

function normalizeWinPath(p) {
  return String(p || "").replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();
}

function getBeijingNow(baseDate = new Date()) {
  return new Date(baseDate.getTime() + 8 * 3600 * 1000);
}

function getNowIso(baseDate = new Date()) {
  return getBeijingNow(baseDate).toISOString().slice(0, 19) + "+08:00";
}

function getTodayDateStr(baseDate = new Date()) {
  return getBeijingNow(baseDate).toISOString().slice(0, 10);
}

function getTimeCompact(baseDate = new Date()) {
  return getBeijingNow(baseDate).toISOString().slice(11, 19).replace(/:/g, "");
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJsonNoBom(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function writeTextNoBom(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, String(text || ""), "utf8");
}

function makeInboxId(seed = "") {
  return "ibx_" + crypto.createHash("md5").update(seed + "_" + Date.now() + "_" + Math.random()).digest("hex").slice(0, 8);
}

function createInitialLibraryConfig(libraryPath, libraryName = "") {
  const norm = normalizeWinPath(libraryPath);
  const resolvedName = libraryName || path.basename(String(libraryPath || ""), ".library") || "未命名资源库";
  const isCloudRefLib = norm === normalizeWinPath(CLOUD_TARGET_LIB);

  if (isCloudRefLib) {
    return {
      libraryName: resolvedName,
      libraryPath,
      inboxes: [
        {
          id: "ibx_cloud_main",
          name: "云盘默认收件箱",
          path: CLOUD_DEFAULT_INBOX,
          enabled: true,
          archiveDir: path.join(CLOUD_DEFAULT_INBOX, "_已入库归档"),
          defaultFolderId: "",
          defaultFolderName: "",
          defaultTags: ["收件箱入库"]
        }
      ],
      folderRules: {
        mode: "whitelist",
        allowAutoCreate: false,
        whitelist: []
      },
      tagRules: {
        trimSpaces: true,
        deduplicate: true,
        caseNormalize: false,
        synonyms: [
          { from: "seedream 5.5", to: "Seedream5.5" },
          { from: "seedream5.5", to: "Seedream5.5" },
          { from: "soul 2.0", to: "Soul2.0" },
          { from: "soul2.0", to: "Soul2.0" },
          { from: "lib image 2.6 pro", to: "Lib Image 2.6 Pro" },
          { from: "35 mm", to: "35mm" }
        ],
        standardTagGroups: [
          { group: "生成模型", tags: ["Seedream5.5", "Soul2.0", "Lib Image 2.6 Pro", "Seedance2.5", "Midjourney"] },
          { group: "镜头景别", tags: ["特写", "近景", "中景", "全景", "35mm", "50mm", "85mm", "变形宽银幕"] },
          { group: "光影氛围", tags: ["直闪人像", "侧逆光", "雨夜霓虹", "冷暖对比", "胶片颗粒", "自然窗光"] },
          { group: "管理状态", tags: ["收件箱入库", "待整理", "精选定标"] }
        ]
      },
      specConfig: {
        customNotes: "",
        useCustomFullMarkdown: false,
        customFullMarkdown: ""
      },
      indexConfig: {
        outputDir: CLOUD_DEFAULT_INDEX,
        lastGeneratedAt: "",
        lastItemCount: 0,
        lastDurationMs: 0
      },
      automation: {
        autoScanOnOpen: false,
        autoRefreshIndexAfterImport: false
      }
    };
  }

  return {
    libraryName: resolvedName,
    libraryPath,
    inboxes: [],
    folderRules: {
      mode: "whitelist",
      allowAutoCreate: false,
      whitelist: []
    },
    tagRules: {
      trimSpaces: true,
      deduplicate: true,
      caseNormalize: false,
      synonyms: [],
      standardTagGroups: []
    },
    specConfig: {
      customNotes: "",
      useCustomFullMarkdown: false,
      customFullMarkdown: ""
    },
    indexConfig: {
      outputDir: "",
      lastGeneratedAt: "",
      lastItemCount: 0,
      lastDurationMs: 0
    },
    automation: {
      autoScanOnOpen: false,
      autoRefreshIndexAfterImport: false
    }
  };
}

/**
 * Normalize legacy or partial library configs while preserving all existing user entries.
 */
function normalizeLibraryConfig(cfg, libraryPath = "", libraryName = "") {
  const base = (cfg && typeof cfg === "object") ? cfg : {};
  const resolvedPath = libraryPath || base.libraryPath || "";
  const resolvedName = base.libraryName || libraryName || path.basename(String(resolvedPath || ""), ".library") || "未命名资源库";

  const rawWhitelist = (base.folderRules && Array.isArray(base.folderRules.whitelist))
    ? base.folderRules.whitelist
    : [];
  const whitelist = rawWhitelist
    .filter(item => item && (item.folderId || item.folderPath))
    .map(item => ({
      folderId: String(item.folderId || "").trim(),
      folderPath: String(item.folderPath || "").trim(),
      definition: String(item.definition || "")
    }));

  const rawTagRules = (base.tagRules && typeof base.tagRules === "object") ? base.tagRules : {};
  const rawSpec = (base.specConfig && typeof base.specConfig === "object") ? base.specConfig : {};
  const rawIndex = (base.indexConfig && typeof base.indexConfig === "object") ? base.indexConfig : {};
  const rawAuto = (base.automation && typeof base.automation === "object") ? base.automation : {};

  return {
    ...base,
    libraryName: resolvedName,
    libraryPath: resolvedPath,
    inboxes: Array.isArray(base.inboxes) ? base.inboxes.map(ibx => ({
      ...ibx,
      defaultFolderId: String((ibx && ibx.defaultFolderId) || ""),
      defaultFolderName: String((ibx && ibx.defaultFolderName) || ""),
      defaultTags: Array.isArray(ibx && ibx.defaultTags) ? ibx.defaultTags : []
    })) : [],
    folderRules: {
      mode: "whitelist",
      allowAutoCreate: false,
      whitelist
    },
    tagRules: {
      trimSpaces: rawTagRules.trimSpaces !== false,
      deduplicate: rawTagRules.deduplicate !== false,
      caseNormalize: !!rawTagRules.caseNormalize,
      synonyms: Array.isArray(rawTagRules.synonyms) ? rawTagRules.synonyms : [],
      standardTagGroups: Array.isArray(rawTagRules.standardTagGroups) ? rawTagRules.standardTagGroups : []
    },
    specConfig: {
      customNotes: String(rawSpec.customNotes || ""),
      useCustomFullMarkdown: !!rawSpec.useCustomFullMarkdown,
      customFullMarkdown: String(rawSpec.customFullMarkdown || "")
    },
    indexConfig: {
      outputDir: String(rawIndex.outputDir || ""),
      lastGeneratedAt: String(rawIndex.lastGeneratedAt || ""),
      lastItemCount: Number(rawIndex.lastItemCount || 0),
      lastDurationMs: Number(rawIndex.lastDurationMs || 0)
    },
    automation: {
      autoScanOnOpen: !!rawAuto.autoScanOnOpen,
      autoRefreshIndexAfterImport: !!rawAuto.autoRefreshIndexAfterImport
    }
  };
}

function loadAllConfig(configPath = getDefaultConfigPath()) {
  const raw = readJsonSafe(configPath, null);
  if (!raw || typeof raw !== "object" || !raw.libraries || typeof raw.libraries !== "object") {
    return { schemaVersion: 1, libraries: {} };
  }
  return {
    schemaVersion: raw.schemaVersion || 1,
    libraries: raw.libraries
  };
}

function getLibraryConfig(libraryPath, libraryName = "", configPath = getDefaultConfigPath()) {
  const key = normalizeWinPath(libraryPath);
  const all = loadAllConfig(configPath);
  if (!key) {
    return createInitialLibraryConfig("", libraryName);
  }
  if (!all.libraries[key]) {
    const initial = createInitialLibraryConfig(libraryPath, libraryName);
    all.libraries[key] = initial;
    writeJsonNoBom(configPath, all);
    return initial;
  }
  return normalizeLibraryConfig(all.libraries[key], libraryPath, libraryName);
}

function saveLibraryConfig(libraryPath, libConfig, configPath = getDefaultConfigPath()) {
  const key = normalizeWinPath(libraryPath);
  if (!key) throw new Error("libraryPath 不能为空");
  const all = loadAllConfig(configPath);
  all.libraries[key] = normalizeLibraryConfig(libConfig, libraryPath, libConfig && libConfig.libraryName);
  writeJsonNoBom(configPath, all);
  return all.libraries[key];
}

/**
 * Normalize raw tags according to per-library tag rules.
 */
function normalizeTags(rawTags, tagRules = {}) {
  const list = Array.isArray(rawTags) ? rawTags : [];
  const trimSpaces = tagRules.trimSpaces !== false;
  const deduplicate = tagRules.deduplicate !== false;
  const caseNormalize = !!tagRules.caseNormalize;

  const synonymMap = new Map();
  for (const pair of (tagRules.synonyms || [])) {
    if (pair && pair.from && pair.to) {
      synonymMap.set(String(pair.from).trim().toLowerCase(), String(pair.to).trim());
    }
  }

  const out = [];
  const seen = new Set();

  for (const item of list) {
    if (item === null || item === undefined) continue;
    let tag = String(item);
    if (trimSpaces) tag = tag.trim();
    if (!tag) continue;

    const lower = tag.toLowerCase();
    if (synonymMap.has(lower)) {
      tag = synonymMap.get(lower);
    } else if (caseNormalize && /^[a-z0-9 _.-]+$/i.test(tag)) {
      tag = tag.toLowerCase();
    }

    const dedupeKey = deduplicate ? tag.toLowerCase() : null;
    if (deduplicate) {
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
    }
    out.push(tag);
  }
  return out;
}

function toPlainFolder(f) {
  if (!f || !f.id) return null;
  const rawChildren = Array.isArray(f.children) ? f.children : [];
  return {
    id: String(f.id),
    name: String(f.name || ""),
    parent: f.parent ? String(f.parent) : "",
    children: rawChildren.map(toPlainFolder).filter(Boolean)
  };
}

/**
 * Build folder lookups from either nested Eagle folder trees or flat folder arrays.
 */
function buildFolderMaps(foldersInput) {
  const plainFolders = (Array.isArray(foldersInput) ? foldersInput : []).map(toPlainFolder).filter(Boolean);
  const rootNodes = [];

  const hasNestedChildren = plainFolders.some(f => f.children.length > 0);
  if (hasNestedChildren) {
    for (const f of plainFolders) {
      if (!f.parent) rootNodes.push(f);
    }
    if (rootNodes.length === 0) rootNodes.push(...plainFolders);
  } else {
    const nodeMap = new Map();
    for (const f of plainFolders) {
      nodeMap.set(f.id, {
        id: f.id,
        name: f.name,
        parent: f.parent,
        children: []
      });
    }
    for (const f of nodeMap.values()) {
      if (f.parent && nodeMap.has(f.parent)) {
        nodeMap.get(f.parent).children.push(f);
      } else {
        rootNodes.push(f);
      }
    }
  }

  const pathMap = {};
  const idMap = {};
  const treeLines = [];
  const flatOptions = [];

  function walk(nodes, prefix = "", depth = 0) {
    for (const node of nodes || []) {
      if (!node || !node.id) continue;
      const fullPath = prefix ? `${prefix}/${node.name}` : node.name;
      pathMap[fullPath] = node.id;
      if (!pathMap[node.name]) pathMap[node.name] = node.id;
      idMap[node.id] = fullPath;
      treeLines.push(`${"  ".repeat(depth)}- ${node.name} (\`${node.id}\`)`);
      flatOptions.push({ id: node.id, name: node.name, path: fullPath, depth });
      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children, fullPath, depth + 1);
      }
    }
  }

  walk(rootNodes, "", 0);
  return { pathMap, idMap, treeLines, flatOptions, rootNodes };
}

function listInboxMediaFiles(inboxPath) {
  if (!inboxPath || !fs.existsSync(inboxPath)) return [];
  const out = [];
  for (const entry of fs.readdirSync(inboxPath, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const lower = name.toLowerCase();
    if (name === "00_投递规范.md" || lower === "desktop.ini" || name.startsWith(".")) continue;
    const ext = path.extname(lower);
    if (ext === ".json" || ext === ".tmp" || ext === ".crdownload" || ext === ".part") continue;
    if (!SUPPORTED_EXTS.has(ext)) continue;
    out.push(path.join(inboxPath, name));
  }
  out.sort();
  return out;
}

/**
 * Resolve configured folder whitelist entries against live Eagle folder maps.
 */
function resolveAllowedWhitelist(libConfig, folderMaps = { pathMap: {}, idMap: {} }) {
  const pathMap = folderMaps.pathMap || {};
  const idMap = folderMaps.idMap || {};
  const whitelist = (libConfig && libConfig.folderRules && Array.isArray(libConfig.folderRules.whitelist))
    ? libConfig.folderRules.whitelist
    : [];

  const allowedById = new Map();
  const allowedList = [];

  for (const entry of whitelist) {
    if (!entry) continue;
    const rawId = entry.folderId ? String(entry.folderId).trim() : "";
    const rawPath = entry.folderPath ? String(entry.folderPath).trim() : "";
    let resolvedId = "";
    let resolvedPath = "";

    if (rawId && idMap[rawId]) {
      resolvedId = rawId;
      resolvedPath = idMap[rawId];
    } else if (rawPath && pathMap[rawPath]) {
      resolvedId = pathMap[rawPath];
      resolvedPath = idMap[resolvedId] || rawPath;
    }

    if (resolvedId && !allowedById.has(resolvedId)) {
      const resolved = {
        folderId: resolvedId,
        folderPath: resolvedPath,
        definition: String(entry.definition || "").trim()
      };
      allowedById.set(resolvedId, resolved);
      allowedList.push(resolved);
    }
  }

  return { allowedById, allowedList };
}

/**
 * Scan all enabled inboxes and return preview items validated against the folder whitelist.
 */
function scanInboxes(libConfig, folderMaps = { pathMap: {}, idMap: {} }) {
  const results = [];
  const inboxSummaries = [];
  const pathMap = folderMaps.pathMap || {};
  const idMap = folderMaps.idMap || {};
  const { allowedById } = resolveAllowedWhitelist(libConfig, folderMaps);

  for (const inbox of (libConfig.inboxes || [])) {
    if (!inbox || !inbox.enabled) continue;
    const exists = !!(inbox.path && fs.existsSync(inbox.path));
    if (!exists) {
      inboxSummaries.push({
        inboxId: inbox.id,
        inboxName: inbox.name,
        path: inbox.path,
        exists: false,
        count: 0
      });
      continue;
    }

    const files = listInboxMediaFiles(inbox.path);
    inboxSummaries.push({
      inboxId: inbox.id,
      inboxName: inbox.name,
      path: inbox.path,
      exists: true,
      count: files.length
    });

    for (const filePath of files) {
      const parsed = path.parse(filePath);
      const stemJson = path.join(parsed.dir, `${parsed.name}.json`);
      const fullJson = path.join(parsed.dir, `${parsed.base}.json`);
      const metaFilePath = fs.existsSync(stemJson) ? stemJson : (fs.existsSync(fullJson) ? fullJson : "");
      const hasJson = !!metaFilePath;
      const meta = hasJson ? (readJsonSafe(metaFilePath, {}) || {}) : {};
      const stat = fs.statSync(filePath);

      const itemName = meta.name ? String(meta.name).trim() : parsed.name;
      const rawFolders = Array.isArray(meta.folders)
        ? meta.folders.map(x => String(x).trim()).filter(Boolean)
        : [];

      const targetFolderIds = [];
      const targetFolders = [];
      const rejectedFolders = [];
      const seenAcceptedIds = new Set();

      for (const spec of rawFolders) {
        const fid = pathMap[spec] || pathMap[spec.split("/").pop()] || (idMap[spec] ? spec : "");
        if (!fid) {
          rejectedFolders.push({ spec, reason: "目录不存在" });
          continue;
        }
        const entry = allowedById.get(fid);
        if (!entry) {
          rejectedFolders.push({ spec, reason: "未加入白名单" });
          continue;
        }
        if (!seenAcceptedIds.has(fid)) {
          seenAcceptedIds.add(fid);
          targetFolderIds.push(fid);
          targetFolders.push(entry.folderPath);
        }
      }

      let usedDefaultFolder = false;
      if (targetFolderIds.length === 0) {
        let defaultFid = "";
        let defaultPath = "";
        if (inbox.defaultFolderId && idMap[inbox.defaultFolderId]) {
          defaultFid = inbox.defaultFolderId;
          defaultPath = idMap[defaultFid];
        } else if (inbox.defaultFolderName) {
          const candidateName = String(inbox.defaultFolderName).trim();
          if (candidateName && pathMap[candidateName]) {
            defaultFid = pathMap[candidateName];
            defaultPath = idMap[defaultFid] || candidateName;
          }
        }
        if (defaultFid) {
          targetFolderIds.push(defaultFid);
          targetFolders.push(defaultPath);
          usedDefaultFolder = true;
        }
      }

      const mergedRawTags = [
        ...(Array.isArray(meta.tags) ? meta.tags : []),
        ...(Array.isArray(inbox.defaultTags) ? inbox.defaultTags : [])
      ];
      const normalizedTags = normalizeTags(mergedRawTags, libConfig.tagRules || {});

      results.push({
        inboxId: inbox.id,
        inboxName: inbox.name,
        inboxPath: inbox.path,
        archiveDir: inbox.archiveDir || path.join(inbox.path, "_已入库归档"),
        filePath,
        fileName: parsed.base,
        sizeBytes: stat.size,
        mediaKind: getMediaKind(filePath),
        previewUrl: toPreviewFileUrl(filePath),
        metaFilePath,
        hasJson,
        itemName,
        targetFolderIds,
        targetFolders,
        rejectedFolders,
        missingFolders: rejectedFolders.map(r => r.spec),
        usedDefaultFolder,
        tags: normalizedTags,
        annotation: meta.annotation ? String(meta.annotation) : "",
        website: meta.website ? String(meta.website) : ""
      });
    }
  }

  return { items: results, inboxSummaries };
}

function moveWithCollisionGuard(srcPath, destDir, baseDate = new Date()) {
  fs.mkdirSync(destDir, { recursive: true });
  const parsed = path.parse(srcPath);
  let destPath = path.join(destDir, parsed.base);
  if (fs.existsSync(destPath)) {
    destPath = path.join(destDir, `${parsed.name}_${getTimeCompact(baseDate)}${parsed.ext}`);
  }
  try {
    fs.renameSync(srcPath, destPath);
  } catch {
    fs.copyFileSync(srcPath, destPath);
    fs.unlinkSync(srcPath);
  }
  return destPath;
}

/**
 * Move imported media and companion metadata json into YYYY-MM-DD archive folder.
 */
function archiveImportedFiles(filePath, metaFilePath, archiveDir, baseDate = new Date()) {
  const dateFolder = path.join(archiveDir, getTodayDateStr(baseDate));
  const archivedFile = moveWithCollisionGuard(filePath, dateFolder, baseDate);
  let archivedMeta = "";
  if (metaFilePath && fs.existsSync(metaFilePath)) {
    archivedMeta = moveWithCollisionGuard(metaFilePath, dateFolder, baseDate);
  }
  return { dateFolder, archivedFile, archivedMeta };
}

function getDirStats(dirPath) {
  let fileCount = 0;
  let totalBytes = 0;
  if (!fs.existsSync(dirPath)) return { fileCount, totalBytes };
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop();
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        fileCount++;
        totalBytes += fs.statSync(full).size;
      }
    }
  }
  return { fileCount, totalBytes };
}

/**
 * List date-based archive folders across all configured inboxes.
 */
function listArchiveBatches(libConfig, baseDate = new Date()) {
  const todayStr = getTodayDateStr(baseDate);
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
  const batches = [];

  for (const inbox of (libConfig.inboxes || [])) {
    const archiveRoot = inbox.archiveDir || (inbox.path ? path.join(inbox.path, "_已入库归档") : "");
    if (!archiveRoot || !fs.existsSync(archiveRoot)) continue;

    for (const entry of fs.readdirSync(archiveRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) continue;
      const batchPath = path.join(archiveRoot, entry.name);
      const { fileCount, totalBytes } = getDirStats(batchPath);
      const batchMs = Date.parse(`${entry.name}T00:00:00Z`);
      const ageDays = Math.max(0, Math.round((todayMs - batchMs) / 86400000));
      batches.push({
        inboxId: inbox.id,
        inboxName: inbox.name,
        archiveRoot,
        dateStr: entry.name,
        batchPath,
        fileCount,
        totalBytes,
        ageDays
      });
    }
  }

  batches.sort((a, b) => b.dateStr.localeCompare(a.dateStr) || a.inboxName.localeCompare(b.inboxName));
  return batches;
}

/**
 * Safely delete an archive date folder after verifying it resides strictly inside archiveRoot.
 */
function deleteArchiveBatch(batchPath, archiveRoot) {
  const normBatch = normalizeWinPath(path.resolve(batchPath));
  const normRoot = normalizeWinPath(path.resolve(archiveRoot));
  const baseName = path.basename(batchPath);

  if (!normRoot || !normBatch.startsWith(normRoot + "\\") || !/^\d{4}-\d{2}-\d{2}$/.test(baseName)) {
    throw new Error(`非法归档路径，拒绝删除: ${batchPath}`);
  }
  if (fs.existsSync(batchPath)) {
    fs.rmSync(batchPath, { recursive: true, force: true });
    return true;
  }
  return false;
}

/**
 * Generate 00_投递规范.md content tailored to the current library, whitelist rules, tag standards, and custom notes.
 */
function generateDeliverySpecMarkdown(libConfig, inbox, foldersInput = []) {
  const folderMaps = buildFolderMaps(foldersInput);
  const { allowedList } = resolveAllowedWhitelist(libConfig, folderMaps);
  const tagRules = (libConfig && libConfig.tagRules) || {};
  const specConfig = (libConfig && libConfig.specConfig) || {};
  const targetInbox = inbox || {};
  const defaultFolderText = targetInbox.defaultFolderName || "未分类";
  const defaultTagsText = (targetInbox.defaultTags && targetInbox.defaultTags.length > 0)
    ? targetInbox.defaultTags.map(t => `\`${t}\``).join("、")
    : "（无默认追加标签）";

  const exampleFolders = allowedList.length > 0 ? [allowedList[0].folderPath] : [];

  let md = `# Eagle 收件箱投递规范（${(libConfig && libConfig.libraryName) || "当前资源库"}）\n\n`;
  md += `> 收件箱名称：**${targetInbox.name || "默认收件箱"}**｜所属资源库：\`${(libConfig && libConfig.libraryPath) || ""}\`\n`;
  md += `> 更新时间：\`${getNowIso()}\`｜由 Eagle 4.0 插件《收件箱吸附与AI索引》自动同步生成。\n\n`;

  md += `## 一、核心铁律（防坏库、省 Token）\n\n`;
  md += `1. **严禁直接写入 \`.library\` 内部**：任何外部脚本或 AI 不得直接创建、修改或删除资源库内部文件与 JSON；所有新增素材一律投入本文件夹。\n`;
  md += `2. **文件夹与标签严格分工**：**标签（\`tags\`）用来描述素材特质**（如风格、景别、光影、模型、主体等）；**文件夹（\`folders\`）仅用于归属项目、人物设计或探索课题**，遵循严格的白名单准入制度。\n`;
  md += `3. **严禁自造新目录**：AI 不得臆造或新建未授权的文件夹；不符合下方任何准入条件的素材，**一律将 \`folders\` 设为 \`[]\`**，系统将自动存入「${defaultFolderText}」。\n`;
  md += `4. **严禁直接遍历 \`.library/images/\` 找图**：AI 检索参考图时请直接读取轻量索引：`;
  if (libConfig && libConfig.indexConfig && libConfig.indexConfig.outputDir) {
    md += `\n   - 人类/云端 AI 总表：\`${path.join(libConfig.indexConfig.outputDir, "eagle_index.md")}\`\n`;
    md += `   - 机器过滤索引：\`${path.join(libConfig.indexConfig.outputDir, "eagle_index.json")}\`\n\n`;
  } else {
    md += `请在插件「AI 轻索引」页先配置索引导出目录。\n\n`;
  }

  md += `## 二、投递方式与 JSON 元数据格式\n\n`;
  md += `将图片、视频或音频原文件直接放入本文件夹根目录，并建议附带同名 \`.json\`（例如 \`样例.png\` 配 \`样例.json\`）：\n\n`;
  md += "```json\n";
  md += JSON.stringify({
    name: "雨夜霓虹街景_35mm",
    folders: exampleFolders,
    tags: ["35mm", "雨夜霓虹", "Seedream5.5"],
    annotation: "47° diagonal FOV, wet asphalt reflections, warm-orange horizontal flare...",
    website: "https://example.com/source"
  }, null, 2);
  md += "\n```\n\n";
  md += `- \`folders\`：目标项目/课题文件夹数组。**仅允许填写第三节白名单中列出的目录名称或路径**；插件绝不会自动新建目录，任何未在白名单中的路径或不存在目录都会被忽略。\n`;
  md += `- 若投递裸图（无 \`.json\`）、\`folders\` 留空 \`[]\` 或全部未命中白名单，本收件箱将自动兜底归入：**\`${defaultFolderText}\`**。\n`;
  md += `- 本收件箱默认追加标签：${defaultTagsText}。\n`;
  md += `- 吸附成功后，原文件与 \`.json\` 将自动移至 \`${targetInbox.archiveDir || path.join(targetInbox.path || "", "_已入库归档")}\\YYYY-MM-DD\\\`，可在插件「归档管理」页按日期手动清理。\n\n`;

  md += `## 三、允许投递的文件夹准入白名单\n\n`;
  if (allowedList.length > 0) {
    md += `只有明确符合以下**准入条件**的素材才允许填写对应文件夹，否则请留空 \`[]\`：\n\n`;
    md += `| 文件夹路径 | 文件夹 ID | 准入条件与适用范围 |\n`;
    md += `| --- | --- | --- |\n`;
    for (const item of allowedList) {
      const def = item.definition ? escapeMdCell(item.definition) : "（未填写说明，请仅投递明确属于该项目的素材）";
      md += `| \`${escapeMdCell(item.folderPath)}\` | \`${escapeMdCell(item.folderId)}\` | ${def} |\n`;
    }
    md += `\n`;
  } else {
    md += `> 当前资源库**未开放任何自动入库白名单文件夹**，所有投递请一律将 \`folders\` 设为 \`[]\`（自动存入「${defaultFolderText}」）。\n\n`;
  }

  md += `## 四、标签清洗与标准词表\n\n`;
  md += `- 清洗规则：去首尾空格（${tagRules.trimSpaces !== false ? "开启" : "关闭"}）、去重（${tagRules.deduplicate !== false ? "开启" : "关闭"}）、同义词自动归一化（${(tagRules.synonyms || []).length} 条映射）。\n`;
  if (Array.isArray(tagRules.standardTagGroups) && tagRules.standardTagGroups.length > 0) {
    md += `- 推荐标准标签：\n`;
    for (const grp of tagRules.standardTagGroups) {
      if (!grp || !grp.group) continue;
      md += `  - **${grp.group}**：${(grp.tags || []).map(t => `\`${t}\``).join("、")}\n`;
    }
  }
  if (Array.isArray(tagRules.synonyms) && tagRules.synonyms.length > 0) {
    md += `- 同义词归一化规则：${tagRules.synonyms.map(s => `\`${s.from}\` → \`${s.to}\``).join("；")}\n`;
  }

  const customNotes = specConfig.customNotes ? String(specConfig.customNotes).trim() : "";
  if (customNotes) {
    md += `\n## 五、补充与自定义投递要求\n\n${customNotes}\n`;
  }

  return md;
}

/**
 * Resolve final 00_投递规范.md content (auto-generated or user full-text override).
 */
function getEffectiveDeliverySpecMarkdown(libConfig, inbox, foldersInput = []) {
  const specConfig = (libConfig && libConfig.specConfig) || {};
  if (specConfig.useCustomFullMarkdown && String(specConfig.customFullMarkdown || "").trim()) {
    return String(specConfig.customFullMarkdown);
  }
  return generateDeliverySpecMarkdown(libConfig, inbox, foldersInput);
}

function writeDeliverySpec(libConfig, inbox, foldersInput = []) {
  if (!inbox || !inbox.path) throw new Error("收件箱路径不能为空");
  const specPath = path.join(inbox.path, "00_投递规范.md");
  const content = getEffectiveDeliverySpecMarkdown(libConfig, inbox, foldersInput);
  writeTextNoBom(specPath, content);
  return specPath;
}

/**
 * Initialize a newly added or relocated inbox directory by creating it if needed and writing 00_投递规范.md.
 */
function initializeInbox(libConfig, inbox, foldersInput = []) {
  if (!inbox || !inbox.path) throw new Error("收件箱路径不能为空");
  let createdDir = false;
  if (!fs.existsSync(inbox.path)) {
    fs.mkdirSync(inbox.path, { recursive: true });
    createdDir = true;
  }
  const specPath = writeDeliverySpec(libConfig, inbox, foldersInput);
  return {
    inboxPath: inbox.path,
    specPath,
    createdDir
  };
}

function escapeMdCell(str) {
  return String(str || "")
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

/**
 * Export eagle_index.json and eagle_index.md from in-memory Eagle items & folders.
 */
function exportLightweightIndex({ libraryPath, outputDir, folders = [], items = [], baseDate = new Date() }) {
  if (!outputDir) throw new Error("请先配置索引导出目录");
  const startMs = Date.now();
  const { idMap, treeLines } = buildFolderMaps(folders);

  const normalizedItems = [];
  for (const it of (items || [])) {
    if (!it || it.isDeleted) continue;
    const folderIds = Array.isArray(it.folders) ? it.folders : [];
    const folderNames = folderIds.map(fid => idMap[fid] || fid);
    const id = it.id || "";
    const filePath = it.filePath || (libraryPath && id && it.name && it.ext
      ? path.join(libraryPath, "images", `${id}.info`, `${it.name}.${it.ext}`)
      : "");

    normalizedItems.push({
      id,
      name: it.name || "",
      ext: it.ext || "",
      folders: folderNames,
      tags: Array.isArray(it.tags) ? it.tags : [],
      annotation: it.annotation || "",
      website: it.url || it.website || "",
      width: it.width || null,
      height: it.height || null,
      star: it.star || 0,
      mtime: it.mtime || it.modificationTime || 0,
      eagle_url: `eagle://item/${id}`,
      file_path: filePath
    });
  }

  normalizedItems.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  const nowIso = getNowIso(baseDate);

  const indexJsonObj = {
    generated_at: nowIso,
    library_path: libraryPath || "",
    total_items: normalizedItems.length,
    folders: (folders || []).filter(f => !f.parent).map(f => ({
      id: f.id,
      name: f.name,
      children_count: Array.isArray(f.children) ? f.children.length : 0
    })),
    items: normalizedItems
  };

  const jsonPath = path.join(outputDir, "eagle_index.json");
  const mdPath = path.join(outputDir, "eagle_index.md");
  writeJsonNoBom(jsonPath, indexJsonObj);

  let md = `# AIGC 视觉参考库轻量索引\n\n`;
  md += `> 生成时间：\`${nowIso}\`｜素材总数：**${normalizedItems.length}**｜资源库：\`${libraryPath || ""}\`\n`;
  md += `> AI 检索说明：请直接查本索引或 \`eagle_index.json\`，**严禁直接遍历 \`.library/images/\`**。\n\n`;
  md += `## 分类目录树\n\n`;
  md += (treeLines.length > 0 ? treeLines.join("\n") : "- （暂无分类）") + "\n\n";
  md += `## 素材总表\n\n`;
  md += `| ID | 名称 | 分类 | 标签 | 提示词/备注摘要 | Eagle 深链接 |\n`;
  md += `| --- | --- | --- | --- | --- | --- |\n`;
  for (const it of normalizedItems) {
    const annRaw = escapeMdCell(it.annotation);
    const ann = annRaw.length > 120 ? annRaw.slice(0, 117) + "..." : annRaw;
    const fStr = escapeMdCell(it.folders.join("、") || "未分类");
    const tStr = escapeMdCell(it.tags.join(", ") || "-");
    md += `| \`${it.id}\` | ${escapeMdCell(it.name)} | ${fStr} | ${tStr} | ${ann || "-"} | [${it.eagle_url}](${it.eagle_url}) |\n`;
  }

  writeTextNoBom(mdPath, md);

  return {
    totalItems: normalizedItems.length,
    folderCount: Object.keys(idMap).length,
    jsonPath,
    mdPath,
    jsonSize: fs.statSync(jsonPath).size,
    mdSize: fs.statSync(mdPath).size,
    generatedAt: nowIso,
    durationMs: Date.now() - startMs
  };
}

  return {
    CLOUD_TARGET_LIB,
    CLOUD_DEFAULT_INBOX,
    CLOUD_DEFAULT_INDEX,
    IMAGE_PREVIEW_EXTS,
    SUPPORTED_EXTS,
    getMediaKind,
    toPreviewFileUrl,
    getDefaultConfigPath,
    normalizeWinPath,
    getNowIso,
    getTodayDateStr,
    readJsonSafe,
    writeJsonNoBom,
    writeTextNoBom,
    makeInboxId,
    createInitialLibraryConfig,
    normalizeLibraryConfig,
    loadAllConfig,
    getLibraryConfig,
    saveLibraryConfig,
    normalizeTags,
    buildFolderMaps,
    resolveAllowedWhitelist,
    listInboxMediaFiles,
    scanInboxes,
    archiveImportedFiles,
    listArchiveBatches,
    deleteArchiveBatch,
    generateDeliverySpecMarkdown,
    getEffectiveDeliverySpecMarkdown,
    writeDeliverySpec,
    initializeInbox,
    exportLightweightIndex
  };
});

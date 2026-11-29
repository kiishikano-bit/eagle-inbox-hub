const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const TARGET_LIBRARY = "I:\\我的云端硬盘\\AIGC视觉参考库.library";
const INBOX_DIR = "I:\\我的云端硬盘\\Eagle收件箱";
const ARCHIVE_DIR = "I:\\我的云端硬盘\\Eagle收件箱\\_已入库归档";
const INDEX_DIR = "I:\\我的云端硬盘\\AIGC视觉参考库_索引";
const SCRIPT_DIR = "C:\\Users\\Admin\\.gemini\\config\\scripts";
const STATE_FILE = path.join(SCRIPT_DIR, "eagle-sync-state.json");
const LOG_FILE = path.join(SCRIPT_DIR, "eagle-inbox-sync.log");
const EAGLE_API_BASE = "http://localhost:41595/api";

const SUPPORTED_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tiff", ".tif", ".svg", ".avif",
  ".mp4", ".mov", ".webm", ".mkv", ".mp3", ".wav", ".flac", ".pdf", ".psd", ".ai"
]);

function parseArgs(argv) {
  let maxWait = 60;
  let retentionDays = 7;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--max-wait" && argv[i + 1]) {
      maxWait = Math.max(0, parseInt(argv[++i], 10) || 0);
    } else if (arg.startsWith("--max-wait=")) {
      maxWait = Math.max(0, parseInt(arg.split("=")[1], 10) || 0);
    } else if (arg === "--retention-days" && argv[i + 1]) {
      retentionDays = Math.max(1, parseInt(argv[++i], 10) || 7);
    } else if (arg.startsWith("--retention-days=")) {
      retentionDays = Math.max(1, parseInt(arg.split("=")[1], 10) || 7);
    }
  }
  return { maxWait, retentionDays };
}

function getBeijingNow() {
  const now = new Date();
  return new Date(now.getTime() + 8 * 3600 * 1000);
}

function getNowIso() {
  return getBeijingNow().toISOString().replace("Z", "+08:00").slice(0, 19) + "+08:00";
}

function getTodayDateStr() {
  return getBeijingNow().toISOString().slice(0, 10);
}

function getTimeCompact() {
  return getBeijingNow().toISOString().slice(11, 19).replace(/:/g, "");
}

function appendLog(message) {
  fs.mkdirSync(SCRIPT_DIR, { recursive: true });
  const line = `[${getNowIso()}] ${message}`;
  let lines = [];
  if (fs.existsSync(LOG_FILE)) {
    lines = fs.readFileSync(LOG_FILE, "utf8").split(/\r?\n/).filter(Boolean);
  }
  lines.push(line);
  if (lines.length > 300) {
    lines = lines.slice(lines.length - 300);
  }
  fs.writeFileSync(LOG_FILE, lines.join("\n") + "\n", "utf8");
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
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

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizeWinPath(p) {
  return String(p || "").replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();
}

function purgeExpiredArchives(retentionDays) {
  if (!fs.existsSync(ARCHIVE_DIR)) return false;
  const cutoffMs = getBeijingNow().getTime() - retentionDays * 86400 * 1000;
  const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);
  let purged = false;
  for (const entry of fs.readdirSync(ARCHIVE_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) continue;
    if (entry.name < cutoffDate) {
      const target = path.join(ARCHIVE_DIR, entry.name);
      fs.rmSync(target, { recursive: true, force: true });
      appendLog(`PURGED_ARCHIVE (${entry.name}, cutoff=${cutoffDate})`);
      purged = true;
    }
  }
  return purged;
}

function buildFolderMaps(folders, prefix = "", pathMap = {}, idMap = {}, treeLines = [], depth = 0) {
  for (const f of folders || []) {
    const fullPath = prefix ? `${prefix}/${f.name}` : f.name;
    pathMap[fullPath] = f.id;
    if (!pathMap[f.name]) pathMap[f.name] = f.id;
    idMap[f.id] = fullPath;
    treeLines.push(`${"  ".repeat(depth)}- ${f.name} (\`${f.id}\`)`);
    if (Array.isArray(f.children) && f.children.length > 0) {
      buildFolderMaps(f.children, fullPath, pathMap, idMap, treeLines, depth + 1);
    }
  }
  return { pathMap, idMap, treeLines };
}

function escapeMdCell(str) {
  return String(str || "")
    .replace(/\r?\n+/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function findMediaFileInInfo(infoDir, meta) {
  const expected = meta.name && meta.ext ? `${meta.name}.${meta.ext}` : "";
  if (expected && fs.existsSync(path.join(infoDir, expected))) {
    return path.join(infoDir, expected);
  }
  const files = fs.readdirSync(infoDir, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name);
  const candidate = files.find(n => n !== "metadata.json" && !n.endsWith("_thumbnail.png"));
  return candidate ? path.join(infoDir, candidate) : "";
}

function refreshIndexIfNeeded(force = false) {
  const libMetaPath = path.join(TARGET_LIBRARY, "metadata.json");
  const libMtimePath = path.join(TARGET_LIBRARY, "mtime.json");
  const indexJsonPath = path.join(INDEX_DIR, "eagle_index.json");
  const indexMdPath = path.join(INDEX_DIR, "eagle_index.md");

  const metaRaw = fs.existsSync(libMetaPath) ? fs.readFileSync(libMetaPath, "utf8") : "";
  const mtimeRaw = fs.existsSync(libMtimePath) ? fs.readFileSync(libMtimePath, "utf8") : "";
  const imagesDir = path.join(TARGET_LIBRARY, "images");
  const infoEntries = fs.existsSync(imagesDir)
    ? fs.readdirSync(imagesDir).filter(n => n.endsWith(".info")).sort()
    : [];
  const sha = crypto
    .createHash("sha256")
    .update(metaRaw + "\n" + mtimeRaw + "\n" + infoEntries.join(","), "utf8")
    .digest("hex");

  const state = readJsonSafe(STATE_FILE, {}) || {};
  const missingIndex = !fs.existsSync(indexJsonPath) || !fs.existsSync(indexMdPath);
  if (!force && !missingIndex && state.index_sha256 === sha) {
    return false;
  }

  const libMeta = readJsonSafe(libMetaPath, { folders: [] }) || { folders: [] };
  const { idMap, treeLines } = buildFolderMaps(libMeta.folders || []);
  const items = [];

  if (fs.existsSync(imagesDir)) {
    for (const entry of fs.readdirSync(imagesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.endsWith(".info")) continue;
      const infoDir = path.join(imagesDir, entry.name);
      const itemMeta = readJsonSafe(path.join(infoDir, "metadata.json"));
      if (!itemMeta || itemMeta.isDeleted) continue;

      const folderNames = (itemMeta.folders || []).map(fid => idMap[fid] || fid);
      const mediaPath = findMediaFileInInfo(infoDir, itemMeta);
      items.push({
        id: itemMeta.id || entry.name.replace(/\.info$/, ""),
        name: itemMeta.name || "",
        ext: itemMeta.ext || "",
        folders: folderNames,
        tags: Array.isArray(itemMeta.tags) ? itemMeta.tags : [],
        annotation: itemMeta.annotation || "",
        website: itemMeta.url || "",
        width: itemMeta.width || null,
        height: itemMeta.height || null,
        star: itemMeta.star || 0,
        mtime: itemMeta.mtime || itemMeta.modificationTime || 0,
        eagle_url: `eagle://item/${itemMeta.id || entry.name.replace(/\.info$/, "")}`,
        file_path: mediaPath
      });
    }
  }

  items.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  const nowIso = getNowIso();

  const indexJson = {
    generated_at: nowIso,
    library_path: TARGET_LIBRARY,
    total_items: items.length,
    folders: (libMeta.folders || []).map(f => ({ id: f.id, name: f.name, children_count: (f.children || []).length })),
    items
  };
  writeJsonNoBom(indexJsonPath, indexJson);

  let md = `# AIGC 视觉参考库轻量索引\n\n`;
  md += `> 生成时间：\`${nowIso}\`｜素材总数：**${items.length}**｜资源库：\`${TARGET_LIBRARY}\`\n`;
  md += `> AI 检索说明：请直接查本索引或 \`eagle_index.json\`，**严禁直接遍历 \`.library/images/\`**。\n\n`;
  md += `## 分类目录树\n\n`;
  md += (treeLines.length > 0 ? treeLines.join("\n") : "- （暂无分类）") + "\n\n";
  md += `## 素材总表\n\n`;
  md += `| ID | 名称 | 分类 | 标签 | 提示词/备注摘要 | Eagle 深链接 |\n`;
  md += `| --- | --- | --- | --- | --- | --- |\n`;
  for (const it of items) {
    const annRaw = escapeMdCell(it.annotation);
    const ann = annRaw.length > 120 ? annRaw.slice(0, 117) + "..." : annRaw;
    const fStr = escapeMdCell(it.folders.join("、") || "未分类");
    const tStr = escapeMdCell(it.tags.join(", ") || "-");
    md += `| \`${it.id}\` | ${escapeMdCell(it.name)} | ${fStr} | ${tStr} | ${ann || "-"} | [${it.eagle_url}](${it.eagle_url}) |\n`;
  }
  fs.mkdirSync(INDEX_DIR, { recursive: true });
  fs.writeFileSync(indexMdPath, md, "utf8");

  state.index_sha256 = sha;
  state.last_index_at = nowIso;
  writeJsonNoBom(STATE_FILE, state);
  appendLog(`INDEX_UPDATED (items=${items.length})`);
  return true;
}

function listPendingInboxFiles() {
  if (!fs.existsSync(INBOX_DIR)) return [];
  const pending = [];
  for (const entry of fs.readdirSync(INBOX_DIR, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const name = entry.name;
    const lower = name.toLowerCase();
    if (name === "00_投递规范.md" || lower === "desktop.ini" || name.startsWith(".")) continue;
    const ext = path.extname(lower);
    if (ext === ".json" || ext === ".tmp" || ext === ".crdownload" || ext === ".part") continue;
    if (!SUPPORTED_EXTS.has(ext)) continue;
    pending.push(path.join(INBOX_DIR, name));
  }
  pending.sort();
  return pending;
}

async function eagleApi(endpoint, method = "GET", bodyObj = null) {
  const opts = {
    method,
    signal: AbortSignal.timeout(3000)
  };
  if (bodyObj !== null) {
    opts.headers = { "Content-Type": "application/json" };
    opts.body = JSON.stringify(bodyObj);
  }
  const resp = await fetch(`${EAGLE_API_BASE}/${endpoint}`, opts);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  return resp.json();
}

async function ensureFolderPath(folderSpec, pathMap) {
  const parts = String(folderSpec || "").split("/").map(s => s.trim()).filter(Boolean);
  if (parts.length === 0) return "";
  let currentPath = "";
  let parentId = "";
  for (const part of parts) {
    currentPath = currentPath ? `${currentPath}/${part}` : part;
    if (pathMap[currentPath]) {
      parentId = pathMap[currentPath];
      continue;
    }
    if (!currentPath.includes("/") && pathMap[part]) {
      parentId = pathMap[part];
      continue;
    }
    const payload = parentId ? { folderName: part, parent: parentId } : { folderName: part };
    const created = await eagleApi("folder/create", "POST", payload);
    if (created && created.status === "success" && created.data && created.data.id) {
      parentId = created.data.id;
      pathMap[currentPath] = parentId;
      if (!pathMap[part]) pathMap[part] = parentId;
    } else {
      throw new Error(`Failed to create folder: ${currentPath}`);
    }
  }
  return parentId;
}

function moveWithCollisionGuard(srcPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const parsed = path.parse(srcPath);
  let destPath = path.join(destDir, parsed.base);
  if (fs.existsSync(destPath)) {
    destPath = path.join(destDir, `${parsed.name}_${getTimeCompact()}${parsed.ext}`);
  }
  try {
    fs.renameSync(srcPath, destPath);
  } catch {
    fs.copyFileSync(srcPath, destPath);
    fs.unlinkSync(srcPath);
  }
  return destPath;
}

async function main() {
  const { maxWait, retentionDays } = parseArgs(process.argv.slice(2));
  const targetMeta = path.join(TARGET_LIBRARY, "metadata.json");

  let waited = 0;
  while (!fs.existsSync(targetMeta) || !fs.existsSync(INBOX_DIR)) {
    if (waited >= maxWait) {
      appendLog(`SKIPPED_DRIVE_NOT_READY (waited=${waited}s)`);
      process.exit(0);
    }
    await sleep(5000);
    waited += 5;
  }

  purgeExpiredArchives(retentionDays);
  refreshIndexIfNeeded(false);

  const pendingFiles = listPendingInboxFiles();
  if (pendingFiles.length === 0) {
    process.exit(0);
  }

  let libInfo;
  try {
    libInfo = await eagleApi("library/info", "GET");
  } catch (err) {
    appendLog(`SKIPPED_EAGLE_NOT_RUNNING (pending=${pendingFiles.length}, reason=${err.message})`);
    process.exit(0);
  }

  const activeLibPath = (libInfo && libInfo.data && libInfo.data.library && libInfo.data.library.path) || "";
  if (normalizeWinPath(activeLibPath) !== normalizeWinPath(TARGET_LIBRARY)) {
    appendLog(`SKIPPED_OTHER_LIBRARY_ACTIVE (active=${activeLibPath}, pending=${pendingFiles.length})`);
    process.exit(0);
  }

  const folderResp = await eagleApi("folder/list", "GET");
  const { pathMap } = buildFolderMaps((folderResp && folderResp.data) || []);

  const dateFolder = path.join(ARCHIVE_DIR, getTodayDateStr());
  let importedCount = 0;

  for (const filePath of pendingFiles) {
    const parsed = path.parse(filePath);
    const stemJson = path.join(parsed.dir, `${parsed.name}.json`);
    const fullJson = path.join(parsed.dir, `${parsed.base}.json`);
    const metaFile = fs.existsSync(stemJson) ? stemJson : (fs.existsSync(fullJson) ? fullJson : "");
    const meta = metaFile ? (readJsonSafe(metaFile, {}) || {}) : {};

    const itemName = meta.name ? String(meta.name) : parsed.name;
    const rawFolders = Array.isArray(meta.folders) ? meta.folders.map(x => String(x).trim()).filter(Boolean) : [];
    const primaryFolder = rawFolders[0] || "";
    const extraFolders = rawFolders.slice(1).map(f => f.split("/").pop().trim()).filter(Boolean);

    const tagSet = new Set(Array.isArray(meta.tags) ? meta.tags.map(t => String(t).trim()).filter(Boolean) : []);
    for (const ef of extraFolders) tagSet.add(ef);

    let folderId = "";
    if (primaryFolder) {
      folderId = await ensureFolderPath(primaryFolder, pathMap);
    }

    const payload = {
      path: filePath,
      name: itemName
    };
    if (meta.website) payload.website = String(meta.website);
    if (meta.annotation) payload.annotation = String(meta.annotation);
    if (tagSet.size > 0) payload.tags = Array.from(tagSet);
    if (folderId) payload.folderId = folderId;

    const addResp = await eagleApi("item/addFromPath", "POST", payload);
    if (!addResp || addResp.status !== "success") {
      appendLog(`IMPORT_FAILED (${parsed.base}, resp=${JSON.stringify(addResp)})`);
      continue;
    }

    // Wait for Eagle async background copy to commit item into images/<id>.info/ before moving source file
    const itemId = typeof addResp.data === "string" ? addResp.data.trim() : "";
    let committed = false;
    if (itemId) {
      const infoDir = path.join(TARGET_LIBRARY, "images", `${itemId}.info`);
      const itemMetaPath = path.join(infoDir, "metadata.json");
      for (let w = 0; w < 30; w++) {
        if (fs.existsSync(itemMetaPath)) {
          const filesInInfo = fs.readdirSync(infoDir).filter(n => n !== "metadata.json" && !n.endsWith("_thumbnail.png"));
          if (filesInInfo.length > 0) {
            committed = true;
            break;
          }
        }
        await sleep(500);
      }
    } else {
      await sleep(1500);
      committed = true;
    }

    if (!committed) {
      appendLog(`IMPORT_COMMIT_TIMEOUT (${parsed.base}, id=${itemId || "unknown"})`);
      continue;
    }

    moveWithCollisionGuard(filePath, dateFolder);
    if (metaFile && fs.existsSync(metaFile)) {
      moveWithCollisionGuard(metaFile, dateFolder);
    }
    importedCount++;
    appendLog(`IMPORTED (${parsed.base} -> id=${itemId || "?"}, folder=${primaryFolder || "未分类"})`);
  }

  if (importedCount > 0) {
    await sleep(1500);
    refreshIndexIfNeeded(true);
  }
}

main().catch(err => {
  appendLog(`ERROR (${err && err.stack ? err.stack.split("\n")[0] : String(err)})`);
  process.exit(1);
});

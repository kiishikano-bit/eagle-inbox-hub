(function eagleInboxHubApp() {
  "use strict";

  const fs = require("fs");
  const path = require("path");
  const core = (typeof window !== "undefined" && window.EagleInboxHubCore)
    ? window.EagleInboxHubCore
    : require(path.join(__dirname, "core.js"));

  const state = {
    libraryPath: "",
    libraryName: "",
    libConfig: null,
    folders: [],
    folderMaps: { pathMap: {}, idMap: {}, treeLines: [], flatOptions: [], rootNodes: [] },
    previewItems: [],
    archiveBatches: [],
    isImporting: false
  };

  let hasInitialized = false;

  function $(id) {
    return document.getElementById(id);
  }

  function setToast(msg, isError = false) {
    const el = $("toast-bar");
    if (!el) return;
    el.textContent = `[${new Date().toLocaleTimeString("zh-CN", { hour12: false })}] ${msg}`;
    el.style.color = isError ? "var(--danger)" : "var(--muted)";
  }

  function reportInitError(err) {
    const msg = err && err.message ? err.message : String(err);
    const libNameEl = $("lib-name");
    if (libNameEl && libNameEl.textContent === "加载中...") {
      libNameEl.textContent = "加载失败";
    }
    setToast(`初始化异常：${msg}`, true);
  }

  if (typeof window !== "undefined") {
    window.addEventListener("error", evt => {
      reportInitError(evt && (evt.error || evt.message) ? (evt.error || evt.message) : "未知脚本错误");
    });
    window.addEventListener("unhandledrejection", evt => {
      reportInitError(evt && evt.reason ? evt.reason : "未处理的异步异常");
    });
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    let idx = 0;
    let val = bytes;
    while (val >= 1024 && idx < units.length - 1) {
      val /= 1024;
      idx++;
    }
    return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function applyTheme() {
    try {
      if (typeof eagle !== "undefined" && eagle.app && typeof eagle.app.isDarkColors === "function") {
        document.documentElement.setAttribute("data-theme", eagle.app.isDarkColors() ? "dark" : "light");
      }
    } catch {}
  }

  async function getActiveLibraryInfo() {
    if (typeof eagle === "undefined") {
      return { libraryPath: core.CLOUD_TARGET_LIB, libraryName: "AIGC视觉参考库" };
    }

    let libPath = "";
    let libName = "";

    try {
      if (eagle.library) {
        libPath = eagle.library.path || "";
        libName = eagle.library.name || "";
        if (!libPath && typeof eagle.library.info === "function") {
          const info = await eagle.library.info();
          if (info && info.library) {
            libPath = info.library.path || "";
            libName = info.library.name || libName;
          } else if (info && info.path) {
            libPath = info.path || "";
            libName = info.name || libName;
          }
        }
      }
    } catch {}

    if (!libPath && typeof fetch === "function") {
      try {
        const resp = await fetch("http://localhost:41595/api/library/info", {
          signal: AbortSignal.timeout(2500)
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json && json.data && json.data.library) {
            libPath = json.data.library.path || "";
            libName = json.data.library.name || libName;
          }
        }
      } catch {}
    }

    return { libraryPath: libPath, libraryName: libName };
  }

  function serializeEagleFolder(f) {
    if (!f || !f.id) return null;
    const rawChildren = Array.isArray(f.children) ? f.children : [];
    return {
      id: String(f.id),
      name: String(f.name || ""),
      parent: f.parent ? String(f.parent) : "",
      children: rawChildren.map(serializeEagleFolder).filter(Boolean)
    };
  }

  async function loadFoldersFromEagle() {
    if (typeof eagle === "undefined" || !eagle.folder || typeof eagle.folder.getAll !== "function") {
      return [];
    }
    const folders = await eagle.folder.getAll();
    return Array.isArray(folders) ? folders.map(serializeEagleFolder).filter(Boolean) : [];
  }

  async function ensureFolderPathViaEagle(folderSpec) {
    const parts = String(folderSpec || "").split("/").map(s => s.trim()).filter(Boolean);
    if (parts.length === 0) return "";

    const pathMap = state.folderMaps.pathMap || {};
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

      let created;
      if (parentId && typeof eagle.folder.createSubfolder === "function") {
        created = await eagle.folder.createSubfolder(parentId, { name: part });
      } else {
        const opts = parentId ? { name: part, parent: parentId } : { name: part };
        created = await eagle.folder.create(opts);
      }

      if (!created || !created.id) {
        throw new Error(`创建分类失败: ${currentPath}`);
      }
      parentId = created.id;
      pathMap[currentPath] = parentId;
      if (!pathMap[part]) pathMap[part] = parentId;
      state.folderMaps.idMap[parentId] = currentPath;
    }

    return parentId;
  }

  async function refreshLibraryContext(triggerAutoScan = false) {
    hasInitialized = true;
    try {
      applyTheme();
      const { libraryPath, libraryName } = await getActiveLibraryInfo();
      state.libraryPath = libraryPath;
      state.libraryName = libraryName || path.basename(libraryPath || "", ".library") || "未识别资源库";
      state.libConfig = core.getLibraryConfig(state.libraryPath, state.libraryName);

      $("lib-name").textContent = state.libConfig.libraryName || state.libraryName;
      $("lib-path").textContent = state.libraryPath || "未检测到路径";
      $("lib-path").title = state.libraryPath || "";
      $("config-file-path").textContent = core.getDefaultConfigPath();

      state.folders = await loadFoldersFromEagle();
      state.folderMaps = core.buildFolderMaps(state.folders);

      renderAll();
      if (triggerAutoScan && state.libConfig.automation && state.libConfig.automation.autoScanOnOpen) {
        runScan(true);
      } else {
        refreshArchiveList(true);
      }
      setToast(`已加载资源库：${$("lib-name").textContent}`);
    } catch (err) {
      reportInitError(err);
    }
  }

  function renderAll() {
    renderInboxes();
    renderRulesTab();
    renderIndexTab();
    renderAutoTab();
    renderPreviewTable();
    renderArchiveTable();
  }

  function renderInboxes() {
    const container = $("inbox-list");
    const inboxes = (state.libConfig && state.libConfig.inboxes) || [];
    if (inboxes.length === 0) {
      container.innerHTML = `<div class="card"><div class="subtext">当前资源库尚未配置收件箱，点击右上角「+ 添加收件箱」开始。</div></div>`;
      return;
    }

    container.innerHTML = inboxes.map(ibx => {
      const exists = !!(ibx.path && fs.existsSync(ibx.path));
      const statusBadge = !ibx.enabled
        ? `<span class="badge badge-outline">已停用</span>`
        : (exists ? `<span class="badge badge-ok">就绪</span>` : `<span class="badge badge-err">目录不存在</span>`);

      return `
        <div class="inbox-card" data-inbox-id="${escapeHtml(ibx.id)}">
          <div class="inbox-card-head">
            <div class="inbox-card-title">${escapeHtml(ibx.name)}</div>
            ${statusBadge}
          </div>
          <div class="inbox-card-path">收件箱：${escapeHtml(ibx.path)}</div>
          <div class="inbox-card-path">归档至：${escapeHtml(ibx.archiveDir || path.join(ibx.path || "", "_已入库归档"))}</div>
          <div class="inbox-card-path">默认分类：${escapeHtml(ibx.defaultFolderName || "未分类")} ｜ 默认标签：${escapeHtml((ibx.defaultTags || []).join(", ") || "无")}</div>
          <div class="inbox-card-actions">
            <button class="btn btn-xs btn-secondary js-toggle-inbox">${ibx.enabled ? "停用" : "启用"}</button>
            <button class="btn btn-xs btn-secondary js-edit-inbox">编辑</button>
            <button class="btn btn-xs btn-secondary js-open-inbox">打开目录</button>
            <button class="btn btn-xs btn-danger js-del-inbox">移除</button>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".inbox-card").forEach(card => {
      const id = card.getAttribute("data-inbox-id");
      const inbox = state.libConfig.inboxes.find(x => x.id === id);
      if (!inbox) return;

      card.querySelector(".js-toggle-inbox").onclick = () => {
        inbox.enabled = !inbox.enabled;
        core.saveLibraryConfig(state.libraryPath, state.libConfig);
        renderAll();
        setToast(`${inbox.name} 已${inbox.enabled ? "启用" : "停用"}`);
      };
      card.querySelector(".js-edit-inbox").onclick = () => openInboxModal(inbox);
      card.querySelector(".js-open-inbox").onclick = () => openPathInOS(inbox.path);
      card.querySelector(".js-del-inbox").onclick = () => {
        if (!confirm(`确认从当前库配置中移除收件箱「${inbox.name}」？（不会删除磁盘文件）`)) return;
        state.libConfig.inboxes = state.libConfig.inboxes.filter(x => x.id !== id);
        core.saveLibraryConfig(state.libraryPath, state.libConfig);
        renderAll();
        setToast(`已移除收件箱 ${inbox.name}`);
      };
    });
  }

  function renderPreviewTable() {
    const tbody = $("preview-tbody");
    $("pill-pending").textContent = String(state.previewItems.length);

    if (state.previewItems.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">当前已启用收件箱没有待吸附素材</td></tr>`;
      return;
    }

    tbody.innerHTML = state.previewItems.map(item => {
      const metaBadge = item.hasJson
        ? `<span class="badge badge-ok">带 .json</span>`
        : `<span class="badge badge-warn">裸图兜底</span>`;
      const folderHtml = (item.targetFolders.length > 0 ? item.targetFolders : ["未分类"]).map(f => {
        const isNew = item.missingFolders.includes(f);
        return `<span class="badge ${isNew ? "badge-warn" : ""}">${escapeHtml(f)}${isNew ? " (新建)" : ""}</span>`;
      }).join(" ");
      const tagHtml = item.tags.length > 0 ? escapeHtml(item.tags.join(", ")) : "-";
      const ann = item.annotation ? (item.annotation.length > 60 ? item.annotation.slice(0, 57) + "..." : item.annotation) : "-";

      return `
        <tr>
          <td><strong>${escapeHtml(item.fileName)}</strong><div class="subtext">${formatBytes(item.sizeBytes)}</div></td>
          <td>${escapeHtml(item.inboxName)}</td>
          <td>${metaBadge}</td>
          <td>${folderHtml}</td>
          <td>${tagHtml}</td>
          <td>${escapeHtml(ann)}</td>
        </tr>
      `;
    }).join("");
  }

  function runScan(silent = false) {
    if (!state.libConfig) return { items: [], inboxSummaries: [] };
    const res = core.scanInboxes(state.libConfig, state.folderMaps);
    state.previewItems = res.items;
    renderPreviewTable();
    $("scan-status-text").textContent = `最近扫描：共 ${res.items.length} 个待吸附素材（涉及 ${res.inboxSummaries.length} 个已启用收件箱）`;
    if (!silent) {
      setToast(`扫描完成：发现 ${res.items.length} 个待吸附素材`);
    }
    return res;
  }

  async function runManualImport() {
    if (state.isImporting) return;
    const scanRes = runScan(true);
    const items = scanRes.items;
    if (items.length === 0) {
      setToast("没有待吸附的素材");
      return;
    }

    state.isImporting = true;
    $("btn-run-import").disabled = true;
    $("btn-scan-inbox").disabled = true;

    const progCard = $("import-progress-card");
    const progBar = $("import-progress-bar");
    const progTitle = $("import-progress-title");
    const progCount = $("import-progress-count");
    const pillsEl = $("import-summary-pills");
    const logEl = $("import-result-list");

    progCard.classList.remove("hidden");
    progTitle.textContent = "正在执行手动吸附...";
    progCount.textContent = `0 / ${items.length}`;
    progBar.style.width = "0%";
    pillsEl.innerHTML = "";
    logEl.innerHTML = "";

    let okCount = 0;
    let failCount = 0;
    const createdFolders = new Set();

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      progTitle.textContent = `正在导入：${it.fileName}`;
      try {
        const folderIds = [];
        for (const spec of it.targetFolders) {
          const beforeCount = Object.keys(state.folderMaps.idMap).length;
          const fid = await ensureFolderPathViaEagle(spec);
          if (fid) {
            folderIds.push(fid);
            if (Object.keys(state.folderMaps.idMap).length > beforeCount) {
              createdFolders.add(spec);
            }
          }
        }

        const opts = {
          name: it.itemName,
          tags: it.tags,
          folders: folderIds
        };
        if (it.annotation) opts.annotation = it.annotation;
        if (it.website) opts.website = it.website;

        const itemId = await eagle.item.addFromPath(it.filePath, opts);
        if (!itemId) throw new Error("addFromPath 未返回有效素材 ID");

        const committed = await eagle.item.getById(itemId);
        if (!committed || !committed.id) {
          throw new Error(`入库校验未确认素材 ID: ${itemId}`);
        }

        const archived = core.archiveImportedFiles(it.filePath, it.metaFilePath, it.archiveDir);
        okCount++;
        logEl.innerHTML += `<div class="result-row"><span class="badge badge-ok">成功</span> <strong>${escapeHtml(it.fileName)}</strong> → ID: <code>${escapeHtml(itemId)}</code>｜分类：${escapeHtml(it.targetFolders.join("、") || "未分类")}｜归档至：<code>${escapeHtml(path.basename(archived.dateFolder))}</code></div>`;
      } catch (err) {
        failCount++;
        logEl.innerHTML += `<div class="result-row"><span class="badge badge-err">失败</span> <strong>${escapeHtml(it.fileName)}</strong>：${escapeHtml(err && err.message ? err.message : String(err))}（已保留原文件待重试）</div>`;
      }

      const pct = Math.round(((i + 1) / items.length) * 100);
      progBar.style.width = `${pct}%`;
      progCount.textContent = `${i + 1} / ${items.length}`;
    }

    progTitle.textContent = "本轮手动吸附完成";
    pillsEl.innerHTML = `
      <span class="badge badge-ok">成功 ${okCount}</span>
      <span class="badge ${failCount > 0 ? "badge-err" : "badge-outline"}">失败 ${failCount}</span>
      <span class="badge">新建分类 ${createdFolders.size}</span>
    `;

    state.folders = await loadFoldersFromEagle();
    state.folderMaps = core.buildFolderMaps(state.folders);
    runScan(true);
    refreshArchiveList(true);

    if (okCount > 0 && state.libConfig.automation && state.libConfig.automation.autoRefreshIndexAfterImport) {
      await runExportIndex(true);
    }

    state.isImporting = false;
    $("btn-run-import").disabled = false;
    $("btn-scan-inbox").disabled = false;
    setToast(`吸附完成：成功 ${okCount} 项，失败 ${failCount} 项`);
  }

  function refreshArchiveList(silent = false) {
    if (!state.libConfig) return;
    state.archiveBatches = core.listArchiveBatches(state.libConfig);
    renderArchiveTable();
    if (!silent) setToast(`已刷新归档列表（共 ${state.archiveBatches.length} 个日期批次）`);
  }

  function renderArchiveTable() {
    const tbody = $("archive-tbody");
    $("pill-archive").textContent = String(state.archiveBatches.length);
    $("chk-archive-all").checked = false;

    if (state.archiveBatches.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">暂无按日期归档的历史文件</td></tr>`;
      return;
    }

    tbody.innerHTML = state.archiveBatches.map((b, idx) => `
      <tr>
        <td><input type="checkbox" class="chk-archive-item" data-idx="${idx}" /></td>
        <td><strong>${escapeHtml(b.dateStr)}</strong></td>
        <td>${escapeHtml(b.inboxName)}</td>
        <td>${b.fileCount}</td>
        <td>${formatBytes(b.totalBytes)}</td>
        <td>${b.ageDays === 0 ? "今天" : `${b.ageDays} 天前`}</td>
        <td>
          <button class="btn btn-xs btn-secondary js-open-batch" data-idx="${idx}">打开目录</button>
          <button class="btn btn-xs btn-danger js-del-batch" data-idx="${idx}">删除</button>
        </td>
      </tr>
    `).join("");

    tbody.querySelectorAll(".js-open-batch").forEach(btn => {
      const b = state.archiveBatches[Number(btn.getAttribute("data-idx"))];
      btn.onclick = () => openPathInOS(b.batchPath);
    });

    tbody.querySelectorAll(".js-del-batch").forEach(btn => {
      const b = state.archiveBatches[Number(btn.getAttribute("data-idx"))];
      btn.onclick = () => {
        if (!confirm(`确认永久删除归档「${b.inboxName} / ${b.dateStr}」（共 ${b.fileCount} 个文件，${formatBytes(b.totalBytes)}）？此操作不可撤销。`)) return;
        core.deleteArchiveBatch(b.batchPath, b.archiveRoot);
        refreshArchiveList(true);
        setToast(`已删除归档 ${b.dateStr}`);
      };
    });
  }

  function deleteSelectedArchives() {
    const checked = Array.from(document.querySelectorAll(".chk-archive-item:checked"))
      .map(el => state.archiveBatches[Number(el.getAttribute("data-idx"))])
      .filter(Boolean);
    if (checked.length === 0) {
      setToast("请先勾选要删除的归档日期", true);
      return;
    }
    const totalFiles = checked.reduce((s, b) => s + b.fileCount, 0);
    if (!confirm(`确认删除选中的 ${checked.length} 个归档日期目录（共 ${totalFiles} 个文件）？`)) return;

    for (const b of checked) {
      core.deleteArchiveBatch(b.batchPath, b.archiveRoot);
    }
    refreshArchiveList(true);
    setToast(`已删除 ${checked.length} 个归档目录`);
  }

  function purgeOldArchives(days = 7) {
    const targets = state.archiveBatches.filter(b => b.ageDays >= days);
    if (targets.length === 0) {
      setToast(`没有超过 ${days} 天的归档目录`);
      return;
    }
    const totalFiles = targets.reduce((s, b) => s + b.fileCount, 0);
    if (!confirm(`确认清理 ${targets.length} 个 ${days} 天前的归档目录（共 ${totalFiles} 个文件）？`)) return;

    for (const b of targets) {
      core.deleteArchiveBatch(b.batchPath, b.archiveRoot);
    }
    refreshArchiveList(true);
    setToast(`已清理 ${targets.length} 个过期归档目录`);
  }

  function renderRulesTab() {
    const inboxes = state.libConfig.inboxes || [];
    const defaultsContainer = $("inbox-defaults-container");
    const folderOptions = state.folderMaps.flatOptions || [];

    if (inboxes.length === 0) {
      defaultsContainer.innerHTML = `<div class="subtext">请先在「收件箱与吸附」页添加收件箱。</div>`;
    } else {
      defaultsContainer.innerHTML = inboxes.map((ibx, idx) => {
        const optionsHtml = [`<option value="">（未分类 / 不指定默认目录）</option>`]
          .concat(folderOptions.map(fo => {
            const selected = (ibx.defaultFolderId && ibx.defaultFolderId === fo.id) || (ibx.defaultFolderName === fo.path || ibx.defaultFolderName === fo.name);
            return `<option value="${escapeHtml(fo.path)}" data-fid="${escapeHtml(fo.id)}" ${selected ? "selected" : ""}>${escapeHtml(fo.path)}</option>`;
          }))
          .join("");

        return `
          <div class="card" style="background: var(--surface-2);">
            <div style="font-weight:700; margin-bottom:8px;">${escapeHtml(ibx.name)}</div>
            <div class="form-row">
              <label>裸图/无指定分类时的默认文件夹</label>
              <select class="js-inbox-default-folder" data-idx="${idx}">${optionsHtml}</select>
            </div>
            <div class="form-row" style="margin-bottom:0;">
              <label>默认追加标签（逗号分隔）</label>
              <input type="text" class="js-inbox-default-tags" data-idx="${idx}" value="${escapeHtml((ibx.defaultTags || []).join(", "))}" placeholder="例如：收件箱入库, 待整理" />
            </div>
          </div>
        `;
      }).join("");
    }

    const tr = state.libConfig.tagRules || {};
    $("rule-trim-spaces").checked = tr.trimSpaces !== false;
    $("rule-deduplicate").checked = tr.deduplicate !== false;
    $("rule-case-normalize").checked = !!tr.caseNormalize;

    const synContainer = $("synonyms-list");
    const syns = tr.synonyms || [];
    synContainer.innerHTML = syns.map((s, idx) => `
      <div class="inline-pair" data-syn-idx="${idx}">
        <input type="text" class="js-syn-from" value="${escapeHtml(s.from)}" placeholder="原写法，如 seedream 5.5" />
        <span style="text-align:center;color:var(--muted);">→</span>
        <input type="text" class="js-syn-to" value="${escapeHtml(s.to)}" placeholder="规范写法，如 Seedream5.5" />
        <button class="btn btn-xs btn-danger js-del-syn">删</button>
      </div>
    `).join("") || `<div class="subtext">暂无同义词映射</div>`;

    synContainer.querySelectorAll(".js-del-syn").forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.parentElement.getAttribute("data-syn-idx"));
        state.libConfig.tagRules.synonyms.splice(idx, 1);
        renderRulesTab();
      };
    });

    const grpContainer = $("tag-groups-list");
    const grps = tr.standardTagGroups || [];
    grpContainer.innerHTML = grps.map((g, idx) => `
      <div class="inline-group" data-grp-idx="${idx}">
        <input type="text" class="js-grp-name" value="${escapeHtml(g.group)}" placeholder="分组名，如 镜头景别" />
        <input type="text" class="js-grp-tags" value="${escapeHtml((g.tags || []).join(", "))}" placeholder="标签列表，逗号分隔" />
        <button class="btn btn-xs btn-danger js-del-grp">删</button>
      </div>
    `).join("") || `<div class="subtext">暂无标准标签分组</div>`;

    grpContainer.querySelectorAll(".js-del-grp").forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.parentElement.getAttribute("data-grp-idx"));
        state.libConfig.tagRules.standardTagGroups.splice(idx, 1);
        renderRulesTab();
      };
    });
  }

  function collectRulesFromUI() {
    document.querySelectorAll(".js-inbox-default-folder").forEach(sel => {
      const idx = Number(sel.getAttribute("data-idx"));
      const ibx = state.libConfig.inboxes[idx];
      if (!ibx) return;
      const opt = sel.options[sel.selectedIndex];
      ibx.defaultFolderName = sel.value || "";
      ibx.defaultFolderId = opt ? (opt.getAttribute("data-fid") || "") : "";
    });

    document.querySelectorAll(".js-inbox-default-tags").forEach(inp => {
      const idx = Number(inp.getAttribute("data-idx"));
      const ibx = state.libConfig.inboxes[idx];
      if (!ibx) return;
      ibx.defaultTags = inp.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
    });

    const synonyms = [];
    document.querySelectorAll("#synonyms-list .inline-pair").forEach(row => {
      const from = row.querySelector(".js-syn-from").value.trim();
      const to = row.querySelector(".js-syn-to").value.trim();
      if (from && to) synonyms.push({ from, to });
    });

    const standardTagGroups = [];
    document.querySelectorAll("#tag-groups-list .inline-group").forEach(row => {
      const group = row.querySelector(".js-grp-name").value.trim();
      const tags = row.querySelector(".js-grp-tags").value.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
      if (group) standardTagGroups.push({ group, tags });
    });

    state.libConfig.tagRules = {
      trimSpaces: $("rule-trim-spaces").checked,
      deduplicate: $("rule-deduplicate").checked,
      caseNormalize: $("rule-case-normalize").checked,
      synonyms,
      standardTagGroups
    };

    core.saveLibraryConfig(state.libraryPath, state.libConfig);
  }

  function syncDeliverySpecs() {
    collectRulesFromUI();
    const enabled = (state.libConfig.inboxes || []).filter(i => i.enabled && i.path);
    if (enabled.length === 0) {
      setToast("没有可同步的已启用收件箱", true);
      return;
    }
    let written = 0;
    for (const ibx of enabled) {
      core.writeDeliverySpec(state.libConfig, ibx, state.folders);
      written++;
    }
    setToast(`已向 ${written} 个收件箱同步写入最新 00_投递规范.md`);
  }

  function renderIndexTab() {
    const cfg = state.libConfig.indexConfig || {};
    $("index-output-dir").value = cfg.outputDir || "";
    $("idx-stat-time").textContent = cfg.lastGeneratedAt || "尚未生成";
    $("idx-stat-count").textContent = String(cfg.lastItemCount || 0);
    $("idx-stat-files").textContent = cfg.outputDir
      ? `${path.join(cfg.outputDir, "eagle_index.md")} / .json`
      : "请先设置导出目录";
  }

  async function runExportIndex(silent = false) {
    const dir = $("index-output-dir").value.trim();
    if (!dir) {
      setToast("请先填写或选择 AI 轻索引导出目录", true);
      return;
    }
    state.libConfig.indexConfig.outputDir = dir;

    try {
      setToast("正在读取当前库全量素材并导出轻索引...");
      const folders = await loadFoldersFromEagle();
      const items = (typeof eagle !== "undefined" && eagle.item && typeof eagle.item.getAll === "function")
        ? await eagle.item.getAll()
        : [];

      const stats = core.exportLightweightIndex({
        libraryPath: state.libraryPath,
        outputDir: dir,
        folders,
        items
      });

      state.libConfig.indexConfig.lastGeneratedAt = stats.generatedAt;
      state.libConfig.indexConfig.lastItemCount = stats.totalItems;
      state.libConfig.indexConfig.lastDurationMs = stats.durationMs;
      core.saveLibraryConfig(state.libraryPath, state.libConfig);
      renderIndexTab();

      if (!silent) {
        setToast(`轻索引更新完成：共 ${stats.totalItems} 项，耗时 ${stats.durationMs} ms`);
      }
    } catch (err) {
      setToast(`索引导出失败：${err && err.message ? err.message : String(err)}`, true);
    }
  }

  function renderAutoTab() {
    const auto = state.libConfig.automation || {};
    $("auto-scan-open").checked = !!auto.autoScanOnOpen;
    $("auto-refresh-index").checked = !!auto.autoRefreshIndexAfterImport;
  }

  function openInboxModal(inbox = null) {
    $("modal-inbox-title").textContent = inbox ? "编辑收件箱" : "添加收件箱";
    $("edit-inbox-id").value = inbox ? inbox.id : "";
    $("edit-inbox-name").value = inbox ? inbox.name : "";
    $("edit-inbox-path").value = inbox ? inbox.path : "";
    $("edit-inbox-archive").value = inbox ? (inbox.archiveDir || "") : "";
    $("modal-inbox").classList.remove("hidden");
  }

  function closeInboxModal() {
    $("modal-inbox").classList.add("hidden");
  }

  function saveInboxModal() {
    const id = $("edit-inbox-id").value.trim();
    const name = $("edit-inbox-name").value.trim();
    const ibxPath = $("edit-inbox-path").value.trim();
    const archiveInput = $("edit-inbox-archive").value.trim();

    if (!name || !ibxPath) {
      setToast("请填写收件箱名称和目录路径", true);
      return;
    }

    const archiveDir = archiveInput || path.join(ibxPath, "_已入库归档");
    if (id) {
      const existing = state.libConfig.inboxes.find(x => x.id === id);
      if (existing) {
        existing.name = name;
        existing.path = ibxPath;
        existing.archiveDir = archiveDir;
      }
    } else {
      state.libConfig.inboxes.push({
        id: core.makeInboxId(name),
        name,
        path: ibxPath,
        enabled: true,
        archiveDir,
        defaultFolderId: "",
        defaultFolderName: "",
        defaultTags: []
      });
    }

    core.saveLibraryConfig(state.libraryPath, state.libConfig);
    closeInboxModal();
    renderAll();
    setToast(`已保存收件箱「${name}」`);
  }

  async function browseDirectory(title) {
    if (typeof eagle === "undefined" || !eagle.dialog || typeof eagle.dialog.showOpenDialog !== "function") {
      return "";
    }
    const res = await eagle.dialog.showOpenDialog({
      title,
      properties: ["openDirectory", "createDirectory"]
    });
    if (!res || res.canceled || !res.filePaths || res.filePaths.length === 0) return "";
    return res.filePaths[0];
  }

  async function openPathInOS(targetPath) {
    if (!targetPath) {
      setToast("路径为空", true);
      return;
    }
    if (!fs.existsSync(targetPath)) {
      fs.mkdirSync(targetPath, { recursive: true });
    }
    if (typeof eagle !== "undefined" && eagle.shell && typeof eagle.shell.openPath === "function") {
      await eagle.shell.openPath(targetPath);
    } else {
      setToast(`路径：${targetPath}`);
    }
  }

  function bindEvents() {
    document.querySelectorAll("#main-tabs .tab").forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll("#main-tabs .tab").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        $(btn.getAttribute("data-tab")).classList.add("active");
      };
    });

    $("btn-refresh-lib").onclick = () => refreshLibraryContext(false);
    $("btn-add-inbox").onclick = () => openInboxModal(null);
    $("btn-cancel-inbox").onclick = closeInboxModal;
    $("btn-save-inbox").onclick = saveInboxModal;

    $("btn-browse-inbox-path").onclick = async () => {
      const p = await browseDirectory("选择收件箱目录");
      if (p) $("edit-inbox-path").value = p;
    };
    $("btn-browse-archive-path").onclick = async () => {
      const p = await browseDirectory("选择归档存放目录");
      if (p) $("edit-inbox-archive").value = p;
    };

    $("btn-scan-inbox").onclick = () => runScan(false);
    $("btn-run-import").onclick = () => runManualImport();

    $("chk-archive-all").onchange = e => {
      document.querySelectorAll(".chk-archive-item").forEach(chk => {
        chk.checked = e.target.checked;
      });
    };
    $("btn-refresh-archives").onclick = () => refreshArchiveList(false);
    $("btn-delete-selected-archives").onclick = deleteSelectedArchives;
    $("btn-purge-7days").onclick = () => purgeOldArchives(7);

    $("btn-add-synonym").onclick = () => {
      collectRulesFromUI();
      state.libConfig.tagRules.synonyms.push({ from: "", to: "" });
      renderRulesTab();
    };
    $("btn-add-tag-group").onclick = () => {
      collectRulesFromUI();
      state.libConfig.tagRules.standardTagGroups.push({ group: "", tags: [] });
      renderRulesTab();
    };
    $("btn-save-rules").onclick = () => {
      collectRulesFromUI();
      renderAll();
      setToast("已保存当前库的投递与标签规范");
    };
    $("btn-sync-spec").onclick = syncDeliverySpecs;

    $("btn-browse-index-dir").onclick = async () => {
      const p = await browseDirectory("选择 AI 轻索引导出目录");
      if (p) $("index-output-dir").value = p;
    };
    $("btn-save-index-dir").onclick = () => {
      state.libConfig.indexConfig.outputDir = $("index-output-dir").value.trim();
      core.saveLibraryConfig(state.libraryPath, state.libConfig);
      renderIndexTab();
      setToast("已保存索引导出目录");
    };
    $("btn-open-index-dir").onclick = () => openPathInOS($("index-output-dir").value.trim());
    $("btn-export-index").onclick = () => runExportIndex(false);

    $("btn-save-auto").onclick = () => {
      state.libConfig.automation = {
        autoScanOnOpen: $("auto-scan-open").checked,
        autoRefreshIndexAfterImport: $("auto-refresh-index").checked
      };
      core.saveLibraryConfig(state.libraryPath, state.libConfig);
      setToast("已保存轻量内部自动化设置");
    };
    $("btn-open-config-dir").onclick = () => openPathInOS(path.dirname(core.getDefaultConfigPath()));
  }

  bindEvents();

  if (typeof eagle !== "undefined") {
    eagle.onPluginCreate(async () => {
      await refreshLibraryContext(true);
    });
    eagle.onPluginRun(async () => {
      await refreshLibraryContext(true);
    });
    if (typeof eagle.onThemeChanged === "function") {
      eagle.onThemeChanged(() => applyTheme());
    }
    setTimeout(() => {
      if (!hasInitialized) {
        refreshLibraryContext(true);
      }
    }, 350);
  } else {
    refreshLibraryContext(true);
  }
})();

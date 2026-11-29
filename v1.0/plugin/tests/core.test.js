const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const core = require("../core.js");

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runTests() {
  const tmpRoot = makeTempDir("eagle_plugin_test_");
  try {
    // 1. Per-library isolated config & cloud smart prefill
    const cfgPath = path.join(tmpRoot, "config.json");
    const cloudCfg = core.getLibraryConfig(core.CLOUD_TARGET_LIB, "AIGC视觉参考库", cfgPath);
    assert.strictEqual(cloudCfg.inboxes.length, 1, "Cloud library should prefill 1 default inbox");
    assert.strictEqual(cloudCfg.indexConfig.outputDir, core.CLOUD_DEFAULT_INDEX);
    assert.strictEqual(cloudCfg.automation.autoScanOnOpen, false);
    assert.strictEqual(cloudCfg.automation.autoRefreshIndexAfterImport, false);

    const localLibPath = "H:\\AIGC素材\\AIGC素材库.library";
    const localCfg = core.getLibraryConfig(localLibPath, "AIGC素材库", cfgPath);
    assert.strictEqual(localCfg.inboxes.length, 0, "Other libraries should start clean without cloud inbox");
    assert.strictEqual(localCfg.indexConfig.outputDir, "");

    localCfg.indexConfig.outputDir = path.join(tmpRoot, "local_idx");
    core.saveLibraryConfig(localLibPath, localCfg, cfgPath);
    const reloadedCloud = core.getLibraryConfig(core.CLOUD_TARGET_LIB, "", cfgPath);
    const reloadedLocal = core.getLibraryConfig(localLibPath, "", cfgPath);
    assert.strictEqual(reloadedCloud.indexConfig.outputDir, core.CLOUD_DEFAULT_INDEX);
    assert.strictEqual(reloadedLocal.indexConfig.outputDir, path.join(tmpRoot, "local_idx"));

    // 2. Tag normalization & synonym mapping
    const cleaned = core.normalizeTags(
      ["  seedream 5.5 ", "Soul 2.0", "SOUL2.0", "35mm", "  ", "35mm"],
      cloudCfg.tagRules
    );
    assert.deepStrictEqual(cleaned, ["Seedream5.5", "Soul2.0", "35mm"]);

    // 3. Multi-inbox scan & fallback rules
    const inbox1 = path.join(tmpRoot, "inbox1");
    const inbox2 = path.join(tmpRoot, "inbox2");
    const archive1 = path.join(inbox1, "_已入库归档");
    fs.mkdirSync(inbox1, { recursive: true });
    fs.mkdirSync(inbox2, { recursive: true });

    fs.writeFileSync(path.join(inbox1, "00_投递规范.md"), "# ignore");
    fs.writeFileSync(path.join(inbox1, "shot1.png"), "fake_png");
    fs.writeFileSync(path.join(inbox1, "shot1.json"), JSON.stringify({
      name: "暴雨镜头",
      folders: ["01-画风与光影参考", "新子目录/雨夜"],
      tags: ["seedream 5.5", "雨夜"],
      annotation: "35mm anamorphic rain"
    }));
    fs.writeFileSync(path.join(inbox2, "bare_image.jpg"), "fake_jpg");

    const sampleFolders = [
      { id: "F01", name: "01-画风与光影参考", children: [] },
      { id: "F08", name: "08-风格提示词样本", children: [] }
    ];
    const folderMaps = core.buildFolderMaps(sampleFolders);
    const testLibCfg = {
      libraryName: "测试库",
      libraryPath: path.join(tmpRoot, "test.library"),
      inboxes: [
        {
          id: "ibx1",
          name: "主收件箱",
          path: inbox1,
          enabled: true,
          archiveDir: archive1,
          defaultFolderId: "F08",
          defaultFolderName: "08-风格提示词样本",
          defaultTags: ["默认标签"]
        },
        {
          id: "ibx2",
          name: "副收件箱",
          path: inbox2,
          enabled: true,
          archiveDir: path.join(inbox2, "_已入库归档"),
          defaultFolderId: "F08",
          defaultFolderName: "08-风格提示词样本",
          defaultTags: ["裸图兜底"]
        }
      ],
      tagRules: cloudCfg.tagRules,
      indexConfig: { outputDir: path.join(tmpRoot, "idx") }
    };

    const scanRes = core.scanInboxes(testLibCfg, folderMaps);
    assert.strictEqual(scanRes.items.length, 2);
    const itemShot = scanRes.items.find(i => i.fileName === "shot1.png");
    const itemBare = scanRes.items.find(i => i.fileName === "bare_image.jpg");
    assert.strictEqual(itemShot.itemName, "暴雨镜头");
    assert.deepStrictEqual(itemShot.missingFolders, ["新子目录/雨夜"]);
    assert.deepStrictEqual(itemShot.tags, ["Seedream5.5", "雨夜", "默认标签"]);
    assert.strictEqual(itemBare.usedDefaultFolder, true);
    assert.deepStrictEqual(itemBare.targetFolders, ["08-风格提示词样本"]);
    assert.deepStrictEqual(itemBare.tags, ["裸图兜底"]);

    // 4. Delivery spec markdown generation
    const specPath = core.writeDeliverySpec(testLibCfg, testLibCfg.inboxes[0], sampleFolders);
    const specText = fs.readFileSync(specPath, "utf8");
    assert.ok(specText.includes("01-画风与光影参考 (`F01`)"));
    assert.ok(specText.includes("默认标签"));
    assert.ok(specText.includes("seedream 5.5"));

    // 5. Date archive move, collision guard, listing, and safe deletion
    const testDate = new Date("2026-11-29T04:00:00Z"); // 12:00 Beijing
    const arch1 = core.archiveImportedFiles(itemShot.filePath, itemShot.metaFilePath, archive1, testDate);
    assert.ok(arch1.dateFolder.endsWith("2026-11-29"));
    assert.ok(fs.existsSync(arch1.archivedFile));
    assert.ok(fs.existsSync(arch1.archivedMeta));
    assert.strictEqual(fs.existsSync(itemShot.filePath), false);

    // Create an older batch and list/delete
    const oldDir = path.join(archive1, "2026-11-10");
    fs.mkdirSync(oldDir, { recursive: true });
    fs.writeFileSync(path.join(oldDir, "old.png"), "12345");
    const batches = core.listArchiveBatches(testLibCfg, testDate);
    assert.strictEqual(batches.length, 2);
    const oldBatch = batches.find(b => b.dateStr === "2026-11-10");
    assert.strictEqual(oldBatch.ageDays, 19);
    assert.strictEqual(oldBatch.fileCount, 1);

    assert.throws(() => core.deleteArchiveBatch(tmpRoot, archive1), /非法归档路径/);
    core.deleteArchiveBatch(oldBatch.batchPath, oldBatch.archiveRoot);
    assert.strictEqual(fs.existsSync(oldDir), false);

    // 6. Lightweight AI index export
    const idxOut = core.exportLightweightIndex({
      libraryPath: testLibCfg.libraryPath,
      outputDir: testLibCfg.indexConfig.outputDir,
      folders: sampleFolders,
      items: [
        {
          id: "ITEM_OK_001",
          name: "电影感雨夜",
          ext: "png",
          folders: ["F01", "F08"],
          tags: ["Seedream5.5", "35mm"],
          annotation: "第一行\n第二行|带竖线",
          isDeleted: false,
          mtime: 2000
        },
        {
          id: "ITEM_DEL_002",
          name: "已删除项",
          ext: "png",
          folders: ["F01"],
          isDeleted: true,
          mtime: 3000
        }
      ],
      baseDate: testDate
    });

    assert.strictEqual(idxOut.totalItems, 1, "Deleted items should be excluded");
    const idxJson = JSON.parse(fs.readFileSync(idxOut.jsonPath, "utf8"));
    assert.deepStrictEqual(idxJson.items[0].folders, ["01-画风与光影参考", "08-风格提示词样本"]);
    const idxMd = fs.readFileSync(idxOut.mdPath, "utf8");
    assert.ok(idxMd.includes("eagle://item/ITEM_OK_001"));
    assert.ok(idxMd.includes("01-画风与光影参考、08-风格提示词样本"));
    assert.ok(!idxMd.includes("ITEM_DEL_002"));

    // 7. Regression test: ES6 Class Getters on Eagle Folder instances
    class MockEagleFolder {
      constructor(id, name, parent = "", children = []) {
        this._id = id;
        this._name = name;
        this._parent = parent;
        this._children = children;
      }
      get id() { return this._id; }
      get name() { return this._name; }
      get parent() { return this._parent; }
      get children() { return this._children; }
    }
    const getterFolders = [
      new MockEagleFolder("GF01", "01-画风与光影参考"),
      new MockEagleFolder("GF02", "02-构图与镜头语言"),
      new MockEagleFolder("GF02_SUB", "夜景", "GF02")
    ];
    const getterMaps = core.buildFolderMaps(getterFolders);
    assert.strictEqual(getterMaps.pathMap["01-画风与光影参考"], "GF01");
    assert.strictEqual(getterMaps.pathMap["02-构图与镜头语言/夜景"], "GF02_SUB");
    assert.strictEqual(getterMaps.idMap["GF02_SUB"], "02-构图与镜头语言/夜景");
    assert.strictEqual(getterMaps.flatOptions.length, 3);

    const getterInbox = path.join(tmpRoot, "getter_inbox");
    fs.mkdirSync(getterInbox, { recursive: true });
    fs.writeFileSync(path.join(getterInbox, "g1.png"), "img");
    fs.writeFileSync(path.join(getterInbox, "g1.json"), JSON.stringify({
      folders: ["01-画风与光影参考", "02-构图与镜头语言/夜景"],
      tags: ["夜景"]
    }));
    const getterScan = core.scanInboxes({
      libraryName: "Getter库",
      libraryPath: path.join(tmpRoot, "getter.library"),
      inboxes: [{ id: "g_ibx", name: "测试", path: getterInbox, enabled: true, defaultTags: [] }],
      tagRules: {}
    }, getterMaps);
    assert.strictEqual(getterScan.items.length, 1);
    assert.deepStrictEqual(getterScan.items[0].missingFolders, []);

    console.log("ALL_CORE_TESTS_PASSED");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

runTests();

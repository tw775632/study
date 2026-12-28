// js/pages/edit.js —— 编辑页
// 左边管知识点树（新建 / 改名 / 移动 / 删除），右边写 md 源码 + 实时预览，保存时解析成段落。
// 题卡不在这一页管（约定见 docs/md约定.md）。

import {
  listAll,
  createNode,
  renameNode,
  moveNode,
  deleteNode,
  loadDocSections,
  planDocSave,
  commitDocSave,
  buildTree,
  isInside,
} from "../data/topics.js";
import { renderTree } from "../ui/topicTree.js";
import { renderMarkdown } from "../ui/md.js";
import { askText, confirmAction, pickOption, notify } from "../ui/dialog.js";
import { renderCardManage, consumePendingTab } from "./cardManage.js";
import { exportAll, backupFileName, parseBackup, planImport, applyImport, planSummary } from "../data/backup.js";

let editingDocId = null; // 正在编辑的文档
let currentParentId = null; // 新建节点的落点（文件夹 id，null = 根）
let dirty = false; // 源码改过但没保存
let activeTab = "topic"; // topic 知识点文档 / card 题卡

// 导入导出条：插在页签上方，只建一次
function ensureBackupBar() {
  const page = document.getElementById("editPage");
  if (!page || page.querySelector(".backupBar")) return;

  const bar = document.createElement("div");
  bar.className = "backupBar";

  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.textContent = "导出全部数据";
  exportBtn.addEventListener("click", () => exportData(exportBtn));

  const importBtn = document.createElement("button");
  importBtn.type = "button";
  importBtn.textContent = "导入 JSON";
  importBtn.addEventListener("click", () => fileInput.click());

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = ".json,application/json";
  fileInput.className = "isHidden";
  fileInput.addEventListener("change", async () => {
    const picked = fileInput.files && fileInput.files[0];
    fileInput.value = ""; // 清掉选择，同一个文件还能再选一次
    if (picked) await importData(picked, importBtn);
  });

  bar.append(exportBtn, importBtn, fileInput);
  page.insertBefore(bar, page.firstChild);
}

// 导出：拼 JSON → 触发下载
async function exportData(btn) {
  btn.disabled = true;
  try {
    const data = await exportAll();
    const name = backupFileName();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    const c = data.counts;
    await notify("导出完成", `${name}\n题卡 ${c.questions} / 知识点 ${c.topics} / 段落 ${c.sections} / 复习 ${c.reviews} / 图片 ${c.images}`);
  } catch (err) {
    await notify("导出失败", err && err.message ? err.message : String(err));
  } finally {
    btn.disabled = false;
  }
}

// 导入：解析 → 算计划 → 确认 → 落库 → 刷新
async function importData(file, btn) {
  btn.disabled = true;
  try {
    const raw = parseBackup(await file.text());
    const plan = await planImport(raw);
    const ok = await confirmAction("导入备份", `${planSummary(plan)}\n导入完成后页面会自动刷新。`, "开始导入");
    if (!ok) return;
    const result = await applyImport(plan);
    await notify("导入完成", `新增 ${result.added}、覆盖 ${result.overwritten}、跳过 ${result.skipped}。`);
    location.reload(); // 三页一起按新数据重绘
  } catch (err) {
    // 空文件 / 非 JSON / 格式不对都在这里给人话提示，不让页面白屏
    await notify("导入失败", err && err.message ? err.message : String(err));
  } finally {
    btn.disabled = false;
  }
}

export async function renderEditPage() {
  const topicPane = document.getElementById("editTopicPane");
  const cardPane = document.getElementById("editCardPane");
  const tabBar = document.querySelector(".subTabs");
  if (!topicPane || !cardPane) return;

  // 外部跳转（如背知识点里点题干）要求直接开「题卡」页签
  const wanted = consumePendingTab();
  if (wanted) activeTab = wanted;

  // 页签只绑一次，之后靠 activeTab 状态重绘
  if (tabBar && !tabBar.dataset.bound) {
    tabBar.dataset.bound = "1";
    tabBar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-edit-tab]");
      if (!btn) return;
      activeTab = btn.dataset.editTab;
      renderEditPage();
    });
  }
  if (tabBar) {
    tabBar.querySelectorAll("[data-edit-tab]").forEach((btn) => {
      btn.classList.toggle("isActive", btn.dataset.editTab === activeTab);
    });
  }
  topicPane.classList.toggle("isHidden", activeTab !== "topic");
  cardPane.classList.toggle("isHidden", activeTab !== "card");

  // 导入导出条：两种页签下都在，只建一次
  ensureBackupBar();

  // 题卡页签：整块交给 cardManage
  if (activeTab === "card") {
    await renderCardManage(cardPane);
    return;
  }

  const treeEl = document.getElementById("editTree");
  const paneEl = document.getElementById("editContent");
  if (!treeEl || !paneEl) return;

  const nodes = await listAll();
  // 文档被删掉后清掉编辑状态
  if (editingDocId && !nodes.some((n) => n.id === editingDocId)) {
    editingDocId = null;
    dirty = false;
  }

  renderTree(treeEl, nodes, {
    mode: "manage",
    selectedId: editingDocId,
    currentParentId,
    onOpenDoc: async (node) => {
      // 切文档前先问一句，别把没保存的源码丢了
      if (dirty && !(await confirmAction("有未保存的修改", "切换文档会丢掉刚才的改动，继续？", "继续"))) return;
      editingDocId = node.id;
      dirty = false;
      renderEditPage();
    },
    onSelectFolder: (id) => {
      currentParentId = id; // 只切新建落点，不动正在编辑的文档
      renderEditPage();
    },
    onCreate: async (type) => {
      const name = await askText(type === "folder" ? "新建文件夹" : "新建文档", "", "名称");
      if (!name) return;
      const node = await createNode({ type, name, parentId: currentParentId });
      if (type === "doc") editingDocId = node.id; // 新建文档直接打开
      dirty = false;
      renderEditPage();
    },
    onRename: async (node) => {
      const name = await askText("改名", node.name, "新名称");
      if (!name) return;
      await renameNode(node.id, name);
      renderEditPage();
    },
    onMove: async (node) => {
      const target = await pickMoveTarget(node, nodes);
      if (target === undefined) return; // 取消
      try {
        await moveNode(node.id, target);
      } catch (err) {
        await confirmAction("不能移动", err.message, "知道了");
      }
      renderEditPage();
    },
    onDelete: async (node) => {
      // 先算清楚会连带删掉多少文档与段落，再让用户确认
      const docs = subtreeDocs(node.id, nodes);
      let sectionCount = 0;
      for (const doc of docs) sectionCount += (await loadDocSections(doc.id)).length;
      const msg = `将删除 ${docs.length} 篇文档、${sectionCount} 个段落，删除后不可恢复。确定？`;
      if (!(await confirmAction("删除", msg, "删除"))) return;
      await deleteNode(node.id);
      if (editingDocId && (editingDocId === node.id || docs.some((d) => d.id === editingDocId))) {
        editingDocId = null;
        dirty = false;
      }
      renderEditPage();
    },
  });

  await renderEditor(paneEl, nodes);
}

// 移动目标选择：列出所有文件夹（排除自己与自己的子孙）+ 根目录
async function pickMoveTarget(node, nodes) {
  const folders = [];
  const walk = (list, depth) => {
    for (const item of list) {
      if (item.type !== "folder") continue;
      if (item.id === node.id || isInside(nodes, item.id, node.id)) continue; // 防环
      folders.push({ label: `${"　".repeat(depth)}${item.name}/`, value: item.id });
      walk(item.children, depth + 1);
    }
  };
  walk(buildTree(nodes), 0);
  return pickOption(`把「${node.name}」移动到`, [{ label: "根目录", value: null }, ...folders]);
}

// 某个节点下的全部文档（含自身，若自身是文档）
function subtreeDocs(rootId, nodes) {
  const docs = [];
  const walk = (id) => {
    const node = nodes.find((n) => n.id === id);
    if (!node) return;
    if (node.type === "doc") docs.push(node);
    for (const child of nodes.filter((n) => n.parentId === id)) walk(child.id);
  };
  walk(rootId);
  return docs;
}

// 右侧编辑区
async function renderEditor(paneEl, nodes) {
  paneEl.innerHTML = "";
  const doc = nodes.find((n) => n.id === editingDocId);
  if (!doc) {
    const p = document.createElement("p");
    p.className = "paneHint";
    p.textContent = "左边选一篇文档开始编辑，或用「新建文档」建一篇。";
    paneEl.appendChild(p);
    return;
  }

  // 顶栏：文档名 + 保存 + 状态
  const bar = document.createElement("div");
  bar.className = "editBar";
  const nameEl = document.createElement("h2");
  nameEl.className = "paneTitle";
  nameEl.textContent = doc.name;
  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "isPrimary";
  saveBtn.textContent = "保存";
  const statusEl = document.createElement("span");
  statusEl.className = "editStatus";
  statusEl.textContent = "";
  bar.append(nameEl, saveBtn, statusEl);
  paneEl.appendChild(bar);

  // 源码
  const srcLabel = document.createElement("p");
  srcLabel.className = "editLabel";
  srcLabel.textContent = "md 源码（`##` / `###` 会切成段落）";
  const textarea = document.createElement("textarea");
  textarea.className = "editSource";
  textarea.value = doc.content || "";
  textarea.spellcheck = false;

  // 预览
  const previewLabel = document.createElement("p");
  previewLabel.className = "editLabel";
  previewLabel.textContent = "预览";
  const preview = document.createElement("div");
  preview.className = "editPreview";
  preview.innerHTML = renderMarkdown(textarea.value);

  // 输入即刷新预览，并标记有未保存改动
  textarea.addEventListener("input", () => {
    dirty = true;
    preview.innerHTML = renderMarkdown(textarea.value);
    statusEl.textContent = "有未保存的修改";
  });

  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true; // 保存过程中防连点
    try {
      await saveDoc(doc, textarea.value, statusEl);
    } finally {
      saveBtn.disabled = false;
    }
  });

  paneEl.append(srcLabel, textarea, previewLabel, preview);
}

// 保存：先算计划 → 有段落被删就让用户确认（带上引用题数）→ 再落库
async function saveDoc(doc, mdText, statusEl) {
  const plan = await planDocSave(doc.id, mdText);

  if (plan.removed.length) {
    const lines = plan.removedRefs
      .map((r) => `《${r.title}》${r.count > 0 ? `被 ${r.count} 道题引用` : "无题引用"}`)
      .join("；");
    const ok = await confirmAction(
      "保存会删除段落",
      `这次保存会删掉 ${plan.removed.length} 个段落：${lines}。确定保存？`,
      "删除并保存"
    );
    if (!ok) {
      statusEl.textContent = "已取消，未保存"; // 一个字节都不写
      return;
    }
  }

  const stats = await commitDocSave(plan);
  dirty = false;
  const stillRef = plan.removedRefs.filter((r) => r.count > 0).length;
  statusEl.textContent =
    `已保存 · 新增 ${stats.added} 段 / 保留 ${stats.kept} 段 / 删除 ${stats.removed} 段` +
    (stillRef ? `（删除的段里有 ${stillRef} 个仍被题引用）` : "");
}

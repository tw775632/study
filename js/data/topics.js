// js/data/topics.js —— 知识点节点（文件夹 / 文档）与段落的读写
// 文件夹和文档同放 topics 仓，用 type 区分，树的父子关系靠 parentId（见 docs/数据模型.md 第五节）。

import { STORES, put, get, getAll, remove, getByIndex, count } from "../storage.js";
import { parseMd, buildSections } from "./sections.js";
import { stripSectionIds } from "./cards.js";

// 节点 id 前缀区分类型，方便看数据时一眼分辨
export function makeId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

// 取全部节点（本地库量级小，整仓取出在内存里组树最省事）
export function listAll() {
  return getAll(STORES.topics);
}

export function getDoc(id) {
  return get(STORES.topics, id);
}

// 新建文件夹或文档；parentId 为 null 表示放在根
export async function createNode({ type, name, parentId = null }) {
  const now = Date.now();
  const node = {
    id: makeId(type === "folder" ? "fld" : "doc"),
    type,
    name: String(name ?? "").trim() || (type === "folder" ? "新建文件夹" : "未命名文档"),
    parentId,
    createdAt: now,
    updatedAt: now,
  };
  if (type === "doc") node.content = ""; // 文档才有 md 源码
  await put(STORES.topics, node);
  return node;
}

// 改名
export async function renameNode(id, name) {
  const node = await get(STORES.topics, id);
  if (!node) return null;
  node.name = String(name ?? "").trim() || node.name;
  node.updatedAt = Date.now();
  await put(STORES.topics, node);
  return node;
}

// 移动：只允许把「文件夹或文档」挂到某个文件夹下（或根）
export async function moveNode(id, parentId) {
  const node = await get(STORES.topics, id);
  if (!node) return null;
  // 不能挂到自己或自己的子孙下，否则树会成环
  if (parentId === id) throw new Error("不能移动到自身");
  const nodes = await listAll();
  if (parentId && isInside(nodes, parentId, id)) throw new Error("不能移动到自己的子文件夹里");
  node.parentId = parentId;
  node.updatedAt = Date.now();
  await put(STORES.topics, node);
  return node;
}

// childId 是否在 ancestorId 的子树里（用于防环）
export function isInside(nodes, childId, ancestorId) {
  let cur = nodes.find((n) => n.id === childId);
  const seen = new Set();
  while (cur && cur.parentId && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.parentId === ancestorId) return true;
    cur = nodes.find((n) => n.id === cur.parentId);
  }
  return false;
}

// 删除节点：文件夹连子孙一起删，文档顺带删掉它的所有段落
export async function deleteNode(id) {
  const nodes = await listAll();
  const targets = [];
  // 递归收集自身与全部子孙
  const walk = (nodeId) => {
    targets.push(nodeId);
    for (const n of nodes) if (n.parentId === nodeId) walk(n.id);
  };
  walk(id);

  const docs = targets.filter((t) => nodes.find((n) => n.id === t)?.type === "doc");
  let sectionCount = 0;
  for (const docId of docs) {
    const sections = await getByIndex(STORES.sections, "topicId", docId);
    sectionCount += sections.length;
    for (const s of sections) await remove(STORES.sections, s.id); // 段落跟着文档一起走
  }
  for (const t of targets) await remove(STORES.topics, t);

  return { folders: targets.length - docs.length, docs: docs.length, sections: sectionCount };
}

// 组树：返回根节点数组，子节点挂在 children 上；文件夹在前、同类按名称排
export function buildTree(nodes) {
  const map = new Map(nodes.map((n) => [n.id, { ...n, children: [] }]));
  const roots = [];
  for (const node of map.values()) {
    const parent = node.parentId ? map.get(node.parentId) : null;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const sortRec = (list) => {
    list.sort((a, b) =>
      a.type === b.type ? a.name.localeCompare(b.name, "zh-CN") : a.type === "folder" ? -1 : 1
    );
    for (const n of list) sortRec(n.children);
  };
  sortRec(roots);
  return roots;
}

// 取一篇文档的全部段落（按 order 排好）
export async function loadDocSections(topicId) {
  const sections = await getByIndex(STORES.sections, "topicId", topicId);
  return sections.sort((a, b) => a.order - b.order);
}

// 保存前先算清楚：哪些段是新增、哪些是沿用、哪些要被删、被删的段还有多少题引用
export async function planDocSave(topicId, mdText) {
  const doc = await get(STORES.topics, topicId);
  if (!doc) throw new Error("文档不存在");
  const existing = await getByIndex(STORES.sections, "topicId", topicId);
  const { sections, removed } = buildSections(parseMd(mdText), existing, topicId);

  // 被删段落逐个反查引用它的题数，UI 拿这个数字提示用户
  const removedRefs = [];
  for (const s of removed) {
    const refs = await getByIndex(STORES.questions, "sectionIds", s.id);
    removedRefs.push({ id: s.id, title: s.title, count: refs.length });
  }

  const existingIds = new Set(existing.map((s) => s.id));
  const added = sections.filter((s) => !existingIds.has(s.id)).length;
  return {
    doc,
    mdText,
    sections,
    removed,
    removedRefs,
    stats: { added, kept: sections.length - added, removed: removed.length },
  };
}

// 确认后真正落库：写文档正文 → 逐条写段落 → 删掉不再存在的段落 → 清掉题卡里对已删段落的引用
export async function commitDocSave(plan) {
  const { doc, mdText, sections, removed, stats } = plan;
  await put(STORES.topics, { ...doc, content: mdText, updatedAt: Date.now() });
  for (const s of sections) await put(STORES.sections, s);
  for (const s of removed) await remove(STORES.sections, s.id);
  // 段落没了，题卡上的 sectionIds 也要跟着清，否则会留下指向空气的引用
  const cleanedCards = removed.length ? await stripSectionIds(removed.map((s) => s.id)) : 0;
  return { ...stats, cleanedCards };
}

// 段落总数（状态栏 / 自检用）
export function countSections() {
  return count(STORES.sections);
}

// 全库段落 + 所属文档名：给 [[ 引用搜索用
export async function listAllSectionsWithDoc() {
  const [sections, topics] = await Promise.all([getAll(STORES.sections), getAll(STORES.topics)]);
  const docName = new Map(topics.map((t) => [t.id, t.name]));
  return sections
    .map((s) => ({
      id: s.id,
      title: s.title,
      level: s.level,
      docId: s.topicId,
      docName: docName.get(s.topicId) || "（已删除的文档）",
    }))
    .sort((a, b) => `${a.docName}${a.title}`.localeCompare(`${b.docName}${b.title}`, "zh-CN"));
}

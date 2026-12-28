// js/data/cards.js —— 题卡读写与筛选
// 数据结构见 docs/数据模型.md 第一节：answer 随题型变（单选一个 id / 多选 id 数组 / 简答文本）。

import { STORES, put, get, getAll, remove, getByIndex } from "../storage.js";
import { deleteImage } from "./images.js";

export const CARD_TYPES = { single: "单选", multiple: "多选", short: "简答" };

// 反面 md 里的两种占位标记：
// 图片   ![图](img:<图片 id>)
// 段落   [[<段落 id>|<显示标题>]]
const IMG_RE = /!\[[^\]]*\]\(img:([^)\s]+)\)/g;
const REF_RE = /\[\[([^|\]]+)\|([^\]]*)\]\]/g;

export function makeOptionId() {
  return `opt_${crypto.randomUUID()}`;
}

// 新建一张空题卡（默认单选，先给两个空选项）
export function emptyCard(type = "single") {
  const now = Date.now();
  return {
    id: `q_${crypto.randomUUID()}`,
    type,
    stem: "",
    options: type === "short" ? [] : [emptyOption(), emptyOption()],
    answer: type === "short" ? "" : type === "multiple" ? [] : "",
    back: "",
    sectionIds: [],
    imageIds: [],
    createdAt: now,
    updatedAt: now,
    dueAt: now, // 混池排序用；复习轮再按时排
  };
}

export function emptyOption() {
  return { id: makeOptionId(), text: "" };
}

// 从背面 md 里抠出引用的段落 id（去重）
export function parseRefIds(mdText) {
  const ids = [];
  for (const m of String(mdText ?? "").matchAll(REF_RE)) {
    if (!ids.includes(m[1])) ids.push(m[1]);
  }
  return ids;
}

// 从背面 md 里抠出图片 id（去重）
export function parseImageIds(mdText) {
  const ids = [];
  for (const m of String(mdText ?? "").matchAll(IMG_RE)) {
    if (!ids.includes(m[1])) ids.push(m[1]);
  }
  return ids;
}

// 把一张卡片规整成落库形态：题干去首尾空白、选项去空、answer 按题型收敛
export function normalizeCard(card) {
  const next = { ...card };
  next.stem = String(next.stem ?? "").trim();
  next.back = String(next.back ?? "");
  next.updatedAt = Date.now();

  if (next.type === "short") {
    next.options = [];
    next.answer = String(next.answer ?? "");
  } else {
    // 选项去掉完全空白的行，至少留两个位置给后续编辑
    next.options = (next.options || []).filter((o) => String(o.text ?? "").trim() !== "");
    if (next.type === "single") {
      // 单选：答案只留一个，且必须在现存选项里
      const ok = next.options.some((o) => o.id === next.answer);
      next.answer = ok ? next.answer : "";
    } else {
      const picked = Array.isArray(next.answer) ? next.answer : [];
      next.answer = picked.filter((id) => next.options.some((o) => o.id === id));
    }
  }

  // 引用与图片跟着正文走，正文里删掉的就不留
  next.sectionIds = parseRefIds(next.back);
  next.imageIds = parseImageIds(next.back);
  return next;
}

// 取出全部题卡（新的在前）
export async function listCards() {
  const cards = await getAll(STORES.questions);
  return cards.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function getCard(id) {
  return get(STORES.questions, id);
}

// 保存（新增或覆盖）
export async function saveCard(card) {
  const normalized = normalizeCard(card);
  await put(STORES.questions, normalized);
  return normalized;
}

// 删题卡：只属于它的图片一起删（还被别的题引用的图留着）
export async function deleteCard(id) {
  const card = await get(STORES.questions, id);
  if (!card) return { deletedImages: 0 };
  await remove(STORES.questions, id);

  const others = await getAll(STORES.questions);
  let deletedImages = 0;
  for (const imageId of card.imageIds || []) {
    const stillUsed = others.some((c) => (c.imageIds || []).includes(imageId));
    if (!stillUsed) {
      await deleteImage(imageId);
      deletedImages += 1;
    }
  }
  return { deletedImages };
}

// 段落被删后：把所有题卡 sectionIds 里的这些 id 清掉，返回被改动的题卡数
export async function stripSectionIds(sectionIds) {
  const touched = new Map(); // 同一张卡被多个被删段落命中时只算一次
  for (const sectionId of sectionIds) {
    const cards = await getByIndex(STORES.questions, "sectionIds", sectionId);
    for (const card of cards) touched.set(card.id, card);
  }
  for (const card of touched.values()) {
    card.sectionIds = (card.sectionIds || []).filter((sid) => !sectionIds.includes(sid));
    card.updatedAt = Date.now();
    await put(STORES.questions, card);
  }
  return touched.size;
}

// 本地筛选：题型 / 段落 / 关键字（题干与背面都搜）
export function filterCards(cards, { type = "", sectionId = "", keyword = "" } = {}) {
  const kw = keyword.trim().toLowerCase();
  return cards.filter((c) => {
    if (type && c.type !== type) return false;
    if (sectionId && !(c.sectionIds || []).includes(sectionId)) return false;
    if (kw) {
      const hay = `${c.stem} ${c.back}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

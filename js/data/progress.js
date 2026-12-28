// js/data/progress.js —— 「今天到期」与「下一次到期」的取数
// 到期时间以 reviews 为准；没有 review 记录的题卡用创建时间（视为现在就该复习），
// 段落没有创建时间，同样视为立刻到期。

import { getAll, STORES } from "../storage.js";

// 题卡的到期时间：有 review 用 review.dueAt，否则用创建时间
export function dueAtOfCard(card, review) {
  if (review && typeof review.dueAt === "number") return review.dueAt;
  return card.createdAt ?? card.dueAt ?? 0;
}

// 段落的到期时间：没有 review 就是立刻到期
export function dueAtOfSection(section, review) {
  if (review && typeof review.dueAt === "number") return review.dueAt;
  return 0;
}

// 一次性把某一类 review 读成 Map（refId -> 记录）
async function reviewMap(kind) {
  const reviews = await getAll(STORES.reviews);
  return new Map(reviews.filter((r) => r.kind === kind).map((r) => [r.refId, r]));
}

// 到期题卡：均按 dueAt 升序
export async function listDueCards(now = Date.now()) {
  const [cards, reviews] = await Promise.all([getAll(STORES.questions), reviewMap("question")]);
  return cards
    .filter((c) => dueAtOfCard(c, reviews.get(c.id)) <= now)
    .sort((a, b) => dueAtOfCard(a, reviews.get(a.id)) - dueAtOfCard(b, reviews.get(b.id)));
}

// 还有没有别的题没到期：返回最近的那一个到期时间，没有就 null
export async function nextCardDue(now = Date.now()) {
  const [cards, reviews] = await Promise.all([getAll(STORES.questions), reviewMap("question")]);
  const future = cards
    .map((c) => dueAtOfCard(c, reviews.get(c.id)))
    .filter((t) => t > now)
    .sort((a, b) => a - b);
  return future.length ? future[0] : null;
}

// 到期段落：只取叶子段（父段不单独背）
export async function listDueSections(now = Date.now()) {
  const [sections, reviews] = await Promise.all([getAll(STORES.sections), reviewMap("topic")]);
  const leaves = sections.filter((s) => !sections.some((x) => x.parentId === s.id));
  return leaves
    .filter((s) => dueAtOfSection(s, reviews.get(s.id)) <= now)
    .sort((a, b) => a.topicId.localeCompare(b.topicId) || a.order - b.order);
}

// 最近一张还没到期的段落
export async function nextSectionDue(now = Date.now()) {
  const [, reviews] = await Promise.all([getAll(STORES.sections), reviewMap("topic")]);
  const future = [...reviews.values()]
    .map((r) => r.dueAt)
    .filter((t) => typeof t === "number" && t > now)
    .sort((a, b) => a - b);
  return future.length ? future[0] : null;
}

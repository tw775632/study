// js/data/review.js —— 复习推进（9 档间隔 + 写 reviews）
// 定稿：10 分钟 / 30 分钟 / 1 小时 / 1 天 / 2 天 / 4 天 / 7 天 / 16 天 / 30 天，30 天封顶。

import { STORES, put, get } from "../storage.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// 档位 0..8 对应的间隔（毫秒）
export const INTERVALS = [
  10 * MINUTE,
  30 * MINUTE,
  1 * HOUR,
  1 * DAY,
  2 * DAY,
  4 * DAY,
  7 * DAY,
  16 * DAY,
  30 * DAY,
];

export const MAX_LEVEL = INTERVALS.length - 1; // 8，第 9 档 30 天封顶

// 档位夹在 0..8 之间
export function clampLevel(level) {
  const n = Number.isFinite(level) ? level : 0;
  return Math.min(MAX_LEVEL, Math.max(0, n));
}

// 题卡：答对进一档，答错回第 1 档（0）
export function nextQuestionLevel(currentLevel, correct) {
  if (!correct) return 0;
  return clampLevel((currentLevel ?? 0) + 1);
}

// 知识点：陌生→0；模糊退一档；熟悉进一档；牢记进两档
export function nextTopicLevel(currentLevel, grade) {
  const cur = clampLevel(currentLevel ?? 0);
  if (grade === "陌生") return 0;
  if (grade === "模糊") return clampLevel(cur - 1);
  if (grade === "熟悉") return clampLevel(cur + 1);
  if (grade === "牢记") return clampLevel(cur + 2);
  return cur; // 未知档位原样不动
}

// 按档位算下次到期时间
export function dueAtFromLevel(level, from = Date.now()) {
  return from + INTERVALS[clampLevel(level)];
}

// review 记录用「kind:refId」当主键，一个对象只有一条
export function reviewId(kind, refId) {
  return `${kind}:${refId}`;
}

export function getReview(kind, refId) {
  return get(STORES.reviews, reviewId(kind, refId));
}

// 题卡交卷：写 reviews，并在题卡上冗余一份 dueAt（题卡列表按它排序）
export async function gradeQuestion(card, correct, now = Date.now()) {
  const prev = await getReview("question", card.id);
  const level = nextQuestionLevel(prev ? prev.level : 0, correct);
  const dueAt = dueAtFromLevel(level, now);
  await put(STORES.reviews, {
    id: reviewId("question", card.id),
    kind: "question",
    refId: card.id,
    level,
    dueAt,
    updatedAt: now,
  });
  await put(STORES.questions, { ...card, dueAt });
  return { level, dueAt };
}

// 知识点过档：只写 reviews（段落本身没有 dueAt 字段）
export async function gradeTopic(sectionId, grade, now = Date.now()) {
  const prev = await getReview("topic", sectionId);
  const level = nextTopicLevel(prev ? prev.level : 0, grade);
  const dueAt = dueAtFromLevel(level, now);
  await put(STORES.reviews, {
    id: reviewId("topic", sectionId),
    kind: "topic",
    refId: sectionId,
    level,
    dueAt,
    updatedAt: now,
  });
  return { level, dueAt };
}

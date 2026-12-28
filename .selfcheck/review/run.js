// .selfcheck/review/run.js —— 复习推进自检
// 覆盖：9 档间隔、题卡对错推进、知识点四档（含地板 / 封顶）、dueAt 计算、倒计时格式化（含 >24h）、
//       写 reviews、到期取数回退创建时间、关库重开持久化。末尾留演示数据；?cleanup=1 只清理。

import {
  INTERVALS,
  MAX_LEVEL,
  clampLevel,
  nextQuestionLevel,
  nextTopicLevel,
  dueAtFromLevel,
  gradeQuestion,
  gradeTopic,
  getReview,
} from "../../js/data/review.js";
import { formatCountdown } from "../../js/ui/format.js";
import { listDueCards, nextCardDue, listDueSections, nextSectionDue } from "../../js/data/progress.js";
import { emptyCard, emptyOption, saveCard, getCard, listCards, deleteCard } from "../../js/data/cards.js";
import { createNode, deleteNode, listAll, planDocSave, commitDocSave, loadDocSections } from "../../js/data/topics.js";
import { openDB, closeDB, remove, getAll, STORES } from "../../js/storage.js";

const lines = [];
const cleanupOnly = new URLSearchParams(location.search).has("cleanup");
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function check(ok, name, extra = "") {
  lines.push({ ok, name, extra });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${extra}`);
}

const MD = `## 洛克

白板说。

### 教育漫话

绅士教育。

### 体育

三育之一。
`;

async function purge() {
  const nodes = await listAll();
  const roots = nodes.filter(
    (n) => /^(自测|演示)/.test(n.name) && !nodes.some((p) => p.id === n.parentId && /^(自测|演示)/.test(p.name))
  );
  for (const n of roots) await deleteNode(n.id);
  for (const card of await listCards()) {
    if (/^(自测|演示)/.test(card.stem)) await deleteCard(card.id);
  }
  // 顺手清掉指向已删对象的 review（题目看 questions，段落看 sections）
  const alive = new Set([
    ...(await getAll(STORES.questions)).map((c) => `question:${c.id}`),
    ...(await getAll(STORES.sections)).map((s) => `topic:${s.id}`),
  ]);
  for (const r of await getAll(STORES.reviews)) {
    if (!alive.has(r.id)) await remove(STORES.reviews, r.id);
  }
}

async function main() {
  await purge();
  const now = Date.now();

  // 1) 9 档间隔
  check(
    INTERVALS.length === 9 &&
      INTERVALS[0] === 10 * MIN &&
      INTERVALS[1] === 30 * MIN &&
      INTERVALS[2] === HOUR &&
      INTERVALS[3] === DAY &&
      INTERVALS[8] === 30 * DAY,
    "9 档间隔数值正确",
    INTERVALS.map((n) => n / MIN).join(" / ") + " 分钟"
  );

  // 2) 题卡：对进一档，连对到 8 封顶
  let lv = 0;
  for (let i = 0; i < 10; i += 1) lv = nextQuestionLevel(lv, true);
  check(lv === MAX_LEVEL, "题卡连对封顶第 9 档", `level=${lv}`);
  check(nextQuestionLevel(5, false) === 0, "题卡答错回第 1 档");

  // 3) 知识点四档：陌生 / 模糊 / 熟悉 / 牢记，含地板与封顶
  check(nextTopicLevel(5, "陌生") === 0, "陌生 → 第 1 档");
  check(nextTopicLevel(5, "模糊") === 4, "模糊 → 退一档");
  check(nextTopicLevel(0, "模糊") === 0, "模糊已在最低档时不越界");
  check(nextTopicLevel(5, "熟悉") === 6, "熟悉 → 进一档");
  check(nextTopicLevel(7, "牢记") === 8, "牢记 → 进两档但封顶");
  check(clampLevel(-3) === 0 && clampLevel(99) === MAX_LEVEL, "档位夹在 0–8");

  // 4) dueAt 计算
  check(
    dueAtFromLevel(0, now) === now + 10 * MIN && dueAtFromLevel(8, now) === now + 30 * DAY,
    "dueAt = 现在 + 对应间隔"
  );

  // 5) 倒计时格式化（不写天，超过 24 小时按小时）
  check(
    formatCountdown(26 * HOUR + 3 * MIN + 9 * 1000) === "26 时 03 分 09 秒",
    ">24h 显示成小时数",
    formatCountdown(26 * HOUR + 3 * MIN + 9 * 1000)
  );
  check(formatCountdown(5000) === "0 时 00 分 05 秒", "<1 分钟也带时分秒", formatCountdown(5000));
  check(formatCountdown(-1000) === "0 时 00 分 00 秒", "负数按 0 处理");

  // 6) 题卡交卷：写 reviews + 题卡 dueAt 同步；错答案回第 1 档
  const card = emptyCard("single");
  card.stem = "自测-推进题";
  card.options = [emptyOption(), emptyOption()];
  card.options[0].text = "甲";
  card.options[1].text = "乙";
  card.answer = card.options[0].id;
  await saveCard(card);

  const g1 = await gradeQuestion(await getCard(card.id), true, now);
  const cardRec = await getCard(card.id);
  check(
    g1.level === 1 && (await getReview("question", card.id)).level === 1 && cardRec.dueAt === g1.dueAt,
    "答对进一档并写入 reviews（题卡 dueAt 同步）",
    `level=${g1.level}`
  );

  const g2 = await gradeQuestion(cardRec, false, now);
  check(g2.level === 0 && g2.dueAt === now + 10 * MIN, "答错回第 1 档（10 分钟）");

  // 7) 知识点过档：写 reviews，档位累加
  const folder = await createNode({ type: "folder", name: "自测复习文件夹" });
  const doc = await createNode({ type: "doc", name: "自测复习文档", parentId: folder.id });
  await commitDocSave(await planDocSave(doc.id, MD));
  const sections = await loadDocSections(doc.id);
  const leaf = sections.find((s) => s.title === "教育漫话");
  const t1 = await gradeTopic(leaf.id, "熟悉", now);
  const t2 = await gradeTopic(leaf.id, "牢记", now);
  check(t1.level === 1 && t2.level === 3, "知识点熟悉 +1、牢记 +2 并落库", `1→${t1.level} 2→${t2.level}`);

  // 8) 到期取数：有 review 且未到期就不进 due，且能算出下一次到期
  const dueList = await listDueCards();
  check(!dueList.some((c) => c.id === card.id), "未到期的题不在到期列表");
  const nextTime = await nextCardDue();
  check(nextTime !== null && nextTime > now, "能算出下一次到期时间", `+${Math.round((nextTime - now) / 1000)}s`);

  // 段落侧同理
  const dueSections = await listDueSections();
  check(!dueSections.some((s) => s.id === leaf.id), "未到期的段落不在待背列表");
  check((await nextSectionDue()) !== null, "段落也有下一次到期时间");

  // 9) 掉一切重开：review 还在
  await closeDB();
  await openDB();
  const afterReopen = await getReview("topic", leaf.id);
  check(afterReopen && afterReopen.level === 3, "关库重开后档位还在", `level=${afterReopen ? afterReopen.level : "-"}`);

  // 10) 清掉自测，留演示数据：一张到期题 + 一张已排期的题；两段待背
  await purge();
  const demoFolder = await createNode({ type: "folder", name: "演示集" });
  const demoDoc = await createNode({ type: "doc", name: "演示文档", parentId: demoFolder.id });
  await commitDocSave(await planDocSave(demoDoc.id, MD));

  const dueCard = emptyCard("single");
  dueCard.stem = "演示-洛克的白板说指什么？";
  dueCard.options = [emptyOption(), emptyOption()];
  dueCard.options[0].text = "人心如白纸";
  dueCard.options[1].text = "人心本善";
  dueCard.answer = dueCard.options[0].id;
  dueCard.back = "见「教育漫话」。";
  await saveCard(dueCard);

  const futureCard = emptyCard("short");
  futureCard.stem = "演示-简述有准备的环境";
  futureCard.answer = "教具、秩序、自由选择。";
  await saveCard(futureCard);
  await gradeQuestion(await getCard(futureCard.id), true); // 排到 30 分钟后

  check(true, "已写入演示数据", "1 张到期题 / 1 张已排期题 / 2 个待背段落");
}

async function cleanup() {
  await purge();
  check(true, "演示与自测数据已清理");
}

(cleanupOnly ? cleanup() : main())
  .catch((err) => check(false, "自检中断", err && err.message ? err.message : String(err)))
  .finally(() => {
    const pass = lines.filter((l) => l.ok).length;
    const summary = document.getElementById("summary");
    summary.textContent = `${pass === lines.length ? "ALL PASS" : "HAS FAIL"}：${pass}/${lines.length}`;
    summary.className = pass === lines.length ? "pass" : "fail";
    const out = document.getElementById("out");
    for (const l of lines) {
      const li = document.createElement("li");
      li.className = l.ok ? "pass" : "fail";
      li.textContent = `${l.ok ? "PASS" : "FAIL"} · ${l.name}${l.extra ? " · " + l.extra : ""}`;
      out.appendChild(li);
    }
    document.getElementById("note").textContent = cleanupOnly
      ? "本次为清理模式（?cleanup=1）"
      : "演示数据已留在库里，可用 .selfcheck/review/index.html?cleanup=1 清掉";
    document.title = summary.textContent;
  });

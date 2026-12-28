// js/pages/study.js —— 背知识点（只背）
// 顶部同样三态：还有到期 → 计数；刚背完 → 全部背完；都没有 → 等下一张（秒级倒计时）。
// 四档按钮会推进档位并写 reviews：陌生→第 1 档，模糊退一档，熟悉进一档，牢记进两档。

import { listDueSections, nextSectionDue } from "../data/progress.js";
import { gradeTopic } from "../data/review.js";
import { listCards } from "../data/cards.js";
import { renderMarkdown } from "../ui/md.js";
import { formatCountdown } from "../ui/format.js";

const GRADES = ["陌生", "模糊", "熟悉", "牢记"]; // 与定稿的四档一致

let queue = []; // 本轮待背的段落（叶子段）
let index = 0; // 背到第几张
let revealed = false; // 当前这张是否已点「显示」
let loaded = false; // 队列是否取过（切模式回来不重置）
let timer = null; // 倒计时定时器

function clearTimer() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

export async function renderStudyPage() {
  const root = document.getElementById("studyContent");
  if (!root) return;
  clearTimer();

  if (!loaded) {
    await loadQueue();
    loaded = true;
  } else if (!queue.length) {
    await loadQueue();
  }

  root.innerHTML = "";

  const header = await headerEl();
  if (header) root.appendChild(header);

  if (index < queue.length) {
    root.appendChild(await sectionCard(queue[index]));
    return;
  }
  if (queue.length) {
    root.appendChild(doneBox("今天的知识点已经全部背完了"));
    return;
  }
  if (!header) root.appendChild(emptyState());
}

// 顶部三态
async function headerEl() {
  const remaining = Math.max(queue.length - index, 0);
  if (remaining > 0) return topBar(`今天还有 ${remaining} 张待复习`, `第 ${index + 1} / ${queue.length} 张`);
  if (queue.length) return null; // 全部背完交给 doneBox

  const next = await nextSectionDue();
  if (next === null) return null;

  const bar = topBar("", "");
  const text = bar.querySelector(".quizTopText");
  const tick = () => {
    if (!bar.isConnected) {
      clearTimer();
      return;
    }
    text.textContent = `下一张需要复习的知识点还有 ${formatCountdown(next - Date.now())}`;
  };
  tick();
  timer = setInterval(tick, 1000);
  return bar;
}

// 一张卡片：标题 → 显示 → 正文 + 引用数 + 四档
async function sectionCard(section) {
  const card = document.createElement("div");
  card.className = "studyCard";

  const title = document.createElement("h2");
  title.className = "studyTitle";
  title.textContent = section.title || "（无标题段落）";
  card.appendChild(title);

  if (!revealed) {
    const show = document.createElement("button");
    show.type = "button";
    show.className = "isPrimary";
    show.textContent = "显示";
    show.addEventListener("click", () => {
      revealed = true;
      renderStudyPage();
    });
    card.appendChild(show);
    return card;
  }

  const body = document.createElement("div");
  body.className = "secBody";
  body.innerHTML = renderMarkdown(section.content || "（这一段还没有正文）");
  card.appendChild(body);

  const refCount = await countRefs(section.id);
  const refLine = document.createElement("p");
  refLine.className = "refNone";
  refLine.textContent = `引用 ${refCount} 题`;
  card.appendChild(refLine);

  const grades = document.createElement("div");
  grades.className = "gradeRow";
  for (const grade of GRADES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = grade;
    btn.addEventListener("click", async () => {
      btn.disabled = true; // 防连点重复推进
      await gradeTopic(section.id, grade); // 推进档位 + 写 reviews
      index += 1;
      revealed = false;
      renderStudyPage();
    });
    grades.appendChild(btn);
  }
  card.appendChild(grades);
  return card;
}

async function loadQueue() {
  queue = await listDueSections();
  index = 0;
  revealed = false;
}

// 这一段被几道题引用
async function countRefs(sectionId) {
  const cards = await listCards();
  return cards.filter((c) => (c.sectionIds || []).includes(sectionId)).length;
}

function topBar(text, sub) {
  const bar = document.createElement("div");
  bar.className = "quizTop";
  bar.innerHTML = `<span class="quizTopText">${escapeHtml(text)}</span><span class="quizTopSub">${escapeHtml(sub)}</span>`;
  return bar;
}

function emptyState() {
  const box = document.createElement("div");
  box.className = "quizEmpty";
  box.innerHTML = `<p class="emptyTitle">今天没有到期的段落</p><p class="paneHint">去「编辑」写点 md（用 ## / ### 标题就能切出段落）</p>`;
  return box;
}

function doneBox(text) {
  const box = document.createElement("div");
  box.className = "quizEmpty";
  box.innerHTML = `<p class="emptyTitle">${escapeHtml(text)}</p>`;
  return box;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

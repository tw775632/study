// js/pages/quiz.js —— 刷题（只刷题）
// 进来直接从第一道到期题开始：选择题点选项 → 提交 → 判对错并翻到背面；简答写完后看答案、自己判对错。
// 复习推进（dueAt 真正往后排）留到复习轮，本轮只是按现有 dueAt 排队。

import { listDueCards, nextCardDue } from "../data/progress.js";
import { gradeQuestion } from "../data/review.js";
import { getAll, STORES } from "../storage.js";
import { parseImageIds } from "../data/cards.js";
import { getImageUrls } from "../data/images.js";
import { renderMarkdown } from "../ui/md.js";
import { optionLetter } from "../ui/mdInput.js";
import { formatCountdown } from "../ui/format.js";

let queue = []; // 本轮待刷的题（dueAt 升序）
let index = 0; // 刷到第几题
let stage = "ask"; // ask 作答中 / answered 已判对错
let picked = new Set(); // 已选选项 id（单选只会有一个）
let shortText = ""; // 简答输入
let showAnswer = false; // 简答是否已点「看答案」
let shortGrade = null; // 简答自评：right / wrong
let result = null; // 本题判分结果：true / false
let nextReviewText = ""; // 判完后显示的「下次复习」文案
let loaded = false; // 队列是否已经取过（切模式回来不重置进度）
let timer = null; // 倒计时定时器

// 页面重绘或切走时把旧定时器停掉，避免叠着跑
function clearTimer() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

export async function renderQuizPage() {
  const root = document.getElementById("quizContent");
  if (!root) return;
  clearTimer();

  // 第一次进来取队列；队列空且不是「刚刷完」，说明可能需要重新取（例如刚加了新题）
  if (!loaded) {
    await loadQueue();
    loaded = true;
  } else if (!queue.length) {
    await loadQueue();
  }

  root.innerHTML = "";

  // 顶部三态：还有到期 → 计数；刚刷完 → 全部复习完；都不在 → 等下一次到期
  const header = await headerEl();
  if (header) root.appendChild(header);

  if (index < queue.length) {
    root.appendChild(await questionCard(queue[index]));
    return;
  }
  if (queue.length) {
    // 本轮刷完了
    root.appendChild(doneBox("今天的题目已经全部复习完了"));
    return;
  }
  // 没有到期题：要么等下一次，要么库里还空着
  if (!header) root.appendChild(emptyState("去编辑页面添加题卡吧", "今天没有到期的题"));
}

// 顶部一行：三种状态在这里决定
async function headerEl() {
  const remaining = Math.max(queue.length - index - (stage === "answered" ? 1 : 0), 0);
  if (remaining > 0) {
    return progressLine(`今天还有 ${remaining} 题待复习`, `第 ${index + 1} / ${queue.length} 题`);
  }
  if (queue.length) return null; // 全部刷完由 doneBox 说话

  // 没有到期题：看最近一道没到期的题，做秒级倒计时
  const next = await nextCardDue();
  if (next === null) return null;

  const bar = document.createElement("div");
  bar.className = "quizTop";
  const text = document.createElement("span");
  text.className = "quizTopText";
  bar.appendChild(text);
  const tick = () => {
    if (!bar.isConnected) {
      clearTimer(); // 页面已经切走，停掉定时器
      return;
    }
    text.textContent = `下一道需要复习的题还有 ${formatCountdown(next - Date.now())}`;
  };
  tick();
  timer = setInterval(tick, 1000);
  return bar;
}

async function loadQueue() {
  queue = await listDueCards();
  index = 0;
  resetAnswer();
}

function resetAnswer() {
  stage = "ask";
  picked = new Set();
  shortText = "";
  showAnswer = false;
  shortGrade = null;
  result = null;
  nextReviewText = "";
}

// 一道题的完整视图
async function questionCard(card) {
  const box = document.createElement("div");
  box.className = "quizCard";

  const stem = document.createElement("p");
  stem.className = "quizStem";
  stem.textContent = card.stem || "（未填题干）";
  box.appendChild(stem);

  // 选择题：A / B / C / D 逐行，点一下选中
  if (card.type !== "short") {
    const opts = document.createElement("div");
    opts.className = "quizOptions";
    card.options.forEach((opt, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quizOption";
      btn.disabled = stage === "answered"; // 判完就不让改
      if (picked.has(opt.id)) btn.classList.add("isPicked");
      // 判完后把正确答案标出来，方便对照
      if (stage === "answered" && isCorrectOption(card, opt.id)) btn.classList.add("isRight");
      if (stage === "answered" && picked.has(opt.id) && !isCorrectOption(card, opt.id)) {
        btn.classList.add("isWrong");
      }
      btn.innerHTML = `<span class="optLetter">${optionLetter(i)}</span><span class="optText">${escapeHtml(opt.text)}</span>`;
      btn.addEventListener("click", () => {
        if (stage === "answered") return;
        if (card.type === "multiple") {
          if (picked.has(opt.id)) picked.delete(opt.id);
          else picked.add(opt.id);
        } else {
          picked = new Set([opt.id]); // 单选只留一个
        }
        refreshFooter();
        // 只重画选项的高亮，不整页重绘，避免闪
        [...opts.children].forEach((el, idx) => {
          el.classList.toggle("isPicked", picked.has(card.options[idx].id));
        });
      });
      opts.appendChild(btn);
    });
    box.appendChild(opts);
  } else {
    // 简答：输入框 + 看答案
    const area = document.createElement("textarea");
    area.className = "quizShort";
    area.placeholder = "写下你的答案";
    area.value = shortText;
    area.disabled = stage === "answered";
    area.addEventListener("input", () => {
      shortText = area.value;
    });
    box.appendChild(area);

    const row = document.createElement("div");
    row.className = "quizShortRow";
    if (!showAnswer) {
      const peek = document.createElement("button");
      peek.type = "button";
      peek.textContent = "看答案";
      peek.addEventListener("click", () => {
        showAnswer = true;
        renderQuizPage(); // 只影响本题的这一块，重绘一次最省事
      });
      row.appendChild(peek);
    } else {
      // 看过答案后自己判对错
      const ref = document.createElement("div");
      ref.className = "quizRef";
      ref.innerHTML = `<span class="refLabel">参考答案</span>${escapeHtml(card.answer || "（没写参考答案）")}`;
      row.appendChild(ref);
      for (const [grade, label] of [["right", "对"], ["wrong", "错"]]) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        btn.className = shortGrade === grade ? "isPicked" : "";
        btn.disabled = stage === "answered";
        btn.addEventListener("click", () => {
          shortGrade = grade;
          renderQuizPage();
        });
        row.appendChild(btn);
      }
    }
    box.appendChild(row);
  }

  // 判完就把背面的知识点摊开
  if (stage === "answered") box.appendChild(await backFace(card));

  // 底部：提交 + 下一题
  const footer = document.createElement("div");
  footer.className = "quizFooter";
  const submit = document.createElement("button");
  submit.type = "button";
  submit.className = "isPrimary";
  submit.textContent = "提交";
  submit.disabled = !canSubmit(card) || stage === "answered";
  submit.addEventListener("click", async () => {
    result = judge(card);
    stage = "answered";
    // 推进档位并写 reviews（答对进一档，答错回第 1 档）
    const { level, dueAt } = await gradeQuestion(card, result);
    nextReviewText = `下次复习 · ${formatCountdown(dueAt - Date.now())} · 第 ${level + 1} 档`;
    renderQuizPage();
  });
  footer.appendChild(submit);

  if (stage === "answered") {
    const verdict = document.createElement("span");
    verdict.className = `verdict ${result ? "isRight" : "isWrong"}`;
    verdict.textContent = result ? "答对了" : "答错了";
    footer.insertBefore(verdict, submit);

    // 顺带告诉用户下一档排到什么时候
    if (nextReviewText) {
      const next = document.createElement("span");
      next.className = "reviewNext";
      next.textContent = nextReviewText;
      footer.insertBefore(next, submit);
    }

    const next = document.createElement("button");
    next.type = "button";
    next.className = "isPrimary nextBtn";
    next.textContent = "下一题";
    next.addEventListener("click", () => {
      index += 1;
      resetAnswer();
      renderQuizPage();
    });
    footer.appendChild(next);
  }
  box.appendChild(footer);

  // 供 refreshFooter 用的引用（选中态变化时只切按钮可用性）
  function refreshFooter() {
    submit.disabled = !canSubmit(card) || stage === "answered";
  }

  return box;
}

// 背面：本题的 md + 它引用的段落正文
async function backFace(card) {
  const wrap = document.createElement("div");
  wrap.className = "quizBack";

  const title = document.createElement("p");
  title.className = "backTitle";
  title.textContent = "背面 · 知识点";
  wrap.appendChild(title);

  const sections = await getAll(STORES.sections);
  const byId = new Map(sections.map((s) => [s.id, s]));
  const blocks = [];
  for (const sid of card.sectionIds || []) {
    const sec = byId.get(sid);
    blocks.push(sec ? `${sec.title}\n\n${sec.content || ""}` : "（这段已被删除）");
  }
  const md = [card.back, ...blocks].filter(Boolean).join("\n\n---\n\n");

  // 图片占位要换成 objectURL 才能显示
  const urls = await getImageUrls(parseImageIds(md));
  const body = document.createElement("div");
  body.className = "secBody";
  body.innerHTML = renderMarkdown(md, { imageUrl: (id) => urls.get(id) || "" });
  wrap.appendChild(body);

  return wrap;
}

// 能不能提交
function canSubmit(card) {
  if (stage === "answered") return false;
  if (card.type === "short") return shortGrade === "right" || shortGrade === "wrong";
  return picked.size > 0;
}

// 判分：单选题看是否同一项；多选要全对且不漏；简答看自评
function judge(card) {
  if (card.type === "short") return shortGrade === "right";
  if (card.type === "single") return picked.size === 1 && picked.has(card.answer);
  const right = new Set(card.answer || []);
  if (right.size !== picked.size) return false;
  return [...right].every((id) => picked.has(id));
}

function isCorrectOption(card, optionId) {
  return card.type === "multiple" ? (card.answer || []).includes(optionId) : card.answer === optionId;
}

// 顶部两行：进度文案
function progressLine(text, sub) {
  const bar = document.createElement("div");
  bar.className = "quizTop";
  bar.innerHTML = `<span class="quizTopText">${escapeHtml(text)}</span><span class="quizTopSub">${escapeHtml(sub)}</span>`;
  return bar;
}

// 空态
function emptyState(text, sub) {
  const box = document.createElement("div");
  box.className = "quizEmpty";
  box.innerHTML = `<p class="emptyTitle">${escapeHtml(text)}</p><p class="paneHint">${escapeHtml(sub)}</p>`;
  return box;
}

// 本轮刷完
function doneBox(text) {
  const box = document.createElement("div");
  box.className = "quizEmpty";
  box.innerHTML = `<p class="emptyTitle">${escapeHtml(text)}</p>`;
  return box;
}

function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

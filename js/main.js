// js/main.js —— 模块入口
// 只做两件事：开库并把库状态写到顶栏、初始化三模式切换。业务逻辑都在 js/pages/ 与 js/data/ 里。

import { openDB, STORES, count } from "./storage.js";
import { initModeBar, registerPageInit } from "./ui/modes.js";
import { renderQuizPage } from "./pages/quiz.js";
import { renderStudyPage } from "./pages/study.js";
import { renderEditPage } from "./pages/edit.js";

const DB_STATUS_ID = "dbStatus";

async function boot() {
  // 1) 开库并自检：能开、五个仓库都在，就把库名 / 版本 / 各仓条数写进状态栏
  try {
    const db = await openDB();
    const parts = [];
    for (const name of Object.values(STORES)) {
      parts.push(`${name}:${await count(name)}`);
    }
    setDbStatus(`库 ${db.name} v${db.version} 已就绪（${parts.join(" / ")}）`);

    // 2) 页面初始化：切到该模式时重绘（数据以库里为准）
    registerPageInit("quiz", renderQuizPage);
    registerPageInit("study", renderStudyPage);
    registerPageInit("edit", renderEditPage);
  } catch (err) {
    // 开库失败不拦页面：只在状态栏红字报出来，方便一眼看到原因
    setDbStatus(`库打开失败：${err.message}`, true);
  }

  // 3) 顶栏三模式（刷题 / 背知识点 / 编辑）
  initModeBar();
}

// 写顶栏状态文本
function setDbStatus(text, isError = false) {
  const el = document.getElementById(DB_STATUS_ID);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("isError", isError);
}

boot();

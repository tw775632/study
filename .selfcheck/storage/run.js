// .selfcheck/storage/run.js —— 底座自检
// 直接复用 js/storage.js 的公开接口，跑完把 PASS/FAIL 写进页面，跑完清理测试数据。

import {
  openDB,
  STORES,
  put,
  get,
  remove,
  getByIndex,
  count,
} from "../../js/storage.js";

const lines = [];

// 记一条结果（同时打到控制台，方便看详细报错）
function check(ok, name, extra = "") {
  lines.push({ ok, name, extra });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${extra}`);
}

async function main() {
  // 1) 库能开，且是定好的库名与版本
  const db = await openDB();
  check(db.name === "study_db", "库能开", `name=${db.name} version=${db.version}`);

  // 2) 五个仓库齐
  const names = [...db.objectStoreNames];
  const need = Object.values(STORES);
  check(
    need.length === names.length && need.every((n) => names.includes(n)),
    "五个仓库齐",
    names.join(" / ")
  );

  // 3) 索引：questions 的 sectionIds（multiEntry）与 dueAt、reviews 的 dueAt
  const qStore = db.transaction(STORES.questions, "readonly").objectStore(STORES.questions);
  const sectionIdx = qStore.indexNames.contains("sectionIds") ? qStore.index("sectionIds") : null;
  check(sectionIdx !== null && sectionIdx.multiEntry === true, "questions.sectionIds 是 multiEntry 索引");
  check(qStore.indexNames.contains("dueAt"), "questions.dueAt 索引存在");
  const rStore = db.transaction(STORES.reviews, "readonly").objectStore(STORES.reviews);
  check(rStore.indexNames.contains("dueAt"), "reviews.dueAt 索引存在");

  // 4) 题卡读写往返（含 sectionIds 数组）
  const now = Date.now();
  const question = {
    id: "q_selftest",
    type: "single",
    front: "自测题",
    back: "自测答案",
    imageIds: [],
    sectionIds: ["sec_a", "sec_b"],
    dueAt: now,
  };
  await put(STORES.questions, question);
  const readBack = await get(STORES.questions, question.id);
  check(
    !!readBack && readBack.front === "自测题" && readBack.sectionIds.length === 2,
    "题卡读写往返",
    readBack ? `sectionIds=${readBack.sectionIds.join(",")}` : "读回为空"
  );

  // 5) multiEntry 反查：按一个段落 id 能查回这道题
  const bySection = await getByIndex(STORES.questions, "sectionIds", "sec_a");
  check(bySection.length === 1 && bySection[0].id === question.id, "按段落 id 反查题", `命中 ${bySection.length} 条`);

  // 6) 复习状态写入 + dueAt 索引查询
  const review = { id: "r_selftest", cardType: "question", cardId: question.id, level: 1, dueAt: now + 600000 };
  await put(STORES.reviews, review);
  const byDue = await getByIndex(STORES.reviews, "dueAt", review.dueAt);
  check(byDue.length === 1 && byDue[0].cardId === question.id, "复习状态写入 + dueAt 查询");

  // 7) 图片 Blob 往返（存 Blob 不转 base64）
  const pngHeader = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const blob = new Blob([pngHeader], { type: "image/png" });
  await put(STORES.images, { id: "img_selftest", blob });
  const img = await get(STORES.images, "img_selftest");
  check(
    !!img && img.blob instanceof Blob && img.blob.size === pngHeader.length && img.blob.type === "image/png",
    "图片 Blob 往返",
    img ? `size=${img.blob.size} type=${img.blob.type}` : "读回为空"
  );

  // 8) count 可用
  check((await count(STORES.questions)) >= 1, "count 可用", `questions=${await count(STORES.questions)}`);

  // 9) 清理测试数据，别把自测记录留在真实库里
  await remove(STORES.questions, "q_selftest");
  await remove(STORES.reviews, "r_selftest");
  await remove(STORES.images, "img_selftest");
  check((await get(STORES.questions, "q_selftest")) === undefined, "测试数据已清理");
}

// 跑测试并渲染结果
main()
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
    document.title = summary.textContent;
  });

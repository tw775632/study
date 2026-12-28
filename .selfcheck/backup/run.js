// .selfcheck/backup/run.js —— 导入导出自检
// 覆盖：导出字段齐全、图片 base64 往返、合并去重计数、本地独有数据保留、
//       空文件 / 非 JSON / 格式不对的提示、缺仓库兼容、导入后与库内一致。

import {
  exportAll,
  backupFileName,
  parseBackup,
  planImport,
  applyImport,
  planSummary,
  BACKUP_APP,
} from "../../js/data/backup.js";
import { emptyCard, emptyOption, saveCard, getCard, listCards, deleteCard } from "../../js/data/cards.js";
import { saveImageBlob } from "../../js/data/images.js";
import { listAll, deleteNode } from "../../js/data/topics.js";
import { getAll, get, put, remove, STORES } from "../../js/storage.js";

const lines = [];
const cleanupOnly = new URLSearchParams(location.search).has("cleanup");

function check(ok, name, extra = "") {
  lines.push({ ok, name, extra });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${extra}`);
}

// 清掉自测 / 演示留下的东西（以及没人引用的图）
async function purge() {
  for (const card of await listCards()) {
    if (/^(自测|演示)/.test(card.stem)) await deleteCard(card.id);
  }
  // 自测文件夹整个删掉（级联带走文档与段落）
  const nodes = await listAll();
  for (const n of nodes) {
    const isDemo = /^(自测|演示)/.test(n.name);
    const parentDemo = nodes.some((p) => p.id === n.parentId && /^(自测|演示)/.test(p.name));
    if (isDemo && !parentDemo) await deleteNode(n.id);
  }
  const alive = new Set(
    (await getAll(STORES.questions)).flatMap((c) => [
      ...(c.sectionIds || []),
      ...(c.imageIds || []),
    ])
  );
  for (const img of await getAll(STORES.images)) {
    if (!alive.has(img.id)) await remove(STORES.images, img.id);
  }
  const reviews = await getAll(STORES.reviews);
  const cardIds = new Set((await getAll(STORES.questions)).map((c) => `question:${c.id}`));
  const secIds = new Set((await getAll(STORES.sections)).map((s) => `topic:${s.id}`));
  for (const r of reviews) {
    if (!cardIds.has(r.id) && !secIds.has(r.id)) await remove(STORES.reviews, r.id);
  }
}

// 造一张图：8 字节的假 png
function fakeImage() {
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" });
}

async function main() {
  await purge();

  // 1) 导出的字段齐全
  const card = emptyCard("single");
  card.stem = "自测-导出题";
  card.options = [emptyOption(), emptyOption()];
  card.answer = card.options[0].id;
  await saveCard(card);
  const imgId = await saveImageBlob(fakeImage());
  const saved = await getCard(card.id);
  saved.imageIds = [imgId];
  await put(STORES.questions, saved);

  const backup = await exportAll();
  const keys = ["questions", "topics", "sections", "reviews", "images"];
  check(
    backup.app === BACKUP_APP && backup.version === 1 && typeof backup.exportedAt === "number",
    "导出带 app / version / exportedAt"
  );
  check(keys.every((k) => Array.isArray(backup[k])), "五个仓库都是数组", keys.join(" / "));
  check(
    keys.every((k) => backup.counts[k] === backup[k].length),
    "counts 与各仓库条数一致"
  );
  const imgOut = backup.images.find((i) => i.id === imgId);
  check(
    imgOut && imgOut.mime === "image/png" && imgOut.size === 8 && typeof imgOut.data === "string" && imgOut.data.length > 0,
    "图片导出带 mime / 大小 / base64"
  );
  check(/^study-backup-\d{8}-\d{6}\.json$/.test(backupFileName()), "文件名带日期时间", backupFileName());

  // 2) 图片往返：清掉原图再导入，Blob 要能还原
  await remove(STORES.images, imgId);
  check((await get(STORES.images, imgId)) === undefined, "原图已删（准备往返）");
  const roundTrip = await planImport(backup);
  await applyImport(roundTrip);
  const backImg = await get(STORES.images, imgId);
  check(
    backImg && backImg.blob instanceof Blob && backImg.blob.size === 8 && backImg.mime === "image/png",
    "图片往返还原成 Blob",
    backImg ? `size=${backImg.blob.size} type=${backImg.mime}` : "-"
  );

  // 3) 合并去重：文件里有同 id + 新 id → 覆盖 1、新增 1（只看 questions 仓）
  const extra = emptyCard("short");
  extra.id = "q_selfcheck_new";
  extra.stem = "自测-新题";
  extra.answer = "答案";
  const fileWithTwo = { ...backup, questions: [...backup.questions, extra] };
  const plan = await planImport(fileWithTwo);
  const qStat = plan.byStore.questions;
  check(qStat.overwritten === 1 && qStat.added === 1, "同 id 覆盖、新 id 新增", `questions 仓：${planSummary({ ...qStat, skipped: 0 })}`);

  // 4) 本地独有数据不被删：导入前多放一张本地题
  const local = emptyCard("short");
  local.stem = "自测-本地独有";
  local.answer = "留着";
  await saveCard(local);
  await applyImport(plan);
  const after = await getAll(STORES.questions);
  check(
    after.some((c) => c.id === local.id) && after.some((c) => c.id === "q_selfcheck_new"),
    "本地独有数据保留，文件里的新增进来"
  );

  // 5) 错误文件都要给能看懂的话
  const errors = [];
  for (const bad of ["", "   ", "not json", "{}", "[]", JSON.stringify({ app: "other" })]) {
    try {
      const raw = parseBackup(bad);
      await planImport(raw);
      errors.push("（没有报错）");
    } catch (err) {
      errors.push(err.message);
    }
  }
  check(
    errors.length === 6 && errors.every((m) => m && m !== "（没有报错）"),
    "空文件 / 非 JSON / 格式不对都有提示",
    errors[0]
  );

  // 6) 缺仓库：只给 questions 也能导
  const partial = { app: BACKUP_APP, version: 1, questions: [extra] };
  const partialPlan = await planImport(partial);
  check(
    partialPlan.added + partialPlan.overwritten === 1 && partialPlan.skipped === 0,
    "缺仓库当空处理，仍可导入",
    planSummary(partialPlan)
  );

  // 7) 导完与库内一致：再导一次，计数应全是覆盖、没有新增
  const again = await planImport(await exportAll());
  check(again.added === 0 && again.skipped === 0 && again.overwritten > 0, "再导自己的备份：全覆盖无新增", planSummary(again));

  // 8) 留演示数据（一张带图的题），供界面手验
  await purge();
  const demo = emptyCard("single");
  demo.stem = "演示-导出导入验证题";
  demo.options = [emptyOption(), emptyOption()];
  demo.options[0].text = "甲";
  demo.options[1].text = "乙";
  demo.answer = demo.options[0].id;
  await saveCard(demo);
  const demoImg = await saveImageBlob(fakeImage());
  const demoRec = await getCard(demo.id);
  demoRec.imageIds = [demoImg];
  await put(STORES.questions, demoRec);
  check(true, "已写入演示数据", "1 张带图的题");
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
    for (const l of lines) {
      const li = document.createElement("li");
      li.className = l.ok ? "pass" : "fail";
      li.textContent = `${l.ok ? "PASS" : "FAIL"} · ${l.name}${l.extra ? " · " + l.extra : ""}`;
      document.getElementById("out").appendChild(li);
    }
    document.getElementById("note").textContent = cleanupOnly
      ? "本次为清理模式（?cleanup=1）"
      : "演示数据已留在库里，可用 .selfcheck/backup/index.html?cleanup=1 清掉";
    document.title = summary.textContent;
  });

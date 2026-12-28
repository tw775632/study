// .selfcheck/flow/run.js —— 流程轮自检
// 覆盖：到期题卡筛选与排序、到期段落只取叶子、未到期排除、** 自动配对、A/B/C/D 字母、弹窗开关。
// 末尾留演示数据（含一张未到期题）给界面验证；?cleanup=1 只清理。

import { listDueCards, listDueSections } from "../../js/data/progress.js";
import { emptyCard, emptyOption, saveCard, listCards, deleteCard } from "../../js/data/cards.js";
import { createNode, deleteNode, listAll, planDocSave, commitDocSave, loadDocSections } from "../../js/data/topics.js";
import { pairBold, optionLetter } from "../../js/ui/mdInput.js";
import { confirmAction, askText } from "../../js/ui/dialog.js";
import { put, remove, STORES } from "../../js/storage.js";

const lines = [];
const cleanupOnly = new URLSearchParams(location.search).has("cleanup");

function check(ok, name, extra = "") {
  lines.push({ ok, name, extra });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${extra}`);
}

const MD = `## 洛克

白板说。

### 教育漫话

绅士教育。

## 蒙台梭利

敏感期。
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
}

async function main() {
  await purge();
  const now = Date.now();

  // 1) 到期题卡：只取 dueAt ≤ 现在，且按 dueAt 升序
  const mk = async (stem, dueAt) => {
    const card = emptyCard("short");
    card.stem = stem;
    card.answer = "略";
    card.dueAt = dueAt;
    await saveCard(card);
    return card;
  };
  await mk("自测-后到期", now - 1000);
  await mk("自测-先到期", now - 5000);
  await mk("自测-未到期", now + 86400000);
  const due = await listDueCards();
  check(
    due.length === 2 && due[0].stem === "自测-先到期" && due[1].stem === "自测-后到期",
    "到期题卡只取已到期并按 dueAt 升序",
    due.map((c) => c.stem).join(" / ")
  );

  // 2) 到期段落：只取叶子段（## 下还有 ### 的父段不背）
  const folder = await createNode({ type: "folder", name: "自测流程文件夹" });
  const doc = await createNode({ type: "doc", name: "自测流程文档", parentId: folder.id });
  await commitDocSave(await planDocSave(doc.id, MD));
  const sections = await loadDocSections(doc.id);
  const parent = sections.find((s) => s.title === "洛克"); // 有子段，不该出现
  const leaf = sections.find((s) => s.title === "教育漫话");
  const dueSections = await listDueSections();
  check(
    dueSections.some((s) => s.id === leaf.id) && !dueSections.some((s) => s.id === parent.id),
    "到期段落只取叶子段",
    `命中 ${dueSections.length} 段`
  );

  // 3) 有排期且还没到期的段落要排除
  await put(STORES.reviews, { id: "rv_selftest", kind: "topic", refId: leaf.id, dueAt: now + 86400000 });
  const afterReview = await listDueSections();
  check(!afterReview.some((s) => s.id === leaf.id), "未到期的段落被排除");
  await remove(STORES.reviews, "rv_selftest");

  // 4) ** 自动配对（光标停在两对 ** 之间，即原位置）
  const typed = "他说**";
  const paired = pairBold(typed, typed.length);
  check(
    paired.value === "他说****" && paired.caret === 4 && paired.paired === true,
    "** 补成 **** 且光标停在中间",
    `value=${paired.value} caret=${paired.caret}`
  );
  const again = pairBold(paired.value, paired.caret);
  check(again.paired === false, "已配对的不再重复补");

  // 5) 选项字母
  check(
    optionLetter(0) === "A" && optionLetter(3) === "D" && optionLetter(25) === "Z",
    "选项字母 A / D / Z"
  );

  // 6) 确认弹窗：点确定后必须真的不可见（看计算样式，不只看 class）
  const mask = () => document.querySelector(".dialogMask");
  const hidden = () => getComputedStyle(mask()).display === "none";
  const p1 = confirmAction("自测弹窗", "点确定试试", "确定");
  [...mask().querySelectorAll(".dialogActions button")]
    .find((b) => b.textContent === "确定")
    .click();
  const r1 = await p1;
  check(r1 === true && hidden(), "确认弹窗点确定后关闭（含计算样式）");

  // 7) 输入弹窗：点取消后必须真的不可见
  const p2 = askText("自测改名", "旧名字", "新名字");
  [...mask().querySelectorAll(".dialogActions button")]
    .find((b) => b.textContent === "取消")
    .click();
  const r2 = await p2;
  check(r2 === null && hidden(), "输入弹窗点取消后关闭（含计算样式）");

  // 8) 清掉自测，留演示数据
  await purge();
  const demoFolder = await createNode({ type: "folder", name: "演示集" });
  const demoDoc = await createNode({ type: "doc", name: "演示文档", parentId: demoFolder.id });
  await commitDocSave(await planDocSave(demoDoc.id, MD));
  const demoLeaf = (await loadDocSections(demoDoc.id)).find((s) => s.title === "教育漫话");

  const single = emptyCard("single");
  single.stem = "演示-洛克的白板说指什么？";
  single.options = [emptyOption(), emptyOption()];
  single.options[0].text = "人心如白纸";
  single.options[1].text = "人心本善";
  single.answer = single.options[0].id;
  single.back = `见 [[${demoLeaf.id}|教育漫话]]，绅士教育三育：体育、德育、智育。`;
  single.dueAt = now - 2000;
  await saveCard(single);

  const multi = emptyCard("multiple");
  multi.stem = "演示-蒙台梭利的关键词有哪些？";
  multi.options = [emptyOption(), emptyOption(), emptyOption()];
  multi.options[0].text = "敏感期";
  multi.options[1].text = "吸收性心智";
  multi.options[2].text = "白板说";
  multi.answer = [multi.options[0].id, multi.options[1].id];
  multi.dueAt = now - 1000;
  await saveCard(multi);

  const short = emptyCard("short");
  short.stem = "演示-简述有准备的环境";
  short.answer = "教具、秩序、自由选择。";
  short.dueAt = now - 500;
  await saveCard(short);

  check(true, "已写入演示数据", "演示集 / 演示文档 / 3 道到期题");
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
      : "演示数据已留在库里，可用 .selfcheck/flow/index.html?cleanup=1 清掉";
    document.title = summary.textContent;
  });

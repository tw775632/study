// .selfcheck/cards/run.js —— 题卡轮数据层自检
// 覆盖：三种题型存取、[[ 段落引用解析、列表筛选、段落删除后清引用、图片 Blob 往返与预览、
//       删卡时只删独占图、关库重开持久化。末尾留演示数据给界面验证；?cleanup=1 只清理。

import {
  emptyCard,
  emptyOption,
  saveCard,
  getCard,
  listCards,
  deleteCard,
  filterCards,
  parseRefIds,
  parseImageIds,
} from "../../js/data/cards.js";
import { saveImageBlob, getImageUrls } from "../../js/data/images.js";
import { renderMarkdown } from "../../js/ui/md.js";
import { createNode, deleteNode, listAll, planDocSave, commitDocSave, loadDocSections } from "../../js/data/topics.js";
import { openDB, closeDB, get, STORES } from "../../js/storage.js";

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

// 清掉自测 / 演示留下的节点与题卡
async function purge() {
  const nodes = await listAll();
  const roots = nodes.filter(
    (n) =>
      /^(自测|演示)/.test(n.name) &&
      !nodes.some((p) => p.id === n.parentId && /^(自测|演示)/.test(p.name))
  );
  for (const n of roots) await deleteNode(n.id);

  for (const card of await listCards()) {
    if (/^(自测|演示)/.test(card.stem)) await deleteCard(card.id);
  }
}

async function main() {
  await purge();

  // 1) 三种题型存取
  const single = emptyCard("single");
  single.stem = "自测-单选";
  single.options = [emptyOption(), emptyOption()];
  single.options[0].text = "甲";
  single.options[1].text = "乙";
  single.answer = single.options[1].id;
  await saveCard(single);

  const multiple = emptyCard("multiple");
  multiple.stem = "自测-多选";
  multiple.options = [emptyOption(), emptyOption()];
  multiple.options[0].text = "甲";
  multiple.options[1].text = "乙";
  multiple.answer = [multiple.options[0].id, multiple.options[1].id];
  await saveCard(multiple);

  const short = emptyCard("short");
  short.stem = "自测-简答";
  short.answer = "参考答案文本";
  await saveCard(short);

  const s1 = await getCard(single.id);
  const m1 = await getCard(multiple.id);
  const h1 = await getCard(short.id);
  check(
    s1.type === "single" && s1.answer === s1.options[1].id && s1.options.length === 2,
    "单选存取（答案是一个选项 id）"
  );
  check(m1.type === "multiple" && Array.isArray(m1.answer) && m1.answer.length === 2, "多选存取（答案是数组）");
  check(h1.type === "short" && h1.answer === "参考答案文本" && h1.options.length === 0, "简答存取（答案是文本）");

  // 2) [[ 段落引用：解析 + 落库成 sectionIds
  const docFolder = await createNode({ type: "folder", name: "自测题卡文件夹" });
  const doc = await createNode({ type: "doc", name: "自测题卡文档", parentId: docFolder.id });
  await commitDocSave(await planDocSave(doc.id, MD));
  const sections = await loadDocSections(doc.id);
  const target = sections.find((s) => s.title === "教育漫话");

  s1.back = `答案见 [[${target.id}|教育漫话]]，再补充一句。`;
  await saveCard(s1);
  const withRef = await getCard(single.id);
  check(
    parseRefIds(withRef.back).length === 1 && withRef.sectionIds[0] === target.id,
    "[[ 引用解析成 sectionIds",
    `sectionIds=${withRef.sectionIds.join(",")}`
  );

  // 3) 列表筛选：题型 / 段落 / 关键字
  const all = await listCards();
  check(filterCards(all, { type: "short" }).every((c) => c.type === "short"), "按题型筛");
  check(
    filterCards(all, { sectionId: target.id }).length === 1,
    "按段落筛",
    `命中 ${filterCards(all, { sectionId: target.id }).length}`
  );
  check(filterCards(all, { keyword: "简答" }).length === 1, "按关键字搜");

  // 4) 段落被删：清掉题卡里的引用并报数
  const plan = await planDocSave(doc.id, MD.replace("### 教育漫话\n\n绅士教育。\n", ""));
  const stats = await commitDocSave(plan);
  const cleaned = await getCard(single.id);
  check(
    stats.cleanedCards === 1 && cleaned.sectionIds.length === 0,
    "删段落后清掉题卡引用并报数",
    `cleanedCards=${stats.cleanedCards} 剩余 sectionIds=${cleaned.sectionIds.length}`
  );

  // 5) 图片：Blob 往返 + 预览里真的出 <img>
  const blob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" });
  const imgId = await saveImageBlob(blob);
  const urls = await getImageUrls([imgId]);
  const url = urls.get(imgId);
  const html = renderMarkdown(`看图：\n\n![图](img:${imgId})`, { imageUrl: (id) => urls.get(id) || "" });
  const backRec = await get(STORES.images, imgId);
  check(
    backRec && backRec.blob instanceof Blob && backRec.size === 8,
    "图片 Blob 往返",
    `size=${backRec ? backRec.size : "-"}`
  );
  check(!!url && html.includes('class="mdImg"') && html.includes(url), "预览里能渲染图片");

  // 6) 删题卡只删独占图：两张卡各带一张图，删掉其中一张卡
  const imgA = await saveImageBlob(new Blob([new Uint8Array([1])], { type: "image/png" }));
  const imgB = await saveImageBlob(new Blob([new Uint8Array([2])], { type: "image/png" }));
  const cardA = emptyCard("short");
  cardA.stem = "自测-带图A";
  cardA.back = `![图](img:${imgA})`;
  await saveCard(cardA);
  const cardB = emptyCard("short");
  cardB.stem = "自测-带图B";
  cardB.back = `![图](img:${imgB})`;
  await saveCard(cardB);

  const del = await deleteCard(cardA.id);
  check(
    del.deletedImages === 1 &&
      (await get(STORES.images, imgA)) === undefined &&
      (await get(STORES.images, imgB)) !== undefined,
    "删卡只删自己的图，别卡的同图不受影响"
  );

  // 7) 关库重开：数据还在
  await closeDB();
  await openDB();
  const afterReopen = await listCards();
  check(afterReopen.length >= 3, "关库重开后题卡还在", `题卡数=${afterReopen.length}`);

  // 8) 清掉自测数据，留一份演示数据给界面验证
  await purge();
  const demoFolder = await createNode({ type: "folder", name: "演示集" });
  const demoDoc = await createNode({ type: "doc", name: "演示文档", parentId: demoFolder.id });
  await commitDocSave(await planDocSave(demoDoc.id, MD));
  const demoSections = await loadDocSections(demoDoc.id);
  const demoLeaf = demoSections.find((s) => s.title === "教育漫话");
  const demoImg = await saveImageBlob(
    new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])], { type: "image/png" })
  );

  const demo1 = emptyCard("single");
  demo1.stem = "演示-洛克的白板说指什么？";
  demo1.options = [emptyOption(), emptyOption()];
  demo1.options[0].text = "人心如白纸";
  demo1.options[1].text = "人心本善";
  demo1.answer = demo1.options[0].id;
  demo1.back = `见 [[${demoLeaf.id}|教育漫话]]，绅士教育三育：体育、德育、智育。\n\n![图](img:${demoImg})`;
  await saveCard(demo1);

  const demo2 = emptyCard("multiple");
  demo2.stem = "演示-蒙台梭利的关键词有哪些？";
  demo2.options = [emptyOption(), emptyOption(), emptyOption()];
  demo2.options[0].text = "敏感期";
  demo2.options[1].text = "吸收性心智";
  demo2.options[2].text = "白板说";
  demo2.answer = [demo2.options[0].id, demo2.options[1].id];
  demo2.back = `注意「白板说」属于洛克。`;
  await saveCard(demo2);

  const demo3 = emptyCard("short");
  demo3.stem = "演示-简述有准备的环境";
  demo3.answer = "教具、秩序、自由选择。";
  await saveCard(demo3);

  check(true, "已写入演示数据", "演示集 / 演示文档 / 3 张题卡 / 1 张图");
}

async function cleanup() {
  await purge();
  check(true, "演示数据与自测数据已清理");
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
      : "演示数据已留在库里，可用 .selfcheck/cards/index.html?cleanup=1 清掉";
    document.title = summary.textContent;
  });

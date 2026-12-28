// .selfcheck/topics/run.js —— 知识点轮数据层自检
// 覆盖：建文件夹/文档、解析段落、改标题 id 不变、中间插段、删段引用数、级联删除、持久化、防环。
// 末尾会留一份「演示」数据给界面验证用；地址带 ?cleanup=1 时只做清理。

import {
  listAll,
  createNode,
  renameNode,
  moveNode,
  deleteNode,
  loadDocSections,
  planDocSave,
  commitDocSave,
} from "../../js/data/topics.js";
import { parseMd } from "../../js/data/sections.js";
import { openDB, closeDB, put, remove, STORES } from "../../js/storage.js";

const lines = [];
const cleanupOnly = new URLSearchParams(location.search).has("cleanup");

function check(ok, name, extra = "") {
  lines.push({ ok, name, extra });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${extra}`);
}

// 清掉名称以指定前缀开头的节点（自测与演示数据）
async function purgeByPrefix(prefixes) {
  const nodes = await listAll();
  const hit = (n) => prefixes.some((p) => n.name.startsWith(p));
  // 只删命中的最上层，子孙由 deleteNode 级联带走
  const roots = nodes.filter((n) => hit(n) && !nodes.some((p) => p.id === n.parentId && hit(p)));
  for (const n of roots) await deleteNode(n.id);
}

const MD1 = `## 洛克

白板说：人心如白纸。

### 教育漫话

绅士教育：体育、德育、智育。

## 蒙台梭利

敏感期与吸收性心智。

### 有准备的环境

教具与秩序。
`;

async function main() {
  await purgeByPrefix(["自测", "演示"]); // 保证每次从干净状态开始

  // 1) 建文件夹
  const folder = await createNode({ type: "folder", name: "自测文件夹" });
  const nodes1 = await listAll();
  check(folder.type === "folder" && folder.parentId === null && nodes1.some((n) => n.id === folder.id), "建文件夹");

  // 2) 建子文件夹 + 文档（parentId 组树）
  const sub = await createNode({ type: "folder", name: "自测子文件夹", parentId: folder.id });
  const doc = await createNode({ type: "doc", name: "自测文档", parentId: sub.id });
  check(sub.parentId === folder.id && doc.parentId === sub.id && doc.type === "doc", "建子文件夹与文档", `doc=${doc.id}`);

  // 3) 改名
  await renameNode(doc.id, "自测文档改名");
  const renamed = (await listAll()).find((n) => n.id === doc.id);
  check(renamed.name === "自测文档改名", "改名");

  // 4) 解析段落：## 与 ### 都算独立段落，### 挂到前一个 ##
  const parsed = parseMd(MD1);
  check(
    parsed.length === 4 && parsed[0].level === 2 && parsed[1].level === 3,
    "md 解析成 4 段",
    parsed.map((p) => `${p.level}:${p.title}`).join(" ")
  );

  // 5) 首次保存：段落落库，父段关系正确
  await commitDocSave(await planDocSave(doc.id, MD1));
  const sec1 = await loadDocSections(doc.id);
  check(
    sec1.length === 4 && sec1[1].parentId === sec1[0].id && sec1[3].parentId === sec1[2].id,
    "保存后 4 段且父子关系正确",
    sec1.map((s) => s.title).join(" / ")
  );

  // 6) 改标题：id 不变
  await commitDocSave(await planDocSave(doc.id, MD1.replace("## 洛克", "## 洛克（改名）")));
  const sec2 = await loadDocSections(doc.id);
  check(
    sec2.length === 4 &&
      sec2.every((s, i) => s.id === sec1[i].id) &&
      sec2[0].title === "洛克（改名）",
    "改标题后 id 不变",
    `标题=${sec2[0].title}`
  );

  // 7) 中间插入新段：其他段 id 不乱
  const MD3 = MD1.replace("## 洛克", "## 洛克（改名）").replace("## 蒙台梭利", "## 裴斯泰洛齐\n\n要素教育。\n\n## 蒙台梭利");
  await commitDocSave(await planDocSave(doc.id, MD3));
  const sec3 = await loadDocSections(doc.id);
  check(
    sec3.length === 5 &&
      sec3.find((s) => s.title === "蒙台梭利").id === sec1[2].id &&
      sec3.find((s) => s.title === "教育漫话").id === sec1[1].id,
    "中间插段后原有 id 不变"
  );

  // 8) 持久化：关库重开还能读到同样的段落
  await closeDB();
  await openDB();
  const sec4 = await loadDocSections(doc.id);
  check(sec4.length === 5, "关库重开后数据还在", `段落数=${sec4.length}`);

  // 9) 删段落时给出引用题数（题卡本轮没做，这里直接写一条引用记录验证反查）
  const target = sec4.find((s) => s.title === "蒙台梭利");
  await put(STORES.questions, {
    id: "q_selftest_ref",
    type: "single",
    stem: "自测题",
    answer: "自测答案",
    sectionIds: [target.id],
    imageIds: [],
    dueAt: Date.now(),
  });
  const planDel = await planDocSave(doc.id, MD3.replace("## 蒙台梭利\n\n敏感期与吸收性心智。\n\n", ""));
  const refInfo = planDel.removedRefs.find((r) => r.title === "蒙台梭利");
  check(
    planDel.removed.length === 1 && refInfo && refInfo.count === 1,
    "删段落能算出引用题数",
    `removed=${planDel.removed.length} 引用=${refInfo ? refInfo.count : "-"}`
  );

  // 10) 防环：不能把父文件夹移到自己子文件夹里
  let blocked = false;
  try {
    await moveNode(folder.id, sub.id);
  } catch {
    blocked = true;
  }
  check(blocked, "移动防环");

  // 11) 删除文件夹级联：文档与段落一起走
  const beforeSections = sec4.length;
  const del = await deleteNode(folder.id);
  const left = (await listAll()).filter((n) => n.name.startsWith("自测"));
  check(
    left.length === 0 && del.docs === 1 && del.sections === beforeSections,
    "删除文件夹级联带走文档与段落",
    `文档=${del.docs} 段落=${del.sections}`
  );
  check(!(await loadDocSections(doc.id)).length, "删除后段落已清空");

  // 引用记录还留着（按约定只提示、不自动清理），这里顺手删掉
  await remove(STORES.questions, "q_selftest_ref");

  // 12) 留一份演示数据，给界面验证用
  const demoFolder = await createNode({ type: "folder", name: "演示集" });
  const demoDoc = await createNode({ type: "doc", name: "演示文档", parentId: demoFolder.id });
  await commitDocSave(await planDocSave(demoDoc.id, MD1));
  check(true, "已写入演示数据", "文件夹「演示集」/ 文档「演示文档」");
}

async function cleanup() {
  await purgeByPrefix(["自测", "演示"]);
  check(true, "演示数据已清理");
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
      : "演示数据已留在库里，可用 .selfcheck/topics/index.html?cleanup=1 清掉";
    document.title = summary.textContent;
  });

// js/ui/topicTree.js —— 知识点树渲染
// browse：只读，点文档就打开；manage：多一组工具（新建 / 改名 / 移动 / 删除）。
// 树结构自己维护「哪些文件夹展开着」，重绘后不丢。

import { buildTree } from "../data/topics.js";

const expanded = new Set(); // 展开中的文件夹 id

export function renderTree(container, nodes, options = {}) {
  const {
    mode = "browse", // browse | manage
    selectedId = null, // 当前打开的文档 id
    currentParentId = null, // manage 模式：新建节点放到哪个文件夹（null = 根）
    onOpenDoc = () => {},
    onSelectFolder = () => {},
    onCreate = () => {},
    onRename = () => {},
    onMove = () => {},
    onDelete = () => {},
  } = options;

  const paint = () => {
    container.innerHTML = "";

    // manage 模式先放工具条：新建的落点就是当前选中的文件夹
    if (mode === "manage") {
      const bar = document.createElement("div");
      bar.className = "treeToolbar";
      const newFolder = document.createElement("button");
      newFolder.type = "button";
      newFolder.textContent = "新建文件夹";
      newFolder.addEventListener("click", () => onCreate("folder"));
      const newDoc = document.createElement("button");
      newDoc.type = "button";
      newDoc.textContent = "新建文档";
      newDoc.addEventListener("click", () => onCreate("doc"));
      bar.append(newFolder, newDoc);
      container.appendChild(bar);

      const where = document.createElement("p");
      where.className = "treeWhere";
      const target = nodes.find((n) => n.id === currentParentId);
      where.textContent = `新建到：${target ? target.name : "根目录"}`;
      container.appendChild(where);
    }

    const tree = buildTree(nodes);
    if (!tree.length) {
      const empty = document.createElement("p");
      empty.className = "treeEmpty";
      empty.textContent = "还没有内容";
      container.appendChild(empty);
      return;
    }
    container.appendChild(buildList(tree, 0));
  };

  // 递归渲染一层
  const buildList = (list, depth) => {
    const wrap = document.createElement("div");
    wrap.className = "treeList";
    for (const node of list) {
      wrap.appendChild(buildRow(node, depth));
      // 文件夹展开时才渲染子节点
      if (node.type === "folder" && expanded.has(node.id) && node.children.length) {
        wrap.appendChild(buildList(node.children, depth + 1));
      }
    }
    return wrap;
  };

  const buildRow = (node, depth) => {
    const row = document.createElement("div");
    row.className = "treeRow";
    row.dataset.id = node.id;
    row.dataset.type = node.type;
    row.style.paddingLeft = `${8 + depth * 16}px`;
    if (node.id === selectedId) row.classList.add("isActive");
    if (mode === "manage" && node.id === currentParentId) row.classList.add("isTarget");

    // 三角：文件夹可折叠
    const twisty = document.createElement("span");
    twisty.className = "treeTwisty";
    if (node.type === "folder") {
      twisty.textContent = expanded.has(node.id) ? "▾" : "▸";
      twisty.addEventListener("click", (e) => {
        e.stopPropagation();
        if (expanded.has(node.id)) expanded.delete(node.id);
        else expanded.add(node.id);
        paint();
      });
    } else {
      twisty.textContent = "·";
    }
    row.appendChild(twisty);

    const name = document.createElement("span");
    name.className = "treeName";
    name.textContent = node.type === "folder" ? `${node.name}/` : node.name;
    name.title = node.name;
    name.addEventListener("click", () => {
      if (node.type === "folder") {
        // 文件夹：点一次展开/收起；manage 模式同时把它设为新建落点
        if (expanded.has(node.id)) expanded.delete(node.id);
        else expanded.add(node.id);
        if (mode === "manage") onSelectFolder(node.id);
        paint();
      } else {
        onOpenDoc(node);
      }
    });
    row.appendChild(name);

    // 管理工具
    if (mode === "manage") {
      const tools = document.createElement("span");
      tools.className = "treeTools";
      for (const [label, fn] of [
        ["改名", onRename],
        ["移动", onMove],
        ["删除", onDelete],
      ]) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          fn(node);
        });
        tools.appendChild(btn);
      }
      row.appendChild(tools);
    }

    return row;
  };

  paint();
}

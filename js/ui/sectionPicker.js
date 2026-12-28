// js/ui/sectionPicker.js —— 题卡背面输入 `[[` 后弹出的段落选择浮层
// 列出「文档名 / 段落标题」，输入即过滤，↑↓ 切换、回车插入、Esc 取消。

export function openSectionPicker(anchor, sections) {
  return new Promise((resolve) => {
    const panel = document.createElement("div");
    panel.className = "refPicker";
    panel.innerHTML = `
      <input class="refSearch" type="text" placeholder="搜段落：文档名或标题">
      <div class="refList"></div>
      <p class="refHint">↑↓ 切换 · 回车插入 · Esc 取消</p>`;
    document.body.appendChild(panel);

    // 贴在输入框下方；靠近窗口边缘时往回挪，别跑出屏幕
    const rect = anchor.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 380))}px`;
    panel.style.top = `${Math.min(rect.bottom + 6, window.innerHeight - 320)}px`;

    const input = panel.querySelector(".refSearch");
    const listEl = panel.querySelector(".refList");
    let items = [];
    let active = 0; // 键盘高亮的那一项

    // 点面板外面也算放弃（原先只有 Esc 能关，容易关不掉）
    const onOutside = (e) => {
      if (!panel.contains(e.target)) finish(null);
    };
    document.addEventListener("pointerdown", onOutside, true);

    // 收尾：清监听、拆面板、把选中项交回去
    const finish = (picked) => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onOutside, true);
      panel.remove();
      resolve(picked || null);
    };

    const renderList = () => {
      const kw = input.value.trim().toLowerCase();
      items = sections.filter((s) => !kw || `${s.docName} ${s.title}`.toLowerCase().includes(kw));
      active = Math.min(active, Math.max(items.length - 1, 0));
      listEl.innerHTML = "";
      if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "refEmpty";
        empty.textContent = "没有匹配的段落";
        listEl.appendChild(empty);
        return;
      }
      items.forEach((sec, index) => {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "refRow";
        if (index === active) row.classList.add("isActive");
        row.innerHTML = `<span class="refDoc">${escapeHtml(sec.docName)}</span><span class="refTitle">${escapeHtml(sec.title)}</span>`;
        row.addEventListener("click", () => finish(sec));
        listEl.appendChild(row);
      });
    };

    // 键盘：上下移动、回车确认、Esc 取消
    const onKey = (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        active = Math.min(active + 1, items.length - 1);
        renderList();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        active = Math.max(active - 1, 0);
        renderList();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (items[active]) finish(items[active]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(null);
      }
    };

    input.addEventListener("input", () => {
      active = 0;
      renderList();
    });
    document.addEventListener("keydown", onKey, true);
    renderList();
    setTimeout(() => input.focus(), 0); // 面板一出现就能直接打字
  });
}

function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

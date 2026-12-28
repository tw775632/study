// js/ui/dialog.js —— 极简弹层：输文字 / 确认 / 选一项
// 用 DOM 弹层而不是原生 prompt / confirm：自测脚本能直接操作，也不受浏览器差异影响。

let mask = null; // 全局只有一个弹层，复用它

// 建一次骨架，之后只换标题与内容
function ensureMask() {
  if (mask) return mask;
  mask = document.createElement("div");
  mask.className = "dialogMask isHidden";
  mask.innerHTML = `
    <div class="dialogBox" role="dialog" aria-modal="true">
      <h2 class="dialogTitle"></h2>
      <div class="dialogBody"></div>
      <div class="dialogActions"></div>
    </div>`;
  // 点遮罩等于取消
  mask.addEventListener("click", (e) => {
    if (e.target === mask) closeDialog(null);
  });
  // Esc 也取消
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !mask.classList.contains("isHidden")) closeDialog(null);
  });
  document.body.appendChild(mask);
  return mask;
}

let resolver = null; // 当前弹层的结果回调

// 关掉弹层并把结果交给等待中的 Promise
function closeDialog(value) {
  if (!mask) return;
  mask.classList.add("isHidden");
  const done = resolver;
  resolver = null;
  if (done) done(value);
}

// 通用打开：buttons 里的 value 会作为 Promise 的结果
function openDialog({ title, bodyNode, buttons }) {
  ensureMask();
  // 上一个还开着就先收掉，避免两个弹窗叠着、后来的结果对不上
  if (resolver) closeDialog(null);
  mask.querySelector(".dialogTitle").textContent = title;
  const body = mask.querySelector(".dialogBody");
  body.innerHTML = "";
  body.appendChild(bodyNode);
  const actions = mask.querySelector(".dialogActions");
  actions.innerHTML = "";
  for (const btn of buttons) {
    const el = document.createElement("button");
    el.type = "button";
    el.textContent = btn.label;
    if (btn.primary) el.className = "isPrimary";
    el.addEventListener("click", () => closeDialog(btn.value));
    actions.appendChild(el);
  }
  // 先挂上 resolver 再显示：任何点击都能落到这个 Promise 上
  const promise = new Promise((resolve) => {
    resolver = resolve;
  });
  mask.classList.remove("isHidden");
  return promise;
}

// 输一行文字：取消返回 null
export function askText(title, defaultValue = "", placeholder = "") {
  const wrap = document.createElement("div");
  const input = document.createElement("input");
  input.type = "text";
  input.className = "dialogInput";
  input.value = defaultValue;
  input.placeholder = placeholder;
  wrap.appendChild(input);
  // 弹层出现后自动聚焦并全选，方便直接改
  setTimeout(() => {
    input.focus();
    input.select();
  }, 0);
  // 回车等于点「确定」
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") closeDialog(input);
  });
  return openDialog({
    title,
    bodyNode: wrap,
    buttons: [
      { label: "取消", value: null },
      { label: "确定", primary: true, value: input }, // 交回元素，下面再读值
    ],
  }).then((result) => (result ? String(result.value).trim() || null : null));
}

// 确认一件事：确认返回 true
export function confirmAction(title, message, okLabel = "确定") {
  const p = document.createElement("p");
  p.className = "dialogText";
  p.textContent = message;
  return openDialog({
    title,
    bodyNode: p,
    buttons: [
      { label: "取消", value: false },
      { label: okLabel, primary: true, value: true },
    ],
  }).then((v) => v === true);
}

// 只报告一件事（导出完成 / 导入失败这类），点「知道了」关闭
export function notify(title, message) {
  const p = document.createElement("p");
  p.className = "dialogText";
  p.textContent = message;
  return openDialog({
    title,
    bodyNode: p,
    buttons: [{ label: "知道了", primary: true, value: true }],
  });
}

// 从若干项里选一个（移动节点用）；null 表示根目录，undefined 表示用户取消
export function pickOption(title, options) {
  const list = document.createElement("div");
  list.className = "dialogList";
  for (const opt of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = opt.label;
    btn.addEventListener("click", () => closeDialog(opt.value === null ? "__root__" : opt.value));
    list.appendChild(btn);
  }
  return openDialog({
    title,
    bodyNode: list,
    buttons: [{ label: "取消", value: "__cancel__" }],
  }).then((v) => {
    if (v === "__cancel__" || v === null) return undefined; // 取消：调用方据此原样不动
    return v === "__root__" ? null : v; // 根目录：parentId 置空
  });
}

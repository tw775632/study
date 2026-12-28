// js/ui/modes.js —— 顶栏三模式切换
// 只负责按钮选中态与页面显隐，不碰任何数据。页面节点在 index.html。

const MODES = [
  { id: "quiz", page: "quizPage" }, // 刷题
  { id: "study", page: "studyPage" }, // 背知识点
  { id: "edit", page: "editPage" }, // 编辑
];

let currentMode = null;
const pageInits = new Map(); // 每个模式切进来时要跑的初始化函数

// 注册某个模式的初始化（例如背知识点页要重绘树）
export function registerPageInit(modeId, init) {
  pageInits.set(modeId, init);
}

// 初始化：绑顶栏点击，并停在第一个模式（刷题）
export function initModeBar() {
  const bar = document.querySelector(".modeBar");
  if (!bar) return;
  // 事件委托：以后加模式不用重新绑
  bar.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-mode]");
    if (btn) showMode(btn.dataset.mode);
  });
  showMode(MODES[0].id);
}

// 切模式：按钮高亮 + 只显示对应页面
export function showMode(modeId) {
  const mode = MODES.find((m) => m.id === modeId);
  if (!mode) return;
  currentMode = mode.id;
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.classList.toggle("isActive", btn.dataset.mode === mode.id);
  });
  MODES.forEach((m) => {
    const page = document.getElementById(m.page);
    if (page) page.classList.toggle("isHidden", m.id !== mode.id);
  });

  // 切到这个模式就跑一次它的初始化（每次切都跑，保证看到的是最新数据）
  const init = pageInits.get(mode.id);
  if (init) {
    Promise.resolve()
      .then(init)
      .catch((err) => console.error(`页面初始化失败：${mode.id}`, err));
  }
}

// 当前模式（留给后续页面判断用）
export function getMode() {
  return currentMode;
}

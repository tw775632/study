// js/pages/cardManage.js —— 题卡管理（列表 + 编辑）
// 刷题页只刷题，题卡的新建 / 筛选 / 编辑都挪到「编辑」模式的「题卡」页签里。

import { listCards, filterCards, saveCard, deleteCard, emptyCard, CARD_TYPES } from "../data/cards.js";
import { listAllSectionsWithDoc } from "../data/topics.js";
import { renderCardForm } from "../ui/cardForm.js";
import { confirmAction } from "../ui/dialog.js";
import { showMode } from "../ui/modes.js";

let view = "list"; // list | edit
let editingId = null; // 正在编辑的题卡 id（null = 新建）
const filters = { type: "", sectionId: "", keyword: "" };
let pendingTab = null; // 需要让编辑页切到哪个页签（由外部跳转设置）
let pendingCardId = null; // 外部跳转进来要直接打开的题

// 编辑页渲染时来问一句：有没有外部跳转要求
export function consumePendingTab() {
  const tab = pendingTab;
  pendingTab = null;
  return tab;
}

// 从别的页面跳到「编辑 → 题卡」并打开某道题
export function openCardInEditor(cardId) {
  editingId = cardId;
  pendingCardId = cardId;
  view = "edit";
  pendingTab = "card";
  showMode("edit");
}

export async function renderCardManage(root) {
  if (!root) return;
  if (pendingCardId) {
    editingId = pendingCardId;
    pendingCardId = null;
    view = "edit";
  }

  const [cards, sections] = await Promise.all([listCards(), listAllSectionsWithDoc()]);
  if (view === "edit") {
    const card = editingId ? cards.find((c) => c.id === editingId) : null;
    renderEditor(root, card || emptyCard(), sections);
  } else {
    renderList(root, cards, sections);
  }
}

// ---------- 列表 ----------
function renderList(root, cards, sections) {
  root.innerHTML = "";

  const bar = document.createElement("div");
  bar.className = "listBar";

  const search = document.createElement("input");
  search.type = "search";
  search.className = "listSearch";
  search.placeholder = "搜题干或背面";
  search.value = filters.keyword;

  const typeSel = document.createElement("select");
  typeSel.className = "listSelect";
  typeSel.innerHTML =
    `<option value="">全部题型</option>` +
    Object.entries(CARD_TYPES).map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  typeSel.value = filters.type;

  const sectionSel = document.createElement("select");
  sectionSel.className = "listSelect";
  sectionSel.innerHTML =
    `<option value="">全部段落</option>` +
    sections.map((s) => `<option value="${s.id}">${escapeHtml(s.docName)} / ${escapeHtml(s.title)}</option>`).join("");
  sectionSel.value = filters.sectionId;

  const newBtn = document.createElement("button");
  newBtn.type = "button";
  newBtn.className = "isPrimary";
  newBtn.textContent = "新建题卡";
  newBtn.addEventListener("click", () => {
    view = "edit";
    editingId = null;
    renderCardManage(root);
  });

  bar.append(search, typeSel, sectionSel, newBtn);
  root.appendChild(bar);

  const listBox = document.createElement("div");
  listBox.className = "cardList";
  root.appendChild(listBox);

  const paint = () => {
    const list = filterCards(cards, filters);
    listBox.innerHTML = "";
    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "paneHint";
      empty.textContent = cards.length ? "没有符合条件的题卡" : "还没有题卡，点右上角「新建题卡」";
      listBox.appendChild(empty);
      return;
    }
    const count = document.createElement("p");
    count.className = "listCount";
    count.textContent = `共 ${list.length} 题`;
    listBox.appendChild(count);

    for (const card of list) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "cardRow";
      row.dataset.cardId = card.id;
      const secNames = (card.sectionIds || [])
        .map((id) => sections.find((s) => s.id === id))
        .filter(Boolean)
        .map((s) => s.title);
      row.innerHTML = `
        <span class="typeBadge">${CARD_TYPES[card.type] || card.type}</span>
        <span class="cardStem">${escapeHtml(card.stem || "（未填题干）")}</span>
        <span class="cardMeta">${secNames.length ? "§ " + escapeHtml(secNames.join(" / ")) : "未挂段落"}</span>`;
      row.addEventListener("click", () => {
        view = "edit";
        editingId = card.id;
        renderCardManage(root);
      });
      listBox.appendChild(row);
    }
  };

  search.addEventListener("input", () => {
    filters.keyword = search.value;
    paint();
  });
  typeSel.addEventListener("change", () => {
    filters.type = typeSel.value;
    paint();
  });
  sectionSel.addEventListener("change", () => {
    filters.sectionId = sectionSel.value;
    paint();
  });

  paint();
}

// ---------- 编辑 ----------
function renderEditor(root, card, sections) {
  const isExisting = !!editingId;
  renderCardForm(root, card, {
    sections,
    onSave: async (draft) => {
      await saveCard(draft);
      view = "list";
      editingId = null;
      await renderCardManage(root);
    },
    onCancel: () => {
      view = "list";
      editingId = null;
      renderCardManage(root);
    },
    onDelete: isExisting
      ? async (draft) => {
          const ok = await confirmAction("删除题卡", "删除后不可恢复；只属于这道题的插图也会一起删掉。确定？", "删除");
          if (!ok) return;
          await deleteCard(draft.id);
          view = "list";
          editingId = null;
          await renderCardManage(root);
        }
      : null,
  });
}

function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

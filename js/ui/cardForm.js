// js/ui/cardForm.js —— 题卡编辑表单
// 题型决定后半部分：单选/多选有选项与答案标记，简答只有参考答案文本。
// 背面是 md 源码 + 预览；支持输入 `[[` 插入段落引用、粘贴或选文件插图片。

import { CARD_TYPES, emptyOption, parseImageIds } from "../data/cards.js";
import { saveImageBlob, getImageUrls } from "../data/images.js";
import { renderMarkdown } from "./md.js";
import { openSectionPicker } from "./sectionPicker.js";
import { confirmAction } from "./dialog.js";
import { pairBold } from "./mdInput.js";

export function renderCardForm(container, card, { sections, onSave, onCancel, onDelete }) {
  const draft = JSON.parse(JSON.stringify(card)); // 本地草稿，保存前不动库
  const sectionMap = new Map(sections.map((s) => [s.id, s]));
  let pickerOpen = false; // 防止连点 [[ 叠出两个浮层

  container.innerHTML = "";
  const form = document.createElement("div");
  form.className = "cardForm";

  // ---------- 顶栏：题型切换 ----------
  const bar = document.createElement("div");
  bar.className = "editBar";
  const title = document.createElement("h2");
  title.className = "paneTitle";
  title.textContent = card.stem ? "编辑题卡" : "新建题卡";

  const typeSel = document.createElement("select");
  typeSel.className = "typeSel";
  for (const [value, label] of Object.entries(CARD_TYPES)) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    typeSel.appendChild(opt);
  }
  typeSel.value = draft.type;
  typeSel.addEventListener("change", () => {
    // 切题型时把答案收敛到当前题型该有的形态
    draft.type = typeSel.value;
    if (draft.type === "short") {
      draft.options = [];
      draft.answer = typeof draft.answer === "string" ? draft.answer : "";
    } else {
      draft.options = draft.options.length ? draft.options : [emptyOption(), emptyOption()];
      draft.answer = draft.type === "multiple" ? [] : "";
    }
    build();
  });
  bar.append(title, typeSel);
  form.appendChild(bar);

  // ---------- 题干 ----------
  form.appendChild(label("题干"));
  const stemArea = document.createElement("textarea");
  stemArea.className = "stemArea";
  stemArea.value = draft.stem;
  stemArea.placeholder = "题目本身（纯文本）";
  stemArea.addEventListener("input", () => {
    draft.stem = stemArea.value;
  });
  form.appendChild(stemArea);

  // ---------- 选项 / 简答答案 ----------
  const answerBox = document.createElement("div");
  answerBox.className = "answerBox";
  form.appendChild(answerBox);

  // ---------- 背面 md ----------
  form.appendChild(label("背面（md）· 输入 [[ 可插段落引用"));
  const backArea = document.createElement("textarea");
  backArea.className = "editSource";
  backArea.value = draft.back;
  backArea.placeholder = "答案 / 解析，支持 md；[[ 引用段落，可粘贴图片";
  form.appendChild(backArea);

  // 背面工具：插图 / 引用
  const backTools = document.createElement("div");
  backTools.className = "backTools";
  const imgBtn = document.createElement("button");
  imgBtn.type = "button";
  imgBtn.textContent = "插入图片";
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.className = "isHidden";
  imgBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    if (file) await addImage(file);
    fileInput.value = ""; // 允许再选同一张
  });
  const refBtn = document.createElement("button");
  refBtn.type = "button";
  refBtn.textContent = "引用段落";
  refBtn.addEventListener("click", () => openRefPicker(backArea.selectionStart));
  backTools.append(imgBtn, refBtn, fileInput);
  form.appendChild(backTools);

  form.appendChild(label("预览"));
  const preview = document.createElement("div");
  preview.className = "editPreview";
  form.appendChild(preview);

  // ---------- 底部按钮 ----------
  const footer = document.createElement("div");
  footer.className = "editBar";
  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "isPrimary";
  saveBtn.textContent = "保存";
  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    try {
      await onSave(draft);
    } finally {
      saveBtn.disabled = false;
    }
  });
  const backBtn = document.createElement("button");
  backBtn.type = "button";
  backBtn.textContent = "返回列表";
  backBtn.addEventListener("click", async () => {
    // 有改动就问一句，别把刚写的题干丢了
    if (JSON.stringify(draft) !== JSON.stringify(card)) {
      const ok = await confirmAction("有未保存的修改", "返回列表会丢掉这些改动，继续？", "继续");
      if (!ok) return;
    }
    onCancel();
  });
  footer.appendChild(saveBtn);
  if (onDelete) {
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.textContent = "删除题卡";
    delBtn.addEventListener("click", () => onDelete(draft));
    footer.appendChild(delBtn);
  }
  footer.appendChild(backBtn);
  form.appendChild(footer);

  container.appendChild(form);

  // ---------- 背面事件 ----------
  backArea.addEventListener("input", () => {
    // 敲出 ** 时补一个收尾，光标停在中间（仍是源码编辑，不换富文本）
    const paired = pairBold(backArea.value, backArea.selectionStart);
    if (paired.paired) {
      backArea.value = paired.value;
      backArea.selectionStart = backArea.selectionEnd = paired.caret;
    }
    draft.back = backArea.value;
    refreshPreview();
    // 刚敲出 [[ 就弹选择框
    const pos = backArea.selectionStart;
    if (backArea.value.slice(0, pos).endsWith("[[")) openRefPicker(pos);
  });

  // 粘贴图片：拦下剪贴板里的图片文件
  backArea.addEventListener("paste", (e) => {
    const files = [...((e.clipboardData && e.clipboardData.files) || [])].filter((f) =>
      f.type.startsWith("image/")
    );
    if (!files.length) return;
    e.preventDefault();
    addImage(files[0]);
  });

  // ---------- 内部函数 ----------
  function label(text) {
    const p = document.createElement("p");
    p.className = "editLabel";
    p.textContent = text;
    return p;
  }

  // 重建题型相关区域（切题型后调用）
  function build() {
    answerBox.innerHTML = "";
    if (draft.type === "short") {
      answerBox.appendChild(label("参考答案（简答自己判对错）"));
      const area = document.createElement("textarea");
      area.className = "stemArea";
      area.value = draft.answer || "";
      area.placeholder = "参考答案文本";
      area.addEventListener("input", () => {
        draft.answer = area.value;
      });
      answerBox.appendChild(area);
      return;
    }

    answerBox.appendChild(
      label(draft.type === "multiple" ? "选项（勾选全部正确答案）" : "选项（点圆点标记正确答案）")
    );
    draft.options.forEach((opt, index) => {
      const row = document.createElement("div");
      row.className = "optionRow";

      // 标记控件：单选圆点 / 多选方框
      const mark = document.createElement("input");
      mark.type = draft.type === "multiple" ? "checkbox" : "radio";
      mark.name = `answer_${draft.id}`;
      mark.checked =
        draft.type === "multiple" ? (draft.answer || []).includes(opt.id) : draft.answer === opt.id;
      mark.addEventListener("change", () => {
        if (draft.type === "multiple") {
          const set = new Set(draft.answer || []);
          if (mark.checked) set.add(opt.id);
          else set.delete(opt.id);
          draft.answer = [...set];
        } else {
          draft.answer = opt.id;
        }
      });

      const text = document.createElement("input");
      text.type = "text";
      text.className = "optionText";
      text.value = opt.text;
      text.placeholder = `选项 ${index + 1}`;
      text.addEventListener("input", () => {
        opt.text = text.value;
      });
      // 回车：跳到下一个选项；已经是最后一个就新增一项并接着写
      text.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        if (index + 1 < draft.options.length) {
          const nextInput = answerBox.querySelectorAll(".optionText")[index + 1];
          if (nextInput) nextInput.focus();
        } else {
          draft.options.push(emptyOption());
          build();
          const inputs = answerBox.querySelectorAll(".optionText");
          if (inputs.length) inputs[inputs.length - 1].focus();
        }
      });

      const del = document.createElement("button");
      del.type = "button";
      del.className = "optionDel";
      del.textContent = "×";
      del.title = "删除这个选项";
      del.addEventListener("click", () => {
        draft.options = draft.options.filter((o) => o.id !== opt.id);
        // 被删选项如果正好是答案，顺手把答案也清掉
        if (draft.type === "single" && draft.answer === opt.id) draft.answer = "";
        if (draft.type === "multiple") draft.answer = (draft.answer || []).filter((id) => id !== opt.id);
        build();
      });

      row.append(mark, text, del);
      answerBox.appendChild(row);
    });

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "optionAdd";
    addBtn.textContent = "+ 添加选项";
    addBtn.addEventListener("click", () => {
      draft.options.push(emptyOption());
      build();
    });
    answerBox.appendChild(addBtn);
  }

  // 预览：段落标题以库里当前标题为准，图片取 Blob URL
  async function refreshPreview() {
    const urls = await getImageUrls(parseImageIds(draft.back));
    preview.innerHTML = renderMarkdown(draft.back, {
      imageUrl: (id) => urls.get(id) || "",
      sectionTitle: (id) => (sectionMap.get(id) ? sectionMap.get(id).title : null),
    });
  }

  // 在光标处插一段文本（图片占位用）
  function insertAtCursor(text) {
    const pos = backArea.selectionStart;
    backArea.value = backArea.value.slice(0, pos) + text + backArea.value.slice(pos);
    backArea.selectionStart = backArea.selectionEnd = pos + text.length;
    draft.back = backArea.value;
    backArea.focus();
  }

  // 存图 + 插占位
  async function addImage(file) {
    const id = await saveImageBlob(file);
    insertAtCursor(`\n![图](img:${id})\n`);
    await refreshPreview();
  }

  // 打开段落选择框，选中后把刚敲的 [[ 换成 [[id|标题]]
  async function openRefPicker(pos) {
    if (pickerOpen) return;
    pickerOpen = true;
    try {
      const picked = await openSectionPicker(backArea, sections);
      if (!picked) return;
      const before = backArea.value.slice(0, Math.max(pos - 2, 0));
      const after = backArea.value.slice(pos);
      const token = `[[${picked.id}|${picked.title}]]`;
      backArea.value = before + token + after;
      backArea.selectionStart = backArea.selectionEnd = before.length + token.length;
      draft.back = backArea.value;
      backArea.focus();
      await refreshPreview();
    } finally {
      pickerOpen = false;
    }
  }

  build();
  refreshPreview();
}

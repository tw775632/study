// js/ui/mdInput.js —— md 输入的两个纯函数式小工具（方便自测，不碰 DOM）
// 1) pairBold：刚敲出 ** 时补成 **** 并把光标停中间
// 2) optionLetter：选项序号转 A / B / C / D

// 光标前刚敲出 ** 且后面不是 * 时，补一个 ** 收尾；光标留在两对 ** 之间
// 返回 { value, caret, paired }，paired 表示这次是否补了
export function pairBold(value, caret) {
  const before = value.slice(0, caret);
  const after = value.slice(caret);
  const justTyped = before.endsWith("**") && !before.endsWith("***"); // 已有收尾的 *** 不重复补
  if (!justTyped || after.startsWith("*")) return { value, caret, paired: false };
  // 收尾插在光标处，光标不动，正好落在「**」与「**」中间
  return { value: `${before}**${after}`, caret, paired: true };
}

// 选项序号：0 -> A，1 -> B …… 超过 26 个就退回数字
export function optionLetter(index) {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

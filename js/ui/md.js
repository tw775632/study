// js/ui/md.js —— 极简 md 渲染
// 只够预览与阅读用：标题、段落、无序列表、粗体 / 斜体 / 行内代码，外加两种本项目占位：
//   ![图](img:<图片 id>)   → 预览里显示图片
//   [[<段落 id>|<标题>]]    → 预览里显示段落当前标题（标题跟库走，段删了标灰）

// 先转义，避免把文档里的尖括号当标签
function escapeHtml(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// 行内语法：**粗**、*斜*、`代码`
function inline(s) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

// 带占位符的行内渲染：遇到图片 / 段落引用就交给 resolvers
const TOKEN_RE = /!\[[^\]]*\]\(img:([^)\s]+)\)|\[\[([^|\]]+)\|([^\]]*)\]\]/g;

function inlineWithTokens(s, resolvers) {
  const parts = [];
  let last = 0;
  for (const m of s.matchAll(TOKEN_RE)) {
    parts.push(inline(s.slice(last, m.index)));
    if (m[1]) {
      // 图片：拿得到 URL 就显示，拿不到给个占位说明
      const url = resolvers.imageUrl ? resolvers.imageUrl(m[1]) : "";
      parts.push(
        url
          ? `<img class="mdImg" src="${escapeHtml(url)}" alt="插图">`
          : `<span class="mdMissing">[图片缺失]</span>`
      );
    } else {
      // 段落引用：标题以库里当前标题为准，段落没了就标灰并保留原文
      const current = resolvers.sectionTitle ? resolvers.sectionTitle(m[2]) : null;
      parts.push(
        current
          ? `<span class="mdRef">${escapeHtml(current)}</span>`
          : `<span class="mdRef isGone" title="段落已删除">${escapeHtml(m[3] || "已删除的段落")}</span>`
      );
    }
    last = m.index + m[0].length;
  }
  parts.push(inline(s.slice(last)));
  return parts.join("");
}

// 把 md 文本转成 HTML 字符串；resolvers 可选（图片 URL / 段落标题）
export function renderMarkdown(text, resolvers = {}) {
  const lines = String(text ?? "").split(/\r?\n/);
  const out = [];
  let para = []; // 正在攒的段落行
  let list = []; // 正在攒的列表项

  const flushPara = () => {
    if (!para.length) return;
    out.push(`<p>${para.map((l) => inlineWithTokens(l, resolvers)).join("<br>")}</p>`);
    para = [];
  };
  const flushList = () => {
    if (!list.length) return;
    out.push(`<ul>${list.map((li) => `<li>${inlineWithTokens(li, resolvers)}</li>`).join("")}</ul>`);
    list = [];
  };
  const flushAll = () => {
    flushPara();
    flushList();
  };

  for (const line of lines) {
    const heading = line.match(/^(#{2,3})\s+(.+?)\s*$/);
    const item = line.match(/^\s*[-*]\s+(.+)$/);
    if (heading) {
      flushAll();
      const level = heading[1].length; // 2 或 3
      out.push(`<h${level}>${inlineWithTokens(heading[2], resolvers)}</h${level}>`);
    } else if (item) {
      flushPara();
      list.push(item[1]);
    } else if (!line.trim()) {
      flushAll(); // 空行断开段落与列表
    } else {
      flushList();
      para.push(line);
    }
  }
  flushAll();
  return out.join("");
}

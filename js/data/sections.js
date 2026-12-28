// js/data/sections.js —— md 解析与段落 id 合并
// 规则见 docs/md约定.md：`##` 与 `###` 都算独立段落，`###` 归到它前面最近的 `##` 下。

const HEADING = /^(#{2,3})\s+(.+?)\s*$/; // 只认 ## 与 ###；# 一级标题与正文里的 #### 不当段落

// 把 md 源码切成段落（不含 id，纯解析）
export function parseMd(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const parsed = [];
  let current = null; // 正在收集正文的段落

  for (const line of lines) {
    const m = line.match(HEADING);
    if (m) {
      // 遇到标题就开新段；### 的父段关系留到 buildSections 里按顺序补
      current = { level: m[1].length, title: m[2].trim(), lines: [] };
      parsed.push(current);
    } else if (current) {
      current.lines.push(line);
    }
    // 第一个标题之前的文字（前言）本轮不参与段落，原样留在 md 源里
  }

  return parsed.map((p, index) => ({
    level: p.level,
    title: p.title,
    content: trimBlank(p.lines.join("\n")),
    order: index,
  }));
}

// 去掉段首多余空行与段尾空白，保留段内换行
function trimBlank(s) {
  return s.replace(/^[\s]*\n/, "").replace(/\s+$/, "");
}

// 把解析结果与库里的旧段落配对，尽量沿用旧 id；返回新段落列表与被删掉的旧段落
export function buildSections(parsed, existing, topicId) {
  const old = [...existing].sort((a, b) => a.order - b.order);
  const poolByLevel = { 2: old.filter((s) => s.level === 2), 3: old.filter((s) => s.level === 3) };
  const used = new Set(); // 已被认领的旧段落 id
  const matched = new Array(parsed.length).fill(null);

  // 第一轮：标题完全相同的先认领。
  // 先做这一轮，中间插入新段时才不会让新段抢走后面同层旧段的 id。
  parsed.forEach((p, index) => {
    const hit = (poolByLevel[p.level] || []).find((s) => !used.has(s.id) && s.title === p.title);
    if (hit) {
      matched[index] = hit;
      used.add(hit.id);
    }
  });

  // 第二轮：剩下的按「同层第几个」认领 —— 单纯改标题时靠这一条保住 id。
  const ordinal = { 2: 0, 3: 0 };
  parsed.forEach((p, index) => {
    const pos = ordinal[p.level]++; // 当前段在同层里排第几个
    if (matched[index]) return;
    const atPos = (poolByLevel[p.level] || [])[pos];
    if (atPos && !used.has(atPos.id)) {
      matched[index] = atPos;
      used.add(atPos.id);
    }
  });

  const sections = parsed.map((p, index) => {
    const hit = matched[index];
    return {
      id: hit ? hit.id : `sec_${crypto.randomUUID()}`,
      topicId,
      level: p.level,
      title: p.title,
      content: p.content,
      order: p.order,
      parentId: null, // 下面统一补
    };
  });

  // ### 挂到它前面最近的 ## 上；父段折叠时按这个关系收起子段
  let lastLevel2 = null;
  for (const s of sections) {
    if (s.level === 2) lastLevel2 = s;
    if (s.level === 3) s.parentId = lastLevel2 ? lastLevel2.id : null;
  }

  const removed = old.filter((s) => !used.has(s.id));
  return { sections, removed };
}

// js/data/backup.js —— 数据导入导出（自家 JSON，只认本项目格式）
// 导出：五个仓库全量 + 图片带 mime / 大小 / base64。
// 导入：默认「合并去重、同 id 覆盖」，文件里没有的本地数据一律保留。

import { getAll, get, put, STORES } from "../storage.js";

export const BACKUP_APP = "study-backup"; // 文件标识，用来挡住别的 JSON
export const BACKUP_VERSION = 1; // 备份格式版本（与 DB 版本无关）
const KEYS = ["questions", "topics", "sections", "reviews", "images"]; // 五个仓库

// ArrayBuffer -> base64（分块，避免大图一次性把参数撑爆）
function bufToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

// base64 -> Blob（图片要还原成 Blob 才能继续当图片用）
function base64ToBlob(data, mime) {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime || "application/octet-stream" });
}

// 导出：返回整个备份对象（调用方负责下载）
export async function exportAll(now = Date.now()) {
  const data = {};
  for (const key of KEYS) data[key] = await getAll(STORES[key]);

  // 图片另做一份：只留可序列化的字段，Blob 转 base64
  const images = [];
  for (const rec of data.images) {
    const blob = rec.blob;
    images.push({
      id: rec.id,
      mime: rec.mime || (blob && blob.type) || "application/octet-stream",
      size: rec.size ?? (blob ? blob.size : 0),
      createdAt: rec.createdAt || now,
      data: blob ? bufToBase64(await blob.arrayBuffer()) : "",
    });
  }

  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now,
    counts: Object.fromEntries(KEYS.map((k) => [k, data[k].length])),
    questions: data.questions,
    topics: data.topics,
    sections: data.sections,
    reviews: data.reviews,
    images,
  };
}

// 导出文件名：带日期时间，方便多个版本并存
export function backupFileName(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `study-backup-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.json`;
}

// 读文件文本 -> 对象；空文件 / 非 JSON 都给能看懂的话
export function parseBackup(text) {
  const raw = String(text ?? "").trim();
  if (!raw) throw new Error("文件是空的，没有可导入的内容");
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error("不是合法的 JSON（可能是别的文件，或文件已损坏）");
  }
}

// 算一份导入计划（不写库）：新增 / 覆盖 / 跳过各多少
export async function planImport(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("文件内容不是本项目的备份对象");
  }
  if (raw.app !== BACKUP_APP) {
    throw new Error("这不是本项目的备份文件（缺少 app 标识）");
  }

  const plan = { added: 0, overwritten: 0, skipped: 0, records: {}, byStore: {} };

  for (const key of KEYS) {
    const list = raw[key];
    // 缺仓库当没有：老备份 / 手工删过字段也能导
    if (list === undefined || list === null) {
      plan.records[key] = [];
      plan.byStore[key] = { added: 0, overwritten: 0, skipped: 0 };
      continue;
    }
    if (!Array.isArray(list)) throw new Error(`字段 ${key} 应该是数组`);

    const valid = [];
    let skippedHere = 0;
    for (const item of list) {
      const okShape = item && typeof item === "object" && typeof item.id === "string" && item.id;
      // 图片还必须有 base64 数据，否则没法还原
      const okImage = key !== "images" || (typeof item.data === "string" && item.data);
      if (!okShape || !okImage) {
        plan.skipped += 1;
        skippedHere += 1;
        continue;
      }
      valid.push(item);
    }

    // 同 id 已存在算覆盖，否则算新增（按仓库分别统计，方便定位）
    let addedHere = 0;
    let overwrittenHere = 0;
    for (const item of valid) {
      const exists = await get(STORES[key], item.id);
      if (exists) {
        plan.overwritten += 1;
        overwrittenHere += 1;
      } else {
        plan.added += 1;
        addedHere += 1;
      }
    }
    plan.records[key] = valid;
    plan.byStore[key] = { added: addedHere, overwritten: overwrittenHere, skipped: skippedHere };
  }

  return plan;
}

// 执行导入：同 id 直接覆盖，本地独有的记录不动
export async function applyImport(plan) {
  for (const key of ["questions", "topics", "sections", "reviews"]) {
    for (const rec of plan.records[key] || []) await put(STORES[key], rec);
  }
  for (const img of plan.records.images || []) {
    const blob = base64ToBlob(img.data, img.mime);
    await put(STORES.images, {
      id: img.id,
      blob,
      mime: img.mime || blob.type,
      size: blob.size,
      createdAt: img.createdAt || Date.now(),
    });
  }
  return { added: plan.added, overwritten: plan.overwritten, skipped: plan.skipped };
}

// 给确认框用的一句话
export function planSummary(plan) {
  return `将新增 ${plan.added} 条、覆盖 ${plan.overwritten} 条、跳过 ${plan.skipped} 条。本地独有的数据会保留。`;
}

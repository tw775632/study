// js/data/images.js —— 插图存取（Blob 存 images 仓，预览时用 objectURL）
// 图片 id 由这里生成；正文里只放 img:<id> 占位，不存 base64。

import { STORES, put, get, remove } from "../storage.js";

const urlCache = new Map(); // id -> objectURL，避免同一张图反复建 URL

// 存一张图，返回 id
export async function saveImageBlob(blob) {
  const id = `img_${crypto.randomUUID()}`;
  await put(STORES.images, {
    id,
    blob,
    mime: blob.type || "image/png",
    size: blob.size,
    createdAt: Date.now(),
  });
  return id;
}

// 按 id 批量取预览 URL（同步返回 Map，缺的读库补上）
export async function getImageUrls(ids) {
  for (const id of ids) {
    if (urlCache.has(id)) continue;
    const rec = await get(STORES.images, id);
    if (rec && rec.blob) urlCache.set(id, URL.createObjectURL(rec.blob));
  }
  return urlCache;
}

// 删一张图（同时回收预览 URL）
export async function deleteImage(id) {
  const url = urlCache.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    urlCache.delete(id);
  }
  await remove(STORES.images, id);
}

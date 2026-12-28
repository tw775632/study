// js/storage.js —— IndexedDB 底座
// 只做「开库 + 按仓库读写」，不放任何业务规则（选题、排程、评分都不在这里）。
// 仓库划分与索引见 docs/数据模型.md 第五节。

const DB_NAME = "study_db"; // 库名
const DB_VERSION = 2; // v2：topics 补 parentId、sections 补 topicId 两个索引

// 五个仓库的对外常量，避免调用方到处写裸字符串
export const STORES = Object.freeze({
  questions: "questions", // 题卡
  topics: "topics", // 知识点文档
  sections: "sections", // 段落（一个标题一条，固定 id）
  reviews: "reviews", // 复习状态
  images: "images", // 插图本体（Blob）
});

// 建库清单：仓库名 + 索引。缺仓库或缺索引时按 db.version + 1 重开补建。
const SCHEMA = [
  {
    name: STORES.questions,
    indexes: [
      // 一题可挂多段：multiEntry 让数组里的每个段落 id 都单独进索引
      { name: "sectionIds", keyPath: "sectionIds", multiEntry: true },
      // 大混池按到期时间取题
      { name: "dueAt", keyPath: "dueAt" },
    ],
  },
  // 知识点节点：文件夹与文档同仓，靠 parentId 组树
  { name: STORES.topics, indexes: [{ name: "parentId", keyPath: "parentId" }] },
  // 段落：按文档取整篇用 topicId 索引
  { name: STORES.sections, indexes: [{ name: "topicId", keyPath: "topicId" }] },
  {
    name: STORES.reviews,
    indexes: [{ name: "dueAt", keyPath: "dueAt" }],
  },
  { name: STORES.images, indexes: [] },
];

let dbPromise = null; // 连接只开一次，后续调用复用

// 打开库（幂等）。首次调用才真正 open，失败会把连接缓存清掉，下次可重试。
export function openDB() {
  if (!dbPromise) {
    dbPromise = openWithRepair().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

// 先按当前版本开；开完自检仓库与索引，缺了（旧库 / 被手删过）就升版重开一次
async function openWithRepair() {
  let db = await openRaw(DB_VERSION);
  if (!schemaComplete(db)) {
    const nextVersion = db.version + 1;
    db.close();
    db = await openRaw(nextVersion);
  }
  return db;
}

// 真正调 indexedDB.open 的那一层
function openRaw(version) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, version);
    req.onupgradeneeded = () => createSchema(req.result, req.transaction);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    // 多标签页同时开库时会被挡住，明确报出来，别让页面默默卡住
    req.onblocked = () => reject(new Error("数据库被其它标签页占用，请关掉其它页面后刷新"));
  });
}

// 建 / 补仓库与索引：已存在的跳过，避免重复创建抛错
function createSchema(db, tx) {
  for (const def of SCHEMA) {
    const store = db.objectStoreNames.contains(def.name)
      ? tx.objectStore(def.name) // 仓库已存在，补它缺的索引
      : db.createObjectStore(def.name, { keyPath: "id" }); // 新建仓库，主键统一 id
    for (const idx of def.indexes) {
      if (!store.indexNames.contains(idx.name)) {
        store.createIndex(idx.name, idx.keyPath, { multiEntry: !!idx.multiEntry });
      }
    }
  }
}

// 仓库与索引是否齐全
function schemaComplete(db) {
  return SCHEMA.every((def) => {
    if (!db.objectStoreNames.contains(def.name)) return false;
    const store = db.transaction(def.name, "readonly").objectStore(def.name);
    return def.indexes.every((idx) => store.indexNames.contains(idx.name));
  });
}

// 统一的读写壳：开事务 → 发请求 → 事务完成时把请求结果交回去
async function run(storeName, mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let request;
    try {
      request = action(tx.objectStore(storeName));
    } catch (err) {
      reject(err); // 仓库名写错等同步错误，直接抛出
      return;
    }
    tx.oncomplete = () => resolve(request ? request.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// 增 / 改：有同 id 记录就覆盖
export function put(storeName, record) {
  return run(storeName, "readwrite", (store) => store.put(record));
}

// 按 id 取一条
export function get(storeName, id) {
  return run(storeName, "readonly", (store) => store.get(id));
}

// 取整仓
export function getAll(storeName) {
  return run(storeName, "readonly", (store) => store.getAll());
}

// 按 id 删一条
export function remove(storeName, id) {
  return run(storeName, "readwrite", (store) => store.delete(id));
}

// 按索引取值：如 sectionIds 反查题、dueAt 取到期
export function getByIndex(storeName, indexName, value) {
  return run(storeName, "readonly", (store) => store.index(indexName).getAll(value));
}

// 条数：给自检和页面状态栏用
export function count(storeName) {
  return run(storeName, "readonly", (store) => store.count());
}

// 手动关库（自检收尾用）
export async function closeDB() {
  if (!dbPromise) return;
  const db = await dbPromise;
  db.close();
  dbPromise = null;
}

// js/ui/format.js —— 倒计时文本
// 规则：不写「天」，精确到秒；超过 24 小时就按小时数显示（如 26 时 03 分 09 秒）。

// 不足两位补零
function pad2(n) {
  return String(n).padStart(2, "0");
}

// 毫秒 -> 「X 时 XX 分 XX 秒」；负数按 0 处理
export function formatCountdown(ms) {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const hours = Math.floor(total / 3600); // 超过 24 也不换算成天
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${hours} 时 ${pad2(minutes)} 分 ${pad2(seconds)} 秒`;
}

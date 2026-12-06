// 这个访客是从哪来的 —— 客户端四条预订流程共用
//
// ⚠️ 2026-12-06。改之前：搬家页自己写了一份 URL 映射，
//    IKEA 页和寄存页【硬编码「官网自助预约」】——
//    客人从小红书点链接进寄存页，归因当场就丢了。
import { sourceFromUrl } from '../data/channels'

const KEY = 'entry_source'

/**
 * URL 上的 ?source= 优先；没有就读 sessionStorage
 * （客人先到首页带 source，再点「立即预约」跳过来的场景）。
 * 都没有 ＝ 直接访问官网。
 */
export function entrySource() {
  let raw = null
  try {
    raw = new URLSearchParams(window.location.search).get('source')
    if (raw) sessionStorage.setItem(KEY, raw)
    else raw = sessionStorage.getItem(KEY)
  } catch { /* 无痕模式下 sessionStorage 会抛 */ }
  return raw ? sourceFromUrl(raw) : '官网自助预约'
}

/** 原始参数值，埋点用 —— 统计要知道是 xiaohongshu 还是 xiaohongshu_landing */
export function entrySourceRaw() {
  try {
    return new URLSearchParams(window.location.search).get('source')
      || sessionStorage.getItem(KEY) || null
  } catch { return null }
}

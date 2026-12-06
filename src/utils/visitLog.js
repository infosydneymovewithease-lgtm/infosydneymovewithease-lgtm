// 官网访问记录 —— 老板 2026-12-06：「这个接流量统计可不可以在后台量化自动」
//
// ⚠️ 为什么自己记不用 Google Analytics：
//    GA 接不到我们的订单表，只能告诉你「来了 50 个人」。
//    自己记才能算「来了 50 个，成交 1 个」——
//    官网最近 224 单里只有 3 单，现在没法判断是【没人来】还是【来了转化不了】。
//
// ⚠️ 四条硬规矩：
//    ① 数人不数刷新 —— 同一个人当天同一页只记一次（localStorage 打标）
//    ② 不碰个人信息 —— 不记 IP、不记设备指纹，只有「日期/页面/来源」
//    ③ 出任何问题都静默 —— 统计挂了绝不能挡着客人下单
//    ④ 不记员工自己 —— 老板和客服天天开官网，会把数字冲烂
import { supabase } from '../lib/supabase'
import { entrySourceRaw } from './entrySource'
import { sourceFromUrl } from '../data/channels'

const KEY = 'qx_visit_log'

// ④ 内部人不计。登录过的（localStorage 有 user）一律跳过
function 是自己人() {
  try { return !!localStorage.getItem('user') } catch { return false }
}

// 爬虫不计。抓不全，但 Googlebot/headless 这类最常见的能挡掉
function 是机器人() {
  try {
    if (navigator.webdriver) return true
    return /bot|crawler|spider|crawling|headless|lighthouse|pagespeed/i.test(navigator.userAgent)
  } catch { return false }
}

const 悉尼今天 = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' })

/** 今天这一页记过没有 */
function 记过了(path) {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}')
    return s.date === 悉尼今天() && (s.paths || []).includes(path)
  } catch { return false }
}

function 打标(path) {
  try {
    const today = 悉尼今天()
    const s = JSON.parse(localStorage.getItem(KEY) || '{}')
    const paths = s.date === today ? [...new Set([...(s.paths || []), path])] : [path]
    localStorage.setItem(KEY, JSON.stringify({ date: today, paths }))
  } catch { /* 无痕模式，那就每次都记，无所谓 */ }
}

/**
 * 记一次访问。
 * ⚠️ 不 await、不抛错 —— 调用方不需要知道结果，也不该为它等。
 */
export function logVisit(path) {
  try {
    if (!path || 是自己人() || 是机器人() || 记过了(path)) return
    打标(path)   // 先打标：就算请求失败也不重试，宁可少记不要重复记
    const raw = entrySourceRaw()
    const source = raw ? sourceFromUrl(raw) : '直接访问'
    supabase.rpc('bump_site_visit', { p_path: path, p_source: source })
      .then(({ error }) => { if (error) console.debug('[访问统计] 没记上：', error.message) })
  } catch { /* 统计的事，出什么都不能影响客人 */ }
}

// 悉尼天气 —— 师傅端出车前看一眼
//
// 老板 2026-12-05：「让喜喜每天抓取的天气信息加到师傅端」
//
// ⚠️ 为什么【不】走喜喜：
//    喜喜跑在老板自己的 Mac 上。走她中转的话，Mac 一关机师傅就没天气看 ——
//    而师傅最需要看天气的时候（周末、清早），那台电脑多半是关着的。
//    Open-Meteo 的响应头是 access-control-allow-origin: *，
//    浏览器可以直接调，不要 key、不要后端、不要数据库。所以师傅端自己取。
//    （界面上仍然写「喜喜提醒」—— 口径一致，只是数据不绕路。）
//
// ⚠️ 判断线必须和喜喜早报（xixi/brain/web.js 的 早报附加）【完全一样】。
//    老板早上在手机上看到「明天下雨」，师傅在自己端上也得看到同一句，
//    两边说法打架比没有更糟。改这里记得同步改那边。
// ⚠️ current 是【实况】，不是预报 —— 老板 12-05 问「这个天气是时时的吗」。
//    实测数据戳比悉尼当前时间晚 12 分钟，按 15 分钟一档更新。
//    所以缓存只敢放 15 分钟，再久就对不上"现在"这两个字了。
const URL = 'https://api.open-meteo.com/v1/forecast'
  + '?latitude=-33.87&longitude=151.21'
  + '&current=temperature_2m,precipitation,weather_code,wind_speed_10m'
  + '&daily=weather_code,precipitation_probability_max,temperature_2m_max,temperature_2m_min,wind_speed_10m_max'
  + '&timezone=Australia/Sydney&forecast_days=3'

const KEY = 'qx_weather_v2'   // v1 的缓存结构没有实况，换个 key 让它自然失效
const 缓存秒 = 15 * 60

// WMO 天气码 → 人话
const 码 = { 0:'晴', 1:'大部晴', 2:'多云', 3:'阴', 45:'雾', 48:'霜雾',
  51:'小毛毛雨', 53:'毛毛雨', 55:'大毛毛雨', 56:'冻毛毛雨', 57:'冻毛毛雨',
  61:'小雨', 63:'中雨', 65:'大雨', 66:'冻雨', 67:'冻雨',
  71:'小雪', 73:'雪', 75:'大雪', 77:'雪粒',
  80:'阵雨', 81:'强阵雨', 82:'暴雨', 85:'阵雪', 86:'强阵雪',
  95:'雷雨', 96:'雷雨伴冰雹', 99:'强雷雨伴冰雹' }

/** 这一天要不要提醒师傅，提醒什么 */
export function 天气提醒({ rain, high, wind }) {
  const out = []
  if (rain >= 60) out.push({ level: 'warn', text: '很可能下雨：地滑、纸箱会湿，备防雨布，提前跟客人打招呼' })
  else if (rain >= 35) out.push({ level: 'note', text: '可能有雨，车上备块防雨布' })
  if (high >= 35) out.push({ level: 'warn', text: '高温：中暑风险，多备水，尽量避开午后' })
  else if (high >= 30) out.push({ level: 'note', text: '偏热，记得补水' })
  if (wind >= 45) out.push({ level: 'warn', text: '大风：高层搬运和绑车要小心' })
  return out
}

/**
 * 取实况 + 未来 3 天。返回 { now, days }
 * ⚠️ 拿不到就返回 null —— 调用方整块不显示。
 *    天气是锦上添花，绝不能挡着师傅看订单。
 */
export async function fetchWeather() {
  try {
    const hit = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (hit && Date.now() - hit.at < 缓存秒 * 1000) return hit.data
  } catch { /* 缓存坏了就当没有 */ }

  try {
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), 8000)
    const r = await fetch(URL, { signal: ac.signal })
    clearTimeout(timer)
    if (!r.ok) return null
    const json = await r.json()
    const d = json?.daily
    if (!d?.time?.length) return null
    const c = json?.current

    const days = d.time.map((date, i) => {
      const rain = Number(d.precipitation_probability_max[i]) || 0
      const high = Math.round(Number(d.temperature_2m_max[i]))
      const low  = Math.round(Number(d.temperature_2m_min[i]))
      const wind = Math.round(Number(d.wind_speed_10m_max[i]))
      return { date, rain, high, low, wind,
        label: ['今天', '明天', '后天'][i] || date,
        sky: 码[d.weather_code[i]] || '',
        tips: 天气提醒({ rain, high, wind }) }
    })
    const now = c ? {
      temp: Math.round(Number(c.temperature_2m)),
      rainNow: Number(c.precipitation) > 0,
      sky: 码[c.weather_code] || '',
      wind: Math.round(Number(c.wind_speed_10m)),
      at: String(c.time || '').slice(11, 16),   // 「19:45」—— 让师傅知道这是几点的数
    } : null

    const data = { now, days }
    try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data })) } catch { /* 无痕模式 */ }
    return data
  } catch {
    return null      // 断网、超时、被挡 —— 一律当没有
  }
}

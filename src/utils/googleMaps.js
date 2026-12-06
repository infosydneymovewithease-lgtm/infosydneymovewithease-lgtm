const KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY

// 远途费档位的计算锚点
//
// ⚠️ 2026-12-06 从 Narwee 改到 Campsie（老板定）。
//    这【不是】公司地址，是算远途费的参照点，所以不用跟仓库在一起。
//
//    为什么改：30km 是第一道收费线（过线加 0.5h 返程 + $30 油费）。
//    从 Narwee 算，Chatswood 的真实地址是 31–33km —— 刚好过线一点点，
//    而 Chatswood 是主要商业圈，等于一直在多收客人 $60–85。
//    299 单有距离记录，其中 81 单卡在 25–35km 区间，
//    差一两公里就决定客人要不要多掏钱。
//
//    实测对比（OSRM 驾车距离，订单量加权）：
//      Narwee   Chatswood 28.7 / North Sydney 30.1🔴 / Castle Cove 33.9🔴  加权 19.2km
//      Campsie  Chatswood 18.3 / North Sydney 22.4  / Castle Cove 26.2    加权 15.8km
export const COMPANY_ADDRESS = 'Campsie NSW 2194, Australia'

// Places Autocomplete (New) — Australian addresses
export async function autocompleteAddress(input) {
  if (!input || input.length < 3 || !KEY) return []
  try {
    const res = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': KEY,
      },
      body: JSON.stringify({
        input,
        includedRegionCodes: ['au'],
        languageCode: 'en',
      }),
    })
    const data = await res.json()
    if (data.error) {
      console.error('[Places API]', data.error.status, data.error.message)
      return []
    }
    return data.suggestions
      ?.map(s => s.placePrediction?.text?.text)
      .filter(Boolean) || []
  } catch (e) {
    console.error('[Places API] fetch error', e)
    return []
  }
}

// Routes API — driving distance in km (1 decimal)
export async function getDistanceKm(origin, destination) {
  if (!origin || !destination || !KEY) return null
  try {
    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': KEY,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration',
      },
      body: JSON.stringify({
        origin: { address: origin },
        destination: { address: destination },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_UNAWARE',
      }),
    })
    const data = await res.json()
    if (data.error) {
      console.error('[Routes API]', data.error.status, data.error.message)
      return null
    }
    const meters = data.routes?.[0]?.distanceMeters
    if (!meters) return null
    return Math.round(meters / 100) / 10
  } catch (e) {
    console.error('[Routes API] fetch error', e)
    return null
  }
}

// 远途档位距离 = max(公司→搬出地, 公司→搬入地)
// 用于远途费 / 返程费档位判断（取较远那一端，因为师傅必须跑到那里）
export async function getRemoteDistanceKm(fromAddr, toAddr) {
  if (!fromAddr || !toAddr || !KEY) return null
  const [d1, d2] = await Promise.all([
    getDistanceKm(COMPANY_ADDRESS, fromAddr),
    getDistanceKm(COMPANY_ADDRESS, toAddr),
  ])
  if (d1 == null && d2 == null) return null
  return Math.max(d1 ?? 0, d2 ?? 0)
}

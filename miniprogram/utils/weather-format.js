export function formatCoordinate(value) {
  const num = Number(value)
  return Number.isFinite(num) ? num.toFixed(4) : '--'
}

export function formatWindSpeedMs(windSpeedKmh) {
  const num = Number(windSpeedKmh)
  return Number.isFinite(num) ? (num / 3.6).toFixed(1) : '--'
}

export function findCurrentHourlyIndex(hourlyData, referenceTime = new Date()) {
  if (!hourlyData || !hourlyData.time || hourlyData.time.length === 0) return 0

  for (let i = 0; i < hourlyData.time.length; i++) {
    const dataTime = new Date(hourlyData.time[i])
    if (
      dataTime.getDate() === referenceTime.getDate() &&
      dataTime.getHours() === referenceTime.getHours()
    ) {
      return i
    }
  }

  return 0
}

export function getCloudAtIndex(hourlyData, index) {
  if (!hourlyData || !hourlyData.cloud_cover) return null

  return {
    current: hourlyData.cloud_cover[index] || 0,
    total: hourlyData.cloud_cover[index] || 0,
    low: hourlyData.cloud_cover_low ? hourlyData.cloud_cover_low[index] : 0,
    mid: hourlyData.cloud_cover_mid ? hourlyData.cloud_cover_mid[index] : 0,
    high: hourlyData.cloud_cover_high ? hourlyData.cloud_cover_high[index] : 0
  }
}

export function getCurrentCloudData(hourlyData, referenceTime = new Date()) {
  const index = findCurrentHourlyIndex(hourlyData, referenceTime)
  return getCloudAtIndex(hourlyData, index)
}

export function buildCloudTrend(hourlyData, startIndex, hours = 24) {
  if (!hourlyData || !hourlyData.cloud_cover) return []

  const cloudTrendList = []
  const count = Math.min(hours, hourlyData.cloud_cover.length - startIndex)

  for (let i = 0; i < count; i++) {
    const idx = startIndex + i
    const time = new Date(hourlyData.time[idx])
    const cloud = getCloudAtIndex(hourlyData, idx)
    cloudTrendList.push({
      hour: String(time.getHours()).padStart(2, '0'),
      total: cloud.total,
      low: cloud.low,
      mid: cloud.mid,
      high: cloud.high
    })
  }

  return cloudTrendList
}

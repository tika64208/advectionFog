/**
 * 朝霞 / 晚霞预测算法
 */

const GLOW_HIGH_MIN = 70
const GLOW_MEDIUM_MIN = 45

const WMO_DRIZZLE = new Set([51, 53, 55, 56, 57])
const WMO_RAIN = new Set([61, 63, 65, 66, 67])
const WMO_SHOWERS = new Set([80, 81, 82])
const WMO_STORM = new Set([95, 96, 97, 98, 99])
const WMO_FOG = new Set([45, 48])

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function avg(values) {
  const valid = values.filter(v => v != null && !Number.isNaN(v))
  if (valid.length === 0) return null
  return valid.reduce((sum, v) => sum + v, 0) / valid.length
}

function formatHourMinute(date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function formatWindow(start, end) {
  return `${formatHourMinute(start)}-${formatHourMinute(end)}`
}

function parseLocalTime(timeText) {
  if (!timeText) return null
  const normalized = timeText.includes('T') ? timeText : timeText.replace(' ', 'T')
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function findNearestDailyTime(daily, key) {
  if (!daily || !daily[key] || daily[key].length === 0) return null
  const now = new Date()
  let best = null
  let bestDelta = Infinity

  for (const value of daily[key]) {
    const time = parseLocalTime(value)
    if (!time) continue
    const delta = Math.abs(time.getTime() - now.getTime())
    if (delta < bestDelta) {
      best = time
      bestDelta = delta
    }
  }

  return best
}

function referenceTimeFromWeather(weatherData) {
  if (weatherData && weatherData.current && weatherData.current.time) {
    const current = parseLocalTime(weatherData.current.time)
    if (current) return current
  }
  return new Date()
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function relativeDayLabel(targetTime, referenceTime) {
  const diffDays = Math.round((startOfDay(targetTime).getTime() - startOfDay(referenceTime).getTime()) / 86400000)
  if (diffDays === 0) return '今日'
  if (diffDays === 1) return '明日'
  if (diffDays === -1) return '昨日'
  return `${targetTime.getMonth() + 1}月${targetTime.getDate()}日`
}

function displayLabelFor(type, targetTime, referenceTime) {
  const day = relativeDayLabel(targetTime, referenceTime)
  if (type === 'sunrise') {
    if (day === '明日') return '明晨朝霞'
    if (day === '今日') return '今日朝霞'
    return `${day}朝霞`
  }
  if (day === '今日') return '今晚晚霞'
  if (day === '明日') return '明晚晚霞'
  return `${day}晚霞`
}

function findRelevantDailyTime(daily, key, type, referenceTime) {
  if (!daily || !daily[key] || daily[key].length === 0) return null
  const afterMin = type === 'sunrise' ? 30 : 45
  let fallback = null

  for (const value of daily[key]) {
    const time = parseLocalTime(value)
    if (!time) continue
    if (!fallback) fallback = time
    const usefulUntil = new Date(time.getTime() + afterMin * 60 * 1000)
    if (usefulUntil.getTime() >= referenceTime.getTime()) {
      return time
    }
  }

  return fallback || findNearestDailyTime(daily, key)
}

function indexesInWindow(hourly, start, end) {
  if (!hourly || !hourly.time) return []
  const startMs = start.getTime()
  const endMs = end.getTime()
  const result = []

  for (let i = 0; i < hourly.time.length; i++) {
    const t = parseLocalTime(hourly.time[i])
    if (!t) continue
    const ms = t.getTime()
    if (ms >= startMs && ms <= endMs) result.push(i)
  }

  return result
}

function valuesAt(hourly, key, indexes) {
  if (!hourly || !hourly[key]) return []
  return indexes.map(i => hourly[key][i])
}

function statusFromScore(score) {
  if (score >= 0.75) return 'met'
  if (score >= 0.4) return 'partial'
  return 'unmet'
}

function scoreRange(value, idealMin, idealMax, outerMin, outerMax) {
  if (value == null) return 0.35
  if (value >= idealMin && value <= idealMax) return 1
  if (value < outerMin || value > outerMax) return 0
  if (value < idealMin) return (value - outerMin) / (idealMin - outerMin)
  return (outerMax - value) / (outerMax - idealMax)
}

function scoreMidHighCloud(mid, high) {
  const midVal = mid != null ? mid : 0
  const highVal = high != null ? high : 0
  const combined = clamp(midVal * 0.55 + highVal * 0.45, 0, 100)
  return {
    score: scoreRange(combined, 30, 75, 5, 95),
    value: Math.round(combined),
    detail: `中高云综合 ${Math.round(combined)}%（理想 30-75%）`
  }
}

function scoreLowCloud(low) {
  if (low == null) {
    return { score: 0.35, detail: '低云数据不足' }
  }
  let score
  if (low <= 25) score = 1
  else if (low <= 50) score = 0.68
  else if (low <= 70) score = 0.4
  else score = 0.1

  return {
    score,
    detail: `低云 ${Math.round(low)}%（越少越不遮挡地平线光线）`
  }
}

function scoreTotalCloud(total, low) {
  if (total == null) {
    return { score: 0.35, detail: '总云量数据不足' }
  }

  let score = scoreRange(total, 35, 85, 5, 100)
  if (total >= 95 && low != null && low <= 25) score = Math.max(score, 0.45)
  else if (total >= 95 && low != null && low <= 40) score = Math.max(score, 0.35)
  else if (total >= 95) score = Math.min(score, 0.2)
  else if (total >= 90) score = Math.min(score, 0.45)

  return {
    score,
    detail: `总云量 ${Math.round(total)}%（理想 35-85%，低云少时满云不一定压暗霞光）`
  }
}

function thickCloudPenalty(total, low) {
  if (total == null) return { factor: 1, detail: '' }
  if (total >= 98 && (low == null || low >= 35)) {
    return { factor: 0.72, detail: '总云量接近满布且低云偏多，厚云遮光明显。' }
  }
  if (total >= 98 && low <= 25) {
    return { factor: 0.92, detail: '总云量接近满布，但低云较少，保留轻度厚云折减。' }
  }
  if (total >= 98) {
    return { factor: 0.84, detail: '总云量接近满布，霞光可能被厚云压暗。' }
  }
  if (total >= 92) {
    return { factor: 0.92, detail: '总云量偏厚，实际色彩可能打折。' }
  }
  return { factor: 1, detail: '' }
}

function saturatedCloudRiskCap(total, low, high, precip, humidity, weatherCode) {
  if (total == null || low == null || high == null) return { max: 100, detail: '' }

  const p = precip != null && !Number.isNaN(precip) ? precip : 0
  const h = humidity != null && !Number.isNaN(humidity) ? humidity : null
  const code = weatherCode != null ? weatherCode : -1
  const wetCode = WMO_DRIZZLE.has(code) || WMO_RAIN.has(code) || WMO_SHOWERS.has(code) || WMO_STORM.has(code)
  const saturated = total >= 95 && high < 98

  if (saturated && low >= 15 && (p > 0 || wetCode) && h != null && h >= 88) {
    return {
      max: 44,
      detail: '满云且有湿厚云/降水信号，实况反馈显示应按低概率处理。'
    }
  }

  if (saturated && low >= 30 && h != null && h >= 92) {
    return {
      max: 44,
      detail: '满云叠加低云和高湿，地平线光路容易被阴云遮挡。'
    }
  }

  return { max: 100, detail: '' }
}

function activeRainPersistenceCap(current, targetTime, total, low, humidity) {
  if (!current || !targetTime || total == null) return { max: 100, detail: '' }

  const currentTime = parseLocalTime(current.time)
  if (!currentTime) return { max: 100, detail: '' }

  const hoursToTarget = (targetTime.getTime() - currentTime.getTime()) / 3600000
  if (hoursToTarget < -1 || hoursToTarget > 8) return { max: 100, detail: '' }

  const precipitation = current.precipitation != null && !Number.isNaN(current.precipitation) ? current.precipitation : 0
  const rain = current.rain != null && !Number.isNaN(current.rain) ? current.rain : 0
  const showers = current.showers != null && !Number.isNaN(current.showers) ? current.showers : 0
  const code = current.weather_code != null ? current.weather_code : -1
  const activeWetCode = WMO_RAIN.has(code) || WMO_SHOWERS.has(code) || WMO_STORM.has(code)
  const activeRain = precipitation >= 0.8 || rain >= 0.8 || showers >= 0.8 || activeWetCode
  const stillSaturated = total >= 90 &&
    (low == null || low >= 15) &&
    (humidity == null || humidity >= 85)

  if (activeRain && stillSaturated) {
    return {
      max: 44,
      detail: '当前强降雨距霞光窗口较近，且窗口仍为高湿厚云，按低概率处理。'
    }
  }

  return { max: 100, detail: '' }
}

function scorePrecipitation(precip, weatherCode) {
  const p = precip != null && !Number.isNaN(precip) ? precip : 0
  const code = weatherCode != null ? weatherCode : -1
  const rainCode = WMO_DRIZZLE.has(code) || WMO_RAIN.has(code) || WMO_SHOWERS.has(code) || WMO_STORM.has(code)

  let score = 1
  if (WMO_STORM.has(code) || p >= 1) score = 0.05
  else if (p >= 0.5) score = 0.2
  else if (p >= 0.15 || rainCode) score = 0.45
  else if (p > 0) score = 0.7

  return {
    score,
    detail: p > 0 || rainCode ? `降水约 ${p.toFixed(1)} mm/h，霞光窗口受影响` : '无明显降水'
  }
}

function scoreVisibilityHumidity(visibility, humidity) {
  const visKm = visibility != null && !Number.isNaN(visibility) ? visibility / 1000 : null
  const h = humidity != null && !Number.isNaN(humidity) ? humidity : null

  let visScore = 0.6
  if (visKm != null) {
    if (visKm >= 15) visScore = 1
    else if (visKm >= 8) visScore = 0.75
    else if (visKm >= 4) visScore = 0.45
    else visScore = 0.2
  }

  let humScore = 0.7
  if (h != null) {
    if (h >= 55 && h <= 85) humScore = 1
    else if (h >= 40 && h <= 92) humScore = 0.75
    else humScore = 0.4
  }

  const detailParts = []
  detailParts.push(visKm != null ? `能见度 ${visKm.toFixed(1)} km` : '能见度数据不足')
  detailParts.push(h != null ? `湿度 ${Math.round(h)}%` : '湿度数据不足')

  return {
    score: (visScore * 0.6) + (humScore * 0.4),
    detail: detailParts.join('，')
  }
}

function requiredClearDistanceKm(cloudHeightKm) {
  return 226 * Math.sqrt(cloudHeightKm)
}

function scoreRayleighTransmission(visibility, humidity, weatherCode, precip) {
  const visKm = visibility != null && !Number.isNaN(visibility) ? visibility / 1000 : null
  const h = humidity != null && !Number.isNaN(humidity) ? humidity : null
  const code = weatherCode != null ? weatherCode : -1
  const p = precip != null && !Number.isNaN(precip) ? precip : 0
  const drizzleCode = WMO_DRIZZLE.has(code)
  const rainCode = WMO_RAIN.has(code) || WMO_SHOWERS.has(code)
  const wetCode = drizzleCode || rainCode || WMO_STORM.has(code)
  const fogCode = WMO_FOG.has(code)

  let visScore = 0.55
  if (visKm != null) {
    if (visKm >= 18) visScore = 1
    else if (visKm >= 12) visScore = 0.82
    else if (visKm >= 8) visScore = 0.62
    else if (visKm >= 4) visScore = 0.35
    else visScore = 0.08
  }

  let humidityScore = 0.75
  if (h != null) {
    if (h <= 88) humidityScore = 1
    else if (h <= 94) humidityScore = 0.78
    else if (h <= 97) humidityScore = 0.58
    else humidityScore = 0.35
  }

  let weatherFactor = 1
  if (fogCode) weatherFactor = 0.12
  else if (WMO_STORM.has(code)) weatherFactor = 0.08
  else if (rainCode || p >= 0.5) weatherFactor = 0.42
  else if (drizzleCode || p > 0) weatherFactor = 0.68

  const score = clamp(((visScore * 0.65) + (humidityScore * 0.35)) * weatherFactor, 0, 1)
  const details = []
  details.push(visKm != null ? `能见度 ${visKm.toFixed(1)} km` : '能见度数据不足')
  details.push(h != null ? `湿度 ${Math.round(h)}%` : '湿度数据不足')
  if (fogCode) details.push('雾/低能见度会吸收红光')
  else if (wetCode || p > 0) details.push('降水会削弱低角度红光')
  else if ((visKm != null && visKm < 8) || (h != null && h >= 95)) details.push('低能见度或高湿会削弱红光通透')
  else details.push('无明显雾雨吸收信号')

  return {
    score,
    detail: details.join('，')
  }
}

function scoreGeometricIllumination(total, low, mid, high) {
  if (total == null && low == null && mid == null && high == null) {
    return { score: 0.35, detail: '分层云量数据不足，无法估算云底照射几何。' }
  }

  const lowVal = low != null ? low : 0
  const midVal = mid != null ? mid : 0
  const highVal = high != null ? high : 0
  const totalVal = total != null ? total : Math.max(lowVal, midVal, highVal)
  const lowHorizonClear = lowVal <= 15

  const midScore = midVal > 85
    ? 0.55
    : scoreRange(midVal, 25, 75, 5, 95)
  const highScore = highVal > 95
    ? 0.62
    : scoreRange(highVal, 25, 88, 8, 100)

  let target = null
  if (midVal >= 12) {
    target = { name: '中云云底', height: 3, cloudScore: midScore, colorFactor: 1 }
  } else if (lowVal >= 18 && lowVal <= 55 && totalVal <= 88) {
    target = { name: '中低云云底', height: 1.2, cloudScore: scoreRange(lowVal, 20, 50, 8, 70), colorFactor: 0.85 }
  } else if (highVal >= 18) {
    target = { name: '高云云底', height: 8, cloudScore: highScore, colorFactor: 0.72 }
  } else if (lowHorizonClear && totalVal >= 5) {
    target = { name: '远端云边界', height: 3, cloudScore: 0.45, colorFactor: 0.8 }
  }

  if (!target) {
    return {
      score: lowHorizonClear ? 0.36 : 0.18,
      detail: lowHorizonClear
        ? '本地低云少，但格点未捕捉到明确云边界，保留远端云系可能。'
        : '缺少可被低角度红光照亮的有效云层。'
    }
  }

  let horizonScore
  if (lowVal <= 15) horizonScore = 1
  else if (lowVal <= 30) horizonScore = 0.78
  else if (lowVal <= 45) horizonScore = 0.48
  else if (lowVal <= 65) horizonScore = 0.22
  else horizonScore = 0.06

  if (totalVal >= 96 && lowVal >= 30) horizonScore = Math.min(horizonScore, 0.16)
  else if (totalVal >= 92 && lowVal >= 20) horizonScore = Math.min(horizonScore, 0.38)

  const distance = Math.round(requiredClearDistanceKm(target.height))
  let score = clamp(target.cloudScore * target.colorFactor * horizonScore, 0, 1)
  if (lowHorizonClear && (midVal >= 12 || highVal >= 18)) {
    score = Math.max(score, 0.45)
  }
  const clearText = lowVal <= 15
    ? '低云少，太阳方向较可能有无云视距'
    : lowVal <= 45
      ? '低云有遮挡风险'
      : '低云/厚云可能挡住地平线光路'

  return {
    score,
    requiredDistanceKm: distance,
    targetCloud: target.name,
    detail: `${target.name}约 ${target.height} km，需约 ${distance} km 无云视距；${clearText}。`
  }
}

function scoreCloudTrend(hourly, indexes) {
  if (!hourly || indexes.length < 2) {
    return { score: 0.45, detail: '云量趋势数据不足' }
  }

  const first = indexes[0]
  const last = indexes[indexes.length - 1]
  const firstMidHigh = ((hourly.cloud_cover_mid && hourly.cloud_cover_mid[first]) || 0) * 0.55 +
    ((hourly.cloud_cover_high && hourly.cloud_cover_high[first]) || 0) * 0.45
  const lastMidHigh = ((hourly.cloud_cover_mid && hourly.cloud_cover_mid[last]) || 0) * 0.55 +
    ((hourly.cloud_cover_high && hourly.cloud_cover_high[last]) || 0) * 0.45
  const delta = lastMidHigh - firstMidHigh
  const finalScore = scoreRange(lastMidHigh, 30, 75, 5, 95)
  const trendScore = delta >= -20 ? 0.85 : 0.45

  return {
    score: (finalScore * 0.65) + (trendScore * 0.35),
    detail: `中高云从 ${Math.round(firstMidHigh)}% 到 ${Math.round(lastMidHigh)}%`
  }
}

function cloudEdgeBoost(midHigh, lowCloud, cloudTrend, precipitation) {
  if (
    midHigh.score >= 0.75 &&
    lowCloud.score >= 0.75 &&
    cloudTrend.score >= 0.75 &&
    precipitation.score >= 0.4
  ) {
    return {
      value: 7,
      detail: '中高云进入且低云少，具备云边界被低角度红光照亮的加分。'
    }
  }

  return { value: 0, detail: '' }
}

function levelFromProbability(probability) {
  if (probability >= GLOW_HIGH_MIN) return { level: 'high', levelText: '高概率', icon: '🌅' }
  if (probability >= GLOW_MEDIUM_MIN) return { level: 'medium', levelText: '中概率', icon: '🌤️' }
  return { level: 'low', levelText: '低概率', icon: '○' }
}

function buildDescription(label, levelText, conditions) {
  const strong = conditions.filter(c => c.status === 'met').map(c => c.name)
  const weak = conditions.filter(c => c.status === 'unmet').map(c => c.name)

  if (weak.length > 0) {
    return `${label}${levelText}。主要限制来自${weak.slice(0, 2).join('、')}。`
  }
  if (strong.length > 0) {
    return `${label}${levelText}。${strong.slice(0, 2).join('、')}条件较好。`
  }
  return `${label}${levelText}。云层和能见度条件整体一般。`
}

function calculateGlowWindow(type, weatherData, targetTime, referenceTime) {
  const hourly = weatherData.hourly || {}
  const label = type === 'sunrise' ? '朝霞' : '晚霞'
  const beforeMin = type === 'sunrise' ? 45 : 30
  const afterMin = type === 'sunrise' ? 30 : 45

  if (!targetTime) {
    return {
      type,
      label,
      dayLabel: '',
      displayLabel: label,
      probability: 0,
      level: 'low',
      levelText: '数据不足',
      icon: '○',
      bestWindow: '--',
      peakTime: '--',
      description: '缺少日出日落时间，暂无法预测霞光窗口。',
      conditions: []
    }
  }

  const start = new Date(targetTime.getTime() - beforeMin * 60 * 1000)
  const end = new Date(targetTime.getTime() + afterMin * 60 * 1000)
  const indexes = indexesInWindow(hourly, start, end)
  const sampleIndexes = indexes.length > 0 ? indexes : indexesInWindow(hourly, new Date(targetTime.getTime() - 90 * 60 * 1000), new Date(targetTime.getTime() + 90 * 60 * 1000))

  const total = avg(valuesAt(hourly, 'cloud_cover', sampleIndexes))
  const low = avg(valuesAt(hourly, 'cloud_cover_low', sampleIndexes))
  const mid = avg(valuesAt(hourly, 'cloud_cover_mid', sampleIndexes))
  const high = avg(valuesAt(hourly, 'cloud_cover_high', sampleIndexes))
  const precip = avg(valuesAt(hourly, 'precipitation', sampleIndexes))
  const visibility = avg(valuesAt(hourly, 'visibility', sampleIndexes))
  const humidity = avg(valuesAt(hourly, 'relative_humidity_2m', sampleIndexes))
  const weatherCode = valuesAt(hourly, 'weather_code', sampleIndexes).find(v => v != null)

  const midHigh = scoreMidHighCloud(mid, high)
  const lowCloud = scoreLowCloud(low)
  const totalCloud = scoreTotalCloud(total, low)
  const precipitation = scorePrecipitation(precip, weatherCode)
  const rayleighTransmission = scoreRayleighTransmission(visibility, humidity, weatherCode, precip)
  const geometryIllumination = scoreGeometricIllumination(total, low, mid, high)
  const cloudTrend = scoreCloudTrend(hourly, sampleIndexes)

  const conditions = [
    { name: '中高云', weight: 25, ...midHigh },
    { name: '几何照射', weight: 20, ...geometryIllumination },
    { name: '红光通透', weight: 15, ...rayleighTransmission },
    { name: '低云遮挡', weight: 15, ...lowCloud },
    { name: '总云量', weight: 10, ...totalCloud },
    { name: '降水影响', weight: 10, ...precipitation },
    { name: '云量趋势', weight: 5, ...cloudTrend }
  ].map(item => ({
    name: item.name,
    detail: item.detail,
    status: statusFromScore(item.score),
    icon: statusFromScore(item.score) === 'met' ? '✓' : statusFromScore(item.score) === 'partial' ? '○' : '✗',
    score: Math.round(item.score * item.weight)
  }))

  const weighted = (midHigh.score * 25) +
    (geometryIllumination.score * 20) +
    (rayleighTransmission.score * 15) +
    (lowCloud.score * 15) +
    (totalCloud.score * 10) +
    (precipitation.score * 10) +
    (cloudTrend.score * 5)
  const penalty = thickCloudPenalty(total, low)
  const edgeBoost = cloudEdgeBoost(midHigh, lowCloud, cloudTrend, precipitation)
  const saturatedCap = saturatedCloudRiskCap(total, low, high, precip, humidity, weatherCode)
  const rainPersistenceCap = activeRainPersistenceCap(weatherData.current, targetTime, total, low, humidity)
  const riskCap = saturatedCap.max <= rainPersistenceCap.max ? saturatedCap : rainPersistenceCap
  const probability = clamp(Math.min(Math.round((weighted + edgeBoost.value) * penalty.factor), riskCap.max), 0, 100)
  const level = levelFromProbability(probability)
  const dayLabel = relativeDayLabel(targetTime, referenceTime)
  const displayLabel = displayLabelFor(type, targetTime, referenceTime)
  const description = buildDescription(displayLabel, level.levelText, conditions) +
    (edgeBoost.detail ? edgeBoost.detail : '') +
    (penalty.detail ? penalty.detail : '') +
    (riskCap.detail ? riskCap.detail : '')

  return {
    type,
    label,
    dayLabel,
    displayLabel,
    probability,
    level: level.level,
    levelText: level.levelText,
    icon: level.icon,
    bestWindow: formatWindow(start, end),
    peakTime: formatHourMinute(targetTime),
    description,
    conditions
  }
}

export function calculateGlowForecast(weatherData) {
  if (!weatherData || !weatherData.hourly) {
    return null
  }

  const referenceTime = referenceTimeFromWeather(weatherData)
  const sunriseTime = findRelevantDailyTime(weatherData.daily, 'sunrise', 'sunrise', referenceTime)
  const sunsetTime = findRelevantDailyTime(weatherData.daily, 'sunset', 'sunset', referenceTime)
  const sunrise = calculateGlowWindow('sunrise', weatherData, sunriseTime, referenceTime)
  const sunset = calculateGlowWindow('sunset', weatherData, sunsetTime, referenceTime)

  return {
    sunrise,
    sunset,
    summary: sunrise.probability >= sunset.probability ? sunrise : sunset
  }
}

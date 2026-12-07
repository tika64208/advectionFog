/**
 * 霞光地图算法
 * 独立处理网格点概率与日出/日落方向扇区修正，不混用平流雾地图逻辑。
 */
import { calculateGlowForecast } from './glow-calculator'

export const GLOW_MAP_HIGH_MIN = 70
export const GLOW_MAP_MEDIUM_MIN = 45
export const GLOW_MAP_LOW_MIN = 25

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function toRad(deg) {
  return deg * Math.PI / 180
}

function toDeg(rad) {
  return rad * 180 / Math.PI
}

function parseLocalTime(timeText) {
  if (!timeText) return null
  const normalized = timeText.includes('T') ? timeText : timeText.replace(' ', 'T')
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function referenceTimeFromWeather(weatherData) {
  const current = weatherData && weatherData.current && weatherData.current.time
  return parseLocalTime(current) || new Date()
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
    if (usefulUntil.getTime() >= referenceTime.getTime()) return time
  }

  return fallback
}

function dayOfYear(date) {
  const start = new Date(date.getFullYear(), 0, 0)
  return Math.floor((startOfDay(date).getTime() - start.getTime()) / 86400000)
}

function solarDeclination(date) {
  const gamma = 2 * Math.PI / 365 * (dayOfYear(date) - 1)
  return 0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma)
}

function horizonAzimuth(lat, date, type) {
  if (!date) return type === 'sunrise' ? 90 : 270
  const latitude = toRad(lat)
  const declination = solarDeclination(date)
  const horizon = toRad(-0.833)
  const cosAzimuth = clamp(
    (Math.sin(declination) - Math.sin(latitude) * Math.sin(horizon)) /
      (Math.cos(latitude) * Math.cos(horizon)),
    -1,
    1
  )
  const angle = toDeg(Math.acos(cosAzimuth))
  return type === 'sunrise' ? angle : 360 - angle
}

function bearing(fromLat, fromLon, toLat, toLon) {
  const phi1 = toRad(fromLat)
  const phi2 = toRad(toLat)
  const deltaLon = toRad(toLon - fromLon)
  const y = Math.sin(deltaLon) * Math.cos(phi2)
  const x = Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLon)
  return (toDeg(Math.atan2(y, x)) + 360) % 360
}

function angularDistance(a, b) {
  const diff = Math.abs(a - b) % 360
  return diff > 180 ? 360 - diff : diff
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const earthRadius = 6371
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function destinationPoint(lat, lon, bearingDeg, distanceKmValue) {
  const earthRadius = 6371
  const angularDistance = distanceKmValue / earthRadius
  const bearingRad = toRad(bearingDeg)
  const latRad = toRad(lat)
  const lonRad = toRad(lon)

  const destLat = Math.asin(
    Math.sin(latRad) * Math.cos(angularDistance) +
    Math.cos(latRad) * Math.sin(angularDistance) * Math.cos(bearingRad)
  )
  const destLon = lonRad + Math.atan2(
    Math.sin(bearingRad) * Math.sin(angularDistance) * Math.cos(latRad),
    Math.cos(angularDistance) - Math.sin(latRad) * Math.sin(destLat)
  )

  return {
    lat: toDeg(destLat),
    lon: ((toDeg(destLon) + 540) % 360) - 180
  }
}

function indexesAroundTime(hourly, targetTime, minutes) {
  if (!hourly || !hourly.time || !targetTime) return []
  const startMs = targetTime.getTime() - minutes * 60 * 1000
  const endMs = targetTime.getTime() + minutes * 60 * 1000
  const indexes = []

  for (let i = 0; i < hourly.time.length; i++) {
    const time = parseLocalTime(hourly.time[i])
    if (!time) continue
    const ms = time.getTime()
    if (ms >= startMs && ms <= endMs) indexes.push(i)
  }

  return indexes
}

function avg(values) {
  const valid = values.filter(v => v != null && !Number.isNaN(v))
  if (valid.length === 0) return null
  return valid.reduce((sum, v) => sum + v, 0) / valid.length
}

function valuesAt(hourly, key, indexes) {
  if (!hourly || !hourly[key]) return []
  return indexes.map(i => hourly[key][i])
}

function requiredClearDistanceKm(cloudHeightKm) {
  return 226 * Math.sqrt(cloudHeightKm)
}

function rayWeatherSummary(weather, targetTime) {
  const hourly = weather && weather.hourly
  const indexes = indexesAroundTime(hourly, targetTime, 90)
  return {
    total: avg(valuesAt(hourly, 'cloud_cover', indexes)),
    low: avg(valuesAt(hourly, 'cloud_cover_low', indexes)),
    mid: avg(valuesAt(hourly, 'cloud_cover_mid', indexes)),
    high: avg(valuesAt(hourly, 'cloud_cover_high', indexes)),
    precip: avg(valuesAt(hourly, 'precipitation', indexes)),
    humidity: avg(valuesAt(hourly, 'relative_humidity_2m', indexes))
  }
}

function sectorScore(center, point, type, targetTime) {
  const distance = distanceKm(center.lat, center.lon, point.lat, point.lon)
  if (distance < 2) {
    return {
      score: 1,
      distance,
      bearing: null,
      targetAzimuth: horizonAzimuth(center.lat, targetTime, type),
      detail: '中心点按本地天空条件显示，不做方向折减。'
    }
  }

  const targetAzimuth = horizonAzimuth(center.lat, targetTime, type)
  const pointBearing = bearing(center.lat, center.lon, point.lat, point.lon)
  const delta = angularDistance(pointBearing, targetAzimuth)

  let score
  if (delta <= 35) score = 1
  else if (delta <= 70) score = 1 - (delta - 35) / 35 * 0.45
  else if (delta <= 110) score = 0.45 - (delta - 70) / 40 * 0.25
  else score = 0.15

  return {
    score: clamp(score, 0.15, 1),
    distance,
    bearing: Math.round(pointBearing),
    targetAzimuth: Math.round(targetAzimuth),
    detail: `该点位于${type === 'sunrise' ? '日出' : '日落'}方位差约 ${Math.round(delta)}° 的视线扇区。`
  }
}

function calculateRayOcclusion(rayPoints, rayWeatherDataArray, targetTime) {
  if (!rayPoints || !rayWeatherDataArray || rayWeatherDataArray.length === 0) {
    return {
      score: 1,
      cap: 100,
      detail: '远端方向射线数据不足，仅使用本地网格判断。'
    }
  }

  const lowClearDistance = requiredClearDistanceKm(1.2)
  const midClearDistance = requiredClearDistanceKm(3)
  const highClearDistance = requiredClearDistanceKm(8)
  let score = 1
  let cap = 100
  const blockers = []

  rayPoints.forEach((point, index) => {
    const summary = rayWeatherSummary(rayWeatherDataArray[index], targetTime)
    const distance = point.distanceKm
    const total = summary.total != null ? summary.total : 0
    const low = summary.low != null ? summary.low : 0
    const precip = summary.precip != null ? summary.precip : 0
    const humidity = summary.humidity != null ? summary.humidity : 0

    if (distance <= lowClearDistance && low >= 60) {
      score = Math.min(score, 0.35)
      cap = Math.min(cap, 44)
      blockers.push(`${Math.round(distance)}km低云${Math.round(low)}%`)
    } else if (distance <= midClearDistance && (low >= 45 || precip >= 0.5)) {
      score = Math.min(score, 0.55)
      cap = Math.min(cap, 64)
      blockers.push(`${Math.round(distance)}km低云/降水遮挡`)
    } else if (distance <= highClearDistance && total >= 95 && low >= 25 && humidity >= 88) {
      score = Math.min(score, 0.62)
      cap = Math.min(cap, 64)
      blockers.push(`${Math.round(distance)}km湿厚云`)
    }
  })

  return {
    score,
    cap,
    detail: blockers.length > 0
      ? `太阳方向射线发现${blockers.slice(0, 2).join('、')}。`
      : `太阳方向约 ${Math.round(highClearDistance)}km 内未发现明显低云/雨区遮挡。`
  }
}

function levelFromProbability(probability) {
  if (probability >= GLOW_MAP_HIGH_MIN) return 'high'
  if (probability >= GLOW_MAP_MEDIUM_MIN) return 'medium'
  if (probability >= GLOW_MAP_LOW_MIN) return 'low'
  return 'poor'
}

function selectWindow(glow, activeWindow) {
  if (!glow) return null
  if (activeWindow === 'sunrise') return glow.sunrise
  if (activeWindow === 'sunset') return glow.sunset
  return glow.summary
}

export function generateGlowGridPoints(centerLat, centerLon, rangeKm, gridSize) {
  const points = []
  const latPerKm = 1 / 111
  const lonPerKm = 1 / (111 * Math.cos(toRad(centerLat)))
  const stepKm = (rangeKm * 2) / (gridSize - 1)

  for (let row = 0; row < gridSize; row++) {
    for (let col = 0; col < gridSize; col++) {
      points.push({
        lat: centerLat + (row - (gridSize - 1) / 2) * stepKm * latPerKm,
        lon: centerLon + (col - (gridSize - 1) / 2) * stepKm * lonPerKm,
        gridRow: row,
        gridCol: col
      })
    }
  }

  return points
}

export function generateGlowRayPoints(centerLat, centerLon, activeWindow, centerWeather) {
  const referenceTime = referenceTimeFromWeather(centerWeather)
  const targetTime = findRelevantDailyTime(
    centerWeather && centerWeather.daily,
    activeWindow === 'sunrise' ? 'sunrise' : 'sunset',
    activeWindow,
    referenceTime
  )
  const azimuth = horizonAzimuth(centerLat, targetTime, activeWindow)
  const distances = [100, 200, 320, 450, 640]
  const offsets = [-18, 0, 18]

  const points = []
  distances.forEach(distance => {
    offsets.forEach(offset => {
      const point = destinationPoint(centerLat, centerLon, azimuth + offset, distance)
      points.push({
        ...point,
        distanceKm: distance,
        azimuth: Math.round((azimuth + offset + 360) % 360)
      })
    })
  })

  return { points, targetTime, azimuth }
}

export function calculateGlowMapData(points, weatherDataArray, activeWindow, center, rayPoints = [], rayWeatherDataArray = []) {
  const centerWeather = weatherDataArray[Math.floor(points.length / 2)] || weatherDataArray[0]
  const referenceTime = referenceTimeFromWeather(centerWeather)
  const targetTime = findRelevantDailyTime(
    centerWeather && centerWeather.daily,
    activeWindow === 'sunrise' ? 'sunrise' : 'sunset',
    activeWindow,
    referenceTime
  )
  const rayOcclusion = calculateRayOcclusion(rayPoints, rayWeatherDataArray, targetTime)

  return points.map((point, index) => {
    const weather = weatherDataArray[index]
    if (!weather || !weather.hourly) {
      return {
        ...point,
        probability: 0,
        rawProbability: 0,
        level: 'poor',
        displayLabel: activeWindow === 'sunrise' ? '朝霞' : '晚霞',
        bestWindow: '--',
        levelText: '数据不足',
        icon: '○',
        description: '该网格点缺少霞光窗口数据。',
        conditions: [],
        sectorDetail: '方向扇区无法计算。'
      }
    }

    const glow = calculateGlowForecast(weather)
    const selected = selectWindow(glow, activeWindow)
    const referenceTime = referenceTimeFromWeather(weather)
    const targetTime = findRelevantDailyTime(
      weather.daily,
      activeWindow === 'sunrise' ? 'sunrise' : 'sunset',
      activeWindow,
      referenceTime
    )
    const sector = sectorScore(center, point, activeWindow, targetTime)
    const rawProbability = selected ? selected.probability : 0
    const directionalFactor = 0.82 + sector.score * 0.18
    const rayFactor = 0.55 + rayOcclusion.score * 0.45
    const probability = clamp(Math.min(Math.round(rawProbability * directionalFactor * rayFactor), rayOcclusion.cap), 0, 100)

    return {
      ...point,
      probability,
      rawProbability,
      level: levelFromProbability(probability),
      displayLabel: selected ? selected.displayLabel : activeWindow === 'sunrise' ? '朝霞' : '晚霞',
      bestWindow: selected ? selected.bestWindow : '--',
      peakTime: selected ? selected.peakTime : '--',
      levelText: selected ? selected.levelText : '数据不足',
      icon: selected ? selected.icon : '○',
      description: selected ? selected.description : '该网格点缺少霞光窗口数据。',
      conditions: selected ? selected.conditions : [],
      sectorScore: sector.score,
      sectorBearing: sector.bearing,
      targetAzimuth: sector.targetAzimuth,
      sectorDetail: sector.detail,
      rayDetail: rayOcclusion.detail,
      rayScore: rayOcclusion.score,
      distanceKm: sector.distance,
      currentCloud: weather.current && weather.current.cloud_cover,
      currentHumidity: weather.current && weather.current.relative_humidity_2m,
      currentPrecipitation: weather.current && weather.current.precipitation
    }
  })
}

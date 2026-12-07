import fs from 'node:fs/promises'
import { calculateGlowForecast } from '../miniprogram/utils/glow-calculator.js'

const ARCHIVE_API = 'https://archive-api.open-meteo.com/v1/archive'
const CASES_PATH = new URL('../calibration/glow-cases.json', import.meta.url)

function levelRank(level) {
  return { low: 0, medium: 1, high: 2 }[level] ?? -1
}

function passCase(observed, predicted) {
  if (observed === 'high') return levelRank(predicted) >= levelRank('high')
  if (observed === 'medium') return levelRank(predicted) >= levelRank('medium')
  if (observed === 'low') return predicted === 'low'
  return true
}

function buildArchiveUrl(item) {
  const params = new URLSearchParams({
    latitude: String(item.latitude),
    longitude: String(item.longitude),
    start_date: item.date,
    end_date: item.date,
    hourly: [
      'temperature_2m',
      'relative_humidity_2m',
      'dew_point_2m',
      'wind_speed_10m',
      'wind_direction_10m',
      'visibility',
      'cloud_cover',
      'cloud_cover_low',
      'cloud_cover_mid',
      'cloud_cover_high',
      'precipitation',
      'rain',
      'showers',
      'weather_code'
    ].join(','),
    daily: 'sunrise,sunset',
    timezone: 'Asia/Shanghai'
  })
  return `${ARCHIVE_API}?${params.toString()}`
}

async function fetchArchive(item) {
  const response = await fetch(buildArchiveUrl(item))
  if (!response.ok) {
    throw new Error(`${item.id}: archive API ${response.status}`)
  }
  return response.json()
}

function summarizeConditions(conditions) {
  return conditions.map(item => `${item.name}:${item.status}`).join(', ')
}

async function main() {
  const cases = JSON.parse(await fs.readFile(CASES_PATH, 'utf8'))
  let passed = 0

  for (const item of cases) {
    const data = await fetchArchive(item)
    const forecast = calculateGlowForecast(data)
    const target = forecast && forecast[item.target]
    if (!target) {
      throw new Error(`${item.id}: missing ${item.target} forecast`)
    }

    const expectedLevel = item.expectedLevel || item.observed
    const ok = passCase(expectedLevel, target.level)
    if (ok) passed += 1

    const mark = ok ? 'PASS' : 'CHECK'
    console.log([
      mark,
      item.id,
      `${target.displayLabel} ${target.probability}% ${target.levelText}`,
      `observed=${item.observed}`,
      `expected>=${expectedLevel}`,
      summarizeConditions(target.conditions)
    ].join(' | '))
  }

  console.log(`\n${passed}/${cases.length} calibration cases passed`)
  if (passed !== cases.length) {
    process.exitCode = 1
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})

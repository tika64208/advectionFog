import fs from 'node:fs/promises'
import { calculateGlowForecast } from '../miniprogram/utils/glow-calculator.js'

const CASES_PATH = new URL('../calibration/glow-boundary-cases.json', import.meta.url)

function levelRank(level) {
  return { low: 0, medium: 1, high: 2 }[level] ?? -1
}

async function main() {
  const cases = JSON.parse(await fs.readFile(CASES_PATH, 'utf8'))
  let passed = 0

  for (const item of cases) {
    const forecast = calculateGlowForecast(item.weatherData)
    const target = forecast && forecast[item.target]
    if (!target) {
      throw new Error(`${item.id}: missing ${item.target} forecast`)
    }

    const levelOk = levelRank(target.level) <= levelRank(item.expectedMaxLevel)
    const probabilityOk = item.expectedMaxProbability == null || target.probability <= item.expectedMaxProbability
    const ok = levelOk && probabilityOk
    if (ok) passed += 1

    console.log([
      ok ? 'PASS' : 'CHECK',
      item.id,
      `${target.displayLabel} ${target.probability}% ${target.levelText}`,
      `expected<=${item.expectedMaxLevel}`,
      item.expectedMaxProbability == null ? '' : `maxProb<=${item.expectedMaxProbability}`,
      target.description
    ].filter(Boolean).join(' | '))
  }

  console.log(`\n${passed}/${cases.length} boundary cases passed`)
  if (passed !== cases.length) {
    process.exitCode = 1
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})

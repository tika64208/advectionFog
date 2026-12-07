/**
 * 结果页
 */
import { generateForecastSummary } from '../../utils/fog-calculator'
import {
  buildCloudTrend,
  findCurrentHourlyIndex,
  formatCoordinate,
  formatWindSpeedMs,
  getCloudAtIndex
} from '../../utils/weather-format'

Page({
  data: {
    fogData: null,
    statusIcon: '',
    tempDewDiff: '',
    windSpeed: '',
    showHourlyDetail: false,
    hourlyDetailList: [],
    cloudData: null,
    showCloudTrend: false,
    cloudTrendList: []
  },

  onLoad() {
    const app = getApp()
    const fogData = app.globalData.fogResultData

    if (fogData) {
      // 计算派生数据
      const tempDewDiff = (fogData.current.temperature_2m - fogData.current.dew_point_2m).toFixed(1)
      const windSpeed = formatWindSpeedMs(fogData.current.wind_speed_10m)
      
      // 状态图标
      const statusIcons = {
        high: '🌫️',
        medium: '☁️',
        low: '☀️'
      }

      // 生成逐时详细数据
      const hourlyDetailList = this.generateHourlyDetail(fogData)

      // 生成云量数据
      const { cloudData, cloudTrendList } = this.generateCloudData()

      const latStr = formatCoordinate(fogData.location.lat)
      const lonStr = formatCoordinate(fogData.location.lon)

      // 生成预报摘要
      const forecast = generateForecastSummary(fogData.prediction.hourlyProbabilities)
      const additionalForecastWindows = forecast.windows.slice(1).map(item => ({
        ...item,
        levelText: item.level === 'high' ? '高' : '中',
        startHourText: String(item.startHour).padStart(2, '0')
      }))

      this.setData({
        fogData,
        tempDewDiff,
        windSpeed,
        latStr,
        lonStr,
        statusIcon: statusIcons[fogData.prediction.level],
        hourlyDetailList,
        cloudData,
        cloudTrendList,
        forecastAlert: forecast.alert,
        forecastWindows: additionalForecastWindows
      })
    }
  },

  // 生成逐时详细数据列表（从当前小时开始）
  generateHourlyDetail(fogData) {
    const { hourlyProbabilities } = fogData.prediction
    if (!hourlyProbabilities || hourlyProbabilities.length === 0) {
      return []
    }

    // 从全局获取完整的小时数据
    const app = getApp()
    const hourlyData = app.globalData.hourlyData

    return hourlyProbabilities.map((item) => {
      let temp = '--'
      let dew = '--'
      let humidity = '--'
      let wind = '--'

      // 使用 dataIndex 获取正确的数据（从当前小时开始）
      const idx = item.dataIndex !== undefined ? item.dataIndex : 0
      
      if (hourlyData && hourlyData.temperature_2m) {
        temp = hourlyData.temperature_2m[idx]?.toFixed(1) || '--'
        dew = hourlyData.dew_point_2m[idx]?.toFixed(1) || '--'
        humidity = hourlyData.relative_humidity_2m[idx] || '--'
        wind = formatWindSpeedMs(hourlyData.wind_speed_10m[idx])
      }

      // 计算温差
      const diff = (temp !== '--' && dew !== '--') 
        ? (parseFloat(temp) - parseFloat(dew)).toFixed(1) 
        : '--'

      // 温差样式
      let diffClass = ''
      if (diff !== '--') {
        if (parseFloat(diff) <= 2) diffClass = 'diff-danger'
        else if (parseFloat(diff) <= 4) diffClass = 'diff-warning'
      }

      // 风险等级
      let riskClass = ''
      let riskIcon = '☀️'
      if (item.level === 'high') {
        riskClass = 'high-risk'
        riskIcon = '🌫️'
      } else if (item.level === 'medium') {
        riskClass = 'medium-risk'
        riskIcon = '☁️'
      }

      return {
        hour: String(item.hour).padStart(2, '0'),
        temp,
        dew,
        diff,
        diffClass,
        humidity,
        wind,
        fogTypeIcon: item.fogTypeIcon || '○',
        fogTypeName: item.fogTypeName || '无平流雾',
        riskClass,
        riskIcon,
        probability: item.probability
      }
    })
  },

  // 切换逐时详情显示
  toggleHourlyDetail() {
    this.setData({
      showHourlyDetail: !this.data.showHourlyDetail
    })
  },

  // 生成云量数据
  generateCloudData() {
    const app = getApp()
    const hourlyData = app.globalData.hourlyData

    if (!hourlyData || !hourlyData.cloud_cover) {
      return { cloudData: null, cloudTrendList: [] }
    }

    const startIndex = findCurrentHourlyIndex(hourlyData)
    const cloudData = getCloudAtIndex(hourlyData, startIndex)
    const cloudTrendList = buildCloudTrend(hourlyData, startIndex)

    return { cloudData, cloudTrendList }
  },

  // 切换云量趋势显示
  toggleCloudTrend() {
    this.setData({
      showCloudTrend: !this.data.showCloudTrend
    })
  },

  onBack() {
    wx.navigateBack()
  },

  // 分享
  onShareAppMessage() {
    const { fogData } = this.data
    if (fogData) {
      return {
        title: `${fogData.location.name} 平流雾${fogData.prediction.levelText}`,
        path: '/pages/index/index'
      }
    }
    return {
      title: '雾境 - 平流雾智能预测',
      path: '/pages/index/index'
    }
  },

  onShareTimeline() {
    const { fogData } = this.data
    return {
      title: fogData ? `${fogData.location.name} 平流雾预测` : '雾境 - 平流雾智能预测'
    }
  }
})

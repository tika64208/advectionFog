/**
 * 霞光预测结果页
 */
import { formatCoordinate, formatWindSpeedMs, getCurrentCloudData } from '../../utils/weather-format'

Page({
  data: {
    glowData: null,
    latStr: '',
    lonStr: '',
    windSpeed: '',
    currentCloud: null,
    activeGlow: null
  },

  onLoad() {
    const app = getApp()
    const glowData = app.globalData.glowResultData

    if (!glowData || !glowData.glow) return

    const latStr = formatCoordinate(glowData.location.lat)
    const lonStr = formatCoordinate(glowData.location.lon)
    const windSpeed = formatWindSpeedMs(glowData.current.wind_speed_10m)
    const activeGlow = glowData.glow.summary
    const currentCloud = getCurrentCloudData(app.globalData.hourlyData)

    this.setData({
      glowData,
      latStr,
      lonStr,
      windSpeed,
      currentCloud,
      activeGlow
    })
  },

  selectGlow(e) {
    const type = e.currentTarget.dataset.type
    const glow = this.data.glowData && this.data.glowData.glow
    if (!glow || !glow[type]) return
    this.setData({ activeGlow: glow[type] })
  },

  goToGlowMap(e) {
    const type = e.currentTarget.dataset.window
    const { glowData } = this.data
    if (!glowData || !glowData.location) return

    const { lat, lon, name } = glowData.location
    wx.navigateTo({
      url: `/pages/glowmap/glowmap?lat=${lat}&lon=${lon}&name=${encodeURIComponent(name || '')}&window=${type}`
    })
  },

  onBack() {
    wx.navigateBack()
  },

  onShareAppMessage() {
    const { glowData } = this.data
    if (glowData) {
      const summary = glowData.glow && glowData.glow.summary
      return {
        title: `${glowData.location.name} 霞光预测${summary ? ' ' + summary.probability + '%' : ''}`,
        path: '/pages/index/index'
      }
    }
    return {
      title: '雾境 - 霞光预测',
      path: '/pages/index/index'
    }
  },

  onShareTimeline() {
    const { glowData } = this.data
    return {
      title: glowData ? `${glowData.location.name} 霞光预测` : '雾境 - 霞光预测'
    }
  }
})

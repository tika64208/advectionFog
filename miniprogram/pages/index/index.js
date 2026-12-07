/**
 * 首页
 */
import { geocodeLocation, reverseGeocode, fetchWeatherData } from '../../utils/api'
import { calculateFogProbability, getWindDirection, generateForecastSummary } from '../../utils/fog-calculator'
import { calculateGlowForecast } from '../../utils/glow-calculator'

const MODE_META = {
  fog: {
    navTitle: '雾境 · 平流雾预测',
    logoIcon: '☁️',
    subtitle: '平流雾智能预测系统',
    searchPlaceholder: '输入城市名称或地址...',
    mapDesc: '查看附近50公里平流雾概率分布',
    mapBadge: '平流雾',
    historyDesc: '查询任意日期的平流雾或霞光条件',
    infoCards: [
      {
        title: '什么是平流雾？',
        text: '平流雾是当暖湿空气水平流经较冷的下垫面时，空气底层逐渐冷却至露点温度以下而形成的雾。常见于沿海地区，特别是春季和初夏时节。'
      },
      {
        title: '形成条件',
        items: [
          '暖湿气流流经冷的下垫面',
          '温度与露点差小于3°C',
          '风速适中（2-7 m/s）',
          '大气层结稳定'
        ]
      },
      {
        title: '☁️ 云量与平流雾',
        text: '低云量高时，地面附近水汽充足，配合其他条件更易形成平流雾。本应用提供三层云量预测（高云/中云/低云），帮助判断雾形成条件。'
      }
    ]
  },
  glow: {
    navTitle: '雾境 · 霞光预测',
    logoIcon: '🌅',
    subtitle: '朝霞晚霞智能预测系统',
    searchPlaceholder: '输入城市，查看霞光窗口...',
    mapDesc: '查看附近区域日出/日落霞光概率分布',
    mapBadge: '霞光',
    historyDesc: '回看任意日期的朝霞/晚霞条件',
    infoCards: [
      {
        title: '什么是霞光预测？',
        text: '霞光预测关注日出日落前后的云层、降水、湿度和通透度。它判断的是天空是否有可被低角度阳光照亮的云层，以及地平线光路会不会被低云或湿厚云遮挡。'
      },
      {
        title: '有利条件',
        items: [
          '中高云或卷云适量到偏多',
          '低云少，地平线方向不被遮挡',
          '无明显降水，能见度较好',
          '天气系统边缘或外围云系经过'
        ]
      },
      {
        title: '🌦️ 湿厚云风险',
        text: '总云量满并不一定差，但若同时有低云、高湿或毛毛雨，云层可能偏厚偏湿，霞光容易被压暗。当前算法会对这类场景降低等级。'
      }
    ]
  }
}

Page({
  data: {
    searchQuery: '',
    loading: false,
    forecastMode: 'fog',
    modeMeta: MODE_META.fog,
    hotCities: [
      { name: '青岛', lat: 36.0671, lon: 120.3826 },
      { name: '大连', lat: 38.9140, lon: 121.6147 },
      { name: '厦门', lat: 24.4795, lon: 118.0894 },
      { name: '上海', lat: 31.2304, lon: 121.4737 },
      { name: '深圳', lat: 22.5431, lon: 114.0579 },
      { name: '烟台', lat: 37.4638, lon: 121.4479 },
      { name: '宁波', lat: 29.8683, lon: 121.5440 },
      { name: '威海', lat: 37.5091, lon: 122.1164 }
    ],
    quickAlert: null,
    quickGlow: null,
    quickCity: ''
  },

  onLoad() {
    wx.setNavigationBarTitle({ title: this.data.modeMeta.navTitle })
    this.loadQuickForecast()
  },

  async loadQuickForecast() {
    try {
      const city = { lat: 24.4795, lon: 118.0894, name: '厦门' }
      const weatherData = await fetchWeatherData(city.lat, city.lon)
      const prediction = calculateFogProbability(weatherData.current, weatherData.hourly)
      const forecast = generateForecastSummary(prediction.hourlyProbabilities)
      const glow = calculateGlowForecast(weatherData)
      const quickGlow = glow && glow.summary ? {
        level: glow.summary.level,
        icon: glow.summary.icon,
        title: `${glow.summary.displayLabel} ${glow.summary.probability}%`,
        message: `${glow.summary.bestWindow} · ${glow.summary.description}`
      } : null

      if (forecast.alert) {
        this.setData({
          quickAlert: forecast.alert,
          quickGlow,
          quickCity: city.name
        })
      } else {
        this.setData({
          quickGlow,
          quickCity: city.name
        })
      }
    } catch (e) {
      console.log('Quick forecast failed:', e)
    }
  },

  onInputChange(e) {
    this.setData({
      searchQuery: e.detail.value
    })
  },

  setForecastMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (mode && mode !== this.data.forecastMode) {
      const modeMeta = MODE_META[mode]
      this.setData({ forecastMode: mode, modeMeta })
      wx.setNavigationBarTitle({ title: modeMeta.navTitle })
    }
  },

  // 搜索
  async onSearch() {
    const query = this.data.searchQuery.trim()
    if (!query) {
      wx.showToast({
        title: '请输入城市名称',
        icon: 'none'
      })
      return
    }

    this.setData({ loading: true })

    try {
      const location = await geocodeLocation(query)
      await this.fetchAndNavigate(location)
    } catch (error) {
      console.error('Search error:', error)
      wx.showToast({
        title: error.message || '搜索失败',
        icon: 'none'
      })
    } finally {
      this.setData({ loading: false })
    }
  },

  // 定位
  async onLocate() {
    this.setData({ loading: true })

    try {
      // 先检查授权
      const setting = await wx.getSetting()
      if (!setting.authSetting['scope.userLocation']) {
        await wx.authorize({ scope: 'scope.userLocation' })
      }

      // 获取位置
      const res = await wx.getLocation({
        type: 'gcj02',
        isHighAccuracy: true
      })

      // 反向地理编码获取地名
      const name = await reverseGeocode(res.latitude, res.longitude)

      const location = {
        lat: res.latitude,
        lon: res.longitude,
        name
      }

      await this.fetchAndNavigate(location)
    } catch (error) {
      console.error('Location error:', error)
      const errMsg = error.errMsg || ''
      
      if (errMsg.includes('auth deny') || errMsg.includes('authorize')) {
        // 用户拒绝授权
        wx.showModal({
          title: '需要位置权限',
          content: '请在设置中允许访问您的位置信息',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) {
              wx.openSetting()
            }
          }
        })
      } else if (errMsg.includes('system permission deny')) {
        // 系统级别拒绝（微信没有定位权限）
        wx.showModal({
          title: '定位服务未开启',
          content: '请在手机设置中开启微信的定位权限',
          showCancel: false
        })
      } else {
        // 定位失败，使用默认位置（厦门）
        const app = getApp()
        const defaultLoc = app.globalData.defaultLocation
        wx.showToast({ title: '定位失败，使用厦门', icon: 'none' })
        await this.fetchAndNavigate(defaultLoc)
      }
    } finally {
      this.setData({ loading: false })
    }
  },

  // 跳转到历史查询页
  goToHistory() {
    wx.navigateTo({
      url: '/pages/history/history'
    })
  },

  // 点击热门城市
  async onCityTap(e) {
    const city = e.currentTarget.dataset.city
    this.setData({ loading: true })

    try {
      await this.fetchAndNavigate(city)
    } catch (error) {
      console.error('City tap error:', error)
      wx.showToast({
        title: '获取数据失败',
        icon: 'none'
      })
    } finally {
      this.setData({ loading: false })
    }
  },

  // 获取天气数据并跳转
  async fetchAndNavigate(location) {
    wx.showLoading({ title: '获取气象数据...' })

    try {
      const weatherData = await fetchWeatherData(location.lat, location.lon)
      const app = getApp()

      if (this.data.forecastMode === 'glow') {
        const glow = calculateGlowForecast(weatherData)
        const glowResultData = {
          location,
          current: weatherData.current,
          glow,
          windDirection: getWindDirection(weatherData.current.wind_direction_10m)
        }

        app.globalData.glowResultData = glowResultData
        app.globalData.hourlyData = weatherData.hourly
        app.globalData.dailyData = weatherData.daily

        wx.navigateTo({
          url: '/pages/glowresult/glowresult'
        })
        return
      }

      const prediction = calculateFogProbability(weatherData.current, weatherData.hourly)
      const fogResultData = {
        location,
        current: weatherData.current,
        prediction,
        windDirection: getWindDirection(weatherData.current.wind_direction_10m)
      }

      app.globalData.fogResultData = fogResultData
      app.globalData.hourlyData = weatherData.hourly
      app.globalData.dailyData = weatherData.daily

      // 跳转到结果页
      wx.navigateTo({
        url: '/pages/result/result'
      })
    } finally {
      wx.hideLoading()
    }
  },

  goToProbabilityMap() {
    const pagePath = this.data.forecastMode === 'glow' ? '/pages/glowmap/glowmap' : '/pages/fogmap/fogmap'
    console.log('goToProbabilityMap called:', pagePath)
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        console.log('goToProbabilityMap 定位成功:', res.latitude, res.longitude)
        wx.navigateTo({
          url: `${pagePath}?lat=${res.latitude}&lon=${res.longitude}`
        })
      },
      fail: (err) => {
        console.log('goToProbabilityMap 定位失败:', err)
        const app = getApp()
        const defaultLoc = app.globalData.defaultLocation
        const url = `${pagePath}?lat=${defaultLoc.lat}&lon=${defaultLoc.lon}&name=${encodeURIComponent(defaultLoc.name)}`
        console.log('goToProbabilityMap 跳转URL:', url)
        wx.navigateTo({ url })
      }
    })
  },

  onShareAppMessage() {
    const { modeMeta } = this.data
    return {
      title: modeMeta.navTitle,
      path: '/pages/index/index',
      imageUrl: ''
    }
  },

  onShareTimeline() {
    const { modeMeta } = this.data
    return {
      title: modeMeta.navTitle
    }
  }
})

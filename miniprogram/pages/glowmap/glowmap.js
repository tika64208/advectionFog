/**
 * 霞光地图页 - 显示附近区域朝霞/晚霞概率分布
 */
import { fetchBatchWeatherData, reverseGeocode } from '../../utils/api'
import {
  GLOW_MAP_HIGH_MIN,
  GLOW_MAP_MEDIUM_MIN,
  GLOW_MAP_LOW_MIN,
  calculateGlowMapData,
  generateGlowGridPoints,
  generateGlowRayPoints
} from '../../utils/glow-map-calculator'

function defaultWindowType() {
  return new Date().getHours() < 12 ? 'sunrise' : 'sunset'
}

Page({
  data: {
    centerLat: 0,
    centerLon: 0,
    myLat: 0,
    myLon: 0,
    mapScale: 10,
    range: 50,
    activeWindow: 'sunset',
    activeWindowLabel: '晚霞',
    circles: [],
    markers: [],
    loading: true,
    loadingProgress: '',
    locationName: '定位中...',
    updateTime: '',
    selectedPoint: null,
    gridData: [],
    showDragHint: false,
    pendingCenterLat: 0,
    pendingCenterLon: 0
  },

  mapContext: null,

  onLoad(options) {
    const activeWindow = options.window === 'sunrise' || options.window === 'sunset'
      ? options.window
      : defaultWindowType()
    const lat = parseFloat(options.lat)
    const lon = parseFloat(options.lon)
    const name = decodeURIComponent(options.name || '')

    this.setData({
      activeWindow,
      activeWindowLabel: activeWindow === 'sunrise' ? '朝霞' : '晚霞'
    })

    if (lat && lon && !isNaN(lat) && !isNaN(lon)) {
      this.setData({
        centerLat: lat,
        centerLon: lon,
        myLat: lat,
        myLon: lon,
        locationName: name || '当前位置'
      })
      this.loadMapData(lat, lon)
    } else {
      this.getCurrentLocation()
    }
  },

  onReady() {
    this.mapContext = wx.createMapContext('glowMap')
  },

  getCurrentLocation() {
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        this.setData({
          centerLat: res.latitude,
          centerLon: res.longitude,
          myLat: res.latitude,
          myLon: res.longitude
        })
        this.getLocationName(res.latitude, res.longitude)
        this.loadMapData(res.latitude, res.longitude)
      },
      fail: () => {
        const app = getApp()
        const defaultLoc = app.globalData.defaultLocation
        this.setData({
          centerLat: defaultLoc.lat,
          centerLon: defaultLoc.lon,
          myLat: defaultLoc.lat,
          myLon: defaultLoc.lon,
          locationName: defaultLoc.name + '（默认）'
        })
        wx.showToast({ title: '定位失败，显示厦门', icon: 'none' })
        this.loadMapData(defaultLoc.lat, defaultLoc.lon)
      }
    })
  },

  async getLocationName(lat, lon) {
    try {
      const name = await reverseGeocode(lat, lon)
      this.setData({ locationName: name })
    } catch (e) {
      this.setData({ locationName: '当前位置' })
    }
  },

  async loadMapData(centerLat, centerLon) {
    this.setData({
      loading: true,
      loadingProgress: '生成霞光网格...',
      selectedPoint: null
    })

    try {
      const { range, activeWindow } = this.data
      const gridSize = 5
      const points = generateGlowGridPoints(centerLat, centerLon, range, gridSize)
      this.setData({ loadingProgress: `获取 ${points.length} 个点的日出日落气象...` })

      const weatherDataArray = await fetchBatchWeatherData(points)
      if (!weatherDataArray || weatherDataArray.length === 0) {
        throw new Error('未获取到区域气象数据')
      }

      const centerWeather = weatherDataArray[Math.floor(points.length / 2)] || weatherDataArray[0]
      const ray = generateGlowRayPoints(centerLat, centerLon, activeWindow, centerWeather)
      this.setData({ loadingProgress: `扫描日出日落方向 ${ray.points.length} 个远端点...` })
      const rayWeatherDataArray = ray.points.length ? await fetchBatchWeatherData(ray.points) : []

      this.setData({ loadingProgress: '计算霞光概率与几何遮挡...' })
      const gridData = calculateGlowMapData(points, weatherDataArray, activeWindow, {
        lat: centerLat,
        lon: centerLon
      }, ray.points, rayWeatherDataArray)
      const circles = this.generateCircles(gridData, range, gridSize)
      const markers = this.generateMarkers(gridData)
      const now = new Date()
      const updateTime = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')} 更新`
      const mapScale = range <= 25 ? 11 : range <= 50 ? 10 : 9

      this.setData({
        gridData,
        circles,
        markers,
        centerLat,
        centerLon,
        mapScale,
        updateTime,
        loading: false
      })
    } catch (error) {
      console.error('加载霞光地图失败:', error)
      wx.showToast({ title: error.message || '加载失败', icon: 'none' })
      this.setData({ loading: false })
    }
  },

  generateCircles(gridData, rangeKm, gridSize) {
    const stepKm = (rangeKm * 2) / (gridSize - 1)
    const radiusMeters = stepKm * 1000 * 0.55

    return gridData.map(point => {
      let fillColor = '#64748b45'
      let strokeColor = '#64748b'

      if (point.probability >= GLOW_MAP_HIGH_MIN) {
        fillColor = '#f9731685'
        strokeColor = '#f97316'
      } else if (point.probability >= GLOW_MAP_MEDIUM_MIN) {
        fillColor = '#facc1570'
        strokeColor = '#facc15'
      } else if (point.probability >= GLOW_MAP_LOW_MIN) {
        fillColor = '#38bdf850'
        strokeColor = '#38bdf8'
      }

      return {
        latitude: Number(point.lat),
        longitude: Number(point.lon),
        radius: Math.round(radiusMeters),
        fillColor,
        color: strokeColor,
        strokeWidth: 1
      }
    })
  },

  generateMarkers(gridData) {
    return gridData.map((point, index) => ({
      id: index,
      latitude: Number(point.lat),
      longitude: Number(point.lon),
      iconPath: '/images/marker.png',
      width: 1,
      height: 1,
      label: {
        content: point.probability + '%',
        color: '#ffffff',
        fontSize: 11,
        textAlign: 'center'
      }
    }))
  },

  setWindow(e) {
    const activeWindow = e.currentTarget.dataset.window
    if (activeWindow && activeWindow !== this.data.activeWindow) {
      this.setData({
        activeWindow,
        activeWindowLabel: activeWindow === 'sunrise' ? '朝霞' : '晚霞'
      })
      this.loadMapData(this.data.centerLat, this.data.centerLon)
    }
  },

  setRange(e) {
    const range = parseInt(e.currentTarget.dataset.range)
    if (range !== this.data.range) {
      this.setData({ range })
      this.loadMapData(this.data.centerLat, this.data.centerLon)
    }
  },

  onRefresh() {
    this.loadMapData(this.data.centerLat, this.data.centerLon)
  },

  onRegionChange(e) {
    if (e.type === 'end' && (e.causedBy === 'drag' || e.causedBy === 'scale')) {
      if (this.mapContext) {
        this.mapContext.getCenterLocation({
          success: (res) => {
            const { latitude, longitude } = res
            const distance = this.calculateDistance(
              latitude, longitude,
              this.data.centerLat, this.data.centerLon
            )
            if (distance > 2) {
              this.setData({
                showDragHint: true,
                pendingCenterLat: latitude,
                pendingCenterLon: longitude
              })
            }
          }
        })
      }
    }
  },

  calculateDistance(lat1, lon1, lat2, lon2) {
    const earthRadius = 6371
    const dLat = (lat2 - lat1) * Math.PI / 180
    const dLon = (lon2 - lon1) * Math.PI / 180
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2)
    return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  },

  queryAtCenter() {
    const { pendingCenterLat, pendingCenterLon } = this.data
    this.setData({
      centerLat: pendingCenterLat,
      centerLon: pendingCenterLon,
      showDragHint: false
    })
    this.getLocationName(pendingCenterLat, pendingCenterLon)
    this.loadMapData(pendingCenterLat, pendingCenterLon)
  },

  backToMyLocation() {
    const { myLat, myLon } = this.data
    if (myLat && myLon) {
      this.setData({
        centerLat: myLat,
        centerLon: myLon,
        showDragHint: false
      })
      if (this.mapContext) {
        this.mapContext.moveToLocation({
          latitude: myLat,
          longitude: myLon
        })
      }
      this.getLocationName(myLat, myLon)
      this.loadMapData(myLat, myLon)
    } else {
      this.getCurrentLocation()
    }
  },

  onMarkerTap(e) {
    const markerId = e.markerId
    const point = this.data.gridData[markerId]
    if (point) {
      const latDir = point.lat >= this.data.centerLat ? '北' : '南'
      const lonDir = point.lon >= this.data.centerLon ? '东' : '西'
      const latDist = Math.abs(point.lat - this.data.centerLat) * 111
      const lonDist = Math.abs(point.lon - this.data.centerLon) * 111 * Math.cos(this.data.centerLat * Math.PI / 180)

      let name = '中心位置'
      if (latDist > 1 || lonDist > 1) {
        name = `${latDir}${latDist.toFixed(0)}km ${lonDir}${lonDist.toFixed(0)}km`
      }

      this.setData({
        selectedPoint: {
          ...point,
          name
        }
      })
    }
  },

  closePopup() {
    this.setData({ selectedPoint: null })
  },

  onShareAppMessage() {
    return {
      title: `查看附近${this.data.activeWindowLabel}概率分布`,
      path: '/pages/index/index'
    }
  },

  onShareTimeline() {
    return {
      title: `雾境 - ${this.data.activeWindowLabel}地图`
    }
  }
})

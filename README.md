# 雾境 — 平流雾智能预测系统

基于多因子加权评分模型的平流雾（Advection Fog）概率预测微信小程序。

气象数据来源于 [Open-Meteo](https://open-meteo.com/) 免费 API，地理编码使用 [Nominatim](https://nominatim.openstreetmap.org/)。

## 功能

- **实时预测** — 输入城市名称或使用定位，获取当前平流雾概率及等级
- **霞光预测** — 结合日出日落、分层云量、降水和能见度，预测朝霞/晚霞概率
- **观测目标选择** — 首页选择平流雾或朝霞晚霞，并进入对应独立详情页
- **逐时预报** — 未来 24 小时逐时雾概率趋势
- **概率地图** — 平流雾展示附近雾概率分布，霞光展示日出/日落窗口概率分布
- **历史查询** — 按日期和城市回看平流雾或朝霞晚霞分析
- **联系作者** — 使用小程序客服消息，用户可在小程序内发起会话向作者发消息

## 预测算法

采用 V5 多因子加权评分模型：先计算平流雾概率，再输出无平流雾、晴天雾、阴天雾、降雨雾四种状态。

| # | 因子 | 权重 | 说明 |
|---|------|------|------|
| 1 | 温度-露点差 (T-Td) | 35% | 越小越接近饱和 |
| 2 | 相对湿度 | 25% | 水汽充沛程度 |
| 3 | 风速 | 20% | 2-7 m/s 最利于平流雾；饱和气团高风速可修正 |
| 4 | T-Td 收敛趋势 | 10% | 未来 6h 趋向饱和的速度 |
| 5 | 风向稳定性 | 10% | 圆统计 mean resultant length |
| 6 | 平流蓄积前兆 | 附加 +0~8 | 强风高湿 + 即将减弱 → 预警 |
| 7 | 中云消退信号 | 附加 +0~8 | 中层系统撤离，低层平流控制建立 |

等级阈值：≥80 高概率 · 60-79 中概率 · <60 低概率

状态细分：

- **无平流雾**：平流雾潜势不足，即使有阴天或降水背景，也不强行归为雾型。
- **晴天雾**：无显著降水，中高云较少或低云/雾占主导。
- **阴天雾**：无显著降水，但总云量、中云或高云偏多。
- **降雨雾**：有毛毛雨、小雨、阵雨或逐时降水信号，按雨雾混合/降雨低能见度解释。

算法详细演进过程见 [ALGORITHM_CHANGELOG.md](ALGORITHM_CHANGELOG.md)。

## 项目结构

```
├── ALGORITHM_CHANGELOG.md      # 算法版本演进记录
└── miniprogram/
    ├── app.js / app.json / app.wxss
    ├── utils/
    │   ├── fog-calculator.js   # 核心预测算法
    │   ├── glow-calculator.js  # 朝霞/晚霞预测算法
    │   ├── glow-map-calculator.js # 霞光地图网格与方向扇区算法
    │   ├── weather-format.js   # 页面天气展示格式工具
    │   ├── api.js              # API 调用封装
    │   └── cities.js           # 内置城市数据库
    └── pages/
        ├── index/              # 首页（城市搜索）
        ├── result/             # 预测结果
        ├── glowresult/         # 朝霞/晚霞预测结果
        ├── fogmap/             # 平流雾概率地图
        ├── glowmap/            # 霞光概率地图
        └── history/            # 历史查询
```

## 架构边界

- `fog-calculator.js` 和 `glow-calculator.js` 分别承载平流雾与霞光算法，页面只消费各自结果。
- `fogmap` 与 `glowmap` 是两个独立页面：前者只展示平流雾概率/雾型，后者只展示朝霞/晚霞概率。
- `glow-calculator.js` 使用分层云量、红光通透、几何照射、降水和云量趋势评分；几何照射使用 `D≈226×√h` 估算云底所需无云视距。
- `glow-map-calculator.js` 独立负责霞光网格、日出/日落方向扇区、远端射线扫描和地图点位概率修正，不引用平流雾算法。
- `pages/result` 只展示平流雾，`pages/glowresult` 只展示霞光，不共享页面状态。
- `app.globalData` 使用 `fogResultData` 与 `glowResultData` 分槽存储，避免旧的混合结果对象。
- `weather-format.js` 只处理坐标、风速、当前云量等展示格式，不承载预测算法。
- 首页概率地图入口按观测目标分别跳转 `fogmap` / `glowmap`，避免在同一 marker 中混合两个领域解释。

## 校准

霞光算法可使用公开报道样本回测：

```bash
node scripts/calibrate-glow.mjs
```

校准样本位于 `calibration/glow-cases.json`。其中 `observed` 记录实际报道强度，`expectedLevel` 记录在 Open-Meteo 网格数据约束下模型应达到的最低等级。

湿厚云误报边界可运行：

```bash
node scripts/check-glow-boundaries.mjs
```

边界样本位于 `calibration/glow-boundary-cases.json`，用于约束“满云、高湿、低云或降水信号”这类容易高报但实际不可看的场景。

## 本地检查

在微信开发者工具编译前，可先运行：

```bash
node scripts/check-miniprogram.mjs
```

该脚本检查 `app.json` 页面注册、页面四件套、JSON 解析和 WXML 基础闭合结构。最终仍建议用微信开发者工具编译一次，尤其是改动 WXML 后。

## 使用方式

1. 下载 [微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)
2. 导入 `miniprogram/` 目录
3. 在开发者工具中配置合法域名：
   - `https://api.open-meteo.com`
   - `https://nominatim.openstreetmap.org`
4. 编译运行

## 客服消息

首页提供「联系作者」入口，使用微信小程序 [客服消息](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/customer-message.html) 能力：用户点击后唤起客服会话页面，向小程序发送的消息会进入微信公众平台「客服消息」中。作者需在 [微信公众平台](https://mp.weixin.qq.com/) → 小程序 → 功能 → 客服 中绑定客服人员或接入第三方客服，即可接收与回复用户消息。

## 数据来源

| 服务 | 用途 | 费用 |
|------|------|------|
| [Open-Meteo](https://open-meteo.com/) | 气象数据（温度、湿度、风速等） | 免费 |
| [Nominatim](https://nominatim.openstreetmap.org/) | 地理编码（城市名 ↔ 坐标） | 免费 |

## License

MIT

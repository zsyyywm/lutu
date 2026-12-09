# 旅图 Agent 前端工程

当前目录以`旅图v1.zip`（原`旅图.zip`）的后端接入版为基础，选择性合并`旅图v2.zip`的三模式主题、二维高德足迹地图和首页样式，保留实际接口与持久化逻辑。推荐从项目根目录运行`scripts/start-local.ps1 -Build`，统一启动生产前端和Java后端；说明见[本地部署说明](../docs/本地部署说明.md)。`npm start`现在使用`server.mjs`并同源代理`/api`，支持JSON、SSE与PDF，不需要在设置页填写跨域地址。模型API Key、高德Web服务Key仍只留在后端配置中。

真实模式的打卡、照片、评分、旅行总结和自定义封面已接入后端保存，页面重开从后端恢复；演示模式继续使用localStorage。保存失败保留输入，旧浏览器记录不会自动上传。照片先压缩、上传后再保存地址；接口规则见[旅行记忆契约](../docs/前端接口与数据契约.md#旅行记忆与照片保存)。

设置页采用“通用、AI 模型、关于旅图”分类，调试功能默认收在折叠的高级设置中。“AI 模型”支持编辑本机 API 地址、密钥、模型名和启用状态，经同源 `GET/PUT /api/local-settings/model` 写入根目录 `config/local.properties`，重启规划服务后生效；该接口由 `local-model-settings.mjs` 提供，生产 Node 入口与 Vite 开发服务共用。已有密钥不回显，留空保留原值，写入前备份到忽略的 `.run/model-config-backups/`。

设置页不提供模型连通性探测按钮，进入页面、读取和保存配置均不会调用付费模型；“已配置”不代表已经通过生成、工具或图片识别测试。此次调整未进行真实连通性验证。高级设置中地图与小红书资源的主动检测入口仍会消耗相应服务额度，使用前须明确触发。

设置界面不再展示“本地版”、课程类型、示例数据切换和异常模拟入口。数据模式与演示测试能力仍保留在工程内，数据来源的实际边界仍以部署配置和展示数据说明为准；界面清理不代表示例记录转为真实出行或真实供应商结果。

「旅图 Agent」是一款面向中文旅行场景的多 Agent 智能规划与行程编辑前端工作台，采用 React + TypeScript + Vite 构建，严格对接已有 Java Gateway 后端契约与原生 TypeScript SDK，支持离线演示模式与本机真实接口模式无缝切换。

## 工程结构

```text
├── src/
│   ├── sdk/                # 原样保留的后端 TypeScript SDK（models / planEditor / client / index）
│   ├── config/             # 环境变量、数据模式与高德前端配置
│   ├── services/           # 统一数据访问协调层（真实模式委托 client.ts，演示模式委托 demoService.ts）
│   ├── demo/               # 严格遵循 models.ts 的独立演示数据与多 Agent SSE 仿真引擎
│   ├── utils/              # 中文日期、人民币估算、距离耗时、Agent 阶段与封面派生工具
│   ├── components/         # 页面与交互组件（行程列表、行程详情、地图引擎、关系图、规划表单、任务进度、建议对比、设置探测）
│   ├── assets/images/      # 本地生成的风景实景摄影资源
│   ├── App.tsx             # 桌面端左侧栏 / 手机端底部栏响应式应用壳
│   └── index.css           # Apple 风格极简浅色视觉样式与无障碍动效控制
├── vite.config.ts          # Vite 配置与 /api -> http://127.0.0.1:18080 开发代理
└── .env.example            # 环境变量模板（仅含模式、接口地址与高德前端 JS API 配置）
```

## 快速安装与启动

```bash
# 1. 安装依赖
npm install

# 2. 在线预览 / 默认开发启动（端口 3000）
npm run dev

# 3. 导出至本机对接 Java 后端推荐启动（端口 5173，自动代理 /api -> http://127.0.0.1:18080）
npm run dev:local

# 4. 类型检查与生产构建
npm run lint
npm run build
```

## 演示模式与真实接口模式切换

### 1. 环境变量配置

复制 `.env.example` 为 `.env.local`：

```env
# 演示模式：demo；真实后端模式：real
VITE_DATA_MODE="demo"

# 留空 "" 时走 Vite 的 /api 代理转发到 VITE_DEV_API_TARGET（推荐，避免跨域与重复拼接 /api）
# 如需直连后端，请填 http://127.0.0.1:18080（末尾不要加 /api）
VITE_API_BASE_URL=""
VITE_DEV_API_TARGET="http://127.0.0.1:18080"

# 可选：高德 Web 端 JS API 凭证（仅配置在前端；足迹地图缺少完整配置时展示配置提示；详情地图沿用既有备用路径）
VITE_AMAP_JS_KEY=""
VITE_AMAP_SECURITY_JS_CODE=""
```

### 2. 页面内即时切换

打开左侧导航「设置」，可在顶部直接切换「演示模式」与「真实接口模式」，并支持按需触发大模型与外部资源的连接探测。

> **安全边界说明**：大模型 API Key、高德 Web 服务 Key 与小红书 Cookie 仅保留在 Java 后端，前端不录入也不保存任何后端密钥。

## 真实联调前需在本机核对的事项

1. 启动本机 Java Gateway（监听 `http://127.0.0.1:18080`）及下游行程、资源、规划服务。
2. 如需在真实模式呈现高德地图底图，请在 `.env.local` 中填入 `VITE_AMAP_JS_KEY` 与 `VITE_AMAP_SECURITY_JS_CODE`（坐标遵循 GCJ-02 经度在前、纬度在后）。
3. 切至「真实接口模式」后，在「设置」页手动点击各项「开始探测」，核验 `TEXT / TOOLS / VISION` 与 `AMAP / XIAOHONGSHU` 的真实连通状态。
4. 实测真实 SSE 事件流（含长耗时规划、断线重连、`request_resolved` 与 `tool` 自纠事件）、真实 PDF 文件流下载以及高德 `polylines` 在实际地图底图上的绘制效果。

## v2 前端验收

设置页支持浅色、深色和跟随系统；主题保存在当前浏览器，刷新后恢复。首页足迹使用高德二维地图，城市优先读取后端`cities`，兼容旧`city`；未知城市显示未定位提示，不使用其他城市坐标。地图城市连线是旅行关系示意，不代表导航路线。缺少或加载失败时可录入浏览器 JS Key 和配套安全码；两者只保存在当前浏览器，不会修改后端资源凭证。

运行`npm test`验证任务保存、旅行记忆、主题、城市归属和同源代理。开发服务的`/tests/browser/footprint.html`是仅供授权最终验收使用的地图组件页（会加载真实高德底图）：使用合成行程与记忆、实际高德底图，不写后端或调用模型，不包含在生产入口。接入阶段使用`/tests/browser/local-backend.html`验收本地功能，该页阻止浏览器外网及后端资源转发/新AI请求。具体真实浏览器流程与未验证项见[旅图v2前端接入验收](../docs/旅图v2前端接入验收.md)。

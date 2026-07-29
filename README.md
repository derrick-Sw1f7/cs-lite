# CS-Lite | 轻量化第一人称射击联机游戏

基于 Three.js + Socket.io 的纯 Web 技术栈 FPS 竞技游戏，类 CSGO 团队死斗玩法，浏览器打开即玩。

## 技术栈

| 层级 | 技术 | 版本 |
|------|------|------|
| 前端渲染 | Three.js | 0.160.0 |
| 实时通信 | Socket.io Client | 4.7.4 |
| 后端服务 | Node.js + Express | 4.18.2 |
| 服务端通信 | Socket.io | 4.7.4 |

## 项目结构

```
cs-lite/
├── server/
│   └── server.js          # 后端主服务（房间管理、权威伤害计算、状态广播）
├── public/
│   ├── index.html         # 前端入口页面
│   ├── css/
│   │   └── style.css      # 全局样式与HUD样式
│   └── js/
│       ├── config.js      # 游戏配置（武器参数、移动参数、颜色等）
│       ├── utils.js       # 工具函数（对象池、碰撞检测、数学插值）
│       ├── audio.js       # 音频系统（Web Audio API程序化音效）
│       ├── network.js     # 网络模块（Socket.io封装、事件分发）
│       ├── map.js         # 地图生成（低多边形场景、碰撞体）
│       ├── weapons.js     # 武器系统（模型、射击、后坐力、换弹）
│       ├── player.js      # 玩家控制器（移动、视角、射线检测）
│       ├── remote-players.js # 远程玩家（插值同步、LOD）
│       ├── hud.js         # HUD界面（血量、弹药、击杀信息）
│       ├── menu.js        # 主菜单（房间创建/加入、大厅）
│       ├── game.js        # 游戏主循环（渲染、网络事件处理）
│       └── main.js        # 应用入口（模块初始化）
├── package.json
└── README.md
```

## 本地运行

### 环境要求

- Node.js >= 16.0.0
- Chrome / Edge 桌面浏览器

### 安装与启动

```bash
# 1. 进入项目目录
cd cs-lite

# 2. 安装依赖
npm install

# 3. 启动服务
npm start

# 4. 打开浏览器访问
# http://localhost:3000
```

### 多人测试

启动服务后，打开多个浏览器标签页（或不同浏览器），分别创建/加入同一房间号即可联机对战。

## 操作说明

| 按键 | 功能 |
|------|------|
| W/A/S/D | 前后左右移动 |
| 鼠标移动 | 视角转向 |
| 鼠标左键 | 射击 |
| 鼠标右键 | 狙击开镜（2倍放大） |
| Shift | 加速奔跑 |
| 空格 | 跳跃 |
| 1 / 2 / 3 | 切换武器（步枪/手枪/狙击） |
| R | 换弹 |

## 游戏规则

- **模式**：团队死斗（Team Deathmatch），红蓝两队 5v5
- **胜利条件**：先达到 50 击杀的队伍获胜
- **伤害**：头部 ×2，身体 ×1
- **复活**：死亡后 3 秒自动复活
- **保护**：出生后 3 秒无敌

## 武器参数

| 武器 | 伤害 | 弹匣 | 射速 | 特性 |
|------|------|------|------|------|
| 突击步枪 | 25 | 30发 | 100ms | 全自动，轻微后坐力 |
| 手枪 | 15 | 12发 | 200ms | 半自动，快速切换 |
| 狙击步枪 | 100 | 1发 | 1500ms | 右键开镜，头部一枪击杀 |

## 云服务部署

### 方案一：单服务器部署（推荐）

适用于 Railway / Render / 阿里云轻量服务器：

```bash
# 服务器上执行
git clone <your-repo-url>
cd cs-lite
npm install --production
PORT=80 node server/server.js
```

Express 同时托管前端静态文件和 Socket.io 服务，无需额外配置。

### 方案二：前后端分离部署

**前端**（Vercel / Netlify / GitHub Pages）：
- 将 `public/` 目录部署为静态站点
- 修改 `js/network.js` 中的 io() 连接地址为后端服务 URL：
  ```js
  this.socket = io('https://your-backend-url.com');
  ```

**后端**（Railway / Render / 任意 Node 主机）：
- 部署 `server/` + `package.json`
- 设置环境变量 `PORT`
- 确保 CORS 允许前端域名

### 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| PORT | 3000 | 服务监听端口 |

## 性能优化说明

| 优化项 | 实现方式 |
|--------|----------|
| 低多边形模型 | 所有模型程序化生成，总面数 < 5000 |
| 对象池复用 | 枪口火焰、弹道线使用 ObjectPool 避免 GC |
| 关闭阴影 | 方向光不启用 shadowMap |
| 像素比限制 | devicePixelRatio 上限 1.5 |
| 雾效裁剪 | 60m 起雾，120m 完全遮蔽 |
| 增量同步 | 服务端 50ms tick，仅广播变化状态 |
| 客户端预测 | 本地移动即时响应，服务端异步校验 |
| LOD | 远程玩家 > 30m 隐藏名字标签 |
| 零资源文件 | 音效由 Web Audio API 合成，无外部加载 |

## 后续扩展指南

### 新增武器

1. 在 `public/js/config.js` 的 `WEAPONS` 对象中添加新武器配置
2. 在 `WEAPON_SLOTS` 数组中添加对应 key
3. 在 `public/js/weapons.js` 的 `_createWeaponModels()` 中添加3D模型
4. 在 `server/server.js` 的 `CONFIG.WEAPONS` 中同步添加参数

### 新增地图

1. 在 `public/js/map.js` 中添加新的构建方法（参考 `_buildCrates()`）
2. 使用 `_addCollider()` 为新障碍物注册碰撞体
3. 修改 `server/server.js` 中的 `SPAWN_POINTS` 配置出生点

### 新增游戏模式

1. 在 `server/server.js` 中扩展房间 state 机（waiting → playing → ended）
2. 添加新的胜利条件判定逻辑
3. 前端 `game.js` 中处理新的 `game_over` 事件数据格式

### 新增音效

在 `public/js/audio.js` 中添加新的合成方法，使用 OscillatorNode + GainNode 组合。

## 依赖清单

```json
{
  "express": "^4.18.2",
  "socket.io": "^4.7.4"
}
```

前端 CDN 依赖（无需本地安装）：
- three@0.160.0
- socket.io-client@4.7.4

## License

MIT

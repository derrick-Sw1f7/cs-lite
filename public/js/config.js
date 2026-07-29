/**
 * 游戏配置模块 - 所有可调参数集中管理
 */
const GameConfig = {
  // ============ 部署配置 ============
  // 后端服务器地址（Socket.io）
  //  - null：连接同源服务器（本地开发 / 前后端一体部署，如 Render）
  //  - 字符串：前后端分离部署时填写后端地址（前端部署在 Vercel 时必填）
  //    例如：'https://cs-lite-server.onrender.com'
  SERVER_URL: null,

  // 渲染设置（矢量平涂风格，极致性能）
  RENDER: {
    FOV: 75,
    NEAR: 0.1,
    FAR: 150,           // 缩短远裁面配合雾效
    PIXEL_RATIO: Math.min(window.devicePixelRatio, 1.5),
    SHADOW_MAP: false,  // 强制关闭阴影
    ANTIALIAS: false    // 关闭抗锯齿（平涂风格无需）
  },

  // 玩家移动参数
  PLAYER: {
    HEIGHT: 1.6,          // 视角高度
    SPEED: 5,             // 基础移动速度 (m/s)
    SPRINT_MULTIPLIER: 1.6, // 冲刺倍率
    JUMP_FORCE: 7,        // 跳跃初速度
    GRAVITY: -20,         // 重力加速度
    RADIUS: 0.4,          // 碰撞半径
    MOUSE_SENSITIVITY: 0.002, // 鼠标灵敏度
    MAX_HP: 100
  },

  // 武器配置（与服务端保持一致）
  WEAPONS: {
    rifle: {
      name: '突击步枪',
      damage: 30,
      fireRate: 100,      // 射击间隔(ms)
      magSize: 30,
      reloadTime: 2200,
      auto: true,         // 全自动
      spread: 0.02,       // 弹道散布(弧度)
      recoil: 0.015,      // 后坐力
      range: 100,
      model: 'rifle'
    },
    pistol: {
      name: '手枪',
      damage: 25,
      fireRate: 200,
      magSize: 12,
      reloadTime: 1500,
      auto: false,
      spread: 0.01,
      recoil: 0.01,
      range: 60,
      model: 'pistol'
    },
    sniper: {
      name: '狙击步枪',
      damage: 115,
      fireRate: 1000,     // 1秒发射间隔
      magSize: 5,
      reloadTime: 3000,
      auto: false,
      spread: 0.001,
      recoil: 0.05,
      range: 150,
      zoomLevels: [3, 6],  // 右键循环：3倍 → 6倍 → 关
      model: 'sniper'
    }
  },

  // 武器切换顺序
  WEAPON_SLOTS: ['rifle', 'pistol', 'sniper'],

  // 投掷物配置（4=手雷 5=闪光弹）
  GRENADES: {
    he: {
      name: '高爆手雷',
      count: 2,           // 每条生命携带数量
      fuse: 1500,         // 引信时间(ms)
      radius: 8,          // 爆炸半径
      maxDamage: 90,      // 中心最大伤害（线性衰减）
      throwForce: 16,     // 投掷初速
      upForce: 4          // 上抛分量
    },
    flash: {
      name: '闪光弹',
      count: 2,
      fuse: 1700,
      radius: 30,         // 闪光影响半径（扩大）
      maxFlashDuration: 3.0, // 爆心最大致盲时长(s)，随距离递减
      throwForce: 18,
      upForce: 4.5
    }
  },

  // 网络同步
  NETWORK: {
    SEND_RATE: 50,        // 客户端发送频率(ms) - 20次/秒
    INTERPOLATION: 100,   // 远程玩家插值延迟(ms)
    MAX_DELTA: 5          // 最大允许位置偏差(防瞬移)
  },

  // 游戏规则
  RULES: {
    WIN_SCORE: 50,
    RESPAWN_TIME: 3000,
    SPAWN_PROTECTION: 3000,
    HEADSHOT_MULTIPLIER: 2
  },

  // 对象池配置
  POOL: {
    BULLET_HOLES: 30,     // 弹孔池大小
    MUZZLE_FLASHES: 10,   // 枪口火焰池
    TRACERS: 20           // 弹道线池
  },

  // 颜色配置（矢量平涂色板）
  COLORS: {
    RED_TEAM: 0xe74c3c,
    BLUE_TEAM: 0x3498db,
    GROUND: 0x3a3f47,
    WALL: 0x5a6068,
    CRATE: 0x6b7078,
    SKY: 0x1a1e24       // 深色背景突出矢量色块
  }
};

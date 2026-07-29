/**
 * 游戏主循环模块 - 同步初始化、即时进入、无加载等待
 * 所有几何体/材质/音频在页面初始化时同步预创建
 * 死亡复活无黑屏过渡，倒计时结束立即恢复操控
 */
const Game = {
  scene: null,
  camera: null,
  renderer: null,
  clock: null,
  running: false,
  animFrameId: null,

  /** 初始化渲染器（同步，无异步资源） */
  initRenderer() {
    const canvas = document.getElementById('game-canvas');

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,  // 关闭抗锯齿，矢量平涂风格无需
      powerPreference: 'high-performance',
      stencil: false,
      depth: true
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = false; // 强制关闭阴影

    // 场景 - 纯色背景，无天空盒
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a1e24);
    this.scene.fog = new THREE.Fog(0x1a1e24, 55, 100);

    // 相机
    this.camera = new THREE.PerspectiveCamera(
      GameConfig.RENDER.FOV,
      window.innerWidth / window.innerHeight,
      GameConfig.RENDER.NEAR,
      GameConfig.RENDER.FAR
    );
    this.scene.add(this.camera);

    this.clock = new THREE.Clock();

    // 窗口resize
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // 点击画布重新锁定鼠标
    canvas.addEventListener('click', () => {
      if (this.running && !PlayerController.isLocked) {
        PlayerController.requestLock();
      }
    });
  },

  /** 同步初始化所有子系统（无异步加载） */
  initSystems() {
    GameMap.build(this.scene);
    PlayerController.init(this.camera);
    WeaponSystem.init(this.scene, this.camera);
    RemotePlayers.init(this.scene);
    GrenadeSystem.init(this.scene, this.camera);
    HUD.init();

    // 预渲染一帧确保GPU编译shader完成（避免首帧卡顿）
    this.renderer.render(this.scene, this.camera);
  },

  /** 注册网络事件 */
  bindNetworkEvents() {
    Network.on('state_update', (data) => {
      RemotePlayers.updateFromServer(data.players);
      HUD.updateScore(data.scores.red, data.scores.blue);
    });

    Network.on('take_damage', (data) => {
      PlayerController.hp = data.hp;
      HUD.updateHP(data.hp);
      AudioSystem.playDamage();
      if (data.hp <= 0) {
        this._onLocalDeath();
      }
    });

    Network.on('hit_confirm', (data) => {
      HUD.showHitMarker(data.isHeadshot);
      AudioSystem.playHit(data.isHeadshot);
      if (data.killed) AudioSystem.playKill();
    });

    Network.on('kill_event', (data) => {
      HUD.addKillFeed(data.attacker, data.victim, data.weapon, data.isHeadshot);
      if (data.attacker.id === Network.playerId) {
        HUD.showKillPopup(data.victim.name, data.isHeadshot);
      }
    });

    Network.on('player_respawn', (data) => {
      if (data.id === Network.playerId) {
        this._onLocalRespawn(data);
      }
    });

    Network.on('game_over', (data) => {
      this.running = false;
      Menu.showResult(data);
    });

    Network.on('player_left', (data) => {
      RemotePlayers.remove(data.id);
    });

    // 投掷物事件
    Network.on('grenade_thrown', (data) => GrenadeSystem.onGrenadeThrown(data));
    Network.on('explosion', (data) => GrenadeSystem.onExplosion(data));
  },

  /** 本地死亡 - 无黑屏，仅显示倒计时覆盖层 */
  _onLocalDeath() {
    PlayerController.die();
    HUD.updateHP(0);
    Menu.showDeath();
  },

  /** 本地复活 - 立即恢复操控，无过渡动画 */
  _onLocalRespawn(data) {
    PlayerController.spawn(data.pos, PlayerController.team);
    HUD.updateHP(100);
    HUD.hideDeath();
    Menu.hideDeath();
    // 立即恢复操控，无等待
    PlayerController.requestLock();
  },

  /** 开始游戏 - 1秒内完成角色生成并解锁全部操控 */
  start() {
    Menu.enterGame();
    this.running = true;

    // 强制刷新渲染器尺寸（canvas 从 hidden 变为可见后确保尺寸正确）
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();

    // 立即设置出生点（使用服务端分配的队伍）
    const myTeam = PlayerController.team || 'red';
    const spawnPoints = myTeam === 'red'
      ? { x: -40, y: GameConfig.PLAYER.HEIGHT, z: -40 }
      : { x: 40, y: GameConfig.PLAYER.HEIGHT, z: 40 };

    PlayerController.spawn(spawnPoints, myTeam);

    // 武器立即就绪（无切换动画）
    WeaponSystem.equip('rifle', true);

    // 启动渲染循环
    if (!this.animFrameId) {
      this._loop();
    }
  },

  /** 主渲染循环 */
  _loop() {
    this.animFrameId = requestAnimationFrame(() => this._loop());

    const delta = Math.min(this.clock.getDelta(), 0.05);

    if (this.running) {
      PlayerController.update(delta);
      WeaponSystem.applyRecoil(delta);
      RemotePlayers.update(delta);
      GrenadeSystem.update(delta);
      HUD.updateFrame();
      HUD.updateHP(PlayerController.hp);
    }

    this.renderer.render(this.scene, this.camera);
  },

  /** 停止游戏 */
  stop() {
    this.running = false;
    GrenadeSystem.clearAll();
  }
};

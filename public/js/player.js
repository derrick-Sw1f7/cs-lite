/**
 * 玩家控制器模块 - 第一人称移动、视角、跳跃、碰撞
 * 客户端预测 + 服务端校验架构
 */
const PlayerController = {
  camera: null,
  position: new THREE.Vector3(0, 1.6, 0),
  velocity: new THREE.Vector3(0, 0, 0),
  rotation: { x: 0, y: 0 },  // pitch, yaw

  // 输入状态
  keys: {},
  mouseDown: false,
  rightMouseDown: false,
  isLocked: false,

  // 状态
  isGrounded: true,
  isSprinting: false,
  hp: 100,
  alive: true,
  team: 'red',
  spawnTime: 0,

  // 网络同步节流
  lastSendTime: 0,

  /** 初始化控制器 */
  init(camera) {
    this.camera = camera;
    this._bindEvents();
  },

  /** 绑定输入事件 */
  _bindEvents() {
    // 键盘
    document.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;

      // 武器切换
      if (e.code === 'Digit1') WeaponSystem.switchTo(0);
      if (e.code === 'Digit2') WeaponSystem.switchTo(1);
      if (e.code === 'Digit3') WeaponSystem.switchTo(2);
      if (e.code === 'KeyR') WeaponSystem.reload();

      // 投掷物（4=手雷 5=闪光弹）
      if (e.code === 'Digit4') GrenadeSystem.throwGrenade('he');
      if (e.code === 'Digit5') GrenadeSystem.throwGrenade('flash');
    });

    document.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    // 鼠标移动（Pointer Lock）
    document.addEventListener('mousemove', (e) => {
      if (!this.isLocked || !this.alive) return;

      const sens = GameConfig.PLAYER.MOUSE_SENSITIVITY;
      this.rotation.y -= e.movementX * sens;
      this.rotation.x -= e.movementY * sens;

      // 限制俯仰角 ±89度
      this.rotation.x = Utils.clamp(this.rotation.x, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
    });

    // 鼠标按键
    document.addEventListener('mousedown', (e) => {
      if (!this.isLocked || !this.alive) return;
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) {
        this.rightMouseDown = true;
        // 狙击枪：右键单击循环切换倍率（3x → 6x → 关）
        WeaponSystem.cycleScope();
      }
    });

    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rightMouseDown = false;
    });

    // 右键菜单禁用
    document.addEventListener('contextmenu', (e) => e.preventDefault());

    // Pointer Lock 状态变化
    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement !== null;
      if (!this.isLocked) {
        this.mouseDown = false;
        this.rightMouseDown = false;
      }
    });
  },

  /** 请求鼠标锁定 */
  requestLock() {
    const canvas = document.getElementById('game-canvas');
    canvas.requestPointerLock();
  },

  /** 每帧更新（核心物理循环） */
  update(delta) {
    if (!this.alive) return;

    const speed = GameConfig.PLAYER.SPEED;
    this.isSprinting = this.keys['ShiftLeft'] || this.keys['ShiftRight'];
    const currentSpeed = speed * (this.isSprinting ? GameConfig.PLAYER.SPRINT_MULTIPLIER : 1);

    // 计算移动方向（基于视角朝向）
    const forward = new THREE.Vector3(
      -Math.sin(this.rotation.y),
      0,
      -Math.cos(this.rotation.y)
    ).normalize();

    const right = new THREE.Vector3(
      Math.cos(this.rotation.y),
      0,
      -Math.sin(this.rotation.y)
    ).normalize();

    // WASD输入合成
    const moveDir = new THREE.Vector3(0, 0, 0);
    if (this.keys['KeyW']) moveDir.add(forward);
    if (this.keys['KeyS']) moveDir.sub(forward);
    if (this.keys['KeyD']) moveDir.add(right);
    if (this.keys['KeyA']) moveDir.sub(right);

    if (moveDir.length() > 0) {
      moveDir.normalize();
      this.velocity.x = moveDir.x * currentSpeed;
      this.velocity.z = moveDir.z * currentSpeed;
    } else {
      // 摩擦力减速
      this.velocity.x *= 0.85;
      this.velocity.z *= 0.85;
    }

    // 跳跃
    if (this.keys['Space'] && this.isGrounded) {
      this.velocity.y = GameConfig.PLAYER.JUMP_FORCE;
      this.isGrounded = false;
    }

    // 重力
    this.velocity.y += GameConfig.PLAYER.GRAVITY * delta;

    // 应用速度
    this.position.x += this.velocity.x * delta;
    this.position.y += this.velocity.y * delta;
    this.position.z += this.velocity.z * delta;

    // 地面检测
    const groundH = GameMap.getGroundHeight(this.position.x, this.position.z);
    const floorY = groundH + GameConfig.PLAYER.HEIGHT;

    if (this.position.y <= floorY) {
      this.position.y = floorY;
      this.velocity.y = 0;
      this.isGrounded = true;
    }

    // 碰撞检测与修正
    const resolved = GameMap.resolveCollision(
      this.position.x, this.position.y, this.position.z,
      GameConfig.PLAYER.RADIUS
    );
    this.position.x = resolved.x;
    this.position.z = resolved.z;

    // 更新相机位置和旋转
    this.camera.position.copy(this.position);
    this.camera.rotation.set(0, 0, 0);
    this.camera.rotateY(this.rotation.y);
    this.camera.rotateX(this.rotation.x);

    // 射击处理
    this._handleShooting();

    // 网络同步（节流 20次/秒）
    const now = performance.now();
    if (now - this.lastSendTime > GameConfig.NETWORK.SEND_RATE) {
      this.lastSendTime = now;
      Network.sendMove(
        { x: this.position.x, y: this.position.y, z: this.position.z },
        { x: this.rotation.x, y: this.rotation.y }
      );
    }
  },

  /** 射击处理 */
  _handleShooting() {
    const config = GameConfig.WEAPONS[WeaponSystem.currentWeapon];

    // 半自动武器：只在按下瞬间触发
    if (!config.auto && this.mouseDown && this._lastMouseState) return;
    this._lastMouseState = this.mouseDown;

    if (!this.mouseDown) return;
    if (!WeaponSystem.canShoot()) return;

    // 执行射击
    WeaponSystem.shoot();

    // 狙击枪发射后自动取消开镜（拉栓动作）
    if (WeaponSystem.currentWeapon === 'sniper' && WeaponSystem.isScoped) {
      WeaponSystem.closeScope();
    }

    // 弹夹打空后自动换弹
    if (WeaponSystem.ammo[WeaponSystem.currentWeapon] <= 0) {
      WeaponSystem.reload();
    }

    // 射线检测命中
    const hitResult = this._raycast();

    // 上报服务端
    if (hitResult.targetId) {
      Network.sendShoot(WeaponSystem.currentWeapon, hitResult.targetId, hitResult.zone);
    } else {
      Network.sendShoot(WeaponSystem.currentWeapon, null, null);
    }

    // 弹道线特效
    const from = this.camera.position.clone();
    const to = hitResult.point || from.clone().add(this._getShootDir().multiplyScalar(config.range));
    WeaponSystem.spawnTracer(from, to);
  },

  /** 获取射击方向（含散布） */
  _getShootDir() {
    const config = GameConfig.WEAPONS[WeaponSystem.currentWeapon];
    const dir = new THREE.Vector3(0, 0, -1);
    dir.applyQuaternion(this.camera.quaternion);

    // 添加散布
    const spread = config.spread * (this.isSprinting ? 2 : 1);
    dir.x += Utils.randomRange(-spread, spread);
    dir.y += Utils.randomRange(-spread, spread);
    dir.z += Utils.randomRange(-spread, spread);
    dir.normalize();

    return dir;
  },

  /** 射线检测 - 检测命中远程玩家或地图 */
  _raycast() {
    const origin = this.camera.position.clone();
    const direction = this._getShootDir();
    const config = GameConfig.WEAPONS[WeaponSystem.currentWeapon];
    const maxDist = config.range;

    let closestDist = maxDist;
    let hitPoint = null;
    let targetId = null;
    let zone = 'body';

    // 检测远程玩家（简化为球体碰撞）
    // 注意：rp.position 是脚底位置（服务端pos减去了PLAYER.HEIGHT）
    // 碰撞球必须与可见模型对齐：躯干中心 y+1.0，头部 y+1.6
    const remotePlayers = RemotePlayers.getAll();
    for (const [id, rp] of remotePlayers) {
      if (!rp.alive) continue;
      if (rp.team === this.team) continue; // 不打队友（可选）

      // 躯干检测（球体 r=0.45，中心在脚底上方1.0 = 躯干中心）
      const bodyPos = rp.position.clone();
      bodyPos.y += 1.0;
      const bodyHit = this._raySphere(origin, direction, bodyPos, 0.45);
      if (bodyHit && bodyHit < closestDist) {
        closestDist = bodyHit;
        hitPoint = origin.clone().add(direction.clone().multiplyScalar(bodyHit));
        targetId = id;
        zone = 'body';
      }

      // 头部检测（球体 r=0.28，中心在脚底上方1.6 = 头部位置）
      const headPos = rp.position.clone();
      headPos.y += 1.6;
      const headHit = this._raySphere(origin, direction, headPos, 0.28);
      if (headHit && headHit < closestDist) {
        closestDist = headHit;
        hitPoint = origin.clone().add(direction.clone().multiplyScalar(headHit));
        targetId = id;
        zone = 'head';
      }
    }

    // 检测地图碰撞体
    for (const col of GameMap.colliders) {
      const t = col.rayIntersect(origin, direction, closestDist);
      if (t !== null && t < closestDist) {
        closestDist = t;
        hitPoint = origin.clone().add(direction.clone().multiplyScalar(t));
        targetId = null;
        zone = null;
      }
    }

    return { targetId, zone, point: hitPoint, distance: closestDist };
  },

  /** 射线与球体相交检测 */
  _raySphere(origin, dir, center, radius) {
    const oc = origin.clone().sub(center);
    const b = oc.dot(dir);
    const c = oc.dot(oc) - radius * radius;
    const disc = b * b - c;

    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t > 0 ? t : null;
  },

  /** 设置出生位置 */
  spawn(pos, team) {
    this.position.set(pos.x, pos.y, pos.z);
    this.velocity.set(0, 0, 0);
    this.team = team;
    this.hp = 100;
    this.alive = true;
    this.spawnTime = Date.now();
    WeaponSystem.resetAmmo();
    GrenadeSystem.reset();
  },

  /** 玩家死亡 */
  die() {
    this.alive = false;
    this.mouseDown = false;
    WeaponSystem.closeScope();
  },

  /** 是否处于出生保护 */
  isProtected() {
    return Date.now() - this.spawnTime < GameConfig.RULES.SPAWN_PROTECTION;
  }
};

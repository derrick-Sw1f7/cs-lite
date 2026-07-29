/**
 * 投掷物系统 - 高爆手雷 / 闪光弹
 * 物理模拟（重力+弹跳）+ 爆炸特效 + 闪光致盲
 * 伤害由投掷者客户端计算命中并上报，服务端权威应用
 */
const GrenadeSystem = {
  scene: null,
  camera: null,
  grenades: [],       // 飞行中的投掷物
  effects: [],        // 爆炸特效
  counts: { he: 0, flash: 0 },
  flashOverlay: null,
  flashTimer: null,

  init(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.flashOverlay = document.getElementById('flash-overlay');
  },

  /** 重置投掷物数量（出生/复活时调用） */
  reset() {
    this.counts.he = GameConfig.GRENADES.he.count;
    this.counts.flash = GameConfig.GRENADES.flash.count;
    this.clearAll();
    if (typeof HUD !== 'undefined') HUD.updateGrenades();
  },

  /** 清除所有投掷物与特效（退出游戏时调用） */
  clearAll() {
    this.grenades.forEach(g => this.scene.remove(g.mesh));
    this.grenades = [];
    this.effects.forEach(e => {
      this.scene.remove(e.mesh);
      e.mesh.geometry.dispose();
      e.mesh.material.dispose();
    });
    this.effects = [];
  },

  /** 投掷手雷/闪光弹（4=he 5=flash） */
  throwGrenade(type) {
    if (!PlayerController.alive || !PlayerController.isLocked) return;
    const cfg = GameConfig.GRENADES[type];
    if (!cfg) return;

    if (this.counts[type] <= 0) {
      AudioSystem.playEmpty();
      return;
    }
    this.counts[type]--;
    HUD.updateGrenades();

    // 出生位置：相机前下方
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const pos = this.camera.position.clone().add(dir.clone().multiplyScalar(0.6));
    pos.y -= 0.15;

    // 初速度：向前 + 上抛
    const vel = dir.clone().multiplyScalar(cfg.throwForce);
    vel.y += cfg.upForce;

    this._spawnGrenade(type, pos, vel, true);
    Network.sendGrenadeThrow(
      type,
      { x: pos.x, y: pos.y, z: pos.z },
      { x: vel.x, y: vel.y, z: vel.z }
    );
    AudioSystem.playThrow();
  },

  /** 生成投掷物实体 */
  _spawnGrenade(type, pos, vel, isMine) {
    const cfg = GameConfig.GRENADES[type];
    const color = type === 'he' ? 0x4a6b3a : 0xc8ccd0;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 8, 6),
      new THREE.MeshBasicMaterial({ color })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);

    this.grenades.push({
      type, mesh, isMine,
      pos: pos.clone(),
      vel: vel.clone(),
      fuse: cfg.fuse / 1000
    });
  },

  /** 服务端广播：其他玩家投掷（本地模拟视觉） */
  onGrenadeThrown(data) {
    if (data.throwerId === Network.playerId) return;
    this._spawnGrenade(
      data.type,
      new THREE.Vector3(data.pos.x, data.pos.y, data.pos.z),
      new THREE.Vector3(data.vel.x, data.vel.y, data.vel.z),
      false
    );
  },

  /** 服务端广播：爆炸（权威特效触发点） */
  onExplosion(data) {
    const pos = new THREE.Vector3(data.pos.x, data.pos.y, data.pos.z);
    this._removeGrenadesNear(pos, 3);

    if (data.type === 'he') {
      this._spawnExplosion(pos);
      AudioSystem.playExplosion();
    } else if (data.type === 'flash') {
      this._applyFlash(pos);
      AudioSystem.playFlashbang();
    }
  },

  /** 每帧物理更新 */
  update(delta) {
    const GRAVITY = 20;
    const GROUND_Y = 0.12;
    const BOUNDS = 48; // 地图边界（围栏在±49）

    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= delta;

      // 重力 + 位移
      g.vel.y -= GRAVITY * delta;
      g.pos.add(g.vel.clone().multiplyScalar(delta));

      // 地面弹跳（阻尼）
      if (g.pos.y < GROUND_Y) {
        g.pos.y = GROUND_Y;
        g.vel.y = -g.vel.y * 0.4;
        g.vel.x *= 0.7;
        g.vel.z *= 0.7;
      }

      // 边界反弹
      if (g.pos.x > BOUNDS) { g.pos.x = BOUNDS; g.vel.x = -Math.abs(g.vel.x) * 0.5; }
      if (g.pos.x < -BOUNDS) { g.pos.x = -BOUNDS; g.vel.x = Math.abs(g.vel.x) * 0.5; }
      if (g.pos.z > BOUNDS) { g.pos.z = BOUNDS; g.vel.z = -Math.abs(g.vel.z) * 0.5; }
      if (g.pos.z < -BOUNDS) { g.pos.z = -BOUNDS; g.vel.z = Math.abs(g.vel.z) * 0.5; }

      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += delta * 8;
      g.mesh.rotation.z += delta * 6;

      // 引信到期
      if (g.fuse <= 0) {
        this.scene.remove(g.mesh);
        g.mesh.geometry.dispose();
        g.mesh.material.dispose();
        this.grenades.splice(i, 1);

        // 自己的雷：上报引爆（伤害+特效由服务端广播）
        if (g.isMine) this._detonate(g);
      }
    }

    this._updateEffects(delta);
  },

  /** 自己的手雷引爆：计算范围伤害并上报服务端 */
  _detonate(g) {
    const pos = { x: g.pos.x, y: g.pos.y, z: g.pos.z };

    if (g.type === 'he') {
      const cfg = GameConfig.GRENADES.he;
      const hits = [];
      for (const [id, rp] of RemotePlayers.getAll()) {
        if (!rp.alive || rp.team === PlayerController.team) continue;
        const bodyPos = rp.position.clone();
        bodyPos.y += 1.0; // 躯干中心
        const dist = g.pos.distanceTo(bodyPos);
        if (dist < cfg.radius) {
          const damage = Math.round(cfg.maxDamage * (1 - dist / cfg.radius));
          if (damage > 0) hits.push({ targetId: id, damage });
        }
      }
      Network.sendGrenadeExplode('he', pos, hits);
    } else {
      Network.sendGrenadeExplode('flash', pos, []);
    }
  },

  /** 爆炸视觉特效（膨胀球体） */
  _spawnExplosion(pos) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xff8c3a, transparent: true, opacity: 0.9 })
    );
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.effects.push({
      mesh,
      life: 0.45,
      maxLife: 0.45,
      maxScale: GameConfig.GRENADES.he.radius
    });
  },

  _updateEffects(delta) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= delta;
      const t = 1 - e.life / e.maxLife;
      e.mesh.scale.setScalar(0.5 + t * e.maxScale);
      e.mesh.material.opacity = 0.9 * (1 - t);
      if (e.life <= 0) {
        this.scene.remove(e.mesh);
        e.mesh.geometry.dispose();
        e.mesh.material.dispose();
        this.effects.splice(i, 1);
      }
    }
  },

  /** 闪光致盲（根据自身与爆点的距离+朝向计算） */
  _applyFlash(pos) {
    const cfg = GameConfig.GRENADES.flash;
    const dist = this.camera.position.distanceTo(pos);
    if (dist > cfg.radius) return;

    // 朝向判定：视线与爆点方向的夹角
    const toFlash = pos.clone().sub(this.camera.position).normalize();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const dot = forward.dot(toFlash);

    // 距离系数：线性衰减，越近致盲越久（爆心=1，边缘=0）
    const distFactor = 1 - dist / cfg.radius;
    // 朝向系数：正视全效果，背身大幅减弱
    const facingFactor = dot > 0.6 ? 1.0 : 0.35;
    const strength = distFactor * facingFactor;

    if (strength < 0.05) return;

    // 致盲时长随距离缩放：爆心最长（3s），随距离线性递减
    const duration = cfg.maxFlashDuration * strength;
    this._showFlash(Math.min(1, strength * 1.4), duration);
  },

  /** 显示白屏闪光并渐隐 */
  _showFlash(opacity, duration) {
    const el = this.flashOverlay;
    if (!el) return;
    clearTimeout(this.flashTimer);
    el.style.transition = 'none';
    el.style.opacity = opacity;
    el.classList.remove('hidden');
    el.offsetHeight; // 强制reflow
    el.style.transition = `opacity ${duration}s linear`;
    el.style.opacity = 0;
    this.flashTimer = setTimeout(() => el.classList.add('hidden'), duration * 1000);
  },

  /** 清理爆点附近的投掷物模型 */
  _removeGrenadesNear(pos, radius) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      if (this.grenades[i].pos.distanceTo(pos) < radius) {
        this.scene.remove(this.grenades[i].mesh);
        this.grenades[i].mesh.geometry.dispose();
        this.grenades[i].mesh.material.dispose();
        this.grenades.splice(i, 1);
      }
    }
  }
};

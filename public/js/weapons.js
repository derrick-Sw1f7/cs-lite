/**
 * 武器系统模块 - 矢量低多边形枪械模型 + 几何体位移动画
 * 全部由 Three.js 基础几何体拼接，无外部模型/动画资源
 * 后坐力/换弹/切换动画均通过 position/rotation 补间实现
 */
const WeaponSystem = {
  scene: null,
  camera: null,
  currentWeapon: 'rifle',
  weapons: {},
  ammo: {},
  isReloading: false,
  reloadTimer: null,
  reloadAnimId: null,
  lastShotTime: 0,
  isScoped: false,
  scopeLevel: 0,  // 0=关, 1=3倍, 2=6倍
  recoilOffset: 0,
  muzzlePool: null,
  tracerPool: null,

  // 切换动画状态
  switchAnim: null,   // { type: 'out'|'in', weapon, progress }
  switchTarget: null,

  /** 初始化武器系统 */
  init(scene, camera) {
    this.scene = scene;
    this.camera = camera;

    Object.keys(GameConfig.WEAPONS).forEach(key => {
      this.ammo[key] = GameConfig.WEAPONS[key].magSize;
    });

    this._createWeaponModels();
    this._initPools();

    // 初始化时静默设置默认武器，不触发动画和网络请求
    this.currentWeapon = 'rifle';
    this.weapons.rifle.visible = true;
  },

  /** 矢量枪械模型 - 几何体拼接，辨识度明确 */
  _createWeaponModels() {
    // 统一平涂材质（无光照 MeshBasicMaterial）
    // 颜色需明显亮于场景背景(0x1a1e24)以确保第一人称可见
    const dark = new THREE.MeshBasicMaterial({ color: 0x4a4e56 });
    const mid = new THREE.MeshBasicMaterial({ color: 0x6a707a });
    const accent = new THREE.MeshBasicMaterial({ color: 0x8a9099 });
    const mag = new THREE.MeshBasicMaterial({ color: 0x3a3e44 });
    const sight = new THREE.MeshBasicMaterial({ color: 0x44ff44 });
    const grip = new THREE.MeshBasicMaterial({ color: 0x5c4a3a });

    // ===== 突击步枪 =====
    const rifle = new THREE.Group();
    // 枪身主体
    const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.065, 0.52), dark);
    // 枪管（细长圆柱）
    const rBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.32, 5), mid);
    rBarrel.rotation.x = Math.PI / 2;
    rBarrel.position.set(0, 0.005, -0.4);
    // 护木
    const rHand = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.05, 0.18), accent);
    rHand.position.set(0, -0.005, -0.22);
    // 弹匣（弧形用倾斜方块模拟）
    const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.05), mag);
    rMag.position.set(0, -0.09, 0.04);
    rMag.rotation.x = 0.15;
    rMag.name = 'magazine';
    rMag.userData.baseY = -0.09;
    // 枪托
    const rStock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.075, 0.16), dark);
    rStock.position.set(0, -0.005, 0.33);
    // 瞄具（小方块 + 绿色准星点）
    const rSight = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.025, 0.06), mid);
    rSight.position.set(0, 0.045, -0.05);
    const rDot = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.006), sight);
    rDot.position.set(0, 0.06, -0.05);
    rifle.add(rBody, rBarrel, rHand, rMag, rStock, rSight, rDot);
    rifle.position.set(0.28, -0.22, -0.45);
    rifle.visible = false;

    // ===== 手枪 =====
    const pistol = new THREE.Group();
    // 套筒
    const pSlide = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.042, 0.22), dark);
    // 枪管
    const pBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.08, 5), mid);
    pBarrel.rotation.x = Math.PI / 2;
    pBarrel.position.set(0, 0.005, -0.14);
    // 握把
    const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.1, 0.04), grip);
    pGrip.position.set(0, -0.065, 0.06);
    pGrip.rotation.x = 0.25;
    // 弹匣
    const pMag = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.07, 0.03), mag);
    pMag.position.set(0, -0.06, 0.055);
    pMag.name = 'magazine';
    pMag.userData.baseY = -0.06;
    // 扳机护圈
    const pGuard = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.03, 0.04), mid);
    pGuard.position.set(0, -0.035, 0.01);
    pistol.add(pSlide, pBarrel, pGrip, pMag, pGuard);
    pistol.position.set(0.24, -0.24, -0.4);
    pistol.visible = false;

    // ===== 狙击步枪 =====
    const sniper = new THREE.Group();
    // 长枪身
    const sBody = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.72), dark);
    // 长枪管
    const sBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.013, 0.45, 5), mid);
    sBarrel.rotation.x = Math.PI / 2;
    sBarrel.position.set(0, 0.005, -0.55);
    // 瞄准镜（圆柱体）
    const sScope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 6), accent);
    sScope.rotation.x = Math.PI / 2;
    sScope.position.set(0, 0.055, -0.08);
    // 镜片（发光色）
    const sLens = new THREE.Mesh(new THREE.CircleGeometry(0.018, 6), sight);
    sLens.position.set(0, 0.055, -0.16);
    // 枪托（厚实）
    const sStock = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.09, 0.22), dark);
    sStock.position.set(0, -0.01, 0.42);
    // 弹匣
    const sMag = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.1, 0.06), mag);
    sMag.position.set(0, -0.07, 0.08);
    sMag.name = 'magazine';
    sMag.userData.baseY = -0.07;
    // 两脚架（简化）
    const sBipod = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.008, 0.008), mid);
    sBipod.position.set(0, -0.04, -0.3);
    sniper.add(sBody, sBarrel, sScope, sLens, sStock, sMag, sBipod);
    sniper.position.set(0.28, -0.22, -0.45);
    sniper.visible = false;

    this.weapons = { rifle, pistol, sniper };
    this.camera.add(rifle, pistol, sniper);

    // 确保默认武器立即可见
    rifle.visible = true;
  },

  /** 初始化特效对象池 */
  _initPools() {
    this.muzzlePool = new ObjectPool(
      () => {
        const geo = new THREE.SphereGeometry(0.04, 3, 3);
        const mat = new THREE.MeshBasicMaterial({ color: 0xffcc00, transparent: true });
        const mesh = new THREE.Mesh(geo, mat);
        this.scene.add(mesh);
        return mesh;
      },
      (obj) => { obj.material.opacity = 1; },
      GameConfig.POOL.MUZZLE_FLASHES
    );

    this.tracerPool = new ObjectPool(
      () => {
        const geo = new THREE.BufferGeometry();
        const positions = new Float32Array(6);
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const mat = new THREE.LineBasicMaterial({ color: 0xffff66, transparent: true, opacity: 0.7 });
        const line = new THREE.Line(geo, mat);
        this.scene.add(line);
        return line;
      },
      (obj) => { obj.material.opacity = 0.7; },
      GameConfig.POOL.TRACERS
    );
  },

  /** 装备武器（带淡入淡出切换动画） */
  equip(weaponKey, instant) {
    if (!this.weapons[weaponKey]) return;

    if (instant) {
      // 立即切换：清除残留动画，直接显示目标武器
      this.switchAnim = null;
      this.switchTarget = null;
      Object.values(this.weapons).forEach(w => { w.visible = false; w.position.y = this._baseY(w); w.rotation.x = 0; });
      this.currentWeapon = weaponKey;
      this.weapons[weaponKey].visible = true;
      if (this.isScoped) this.closeScope();
      Network.sendSwitchWeapon(weaponKey);
      return;
    }

    // 淡出当前 → 淡入新武器
    const prev = this.currentWeapon;
    this.switchTarget = weaponKey;

    if (this.switchAnim) return; // 防止连续切换冲突

    this.switchAnim = { phase: 'out', progress: 0, prev, next: weaponKey };

    if (this.isScoped) this.closeScope();
    Network.sendSwitchWeapon(weaponKey);
  },

  /** 获取武器基准Y位置 */
  _baseY(w) {
    if (w === this.weapons.pistol) return -0.24;
    return -0.22;
  },

  /** 切换武器（数字键） */
  switchTo(slot) {
    const weaponKey = GameConfig.WEAPON_SLOTS[slot];
    if (weaponKey && weaponKey !== this.currentWeapon) {
      if (this.isReloading) this.cancelReload();
      this.equip(weaponKey);
    }
  },

  /** 射击判定 */
  canShoot() {
    const config = GameConfig.WEAPONS[this.currentWeapon];
    const now = performance.now();
    if (this.isReloading) return false;
    if (this.switchAnim) return false;
    if (this.ammo[this.currentWeapon] <= 0) {
      AudioSystem.playEmpty();
      return false;
    }
    if (now - this.lastShotTime < config.fireRate) return false;
    return true;
  },

  /** 执行射击 */
  shoot() {
    const config = GameConfig.WEAPONS[this.currentWeapon];
    this.lastShotTime = performance.now();
    this.ammo[this.currentWeapon]--;
    this.recoilOffset += config.recoil;
    AudioSystem.playShoot(this.currentWeapon);
    this._spawnMuzzleFlash();

    // 射击时枪身后退动画（几何体位移）
    const weapon = this.weapons[this.currentWeapon];
    if (weapon) {
      weapon.position.z += 0.03;
    }
    return true;
  },

  /** 每帧更新：后坐力恢复 + 切换动画 + 换弹动画 + 呼吸 */
  applyRecoil(delta) {
    // 后坐力恢复
    if (this.recoilOffset > 0) {
      this.camera.rotation.x += this.recoilOffset * 0.5;
      this.recoilOffset = Math.max(0, this.recoilOffset - delta * 3);
    }

    const weapon = this.weapons[this.currentWeapon];
    if (!weapon) return;

    // 枪身射击后复位（弹性回位）
    const baseZ = -0.45;
    if (weapon.position.z > baseZ) {
      weapon.position.z = Math.max(baseZ, weapon.position.z - delta * 0.8);
    }

    // 呼吸微动
    const time = performance.now() * 0.001;
    const baseY = this._baseY(weapon);
    if (!this.isReloading && !this.switchAnim) {
      weapon.position.y = baseY + Math.sin(time * 1.8) * 0.002;
      weapon.rotation.x = Math.sin(time * 1.2) * 0.003;
    }

    // 切换动画更新
    this._updateSwitchAnim(delta);
  },

  /** 切换动画逻辑（淡出下降 → 淡入上升） */
  _updateSwitchAnim(delta) {
    if (!this.switchAnim) return;
    const anim = this.switchAnim;
    const speed = 8; // 动画速度（越大越快）

    anim.progress += delta * speed;

    if (anim.phase === 'out') {
      // 当前武器下降淡出
      const w = this.weapons[anim.prev];
      if (w) {
        w.position.y = this._baseY(w) - anim.progress * 0.3;
        if (anim.progress >= 1) {
          w.visible = false;
          w.position.y = this._baseY(w);
          anim.phase = 'in';
          anim.progress = 0;
          this.currentWeapon = anim.next;
          const nw = this.weapons[anim.next];
          nw.visible = true;
          nw.position.y = this._baseY(nw) - 0.3;
        }
      }
    } else if (anim.phase === 'in') {
      // 新武器上升淡入
      const w = this.weapons[anim.next];
      if (w) {
        const targetY = this._baseY(w);
        w.position.y = targetY - 0.3 + anim.progress * 0.3;
        if (anim.progress >= 1) {
          w.position.y = targetY;
          this.switchAnim = null;
        }
      }
    }
  },

  /** 换弹（含弹匣插拔位移动画） */
  reload() {
    const config = GameConfig.WEAPONS[this.currentWeapon];
    if (this.isReloading) return;
    if (this.ammo[this.currentWeapon] >= config.magSize) return;
    if (this.switchAnim) return;

    this.isReloading = true;
    AudioSystem.playReload();
    Network.sendReload(this.currentWeapon);

    // 启动换弹几何体动画
    this._startReloadAnim(config.reloadTime);

    this.reloadTimer = setTimeout(() => {
      this.ammo[this.currentWeapon] = config.magSize;
      this.isReloading = false;
      this.reloadTimer = null;
    }, config.reloadTime);
  },

  /** 换弹动画：弹匣下移 → 停顿 → 弹匣归位 + 枪身复位（增强视觉反馈） */
  _startReloadAnim(duration) {
    const weapon = this.weapons[this.currentWeapon];
    if (!weapon) return;

    // 找到弹匣子对象
    let magMesh = null;
    weapon.traverse(child => {
      if (child.name === 'magazine') magMesh = child;
    });

    const startTime = performance.now();
    const magBaseY = magMesh ? magMesh.position.y : 0;
    const baseY = this._baseY(weapon);

    const animate = () => {
      if (!this.isReloading) {
        // 被取消时立即复位
        if (magMesh) { magMesh.position.y = magBaseY; }
        weapon.rotation.x = 0;
        weapon.position.y = baseY;
        return;
      }

      const elapsed = performance.now() - startTime;
      const t = Math.min(elapsed / duration, 1);

      if (t < 0.2) {
        // 阶段1：枪身倾斜下移（准备拔弹匣）
        const p = t / 0.2;
        weapon.rotation.x = p * 0.35;
        weapon.position.y = baseY - p * 0.06;
        if (magMesh) magMesh.position.y = magBaseY - p * 0.14;
      } else if (t < 0.4) {
        // 阶段2：弹匣完全拔出 + 停顿
        weapon.rotation.x = 0.35;
        weapon.position.y = baseY - 0.06;
        if (magMesh) magMesh.position.y = magBaseY - 0.14;
      } else if (t < 0.6) {
        // 阶段3：新弹匣插入
        const p = (t - 0.4) / 0.2;
        if (magMesh) magMesh.position.y = magBaseY - 0.14 + p * 0.14;
        weapon.rotation.x = 0.35 - p * 0.1;
      } else if (t < 0.8) {
        // 阶段4：枪身回正
        const p = (t - 0.6) / 0.2;
        weapon.rotation.x = 0.25 * (1 - p);
        weapon.position.y = baseY - 0.06 * (1 - p);
        if (magMesh) magMesh.position.y = magBaseY;
      } else {
        // 阶段5：微调复位
        const p = (t - 0.8) / 0.2;
        weapon.rotation.x = 0;
        weapon.position.y = baseY;
        if (magMesh) magMesh.position.y = magBaseY;
      }

      if (t < 1) {
        this.reloadAnimId = requestAnimationFrame(animate);
      } else {
        if (magMesh) magMesh.position.y = magBaseY;
        weapon.rotation.x = 0;
        weapon.position.y = baseY;
        this.reloadAnimId = null;
      }
    };

    this.reloadAnimId = requestAnimationFrame(animate);
  },

  /** 取消换弹 */
  cancelReload() {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = null;
    }
    if (this.reloadAnimId) {
      cancelAnimationFrame(this.reloadAnimId);
      this.reloadAnimId = null;
    }
    this.isReloading = false;

    // 立即复位模型
    const weapon = this.weapons[this.currentWeapon];
    if (weapon) {
      weapon.rotation.x = 0;
      weapon.position.y = this._baseY(weapon);
      weapon.traverse(child => {
        if (child.name === 'magazine') {
          child.position.y = child.userData.baseY || child.position.y;
        }
      });
    }
  },

  /** 右键循环切换狙击倍率：关 → 3x → 6x → 关 */
  cycleScope() {
    if (this.currentWeapon !== 'sniper') return;

    const levels = GameConfig.WEAPONS.sniper.zoomLevels; // [3, 6]
    this.scopeLevel = (this.scopeLevel + 1) % (levels.length + 1); // 0→1→2→0

    if (this.scopeLevel === 0) {
      this._applyScopeState(false);
    } else {
      this._applyScopeState(true, levels[this.scopeLevel - 1]);
    }
  },

  /** 强制关闭瞄准镜（切枪/死亡时调用） */
  closeScope() {
    if (this.scopeLevel === 0 && !this.isScoped) return;
    this.scopeLevel = 0;
    this._applyScopeState(false);
  },

  /** 应用瞄准状态（FOV + 過罩 + 准星 + 武器模型） */
  _applyScopeState(scoped, zoom) {
    this.isScoped = scoped;

    const overlay = document.getElementById('scope-overlay');
    const crosshair = document.getElementById('crosshair');
    const milText = document.getElementById('scope-mil');

    if (scoped) {
      this.camera.fov = GameConfig.RENDER.FOV / zoom;
      this.weapons.sniper.visible = false;
      // 显示瞄准镜過罩，隐藏普通准星，更新倍率标识
      if (overlay) overlay.classList.remove('hidden');
      if (crosshair) crosshair.style.display = 'none';
      if (milText) milText.textContent = `×${zoom}.0`;
    } else {
      this.camera.fov = GameConfig.RENDER.FOV;
      if (!this.switchAnim) this.weapons.sniper.visible = true;
      // 隐藏過罩，恢复准星
      if (overlay) overlay.classList.add('hidden');
      if (crosshair) crosshair.style.display = '';
    }
    this.camera.updateProjectionMatrix();
  },

  /** 枪口火焰 */
  _spawnMuzzleFlash() {
    const flash = this.muzzlePool.get();
    const weapon = this.weapons[this.currentWeapon];
    if (weapon) {
      const worldPos = new THREE.Vector3();
      weapon.getWorldPosition(worldPos);
      flash.position.copy(worldPos);
      flash.position.z -= 0.35;
    }
    setTimeout(() => this.muzzlePool.release(flash), 40);
  },

  /** 弹道线 */
  spawnTracer(from, to) {
    const tracer = this.tracerPool.get();
    const positions = tracer.geometry.attributes.position.array;
    positions[0] = from.x; positions[1] = from.y; positions[2] = from.z;
    positions[3] = to.x; positions[4] = to.y; positions[5] = to.z;
    tracer.geometry.attributes.position.needsUpdate = true;
    setTimeout(() => this.tracerPool.release(tracer), 60);
  },

  /** 获取弹药信息 */
  getAmmoInfo() {
    const config = GameConfig.WEAPONS[this.currentWeapon];
    return {
      name: config.name,
      current: this.ammo[this.currentWeapon],
      max: config.magSize
    };
  },

  /** 重置弹药（复活时） */
  resetAmmo() {
    Object.keys(GameConfig.WEAPONS).forEach(key => {
      this.ammo[key] = GameConfig.WEAPONS[key].magSize;
    });
    this.cancelReload();
  }
};

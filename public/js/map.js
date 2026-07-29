/**
 * 地图模块 - 矢量低多边形平涂竞技地图
 * 严格约束：总三角面数 ≤ 3000，全部基础几何体拼接
 * 色彩规范：红队区域/蓝队区域/灰色中立掩体，纯色平涂无纹理
 * 碰撞体与视觉模型完全匹配，边界可视化围栏+物理限制
 */
const GameMap = {
  colliders: [],
  meshes: [],
  group: null,

  // 矢量平涂材质（MeshBasicMaterial 无光照计算，极致性能）
  mats: null,

  /** 构建完整地图 */
  build(scene) {
    this.group = new THREE.Group();
    this.group.name = 'map';
    this.colliders = [];
    this.meshes = [];

    // 预创建所有材质（纯色平涂，无PBR/法线/纹理）
    this.mats = {
      ground: new THREE.MeshBasicMaterial({ color: 0x3a3f47 }),
      redZone: new THREE.MeshBasicMaterial({ color: 0x8b2020 }),
      blueZone: new THREE.MeshBasicMaterial({ color: 0x1a4a7a }),
      wall: new THREE.MeshBasicMaterial({ color: 0x5a6068 }),
      crate: new THREE.MeshBasicMaterial({ color: 0x6b7078 }),
      crateAlt: new THREE.MeshBasicMaterial({ color: 0x4a4f55 }),
      platform: new THREE.MeshBasicMaterial({ color: 0x50565e }),
      fence: new THREE.MeshBasicMaterial({ color: 0x88ccff, transparent: true, opacity: 0.25 }),
      fencePost: new THREE.MeshBasicMaterial({ color: 0xaaddff }),
      spawnRed: new THREE.MeshBasicMaterial({ color: 0xff4444, transparent: true, opacity: 0.4 }),
      spawnBlue: new THREE.MeshBasicMaterial({ color: 0x4488ff, transparent: true, opacity: 0.4 }),
      line: new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3 })
    };

    this._buildGround();
    this._buildBoundaryFence();
    this._buildSpawnZones();
    this._buildMainCorridor();
    this._buildSideRoutes();
    this._buildCrates();
    this._buildPlatforms();
    this._buildLighting(scene);

    scene.add(this.group);
    return this;
  },

  /** 地面 - 单平面 + 中线标识 (2 tris) */
  _buildGround() {
    const geo = new THREE.PlaneGeometry(100, 100);
    const ground = new THREE.Mesh(geo, this.mats.ground);
    ground.rotation.x = -Math.PI / 2;
    ground.name = 'ground';
    this.group.add(ground);
    this.meshes.push(ground);

    // 中线矢量标识
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-50, 0.02, 0),
      new THREE.Vector3(50, 0.02, 0)
    ]);
    this.group.add(new THREE.Line(lineGeo, this.mats.line));
  },

  /** 可视化矢量围栏 + 物理碰撞边界 (4面墙 × 12 tris = 48 tris + 栏杆) */
  _buildBoundaryFence() {
    const half = 49, h = 3.5, t = 0.5;

    // 四面实体矮墙（碰撞用）
    const wallDefs = [
      { pos: [0, h / 2, -half], size: [100, h, t] },
      { pos: [0, h / 2, half], size: [100, h, t] },
      { pos: [-half, h / 2, 0], size: [t, h, 100] },
      { pos: [half, h / 2, 0], size: [t, h, 100] }
    ];

    wallDefs.forEach(w => {
      const geo = new THREE.BoxGeometry(...w.size);
      const mesh = new THREE.Mesh(geo, this.mats.wall);
      mesh.position.set(...w.pos);
      mesh.name = 'wall';
      this.group.add(mesh);
      this.meshes.push(mesh);
      this._addCollider(w.pos, w.size);
    });

    // 围栏顶部半透明矢量挡板（视觉提示边界）
    const fenceH = 1.5, fenceY = h + fenceH / 2;
    const fenceDefs = [
      { pos: [0, fenceY, -half], size: [100, fenceH, 0.08] },
      { pos: [0, fenceY, half], size: [100, fenceH, 0.08] },
      { pos: [-half, fenceY, 0], size: [0.08, fenceH, 100] },
      { pos: [half, fenceY, 0], size: [0.08, fenceH, 100] }
    ];

    fenceDefs.forEach(f => {
      const geo = new THREE.BoxGeometry(...f.size);
      const mesh = new THREE.Mesh(geo, this.mats.fence);
      mesh.position.set(...f.pos);
      this.group.add(mesh);
    });

    // 四角立柱（圆柱体，4段低面数）
    const postGeo = new THREE.CylinderGeometry(0.3, 0.3, h + fenceH, 4);
    [[-half, -half], [-half, half], [half, -half], [half, half]].forEach(([x, z]) => {
      const post = new THREE.Mesh(postGeo, this.mats.fencePost);
      post.position.set(x, (h + fenceH) / 2, z);
      this.group.add(post);
    });
  },

  /** 出生点区域 - 矢量边框地标 (红/蓝各一个平面标识) */
  _buildSpawnZones() {
    // 红队出生区 (左下角落)
    const redGeo = new THREE.PlaneGeometry(14, 14);
    const redZone = new THREE.Mesh(redGeo, this.mats.spawnRed);
    redZone.rotation.x = -Math.PI / 2;
    redZone.position.set(-40, 0.03, -40);
    this.group.add(redZone);

    // 蓝队出生区 (右上角落)
    const blueGeo = new THREE.PlaneGeometry(14, 14);
    const blueZone = new THREE.Mesh(blueGeo, this.mats.spawnBlue);
    blueZone.rotation.x = -Math.PI / 2;
    blueZone.position.set(40, 0.03, 40);
    this.group.add(blueZone);

    // 出生区边框线（矢量线框）
    const redBorder = this._makeRectLine(-47, -47, -33, -33, 0xff4444);
    const blueBorder = this._makeRectLine(33, 33, 47, 47, 0x4488ff);
    this.group.add(redBorder, blueBorder);

    // 区域底色（大面积薄层区分阵营半场）
    const redHalf = new THREE.Mesh(
      new THREE.PlaneGeometry(49, 98),
      this.mats.redZone
    );
    redHalf.rotation.x = -Math.PI / 2;
    redHalf.position.set(-25, 0.01, 0);
    this.group.add(redHalf);

    const blueHalf = new THREE.Mesh(
      new THREE.PlaneGeometry(49, 98),
      this.mats.blueZone
    );
    blueHalf.rotation.x = -Math.PI / 2;
    blueHalf.position.set(25, 0.01, 0);
    this.group.add(blueHalf);
  },

  /** 生成矩形矢量边框线 */
  _makeRectLine(x1, z1, x2, z2, color) {
    const y = 0.05;
    const points = [
      new THREE.Vector3(x1, y, z1), new THREE.Vector3(x2, y, z1),
      new THREE.Vector3(x2, y, z2), new THREE.Vector3(x1, y, z2),
      new THREE.Vector3(x1, y, z1)
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.7 });
    return new THREE.Line(geo, mat);
  },

  /** 主交火通道 - 中路两侧矮墙 (4 boxes × 12 = 48 tris) */
  _buildMainCorridor() {
    const covers = [
      { pos: [-6, 0.75, 0], size: [0.8, 1.5, 12] },
      { pos: [6, 0.75, 0], size: [0.8, 1.5, 12] },
      { pos: [0, 0.75, -10], size: [10, 1.5, 0.8] },
      { pos: [0, 0.75, 10], size: [10, 1.5, 0.8] },
    ];

    covers.forEach(c => {
      const geo = new THREE.BoxGeometry(...c.size);
      const mesh = new THREE.Mesh(geo, this.mats.crate);
      mesh.position.set(...c.pos);
      mesh.name = 'cover';
      this.group.add(mesh);
      this.meshes.push(mesh);
      this._addCollider(c.pos, c.size);
    });
  },

  /** 侧边绕路 - L型掩体通道 (对称) */
  _buildSideRoutes() {
    const routes = [
      // 左侧绕路
      { pos: [-20, 1, -8], size: [1, 2, 10] },
      { pos: [-16, 1, -13], size: [8, 2, 1] },
      // 右侧绕路（对称）
      { pos: [20, 1, 8], size: [1, 2, 10] },
      { pos: [16, 1, 13], size: [8, 2, 1] },
      // 上方通道
      { pos: [-8, 1, -20], size: [10, 2, 1] },
      { pos: [-13, 1, -16], size: [1, 2, 8] },
      // 下方通道（对称）
      { pos: [8, 1, 20], size: [10, 2, 1] },
      { pos: [13, 1, 16], size: [1, 2, 8] },
    ];

    routes.forEach(r => {
      const geo = new THREE.BoxGeometry(...r.size);
      const mesh = new THREE.Mesh(geo, this.mats.crateAlt);
      mesh.position.set(...r.pos);
      mesh.name = 'route_wall';
      this.group.add(mesh);
      this.meshes.push(mesh);
      this._addCollider(r.pos, r.size);
    });
  },

  /** 掩体箱子 - 对称布局 (每box 12 tris) */
  _buildCrates() {
    const crateDefs = [
      // 中路核心掩体
      [0, 0, 2.5, 1.8, 2.5],
      // 对称散布
      [-10, -10, 2, 1.4, 2], [10, 10, 2, 1.4, 2],
      [10, -10, 2, 1.4, 2], [-10, 10, 2, 1.4, 2],
      // 侧路中段
      [-25, 0, 2, 2, 3], [25, 0, 2, 2, 3],
      [0, -25, 3, 2, 2], [0, 25, 3, 2, 2],
      // 出生点前方掩体
      [-33, -33, 2.5, 1.6, 2.5], [33, 33, 2.5, 1.6, 2.5],
      [-37, -28, 1.8, 1.2, 1.8], [37, 28, 1.8, 1.2, 1.8],
      [-28, -37, 1.8, 1.2, 1.8], [28, 37, 1.8, 1.2, 1.8],
      // 补充掩体
      [-18, -22, 1.8, 1.5, 1.8], [18, 22, 1.8, 1.5, 1.8],
      [22, -18, 1.8, 1.5, 1.8], [-22, 18, 1.8, 1.5, 1.8],
    ];

    crateDefs.forEach(([x, z, w, h, d], i) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mat = i % 2 === 0 ? this.mats.crate : this.mats.crateAlt;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, h / 2, z);
      mesh.name = 'crate';
      this.group.add(mesh);
      this.meshes.push(mesh);
      this._addCollider([x, h / 2, z], [w, h, d]);
    });
  },

  /** 高低差平台 - 对称双高台 (2 boxes + 2 ramps) */
  _buildPlatforms() {
    const platDefs = [
      { pos: [-30, 1, -30], size: [8, 2, 8] },
      { pos: [30, 1, 30], size: [8, 2, 8] },
    ];

    platDefs.forEach(p => {
      const geo = new THREE.BoxGeometry(...p.size);
      const mesh = new THREE.Mesh(geo, this.mats.platform);
      mesh.position.set(...p.pos);
      mesh.name = 'platform';
      this.group.add(mesh);
      this.meshes.push(mesh);
      this._addCollider(p.pos, p.size);
    });

    // 斜坡（薄板倾斜模拟）
    const rampGeo = new THREE.BoxGeometry(3.5, 0.25, 5);
    [[-30, 0.6, -24.5, -0.35], [30, 0.6, 24.5, -0.35]].forEach(([x, y, z, rx]) => {
      const ramp = new THREE.Mesh(rampGeo, this.mats.platform);
      ramp.position.set(x, y, z);
      ramp.rotation.x = rx;
      ramp.name = 'ramp';
      this.group.add(ramp);
      this.meshes.push(ramp);
    });
  },

  /** 灯光 - 仅环境光（MeshBasicMaterial不受光照影响，保留兼容性） */
  _buildLighting(scene) {
    const ambient = new THREE.AmbientLight(0xffffff, 1.0);
    scene.add(ambient);
  },

  /** 添加碰撞体（与视觉模型完全匹配） */
  _addCollider(pos, size) {
    const [x, y, z] = pos;
    const [w, h, d] = size;
    this.colliders.push(new Collider(
      x - w / 2, y - h / 2, z - d / 2,
      x + w / 2, y + h / 2, z + d / 2
    ));
  },

  /** 碰撞检测 - 返回修正后的位置 */
  resolveCollision(x, y, z, radius) {
    let resolved = { x, y, z };

    for (const col of this.colliders) {
      if (y < col.minY - 0.5 || y > col.maxY + 1.5) continue;

      if (Utils.circleAABB(resolved.x, resolved.z, radius, col)) {
        const overlapLeft = resolved.x + radius - col.minX;
        const overlapRight = col.maxX - (resolved.x - radius);
        const overlapTop = resolved.z + radius - col.minZ;
        const overlapBottom = col.maxZ - (resolved.z - radius);

        const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);

        if (minOverlap === overlapLeft) resolved.x = col.minX - radius;
        else if (minOverlap === overlapRight) resolved.x = col.maxX + radius;
        else if (minOverlap === overlapTop) resolved.z = col.minZ - radius;
        else resolved.z = col.maxZ + radius;
      }
    }

    // 边界物理限制（与围栏匹配）
    resolved.x = Utils.clamp(resolved.x, -48, 48);
    resolved.z = Utils.clamp(resolved.z, -48, 48);

    return resolved;
  },

  /** 获取地面高度 */
  getGroundHeight(x, z) {
    let maxY = 0;
    for (const col of this.colliders) {
      if (x >= col.minX && x <= col.maxX && z >= col.minZ && z <= col.maxZ) {
        if (col.maxY > maxY && col.maxY < 5) {
          maxY = col.maxY;
        }
      }
    }
    return maxY;
  }
};

/**
 * 远程玩家模块 - 渲染其他玩家、插值平滑、状态同步
 * 使用低多边形人形模型，支持LOD分级
 */
const RemotePlayers = {
  players: new Map(),  // id -> RemotePlayer对象
  scene: null,

  /** 初始化 */
  init(scene) {
    this.scene = scene;
  },

  /** 获取所有远程玩家 */
  getAll() {
    return this.players;
  },

  /** 添加或更新远程玩家 */
  updateFromServer(playersData) {
    const myId = Network.playerId;

    for (const data of playersData) {
      if (data.id === myId) continue; // 跳过自己

      if (!this.players.has(data.id)) {
        this._createPlayer(data);
      }

      const rp = this.players.get(data.id);
      rp.updateTarget(data);
    }

    // 移除已离开的玩家
    for (const [id, rp] of this.players) {
      if (!playersData.find(p => p.id === id)) {
        rp.destroy();
        this.players.delete(id);
      }
    }
  },

  /** 创建远程玩家 */
  _createPlayer(data) {
    const rp = new RemotePlayer(data, this.scene);
    this.players.set(data.id, rp);
  },

  /** 移除指定玩家 */
  remove(id) {
    const rp = this.players.get(id);
    if (rp) {
      rp.destroy();
      this.players.delete(id);
    }
  },

  /** 每帧更新（插值） */
  update(delta) {
    for (const [, rp] of this.players) {
      rp.interpolate(delta);
    }
  },

  /** 清空所有 */
  clear() {
    for (const [, rp] of this.players) {
      rp.destroy();
    }
    this.players.clear();
  }
};

/**
 * 单个远程玩家实体
 */
class RemotePlayer {
  constructor(data, scene) {
    this.id = data.id;
    this.scene = scene;
    this.team = data.team;
    this.alive = data.alive;
    this.name = data.name || 'Player';

    // 当前位置（渲染用）
    this.position = new THREE.Vector3(data.pos.x, data.pos.y, data.pos.z);
    // 目标位置（服务端最新数据）
    this.targetPos = new THREE.Vector3(data.pos.x, data.pos.y, data.pos.z);
    this.targetRotY = data.rot ? data.rot.y : 0;
    this.currentRotY = this.targetRotY;

    // 构建3D模型
    this.group = this._buildModel();
    this.group.position.copy(this.position);
    scene.add(this.group);

    // 名字标签（使用Sprite）
    this.nameSprite = this._createNameTag(this.name, data.team);
    this.nameSprite.position.y = 2.2;
    this.group.add(this.nameSprite);
  }

  /** 构建低多边形人形模型（约200面） */
  _buildModel() {
    const group = new THREE.Group();
    const color = this.team === 'red' ? GameConfig.COLORS.RED_TEAM : GameConfig.COLORS.BLUE_TEAM;
    const bodyMat = new THREE.MeshBasicMaterial({ color });
    const skinMat = new THREE.MeshBasicMaterial({ color: 0xdeb887 });
    const darkMat = new THREE.MeshBasicMaterial({ color: 0x222222 });

    // 身体（长方体）
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.3), bodyMat);
    body.position.y = 1.0;
    group.add(body);

    // 头部（球体，低分段）
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 4), skinMat);
    head.position.y = 1.6;
    head.name = 'head';
    group.add(head);

    // 腿部
    const legGeo = new THREE.BoxGeometry(0.15, 0.6, 0.15);
    const leftLeg = new THREE.Mesh(legGeo, darkMat);
    leftLeg.position.set(-0.12, 0.35, 0);
    const rightLeg = new THREE.Mesh(legGeo, darkMat);
    rightLeg.position.set(0.12, 0.35, 0);
    group.add(leftLeg, rightLeg);

    // 手臂
    const armGeo = new THREE.BoxGeometry(0.12, 0.5, 0.12);
    const leftArm = new THREE.Mesh(armGeo, bodyMat);
    leftArm.position.set(-0.35, 1.0, 0);
    const rightArm = new THREE.Mesh(armGeo, bodyMat);
    rightArm.position.set(0.35, 1.0, 0);
    group.add(leftArm, rightArm);

    // 武器指示（简单长条）
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.4), darkMat);
    gun.position.set(0.35, 1.0, -0.3);
    group.add(gun);

    return group;
  }

  /** 创建名字标签 */
  _createNameTag(name, team) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = team === 'red' ? '#e74c3c' : '#3498db';
    ctx.font = 'bold 16px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(name, 64, 22);

    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    const spriteMat = new THREE.SpriteMaterial({ map: texture, transparent: true });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(1.5, 0.4, 1);
    return sprite;
  }

  /** 更新目标状态（来自服务端） */
  updateTarget(data) {
    this.targetPos.set(data.pos.x, data.pos.y - GameConfig.PLAYER.HEIGHT, data.pos.z);
    if (data.rot) this.targetRotY = data.rot.y;
    this.alive = data.alive;
    this.team = data.team;

    // 死亡/复活切换可见性
    this.group.visible = this.alive;
  }

  /** 插值更新（每帧调用） */
  interpolate(delta) {
    if (!this.alive) return;

    // 位置插值（平滑移动）
    const lerpFactor = Math.min(1, delta * 12);
    this.position.lerp(this.targetPos, lerpFactor);
    this.group.position.copy(this.position);

    // 朝向插值
    this.currentRotY = Utils.lerpAngle(this.currentRotY, this.targetRotY, lerpFactor);
    this.group.rotation.y = this.currentRotY;

    // LOD：距离相机远时隐藏名字标签
    const dist = this.position.distanceTo(PlayerController.position);
    this.nameSprite.visible = dist < 30;
  }

  /** 销毁 */
  destroy() {
    this.scene.remove(this.group);
    // 释放几何体和材质
    this.group.traverse(child => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (child.material.map) child.material.map.dispose();
        child.material.dispose();
      }
    });
  }
}

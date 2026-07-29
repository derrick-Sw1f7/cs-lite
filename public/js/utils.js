/**
 * 工具函数模块 - 对象池、数学工具、碰撞检测
 */
const Utils = {
  /** 线性插值 */
  lerp(a, b, t) {
    return a + (b - a) * t;
  },

  /** 三维向量插值 */
  lerpVec3(out, a, b, t) {
    out.x = this.lerp(a.x, b.x, t);
    out.y = this.lerp(a.y, b.y, t);
    out.z = this.lerp(a.z, b.z, t);
    return out;
  },

  /** 角度插值（处理±π跨越） */
  lerpAngle(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  },

  /** 限制范围 */
  clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  },

  /** 随机范围 */
  randomRange(min, max) {
    return min + Math.random() * (max - min);
  },

  /** 两点距离（XZ平面） */
  distanceXZ(a, b) {
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    return Math.sqrt(dx * dx + dz * dz);
  },

  /** AABB碰撞检测 - 点与盒子 */
  pointInAABB(px, pz, box) {
    return px >= box.minX && px <= box.maxX &&
           pz >= box.minZ && pz <= box.maxZ;
  },

  /** 圆形与AABB碰撞（用于玩家碰撞） */
  circleAABB(cx, cz, radius, box) {
    const closestX = this.clamp(cx, box.minX, box.maxX);
    const closestZ = this.clamp(cz, box.minZ, box.maxZ);
    const dx = cx - closestX;
    const dz = cz - closestZ;
    return (dx * dx + dz * dz) < (radius * radius);
  },

  /** 生成唯一ID */
  uid() {
    return Math.random().toString(36).substr(2, 9);
  }
};

/**
 * 对象池 - 复用Three.js对象避免GC
 * 用于弹孔、枪口火焰、弹道线等频繁创建销毁的对象
 */
class ObjectPool {
  constructor(createFn, resetFn, size) {
    this.createFn = createFn;
    this.resetFn = resetFn;
    this.pool = [];
    this.active = [];

    // 预创建对象
    for (let i = 0; i < size; i++) {
      const obj = this.createFn();
      obj.visible = false;
      this.pool.push(obj);
    }
  }

  /** 从池中获取对象 */
  get() {
    let obj;
    if (this.pool.length > 0) {
      obj = this.pool.pop();
    } else {
      obj = this.createFn();
    }
    obj.visible = true;
    this.active.push(obj);
    return obj;
  }

  /** 归还对象到池中 */
  release(obj) {
    obj.visible = false;
    if (this.resetFn) this.resetFn(obj);
    const idx = this.active.indexOf(obj);
    if (idx !== -1) this.active.splice(idx, 1);
    this.pool.push(obj);
  }

  /** 释放所有活动对象 */
  releaseAll() {
    while (this.active.length > 0) {
      this.release(this.active[0]);
    }
  }
}

/**
 * 简易AABB碰撞体（地图障碍物）
 */
class Collider {
  constructor(minX, minY, minZ, maxX, maxY, maxZ) {
    this.minX = minX; this.minY = minY; this.minZ = minZ;
    this.maxX = maxX; this.maxY = maxY; this.maxZ = maxZ;
  }

  /** 检测点是否在碰撞体内 */
  contains(x, y, z) {
    return x >= this.minX && x <= this.maxX &&
           y >= this.minY && y <= this.maxY &&
           z >= this.minZ && z <= this.maxZ;
  }

  /** 射线与AABB相交检测（简化版Slab方法） */
  rayIntersect(origin, direction, maxDist) {
    let tmin = 0, tmax = maxDist;

    // X轴
    if (Math.abs(direction.x) > 1e-8) {
      const invD = 1 / direction.x;
      let t1 = (this.minX - origin.x) * invD;
      let t2 = (this.maxX - origin.x) * invD;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    } else if (origin.x < this.minX || origin.x > this.maxX) return null;

    // Y轴
    if (Math.abs(direction.y) > 1e-8) {
      const invD = 1 / direction.y;
      let t1 = (this.minY - origin.y) * invD;
      let t2 = (this.maxY - origin.y) * invD;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    } else if (origin.y < this.minY || origin.y > this.maxY) return null;

    // Z轴
    if (Math.abs(direction.z) > 1e-8) {
      const invD = 1 / direction.z;
      let t1 = (this.minZ - origin.z) * invD;
      let t2 = (this.maxZ - origin.z) * invD;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    } else if (origin.z < this.minZ || origin.z > this.maxZ) return null;

    return tmin;
  }
}

/**
 * CS-Lite 服务端主入口
 * 功能：房间管理、游戏状态权威计算、实时同步、反作弊校验
 * 技术：Node.js + Express + Socket.io
 */
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 10000,
  pingTimeout: 5000
});

// 静态文件服务 - 前端资源
app.use(express.static(path.join(__dirname, '..', 'public')));

// ============ 游戏配置常量 ============
const CONFIG = {
  MAX_PLAYERS_PER_ROOM: 10,
  TEAM_SIZE: 5,
  WIN_SCORE: 50,           // 胜利所需击杀数
  RESPAWN_TIME: 3000,      // 复活时间(ms)
  SPAWN_PROTECTION: 3000,  // 出生无敌时间(ms)
  TICK_RATE: 50,           // 服务端tick频率(ms) - 20次/秒
  HEADSHOT_MULTIPLIER: 2,  // 爆头伤害倍率
  WEAPONS: {
    rifle: { damage: 30, fireRate: 100, magSize: 30, reloadTime: 2200, auto: true, spread: 0.02, name: '突击步枪' },
    pistol: { damage: 25, fireRate: 200, magSize: 12, reloadTime: 1500, auto: false, spread: 0.01, name: '手枪' },
    sniper: { damage: 115, fireRate: 1000, magSize: 5, reloadTime: 3000, auto: false, spread: 0.001, name: '狙击步枪' }
  },
  // 投掷物（伤害由客户端上报，服务端校验上限）
  GRENADES: {
    he: { maxDamage: 90, name: '高爆手雷' },
    flash: { name: '闪光弹' }
  },
  // 出生点坐标 [x, y, z]
  SPAWN_POINTS: {
    red: [
      [-40, 1.6, -40], [-38, 1.6, -42], [-42, 1.6, -38], [-36, 1.6, -44], [-44, 1.6, -36]
    ],
    blue: [
      [40, 1.6, 40], [38, 1.6, 42], [42, 1.6, 38], [36, 1.6, 44], [44, 1.6, 36]
    ]
  }
};

// ============ 房间管理 ============
const rooms = new Map(); // roomId -> Room对象

/** 生成6位房间号 */
function generateRoomId() {
  let id;
  do {
    id = Math.random().toString(36).substring(2, 8).toUpperCase();
  } while (rooms.has(id));
  return id;
}

/** 创建房间 */
function createRoom(hostId) {
  const roomId = generateRoomId();
  rooms.set(roomId, {
    id: roomId,
    players: new Map(),    // socketId -> PlayerState
    scores: { red: 0, blue: 0 },
    state: 'waiting',      // waiting | playing | ended
    winner: null,
    lastTick: Date.now()
  });
  return roomId;
}

/** 获取玩家出生点 */
function getSpawnPoint(room, team) {
  const points = CONFIG.SPAWN_POINTS[team];
  const teamPlayers = [...room.players.values()].filter(p => p.team === team);
  const idx = teamPlayers.length % points.length;
  return points[idx];
}

/** 创建玩家状态 */
function createPlayerState(socketId, name, team, spawnPos) {
  return {
    id: socketId,
    name: name || 'Player_' + socketId.substring(0, 4),
    team,
    hp: 100,
    alive: true,
    kills: 0,
    deaths: 0,
    pos: { x: spawnPos[0], y: spawnPos[1], z: spawnPos[2] },
    rot: { x: 0, y: 0 },
    weapon: 'rifle',
    shooting: false,
    spawnTime: Date.now(),
    respawnTimer: null,
    lastShotTime: 0,
    ammo: CONFIG.WEAPONS.rifle.magSize
  };
}

/** 玩家加入房间（支持客户端指定队伍） */
function joinRoom(roomId, socketId, playerName, preferredTeam) {
  const room = rooms.get(roomId);
  if (!room) return { error: '房间不存在' };
  if (room.players.size >= CONFIG.MAX_PLAYERS_PER_ROOM) return { error: '房间已满' };

  // 队伍分配：优先使用客户端选择的队伍，否则自动平衡
  let team;
  if (preferredTeam === 'red' || preferredTeam === 'blue') {
    const teamCount = [...room.players.values()].filter(p => p.team === preferredTeam).length;
    team = teamCount < CONFIG.TEAM_SIZE ? preferredTeam : (preferredTeam === 'red' ? 'blue' : 'red');
  } else {
    const redCount = [...room.players.values()].filter(p => p.team === 'red').length;
    const blueCount = [...room.players.values()].filter(p => p.team === 'blue').length;
    team = redCount <= blueCount ? 'red' : 'blue';
  }

  const spawnPos = getSpawnPoint(room, team);
  const player = createPlayerState(socketId, playerName, team, spawnPos);
  room.players.set(socketId, player);

  // 1人即可开始游戏（单人练习/等待其他人加入）
  if (room.players.size >= 1 && room.state === 'waiting') {
    room.state = 'playing';
  }

  return { room, player };
}

/** 玩家离开房间 */
function leaveRoom(roomId, socketId) {
  const room = rooms.get(roomId);
  if (!room) return;

  const player = room.players.get(socketId);
  if (player && player.respawnTimer) clearTimeout(player.respawnTimer);
  room.players.delete(socketId);

  // 房间为空则删除
  if (room.players.size === 0) {
    rooms.delete(roomId);
    return;
  }

  // 通知剩余玩家
  io.to(roomId).emit('player_left', { id: socketId });
}

// ============ 伤害计算（服务端权威） ============
function processHit(room, attackerId, targetId, hitZone, weapon) {
  const attacker = room.players.get(attackerId);
  const target = room.players.get(targetId);

  if (!attacker || !target) return null;
  if (!target.alive || !attacker.alive) return null;

  // 出生保护检查
  if (Date.now() - target.spawnTime < CONFIG.SPAWN_PROTECTION) return null;

  const weaponConfig = CONFIG.WEAPONS[weapon];
  if (!weaponConfig) return null;

  // 计算伤害
  let damage = weaponConfig.damage;
  const isHeadshot = hitZone === 'head';
  if (isHeadshot) damage *= CONFIG.HEADSHOT_MULTIPLIER;

  target.hp -= damage;

  const result = {
    targetId,
    attackerId,
    damage,
    isHeadshot,
    killed: false
  };

  // 击杀判定
  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    attacker.kills++;
    target.deaths++;
    result.killed = true;

    // 更新队伍分数
    room.scores[attacker.team]++;

    // 检查胜利条件
    if (room.scores[attacker.team] >= CONFIG.WIN_SCORE) {
      room.state = 'ended';
      room.winner = attacker.team;
      io.to(room.id).emit('game_over', {
        winner: attacker.team,
        scores: room.scores,
        mvp: getMVP(room)
      });
    }

    // 设置复活定时器
    target.respawnTimer = setTimeout(() => {
      respawnPlayer(room, targetId);
    }, CONFIG.RESPAWN_TIME);
  }

  return result;
}

/** 手雷伤害处理（伤害值由客户端上报，仅伤敌方） */
function processGrenadeHit(room, attackerId, targetId, damage) {
  const attacker = room.players.get(attackerId);
  const target = room.players.get(targetId);

  if (!attacker || !target) return null;
  if (!target.alive || !attacker.alive) return null;
  // 不伤害自己和队友
  if (targetId === attackerId || target.team === attacker.team) return null;
  // 出生保护检查
  if (Date.now() - target.spawnTime < CONFIG.SPAWN_PROTECTION) return null;

  // 校验伤害上限
  damage = Math.min(Math.max(0, Math.round(damage)), CONFIG.GRENADES.he.maxDamage);
  if (damage <= 0) return null;

  target.hp -= damage;

  const result = { targetId, attackerId, damage, killed: false };

  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
    attacker.kills++;
    target.deaths++;
    result.killed = true;

    room.scores[attacker.team]++;

    if (room.scores[attacker.team] >= CONFIG.WIN_SCORE) {
      room.state = 'ended';
      room.winner = attacker.team;
      io.to(room.id).emit('game_over', {
        winner: attacker.team,
        scores: room.scores,
        mvp: getMVP(room)
      });
    }

    target.respawnTimer = setTimeout(() => {
      respawnPlayer(room, targetId);
    }, CONFIG.RESPAWN_TIME);
  }

  return result;
}

/** 复活玩家 */
function respawnPlayer(room, playerId) {
  const player = room.players.get(playerId);
  if (!player || room.state !== 'playing') return;

  const spawnPos = getSpawnPoint(room, player.team);
  player.hp = 100;
  player.alive = true;
  player.pos = { x: spawnPos[0], y: spawnPos[1], z: spawnPos[2] };
  player.spawnTime = Date.now();
  player.ammo = CONFIG.WEAPONS[player.weapon].magSize;

  io.to(room.id).emit('player_respawn', {
    id: playerId,
    pos: player.pos,
    hp: player.hp
  });
}

/** 获取MVP（击杀最多的玩家） */
function getMVP(room) {
  let mvp = null;
  let maxKills = -1;
  for (const [, p] of room.players) {
    if (p.kills > maxKills) {
      maxKills = p.kills;
      mvp = { name: p.name, kills: p.kills, team: p.team };
    }
  }
  return mvp;
}

// ============ 服务端游戏循环（状态广播） ============
setInterval(() => {
  for (const [roomId, room] of rooms) {
    if (room.state !== 'playing') continue;

    // 构建增量同步数据包 - 仅同步存活玩家的位置和状态
    const playersData = [];
    for (const [id, p] of room.players) {
      playersData.push({
        id,
        pos: p.pos,
        rot: p.rot,
        hp: p.hp,
        alive: p.alive,
        weapon: p.weapon,
        team: p.team,
        shooting: p.shooting
      });
    }

    io.to(roomId).emit('state_update', {
      players: playersData,
      scores: room.scores,
      timestamp: Date.now()
    });
  }
}, CONFIG.TICK_RATE);

// ============ Socket.io 事件处理 ============
io.on('connection', (socket) => {
  console.log(`[连接] ${socket.id}`);
  let currentRoom = null;

  // 获取房间列表（大厅展示用）
  socket.on('get_rooms', (data, callback) => {
    const list = [];
    for (const [id, room] of rooms) {
      if (room.state === 'ended') continue; // 跳过已结算房间
      list.push({
        id,
        playerCount: room.players.size,
        maxPlayers: CONFIG.MAX_PLAYERS_PER_ROOM,
        state: room.state,
        scores: room.scores
      });
    }
    callback({ rooms: list });
  });

  // 创建房间（支持客户端指定队伍）
  socket.on('create_room', (data, callback) => {
    const roomId = createRoom(socket.id);
    const result = joinRoom(roomId, socket.id, data.playerName, data.team);
    if (result.error) return callback({ error: result.error });

    currentRoom = roomId;
    socket.join(roomId);
    callback({
      roomId,
      player: result.player,
      players: getRoomPlayersList(rooms.get(roomId))
    });
    io.to(roomId).emit('room_update', getRoomInfo(rooms.get(roomId)));
  });

  // 加入房间（支持客户端指定队伍）
  socket.on('join_room', (data, callback) => {
    const roomId = (data.roomId || '').toUpperCase().trim();
    const result = joinRoom(roomId, socket.id, data.playerName, data.team);
    if (result.error) return callback({ error: result.error });

    currentRoom = roomId;
    socket.join(roomId);

    // 通知房间内其他人
    socket.to(roomId).emit('player_joined', {
      id: socket.id,
      player: result.player
    });

    callback({
      roomId,
      player: result.player,
      players: getRoomPlayersList(rooms.get(roomId)),
      scores: result.room.scores,
      state: result.room.state
    });
    io.to(roomId).emit('room_update', getRoomInfo(rooms.get(roomId)));
  });

  // 玩家移动同步（客户端预测 + 服务端记录）
  socket.on('player_move', (data) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player || !player.alive) return;

    // 服务端简单校验：速度不能超出合理范围（防瞬移）
    const dx = data.pos.x - player.pos.x;
    const dz = data.pos.z - player.pos.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const maxSpeed = 0.5; // 每tick最大移动距离
    if (dist > maxSpeed * 3) {
      // 疑似作弊，忽略此次更新
      return;
    }

    player.pos = data.pos;
    player.rot = data.rot;
  });

  // 射击事件（服务端权威伤害计算）
  socket.on('player_shoot', (data) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room || room.state !== 'playing') return;
    const player = room.players.get(socket.id);
    if (!player || !player.alive) return;

    const weaponConfig = CONFIG.WEAPONS[data.weapon];
    if (!weaponConfig) return;

    // 射速校验
    const now = Date.now();
    if (now - player.lastShotTime < weaponConfig.fireRate * 0.8) return;
    player.lastShotTime = now;
    player.shooting = true;
    setTimeout(() => { player.shooting = false; }, 100);

    // 命中判定（由客户端射线检测上报目标）
    if (data.hitTarget) {
      const result = processHit(room, socket.id, data.hitTarget, data.hitZone, data.weapon);
      if (result) {
        // 通知被击中玩家
        io.to(result.targetId).emit('take_damage', {
          damage: result.damage,
          attackerId: socket.id,
          hp: room.players.get(result.targetId)?.hp || 0
        });

        // 通知攻击者命中反馈
        socket.emit('hit_confirm', {
          targetId: result.targetId,
          damage: result.damage,
          isHeadshot: result.isHeadshot,
          killed: result.killed
        });

        // 广播击杀事件
        if (result.killed) {
          const attacker = room.players.get(socket.id);
          const target = room.players.get(result.targetId);
          io.to(currentRoom).emit('kill_event', {
            attacker: { id: socket.id, name: attacker?.name, team: attacker?.team },
            victim: { id: result.targetId, name: target?.name, team: target?.team },
            weapon: data.weapon,
            isHeadshot: result.isHeadshot
          });
        }

        // 广播分数更新
        io.to(currentRoom).emit('score_update', { scores: room.scores });
      }
    }

    // 广播射击动作给其他玩家
    socket.to(currentRoom).emit('player_shot', {
      id: socket.id,
      pos: player.pos,
      rot: player.rot,
      weapon: data.weapon
    });
  });

  // 换弹事件
  socket.on('player_reload', (data) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player) return;

    player.ammo = CONFIG.WEAPONS[data.weapon]?.magSize || 30;
    socket.to(currentRoom).emit('player_reload', { id: socket.id, weapon: data.weapon });
  });

  // 切换武器
  socket.on('switch_weapon', (data) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player) return;

    player.weapon = data.weapon;
    player.ammo = CONFIG.WEAPONS[data.weapon]?.magSize || 30;
    socket.to(currentRoom).emit('player_switch_weapon', { id: socket.id, weapon: data.weapon });
  });

  // 投掷手雷/闪光弹（广播给其他玩家用于视觉模拟）
  socket.on('grenade_throw', (data) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room || room.state !== 'playing') return;
    const player = room.players.get(socket.id);
    if (!player || !player.alive) return;

    socket.to(currentRoom).emit('grenade_thrown', {
      type: data.type,
      pos: data.pos,
      vel: data.vel,
      throwerId: socket.id
    });
  });

  // 手雷/闪光弹引爆（服务端权威：应用伤害 + 广播爆炸特效）
  socket.on('grenade_explode', (data) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room || room.state !== 'playing') return;
    const player = room.players.get(socket.id);
    if (!player || !player.alive) return;

    // 高爆手雷：应用范围伤害
    if (data.type === 'he' && Array.isArray(data.hits)) {
      let anyKilled = false;
      for (const hit of data.hits) {
        const result = processGrenadeHit(room, socket.id, hit.targetId, hit.damage);
        if (result) {
          io.to(result.targetId).emit('take_damage', {
            damage: result.damage,
            attackerId: socket.id,
            hp: room.players.get(result.targetId)?.hp || 0
          });
          if (result.killed) {
            anyKilled = true;
            const attacker = room.players.get(socket.id);
            const target = room.players.get(result.targetId);
            io.to(currentRoom).emit('kill_event', {
              attacker: { id: socket.id, name: attacker?.name, team: attacker?.team },
              victim: { id: result.targetId, name: target?.name, team: target?.team },
              weapon: 'grenade',
              isHeadshot: false
            });
          }
        }
      }
      if (anyKilled) io.to(currentRoom).emit('score_update', { scores: room.scores });
    }

    // 广播爆炸/闪光特效给所有人（包括投掷者）
    io.to(currentRoom).emit('explosion', { type: data.type, pos: data.pos });
  });

  // 断线处理
  socket.on('disconnect', () => {
    console.log(`[断开] ${socket.id}`);
    if (currentRoom) {
      leaveRoom(currentRoom, socket.id);
      const room = rooms.get(currentRoom);
      if (room) {
        io.to(currentRoom).emit('room_update', getRoomInfo(room));
      }
    }
  });
});

/** 获取房间玩家列表（发送给客户端） */
function getRoomPlayersList(room) {
  const list = [];
  for (const [id, p] of room.players) {
    list.push({
      id,
      name: p.name,
      team: p.team,
      hp: p.hp,
      kills: p.kills,
      deaths: p.deaths,
      alive: p.alive,
      pos: p.pos,
      weapon: p.weapon
    });
  }
  return list;
}

/** 获取房间概要信息 */
function getRoomInfo(room) {
  return {
    id: room.id,
    state: room.state,
    playerCount: room.players.size,
    scores: room.scores,
    players: getRoomPlayersList(room)
  };
}

// ============ 启动服务 ============
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  🎮 CS-Lite 服务器已启动`);
  console.log(`  📡 地址: http://localhost:${PORT}`);
  console.log(`  ⏱️  Tick Rate: ${1000 / CONFIG.TICK_RATE} 次/秒`);
  console.log(`  👥 单房间最大: ${CONFIG.MAX_PLAYERS_PER_ROOM} 人\n`);
});

/**
 * 网络同步模块 - Socket.io 客户端封装
 * 负责与服务端通信、状态同步、事件分发
 */
const Network = {
  socket: null,
  connected: false,
  roomId: null,
  playerId: null,

  // 事件回调注册表
  listeners: {},

  /** 初始化连接 */
  init() {
    const socketOptions = {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5
    };
    // SERVER_URL 为 null 时连接同源；分离部署时指向独立后端（需服务端开启 CORS）
    this.socket = GameConfig.SERVER_URL
      ? io(GameConfig.SERVER_URL, socketOptions)
      : io(socketOptions);

    this.socket.on('connect', () => {
      this.connected = true;
      this.playerId = this.socket.id;
      console.log('[网络] 已连接:', this.playerId);
      this.emit('connected');
    });

    this.socket.on('disconnect', () => {
      this.connected = false;
      console.log('[网络] 断开连接');
      this.emit('disconnected');
    });

    // 注册服务端事件转发
    const serverEvents = [
      'state_update', 'player_joined', 'player_left', 'player_shot',
      'player_respawn', 'take_damage', 'hit_confirm', 'kill_event',
      'score_update', 'game_over', 'room_update', 'player_reload',
      'player_switch_weapon', 'grenade_thrown', 'explosion'
    ];

    serverEvents.forEach(event => {
      this.socket.on(event, (data) => {
        this.emit(event, data);
      });
    });
  },

  /** 事件系统 - on */
  on(event, callback) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(callback);
  },

  /** 事件系统 - off */
  off(event, callback) {
    if (!this.listeners[event]) return;
    this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
  },

  /** 事件系统 - emit */
  emit(event, data) {
    if (!this.listeners[event]) return;
    this.listeners[event].forEach(cb => cb(data));
  },

  /** 获取房间列表 */
  getRooms() {
    return new Promise((resolve, reject) => {
      if (!this.connected) return resolve({ rooms: [] });
      this.socket.emit('get_rooms', {}, (response) => {
        resolve(response || { rooms: [] });
      });
    });
  },

  /** 创建房间 */
  createRoom(playerName, team) {
    return new Promise((resolve, reject) => {
      this.socket.emit('create_room', { playerName, team }, (response) => {
        if (response.error) return reject(new Error(response.error));
        this.roomId = response.roomId;
        resolve(response);
      });
    });
  },

  /** 加入房间 */
  joinRoom(roomId, playerName, team) {
    return new Promise((resolve, reject) => {
      this.socket.emit('join_room', { roomId, playerName, team }, (response) => {
        if (response.error) return reject(new Error(response.error));
        this.roomId = response.roomId;
        resolve(response);
      });
    });
  },

  /** 发送玩家位置（节流由调用方控制） */
  sendMove(pos, rot) {
    if (!this.connected) return;
    this.socket.emit('player_move', { pos, rot });
  },

  /** 发送射击事件 */
  sendShoot(weapon, hitTarget, hitZone) {
    if (!this.connected) return;
    this.socket.emit('player_shoot', { weapon, hitTarget, hitZone });
  },

  /** 发送换弹 */
  sendReload(weapon) {
    if (!this.connected) return;
    this.socket.emit('player_reload', { weapon });
  },

  /** 发送切换武器 */
  sendSwitchWeapon(weapon) {
    if (!this.connected) return;
    this.socket.emit('switch_weapon', { weapon });
  },

  /** 发送投掷手雷/闪光弹 */
  sendGrenadeThrow(type, pos, vel) {
    if (!this.connected) return;
    this.socket.emit('grenade_throw', { type, pos, vel });
  },

  /** 发送手雷/闪光弹引爆（含命中列表） */
  sendGrenadeExplode(type, pos, hits) {
    if (!this.connected) return;
    this.socket.emit('grenade_explode', { type, pos, hits });
  }
};

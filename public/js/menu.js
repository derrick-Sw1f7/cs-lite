/**
 * 主菜单模块 - 极简化启动流程
 * 无开场动画、无进度条、无二次确认弹窗
 * 创建/加入房间后 1 秒内直接进入游戏
 */
const Menu = {
  currentScreen: 'menu',
  playerName: '',
  roomId: '',
  respawnInterval: null,
  pendingAction: null,  // { type: 'create'|'join', roomId? }
  roomListTimer: null,  // 房间列表自动刷新定时器

  /** 初始化菜单事件 */
  init() {
    const nameInput = document.getElementById('player-name');
    nameInput.value = 'Player_' + Math.floor(Math.random() * 9999);

    document.getElementById('btn-create').addEventListener('click', () => this.prepareCreate());
    document.getElementById('btn-join').addEventListener('click', () => this.prepareJoin());
    document.getElementById('room-code').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.prepareJoin();
    });

    document.getElementById('btn-help').addEventListener('click', () => {
      document.getElementById('help-modal').classList.remove('hidden');
    });
    document.getElementById('btn-close-help').addEventListener('click', () => {
      document.getElementById('help-modal').classList.add('hidden');
    });

    // 选边按钮
    document.getElementById('btn-team-red').addEventListener('click', () => this.selectTeam('red'));
    document.getElementById('btn-team-blue').addEventListener('click', () => this.selectTeam('blue'));

    document.getElementById('btn-back-lobby').addEventListener('click', () => this.backToMenu());
    document.getElementById('btn-exit').addEventListener('click', () => this.exitGame());

    // 连接成功后立即拉取房间列表，并启动自动刷新
    Network.on('connected', () => this.refreshRoomList());
    this._startRoomListRefresh();
  },

  /** 显示错误信息 */
  showError(msg) {
    const el = document.getElementById('menu-error');
    el.textContent = msg;
    setTimeout(() => el.textContent = '', 3000);
  },

  /** 切换屏幕（同时移除 hidden 确保可见） */
  switchScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => {
      s.classList.remove('active');
      s.classList.add('hidden');
    });
    const target = document.getElementById(screenId);
    target.classList.remove('hidden');
    target.classList.add('active');
    this.currentScreen = screenId;
  },

  /** 创建房间 → 进入选边 */
  prepareCreate() {
    this.playerName = document.getElementById('player-name').value.trim() || 'Player';
    AudioSystem.init();
    AudioSystem.resume();
    this.pendingAction = { type: 'create' };
    this.switchScreen('team-screen');
  },

  /** 加入房间 → 进入选边 */
  prepareJoin() {
    this.playerName = document.getElementById('player-name').value.trim() || 'Player';
    const roomId = document.getElementById('room-code').value.trim();
    AudioSystem.init();
    AudioSystem.resume();

    if (!roomId || roomId.length !== 6) {
      this.showError('请输入6位房间号');
      return;
    }
    this.pendingAction = { type: 'join', roomId };
    this.switchScreen('team-screen');
  },

  /** 选择队伍 → 创建/加入房间 → 进入游戏 */
  async selectTeam(team) {
    if (!this.pendingAction) return;

    try {
      let res;
      if (this.pendingAction.type === 'create') {
        res = await Network.createRoom(this.playerName, team);
      } else {
        res = await Network.joinRoom(this.pendingAction.roomId, this.playerName, team);
      }
      this.roomId = res.roomId;
      const me = res.players?.find(p => p.id === Network.playerId);
      if (me) PlayerController.team = me.team;
      else PlayerController.team = team;
      this.pendingAction = null;
      Game.start();
    } catch (err) {
      this.pendingAction = null;
      this.switchScreen('menu-screen');
      this.showError(err.message);
    }
  },

  /** 进入游戏界面 */
  enterGame() {
    this.switchScreen('game-screen');
    document.body.classList.add('in-game');
    HUD.show();
    PlayerController.requestLock();
  },

  /** 死亡倒计时（无黑屏，仅覆盖层数字） */
  showDeath() {
    let seconds = 3;
    HUD.showDeath(seconds);

    this.respawnInterval = setInterval(() => {
      seconds--;
      if (seconds <= 0) {
        clearInterval(this.respawnInterval);
        this.respawnInterval = null;
      } else {
        HUD.updateRespawnTimer(seconds);
      }
    }, 1000);
  },

  /** 隐藏死亡界面 */
  hideDeath() {
    if (this.respawnInterval) {
      clearInterval(this.respawnInterval);
      this.respawnInterval = null;
    }
    HUD.hideDeath();
  },

  /** 结算界面 */
  showResult(data) {
    document.body.classList.remove('in-game');
    document.exitPointerLock();
    HUD.hide();

    this.switchScreen('result-screen');

    const myTeam = PlayerController.team;
    const won = data.winner === myTeam;
    document.getElementById('result-title').textContent = won ? '🏆 胜利！' : '💀 失败';
    document.getElementById('result-title').style.color = won ? '#2ecc71' : '#e74c3c';
    document.getElementById('result-red').textContent = data.scores.red;
    document.getElementById('result-blue').textContent = data.scores.blue;

    if (data.mvp) {
      document.getElementById('result-mvp').innerHTML =
        `⭐ MVP: <strong>${data.mvp.name}</strong> (${data.mvp.kills} 击杀)`;
    }
  },

  /** 返回主菜单 */
  backToMenu() {
    document.body.classList.remove('in-game');
    document.exitPointerLock();
    HUD.hide();
    RemotePlayers.clear();
    Game.stop();
    this.switchScreen('menu-screen');
    this.refreshRoomList();
  },

  /** 退出游戏 */
  exitGame() {
    this.backToMenu();
  },

  // ============ 房间列表 ============

  /** 启动自动刷新（每3秒） */
  _startRoomListRefresh() {
    if (this.roomListTimer) return;
    this.roomListTimer = setInterval(() => {
      // 仅在主菜单界面时刷新
      if (this.currentScreen === 'menu-screen') {
        this.refreshRoomList();
      }
    }, 3000);
  },

  /** 拉取并渲染房间列表 */
  async refreshRoomList() {
    const container = document.getElementById('room-list');
    if (!container) return;

    try {
      const res = await Network.getRooms();
      const rooms = res.rooms || [];

      if (rooms.length === 0) {
        container.innerHTML = '<div class="room-empty">暂无房间，点击“创建房间”开始</div>';
        return;
      }

      container.innerHTML = rooms.map(room => {
        const stateText = room.state === 'playing' ? '战斗中' : '等待中';
        const scoreText = `${room.scores.red} : ${room.scores.blue}`;
        return `<div class="room-item">
          <div class="room-left">
            <span class="room-id">${room.id}</span>
            <span class="room-info">${room.playerCount}/${room.maxPlayers}人 · ${stateText}</span>
            <span class="room-score">${scoreText}</span>
          </div>
          <button class="room-join-btn" data-room="${room.id}">加入</button>
        </div>`;
      }).join('');

      // 绑定加入按钮
      container.querySelectorAll('.room-join-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          this.joinFromList(btn.dataset.room);
        });
      });
    } catch (e) {
      // 网络异常时静默失败
    }
  },

  /** 从房间列表点击加入 → 进入选边 */
  joinFromList(roomId) {
    this.playerName = document.getElementById('player-name').value.trim() || 'Player';
    AudioSystem.init();
    AudioSystem.resume();
    this.pendingAction = { type: 'join', roomId };
    this.switchScreen('team-screen');
  }
};

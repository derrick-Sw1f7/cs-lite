/**
 * 主入口文件 - 同步初始化，无异步加载，无进度条
 * 页面脚本执行即完成所有几何体/材质/音频预创建
 */
(function () {
  'use strict';

  function boot() {
    // 1. 初始化网络
    Network.init();

    // 2. 同步初始化渲染器与所有游戏子系统（无异步资源）
    Game.initRenderer();
    Game.initSystems();

    // 3. 绑定网络事件
    Game.bindNetworkEvents();

    // 4. 初始化菜单
    Menu.init();

    // 5. 监听队伍分配
    Network.on('room_update', (info) => {
      const me = info.players.find(p => p.id === Network.playerId);
      if (me) PlayerController.team = me.team;
    });
  }

  // DOM就绪后立即同步启动
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

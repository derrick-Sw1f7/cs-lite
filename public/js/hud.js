/**
 * HUD模块 - 游戏内界面更新
 * 血量、弹药、比分、击杀信息、各类反馈
 */
const HUD = {
  elements: {},
  killFeedEntries: [],
  maxKillFeed: 5,

  /** 缓存DOM元素引用 */
  init() {
    this.elements = {
      hud: document.getElementById('hud'),
      crosshair: document.getElementById('crosshair'),
      redScore: document.getElementById('hud-red-score'),
      blueScore: document.getElementById('hud-blue-score'),
      hpValue: document.getElementById('hp-value'),
      weaponName: document.getElementById('weapon-name'),
      ammoCount: document.getElementById('ammo-count'),
      killFeed: document.getElementById('kill-feed'),
      reloadIndicator: document.getElementById('reload-indicator'),
      deathOverlay: document.getElementById('death-overlay'),
      respawnTimer: document.getElementById('respawn-timer'),
      hitMarker: document.getElementById('hit-marker'),
      killPopup: document.getElementById('kill-popup'),
      spawnProtect: document.getElementById('spawn-protect'),
      grenadeCount: document.getElementById('grenade-count')
    };
  },

  /** 显示HUD */
  show() {
    this.elements.hud.classList.remove('hidden');
  },

  /** 隐藏HUD */
  hide() {
    this.elements.hud.classList.add('hidden');
  },

  /** 更新血量显示 */
  updateHP(hp) {
    const el = this.elements.hpValue;
    el.textContent = Math.max(0, Math.round(hp));
    el.classList.toggle('low', hp <= 30);
  },

  /** 更新武器弹药显示 */
  updateWeapon() {
    const info = WeaponSystem.getAmmoInfo();
    this.elements.weaponName.textContent = info.name;
    this.elements.ammoCount.textContent = `${info.current} / ${info.max}`;
    this.elements.ammoCount.classList.toggle('empty', info.current <= 0);
  },

  /** 更新手雷/闪光弹数量显示 */
  updateGrenades() {
    const el = this.elements.grenadeCount;
    if (!el) return;
    el.innerHTML = `<span class="g-he">● ${GrenadeSystem.counts.he}</span>` +
      `<span class="g-flash">◎ ${GrenadeSystem.counts.flash}</span>`;
  },

  /** 更新比分 */
  updateScore(red, blue) {
    this.elements.redScore.textContent = red;
    this.elements.blueScore.textContent = blue;
  },

  /** 显示换弹提示 */
  showReload(show) {
    this.elements.reloadIndicator.classList.toggle('hidden', !show);
  },

  /** 显示死亡界面 */
  showDeath(seconds) {
    this.elements.deathOverlay.classList.remove('hidden');
    this.elements.respawnTimer.textContent = seconds;
  },

  /** 隐藏死亡界面 */
  hideDeath() {
    this.elements.deathOverlay.classList.add('hidden');
  },

  /** 更新复活倒计时 */
  updateRespawnTimer(seconds) {
    this.elements.respawnTimer.textContent = seconds;
  },

  /** 命中标记反馈 */
  showHitMarker(isHeadshot) {
    const crosshair = this.elements.crosshair;
    crosshair.classList.add('hit');

    const marker = this.elements.hitMarker;
    marker.classList.remove('hidden');
    marker.textContent = isHeadshot ? '✕ HEAD' : '✕';
    marker.style.color = isHeadshot ? '#f39c12' : '#e74c3c';

    // 重置动画
    marker.style.animation = 'none';
    marker.offsetHeight; // 强制reflow
    marker.style.animation = '';

    setTimeout(() => {
      crosshair.classList.remove('hit');
      marker.classList.add('hidden');
    }, 300);
  },

  /** 击杀弹窗 */
  showKillPopup(victimName, isHeadshot) {
    const popup = this.elements.killPopup;
    popup.textContent = isHeadshot ? `☠ 爆头击杀 ${victimName}` : `☠ 击杀 ${victimName}`;
    popup.classList.remove('hidden');

    popup.style.animation = 'none';
    popup.offsetHeight;
    popup.style.animation = '';

    setTimeout(() => popup.classList.add('hidden'), 1500);
  },

  /** 添加击杀信息到右侧滚动栏 */
  addKillFeed(attacker, victim, weapon, isHeadshot) {
    const entry = document.createElement('div');
    entry.className = 'kill-entry';

    const attackerColor = attacker.team === 'red' ? '#e74c3c' : '#3498db';
    const victimColor = victim.team === 'red' ? '#e74c3c' : '#3498db';
    const hsTag = isHeadshot ? ' <span class="hs">[HS]</span>' : '';

    entry.innerHTML = `<span class="attacker" style="color:${attackerColor}">${attacker.name}</span>` +
      ` [${GameConfig.WEAPONS[weapon]?.name || weapon}]${hsTag} ` +
      `<span class="victim" style="color:${victimColor}">${victim.name}</span>`;

    this.elements.killFeed.appendChild(entry);
    this.killFeedEntries.push(entry);

    // 限制最大条数
    if (this.killFeedEntries.length > this.maxKillFeed) {
      const old = this.killFeedEntries.shift();
      old.remove();
    }

    // 5秒后自动消失
    setTimeout(() => {
      entry.style.opacity = '0';
      setTimeout(() => {
        entry.remove();
        const idx = this.killFeedEntries.indexOf(entry);
        if (idx !== -1) this.killFeedEntries.splice(idx, 1);
      }, 300);
    }, 5000);
  },

  /** 出生保护提示 */
  showSpawnProtection(show) {
    this.elements.spawnProtect.classList.toggle('hidden', !show);
  },

  /** 每帧更新（持续刷新的HUD元素） */
  updateFrame() {
    this.updateWeapon();
    this.showReload(WeaponSystem.isReloading);

    // 出生保护倒计时
    if (PlayerController.alive && PlayerController.isProtected()) {
      this.showSpawnProtection(true);
    } else {
      this.showSpawnProtection(false);
    }
  }
};

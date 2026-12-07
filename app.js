'use strict';

// ===== 공통 유틸 =====
const $ = (sel) => document.querySelector(sel);
const pad = (n) => String(n).padStart(2, '0');

// localStorage는 사생활 보호 모드 등에서 실패할 수 있으므로 감싸서 사용
const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('flipclock.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem('flipclock.' + key, JSON.stringify(value)); } catch (e) { /* 무시 */ }
  },
};

// ===== 플립 카드 =====
// 위/아래 고정 절반 + 넘어가는 잎(앞면: 이전 값 위쪽, 뒷면: 새 값 아래쪽)으로 구성
class FlipCard {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.className = 'flip';
    this.el.innerHTML =
      '<div class="half top"><span></span></div>' +
      '<div class="half bottom"><span></span></div>' +
      '<div class="leaf">' +
        '<div class="half top front"><span></span></div>' +
        '<div class="half bottom back"><span></span></div>' +
      '</div>';
    [this.top, this.bottom, this.front, this.back] = this.el.querySelectorAll('span');
    this.leaf = this.el.querySelector('.leaf');
    this.value = null;

    // 넘김이 끝나면 아래쪽 고정 절반을 새 값으로 바꾸고 잎을 숨김
    this.leaf.addEventListener('animationend', (e) => {
      if (e.target !== this.leaf) return;
      this.bottom.textContent = this.value;
      this.el.classList.remove('flipping');
    });
    parent.appendChild(this.el);
  }

  set(value, animate = true) {
    value = String(value);
    if (value === this.value) return;
    const old = this.value;
    this.value = value;

    // 첫 표시, 숨김 상태, 애니메이션 끔 → 바로 교체
    if (!animate || old === null || document.hidden) {
      this.top.textContent = this.bottom.textContent = value;
      this.front.textContent = this.back.textContent = value;
      this.el.classList.remove('flipping');
      return;
    }

    this.top.textContent = value;   // 뒤에 드러날 새 값 위쪽
    this.bottom.textContent = old;  // 잎이 덮기 전까지 보일 이전 값 아래쪽
    this.front.textContent = old;
    this.back.textContent = value;

    // 애니메이션 재시작
    this.el.classList.remove('flipping');
    void this.el.offsetWidth;
    this.el.classList.add('flipping');
  }
}

// ===== 화면 전환 / 자동 숨김 =====
let activeView = store.get('view', 'clock');
const body = document.body;
let idleTimer = null;

function showView(name) {
  if (!['clock', 'timer', 'stopwatch'].includes(name)) name = 'clock';
  activeView = name;
  store.set('view', name);
  body.dataset.view = name;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  renderAll(false);
  poke();
}

// 조작이 있으면 버튼을 보이고, 5초 뒤 다시 숨김 (타이머 설정 중에는 숨기지 않음)
function poke() {
  body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (activeView === 'timer' && timer.state === 'setup') return;
    body.classList.add('idle');
  }, 5000);
}

// ===== 시계 =====
const clockRow = $('#clock-row');
const clockCards = $('#clock-cards');
const clock = {
  h: new FlipCard(clockCards),
  m: new FlipCard(clockCards),
};
const secsEl = $('#clock-secs'); // 초는 분 카드 오른쪽 아래에 작은 숫자로
// 시 카드 왼쪽 위에 AM/PM 표시
const ampmEl = document.createElement('span');
ampmEl.className = 'ampm';
clock.h.el.appendChild(ampmEl);
const dateEl = $('#date');
const dateFmt = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
const secondsBtn = $('#btn-seconds');
let showSeconds = store.get('showSeconds', false);

function applySeconds() {
  secsEl.classList.toggle('gone', !showSeconds);
  clockRow.classList.toggle('with-secs', showSeconds);
  secondsBtn.classList.toggle('on', showSeconds);
  secondsBtn.setAttribute('aria-pressed', String(showSeconds));
}

function renderClock(animate) {
  const d = new Date();
  // 12시간제: 0시 → 12, 13시 → 1
  const hours = d.getHours();
  clock.h.set(String(hours % 12 || 12), animate);
  const ampm = hours < 12 ? 'AM' : 'PM';
  if (ampmEl.textContent !== ampm) ampmEl.textContent = ampm;
  clock.m.set(pad(d.getMinutes()), animate);
  const secs = pad(d.getSeconds());
  if (secsEl.textContent !== secs) secsEl.textContent = secs;
  const dateText = dateFmt.format(d);
  if (dateEl.textContent !== dateText) dateEl.textContent = dateText;
}

secondsBtn.addEventListener('click', () => {
  showSeconds = !showSeconds;
  store.set('showSeconds', showSeconds);
  applySeconds();
  renderClock(false);
});

// ===== 소리 (Web Audio 비프음) =====
let audioCtx = null;

// iOS는 사용자 터치 안에서 오디오를 깨워야 이후에 소리가 남
function unlockAudio() {
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* 소리 없이 깜빡임만으로 동작 */ }
}

function beep(t0) {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.value = 880;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(0.35, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.15);
}

function beepPattern() {
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime + 0.02;
    [0, 0.18, 0.36].forEach((o) => beep(t + o));
  } catch (e) { /* 무시 */ }
}

// ===== 타이머 =====
const timerView = $('#view-timer');
const timerCards = $('#timer-cards');
const LIMIT = { h: 24, m: 60, s: 60 };
const UNIT_NAME = { h: '시간', m: '분', s: '초' };
const CHEVRON_UP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
const CHEVRON_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

function makeUnit(key) {
  const unit = document.createElement('div');
  unit.className = 'unit';
  const up = document.createElement('button');
  up.className = 'adj up';
  up.innerHTML = CHEVRON_UP;
  up.setAttribute('aria-label', UNIT_NAME[key] + ' 늘리기');
  const down = document.createElement('button');
  down.className = 'adj down';
  down.innerHTML = CHEVRON_DOWN;
  down.setAttribute('aria-label', UNIT_NAME[key] + ' 줄이기');
  unit.appendChild(up);
  const card = new FlipCard(unit);
  unit.appendChild(down);
  bindRepeat(up, () => adjust(key, 1));
  bindRepeat(down, () => adjust(key, -1));
  timerCards.appendChild(unit);
  return { unit, card };
}

// 길게 누르면 연속으로 바뀜
function bindRepeat(btn, fn) {
  let delay = null;
  let repeat = null;
  const stop = () => { clearTimeout(delay); clearInterval(repeat); };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    fn();
    delay = setTimeout(() => { repeat = setInterval(fn, 90); }, 450);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, stop));
  // 키보드 접근용
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
  });
}

const tUnits = { h: makeUnit('h'), m: makeUnit('m'), s: makeUnit('s') };
const tMain = $('#t-main');
const tReset = $('#t-reset');

const timer = {
  state: 'setup',            // setup | running | paused | ringing
  set: { h: 0, m: 30, s: 0 }, // 앱을 열 때마다 30분으로 시작
  endAt: 0,                  // 실행 중: 끝나는 시각 (ms)
  remainMs: 0,               // 일시정지: 남은 시간
  totalAtStart: 0,
};

const setTotal = () => timer.set.h * 3600 + timer.set.m * 60 + timer.set.s;

function adjust(key, delta) {
  if (timer.state !== 'setup') return;
  timer.set[key] = (timer.set[key] + delta + LIMIT[key]) % LIMIT[key];
  store.set('timerSet', timer.set);
  renderTimer(true);
}

function remainingSec() {
  switch (timer.state) {
    case 'running': return Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
    case 'paused': return Math.ceil(timer.remainMs / 1000);
    case 'ringing': return 0;
    default: return setTotal();
  }
}

function renderTimer(animate) {
  const sec = remainingSec();
  const showH = timer.state === 'setup' || timer.totalAtStart >= 3600;
  tUnits.h.unit.classList.toggle('gone', !showH);
  timerCards.style.setProperty('--n', showH ? 3 : 2);
  tUnits.h.card.set(pad(Math.floor(sec / 3600)), animate && showH);
  tUnits.m.card.set(pad(Math.floor((sec % 3600) / 60)), animate);
  tUnits.s.card.set(pad(sec % 60), animate);

  timerView.dataset.state = timer.state;
  tMain.textContent = { setup: '시작', running: '일시정지', paused: '재개', ringing: '시작' }[timer.state];
  tMain.disabled = timer.state === 'setup' && setTotal() === 0;
  tReset.classList.toggle('gone', timer.state === 'setup');
}

tMain.addEventListener('click', () => {
  unlockAudio();
  if (timer.state === 'setup') {
    const total = setTotal();
    if (!total) return;
    timer.totalAtStart = total;
    timer.endAt = Date.now() + total * 1000;
    timer.state = 'running';
  } else if (timer.state === 'running') {
    timer.remainMs = timer.endAt - Date.now();
    timer.state = 'paused';
  } else if (timer.state === 'paused') {
    timer.endAt = Date.now() + timer.remainMs;
    timer.state = 'running';
  }
  renderTimer(false);
  poke();
});

tReset.addEventListener('click', () => {
  timer.state = 'setup';
  renderTimer(false);
  poke();
});

document.querySelectorAll('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (timer.state !== 'setup') return;
    const sec = Number(btn.dataset.preset);
    timer.set = { h: Math.floor(sec / 3600), m: Math.floor((sec % 3600) / 60), s: sec % 60 };
    renderTimer(true);
  });
});

// 종료 알림: 화면 깜빡임 + 비프음(최대 1분)
let beepInterval = null;

function startAlarm() {
  timer.state = 'ringing';
  body.classList.add('ringing');
  if (activeView !== 'timer') showView('timer');
  renderTimer(false);
  const startedAt = Date.now();
  beepPattern();
  clearInterval(beepInterval);
  beepInterval = setInterval(() => {
    if (Date.now() - startedAt > 60000) { clearInterval(beepInterval); return; }
    beepPattern();
  }, 1000);
}

function stopAlarm() {
  clearInterval(beepInterval);
  body.classList.remove('ringing');
  timer.state = 'setup';
  renderTimer(false);
  poke();
}

// 깜빡이는 막이 화면 전체를 덮으므로, 어디를 눌러도 알림이 꺼짐
$('#flash').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  stopAlarm();
});

// ===== 스톱워치 =====
const swRow = $('#sw-row');
const swCards = $('#sw-cards');
const sw = { h: new FlipCard(swCards), m: new FlipCard(swCards), s: new FlipCard(swCards) };
const swCenti = $('#sw-centi');
const swMain = $('#sw-main');
const swReset = $('#sw-reset');
const swState = { running: false, startAt: 0, acc: 0 };
let swRaf = null;

const swElapsed = () => swState.acc + (swState.running ? Date.now() - swState.startAt : 0);

function renderSw(animate) {
  const ms = swElapsed();
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const showH = h > 0; // 1시간이 넘으면 시:분:초
  sw.h.el.classList.toggle('gone', !showH);
  swCenti.classList.toggle('gone', showH);
  swRow.style.setProperty('--n', showH ? 3 : 2);
  sw.h.set(pad(h), animate && showH);
  sw.m.set(pad(Math.floor((total % 3600) / 60)), animate);
  sw.s.set(pad(total % 60), animate);
  swCenti.textContent = '.' + pad(Math.floor((ms % 1000) / 10));
  swMain.textContent = swState.running ? '정지' : (ms > 0 ? '계속' : '시작');
  swReset.disabled = swState.running || ms === 0;
}

function swLoop() {
  if (!swState.running) { swRaf = null; return; }
  if (activeView === 'stopwatch' && !document.hidden) renderSw(true);
  swRaf = requestAnimationFrame(swLoop);
}

swMain.addEventListener('click', () => {
  if (swState.running) {
    swState.acc += Date.now() - swState.startAt;
    swState.running = false;
  } else {
    swState.startAt = Date.now();
    swState.running = true;
    if (!swRaf) swRaf = requestAnimationFrame(swLoop);
  }
  renderSw(true);
  poke();
});

swReset.addEventListener('click', () => {
  if (swState.running) return;
  swState.acc = 0;
  renderSw(false);
  poke();
});

// ===== 배경 음악 (유튜브 플레이어) =====
// 시간대별 음악: 9시 전 / 9시~20시 / 20시 이후
const MUSIC = {
  morning: 'b5VhiaJb7Rc',
  day: 'crdMtHWS_88',
  night: 'jRKT9eq_x08',
};
function musicIdForNow(d = new Date()) {
  const h = d.getHours();
  if (h < 9) return MUSIC.morning;
  if (h >= 20) return MUSIC.night;
  return MUSIC.day;
}
let currentMusicId = null;
const musicBtn = $('#btn-music');
const musicBox = $('#music-box');
let ytPlayer = null;
let ytLoading = false;
let musicOn = false;

// 유튜브 IFrame API는 처음 음악을 켤 때만 불러옴
function loadYouTubeApi() {
  return new Promise((resolve) => {
    if (window.YT && window.YT.Player) return resolve();
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(); };
    if (!ytLoading) {
      ytLoading = true;
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    }
  });
}

async function setMusic(on) {
  musicOn = on;
  musicBtn.classList.toggle('on', on);
  musicBtn.setAttribute('aria-pressed', String(on));
  musicBox.classList.toggle('gone', !on);
  body.classList.toggle('music-on', on); // 플레이어에 가리는 요소 위치 조정용

  if (!on) {
    if (ytPlayer && ytPlayer.pauseVideo) ytPlayer.pauseVideo();
    return;
  }
  if (ytPlayer && ytPlayer.playVideo) {
    const id = musicIdForNow();
    if (id !== currentMusicId) { currentMusicId = id; ytPlayer.loadVideoById(id); }
    else ytPlayer.playVideo();
    return;
  }
  if (ytPlayer) return; // 만드는 중

  await loadYouTubeApi();
  currentMusicId = musicIdForNow();
  ytPlayer = new YT.Player('yt-player', {
    videoId: currentMusicId,
    playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
    events: {
      onReady: (e) => { if (musicOn) e.target.playVideo(); else e.target.pauseVideo(); },
      // 영상이 끝나면 처음부터 반복
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.ENDED && musicOn) { e.target.seekTo(0); e.target.playVideo(); }
      },
    },
  });
}

// 재생 중에 9시/20시가 지나면 그 시간대 음악으로 바꿈
function checkMusicSlot() {
  if (!musicOn || !ytPlayer || !ytPlayer.loadVideoById) return;
  const id = musicIdForNow();
  if (id !== currentMusicId) { currentMusicId = id; ytPlayer.loadVideoById(id); }
}

musicBtn.addEventListener('click', () => setMusic(!musicOn));

// ===== 화면 꺼짐 방지 =====
let wakeLock = null;

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { /* 지원하지 않는 환경 */ }
}

// ===== 전체 렌더링 / 주기 갱신 =====
function renderAll(animate) {
  renderClock(animate && activeView === 'clock');
  renderTimer(animate && activeView === 'timer');
  renderSw(animate && activeView === 'stopwatch');
}

function tick() {
  if (timer.state === 'running' && Date.now() >= timer.endAt) startAlarm();
  checkMusicSlot();
  if (activeView === 'clock') renderClock(true);
  else if (activeView === 'timer' && timer.state === 'running') renderTimer(true);
  else if (activeView === 'stopwatch' && swState.running) renderSw(true); // rAF가 느려질 때를 대비한 보조 갱신
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    requestWakeLock();
    renderAll(false); // 돌아왔을 때 한꺼번에 넘어가지 않도록 바로 교체
  }
});

// 빈 배경을 누르면 버튼을 보이기/숨기기 전환, 버튼을 누르면 계속 보이게 유지
document.addEventListener('pointerdown', (e) => {
  requestWakeLock();
  if (body.classList.contains('ringing')) return; // 알림 끄기 탭은 따로 처리
  const onControl = e.target.closest('button, #music-box');
  if (onControl || body.classList.contains('idle')) {
    poke();
  } else {
    clearTimeout(idleTimer);
    body.classList.add('idle');
  }
}, { capture: true });

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));

// ===== 시작 =====
applySeconds();
showView(activeView);
requestWakeLock();
setInterval(tick, 100);

if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* 오프라인 캐시 없이 동작 */ });
  });
}

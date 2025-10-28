// Helper
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const ESPN = {
  scoreboard: (week = '', seasonType = 2) => `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week=${week}&seasontype=${seasonType}`,
  summary: (eventId) => `https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${eventId}`,
  standings: () => `https://site.api.espn.com/apis/v2/sports/football/nfl/standings`,
  teams: () => `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams`,
  plays: (eventId) => `https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/events/${eventId}/competitions/${eventId}/plays`,
  logoFor: (abbr) => `https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/${abbr.toLowerCase()}.png`
};

const POLL_MS = { pre: 1000, live: 1000, post: 1000 }; // 1s in allen Phasen

// --- Teamfarben + Farb-Balken (Diagonal) ---
const TEAM_COLORS = {
  ARI:'#97233F', ATL:'#A71930', BAL:'#241773', BUF:'#00338D', CAR:'#0085CA', CHI:'#0B162A', CIN:'#FB4F14',
  CLE:'#311D00', DAL:'#041E42', DEN:'#FB4F14', DET:'#0076B6', GB:'#203731', HOU:'#03202F', IND:'#002C5F',
  JAX:'#006778', KC:'#E31837', LAC:'#0080C6', LAR:'#003594', LV:'#000000', MIA:'#008E97', MIN:'#4F2683',
  NE:'#002244', NO:'#D3BC8D', NYG:'#0B2265', NYJ:'#125740', PHI:'#004C54', PIT:'#FFB612', SF:'#AA0000',
  SEA:'#002244', TB:'#D50A0A', TEN:'#0C2340', WAS:'#5A1414'
};
function applyColorBar(homeAbbr, awayAbbr) {
  const home = TEAM_COLORS[(homeAbbr||'').toUpperCase()] || '#1c2535';
  const away = TEAM_COLORS[(awayAbbr||'').toUpperCase()] || '#1c2535';
  const bar = document.querySelector('#colorbar');
  if (bar) bar.style.background =
      `linear-gradient(135deg, ${home} 0%, ${home} 50%, ${away} 50%, ${away} 100%)`;
}

let state = {
  favoriteTeam: null,
  currentTab: 'games',
  seasonType: 2,
  week: '',
  teams: [],
  games: [],
  filters: { favOnly: false, q: '' },

  selectedGame: null,

  // 1-Sekunden-Polling (ohne Überlappungen)
  isPolling: false,
  pollHandle: null,
  gamePhase: 'pre',        // 'pre' | 'in' | 'post'

  lastScoringCount: 0,
  lastYardX: null,
  fieldVisible: false,
  countdownTimer: null,
  selectedStartISO: null
};


// ---------- init ----------
(async function init() {
  const s = await bridge.readSettings();
  state.favoriteTeam = s.favoriteTeam;
  state.currentTab = s.lastTab || 'games';

  setupTitlebar();
  setupTabs();
  setupControls();
  await loadTeams();

  if (!state.favoriteTeam) showOnboarding(); else $('#onboarding').classList.add('hidden');

  setTab(state.currentTab);
  await populateWeeks();
  await loadGames();
  updateTDInfo();
})();

function setupTitlebar() {
  const min = $('#min-btn'), max = $('#max-btn'), close = $('#close-btn');
  if (min) min.addEventListener('click', () => win.minimize());
  if (max) max.addEventListener('click', async () => {
    const is = await win.isMaximized();
    if (is) await win.unmaximize(); else await win.maximize();
  });
  if (close) close.addEventListener('click', () => win.close());

  // Autoreveal der Titlebar im Fullscreen bei Maus oben
  let revealTimer = null;
  document.addEventListener('mousemove', (e) => {
    const fs = document.body.classList.contains('fs');
    if (!fs) return;
    const bar = document.querySelector('.titlebar');
    if (!bar) return;
    if (e.clientY <= 6) {
      bar.classList.add('reveal');
      if (revealTimer) clearTimeout(revealTimer);
      revealTimer = setTimeout(() => bar.classList.remove('reveal'), 2000);
    }
  });
}

function setupTabs() { $$('.tab-btn').forEach(btn => btn.addEventListener('click', () => setTab(btn.dataset.tab))); }
function setTab(name) {
  state.currentTab = name;
  $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name));
  persist();
  if (name === 'standings') loadStandings();
}

function setupControls() {
  $('#phase-select').addEventListener('change', async e => { state.seasonType = parseInt(e.target.value,10); await populateWeeks(); await loadGames(); });
  $('#week-select').addEventListener('change', async e => { state.week = e.target.value; await loadGames(); });
  $('#refresh-btn').addEventListener('click', loadGames);
  $('#fav-only').addEventListener('change', e => { state.filters.favOnly = e.target.checked; renderGames(); });
  $('#search').addEventListener('input', e => { state.filters.q = e.target.value.toLowerCase(); renderGames(); });

  $('#save-fav').addEventListener('click', async () => {
    const abbr = $('#fav-team-select').value || null;
    state.favoriteTeam = abbr; await persist(); updateTDInfo(); alert('Gespeichert.');
  });
  $('#reload-standings').addEventListener('click', loadStandings);

  $('#close-overlay').addEventListener('click', closeOverlay);
  $('#toggle-field').addEventListener('click', () => toggleField());
  $('#toggle-full').addEventListener('click', async () => {
    const isFull = await bridge.toggleFull();
    document.body.classList.toggle('fs', isFull);
    const bar = document.querySelector('.titlebar');
    if (bar) bar.classList.toggle('reveal', !isFull); // im FS zunächst versteckt
  });

  $('#onb-save').addEventListener('click', async () => {
    const abbr = $('#onb-fav-team').value || null;
    state.favoriteTeam = abbr; await persist(); $('#onboarding').classList.add('hidden');
  });
}

async function persist() { await bridge.writeSettings({ favoriteTeam: state.favoriteTeam, lastTab: state.currentTab }); }

async function loadTeams() {
  const res = await bridge.fetchJSON(ESPN.teams()); if (!res.ok) return;
  const teams = res.data.sports?.[0]?.leagues?.[0]?.teams?.map(t => t.team) || [];
  state.teams = teams.map(t => ({ id: t.id, name: t.displayName, abbr: t.abbreviation, logo: t.logos?.[0]?.href || ESPN.logoFor(t.abbreviation), record: t.record?.items?.[0]?.summary || '' }));
  const opts = ['<option value=\"\">— wählen —</option>'].concat(state.teams.map(t => `<option value=\"${t.abbr}\">${t.name} (${t.abbr})</option>`)).join('');
  $('#fav-team-select').innerHTML = opts; $('#onb-fav-team').innerHTML = opts;
  if (state.favoriteTeam) $('#fav-team-select').value = state.favoriteTeam;
}

function playoffBadge(weekName, seasonType) {
  // seasonType: 2=Regular, 3=Playoffs
  if (seasonType !== 3) return { src: '', text: 'REG', class: 'badge' };
  const wn = (weekName || '').toLowerCase();
  if (wn.includes('super bowl')) return { src: './assets/badges/superbowl.png', text: 'SUPER BOWL', class: 'badge super' };
  if (wn.includes('championship')) {
    const conf = wn.includes('afc') ? './assets/badges/afc.png' : (wn.includes('nfc') ? './assets/badges/nfc.png' : '');
    return { src: conf, text: 'Championship', class: 'badge' };
  }
  if (wn.includes('divisional')) return { src: './assets/badges/divisional.png', text: 'Divisional', class: 'badge' };
  if (wn.includes('wild card') || wn.includes('wildcard')) return { src: './assets/badges/wildcard.png', text: 'Wildcard', class: 'badge' };
  return { src: '', text: 'Playoffs', class: 'badge' };
}

function primeTimeBadge(dateISO) {
  if (!dateISO) return null;
  // US/Eastern ermitteln (verhindert falsche SNF bei 18:00 CET)
  const inET = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short', hour: 'numeric', hour12: false
  }).formatToParts(new Date(dateISO)).reduce((acc, p) => (acc[p.type] = p.value, acc), {});
  const wd = inET.weekday; // Sun, Mon, Tue, ...
  const hr = Number(inET.hour); // 0..23
  const isNightWindow = hr >= 20 && hr <= 21; // Kickoff 8:15–8:30 ET
  if (wd === 'Thu' && isNightWindow) return { key: 'TNF', src: './assets/badges/tnf.png', text: 'THURSDAY NIGHT', class: 'badge prime' };
  if (wd === 'Mon' && isNightWindow) return { key: 'MNF', src: './assets/badges/mnf.png', text: 'MONDAY NIGHT', class: 'badge prime' };
  if (wd === 'Sun' && isNightWindow) return { key: 'SNF', src: './assets/badges/snf.png', text: 'SUNDAY NIGHT', class: 'badge prime' };
  return null;
}

async function populateWeeks() {
  const res = await bridge.fetchJSON(ESPN.scoreboard('', state.seasonType)); if (!res.ok) return;
  const data = res.data;
  const currentWeek = data.week?.number || 1;
  let maxWeek = state.seasonType === 2 ? 19 : 5;
  const options = []; for (let w=1; w<=maxWeek; w++) options.push(`<option value=\"${w}\" ${w===currentWeek?'selected':''}>${state.seasonType===2?'Woche':'Runde'} ${w}</option>`);
  $('#week-select').innerHTML = options.join(''); state.week = String(currentWeek);
}

async function loadGames() {
  const res = await bridge.fetchJSON(ESPN.scoreboard(state.week, state.seasonType));
  if (!res.ok) { $('#games-list').innerHTML = `<div class=\"hint\">Fehler beim Laden: ${res.error}</div>`; return; }
  const data = res.data; const events = data.events || [];
  const games = events.map(ev => {
    const comp = ev.competitions?.[0] || {}; const status = ev.status || {};
    const weekName = data.week?.text || ev.name || '';
    const home = comp.competitors?.find(c => c.homeAway === 'home') || {};
    const away = comp.competitors?.find(c => c.homeAway === 'away') || {};
    function teamObj(c){ const t=c.team||{}; return { id:t.id, name:t.displayName, abbr:t.abbreviation, logo:t.logo || (t.abbreviation?ESPN.logoFor(t.abbreviation):''), record:(c.records&&c.records[0]?.summary)||t.record?.items?.[0]?.summary||'', score:c.score?Number(c.score):0 }; }
    const homeT = teamObj(home); const awayT = teamObj(away);
    return { id: ev.id, startISO: ev.date, status, home: homeT, away: awayT, venue: comp.venue?.fullName || '', weekName, seasonType: state.seasonType };
  });
  state.games = games; renderGames();
}

function renderGames() {
  let list = state.games.slice();
  if (state.filters.favOnly && state.favoriteTeam) list = list.filter(g => g.home.abbr===state.favoriteTeam || g.away.abbr===state.favoriteTeam);
  if (state.filters.q) list = list.filter(g => (g.home.name+' '+g.home.abbr+' '+g.away.name+' '+g.away.abbr+' '+g.venue).toLowerCase().includes(state.filters.q));
  const html = list.map(g => gameCardHTML(g)).join('');
  $('#games-list').innerHTML = html || '<div class=\"hint\">Keine Spiele gefunden.</div>';
  $$('.game-card').forEach(el => el.addEventListener('click', () => openGame(el.dataset.id)));
}

function fmtKickoff(dt) {
  const d = new Date(dt), now = new Date();
  const days = ['So','Mo','Di','Mi','Do','Fr','Sa'];
  const hh = String(d.getHours()).padStart(2,'0'), mm = String(d.getMinutes()).padStart(2,'0');
  const dateStr = `${days[d.getDay()]} ${d.toLocaleDateString()} ${hh}:${mm}`;
  if (d > now) { const diff = d - now; const h=Math.floor(diff/3600000), m=Math.floor((diff%3600000)/60000); return `${dateStr} • <span class=\"countdown\">T-${h}h ${m}m</span>`; }
  return dateStr;
}

function gameCardHTML(g) {
  const pb = playoffBadge(g.weekName, g.seasonType);
  const pt = primeTimeBadge(g.startISO);
  const kick = fmtKickoff(g.startISO);

  return `<div class="game-card" data-id="${g.id}">
    <div class="card-top">
      <div class="kickoff">${kick}</div>
      <div style="display:flex; gap:6px; align-items:center">
        ${pb.text !== 'REG' || pb.src ? `<div class="${pb.class}">${pb.src?`<img src="${pb.src}" style="height:20px;vertical-align:middle">` : pb.text}</div>` : ''}
        ${pt ? `<div class="${pt.class} small">${pt.src?`<img src="${pt.src}" style="height:26px;vertical-align:middle">` : pt.text}</div>` : ""}
      </div>
    </div>
    <div class="teams-row">
      <div class="teamline"><img src="${g.home.logo}"/><div><div class="name">${g.home.name} (${g.home.abbr})</div><div class="record">${g.home.record||''}</div></div></div>
      <div class="score">${g.home.score}</div>
    </div>
    <div class="teams-row">
      <div class="teamline"><img src="${g.away.logo}"/><div><div class="name">${g.away.name} (${g.away.abbr})</div><div class="record">${g.away.record||''}</div></div></div>
      <div class="score">${g.away.score}</div>
    </div>
  </div>`;
}

// ---- Smart Poller (1s, phasengesteuert) ----
function stopSmartPoll() {
  if (state.pollHandle) clearTimeout(state.pollHandle);
  state.pollHandle = null;
  state.isPolling = false;
}

function startSmartPoll(eventId) {
  stopSmartPoll();

  const schedule = () => {
    const wait = state.gamePhase === 'in'
        ? POLL_MS.live
        : (state.gamePhase === 'pre' ? POLL_MS.pre : POLL_MS.post);
    state.pollHandle = setTimeout(tick, wait);
  };

  const tick = async () => {
    if (state.isPolling) { schedule(); return; } // verhindert Überschneidung
    state.isPolling = true;
    try {
      await loadAndRenderGame(eventId, true);    // setzt gamePhase
    } finally {
      state.isPolling = false;
      schedule();
    }
  };

  tick(); // sofort starten
}

async function openGame(eventId) {
  const found = state.games.find(g => g.id === eventId);
  state.selectedGame = { id: eventId };
  state.selectedStartISO = found ? found.startISO : null;

  state.fieldVisible = false;
  $('#field-wrap').classList.add('hidden');
  $('#game-overlay').classList.remove('hidden');

  await loadAndRenderGame(eventId);   // initiales Rendern
  startSmartPoll(eventId);            // -> 1s (live) / 1s (pre/post, je nach POLL_MS)
  // applyColorBar wird in loadAndRenderGame gesetzt
}

function closeOverlay() {
  $('#game-overlay').classList.add('hidden');
  stopSmartPoll();                    // Smart-Poller stoppen

  state.selectedGame = null;
  state.lastScoringCount = 0;
  state.lastYardX = null;
  stopBigCountdown();
}

// --- TD-Debug & Erkennung (nur echte Touchdowns / 6 Punkte) ---
window.__td_log = window.__td_log || [];
function debugTD(label, data) {
  const entry = { t: new Date().toISOString(), label, ...data };
  window.__td_log.push(entry);
  console.log('[TDDBG]', entry);
}

function isTouchdown(p) {
  const typeName = (p?.scoringType?.name || p?.type?.text || '').toLowerCase();
  const abbr     = (p?.scoringType?.abbreviation || p?.type?.abbreviation || '').toUpperCase();
  const points   = Number(p?.scoreValue ?? p?.points ?? p?.value ?? 0);
  if (abbr === 'TD') return true;
  if (typeName.includes('touchdown')) return true;
  if (points === 6) return true;
  return false;
}
if (typeof window !== 'undefined') {
  window.__isTouchdown = isTouchdown;
}

async function loadAndRenderGame(eventId, isRepeat=false) {
  const res = await bridge.fetchJSON(ESPN.summary(eventId)); if (!res.ok) return;
  const sum = res.data;
  const header = sum.header || {}; const comp = header.competitions?.[0] || {};
  const home = comp.competitors?.find(c => c.homeAway === 'home') || {};
  const away = comp.competitors?.find(c => c.homeAway === 'away') || {};

  fill('#home-name', home.team?.displayName || ''); fill('#away-name', away.team?.displayName || '');
  fill('#home-record', home.records?.[0]?.summary || ''); fill('#away-record', away.records?.[0]?.summary || '');
  $('#home-logo').src = home.team?.logo || ESPN.logoFor(home.team?.abbreviation||''); $('#away-logo').src = away.team?.logo || ESPN.logoFor(away.team?.abbreviation||'');
  fill('#home-score', home.score || '0'); fill('#away-score', away.score || '0');

  // Farb-Balken anwenden (Diagonal)
  applyColorBar(home.team?.abbreviation, away.team?.abbreviation);

  const st = header?.competitions?.[0]?.status || header?.status || {};
  const stateTxt = st.type?.shortDetail || st.type?.detail || '';
  fill('#status-text', stateTxt);

  // >>> Spielphase setzen (für Smart-Poller)
  const phase = (st?.type?.state || '').toLowerCase();  // 'pre' | 'in' | 'post'
  state.gamePhase = (phase === 'in') ? 'in' : (phase === 'pre' ? 'pre' : 'post');

  let clockText = st.displayClock || '';
  if (st.period) clockText += ` • Q${st.period}`;
  fill('#clock-text', clockText);

  const red = header?.competitions?.[0]?.situation?.isRedZone || false; $('#flag').classList.toggle('hidden', !red);
  const sit = header?.competitions?.[0]?.situation || {}; const downDist = sit.shortDownDistanceText || sit.downDistanceText || '–';
  fill('#down-dist', `Down & Distance: ${downDist}`);
  let lastPlayText = sum?.drives?.current?.plays?.slice(-1)?.[0]?.text || sum?.scoringPlays?.slice(-1)?.[0]?.text || '–';
  fill('#last-play', `Letzter Spielzug: ${lastPlayText}`);

  const weekName = header?.week?.text || '';
  const pb = playoffBadge(weekName, state.seasonType); // <- seasonType fix
  const el = $('#phase-badge');
  el.className = pb.class;
  el.innerHTML = pb.src ? `<img src="${pb.src}" style="height:20px;vertical-align:middle">` : (pb.text || 'REG');

  const pt = primeTimeBadge(state.selectedStartISO || header?.competitions?.[0]?.date);
  const pte = $('#primetime-badge');
  if (pt) {
      pte.style.display = 'flex';
      pte.className = 'prime-hero'; // **neu: großes Overlay-Badge**
      // optional: Alt-Text + Label
      const label = pt.text || pt.key || '';
      pte.innerHTML = pt.src
        ? `<img src="${pt.src}" alt="${label}"> <span class="prime-hero-text">${label}</span>`
            : `<span class="prime-hero-text">${label}</span>`;
     } else {
      pte.style.display = 'none';
     }

  drawField();
  const yardText = (sit.downDistanceText || '').split(' at ').pop() || ''; const yardNum = parseYard(yardText);
  if (yardNum !== null && state.fieldVisible) animateBallTo(yardNum);

  const isPre = (st?.type?.state === 'pre');
  if (isPre) startBigCountdown(); else { stopBigCountdown(); $('#big-countdown').classList.add('hidden'); }

  // *** NUR Touchdowns triggern; mehrere neue Plays zwischen zwei Polls werden einzeln behandelt ***
  const scoringPlays = (sum.scoringPlays || []);
  if (isRepeat && scoringPlays.length > state.lastScoringCount) {
    const newPlays = scoringPlays.slice(state.lastScoringCount);
    for (const p of newPlays) {
      if (isTouchdown(p)) {
        const teamAbbr =
            p.team?.abbreviation ||
            p.participants?.[0]?.athlete?.team?.abbreviation ||
            null;

        debugTD('API TD', {
          team: teamAbbr,
          points: p.scoreValue ?? p.points ?? null,
          type: p.scoringType?.name || p.type?.text || '',
          text: p.text || ''
        });

        await triggerTDVideo(teamAbbr);
      } else {
        debugTD('IGNORED (not TD)', {
          points: p.scoreValue ?? p.points ?? null,
          type: p.scoringType?.name || p.type?.text || '',
          text: p.text || ''
        });
      }
    }
  }
  state.lastScoringCount = scoringPlays.length;
}

function fill(selOrEl, text) { (typeof selOrEl === 'string' ? $(selOrEl) : selOrEl).textContent = text; }

function parseYard(yardText) {
  if (!yardText) return null;
  const m = yardText.match(/(\d{1,2}|50)$/); if (!m) return null;
  let num = Number(m[1]);
  if (num<0 || num>50) return null;
  return 50 + (50 - num);
}

function drawField() {
  const c = $('#field'); const ctx = c.getContext('2d');
  const W = c.width, H = c.height; ctx.clearRect(0,0,W,H);
  ctx.fillStyle = '#0c7c2b'; ctx.fillRect(0,0,W,H);
  ctx.fillStyle = '#0a6a24'; ctx.fillRect(0,0,60,H); ctx.fillRect(W-60,0,60,H);
  ctx.strokeStyle = '#e8f5e9'; ctx.lineWidth = 2; const step = (W-120)/10;
  for (let i=0;i<=10;i++) {
    const x = 60 + i*step; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke();
    if (i>0 && i<10) {
      const yTxt = i<=5 ? i*10 : (100 - i*10);
      ctx.font = '16px Arial'; ctx.fillStyle = '#fff';
      ctx.fillText(String(yTxt), x-10, 20); ctx.fillText(String(yTxt), x-10, H-8);
    }
  }
  ctx.strokeStyle = 'rgba(255,255,255,.5)';
  for (let i=0;i<100;i++) {
    const x = 60 + (W-120)*i/100;
    ctx.beginPath(); ctx.moveTo(x,H*0.35); ctx.lineTo(x,H*0.40); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x,H*0.60); ctx.lineTo(x,H*0.65); ctx.stroke();
  }
  if (state.lastYardX !== null && state.fieldVisible) drawBall(ctx, state.lastYardX, H/2);
}
function drawBall(ctx, x, y) {
  ctx.save(); ctx.fillStyle = '#7b3f00'; ctx.strokeStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(x, y, 12, 7, 0, 0, Math.PI*2);
  ctx.fill(); ctx.stroke(); ctx.restore();
}
function animateBallTo(yards) {
  const c = $('#field'), ctx = c.getContext('2d'); const W=c.width, H=c.height;
  const x = 60 + (W-120) * (yards/100); const start = state.lastYardX ?? x; const t0 = performance.now(), dur = 800;
  const step = (t)=>{
    const p = Math.min(1, (t-t0)/dur);
    const cur = start + (x-start)*p;
    drawField(); drawBall(ctx, cur, H/2);
    if (p<1) requestAnimationFrame(step); else state.lastYardX = x;
  };
  requestAnimationFrame(step);
}

function toggleField(){
  state.fieldVisible = !state.fieldVisible;
  $('#field-wrap').classList.toggle('hidden', !state.fieldVisible);
  if (state.fieldVisible) drawField();
}

// TD video (Root/Resources bevorzugt, UserData Fallback) + Boolean-Return
async function triggerTDVideo(teamAbbr) {
  try {
    const appDir  = await bridge.getAppMediaDir();              // <projekt>/media/touchdowns (dev) / resources/media/touchdowns (build)
    const userDir = (await bridge.getPaths())?.touchdownDir;    // AppData-Fallback
    const join = (a,b) => a.replace(/[\\/]+$/, '') + (a.includes('\\') ? '\\' : '/') + b;

    const candidates = [];
    if (teamAbbr) {
      candidates.push(join(appDir,  `TD_${String(teamAbbr).toUpperCase()}.mp4`));
      if (userDir) candidates.push(join(userDir, `TD_${String(teamAbbr).toUpperCase()}.mp4`));
    }
    candidates.push(join(appDir,  'TD_DEFAULT.mp4'));
    if (userDir) candidates.push(join(userDir, 'TD_DEFAULT.mp4'));

    let fileAbs = null;
    for (const abs of candidates) {
      const ok = await bridge.pathExists(abs);
      console.log('[TD] check', abs, 'exists=', ok);
      if (ok) { fileAbs = abs; break; }
    }
    if (!fileAbs) { console.warn('[TD] Kein Video gefunden.'); return false; }

    const v = document.querySelector('#td-video');
    if (!v) return false;

    const fileUrl = 'file://' + encodeURI(fileAbs.replace(/\\/g, '/')); // wichtig bei Leerzeichen
    v.src = fileUrl;
    v.classList.remove('hidden');
    v.currentTime = 0;
    v.muted = false;
    try { await v.play(); } catch (e) { console.error('[TD] play() error:', e); }
    setTimeout(() => { try { v.pause(); } catch {} v.classList.add('hidden'); }, 28000);

    console.log('[TD] playing', fileUrl);
    return true;
  } catch (e) {
    console.error('[TD] error', e);
    return false;
  }
}

// Für DevTools-Tests
if (typeof window !== 'undefined') {
  window.triggerTDVideo = (abbr) => triggerTDVideo(abbr);
}

// Countdown
function startBigCountdown() {
  stopBigCountdown();
  const el = $('#big-countdown');
  if (!state.selectedStartISO) { el.classList.add('hidden'); return; }
  function tick(){
    const now = new Date(), start = new Date(state.selectedStartISO); const diff = start - now;
    if (diff <= 0) { el.classList.add('hidden'); stopBigCountdown(); return; }
    const hh = String(Math.floor(diff/3600000)).padStart(2,'0');
    const mm = String(Math.floor((diff%3600000)/60000)).padStart(2,'0');
    const ss = String(Math.floor((diff%60000)/1000)).padStart(2,'0');
    el.textContent = `${hh}:${mm}:${ss}`; el.classList.remove('hidden');
  }
  state.countdownTimer = setInterval(tick,1000); tick();
}
function stopBigCountdown(){ if (state.countdownTimer){ clearInterval(state.countdownTimer); state.countdownTimer = null; } }

// Standings
async function loadStandings() {
  $('#standings').innerHTML = '<div class=\"hint\">Lade…</div>';
  const res = await bridge.fetchJSON(ESPN.standings());
  if (!res.ok) { $('#standings').innerHTML = `<div class=\"hint\">Fehler: ${res.error}</div>`; return; }
  const data = res.data; const children = data.children || data.standings || []; const blocks = [];
  function processNode(node) {
    const name = node.name || node.abbreviation || node.displayName || 'Standings';
    if (node.standings?.entries) {
      const rows = node.standings.entries.map(e => {
        const t = e.team || {}; const stats = Object.fromEntries((e.stats||[]).map(s=>[s.name, s.displayValue]));
        return { name: t.displayName || t.name, abbr: t.abbreviation || '', w: stats.wins||'-', l: stats.losses||'-', t: stats.ties||'0', pct: stats.winPercent || stats.percentage || '-' };
      });
      blocks.push({ title: name, rows });
    }
    (node.children||[]).forEach(processNode);
  }
  (children||[]).forEach(processNode);
  const html = blocks.map(b => {
    const rows = b.rows.map(r => `<tr><td>${r.name} (${r.abbr})</td><td>${r.w}-${r.l}${r.t!=='0'?('-'+r.t):''}</td><td>${r.pct}</td></tr>`).join('');
    return `<div class=\"table\"><h3>${b.title}</h3><table><thead><tr><th>Team</th><th>Bilanz</th><th>Quote</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join('');
  $('#standings').innerHTML = html || '<div class=\"hint\">Keine Daten.</div>';
}

function updateTDInfo(){
  bridge.getPaths().then(p => {
    $('#td-info').innerHTML =
        `<p>Ordner für Touchdown-Videos: <code>${p.touchdownDir}</code></p><p>Namensschema: <code>TD_&lt;TEAM&gt;.mp4</code> oder <code>TD_DEFAULT.mp4</code>.</p>`;
  });
}
function showOnboarding(){ $('#onboarding').classList.remove('hidden'); }

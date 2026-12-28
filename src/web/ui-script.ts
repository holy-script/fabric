/**
 * Fabric HQ — Client-Side JavaScript (Sign-In Lounge + 6-Workspace Command Console)
 */

export const SIGNIN_CLIENT_JS = `
(function() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(function() {});
  }
  var root = document.documentElement;
  var savedTheme = localStorage.getItem('fabric_hq_theme') || 'light';
  root.setAttribute('data-theme', savedTheme);
  var tBtn = document.getElementById('btnThemeToggle');
  function syncThemeBtn() {
    if (!tBtn) return;
    tBtn.textContent = root.getAttribute('data-theme') === 'light' ? 'Jade Lacquer' : 'Porcelain Light';
  }
  syncThemeBtn();
  if (tBtn) tBtn.addEventListener('click', function() {
    var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', next);
    localStorage.setItem('fabric_hq_theme', next);
    syncThemeBtn();
  });

  // Telegram Mini App auto-auth
  var tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    try { tg.ready(); tg.expand(); } catch (e) {}
    if (tg.initData && tg.initData.length > 10) {
      var pollEl = document.getElementById('tgPollStatus');
      if (pollEl) pollEl.textContent = 'Signing in via Telegram Mini App...';
      fetch('/api/dashboard?auth=webapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData: tg.initData })
      }).then(function(r) { return r.json(); }).then(function(d) {
        if (d && d.authenticated) { location.reload(); }
      }).catch(function() {});
    }
  }

  var errEl = document.getElementById('signinError');
  var tgBtn = document.getElementById('btnTelegramLogin');
  var pollTimer = null;
  if (tgBtn) {
    tgBtn.addEventListener('click', function() {
      if (errEl) errEl.textContent = '';
      var pollEl = document.getElementById('tgPollStatus');
      tgBtn.disabled = true;
      if (pollEl) pollEl.textContent = 'Sending 1-Tap approval to Telegram...';
      fetch('/api/dashboard?auth=telegram_request', { method: 'POST' })
        .then(function(r) { return r.json(); })
        .then(function(d) {
          if (!d || !d.ok || d.telegramSent === false) {
            tgBtn.disabled = false;
            if (errEl) errEl.textContent = (d && d.error) || 'Could not start Telegram login.';
            if (pollEl) pollEl.textContent = '';
            return;
          }
          if (pollEl) pollEl.textContent = 'Waiting for your tap in Telegram...';
          var chId = d.challengeId, chTok = d.challengeToken;
          if (pollTimer) clearInterval(pollTimer);
          var tries = 0;
          pollTimer = setInterval(function() {
            tries++;
            if (tries > 100) {
              clearInterval(pollTimer);
              tgBtn.disabled = false;
              if (pollEl) pollEl.textContent = 'Timed out. Try again.';
              return;
            }
            fetch('/api/dashboard?auth=telegram_poll&challenge=' + encodeURIComponent(chId) + '&token=' + encodeURIComponent(chTok))
              .then(function(r) { return r.json(); })
              .then(function(p) {
                if (p && p.authenticated) {
                  clearInterval(pollTimer);
                  location.reload();
                } else if (p && p.status === 'denied') {
                  clearInterval(pollTimer);
                  tgBtn.disabled = false;
                  if (pollEl) pollEl.textContent = '';
                  if (errEl) errEl.textContent = 'Login denied in Telegram.';
                }
              }).catch(function() {});
          }, 2000);
        })
        .catch(function() {
          tgBtn.disabled = false;
          if (errEl) errEl.textContent = 'Network error starting Telegram login.';
        });
    });
  }

  var form = document.getElementById('passphraseForm');
  if (form) {
    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var val = (document.getElementById('passphraseInput').value || '').trim();
      if (!val) return;
      if (errEl) errEl.textContent = '';
      fetch('/api/dashboard?auth=passphrase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: val })
      }).then(function(r) { return r.json(); }).then(function(d) {
        if (d && d.authenticated) {
          location.reload();
        } else {
          if (errEl) errEl.textContent = (d && d.error) || 'Invalid passphrase.';
        }
      }).catch(function() {
        if (errEl) errEl.textContent = 'Network error verifying passphrase.';
      });
    });
  }
})();
`;

export const CONSOLE_CLIENT_JS = `
(function() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(function() {});
  }
  var root = document.documentElement;
  var savedTheme = localStorage.getItem('fabric_hq_theme') || 'light';
  root.setAttribute('data-theme', savedTheme);

  // PWA Install Prompt
  var deferredInstallPrompt = null;
  function showInstallButtons(show) {
    var b1 = document.getElementById('btnInstallPwa');
    var b2 = document.getElementById('btnInstallPwaSettings');
    var hint = document.getElementById('pwaInstallHint');
    if (b1) b1.style.display = show ? 'inline-flex' : 'none';
    if (b2) b2.style.display = show ? 'inline-flex' : 'none';
    if (hint) hint.textContent = show ? 'Ready to install on this device' : 'iOS Safari: Share → Add to Home Screen';
  }
  window.addEventListener('beforeinstallprompt', function(ev) {
    ev.preventDefault();
    deferredInstallPrompt = ev;
    showInstallButtons(true);
  });
  async function triggerPwaInstall() {
    if (!deferredInstallPrompt) {
      toast('Use browser menu → Install App or Add to Home Screen');
      return;
    }
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch (e) {}
    deferredInstallPrompt = null;
    showInstallButtons(false);
  }
  var instBtn1 = document.getElementById('btnInstallPwa');
  var instBtn2 = document.getElementById('btnInstallPwaSettings');
  if (instBtn1) instBtn1.addEventListener('click', triggerPwaInstall);
  if (instBtn2) instBtn2.addEventListener('click', triggerPwaInstall);

  var tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    try { tg.ready(); tg.expand(); } catch (e) {}
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg) {
    var old = document.querySelector('.toast');
    if (old) old.remove();
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function() { if (el.parentNode) el.remove(); }, 3400);
  }

  function relTime(iso) {
    if (!iso) return '—';
    var ms = Date.now() - Date.parse(iso);
    if (!isFinite(ms)) return String(iso);
    var m = Math.floor(ms / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60);
    if (h < 24) return h + 'h ago';
    return Math.floor(h / 24) + 'd ago';
  }

  function updateGreeting() {
    var hr = new Date().getHours();
    var greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : hr < 22 ? 'Good evening' : 'Late studio hours';
    var el = document.getElementById('heroGreeting');
    if (el) el.textContent = greet + ', Operator';
  }
  updateGreeting();

  var tBtn = document.getElementById('btnThemeToggle');
  function syncThemeBtn() {
    if (!tBtn) return;
    tBtn.textContent = root.getAttribute('data-theme') === 'light' ? 'Jade Lacquer' : 'Porcelain';
  }
  syncThemeBtn();
  if (tBtn) tBtn.addEventListener('click', function() {
    var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', next);
    localStorage.setItem('fabric_hq_theme', next);
    syncThemeBtn();
  });

  var logoutBtn = document.getElementById('btnLogout');
  if (logoutBtn) logoutBtn.addEventListener('click', function() {
    fetch('/api/dashboard?auth=logout', { method: 'POST' }).then(function() { location.reload(); });
  });

  async function apiGet(url) {
    var r = await fetch(url, { credentials: 'same-origin' });
    if (r.status === 401) { location.reload(); return null; }
    return await r.json();
  }

  async function apiAction(action, payload) {
    var r = await fetch('/api/dashboard?action=' + encodeURIComponent(action), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {})
    });
    if (r.status === 401) { location.reload(); return { ok: false }; }
    return await r.json();
  }

  // Modal helpers
  var modal = document.getElementById('genericModal');
  var modalTitle = document.getElementById('modalTitle');
  var modalBody = document.getElementById('modalBody');
  function openModal(title, html) {
    modalTitle.textContent = title;
    modalBody.innerHTML = html;
    modal.classList.add('open');
  }
  function closeModal() { modal.classList.remove('open'); }
  document.getElementById('btnCloseModal').addEventListener('click', closeModal);
  modal.addEventListener('click', function(e) { if (e.target === modal) closeModal(); });

  // Workspace switching
  var activeWs = 'overview';
  var voiceEnabled = true;
  var currentEditorPath = '';

  function switchWs(ws) {
    activeWs = ws;
    document.querySelectorAll('.workspace-pane').forEach(function(p) {
      p.classList.toggle('active', p.id === 'ws-' + ws);
    });
    document.querySelectorAll('[data-ws]').forEach(function(b) {
      b.classList.toggle('active', b.getAttribute('data-ws') === ws);
    });
    loadWorkspace(ws);
  }

  document.querySelectorAll('[data-ws]').forEach(function(btn) {
    btn.addEventListener('click', function() { switchWs(btn.getAttribute('data-ws')); });
  });

  document.getElementById('btnRefreshActive').addEventListener('click', function() {
    loadWorkspace(activeWs);
    toast('Refreshed ' + activeWs);
  });

  // ── Loaders ──
  async function loadOverview() {
    var d = await apiGet('/api/dashboard?view=overview');
    if (!d || !d.ok) return;
    var dot = document.getElementById('cloudDot');
    var cTxt = document.getElementById('cloudStatusText');
    dot.className = 'status-dot ' + (d.cloud.reachable ? 'ok' : 'err');
    cTxt.textContent = d.cloud.reachable ? 'Cloud Brain Online' : 'Cloud Brain Offline';

    var sig = d.operator.lastHumanSignalAt;
    document.getElementById('signalPill').textContent = sig ? ('Last signal: ' + relTime(sig)) : 'No signal yet';

    document.getElementById('kpiTodayFocus').textContent = (d.trades.summary.today.focusHours || 0) + 'h';
    document.getElementById('kpiTodayTrades').textContent = (d.trades.summary.today.tradesCount || 0) + ' trade(s) today';
    document.getElementById('kpiWeekFocus').textContent = (d.trades.summary.week.focusHours || 0) + 'h';
    document.getElementById('kpiWeekFacts').textContent = (d.trades.summary.week.factsCount || 0) + ' fact(s) · 7d';
    document.getElementById('kpiEnergy').textContent = String(d.operator.averageEnergyDelta || 0);
    voiceEnabled = d.operator.voiceBriefings !== false;
    document.getElementById('kpiVoice').textContent = voiceEnabled ? 'ON' : 'OFF';
    document.getElementById('nightModeBadge').textContent = (d.cloud.health && d.cloud.health.nightShiftMode) || 'pending';

    var streamEl = document.getElementById('activityStream');
    if (!d.stream || !d.stream.length) {
      streamEl.innerHTML = '<div style="color:var(--muted);">Quiet studio right now. Log a quick bet above.</div>';
    } else {
      streamEl.innerHTML = d.stream.slice(0, 12).map(function(s) {
        var tag = s.kind === 'trade' ? 'TRADE' : s.kind === 'cloud' ? 'TWIN' : s.kind === 'cron' ? 'CRON' : 'SONIC';
        var cls = s.kind === 'trade' ? 'peach' : s.kind === 'cloud' ? 'peri' : s.kind === 'cron' ? 'butter' : 'matcha';
        return '<div class="list-item"><div class="between"><span class="row" style="gap:8px;"><span class="chip ' + cls + '">' + tag + '</span><strong>' + esc(s.title) + '</strong></span><span class="chip">' + esc(relTime(s.at)) + '</span></div><div style="font-size:12.5px;color:var(--muted);">' + esc(s.detail) + '</div></div>';
      }).join('');
    }

    document.getElementById('ambientMoodChip').textContent = d.sonicMind.ambientMood || 'ambient';
    var mcEl = document.getElementById('overviewMusicCal');
    var lines = [];
    (d.sonicMind.recentTracks || []).slice(0, 4).forEach(function(tr) {
      lines.push('<div class="list-item"><div class="between"><strong>' + esc(tr.title) + '</strong><span class="chip matcha">TRACK</span></div><span style="font-size:12px;color:var(--muted);">' + esc(tr.artist || 'FabricPipe') + '</span></div>');
    });
    (d.calendar.events || []).slice(0, 3).forEach(function(ev) {
      lines.push('<div class="list-item"><div class="between"><strong>' + esc(ev.title) + '</strong><span class="chip peri">EVENT</span></div><span style="font-size:12px;color:var(--muted);">' + esc(ev.startTime || '') + '</span></div>');
    });
    mcEl.innerHTML = lines.length ? lines.join('') : '<div style="color:var(--muted);">No recent tracks or calendar blocks.</div>';
  }

  async function loadTwin() {
    var d = await apiGet('/api/dashboard?view=twin');
    if (!d || !d.ok) return;

    var modeBadge = document.getElementById('twinNightModeBadge');
    if (modeBadge && d.health && d.health.nightShiftMode) {
      modeBadge.textContent = d.health.nightShiftMode;
    }

    var qEl = document.getElementById('twinQuests');
    var quests = d.quests || [];
    window.__twinTopQuestId = quests[0] ? String(quests[0].id || '') : '';
    window.__twinTopQuestSlug = quests[0] ? String(quests[0].slug || '') : '';
    qEl.innerHTML = quests.length ? quests.map(function(q) {
      var isPaused = q.status === 'paused';
      var nextStatus = isPaused ? 'queued' : 'paused';
      var nextPrio = Math.min(10, Number(q.priority || 5) + 1);
      return '<div class="list-item">' +
        '<div class="between"><strong>' + esc(q.title) + '</strong><span class="chip peri">P' + esc(q.priority) + ' · ' + esc(q.status) + '</span></div>' +
        '<div style="font-size:12.5px;color:var(--muted);">' + esc((q.last_summary || q.goal || '').slice(0, 140)) + '</div>' +
        '<div class="row">' +
          '<button class="btn-sm btn-matcha" data-qrun="' + esc(q.id) + '">Run</button>' +
          '<button class="btn-sm" data-qstatus="' + esc(q.slug) + ':' + nextStatus + '">' + (isPaused ? 'Resume' : 'Pause') + '</button>' +
          '<button class="btn-sm" data-qprio="' + esc(q.slug) + ':' + nextPrio + '" title="Bump priority">P+</button>' +
          '<button class="btn-sm" data-qart="' + esc(q.slug) + '">Artifact</button>' +
          '<button class="btn-sm" data-qfb="deeper:' + esc(q.slug) + '">Deeper</button>' +
          '<button class="btn-sm" data-qfb="pivot:' + esc(q.slug) + '">Pivot</button>' +
          '<button class="btn-sm btn-danger" data-qdel="' + esc(q.slug) + '">Archive</button>' +
        '</div></div>';
    }).join('') : '<div style="color:var(--muted);">No quests queued.</div>';

    var qtEl = document.getElementById('twinQuotas');
    var quotas = d.quotas;
    if (quotas && quotas.providers) {
      document.getElementById('quotaSummaryChip').textContent = (quotas.aggregateBurnPct || 0) + '% burn';
      qtEl.innerHTML = quotas.providers.map(function(p) {
        var pct = Math.min(100, Number(p.utilizationPct || p.requestUtilizationPct || 0));
        return '<div><div class="between" style="font-size:12px;margin-bottom:3px;"><span><strong>' + esc(p.label || p.providerId) + '</strong></span><span class="mono">' + pct + '%</span></div><div class="meter"><span style="width:' + pct + '%;background:' + (pct > 80 ? 'var(--danger)' : 'var(--matcha)') + ';"></span></div></div>';
      }).join('');
    } else {
      qtEl.innerHTML = '<div style="color:var(--muted);">Quota data unavailable.</div>';
    }

    var apEl = document.getElementById('twinApprovals');
    var pending = (d.approvals || []).filter(function(a) { return a.status === 'pending'; });
    apEl.innerHTML = pending.length ? pending.map(function(a) {
      return '<div class="list-item"><strong>' + esc(a.title) + '</strong><div style="font-size:12px;color:var(--muted);">' + esc(a.summary) + '</div><div class="row"><button class="btn-sm btn-matcha" data-apr="' + esc(a.id) + '">Approve</button><button class="btn-sm btn-danger" data-rej="' + esc(a.id) + '">Reject</button></div></div>';
    }).join('') : '<div style="color:var(--muted);">All clear — no pending approvals.</div>';

    var wfEl = document.getElementById('workspaceFilesList');
    wfEl.innerHTML = (d.workspaceFiles || []).map(function(f) {
      return '<button class="chip" data-wfile="' + esc(f) + '">' + esc(f) + '</button>';
    }).join('');

    var skEl = document.getElementById('twinSkills');
    skEl.innerHTML = (d.skills || []).map(function(s) {
      return '<span class="chip matcha">' + esc(s.slug) + ' (' + esc(s.uses || 0) + ')</span>';
    }).join('') || '<span class="chip">No skills</span>';

    var lgEl = document.getElementById('twinLogs');
    lgEl.innerHTML = (d.logs || []).slice(0, 16).map(function(l) {
      return '<div class="card-soft" style="padding:7px 10px;font-size:12px;"><span class="mono" style="color:var(--peri);">' + esc(l.kind) + '</span> <span style="color:var(--muted);">· ' + esc(relTime(l.created_at)) + '</span><div>' + esc((l.detail || '').slice(0, 120)) + '</div></div>';
    }).join('') || '<div style="color:var(--muted);">No logs yet.</div>';
  }

  var kbQuadrant = '';
  async function loadKnowledge() {
    var q = (document.getElementById('kbSearchInput').value || '').trim();
    var url = '/api/dashboard?view=knowledge&q=' + encodeURIComponent(q) + '&quadrant=' + encodeURIComponent(kbQuadrant);
    var d = await apiGet(url);
    if (!d || !d.ok) return;
    var grid = document.getElementById('kbResultsGrid');
    var countEl = document.getElementById('kbResultCount');
    var items = d.items || [];
    window.__kbItems = items;
    if (countEl) countEl.textContent = (d.total || items.length) + ' item(s)';
    var errBanner = (d.errors && d.errors.length)
      ? '<div class="card-soft" style="grid-column:1/-1;border-color:var(--danger);font-size:12px;">⚠️ Degraded: ' + esc(d.errors.join(' · ')) + '</div>'
      : '';
    grid.innerHTML = errBanner + (items.length ? items.map(function(it, idx) {
      var badges = '';
      if (it.notionUrl) badges += '<span class="chip peri">Notion</span>';
      if (it.telegramUrl) badges += '<span class="chip matcha">Video</span>';
      if (it.sourceUrl) badges += '<span class="chip">IG</span>';
      return '<div class="kb-card" data-kbidx="' + idx + '">' +
        '<div class="between" style="margin-bottom:4px;"><span class="chip peach">' + esc(it.quadrant || it.type || 'concept') + '</span><span class="row" style="gap:4px;">' + badges + '</span></div>' +
        '<div class="kb-card-title">' + esc(it.title) + '</div>' +
        '<div style="font-size:12.5px;color:var(--muted);line-height:1.55;">' + esc((it.takeaway || it.description || '').slice(0, 140)) + '</div>' +
      '</div>';
    }).join('') : '<div style="color:var(--muted);">No matching vault items.</div>');

    var bt = d.biTemporalGraph || { nodes: [], edges: [] };
    var btEl = document.getElementById('biTemporalNodes');
    var btNodes = bt.nodes || [];
    var btEdges = bt.edges || [];
    if (!btNodes.length && !btEdges.length) {
      btEl.innerHTML = '<div class="card-soft" style="color:var(--muted);">No bi-temporal graph nodes loaded yet. Cloud Graph may be offline or empty for this query.</div>';
    } else {
      btEl.innerHTML = btNodes.slice(0, 20).map(function(n) {
        return '<div class="list-item"><div class="between"><strong>' + esc(n.title) + '</strong><span class="chip peri">' + esc(n.state) + '</span></div><div style="font-size:12px;color:var(--muted);">' + esc(n.next_atom || (n.tags || []).join(', ')) + '</div></div>';
      }).join('') + (btEdges.length ? '<div style="margin-top:8px;font-weight:700;">Edges (' + btEdges.length + ')</div>' + btEdges.slice(0, 16).map(function(e) {
        return '<div class="card-soft" style="font-size:12px;"><code>' + esc(e.source_id) + '</code> — <b>' + esc(e.relation) + '</b> → <code>' + esc(e.target_id) + '</code> ' + (e.superseded_at ? '<span class="chip">superseded</span>' : '<span class="chip matcha">active</span>') + '</div>';
      }).join('') : '');
    }
  }

  var memDomain = '';
  async function loadMemory() {
    var d = await apiGet('/api/dashboard?view=memory&domain=' + encodeURIComponent(memDomain));
    if (!d || !d.ok) return;
    var grid = document.getElementById('memoryRecordsGrid');
    var recs = d.records || [];
    window.__memRecs = recs;
    grid.innerHTML = recs.length ? recs.map(function(r, idx) {
      return '<div class="list-item"><div class="between"><strong>' + esc(r.title || r.key) + '</strong><span class="chip butter">' + esc(r.domain) + '</span></div>' +
        '<div style="font-size:12px;color:var(--muted);white-space:pre-wrap;">' + esc((r.content || '').slice(0, 180)) + '</div>' +
        '<div class="row"><button class="btn-sm" data-memedit="' + idx + '">Edit</button><button class="btn-sm btn-danger" data-memdel="' + esc(r.domain + '|' + r.key) + '">Delete</button></div></div>';
    }).join('') : '<div style="color:var(--muted);">No memory records in this domain.</div>';

    document.getElementById('studyDecksRow').innerHTML = (d.studyDecks || []).map(function(sd) {
      return '<span class="chip peri">' + esc(sd.title) + '</span>';
    }).join('');
  }

  async function loadOps() {
    var d = await apiGet('/api/dashboard?view=ops');
    if (!d || !d.ok) return;
    var cronErrHtml = d.cronLoadError
      ? '<div class="card-soft" style="border-color:var(--danger);font-size:12px;">⚠️ Could not load crons: ' + esc(d.cronLoadError) + '</div>'
      : '';
    document.getElementById('opsCronsList').innerHTML = cronErrHtml + ((d.crons || []).map(function(c) {
      return '<div class="list-item"><div class="between"><strong>' + esc(c.title) + '</strong><span class="chip ' + (c.enabled ? 'matcha' : '') + '">' + (c.enabled ? 'ON' : 'PAUSED') + '</span></div>' +
        '<div style="font-size:12px;color:var(--muted);"><code>' + esc(c.key) + '</code> · ' + esc(c.schedule || c.interval || c.scheduleType) + '</div>' +
        '<div class="row"><button class="btn-sm" data-crontog="' + esc(c.id) + '">' + (c.enabled ? 'Pause' : 'Resume') + '</button><button class="btn-sm btn-butter" data-cronrun="' + esc(c.id) + '">Run Now</button><button class="btn-sm btn-danger" data-crondel="' + esc(c.id) + '">Delete</button></div></div>';
    }).join('') || (d.cronLoadError ? '' : '<div style="color:var(--muted);">No crons configured.</div>'));

    var ig = d.instagram || {};
    document.getElementById('opsIgCard').innerHTML =
      '<div class="row"><span class="chip ' + (ig.paused ? 'butter' : ig.safe ? 'matcha' : '') + '">' + (ig.paused ? 'Paused (Circuit Breaker)' : ig.safe ? 'Hardened & Active' : 'Needs Cookie Refresh') + '</span></div>' +
      (ig.pausedReason ? '<div style="font-size:12px;color:var(--muted);">' + esc(ig.pausedReason) + '</div>' : '') +
      '<div class="row"><button class="btn-sm btn-peach" data-act="ig_sync_now">Sync Now</button>' + (ig.paused ? '<button class="btn-sm btn-matcha" data-act="ig_resume">Resume Poller</button>' : '') + '</div>';

    document.getElementById('opsSensorsList').innerHTML = (d.sensors || []).map(function(s) {
      return '<div class="card-soft between"><span><strong>' + esc(s.source) + '</strong></span><span class="chip ' + (s.is_fresh ? 'matcha' : '') + '">' + (s.is_fresh ? 'fresh' : 'stale') + ' · ' + esc(relTime(s.updated_at)) + '</span></div>';
    }).join('') || '<div style="color:var(--muted);">No sensor readings yet.</div>';

    document.getElementById('opsSonicList').innerHTML = (d.sonicMind.recentTracks || []).slice(0, 6).map(function(t) {
      return '<div class="card-soft"><strong>' + esc(t.title) + '</strong> <span style="color:var(--muted);font-size:12px;">' + esc(t.artist || '') + '</span></div>';
    }).join('') || '<div style="color:var(--muted);">No recent FabricPipe tracks.</div>';

    document.getElementById('opsCalendarList').innerHTML = (d.calendar.events || []).slice(0, 6).map(function(e) {
      return '<div class="card-soft"><strong>' + esc(e.title) + '</strong> <span style="color:var(--muted);font-size:12px;">' + esc(e.startTime || '') + '</span></div>';
    }).join('') || '<div style="color:var(--muted);">No upcoming calendar events.</div>';
  }

  async function loadSettings() {
    var d = await apiGet('/api/dashboard?view=settings');
    var a = await apiGet('/api/dashboard?auth=status');
    if (!d || !d.ok) return;
    document.getElementById('settingsAuthInfo').innerHTML =
      '<div class="card-soft"><strong>Method:</strong> <code>' + esc(a && a.method || 'cookie') + '</code></div>' +
      '<div class="card-soft"><strong>Expires:</strong> <code>' + esc(a && a.expiresAt || '—') + '</code></div>' +
      '<div class="row"><button class="btn-sm btn-danger" id="btnSignOutSettings">Sign Out</button></div>';
    var so = document.getElementById('btnSignOutSettings');
    if (so) so.addEventListener('click', function() { fetch('/api/dashboard?auth=logout', { method: 'POST' }).then(function() { location.reload(); }); });

    document.getElementById('settingsHealthInfo').innerHTML =
      '<div class="card-soft between"><span>Public Origin</span><code>' + esc(d.publicUrl) + '</code></div>' +
      '<div class="card-soft between"><span>Cloud Brain</span><span class="chip ' + (d.cloudReachable ? 'matcha' : '') + '">' + (d.cloudReachable ? 'Reachable' : 'Offline') + '</span></div>' +
      '<div class="card-soft between"><span>Upstash QStash</span><span class="chip ' + (d.qstashConfigured ? 'matcha' : '') + '">' + (d.qstashConfigured ? 'Configured' : 'Unset') + '</span></div>' +
      '<div class="card-soft between"><span>Voice Briefings</span><span class="chip ' + (d.voiceBriefings ? 'matcha' : '') + '">' + (d.voiceBriefings ? 'ON' : 'OFF') + '</span></div>';
  }

  function loadWorkspace(ws) {
    if (ws === 'overview') loadOverview();
    else if (ws === 'twin') loadTwin();
    else if (ws === 'knowledge') loadKnowledge();
    else if (ws === 'memory') loadMemory();
    else if (ws === 'ops') loadOps();
    else if (ws === 'settings') loadSettings();
  }

  // Quick log form
  document.getElementById('quickLogForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    var inp = document.getElementById('quickLogInput');
    var text = (inp.value || '').trim();
    if (!text) return;
    var res = await apiAction('log_trade', { text: text });
    if (res && res.ok) {
      inp.value = '';
      toast('Logged 4F trade!');
      loadOverview();
    } else {
      toast('Log failed: ' + ((res && res.error) || 'error'));
    }
  });

  document.getElementById('btnToggleVoiceQuick').addEventListener('click', async function() {
    var next = !voiceEnabled;
    var res = await apiAction('voice_toggle', { enabled: next });
    if (res && res.ok) {
      voiceEnabled = next;
      document.getElementById('kpiVoice').textContent = next ? 'ON' : 'OFF';
      toast('Voice briefings ' + (next ? 'ENABLED' : 'DISABLED'));
    }
  });

  var twinVoiceBtn = document.getElementById('btnTwinToggleVoice');
  if (twinVoiceBtn) twinVoiceBtn.addEventListener('click', async function() {
    var next = !voiceEnabled;
    var res = await apiAction('voice_toggle', { enabled: next });
    if (res && res.ok) {
      voiceEnabled = next;
      document.getElementById('kpiVoice').textContent = next ? 'ON' : 'OFF';
      toast('Voice briefings ' + (next ? 'ENABLED' : 'DISABLED'));
    }
  });

  // KB controls
  document.getElementById('btnKbSearch').addEventListener('click', loadKnowledge);
  document.getElementById('kbSearchInput').addEventListener('keydown', function(e) { if (e.key === 'Enter') loadKnowledge(); });
  document.querySelectorAll('#kbQuadrantFilters [data-quad]').forEach(function(b) {
    b.addEventListener('click', function() {
      document.querySelectorAll('#kbQuadrantFilters [data-quad]').forEach(function(x) { x.classList.remove('active'); });
      b.classList.add('active');
      kbQuadrant = b.getAttribute('data-quad') || '';
      loadKnowledge();
    });
  });
  function setKbMode(mode) {
    var isCards = mode === 'cards';
    document.getElementById('kbCardsPane').style.display = isCards ? '' : 'none';
    document.getElementById('kbGraphPane').style.display = isCards ? 'none' : '';
    var cBtn = document.getElementById('btnKbModeCards');
    var gBtn = document.getElementById('btnKbModeGraph');
    if (cBtn) { cBtn.classList.toggle('btn-peri', isCards); cBtn.setAttribute('aria-pressed', isCards ? 'true' : 'false'); }
    if (gBtn) { gBtn.classList.toggle('btn-peri', !isCards); gBtn.setAttribute('aria-pressed', !isCards ? 'true' : 'false'); }
  }
  document.getElementById('btnKbModeCards').addEventListener('click', function() { setKbMode('cards'); });
  document.getElementById('btnKbModeGraph').addEventListener('click', function() { setKbMode('graph'); });

  // Memory tabs
  document.querySelectorAll('#memDomainTabs [data-dom]').forEach(function(b) {
    b.addEventListener('click', function() {
      document.querySelectorAll('#memDomainTabs [data-dom]').forEach(function(x) { x.classList.remove('active'); });
      b.classList.add('active');
      memDomain = b.getAttribute('data-dom') || '';
      loadMemory();
    });
  });

  // Save workspace file
  document.getElementById('btnSaveWorkspaceFile').addEventListener('click', async function() {
    if (!currentEditorPath) { toast('Pick a file first'); return; }
    var content = document.getElementById('workspaceEditorArea').value;
    var res = await apiAction('workspace_write', { path: currentEditorPath, content: content });
    toast(res && res.ok ? ('Saved ' + currentEditorPath) : ('Save failed: ' + ((res && res.error) || 'error')));
  });

  // New Quest / Memory / Cron modals
  document.getElementById('btnNewQuest').addEventListener('click', function() {
    openModal('New Autonomous Quest',
      '<form id="newQuestForm" class="stack">' +
        '<input id="nqTitle" placeholder="Quest title" required />' +
        '<input id="nqSlug" placeholder="slug-name" required />' +
        '<textarea id="nqGoal" rows="3" placeholder="Goal for Digital Twin" required></textarea>' +
        '<button type="submit" class="btn-peach">Create Quest</button></form>');
    document.getElementById('newQuestForm').addEventListener('submit', async function(e) {
      e.preventDefault();
      var res = await apiAction('quest_create', {
        title: document.getElementById('nqTitle').value,
        slug: document.getElementById('nqSlug').value,
        kind: 'deep_research',
        goal: document.getElementById('nqGoal').value,
        priority: 8
      });
      closeModal();
      toast(res && res.ok ? 'Quest created!' : 'Quest creation failed');
      loadTwin();
    });
  });

  document.getElementById('btnNewMemory').addEventListener('click', function() {
    openModal('New Working Memory Record',
      '<form id="newMemForm" class="stack">' +
        '<select id="nmDomain"><option>ops</option><option>vitality</option><option>study</option><option>business</option><option>research</option><option>core</option></select>' +
        '<input id="nmKey" placeholder="unique_key" required />' +
        '<input id="nmTitle" placeholder="Title" required />' +
        '<textarea id="nmContent" rows="5" placeholder="Markdown content" required></textarea>' +
        '<button type="submit" class="btn-matcha">Save Memory</button></form>');
    document.getElementById('newMemForm').addEventListener('submit', async function(e) {
      e.preventDefault();
      var res = await apiAction('memory_write', {
        domain: document.getElementById('nmDomain').value,
        key: document.getElementById('nmKey').value,
        title: document.getElementById('nmTitle').value,
        content: document.getElementById('nmContent').value
      });
      closeModal();
      toast(res && res.ok ? 'Memory saved!' : 'Save failed');
      loadMemory();
    });
  });

  document.getElementById('btnNewCron').addEventListener('click', function() {
    openModal('New QStash Cron Job',
      '<form id="newCronForm" class="stack">' +
        '<input id="ncKey" placeholder="key (e.g. water_check)" required />' +
        '<input id="ncTitle" placeholder="Title" required />' +
        '<input id="ncInterval" placeholder="interval (e.g. 2h) or cron" value="6h" required />' +
        '<textarea id="ncMsg" rows="3" placeholder="Reminder or prompt message" required></textarea>' +
        '<button type="submit" class="btn-peach">Create Cron</button></form>');
    document.getElementById('newCronForm').addEventListener('submit', async function(e) {
      e.preventDefault();
      var raw = document.getElementById('ncInterval').value.trim();
      var payload = { key: document.getElementById('ncKey').value, title: document.getElementById('ncTitle').value, message: document.getElementById('ncMsg').value, jobType: 'reminder', channel: 'telegram' };
      if (raw.split(' ').length >= 5) payload.schedule = raw; else payload.interval = raw;
      var res = await apiAction('cron_create', payload);
      closeModal();
      toast(res && res.ok ? 'Cron created!' : 'Failed');
      loadOps();
    });
  });

  // Delegated click handler
  document.body.addEventListener('click', async function(e) {
    var t = e.target.closest('button, .kb-card');
    if (!t) return;

    var act = t.getAttribute('data-act');
    if (act === 'silence_30' || act === 'silence_60' || act === 'silence_120') {
      var mins = Number(act.split('_')[1]);
      var r = await apiAction('silence_set', { minutes: mins });
      toast(r && r.ok ? ('Quiet mode on for ' + mins + 'm') : 'Failed');
    } else if (act === 'ooda_dry_run') {
      var r2 = await apiAction('ooda_dry_run', {});
      openModal('OODA Dry-Run Result', '<pre class="mono" style="font-size:12px;white-space:pre-wrap;">' + esc(JSON.stringify(r2, null, 2)) + '</pre>');
    } else if (act === 'voice_preview') {
      toast('Synthesizing Deepgram Aura voice…');
      var vr = await apiAction('voice_preview', {});
      if (vr && vr.ok && vr.audioBase64) {
        var wrap = document.getElementById('voicePlayerWrap');
        var aud = document.getElementById('voicePreviewAudio');
        document.getElementById('voiceProviderBadge').textContent = vr.provider || 'audio';
        aud.src = 'data:' + (vr.mimeType || 'audio/mpeg') + ';base64,' + vr.audioBase64;
        wrap.style.display = 'block';
        aud.play().catch(function() {});
        toast('Voice preview ready (' + vr.provider + ')');
      } else {
        toast('Voice preview failed');
      }
    } else if (act === 'twin_trigger_night_shift_dry') {
      var nr = await apiAction('twin_trigger_night_shift', { dryRun: true });
      openModal('Night-Shift Handoff Preview', '<div>' + ((nr && nr.html) || esc(JSON.stringify(nr))) + '</div>');
    } else if (act === 'twin_trigger_morning_dry') {
      var mr = await apiAction('twin_trigger_morning', { dryRun: true });
      openModal('Morning Twin Debrief Preview', '<div>' + ((mr && mr.html) || esc(JSON.stringify(mr))) + '</div>');
    } else if (act === 'dream_run') {
      var dr = await apiAction('dream_run', { dryRun: false });
      toast(dr && dr.ok ? 'Dream consolidation triggered!' : 'Dream failed');
      loadTwin();
    } else if (act === 'ig_sync_now') {
      var ir = await apiAction('ig_sync_now', {});
      toast(ir && ir.ok ? 'Instagram sync triggered!' : 'IG sync failed');
      loadOps();
    } else if (act === 'ig_resume') {
      var ir2 = await apiAction('ig_resume', {});
      toast(ir2 && ir2.ok ? 'Instagram poller resumed' : 'Failed');
      loadOps();
    }

    var ns = t.getAttribute('data-ns');
    if (ns) {
      var nsr = await apiAction('twin_night_shift', { action: ns });
      toast(nsr && nsr.ok ? ('Night Shift: ' + ns) : 'Night Shift update failed');
      loadOverview();
    }

    var qstatus = t.getAttribute('data-qstatus');
    if (qstatus) {
      var qsParts = qstatus.split(':');
      var qsr = await apiAction('quest_update', { slug: qsParts[0], status: qsParts[1] });
      toast(qsr && qsr.ok ? ('Quest ' + qsParts[1]) : 'Quest update failed');
      loadTwin();
    }
    var qprio = t.getAttribute('data-qprio');
    if (qprio) {
      var qpParts = qprio.split(':');
      var qpr = await apiAction('quest_update', { slug: qpParts[0], priority: Number(qpParts[1]) });
      toast(qpr && qpr.ok ? ('Priority set to P' + qpParts[1]) : 'Priority update failed');
      loadTwin();
    }
    var qdel = t.getAttribute('data-qdel');
    if (qdel) {
      var qdr = await apiAction('quest_delete', { slug: qdel });
      toast(qdr && qdr.ok ? 'Quest archived' : 'Archive failed');
      loadTwin();
    }
    var qrun = t.getAttribute('data-qrun');
    if (qrun) {
      toast('Running quest step…');
      var qrr = await apiAction('quest_run', { questId: qrun });
      toast(qrr && qrr.ok ? 'Quest step complete!' : 'Quest step failed');
      loadTwin();
    }
    var qart = t.getAttribute('data-qart');
    if (qart) {
      var qar = await apiAction('quest_artifact', { slug: qart });
      openModal('Artifact: ' + qart, '<pre class="mono" style="font-size:12px;white-space:pre-wrap;">' + esc((qar && qar.content) || 'No artifact yet.') + '</pre>');
    }
    var qfb = t.getAttribute('data-qfb');
    if (qfb) {
      var parts = qfb.split(':');
      var fbr = await apiAction('twin_feedback', { rating: parts[0], questSlug: parts[1] });
      toast(fbr && fbr.ok ? ('Feedback: ' + parts[0]) : 'Failed');
      loadTwin();
    }
    var apr = t.getAttribute('data-apr');
    if (apr) { await apiAction('approve', { id: apr }); toast('Approved!'); loadTwin(); }
    var rej = t.getAttribute('data-rej');
    if (rej) { await apiAction('reject', { id: rej }); toast('Rejected'); loadTwin(); }

    var wf = t.getAttribute('data-wfile');
    if (wf) {
      var wfr = await apiAction('workspace_read', { path: wf });
      if (wfr && wfr.ok) {
        currentEditorPath = wf;
        document.getElementById('workspaceEditorStatus').textContent = 'Editing: ' + wf + (wfr.writable === false ? ' (read-only)' : '');
        document.getElementById('workspaceEditorArea').value = wfr.content || '';
      }
    }

    var kbidx = t.getAttribute('data-kbidx');
    if (kbidx !== null && window.__kbItems && window.__kbItems[Number(kbidx)]) {
      var it = window.__kbItems[Number(kbidx)];
      openModal(it.title,
        '<div class="stack">' +
          '<div class="row"><span class="chip peach">' + esc(it.quadrant || it.type) + '</span>' + (it.author ? '<span class="chip">@' + esc(it.author) + '</span>' : '') + '</div>' +
          '<p style="margin:0;">' + esc(it.description || '') + '</p>' +
          (it.takeaway ? '<div class="card-soft"><strong>Takeaway:</strong> ' + esc(it.takeaway) + '</div>' : '') +
          '<div class="row">' +
            (it.sourceUrl ? '<a class="btn btn-sm" target="_blank" href="' + esc(it.sourceUrl) + '">Instagram</a>' : '') +
            (it.notionUrl ? '<a class="btn btn-sm" target="_blank" href="' + esc(it.notionUrl) + '">Notion</a>' : '') +
            (it.telegramUrl ? '<a class="btn btn-sm" target="_blank" href="' + esc(it.telegramUrl) + '">Watch Video</a>' : '') +
            '<button class="btn-sm btn-peach" id="btnKbToQuest">Turn into Quest</button>' +
            '<button class="btn-sm btn-matcha" id="btnKbToMem">Pin to Memory</button>' +
          '</div></div>');
      document.getElementById('btnKbToQuest').addEventListener('click', async function() {
        var r = await apiAction('kb_to_quest', it);
        toast(r && r.ok ? 'Quest queued!' : 'Failed');
        closeModal();
      });
      document.getElementById('btnKbToMem').addEventListener('click', async function() {
        var r = await apiAction('kb_to_memory', { domain: 'research', title: it.title, content: (it.takeaway || it.description || it.title) });
        toast(r && r.ok ? 'Pinned to Memory!' : 'Failed');
        closeModal();
      });
    }

    var memedit = t.getAttribute('data-memedit');
    if (memedit !== null && window.__memRecs && window.__memRecs[Number(memedit)]) {
      var m = window.__memRecs[Number(memedit)];
      openModal('Edit Memory: ' + m.domain + '/' + m.key,
        '<form id="editMemForm" class="stack"><input id="emTitle" value="' + esc(m.title) + '" /><textarea id="emContent" rows="8">' + esc(m.content) + '</textarea><button type="submit" class="btn-matcha">Save Changes</button></form>');
      document.getElementById('editMemForm').addEventListener('submit', async function(ev) {
        ev.preventDefault();
        await apiAction('memory_write', { domain: m.domain, key: m.key, title: document.getElementById('emTitle').value, content: document.getElementById('emContent').value });
        closeModal();
        toast('Updated!');
        loadMemory();
      });
    }
    var memdel = t.getAttribute('data-memdel');
    if (memdel) {
      var mp = memdel.split('|');
      await apiAction('memory_delete', { domain: mp[0], key: mp[1] });
      toast('Deleted memory');
      loadMemory();
    }

    var ctog = t.getAttribute('data-crontog');
    if (ctog) { await apiAction('cron_toggle', { id: ctog }); toast('Toggled cron'); loadOps(); }
    var crun = t.getAttribute('data-cronrun');
    if (crun) { await apiAction('cron_trigger', { id: crun }); toast('Triggered cron'); loadOps(); }
    var cdel = t.getAttribute('data-crondel');
    if (cdel) { await apiAction('cron_delete', { id: cdel }); toast('Deleted cron'); loadOps(); }
  });

  // Cmd+K Palette
  var cmdPalette = document.getElementById('cmdPalette');
  var cmdInput = document.getElementById('cmdInput');
  var cmdList = document.getElementById('cmdList');
  var COMMANDS = [
    { label: 'Go to Lounge', run: function() { switchWs('overview'); } },
    { label: 'Go to Digital Twin', run: function() { switchWs('twin'); } },
    { label: 'Go to Knowledge Vault', run: function() { switchWs('knowledge'); } },
    { label: 'Go to Memory & Journey', run: function() { switchWs('memory'); } },
    { label: 'Go to Ops & Logs', run: function() { switchWs('ops'); } },
    { label: 'Go to Settings & Access', run: function() { switchWs('settings'); } },
    { label: 'Toggle Theme (Dark / Light)', run: function() { tBtn.click(); } },
    { label: 'Test Voice Briefing', run: function() { document.querySelector('[data-act="voice_preview"]').click(); } },
    { label: 'Dry-Run OODA Tick', run: function() { document.querySelector('[data-act="ooda_dry_run"]').click(); } }
  ];
  function renderCmds(filter) {
    var f = (filter || '').toLowerCase();
    cmdList.innerHTML = COMMANDS.filter(function(c) { return c.label.toLowerCase().includes(f); }).map(function(c, i) {
      return '<button class="nav-item" data-cmdi="' + COMMANDS.indexOf(c) + '">' + esc(c.label) + '</button>';
    }).join('');
  }
  function openCmd() { renderCmds(''); cmdInput.value = ''; cmdPalette.classList.add('open'); cmdInput.focus(); }
  function closeCmd() { cmdPalette.classList.remove('open'); }
  document.getElementById('btnCmdPalette').addEventListener('click', openCmd);
  document.getElementById('btnTopCmd').addEventListener('click', openCmd);
  cmdInput.addEventListener('input', function() { renderCmds(cmdInput.value); });
  cmdList.addEventListener('click', function(e) {
    var b = e.target.closest('[data-cmdi]');
    if (!b) return;
    closeCmd();
    COMMANDS[Number(b.getAttribute('data-cmdi'))].run();
  });
  cmdPalette.addEventListener('click', function(e) { if (e.target === cmdPalette) closeCmd(); });
  document.addEventListener('keydown', function(e) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmd(); }
    if (e.key === 'Escape') { closeCmd(); closeModal(); }
  });

  // Digital Twin Report Reader
  async function loadTwinReport(kind) {
    var bodyEl = document.getElementById('twinReportBody');
    var metaEl = document.getElementById('twinReportMeta');
    if (!bodyEl) return;
    bodyEl.innerHTML = 'Loading ' + (kind === 'night' ? 'Night Shift handoff' : 'Morning debrief') + '…';
    var action = kind === 'night' ? 'twin_trigger_night_shift' : 'twin_trigger_morning';
    var res = await apiAction(action, { dryRun: true });
    if (res && res.ok !== false && (res.html || res.report || res.text || res.summary)) {
      var content = res.html || res.report || res.text || res.summary;
      bodyEl.innerHTML = String(content);
      if (metaEl) metaEl.textContent = (kind === 'night' ? 'Night-Shift Handoff' : 'Morning Twin Debrief') + ' · Loaded ' + new Date().toLocaleTimeString();
    } else {
      bodyEl.innerHTML = '<div class="card-soft">Report unavailable right now: ' + esc((res && res.error) || 'Cloud Brain offline') + '</div>';
    }
  }
  var bLoadMorn = document.getElementById('btnTwinLoadMorning');
  var bLoadNight = document.getElementById('btnTwinLoadNight');
  var bRunTop = document.getElementById('btnTwinRunTopQuest');
  if (bLoadMorn) bLoadMorn.addEventListener('click', function() { loadTwinReport('morning'); });
  if (bLoadNight) bLoadNight.addEventListener('click', function() { loadTwinReport('night'); });
  if (bRunTop) bRunTop.addEventListener('click', async function() {
    if (!window.__twinTopQuestId) { toast('No active quest to run'); return; }
    toast('Running quest step…');
    var r = await apiAction('quest_run', { questId: window.__twinTopQuestId });
    toast(r && r.ok ? 'Quest step complete!' : 'Quest step failed');
    loadTwin();
  });
  document.body.addEventListener('click', async function(e) {
    var fbBtn = e.target.closest('[data-rfb]');
    if (!fbBtn) return;
    var rating = fbBtn.getAttribute('data-rfb');
    var slug = window.__twinTopQuestSlug || 'morning-report';
    var r = await apiAction('twin_feedback', { rating: rating, questSlug: slug });
    toast(r && r.ok ? ('Feedback sent: ' + rating) : 'Feedback failed');
  });

  // Web Share Target Intake (?share=1&url=...&text=...&title=...)
  function handleShareTarget() {
    var params = new URLSearchParams(window.location.search);
    if (params.get('share') !== '1' && !params.get('url') && !params.get('text')) return false;
    var sTitle = params.get('title') || '';
    var sText = params.get('text') || '';
    var sUrl = params.get('url') || '';
    switchWs('knowledge');
    openModal('Capture Shared Link',
      '<form id="shareCaptureForm" class="stack">' +
        '<input id="scTitle" placeholder="Title" value="' + esc(sTitle || sUrl || 'Shared Item') + '" required />' +
        '<input id="scUrl" placeholder="URL (optional)" value="' + esc(sUrl) + '" />' +
        '<textarea id="scText" rows="4" placeholder="Notes / takeaway">' + esc(sText) + '</textarea>' +
        '<div class="row">' +
          '<button type="submit" class="btn-matcha">Save to Memory</button>' +
          '<button type="button" id="btnShareToQuest" class="btn-peach">Turn into Quest</button>' +
        '</div></form>');
    var scForm = document.getElementById('shareCaptureForm');
    if (scForm) scForm.addEventListener('submit', async function(ev) {
      ev.preventDefault();
      var title = document.getElementById('scTitle').value.trim();
      var url = document.getElementById('scUrl').value.trim();
      var text = document.getElementById('scText').value.trim();
      var content = [url ? ('Source: ' + url) : '', text].filter(Boolean).join('\\n\\n') || title;
      var r = await apiAction('kb_to_memory', { domain: 'research', title: title, content: content });
      toast(r && r.ok ? 'Saved shared item to Memory!' : 'Save failed');
      closeModal();
    });
    var scQuest = document.getElementById('btnShareToQuest');
    if (scQuest) scQuest.addEventListener('click', async function() {
      var title = document.getElementById('scTitle').value.trim();
      var url = document.getElementById('scUrl').value.trim();
      var text = document.getElementById('scText').value.trim();
      var r = await apiAction('kb_to_quest', { title: title, sourceUrl: url, description: text });
      toast(r && r.ok ? 'Queued as Quest!' : 'Quest creation failed');
      closeModal();
    });
    return true;
  }

  // ── Living Motion: Pointer/Scroll Parallax, Kintsugi Glaze Sheen, Seal Ripple & Tiger Companion ──
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function triggerSealRipple(el, ev) {
    if (reduceMotion || !el) return;
    try {
      var rect = el.getBoundingClientRect();
      var ring = document.createElement('span');
      ring.className = 'seal-ripple-ring';
      var x = ev && typeof ev.clientX === 'number' ? (ev.clientX - rect.left) : (rect.width / 2);
      var y = ev && typeof ev.clientY === 'number' ? (ev.clientY - rect.top) : (rect.height / 2);
      ring.style.left = x + 'px';
      ring.style.top = y + 'px';
      el.appendChild(ring);
      setTimeout(function() { if (ring.parentNode) ring.remove(); }, 650);
    } catch (e) {}
  }

  document.body.addEventListener('click', function(ev) {
    var btn = ev.target.closest('button, .btn');
    if (btn && (btn.matches('.btn-peach, .btn-matcha, .btn-peri, .btn-butter, [data-ns], [data-rfb], [data-act]'))) {
      triggerSealRipple(btn, ev);
    }
  }, true);

  if (!reduceMotion) {
    var pxRaf = 0;
    var targetPx = 0, targetPy = 0, scrollPy = 0;
    function applyParallax() {
      pxRaf = 0;
      document.querySelectorAll('.hero-banner img.bg-art, .ws-art-banner img.ws-bg').forEach(function(img) {
        img.style.setProperty('--px', targetPx.toFixed(1) + 'px');
        img.style.setProperty('--py', (targetPy + scrollPy).toFixed(1) + 'px');
      });
    }
    window.addEventListener('pointermove', function(ev) {
      targetPx = ((ev.clientX / Math.max(1, window.innerWidth)) - 0.5) * -14;
      targetPy = ((ev.clientY / Math.max(1, window.innerHeight)) - 0.5) * -8;
      if (!pxRaf) pxRaf = requestAnimationFrame(applyParallax);
      var card = ev.target && ev.target.closest ? ev.target.closest('.card, .kpi-card, .report-reader, .kb-card') : null;
      if (card) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', (ev.clientX - r.left).toFixed(0) + 'px');
        card.style.setProperty('--my', (ev.clientY - r.top).toFixed(0) + 'px');
      }
    }, { passive: true });
    window.addEventListener('scroll', function() {
      scrollPy = Math.max(-10, Math.min(10, window.scrollY * -0.02));
      if (!pxRaf) pxRaf = requestAnimationFrame(applyParallax);
    }, { passive: true });
  }

  // Interactive Guardian Tiger Companion whisper reflections
  var COMPANION_WHISPERS = [
    'Quiet brush, steady breath. Protect your first 90 minutes.',
    'The Golden Mean rests between haste and hesitation.',
    'Kintsugi gold honors iteration — ship the refined cut.',
    'One grounded fact outweighs ten scattered feeds.',
    'Check your shoulders, unclench your jaw, breathe low.'
  ];
  var whisperIdx = 0, whisperTimer = null;
  var orbEl = document.getElementById('companionOrb');
  var whisperEl = document.getElementById('companionWhisper');
  function showCompanionWhisper() {
    if (!orbEl || !whisperEl) return;
    orbEl.classList.remove('speaking');
    void orbEl.offsetWidth;
    orbEl.classList.add('speaking');
    var msg = COMPANION_WHISPERS[whisperIdx % COMPANION_WHISPERS.length];
    whisperIdx++;
    whisperEl.textContent = msg;
    whisperEl.classList.add('show');
    if (whisperTimer) clearTimeout(whisperTimer);
    whisperTimer = setTimeout(function() { whisperEl.classList.remove('show'); }, 4200);
  }
  if (orbEl) {
    orbEl.addEventListener('click', showCompanionWhisper);
    orbEl.addEventListener('keydown', function(ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); showCompanionWhisper(); }
    });
  }

  // Boot Workspace (hash deep-link or share target or Lounge)
  if (!handleShareTarget()) {
    var hashWs = (window.location.hash || '').replace(/^#/, '').trim();
    var validWs = ['overview', 'twin', 'knowledge', 'memory', 'ops', 'settings'];
    if (validWs.indexOf(hashWs) !== -1 && hashWs !== 'overview') {
      switchWs(hashWs);
      if (hashWs === 'twin') {
        loadTwinReport('morning');
      }
    } else {
      loadOverview();
    }
  }
})();
`;

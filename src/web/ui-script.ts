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
    if (window.mermaid && document.querySelector('.mermaid[data-mermaid-src]')) {
      initMermaidForTheme();
      hydrateRichMarkdown(document.body);
    }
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

  function renderMarkdown(raw) {
    var src = String(raw == null ? '' : raw).replace(/\\r\\n/g, '\\n');
    if (!src.trim()) return '<span style="color:var(--muted);">No content.</span>';
    var mermaidBlocks = [];
    src = src.replace(/\`\`\`mermaid\\s*\\n([\\s\\S]*?)\`\`\`/gi, function(_, code) {
      var idx = mermaidBlocks.length;
      mermaidBlocks.push(String(code || '').trim());
      return '\\n@@MERMAIDBLOCK_' + idx + '@@\\n';
    });
    function restoreMermaid(html) {
      return html.replace(/(?:<p>)?@@MERMAIDBLOCK_(\\d+)@@(?:<\\/p>)?/g, function(_, idxStr) {
        var code = mermaidBlocks[Number(idxStr)] || '';
        var safe = esc(code);
        return '<div class="mermaid" data-mermaid-src="' + safe + '">' + safe + '</div>';
      });
    }
    if (window.marked && typeof window.marked.parse === 'function') {
      try {
        var parsed = window.marked.parse(src, { breaks: true, gfm: true });
        return restoreMermaid(String(parsed));
      } catch (e) {}
    }
    var codeBlocks = [];
    src = src.replace(/\`\`\`([a-zA-Z0-9_-]*)\\n([\\s\\S]*?)\`\`\`/g, function(_, lang, code) {
      var idx = codeBlocks.length;
      codeBlocks.push('<pre><code>' + esc(code) + '</code></pre>');
      return '@@CODEBLOCK_' + idx + '@@';
    });
    var lines = src.split('\\n');
    var out = [];
    var inUl = false, inOl = false, inTable = false, tableHeadDone = false;
    function closeLists() {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (inOl) { out.push('</ol>'); inOl = false; }
    }
    function closeTable() {
      if (inTable) { out.push('</tbody></table>'); inTable = false; tableHeadDone = false; }
    }
    function inlineFmt(t) {
      var s = esc(t);
      s = s.replace(/\`([^\`]+)\`/g, '<code>$1</code>');
      s = s.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
      s = s.replace(/(^|\\s)\\*([^*]+)\\*(?=\\s|$|[.,;:!?])/g, '$1<em>$2</em>');
      s = s.replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
      return s;
    }
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var trim = ln.trim();
      if (!trim) { closeLists(); closeTable(); continue; }
      var cbMatch = trim.match(/^@@CODEBLOCK_(\\d+)@@$/);
      if (cbMatch) { closeLists(); closeTable(); out.push(codeBlocks[Number(cbMatch[1])]); continue; }
      if (/^---+$/.test(trim)) { closeLists(); closeTable(); out.push('<hr />'); continue; }
      var hMatch = trim.match(/^(#{1,4})\\s+(.*)$/);
      if (hMatch) {
        closeLists(); closeTable();
        var lvl = hMatch[1].length;
        out.push('<h' + lvl + '>' + inlineFmt(hMatch[2]) + '</h' + lvl + '>');
        continue;
      }
      if (trim.indexOf('|') === 0 && trim.lastIndexOf('|') > 0) {
        closeLists();
        var cells = trim.split('|').slice(1, -1).map(function(c) { return c.trim(); });
        if (cells.every(function(c) { return /^:?-{2,}:?$/.test(c); })) { tableHeadDone = true; continue; }
        if (!inTable) {
          out.push('<table><thead><tr>' + cells.map(function(c) { return '<th>' + inlineFmt(c) + '</th>'; }).join('') + '</tr></thead><tbody>');
          inTable = true;
        } else {
          out.push('<tr>' + cells.map(function(c) { return '<td>' + inlineFmt(c) + '</td>'; }).join('') + '</tr>');
        }
        continue;
      } else if (inTable) { closeTable(); }
      if (trim.indexOf('> ') === 0) {
        closeLists();
        out.push('<blockquote>' + inlineFmt(trim.slice(2)) + '</blockquote>');
        continue;
      }
      var ulMatch = trim.match(/^[-*]\\s+(.*)$/);
      if (ulMatch) {
        if (inOl) { out.push('</ol>'); inOl = false; }
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push('<li>' + inlineFmt(ulMatch[1]) + '</li>');
        continue;
      }
      var olMatch = trim.match(/^\\d+\\.\\s+(.*)$/);
      if (olMatch) {
        if (inUl) { out.push('</ul>'); inUl = false; }
        if (!inOl) { out.push('<ol>'); inOl = true; }
        out.push('<li>' + inlineFmt(olMatch[1]) + '</li>');
        continue;
      }
      closeLists();
      out.push('<p>' + inlineFmt(trim) + '</p>');
    }
    closeLists();
    closeTable();
    return out.join('').replace(/(?:<p>)?@@MERMAIDBLOCK_(\\d+)@@(?:<\\/p>)?/g, function(_, idxStr) {
      var code = mermaidBlocks[Number(idxStr)] || '';
      var safe = esc(code);
      return '<div class="mermaid" data-mermaid-src="' + safe + '">' + safe + '</div>';
    });
  }

  function initMermaidForTheme() {
    if (!window.mermaid || typeof window.mermaid.initialize !== 'function') return;
    var isLight = root.getAttribute('data-theme') === 'light';
    try {
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'loose',
        theme: isLight ? 'base' : 'dark',
        themeVariables: isLight
          ? {
              primaryColor: '#E5E1D2',
              primaryTextColor: '#111C19',
              primaryBorderColor: '#8A661C',
              lineColor: '#154E56',
              secondaryColor: '#CED4CA',
              tertiaryColor: '#DCD8C9',
              fontFamily: 'Space Grotesk, system-ui, sans-serif'
            }
          : {
              primaryColor: '#182723',
              primaryTextColor: '#F4F1E8',
              primaryBorderColor: '#EBC86E',
              lineColor: '#5CE0B2',
              secondaryColor: '#111C19',
              tertiaryColor: '#0B1210',
              fontFamily: 'Space Grotesk, system-ui, sans-serif'
            }
      });
    } catch (e) {}
  }

  function hydrateRichMarkdown(rootEl) {
    if (!rootEl) return;
    if (window.mermaid && typeof window.mermaid.run === 'function') {
      initMermaidForTheme();
      var blocks = rootEl.querySelectorAll('.mermaid[data-mermaid-src]');
      if (blocks && blocks.length) {
        blocks.forEach(function(el) {
          el.removeAttribute('data-processed');
          el.textContent = el.getAttribute('data-mermaid-src') || '';
        });
        try {
          var res = window.mermaid.run({ nodes: Array.prototype.slice.call(blocks) });
          if (res && typeof res.catch === 'function') {
            res.catch(function(err) {
              blocks.forEach(function(el) {
                if (!el.querySelector('svg')) {
                  el.innerHTML = '<pre><code>' + esc(el.getAttribute('data-mermaid-src') || '') + '</code></pre><div style="font-size:11px;color:var(--danger);">Diagram error: ' + esc(err && err.message || 'invalid syntax') + '</div>';
                }
              });
            });
          }
        } catch (err) {}
      }
    }
    if (typeof window.renderMathInElement === 'function') {
      try {
        window.renderMathInElement(rootEl, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false }
          ],
          throwOnError: false
        });
      } catch (e) {}
    }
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
    if (window.mermaid && document.querySelector('.mermaid[data-mermaid-src]')) {
      initMermaidForTheme();
      hydrateRichMarkdown(document.body);
    }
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
    if (typeof window.__refreshScrollParallax === 'function') {
      setTimeout(window.__refreshScrollParallax, 80);
    }
  }

  document.querySelectorAll('[data-ws]').forEach(function(btn) {
    btn.addEventListener('click', function() { switchWs(btn.getAttribute('data-ws')); });
  });

  document.getElementById('btnRefreshActive').addEventListener('click', function() {
    loadWorkspace(activeWs);
    toast('Refreshed ' + activeWs);
  });

  // ── Loaders ──
  var activeStreamFilter = 'all';
  var cachedStreamItems = [];
  var activeFocusSession = null;

  function renderStream() {
    var streamEl = document.getElementById('activityStream');
    if (!streamEl) return;
    var items = activeStreamFilter === 'all'
      ? cachedStreamItems
      : cachedStreamItems.filter(function(s) { return s.kind === activeStreamFilter; });
    if (!items.length) {
      streamEl.innerHTML = '<div style="color:var(--muted);">No matching events right now. Log a quick bet above.</div>';
      return;
    }
    streamEl.innerHTML = items.slice(0, 12).map(function(s, idx) {
      var tag = s.kind === 'trade' ? 'TRADE' : s.kind === 'cloud' ? 'TWIN' : s.kind === 'cron' ? 'CRON' : 'SONIC';
      var cls = s.kind === 'trade' ? 'peach' : s.kind === 'cloud' ? 'peri' : s.kind === 'cron' ? 'butter' : 'matcha';
      return '<div class="list-item" style="cursor:pointer;" data-sidx="' + cachedStreamItems.indexOf(s) + '"><div class="between"><span class="row" style="gap:8px;"><span class="chip ' + cls + '">' + tag + '</span><strong>' + esc(s.title) + '</strong></span><span class="chip">' + esc(relTime(s.at)) + '</span></div><div style="font-size:12.5px;color:var(--muted);">' + esc(s.detail) + '</div></div>';
    }).join('');
  }

  function syncFocusTimerUi() {
    var btn = document.getElementById('btnFocusTimerToggle');
    var chip = document.getElementById('focusTimerChip');
    if (!btn || !chip) return;
    if (activeFocusSession) {
      var mins = activeFocusSession.elapsedMinutes || Math.max(0, Math.round((Date.now() - Date.parse(activeFocusSession.startedAt || '')) / 60000));
      chip.textContent = 'Live · ' + mins + 'm';
      chip.className = 'chip matcha';
      btn.textContent = 'Stop & Log Timer';
      btn.className = 'btn-sm btn-peach';
    } else {
      chip.textContent = 'Idle';
      chip.className = 'chip peach';
      btn.textContent = 'Start Focus Timer';
      btn.className = 'btn-sm btn-peri';
    }
  }

  async function loadOverview() {
    var d = await apiGet('/api/dashboard?view=overview');
    if (!d || !d.ok) return;
    var dot = document.getElementById('cloudDot');
    var cTxt = document.getElementById('cloudStatusText');
    dot.className = 'status-dot ' + (d.cloud.reachable ? 'ok' : 'err');
    cTxt.textContent = d.cloud.reachable ? 'Cloud Brain Online' : 'Cloud Brain Offline';

    var sig = d.operator.lastHumanSignalAt;
    document.getElementById('signalPill').textContent = sig ? ('Last signal: ' + relTime(sig)) : 'No signal yet';

    var loggedH = Number(d.trades.summary.today.focusHours || 0);
    var calH = Number(d.trades.summary.today.calendarFocusHours || 0);
    activeFocusSession = d.operator.activeSession || null;
    syncFocusTimerUi();
    document.getElementById('kpiTodayFocus').textContent = (loggedH || 0) + 'h';
    document.getElementById('kpiTodayTrades').textContent = (d.trades.summary.today.tradesCount || 0) + ' trade(s) today';
    var calHint = document.getElementById('kpiTodayCalHint');
    if (calHint) {
      calHint.textContent = calH > 0 ? ('IST · +' + calH + 'h scheduled on calendar') : 'IST day boundary';
    }
    document.getElementById('kpiWeekFocus').textContent = (d.trades.summary.week.focusHours || 0) + 'h';
    document.getElementById('kpiWeekFacts').textContent = (d.trades.summary.week.factsCount || 0) + ' fact(s) · 7d';
    document.getElementById('kpiEnergy').textContent = String(d.operator.averageEnergyDelta || 0);
    voiceEnabled = d.operator.voiceBriefings !== false;
    document.getElementById('kpiVoice').textContent = voiceEnabled ? 'ON' : 'OFF';
    document.getElementById('nightModeBadge').textContent = (d.cloud.health && d.cloud.health.nightShiftMode) || 'pending';

    cachedStreamItems = d.stream || [];
    renderStream();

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

    renderPortfolioTelemetry(d.portfolioAnalytics);
  }

  function renderPortfolioTelemetry(pa) {
    var body = document.getElementById('portfolioTelemetryBody');
    var badge = document.getElementById('portfolioTelemetryBadge');
    if (!body) return;
    if (!pa || !pa.configured) {
      if (badge) badge.textContent = 'Private · Standby';
      body.innerHTML = '<div style="color:var(--muted);font-size:13px;">Portfolio telemetry waiting for Firestore rollup data.</div>';
      return;
    }
    var r7 = pa.rolling7d || {};
    var r30 = pa.rolling30d || {};
    var lt = pa.lifetime || {};
    if (badge) badge.textContent = '7d: ' + (r7.pageViews || 0) + ' · 30d: ' + (r30.pageViews || 0);
    function fmtList(items) {
      if (!items || !items.length) return '<span style="color:var(--muted);">—</span>';
      return items.slice(0, 4).map(function(x) {
        return '<span class="chip" style="margin:2px 4px 2px 0;">' + esc(x.key) + ' (' + x.count + ')</span>';
      }).join('');
    }
    var f = r7.scrollDepthFunnel || {};
    body.innerHTML = [
      '<div class="grid-4" style="gap:8px;">',
      '  <div class="list-item"><div class="kicker">7d Views / Uniques</div><strong style="font-size:18px;">' + (r7.pageViews || 0) + ' / ' + (r7.uniques || 0) + '</strong></div>',
      '  <div class="list-item"><div class="kicker">30d Views / Uniques</div><strong style="font-size:18px;">' + (r30.pageViews || 0) + ' / ' + (r30.uniques || 0) + '</strong></div>',
      '  <div class="list-item"><div class="kicker">Lifetime Views</div><strong style="font-size:18px;">' + (lt.pageViews || 0) + '</strong></div>',
      '  <div class="list-item"><div class="kicker">Avg Dwell (7d)</div><strong style="font-size:18px;">' + (r7.avgDwellSeconds || 0) + 's</strong></div>',
      '</div>',
      '<div class="grid-2" style="gap:8px;">',
      '  <div class="list-item"><div class="kicker">Top Pages (7d)</div><div style="margin-top:4px;">' + fmtList(r7.topPages) + '</div></div>',
      '  <div class="list-item"><div class="kicker">Countries &amp; Cities (7d)</div><div style="margin-top:4px;">' + fmtList((r7.topCountries || []).concat(r7.topCities || [])) + '</div></div>',
      '  <div class="list-item"><div class="kicker">Referrers &amp; ?ref= (7d)</div><div style="margin-top:4px;">' + fmtList((r7.topReferrers || []).concat(r7.refBreakdown || [])) + '</div></div>',
      '  <div class="list-item"><div class="kicker">Top Intents &amp; Scroll Funnel (7d)</div><div style="margin-top:4px;">' + fmtList(r7.topIntentClicks) + '<div style="font-size:11px;color:var(--muted);margin-top:4px;">Scroll: 25%:' + (f['25'] || 0) + ' · 50%:' + (f['50'] || 0) + ' · 75%:' + (f['75'] || 0) + ' · 100%:' + (f['100'] || 0) + '</div></div></div>',
      '</div>',
    ].join('');
  }

  var editorMode = 'preview';
  function applyEditorMode() {
    var wrap = document.getElementById('workspaceEditorWrap');
    var prev = document.getElementById('workspaceEditorPreview');
    var area = document.getElementById('workspaceEditorArea');
    if (!wrap || !prev || !area) return;
    wrap.classList.toggle('md-split', editorMode === 'split');
    prev.style.display = (editorMode === 'raw') ? 'none' : 'block';
    area.style.display = (editorMode === 'preview') ? 'none' : 'block';
    if (editorMode !== 'raw' && area.value) {
      prev.innerHTML = renderMarkdown(area.value);
      hydrateRichMarkdown(prev);
    }
    document.querySelectorAll('#editorModeToggle [data-edmode]').forEach(function(b) {
      b.classList.toggle('active', b.getAttribute('data-edmode') === editorMode);
    });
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
    window.__twinQuests = quests;
    window.__twinRecentRuns = d.recentRuns || [];
    window.__twinTopQuestId = quests[0] ? String(quests[0].id || '') : '';
    window.__twinTopQuestSlug = quests[0] ? String(quests[0].slug || '') : '';
    qEl.innerHTML = quests.length ? quests.map(function(q) {
      var isPaused = q.status === 'paused';
      var nextStatus = isPaused ? 'queued' : 'paused';
      var nextPrio = Math.min(10, Number(q.priority || 5) + 1);
      var runsCount = Number(q.runs_count || 0);
      var critique = q.last_critique_score != null ? Number(q.last_critique_score).toFixed(1) : '—';
      var lastRun = q.last_run_at ? relTime(q.last_run_at) : 'never';
      return '<div class="list-item">' +
        '<div class="between"><strong>' + esc(q.title) + '</strong><span class="chip peri">P' + esc(q.priority) + ' · ' + esc(q.status) + '</span></div>' +
        '<div class="row" style="gap:6px; font-size:11.5px;"><span class="chip">Runs: ' + runsCount + '</span><span class="chip butter">Critique: ' + esc(critique) + '</span><span class="chip">Last: ' + esc(lastRun) + '</span></div>' +
        '<div style="font-size:12.5px;color:var(--muted);">' + esc((q.last_summary || q.goal || '').slice(0, 150)) + '</div>' +
        '<div class="row">' +
          '<button class="btn-sm btn-peri" data-qinspect="' + esc(q.slug) + '" title="Open goal, run history & formatted artifact output">Inspect &amp; Outputs</button>' +
          '<button class="btn-sm btn-matcha" data-qrun="' + esc(q.id) + '" title="Execute one autonomous step right now">Run Step</button>' +
          '<button class="btn-sm" data-qstatus="' + esc(q.slug) + ':' + nextStatus + '" title="Pause or resume quest">' + (isPaused ? 'Resume' : 'Pause') + '</button>' +
          '<button class="btn-sm" data-qprio="' + esc(q.slug) + ':' + nextPrio + '" title="Increase priority">P+</button>' +
          '<button class="btn-sm" data-qfb="deeper:' + esc(q.slug) + '" title="Ask Twin to go deeper">Deeper</button>' +
          '<button class="btn-sm" data-qfb="pivot:' + esc(q.slug) + '" title="Pivot direction">Pivot</button>' +
          '<button class="btn-sm btn-danger" data-qdel="' + esc(q.slug) + '" title="Archive quest">Archive</button>' +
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
    applyEditorMode();

    var skEl = document.getElementById('twinSkills');
    window.__twinSkills = d.skills || [];
    skEl.innerHTML = (d.skills || []).map(function(s, i) {
      return '<button type="button" class="chip matcha skill-chip" data-skillidx="' + i + '">' + esc(s.slug) + ' (' + esc(s.uses || 0) + ')</button>';
    }).join('') || '<span class="chip">No skills</span>';

    var lgEl = document.getElementById('twinLogs');
    lgEl.innerHTML = (d.logs || []).slice(0, 16).map(function(l) {
      return '<div class="card-soft" style="padding:7px 10px;font-size:12px;"><span class="mono" style="color:var(--peri);">' + esc(l.kind) + '</span> <span style="color:var(--muted);">· ' + esc(relTime(l.created_at)) + '</span><div>' + esc((l.detail || '').slice(0, 120)) + '</div></div>';
    }).join('') || '<div style="color:var(--muted);">No logs yet.</div>';
  }

  var kbQuadrant = '';
  var kbSource = 'all';
  async function loadKnowledge() {
    var q = (document.getElementById('kbSearchInput').value || '').trim();
    var url = '/api/dashboard?view=knowledge&q=' + encodeURIComponent(q) + '&quadrant=' + encodeURIComponent(kbQuadrant) + '&source=' + encodeURIComponent(kbSource);
    var d = await apiGet(url);
    if (!d || !d.ok) return;
    var grid = document.getElementById('kbResultsGrid');
    var countEl = document.getElementById('kbResultCount');
    var items = d.items || [];
    window.__kbItems = items;
    if (countEl) {
      var nBadge = d.notionCount ? (' · ' + d.notionCount + ' Notion') : '';
      countEl.textContent = (d.total || items.length) + ' item(s)' + nBadge;
    }
    var errBanner = (d.errors && d.errors.length)
      ? '<div class="card-soft" style="grid-column:1/-1;border-color:var(--danger);font-size:12px;">⚠️ Degraded: ' + esc(d.errors.join(' · ')) + '</div>'
      : '';
    grid.innerHTML = errBanner + (items.length ? items.map(function(it, idx) {
      var badges = '';
      if (it.source === 'notion' || it.source === 'both') badges += '<span class="chip butter">Notion</span>';
      if (it.source === 'graph' || it.source === 'both') badges += '<span class="chip peri">Graph</span>';
      if (it.telegramUrl) badges += '<span class="chip matcha">Video</span>';
      return '<div class="kb-card" data-kbidx="' + idx + '">' +
        '<div class="between" style="margin-bottom:4px;"><span class="chip peach">' + esc(it.quadrant || it.type || 'concept') + '</span><span class="row" style="gap:4px;">' + badges + '</span></div>' +
        '<div class="kb-card-title">' + esc(it.title) + '</div>' +
        '<div style="font-size:12.5px;color:var(--muted);line-height:1.55;">' + esc((it.takeaway || it.description || '').slice(0, 140)) + '</div>' +
      '</div>';
    }).join('') : '<div style="color:var(--muted);">No matching vault items.</div>');

    var bt = d.biTemporalGraph || { nodes: [], edges: [], branches: [] };
    var btEl = document.getElementById('biTemporalNodes');
    var btNodes = bt.nodes || [];
    var btEdges = bt.edges || [];
    var countChip = document.getElementById('skillTreeCountChip');
    if (countChip) {
      countChip.textContent = btNodes.length + ' nodes' + (bt.seededFallback ? ' · seeded' : ' · live');
    }
    if (!btNodes.length && !btEdges.length) {
      btEl.innerHTML = '<div class="card-soft" style="color:var(--muted);">No bi-temporal graph nodes loaded yet. Cloud Graph may be offline or empty for this query.</div>';
    } else {
      btEl.innerHTML = btNodes.slice(0, 30).map(function(n) {
        return '<div class="list-item" style="cursor:pointer;" data-stpick="' + esc(n.id || n.title) + '"><div class="between"><strong>' + esc(n.title) + '</strong><span class="row" style="gap:4px;"><span class="chip butter">' + esc(n.branch || 'core') + '</span><span class="chip peri">' + esc(n.state || 'active') + '</span></span></div><div style="font-size:12px;color:var(--muted);">' + esc(n.next_atom || (n.tags || []).join(', ')) + '</div></div>';
      }).join('') + (btEdges.length ? '<div style="margin-top:8px;font-weight:700;">Edges (' + btEdges.length + ')</div>' + btEdges.slice(0, 24).map(function(e) {
        return '<div class="card-soft" style="font-size:12px;"><code>' + esc(e.source_id) + '</code> — <b>' + esc(e.relation) + '</b> → <code>' + esc(e.target_id) + '</code> ' + (e.superseded_at ? '<span class="chip">superseded</span>' : '<span class="chip matcha">active</span>') + '</div>';
      }).join('') : '');
    }
    if (typeof window.__setSkillTreeData === 'function') {
      window.__setSkillTreeData(btNodes, btEdges, bt.branches || []);
    }
  }

  var memDomain = '';
  var allMemRecs = [];
  function renderMemoryRecords() {
    var grid = document.getElementById('memoryRecordsGrid');
    if (!grid) return;
    var q = ((document.getElementById('memSearchInput') && document.getElementById('memSearchInput').value) || '').trim().toLowerCase();
    var recs = q ? allMemRecs.filter(function(r) {
      return (String(r.title || '') + ' ' + String(r.key || '') + ' ' + String(r.content || '')).toLowerCase().includes(q);
    }) : allMemRecs;
    window.__memRecs = recs;
    grid.innerHTML = recs.length ? recs.map(function(r, idx) {
      return '<div class="list-item" style="cursor:pointer;" data-memview="' + idx + '"><div class="between"><strong>' + esc(r.title || r.key) + '</strong><span class="chip butter">' + esc(r.domain) + '</span></div>' +
        '<div class="md-rendered" style="font-size:12px;color:var(--muted);max-height:84px;overflow:hidden;">' + renderMarkdown((r.content || '').slice(0, 260)) + '</div>' +
        '<div class="row"><button class="btn-sm btn-peri" data-memview="' + idx + '">Read</button><button class="btn-sm" data-memedit="' + idx + '">Edit</button><button class="btn-sm btn-danger" data-memdel="' + esc(r.domain + '|' + r.key) + '">Delete</button></div></div>';
    }).join('') : '<div style="color:var(--muted);">No memory records match this filter.</div>';
  }

  async function loadMemory() {
    var d = await apiGet('/api/dashboard?view=memory&domain=' + encodeURIComponent(memDomain));
    if (!d || !d.ok) return;
    allMemRecs = d.records || [];
    renderMemoryRecords();

    document.getElementById('studyDecksRow').innerHTML = (d.studyDecks || []).map(function(sd) {
      var tagsHtml = (sd.tags || []).slice(0, 3).map(function(tg) { return '<span class="chip">' + esc(tg) + '</span>'; }).join('');
      return '<div class="deck-card">' +
        '<div class="between"><strong>' + esc(sd.title) + '</strong><span class="chip peri">' + esc(sd.id) + '</span></div>' +
        '<div style="font-size:12px;color:var(--muted);">' + esc(sd.examRules || 'Active-recall practice deck') + '</div>' +
        '<div class="between"><div class="row" style="gap:4px;">' + tagsHtml + '</div><button type="button" class="btn-sm btn-matcha" data-deckstart="' + esc(sd.id) + '">Practice Deck</button></div>' +
      '</div>';
    }).join('') || '<div style="color:var(--muted);">No study decks configured.</div>';
  }

  function renderCalendarAgenda(events) {
    var el = document.getElementById('opsCalendarList');
    if (!el) return;
    if (!events || !events.length) {
      el.innerHTML = '<div class="card-soft" style="color:var(--muted);">No calendar blocks in the next 7 days. Click <strong>+ Add Block</strong> or <strong>Auto-Organize Day</strong>!</div>';
      return;
    }
    var groups = {};
    events.forEach(function(ev) {
      var dStr = ev.startTime && !isNaN(Date.parse(ev.startTime))
        ? new Date(ev.startTime).toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'Asia/Kolkata' })
        : 'Upcoming';
      if (!groups[dStr]) groups[dStr] = [];
      groups[dStr].push(ev);
    });
    el.innerHTML = Object.keys(groups).map(function(day) {
      var rows = groups[day].map(function(e) {
        var cat = String(e.category || 'focus').toLowerCase();
        var tLabel = e.startTime && !isNaN(Date.parse(e.startTime))
          ? new Date(e.startTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) + ' IST'
          : String(e.startTime || '');
        return '<div class="cal-ev cat-' + esc(cat) + '"><span><strong>' + esc(e.title) + '</strong></span><span class="row" style="gap:5px;"><span class="chip">' + esc(cat) + '</span><span class="mono" style="font-size:11px;color:var(--muted);">' + esc(tLabel) + '</span></span></div>';
      }).join('');
      return '<div class="cal-day-group"><div class="cal-day-hdr">' + esc(day) + '</div>' + rows + '</div>';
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

    document.getElementById('opsSensorsList').innerHTML = (d.sensors || []).map(function(s) {
      return '<div class="card-soft between"><span><strong>' + esc(s.source) + '</strong></span><span class="chip ' + (s.is_fresh ? 'matcha' : '') + '">' + (s.is_fresh ? 'fresh' : 'stale') + ' · ' + esc(relTime(s.updated_at)) + '</span></div>';
    }).join('') || '<div style="color:var(--muted);">No sensor readings yet.</div>';

    document.getElementById('opsSonicList').innerHTML = (d.sonicMind.recentTracks || []).slice(0, 6).map(function(t) {
      return '<div class="card-soft"><strong>' + esc(t.title) + '</strong> <span style="color:var(--muted);font-size:12px;">' + esc(t.artist || '') + '</span></div>';
    }).join('') || '<div style="color:var(--muted);">No recent FabricPipe tracks.</div>';

    renderCalendarAgenda(d.calendar && d.calendar.events);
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

  // KB source & quadrant controls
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
  document.querySelectorAll('#kbSourceFilters [data-kbsource]').forEach(function(b) {
    b.addEventListener('click', function() {
      document.querySelectorAll('#kbSourceFilters [data-kbsource]').forEach(function(x) { x.classList.remove('active'); });
      b.classList.add('active');
      kbSource = b.getAttribute('data-kbsource') || 'all';
      loadKnowledge();
    });
  });
  // Stream filter pills
  document.querySelectorAll('#streamFilters [data-sfilt]').forEach(function(b) {
    b.addEventListener('click', function() {
      document.querySelectorAll('#streamFilters [data-sfilt]').forEach(function(x) { x.classList.remove('active'); });
      b.classList.add('active');
      activeStreamFilter = b.getAttribute('data-sfilt') || 'all';
      renderStream();
    });
  });
  // Memory search filter
  var memSearchInp = document.getElementById('memSearchInput');
  if (memSearchInp) memSearchInp.addEventListener('input', renderMemoryRecords);
  // Brain editor mode toggle & live split preview
  document.querySelectorAll('#editorModeToggle [data-edmode]').forEach(function(b) {
    b.addEventListener('click', function() {
      editorMode = b.getAttribute('data-edmode') || 'preview';
      applyEditorMode();
    });
  });
  var wsArea = document.getElementById('workspaceEditorArea');
  if (wsArea) wsArea.addEventListener('input', function() {
    if (editorMode === 'split') {
      var prev = document.getElementById('workspaceEditorPreview');
      if (prev) {
        prev.innerHTML = renderMarkdown(wsArea.value);
        hydrateRichMarkdown(prev);
      }
    }
  });
  // Focus Timer start/stop
  var fTimerBtn = document.getElementById('btnFocusTimerToggle');
  if (fTimerBtn) fTimerBtn.addEventListener('click', async function() {
    if (activeFocusSession) {
      var sr = await apiAction('focus_session_stop', { summary: activeFocusSession.taskDescription, startedAt: activeFocusSession.startedAt });
      toast(sr && sr.ok ? ('Logged ' + sr.elapsedHours + 'h focus session!') : 'Could not stop timer');
      activeFocusSession = null;
      syncFocusTimerUi();
      loadOverview();
    } else {
      var inp = document.getElementById('quickLogInput');
      var task = (inp && inp.value.trim()) || 'Deep Focus Block';
      var sr2 = await apiAction('focus_session_start', { taskDescription: task, focusExpectedHours: 1 });
      if (sr2 && sr2.ok) {
        activeFocusSession = sr2.activeSession;
        syncFocusTimerUi();
        toast('Focus timer started: ' + task);
      } else {
        toast('Could not start focus timer');
      }
    }
  });
  // Quick presets
  document.querySelectorAll('[data-quickpreset]').forEach(function(b) {
    b.addEventListener('click', async function() {
      var p = b.getAttribute('data-quickpreset').split('|');
      var r = await apiAction('log_trade', { text: p[0], focusActualHours: Number(p[1] || 0.5) });
      toast(r && r.ok ? ('Logged: ' + p[0]) : 'Log failed');
      loadOverview();
    });
  });
  function setKbMode(mode, subMode) {
    var isCards = mode === 'cards';
    document.getElementById('kbCardsPane').style.display = isCards ? '' : 'none';
    document.getElementById('kbGraphPane').style.display = isCards ? 'none' : '';
    var cBtn = document.getElementById('btnKbModeCards');
    var gBtn = document.getElementById('btnKbModeGraph');
    var glBtn = document.getElementById('btnKbModeGraphList');
    if (cBtn) { cBtn.classList.toggle('btn-peri', isCards); cBtn.setAttribute('aria-pressed', isCards ? 'true' : 'false'); }
    if (gBtn) { gBtn.classList.toggle('btn-peri', !isCards && subMode !== 'list'); gBtn.setAttribute('aria-pressed', (!isCards && subMode !== 'list') ? 'true' : 'false'); }
    if (glBtn) { glBtn.classList.toggle('btn-peri', !isCards && subMode === 'list'); glBtn.setAttribute('aria-pressed', (!isCards && subMode === 'list') ? 'true' : 'false'); }
    if (!isCards && typeof window.__setKbGraphSub === 'function') {
      window.__setKbGraphSub(subMode === 'list' ? 'list' : '3d');
    }
  }
  document.getElementById('btnKbModeCards').addEventListener('click', function() { setKbMode('cards'); });
  document.getElementById('btnKbModeGraph').addEventListener('click', function() { setKbMode('graph', '3d'); });
  var glModeBtn = document.getElementById('btnKbModeGraphList');
  if (glModeBtn) glModeBtn.addEventListener('click', function() { setKbMode('graph', 'list'); });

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
        '<select id="ncJobType"><option value="reminder">reminder</option><option value="prompt">prompt (AI Co-Pilot)</option><option value="instagram_sync">instagram_sync</option></select>' +
        '<input id="ncInterval" placeholder="interval (e.g. 2h) or cron (e.g. 0 13 * * *)" value="6h" required />' +
        '<input id="ncWindow" placeholder="active window optional (e.g. 09:00-22:00)" />' +
        '<textarea id="ncMsg" rows="3" placeholder="Reminder or prompt message" required></textarea>' +
        '<button type="submit" class="btn-peach">Create Cron</button></form>');
    document.getElementById('newCronForm').addEventListener('submit', async function(e) {
      e.preventDefault();
      var raw = document.getElementById('ncInterval').value.trim();
      var win = document.getElementById('ncWindow').value.trim();
      var payload = {
        key: document.getElementById('ncKey').value,
        title: document.getElementById('ncTitle').value,
        message: document.getElementById('ncMsg').value,
        jobType: document.getElementById('ncJobType').value || 'reminder',
        channel: 'telegram',
        timezone: 'Asia/Kolkata'
      };
      if (win) payload.activeWindow = win;
      if (raw.split(' ').length >= 5) payload.schedule = raw; else payload.interval = raw;
      var res = await apiAction('cron_create', payload);
      closeModal();
      toast(res && res.ok ? 'Cron created!' : 'Failed');
      loadOps();
    });
  });

  // Daytime Cron Presets
  var CRON_PRESETS = {
    midday: { key: 'midday_focus_prompt', title: 'Midday Focus Check (13:30 IST)', schedule: '30 13 * * *', timezone: 'Asia/Kolkata', jobType: 'prompt', channel: 'telegram', message: 'Midday check-in: what single focus block protects your afternoon momentum?' },
    afternoon: { key: 'afternoon_checkin', title: 'Afternoon Check-In (17:00 IST)', schedule: '0 17 * * *', timezone: 'Asia/Kolkata', jobType: 'prompt', channel: 'telegram', message: 'Afternoon review: log your completed work and plan a clean evening wind-down.' },
    hydration: { key: 'hydration_stretch_90m', title: 'Hydration & Stretch Loop', interval: '90m', activeWindow: '09:00-22:00', timezone: 'Asia/Kolkata', jobType: 'reminder', channel: 'telegram', message: 'Drink water, unclench shoulders, look 20ft away for 20 seconds.' },
    evening: { key: 'evening_4f_reflection', title: 'Evening 4F Reflection (21:30 IST)', schedule: '30 21 * * *', timezone: 'Asia/Kolkata', jobType: 'prompt', channel: 'telegram', message: 'Evening 4F settlement: Focus, Facts, Funds, Feedback — log one win and one adjustment.' }
  };
  document.querySelectorAll('[data-cronpreset]').forEach(function(b) {
    b.addEventListener('click', async function() {
      var p = CRON_PRESETS[b.getAttribute('data-cronpreset')];
      if (!p) return;
      var r = await apiAction('cron_create', p);
      toast(r && r.ok ? ('Added: ' + p.title) : ('Could not add preset: ' + ((r && r.error) || 'error')));
      loadOps();
    });
  });

  // Refresh Sensors button
  var btnRefSens = document.getElementById('btnRefreshSensors');
  if (btnRefSens) btnRefSens.addEventListener('click', async function() {
    toast('Refreshing sensors & GitHub…');
    var r = await apiAction('sensor_refresh', {});
    if (r && r.ok) {
      var commits = r.recentCommits || [];
      var sumEl = document.getElementById('opsGithubSummary');
      if (sumEl) {
        sumEl.innerHTML = 'Refreshed ' + esc(relTime(r.refreshedAt)) + ' · <strong>' + commits.length + '</strong> GitHub event(s) · <strong>' + esc(r.calendarEventsCount || 0) + '</strong> calendar block(s)' +
          (commits.length ? '<div style="margin-top:6px;">' + commits.slice(0, 3).map(function(c) { return '<div class="card-soft" style="padding:5px 8px;margin-top:4px;font-size:11.5px;"><code>' + esc(c.repo) + '</code> — ' + esc(c.message) + '</div>'; }).join('') + '</div>' : '');
      }
      toast('Sensors refreshed!');
    } else {
      toast('Sensor refresh failed');
    }
  });

  // Embedded Calendar Controls
  var btnCalAdd = document.getElementById('btnCalAddBlock');
  if (btnCalAdd) btnCalAdd.addEventListener('click', function() {
    var def = new Date(Date.now() + 30 * 60000);
    var pad = function(n) { return String(n).padStart(2, '0'); };
    var localIso = def.getFullYear() + '-' + pad(def.getMonth() + 1) + '-' + pad(def.getDate()) + 'T' + pad(def.getHours()) + ':' + pad(def.getMinutes());
    openModal('Add Calendar Block',
      '<form id="calAddForm" class="stack">' +
        '<input id="caTitle" placeholder="Block title (e.g. Deep Systems Sprint)" required />' +
        '<input id="caStart" type="datetime-local" value="' + localIso + '" required />' +
        '<input id="caDur" type="number" min="10" max="480" value="60" placeholder="Duration (minutes)" required />' +
        '<select id="caCat"><option value="focus">focus</option><option value="study">study</option><option value="break">break</option><option value="review">review</option><option value="trade">trade</option></select>' +
        '<button type="submit" class="btn-matcha">Add to Schedule</button></form>');
    document.getElementById('calAddForm').addEventListener('submit', async function(ev) {
      ev.preventDefault();
      var r = await apiAction('calendar_add_block', {
        title: document.getElementById('caTitle').value,
        startTime: new Date(document.getElementById('caStart').value).toISOString(),
        durationMinutes: Number(document.getElementById('caDur').value || 60),
        category: document.getElementById('caCat').value
      });
      closeModal();
      toast(r && r.ok ? 'Block scheduled!' : 'Failed to add block');
      loadOps();
    });
  });
  var btnCalOrg = document.getElementById('btnCalOrganize');
  if (btnCalOrg) btnCalOrg.addEventListener('click', async function() {
    var preview = await apiAction('calendar_organize', { dryRun: true });
    var blocks = (preview && preview.blocks) || [];
    if (!blocks.length) { toast('No open daytime slots left today.'); return; }
    openModal('Auto-Organize Day (Preview)',
      '<div class="stack">' +
        '<p style="margin:0;font-size:13px;color:var(--muted);">Create these balanced blocks in your open IST slots today?</p>' +
        blocks.map(function(b) { return '<div class="cal-ev cat-' + esc(b.category) + '"><strong>' + esc(b.title) + '</strong><span class="chip">' + esc(b.durationMinutes) + 'm</span></div>'; }).join('') +
        '<button id="btnConfirmCalOrg" type="button" class="btn-matcha">Confirm &amp; Schedule All</button>' +
      '</div>');
    document.getElementById('btnConfirmCalOrg').addEventListener('click', async function() {
      var r = await apiAction('calendar_organize', { dryRun: false });
      closeModal();
      toast(r && r.ok ? ('Scheduled ' + (r.createdCount || 0) + ' block(s)!') : 'Failed');
      loadOps();
    });
  });
  var btnCalEmb = document.getElementById('btnCalEmbedToggle');
  if (btnCalEmb) btnCalEmb.addEventListener('click', function() {
    var wrap = document.getElementById('gcalEmbedWrap');
    var frame = document.getElementById('gcalEmbedFrame');
    if (!wrap || !frame) return;
    if (wrap.style.display === 'block') { wrap.style.display = 'none'; return; }
    var saved = localStorage.getItem('fabric_gcal_embed_url') || '';
    if (!saved) {
      openModal('Embed Google Calendar',
        '<form id="gcalUrlForm" class="stack">' +
          '<p style="margin:0;font-size:13px;color:var(--muted);">Paste your Google Calendar Embed URL (from Calendar Settings → Integrate calendar).</p>' +
          '<input id="gcalUrlInp" placeholder="https://calendar.google.com/calendar/embed?src=..." required />' +
          '<button type="submit" class="btn-peri">Save &amp; Embed</button></form>');
      document.getElementById('gcalUrlForm').addEventListener('submit', function(ev) {
        ev.preventDefault();
        var u = document.getElementById('gcalUrlInp').value.trim();
        if (!u.startsWith('https://')) { toast('Please enter a valid https:// URL'); return; }
        localStorage.setItem('fabric_gcal_embed_url', u);
        frame.src = u;
        wrap.style.display = 'block';
        closeModal();
      });
    } else {
      frame.src = saved;
      wrap.style.display = 'block';
    }
  });

  // Instagram JSON Drag-and-Drop Importer
  var igDropQueue = [];
  var igDropCursor = 0;
  var igTotalImported = 0;
  var igTotalDupes = 0;
  function extractIgItemsClient(raw) {
    var out = [];
    var seen = {};
    function push(url, caption, title, author, timestamp) {
      if (!url || String(url).indexOf('instagram.com/') === -1) return;
      var clean = String(url).split('?')[0];
      if (seen[clean]) return;
      seen[clean] = true;
      out.push({ url: clean, caption: caption || '', title: title || '', author: author || '', timestamp: timestamp });
    }
    if (Array.isArray(raw)) {
      raw.forEach(function(e) {
        if (typeof e === 'string') { push(e); return; }
        if (!e || typeof e !== 'object') return;
        if (typeof e.url === 'string') { push(e.url, e.caption, e.title, e.author, e.timestamp || e.savedAt); return; }
        var u = '', cap = '', ttl = '', auth = '';
        if (Array.isArray(e.label_values)) {
          e.label_values.forEach(function(lv) {
            if (lv.label === 'URL') u = lv.value || lv.href || '';
            else if (lv.label === 'Caption' && lv.value) cap = lv.value;
            else if (lv.label === 'Title' && lv.value) ttl = lv.value;
            else if (lv.title === 'Owner' && Array.isArray(lv.dict)) {
              lv.dict.forEach(function(d) {
                if (Array.isArray(d.dict)) d.dict.forEach(function(s) {
                  if (s.label === 'Username' && s.value) auth = s.value;
                });
              });
            }
          });
        }
        if (!u && e.string_map_data) {
          var sm = e.string_map_data;
          u = (sm.URL && (sm.URL.value || sm.URL.href)) || '';
          ttl = e.title || '';
          auth = e.title || (sm['Account name'] && sm['Account name'].value) || '';
        }
        push(u, cap, ttl, auth, e.timestamp);
      });
    } else if (raw && Array.isArray(raw.saved_saved_media)) {
      raw.saved_saved_media.forEach(function(e) {
        var sm = e.string_map_data || {};
        push((sm.URL && (sm.URL.value || sm.URL.href)) || e.url || '', e.caption || '', e.title || '', e.title || '', sm['Saved on'] && sm['Saved on'].timestamp);
      });
    }
    return out;
  }
  function updateIgProgress(note) {
    var total = igDropQueue.length;
    var pct = total ? Math.round((igDropCursor / total) * 100) : 0;
    document.getElementById('igImportSummary').textContent = igDropCursor + ' / ' + total + ' processed (' + igTotalImported + ' new, ' + igTotalDupes + ' dupes)';
    document.getElementById('igImportPct').textContent = pct + '%';
    document.getElementById('igImportBar').style.width = pct + '%';
    if (note) document.getElementById('igImportLog').textContent = note;
  }
  function handleIgFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function() {
      try {
        var parsed = JSON.parse(String(reader.result || '[]'));
        igDropQueue = extractIgItemsClient(parsed);
        igDropCursor = 0; igTotalImported = 0; igTotalDupes = 0;
        document.getElementById('igImportPanel').style.display = 'flex';
        updateIgProgress('Loaded ' + igDropQueue.length + ' unique Instagram URLs from ' + file.name);
        toast('Found ' + igDropQueue.length + ' reels in ' + file.name);
      } catch (err) {
        toast('Invalid JSON file');
      }
    };
    reader.readAsText(file);
  }
  async function importNextIgBatch() {
    if (igDropCursor >= igDropQueue.length) { updateIgProgress('All batches complete!'); return false; }
    var batch = igDropQueue.slice(igDropCursor, igDropCursor + 15);
    var r = await apiAction('ig_import_json_batch', { items: batch });
    if (r && r.ok) {
      igDropCursor += batch.length;
      igTotalImported += Number(r.processed || 0);
      igTotalDupes += Number(r.skippedDuplicates || 0);
      updateIgProgress('Last batch: +' + (r.processed || 0) + ' imported, ' + (r.skippedDuplicates || 0) + ' skipped');
      return igDropCursor < igDropQueue.length;
    }
    updateIgProgress('Batch failed: ' + ((r && r.error) || 'error'));
    return false;
  }
  var dz = document.getElementById('igDropzone');
  var fi = document.getElementById('igFileInput');
  if (dz && fi) {
    dz.addEventListener('click', function() { fi.click(); });
    fi.addEventListener('change', function() { if (fi.files && fi.files[0]) handleIgFile(fi.files[0]); });
    dz.addEventListener('dragover', function(e) { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', function() { dz.classList.remove('dragover'); });
    dz.addEventListener('drop', function(e) {
      e.preventDefault(); dz.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) handleIgFile(e.dataTransfer.files[0]);
    });
  }
  var bIgBatch = document.getElementById('btnIgImportBatch');
  if (bIgBatch) bIgBatch.addEventListener('click', importNextIgBatch);
  var bIgAuto = document.getElementById('btnIgImportAuto');
  if (bIgAuto) bIgAuto.addEventListener('click', async function() {
    while (await importNextIgBatch()) {}
    toast('Auto-import complete!');
  });
  var bIgClr = document.getElementById('btnIgImportClear');
  if (bIgClr) bIgClr.addEventListener('click', function() {
    igDropQueue = []; igDropCursor = 0; igTotalImported = 0; igTotalDupes = 0;
    document.getElementById('igImportPanel').style.display = 'none';
  });

  // Delegated click handler
  document.body.addEventListener('click', async function(e) {
    var helpBtn = e.target.closest('[data-help]');
    if (helpBtn) {
      e.stopPropagation();
      openModal('Quick Guide', '<p style="margin:0;font-size:14px;line-height:1.65;color:var(--text);">' + esc(helpBtn.getAttribute('data-help')) + '</p>');
      return;
    }

    var sItem = e.target.closest('[data-sidx]');
    if (sItem) {
      var ev = cachedStreamItems[Number(sItem.getAttribute('data-sidx'))];
      if (ev) {
        openModal(ev.title, '<div class="stack"><div class="row"><span class="chip peri">' + esc(ev.kind) + '</span><span class="chip">' + esc(relTime(ev.at)) + '</span></div><div class="md-rendered">' + renderMarkdown(ev.detail || '') + '</div></div>');
        hydrateRichMarkdown(modalBody);
      }
      return;
    }

    var t = e.target.closest('button, .kb-card, [data-memview]');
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
    var qinspect = t.getAttribute('data-qinspect');
    if (qinspect) {
      var qObj = (window.__twinQuests || []).find(function(x) { return x.slug === qinspect; }) || { slug: qinspect, title: qinspect };
      var matchedRuns = (window.__twinRecentRuns || []).filter(function(r) { return r.quest_id === qObj.id || r.quest_slug === qObj.slug; });
      openModal('Quest Inspector: ' + (qObj.title || qinspect),
        '<div class="stack">' +
          '<div class="row" style="gap:6px;"><span class="chip peri">P' + esc(qObj.priority || 5) + ' · ' + esc(qObj.status || 'queued') + '</span><span class="chip">Runs: ' + esc(qObj.runs_count || 0) + '</span>' + (qObj.last_critique_score != null ? '<span class="chip butter">Critique: ' + esc(qObj.last_critique_score) + '</span>' : '') + '</div>' +
          '<div class="card-soft"><strong>Goal</strong><div style="font-size:13px;color:var(--muted);margin-top:4px;">' + esc(qObj.goal || qObj.last_summary || '—') + '</div></div>' +
          (matchedRuns.length ? '<div><div class="kicker" style="margin-bottom:6px;">Run History</div>' + matchedRuns.slice(0, 6).map(function(r) { return '<div class="timeline-row"><strong>' + esc(r.status || 'done') + '</strong> · <span class="mono" style="font-size:11px;">' + esc(r.provider || r.model || 'llm') + '</span> · <span style="color:var(--muted);">' + esc(relTime(r.created_at)) + '</span><div style="font-size:12px;color:var(--muted);">' + esc((r.summary || '').slice(0, 140)) + '</div></div>'; }).join('') + '</div>' : '') +
          '<div><div class="between" style="margin-bottom:6px;"><div class="kicker">Artifact Output</div><button type="button" id="btnCopyQuestArt" class="btn-sm">Copy Markdown</button></div><div id="questArtBox" class="md-preview-box md-rendered">Loading artifact…</div></div>' +
          '<div class="row"><button class="btn-sm btn-matcha" id="btnInspRun">Run Next Step</button><button class="btn-sm" data-qfb="deeper:' + esc(qinspect) + '">Go Deeper</button><button class="btn-sm" data-qfb="pivot:' + esc(qinspect) + '">Pivot</button></div>' +
        '</div>');
      var qar0 = await apiAction('quest_artifact', { slug: qinspect });
      var rawArt = (qar0 && qar0.content) || '*No artifact generated yet. Click Run Next Step to produce output.*';
      var box = document.getElementById('questArtBox');
      if (box) { box.innerHTML = renderMarkdown(rawArt); hydrateRichMarkdown(box); }
      var cBtn = document.getElementById('btnCopyQuestArt');
      if (cBtn) cBtn.addEventListener('click', function() { navigator.clipboard && navigator.clipboard.writeText(rawArt); toast('Copied Markdown'); });
      var rBtn = document.getElementById('btnInspRun');
      if (rBtn && qObj.id) rBtn.addEventListener('click', async function() { toast('Running quest step…'); await apiAction('quest_run', { questId: qObj.id }); closeModal(); loadTwin(); });
    }
    var skillidx = t.getAttribute('data-skillidx');
    if (skillidx !== null && window.__twinSkills && window.__twinSkills[Number(skillidx)]) {
      var sk = window.__twinSkills[Number(skillidx)];
      var trigHtml = Array.isArray(sk.triggers) && sk.triggers.length
        ? sk.triggers.map(function(tr) { return '<span class="chip">' + esc(tr) + '</span>'; }).join('')
        : '';
      var bodyText = sk.body || sk.description || sk.summary || 'Reusable Cloud Brain playbook curated nightly.';
      openModal('Hermes Skill: ' + (sk.title || sk.slug),
        '<div class="stack">' +
          '<div class="row" style="gap:6px;">' +
            '<span class="chip butter">' + esc(sk.status || 'experiment') + '</span>' +
            '<span class="chip matcha">Uses: ' + esc(sk.uses || 0) + '</span>' +
            (sk.last_used_at ? '<span class="chip">Last used: ' + esc(relTime(sk.last_used_at)) + '</span>' : '') +
          '</div>' +
          (trigHtml ? '<div class="row" style="gap:4px;"><span class="kicker" style="margin-right:4px;">Triggers</span>' + trigHtml + '</div>' : '') +
          '<div class="md-preview-box md-rendered">' + renderMarkdown(bodyText) + '</div>' +
        '</div>');
      hydrateRichMarkdown(modalBody);
    }
    var qart = t.getAttribute('data-qart');
    if (qart) {
      var qar = await apiAction('quest_artifact', { slug: qart });
      openModal('Artifact: ' + qart, '<div class="md-rendered">' + renderMarkdown((qar && qar.content) || 'No artifact yet.') + '</div>');
      hydrateRichMarkdown(modalBody);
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
        document.getElementById('workspaceEditorStatus').textContent = 'Viewing: ' + wf + (wfr.writable === false ? ' (read-only)' : '');
        document.getElementById('workspaceEditorArea').value = wfr.content || '';
        var wPrev = document.getElementById('workspaceEditorPreview');
        wPrev.innerHTML = renderMarkdown(wfr.content || '');
        hydrateRichMarkdown(wPrev);
        applyEditorMode();
      }
    }

    var kbidx = t.getAttribute('data-kbidx');
    if (kbidx !== null && window.__kbItems && window.__kbItems[Number(kbidx)]) {
      var it = window.__kbItems[Number(kbidx)];
      openModal(it.title,
        '<div class="stack">' +
          '<div class="row"><span class="chip peach">' + esc(it.quadrant || it.type) + '</span>' + (it.source ? '<span class="chip butter">' + esc(it.source) + '</span>' : '') + (it.author ? '<span class="chip">@' + esc(it.author) + '</span>' : '') + '</div>' +
          '<p style="margin:0;">' + esc(it.description || '') + '</p>' +
          (it.takeaway ? '<div class="card-soft"><strong>Takeaway:</strong> ' + esc(it.takeaway) + '</div>' : '') +
          '<div id="notionFullNotesBox" style="display:none;" class="md-preview-box md-rendered"></div>' +
          '<div class="row">' +
            (it.notionUrl ? '<button type="button" class="btn-sm btn-peri" id="btnLoadNotionNotes">Load Full Notion Notes</button>' : '') +
            (it.sourceUrl ? '<a class="btn btn-sm" target="_blank" href="' + esc(it.sourceUrl) + '">Instagram</a>' : '') +
            (it.notionUrl ? '<a class="btn btn-sm" target="_blank" href="' + esc(it.notionUrl) + '">Open Notion</a>' : '') +
            (it.telegramUrl ? '<a class="btn btn-sm" target="_blank" href="' + esc(it.telegramUrl) + '">Watch Video</a>' : '') +
            '<button class="btn-sm btn-peach" id="btnKbToQuest">Turn into Quest</button>' +
            '<button class="btn-sm btn-matcha" id="btnKbToMem">Pin to Memory</button>' +
          '</div></div>');
      var lnBtn = document.getElementById('btnLoadNotionNotes');
      if (lnBtn) lnBtn.addEventListener('click', async function() {
        var box = document.getElementById('notionFullNotesBox');
        box.style.display = 'block';
        box.innerHTML = 'Loading Notion page blocks…';
        var nr = await apiAction('notion_page_read', { pageId: it.id, notionUrl: it.notionUrl });
        box.innerHTML = nr && nr.ok ? renderMarkdown(nr.markdown) : ('<span style="color:var(--danger);">' + esc((nr && nr.error) || 'Could not load Notion page') + '</span>');
        hydrateRichMarkdown(box);
      });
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

    var memview = t.getAttribute('data-memview');
    if (memview !== null && !t.getAttribute('data-memedit') && !t.getAttribute('data-memdel') && window.__memRecs && window.__memRecs[Number(memview)]) {
      var mv = window.__memRecs[Number(memview)];
      openModal(mv.title || mv.key, '<div class="stack"><div class="row"><span class="chip butter">' + esc(mv.domain) + '</span><code>' + esc(mv.key) + '</code></div><div class="md-rendered">' + renderMarkdown(mv.content || '') + '</div></div>');
      hydrateRichMarkdown(modalBody);
    }

    var deckstart = t.getAttribute('data-deckstart');
    if (deckstart) {
      var drDeck = await apiAction('study_deck_load', { deckId: deckstart });
      if (!drDeck || !drDeck.ok || !drDeck.bank || !drDeck.bank.questions || !drDeck.bank.questions.length) {
        toast('No questions found in deck: ' + deckstart);
        return;
      }
      var questions = drDeck.bank.questions.slice();
      var qIdx = 0, qScore = 0, qAnswered = false;
      function renderQuizCard() {
        var q = questions[qIdx];
        var opts = Array.isArray(q.options) ? q.options : [];
        openModal(drDeck.deck.title + ' (' + (qIdx + 1) + ' / ' + questions.length + ')',
          '<div class="stack">' +
            '<div class="between"><span class="chip peri">' + esc(q.type || 'Recall') + '</span><span class="chip matcha">Score: ' + qScore + ' / ' + (qIdx + (qAnswered ? 1 : 0)) + '</span></div>' +
            '<div class="card-soft md-rendered">' + renderMarkdown(q.text || '') + '</div>' +
            '<div id="quizOpts" class="stack" style="gap:8px;">' +
              (opts.length ? opts.map(function(o, oi) { return '<button type="button" class="quiz-opt" data-qopt="' + oi + '">' + esc(o) + '</button>'; }).join('') : '<button type="button" id="btnRevealAns" class="btn-peri">Reveal Answer</button>') +
            '</div>' +
            '<div id="quizFeedback" style="display:none;" class="card-soft"></div>' +
            '<div class="between">' +
              '<button type="button" id="btnQuizShuffle" class="btn-sm">Shuffle</button>' +
              '<div class="row" style="gap:6px;"><button type="button" id="btnQuizLog" class="btn-sm btn-butter">Log Study to Lounge</button><button type="button" id="btnQuizNext" class="btn-sm btn-matcha">' + (qIdx + 1 < questions.length ? 'Next' : 'Finish') + '</button></div>' +
            '</div>' +
          '</div>');
        qAnswered = false;
        document.querySelectorAll('#quizOpts [data-qopt]').forEach(function(ob) {
          ob.addEventListener('click', function() {
            if (qAnswered) return;
            qAnswered = true;
            var picked = ob.textContent.trim();
            var correctArr = (q.correct || []).map(function(x) { return String(x).trim().toUpperCase(); });
            var letter = picked.charAt(0).toUpperCase();
            var isOk = correctArr.indexOf(letter) !== -1 || (q.answer && picked.toLowerCase().indexOf(String(q.answer).toLowerCase().slice(0, 12)) !== -1);
            if (isOk) { qScore++; ob.classList.add('correct'); } else { ob.classList.add('wrong'); }
            var fb = document.getElementById('quizFeedback');
            if (fb) { fb.style.display = 'block'; fb.innerHTML = '<strong>' + (isOk ? 'Correct!' : 'Review Answer:') + '</strong> ' + esc(q.answer || correctArr.join(', ')); }
          });
        });
        var rev = document.getElementById('btnRevealAns');
        if (rev) rev.addEventListener('click', function() {
          qAnswered = true;
          var fb = document.getElementById('quizFeedback');
          if (fb) { fb.style.display = 'block'; fb.innerHTML = '<strong>Answer:</strong> ' + esc(q.answer || '—'); }
        });
        document.getElementById('btnQuizShuffle').addEventListener('click', function() {
          questions.sort(function() { return Math.random() - 0.5; }); qIdx = 0; qScore = 0; renderQuizCard();
        });
        document.getElementById('btnQuizNext').addEventListener('click', function() {
          if (qIdx + 1 < questions.length) { qIdx++; renderQuizCard(); }
          else { toast('Deck complete! Score: ' + qScore + '/' + questions.length); closeModal(); }
        });
        document.getElementById('btnQuizLog').addEventListener('click', async function() {
          await apiAction('log_trade', { text: 'Study Deck: ' + drDeck.deck.title + ' (' + qScore + '/' + (qIdx + 1) + ')', focusActualHours: 0.5, moduleName: 'Study Decks' });
          toast('Logged study session to Lounge!');
        });
      }
      renderQuizCard();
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
      var str = String(content);
      bodyEl.innerHTML = /<(h[1-4]|p|div|ul|ol|table|strong|br)\\b/i.test(str) ? str : renderMarkdown(str);
      hydrateRichMarkdown(bodyEl);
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

  // ── Zero-Dependency Retina 3D Exploratory Skill Tree Constellation ──
  var stCanvas = document.getElementById('skillTreeCanvas');
  var stStage = document.getElementById('skillTreeStage');
  var stInspector = document.getElementById('skillTreeInspector');
  var stNodes = [], stEdges = [], stBranches = [];
  var stPos = {};
  var stProj = [];
  var stBranchFilter = 'all';
  var stSelectedId = 'fabric-os';
  var stSubMode = '3d';
  var stYaw = 0.42, stPitch = 0.28, stTargetYaw = 0.42, stTargetPitch = 0.28;
  var stZoom = 0.86, stTargetZoom = 0.86;
  var stAutoOrbit = true;
  var stDragging = false, stMoved = false, stLastX = 0, stLastY = 0;
  var stRaf = 0, stTick = 0;

  function stBranchColor(branchId) {
    var isLight = root.getAttribute('data-theme') === 'light';
    var found = stBranches.find(function(b) { return b.id === branchId; });
    if (found) return isLight ? found.colorLight : found.colorDark;
    if (branchId === 'core') return isLight ? '#704B08' : '#EBC86E';
    return isLight ? '#154E56' : '#7ED4CA';
  }

  function layoutSkillTree3D() {
    stPos = {};
    var byBranch = {};
    stNodes.forEach(function(n) {
      var b = n.id === 'fabric-os' ? 'core' : (n.branch || 'systems');
      if (!byBranch[b]) byBranch[b] = [];
      byBranch[b].push(n);
    });
    stPos['fabric-os'] = { x: 0, y: 0, z: 0 };
    var defaultAngles = {
      systems: { az: 20, el: 28 },
      academy: { az: 112, el: 34 },
      vitality: { az: 208, el: -24 },
      craft: { az: 300, el: -20 }
    };
    Object.keys(byBranch).forEach(function(bid) {
      if (bid === 'core') return;
      var list = byBranch[bid];
      var bMeta = stBranches.find(function(b) { return b.id === bid; });
      var azBase = ((bMeta ? bMeta.azimuthDeg : (defaultAngles[bid] && defaultAngles[bid].az || 0)) * Math.PI) / 180;
      var elBase = ((bMeta ? bMeta.elevationDeg : (defaultAngles[bid] && defaultAngles[bid].el || 0)) * Math.PI) / 180;
      list.forEach(function(n, idx) {
        var lvl = Number(n.level || 1);
        var radius = lvl >= 3 ? 148 : lvl === 2 ? 228 : 302;
        var t = list.length > 1 ? (idx / (list.length - 1)) - 0.5 : 0;
        var spread = t * 1.18 + ((idx % 2 === 0 ? -1 : 1) * 0.12);
        var elSpread = Math.sin(idx * 2.15) * 0.48;
        var az = azBase + spread;
        var el = Math.max(-1.05, Math.min(1.05, elBase + elSpread));
        stPos[n.id] = {
          x: Math.cos(el) * Math.cos(az) * radius,
          y: Math.sin(el) * radius,
          z: Math.cos(el) * Math.sin(az) * radius
        };
      });
    });
  }

  function renderSkillTreeInspector(nodeId) {
    if (!stInspector) return;
    var n = stNodes.find(function(x) { return x.id === nodeId; });
    if (!n) {
      stInspector.innerHTML = '<div class="kicker">Node Inspector</div><h4 class="display-font" style="font-size:22px;margin:0;">Select a star node</h4><p style="margin:0;font-size:12.5px;color:var(--muted);">Drag to orbit 360°, scroll or pinch to zoom, and click any node to inspect details.</p>';
      return;
    }
    var neighbors = [];
    stEdges.forEach(function(e) {
      if (e.source_id === n.id) neighbors.push({ id: e.target_id, rel: e.relation });
      else if (e.target_id === n.id) neighbors.push({ id: e.source_id, rel: e.relation });
    });
    var nChips = neighbors.slice(0, 8).map(function(nb) {
      var target = stNodes.find(function(x) { return x.id === nb.id; });
      return '<button type="button" class="chip" style="cursor:pointer;" data-stpick="' + esc(nb.id) + '">' + esc(target ? target.title.split(' ')[0] : nb.id) + ' · ' + esc(nb.rel) + '</button>';
    }).join('');
    var tagsHtml = (n.tags || []).slice(0, 5).map(function(tg) { return '<span class="chip">' + esc(tg) + '</span>'; }).join('');
    stInspector.innerHTML =
      '<div class="between"><span class="kicker">Node Inspector</span><span class="chip butter">L' + esc(n.level || 1) + ' · ' + esc(n.evolution_status || 'experiment') + '</span></div>' +
      '<h4 class="display-font" style="font-size:24px;line-height:1.12;margin:0;">' + esc(n.title) + '</h4>' +
      '<div class="row" style="gap:5px;"><span class="chip peri">' + esc(n.branch || 'core') + '</span><span class="chip matcha">' + esc(n.state || 'active') + '</span><span class="chip">Sessions: ' + esc(n.sessions_count || 0) + '</span></div>' +
      (n.what_works ? '<div class="card-soft" style="padding:8px 10px;font-size:12px;"><strong>What Works:</strong> ' + esc(n.what_works) + '</div>' : '') +
      (n.failure_mode ? '<div class="card-soft" style="padding:8px 10px;font-size:12px;"><strong>Failure Mode:</strong> ' + esc(n.failure_mode) + '</div>' : '') +
      (n.next_atom ? '<div class="card-soft" style="padding:8px 10px;font-size:12px;border-color:var(--gold);"><strong>Next 5-min Atom:</strong> ' + esc(n.next_atom) + '</div>' : '') +
      (tagsHtml ? '<div class="row" style="gap:4px;">' + tagsHtml + '</div>' : '') +
      (nChips ? '<div><div class="kicker" style="margin-bottom:5px;">Connected Nodes</div><div class="row" style="gap:5px;">' + nChips + '</div></div>' : '') +
      '<div class="row" style="margin-top:4px;gap:6px;">' +
        '<button type="button" class="btn-sm btn-matcha" data-sttouch="' + esc(n.id) + '">Log +1 Session</button>' +
        (n.branch && n.branch !== 'core' ? '<button type="button" class="btn-sm" data-stfocusbranch="' + esc(n.branch) + '">Focus Branch</button>' : '') +
      '</div>';
  }

  function flyToBranch(bid) {
    stBranchFilter = bid;
    document.querySelectorAll('#skillTreeBranchFilters [data-stbranch]').forEach(function(b) {
      b.classList.toggle('active', b.getAttribute('data-stbranch') === bid);
    });
    if (bid === 'all') {
      stTargetZoom = 1.0;
      stTargetPitch = 0.24;
      stAutoOrbit = true;
    } else {
      var bm = stBranches.find(function(b) { return b.id === bid; });
      if (bm) {
        stTargetYaw = -(bm.azimuthDeg * Math.PI) / 180 + Math.PI / 2;
        stTargetPitch = (bm.elevationDeg * Math.PI) / 180;
      }
      stTargetZoom = 1.24;
      stAutoOrbit = false;
    }
    var ao = document.getElementById('btnStAutoOrbit');
    if (ao) ao.textContent = 'Auto-Orbit: ' + (stAutoOrbit ? 'ON' : 'OFF');
  }

  function drawSkillTree() {
    if (!stCanvas || stSubMode !== '3d') return;
    var pane = document.getElementById('kbGraphPane');
    if (!pane || pane.style.display === 'none') return;
    var rect = stStage.getBoundingClientRect();
    var w = Math.max(300, Math.round(rect.width));
    var h = Math.max(460, Math.round(rect.height));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (stCanvas.width !== w * dpr || stCanvas.height !== h * dpr) {
      stCanvas.width = w * dpr;
      stCanvas.height = h * dpr;
    }
    var ctx = stCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var isLight = root.getAttribute('data-theme') === 'light';
    var cx = w / 2, cy = h / 2;
    var fov = 560 * stZoom;

    if (stAutoOrbit && !stDragging) stTargetYaw += 0.0028;
    stYaw += (stTargetYaw - stYaw) * 0.08;
    stPitch += (stTargetPitch - stPitch) * 0.08;
    stZoom += (stTargetZoom - stZoom) * 0.09;
    stTick += 0.014;

    var cosY = Math.cos(stYaw), sinY = Math.sin(stYaw);
    var cosP = Math.cos(stPitch), sinP = Math.sin(stPitch);

    function project(p) {
      var x1 = p.x * cosY - p.z * sinY;
      var z1 = p.x * sinY + p.z * cosY;
      var y2 = p.y * cosP - z1 * sinP;
      var z2 = p.y * sinP + z1 * cosP;
      var depth = z2 + 540;
      var scale = depth > 40 ? fov / depth : 0.01;
      return { sx: cx + x1 * scale, sy: cy + y2 * scale, scale: scale, z: z2 };
    }

    // Subtle orbital ring guides (L1, L2, L3)
    [148, 228, 302].forEach(function(r, ri) {
      ctx.beginPath();
      for (var i = 0; i <= 48; i++) {
        var ang = (i / 48) * Math.PI * 2;
        var pt = project({ x: Math.cos(ang) * r, y: 0, z: Math.sin(ang) * r });
        if (i === 0) ctx.moveTo(pt.sx, pt.sy);
        else ctx.lineTo(pt.sx, pt.sy);
      }
      ctx.strokeStyle = isLight ? 'rgba(138, 102, 28, ' + (0.16 - ri * 0.03) + ')' : 'rgba(235, 200, 110, ' + (0.16 - ri * 0.03) + ')';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // Project all nodes
    var projMap = {};
    stProj = [];
    stNodes.forEach(function(n) {
      var p3 = stPos[n.id] || { x: 0, y: 0, z: 0 };
      var pr = project(p3);
      var dimmed = stBranchFilter !== 'all' && n.branch !== stBranchFilter && n.id !== 'fabric-os';
      var rec = { n: n, sx: pr.sx, sy: pr.sy, scale: pr.scale, z: pr.z, dimmed: dimmed };
      projMap[n.id] = rec;
      stProj.push(rec);
    });

    // Draw edges + animated pulse particles
    stEdges.forEach(function(e, idx) {
      var a = projMap[e.source_id];
      var b = projMap[e.target_id];
      if (!a || !b) return;
      var activeEdge = stSelectedId && (e.source_id === stSelectedId || e.target_id === stSelectedId);
      var dim = (a.dimmed && b.dimmed) && !activeEdge;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.strokeStyle = activeEdge
        ? (isLight ? 'rgba(18, 88, 65, 0.72)' : 'rgba(92, 224, 178, 0.72)')
        : dim
          ? (isLight ? 'rgba(52, 71, 65, 0.08)' : 'rgba(178, 195, 188, 0.08)')
          : (isLight ? 'rgba(138, 102, 28, 0.28)' : 'rgba(235, 200, 110, 0.28)');
      ctx.lineWidth = activeEdge ? 1.8 : 1;
      ctx.stroke();

      if (!dim) {
        var t = (stTick + idx * 0.17) % 1;
        var px = a.sx + (b.sx - a.sx) * t;
        var py = a.sy + (b.sy - a.sy) * t;
        ctx.beginPath();
        ctx.arc(px, py, activeEdge ? 2.4 : 1.5, 0, Math.PI * 2);
        ctx.fillStyle = isLight ? 'rgba(18, 88, 65, 0.65)' : 'rgba(235, 200, 110, 0.75)';
        ctx.fill();
      }
    });

    // Depth sort back-to-front
    stProj.sort(function(a, b) { return b.z - a.z; });
    stProj.forEach(function(item) {
      var n = item.n;
      var isSel = n.id === stSelectedId;
      var isCore = n.evolution_status === 'core' || n.id === 'fabric-os';
      var baseR = isCore ? 13 : n.evolution_status === 'proven' ? 8.5 : 6.5;
      var r = Math.max(4, baseR * item.scale * 1.1);
      var col = stBranchColor(isCore ? 'core' : n.branch);
      var alpha = item.dimmed ? 0.22 : Math.max(0.42, Math.min(1, 0.88 - item.z / 760));

      ctx.save();
      ctx.globalAlpha = alpha;
      // Glowing halo
      var grad = ctx.createRadialGradient(item.sx, item.sy, r * 0.2, item.sx, item.sy, r * (isSel ? 3.2 : 2.2));
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, r * (isSel ? 3.2 : 2.2), 0, Math.PI * 2);
      ctx.fill();

      // Core orb
      ctx.beginPath();
      ctx.arc(item.sx, item.sy, r, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      if (isSel) {
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = isLight ? '#111C19' : '#F4F1E8';
        ctx.stroke();
      }

      // Label (clean pill-backed & depth-filtered to avoid overlap)
      var isNeighbor = stEdges.some(function(e) {
        return (e.source_id === stSelectedId && e.target_id === n.id) || (e.target_id === stSelectedId && e.source_id === n.id);
      });
      var showLabel = isSel || isCore || isNeighbor || (!item.dimmed && item.z < 70);
      if (showLabel) {
        var fontSize = Math.max(10, Math.min(12.5, Math.round(10.5 * item.scale + (isSel || isCore ? 1.5 : 0))));
        ctx.font = (isSel || isCore ? '600 ' : '500 ') + fontSize + 'px "Space Grotesk", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        var shortTitle = n.title.length > 20 ? n.title.slice(0, 18) + '…' : n.title;
        var tw = ctx.measureText(shortTitle).width;
        var lx = item.sx;
        var ly = item.sy + r + 5;
        ctx.fillStyle = isLight ? 'rgba(229, 225, 210, 0.82)' : 'rgba(11, 18, 16, 0.78)';
        ctx.fillRect(lx - tw / 2 - 4, ly - 1, tw + 8, fontSize + 4);
        ctx.fillStyle = isLight ? '#111C19' : '#F4F1E8';
        ctx.fillText(shortTitle, lx, ly);
      }
      ctx.restore();
    });
  }

  function startSkillTreeLoop() {
    if (stRaf) return;
    function frame() {
      drawSkillTree();
      stRaf = requestAnimationFrame(frame);
    }
    stRaf = requestAnimationFrame(frame);
  }

  window.__setSkillTreeData = function(nodes, edges, branches) {
    stNodes = Array.isArray(nodes) ? nodes : [];
    stEdges = Array.isArray(edges) ? edges : [];
    stBranches = Array.isArray(branches) ? branches : [];
    layoutSkillTree3D();
    if (!stNodes.some(function(n) { return n.id === stSelectedId; }) && stNodes[0]) {
      stSelectedId = stNodes[0].id;
    }
    renderSkillTreeInspector(stSelectedId);
    startSkillTreeLoop();
  };
  window.__setKbGraphSub = function(sub) {
    stSubMode = sub === 'list' ? 'list' : '3d';
    var w3 = document.getElementById('kbSkillTree3DWrap');
    var wl = document.getElementById('biTemporalNodes');
    if (w3) w3.style.display = stSubMode === '3d' ? '' : 'none';
    if (wl) wl.style.display = stSubMode === 'list' ? 'flex' : 'none';
    document.querySelectorAll('#kbGraphSubToggle [data-gsub]').forEach(function(b) {
      b.classList.toggle('active', b.getAttribute('data-gsub') === stSubMode);
    });
    if (stSubMode === '3d') { startSkillTreeLoop(); drawSkillTree(); }
  };

  if (stCanvas && stStage) {
    stStage.addEventListener('pointerdown', function(ev) {
      if (ev.target.closest('button')) return;
      stDragging = true; stMoved = false; stLastX = ev.clientX; stLastY = ev.clientY;
    });
    window.addEventListener('pointermove', function(ev) {
      if (!stDragging) return;
      var dx = ev.clientX - stLastX, dy = ev.clientY - stLastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) stMoved = true;
      stLastX = ev.clientX; stLastY = ev.clientY;
      stTargetYaw += dx * 0.008;
      stTargetPitch = Math.max(-1.2, Math.min(1.2, stTargetPitch + dy * 0.008));
      stAutoOrbit = false;
      var ao = document.getElementById('btnStAutoOrbit');
      if (ao) ao.textContent = 'Auto-Orbit: OFF';
    });
    window.addEventListener('pointerup', function(ev) {
      if (!stDragging) return;
      stDragging = false;
      if (!stMoved) {
        var r = stCanvas.getBoundingClientRect();
        var mx = ev.clientX - r.left, my = ev.clientY - r.top;
        for (var i = stProj.length - 1; i >= 0; i--) {
          var p = stProj[i];
          var dist = Math.hypot(mx - p.sx, my - p.sy);
          if (dist <= 22) {
            stSelectedId = p.n.id;
            renderSkillTreeInspector(stSelectedId);
            break;
          }
        }
      }
    });
    stStage.addEventListener('wheel', function(ev) {
      ev.preventDefault();
      stTargetZoom = Math.max(0.65, Math.min(2.0, stTargetZoom - ev.deltaY * 0.0012));
    }, { passive: false });
  }
  document.querySelectorAll('#kbGraphSubToggle [data-gsub]').forEach(function(b) {
    b.addEventListener('click', function() { window.__setKbGraphSub(b.getAttribute('data-gsub')); });
  });
  document.querySelectorAll('#skillTreeBranchFilters [data-stbranch]').forEach(function(b) {
    b.addEventListener('click', function() { flyToBranch(b.getAttribute('data-stbranch') || 'all'); });
  });
  var bStIn = document.getElementById('btnStZoomIn');
  var bStOut = document.getElementById('btnStZoomOut');
  var bStAuto = document.getElementById('btnStAutoOrbit');
  var bStReset = document.getElementById('btnStReset');
  if (bStIn) bStIn.addEventListener('click', function() { stTargetZoom = Math.min(2.0, stTargetZoom + 0.22); });
  if (bStOut) bStOut.addEventListener('click', function() { stTargetZoom = Math.max(0.65, stTargetZoom - 0.22); });
  if (bStAuto) bStAuto.addEventListener('click', function() {
    stAutoOrbit = !stAutoOrbit;
    bStAuto.textContent = 'Auto-Orbit: ' + (stAutoOrbit ? 'ON' : 'OFF');
  });
  if (bStReset) bStReset.addEventListener('click', function() {
    stTargetYaw = 0.55; stTargetPitch = 0.24; stTargetZoom = 1.0; stBranchFilter = 'all'; stAutoOrbit = true;
    if (bStAuto) bStAuto.textContent = 'Auto-Orbit: ON';
    document.querySelectorAll('#skillTreeBranchFilters [data-stbranch]').forEach(function(b) {
      b.classList.toggle('active', b.getAttribute('data-stbranch') === 'all');
    });
  });
  var bSeed = document.getElementById('btnSeedGraphNodes');
  if (bSeed) bSeed.addEventListener('click', async function() {
    toast('Syncing 25 seed nodes to Cloud Brain…');
    var sr = await apiAction('graph_seed_defaults', {});
    toast(sr && sr.ok ? ('Synced ' + sr.nodesUpserted + ' nodes & ' + sr.edgesLinked + ' edges!') : ('Seed sync unavailable: ' + ((sr && sr.error) || 'offline')));
    loadKnowledge();
  });
  var bAddNode = document.getElementById('btnAddGraphNode');
  if (bAddNode) bAddNode.addEventListener('click', function() {
    openModal('Add Skill Tree Node',
      '<form id="addGraphNodeForm" class="stack">' +
        '<input id="gnTitle" placeholder="Node title (e.g. Ceramics Wheel)" required />' +
        '<select id="gnBranch"><option value="systems">Systems &amp; Build</option><option value="academy">Academy &amp; Mind</option><option value="vitality">Vitality &amp; Rituals</option><option value="craft">Craft, Play &amp; Wonder</option></select>' +
        '<select id="gnLevel"><option value="1">L1 Experiment</option><option value="2">L2 Proven</option><option value="3">L3 Core</option></select>' +
        '<input id="gnAtom" placeholder="Next 5-min atom" required />' +
        '<input id="gnTags" placeholder="tags, comma, separated" />' +
        '<button type="submit" class="btn-matcha">Add Node</button></form>');
    document.getElementById('addGraphNodeForm').addEventListener('submit', async function(ev) {
      ev.preventDefault();
      var r = await apiAction('graph_node_create', {
        title: document.getElementById('gnTitle').value,
        branch: document.getElementById('gnBranch').value,
        level: Number(document.getElementById('gnLevel').value || 1),
        next_atom: document.getElementById('gnAtom').value,
        tags: document.getElementById('gnTags').value
      });
      closeModal();
      toast(r && r.ok ? 'Node added!' : 'Could not add node');
      loadKnowledge();
    });
  });
  document.body.addEventListener('click', async function(ev) {
    var pick = ev.target.closest('[data-stpick]');
    if (pick) {
      stSelectedId = pick.getAttribute('data-stpick');
      renderSkillTreeInspector(stSelectedId);
      if (stSubMode === 'list') window.__setKbGraphSub('3d');
      return;
    }
    var fb = ev.target.closest('[data-stfocusbranch]');
    if (fb) { flyToBranch(fb.getAttribute('data-stfocusbranch')); return; }
    var touch = ev.target.closest('[data-sttouch]');
    if (touch) {
      var nid = touch.getAttribute('data-sttouch');
      var tr = await apiAction('graph_node_touch', { id: nid });
      var nodeObj = stNodes.find(function(x) { return x.id === nid; });
      if (nodeObj) nodeObj.sessions_count = Number(nodeObj.sessions_count || 0) + 1;
      renderSkillTreeInspector(nid);
      toast(tr && tr.ok ? 'Logged +1 session!' : 'Could not log session');
    }
  });

  // ── Living Motion: True GSAP ScrollTrigger Parallax (ZERO Hover/Pointermove Image Shift!) ──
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

  function applyFallbackScrollParallax() {
    var y = window.scrollY || 0;
    var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    var p = Math.max(0, Math.min(1, y / maxScroll));

    document.querySelectorAll('.hero-banner img.bg-art, .ws-art-banner img.ws-bg').forEach(function(img) {
      var startZoom = parseFloat(img.getAttribute('data-scroll-zoom') || '1.14');
      var sc = startZoom - Math.min(0.14, (y / 900) * 0.14);
      var ty = Math.min(48, y * 0.08);
      img.style.transform = 'translate3d(0,' + ty.toFixed(1) + 'px,0) scale(' + sc.toFixed(3) + ')';
    });
    document.querySelectorAll('.parallax-cloud').forEach(function(el) {
      el.style.transform = 'translate3d(' + (-Math.min(60, y * 0.09)).toFixed(1) + 'px,' + (y * 0.03).toFixed(1) + 'px,0)';
    });
    document.querySelectorAll('.parallax-leaf-left').forEach(function(el) {
      el.style.transform = 'translate3d(' + (-y * 0.06).toFixed(1) + 'px,' + (-y * 0.11).toFixed(1) + 'px,0) rotate(' + (y * 0.025).toFixed(1) + 'deg) scale(' + (1 + Math.min(0.2, y / 1200)).toFixed(3) + ')';
    });
    document.querySelectorAll('.parallax-leaf-right').forEach(function(el) {
      el.style.transform = 'translate3d(' + (y * 0.06).toFixed(1) + 'px,' + (y * 0.09).toFixed(1) + 'px,0) rotate(' + (-y * 0.022).toFixed(1) + 'deg) scale(' + (1 + Math.min(0.2, y / 1200)).toFixed(3) + ')';
    });
    document.querySelectorAll('.parallax-grass').forEach(function(el) {
      el.style.transform = 'translate3d(' + (y * 0.04).toFixed(1) + 'px,0,0) scale(' + (1 + Math.min(0.12, y / 1600)).toFixed(3) + ')';
    });
    document.querySelectorAll('.scroll-foliage').forEach(function(el) {
      var sp = parseFloat(el.getAttribute('data-sf-speed') || '80');
      var rot = parseFloat(el.getAttribute('data-sf-rot') || '0');
      var sx = parseFloat(el.getAttribute('data-sf-x') || '0');
      var scTarget = parseFloat(el.getAttribute('data-sf-scale') || '1');
      var sc = 1 + (scTarget - 1) * p;
      el.style.transform = 'translate3d(' + (sx * p).toFixed(1) + 'px,' + (sp * p).toFixed(1) + 'px,0) rotate(' + (rot * p).toFixed(1) + 'deg) scale(' + sc.toFixed(3) + ')';
    });
  }

  function initScrollParallax() {
    if (reduceMotion) return;
    if (window.gsap && window.ScrollTrigger) {
      try {
        window.gsap.registerPlugin(window.ScrollTrigger);
        window.ScrollTrigger.getAll().forEach(function(t) { t.kill(); });
        document.querySelectorAll('.hero-banner, .ws-art-banner').forEach(function(banner) {
          var bg = banner.querySelector('img.bg-art, img.ws-bg');
          if (bg) {
            var z0 = parseFloat(bg.getAttribute('data-scroll-zoom') || '1.14');
            window.gsap.fromTo(bg, { scale: z0, y: 0 }, {
              scale: 1.0,
              y: 44,
              ease: 'none',
              scrollTrigger: { trigger: banner, start: 'top bottom', end: 'bottom top', scrub: 0.7 }
            });
          }
          var cloud = banner.querySelector('.parallax-cloud');
          if (cloud) {
            window.gsap.to(cloud, {
              x: -58,
              y: 18,
              ease: 'none',
              scrollTrigger: { trigger: banner, start: 'top bottom', end: 'bottom top', scrub: 0.8 }
            });
          }
          var lfL = banner.querySelector('.parallax-leaf-left');
          if (lfL) {
            window.gsap.to(lfL, {
              x: -26,
              y: -46,
              rotate: 12,
              scale: 1.18,
              ease: 'none',
              scrollTrigger: { trigger: banner, start: 'top bottom', end: 'bottom top', scrub: 0.65 }
            });
          }
          var lfR = banner.querySelector('.parallax-leaf-right');
          if (lfR) {
            window.gsap.to(lfR, {
              x: 28,
              y: 34,
              rotate: -10,
              scale: 1.18,
              ease: 'none',
              scrollTrigger: { trigger: banner, start: 'top bottom', end: 'bottom top', scrub: 0.65 }
            });
          }
          var grass = banner.querySelector('.parallax-grass');
          if (grass) {
            window.gsap.to(grass, {
              x: 24,
              scale: 1.08,
              ease: 'none',
              scrollTrigger: { trigger: banner, start: 'top bottom', end: 'bottom top', scrub: 0.7 }
            });
          }
        });
        document.querySelectorAll('.scroll-foliage').forEach(function(el) {
          var sp = parseFloat(el.getAttribute('data-sf-speed') || '80');
          var rot = parseFloat(el.getAttribute('data-sf-rot') || '0');
          var sx = parseFloat(el.getAttribute('data-sf-x') || '0');
          var scTarget = parseFloat(el.getAttribute('data-sf-scale') || '1');
          window.gsap.to(el, {
            x: sx,
            y: sp,
            rotate: rot,
            scale: scTarget,
            ease: 'none',
            scrollTrigger: { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: 0.8 }
          });
        });
        window.ScrollTrigger.refresh();
        return;
      } catch (err) {}
    }
    applyFallbackScrollParallax();
  }

  window.__refreshScrollParallax = initScrollParallax;
  if (!reduceMotion) {
    var scrollRaf = 0;
    window.addEventListener('scroll', function() {
      if (window.gsap && window.ScrollTrigger) return;
      if (!scrollRaf) {
        scrollRaf = requestAnimationFrame(function() {
          scrollRaf = 0;
          applyFallbackScrollParallax();
        });
      }
    }, { passive: true });
    window.addEventListener('load', function() { setTimeout(initScrollParallax, 80); });
    setTimeout(initScrollParallax, 240);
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

  // ── 15-Stop In-App Guided Tour Engine ──
  var TOUR_STOPS = [
    { ws: 'overview', sel: '.hero-banner', title: 'Lounge Hero & Quick Controls', body: 'Start your day here. Silence alerts for 1h, preview your Deepgram Aura voice briefing, or run a safe OODA dry-run.' },
    { ws: 'overview', sel: '#overviewKpis', title: '4F Daily KPIs', body: 'Today Focus resets at midnight IST and includes calendar focus blocks. Vitality Delta tracks your energy from -5 to +5.' },
    { ws: 'overview', sel: '#loungeQuickLogCard', title: 'Quick 4F Logger & Live Timer', body: 'Log shorthand like B1 F1 J15, tap a 1-click preset, or run the live Focus Timer to auto-log when you stop.' },
    { ws: 'overview', sel: '#loungeStreamCard', title: 'Unified Activity Stream', body: 'Filter trades, Digital Twin runs, QStash crons, and FabricPipe music. Click any item to read its full details.' },
    { ws: 'twin', sel: '#twinDeckBanner', title: 'Digital Twin Control Deck', body: 'Approve, swap, or rest overnight quests, trigger Dream consolidation, and toggle spoken voice briefings.' },
    { ws: 'twin', sel: '#twinQuestBoardCard', title: 'Autonomous Quest Board', body: 'Each quest shows runs, critique score, and last run time. Click Inspect & Outputs for full run history and Markdown artifacts.' },
    { ws: 'twin', sel: '#twinBrainFilesCard', title: 'Brain Files Markdown Editor', body: 'Files default to formatted Markdown preview. Switch to Split to edit alongside live rendered output.' },
    { ws: 'knowledge', sel: '#kbControlsCard', title: 'Knowledge Vault (Notion + Graph)', body: 'Filter across live Notion SDK pages, Graph / Firestore notes, and all 4F quadrants. Load full Notion notes inside any card.' },
    { ws: 'knowledge', sel: '#kbGraphPane', title: '3D Exploratory Skill Tree', body: 'Orbit 360° across your 25 curiosity, craft, academy, and vitality nodes. Click any star node to inspect habits and log +1 session.' },
    { ws: 'memory', sel: '#memDomainTabs', title: 'Memory & Journey (6 Domains)', body: 'Search and read formatted working memory records across ops, vitality, study, business, research, and core.' },
    { ws: 'memory', sel: '#studyDecksCard', title: 'Interactive Study Decks', body: 'Click Practice Deck to launch active-recall MCQ & flashcard drills and log your study session straight to Lounge.' },
    { ws: 'ops', sel: '#opsCronsCard', title: 'QStash Crons & Daytime Presets', body: 'Add 1-tap daytime prompts (13:30 IST focus, 17:00 check-in, 90m hydration, 21:30 reflection) backed by Upstash QStash.' },
    { ws: 'ops', sel: '#opsSensorsCard', title: 'Sensor Freshness & GitHub Refresh', body: 'Click Refresh Sensors to ping Cloud Brain, pull your latest GitHub events, and sync live calendar blocks.' },
    { ws: 'ops', sel: '#opsIgDropCard', title: 'Instagram JSON Dropzone', body: 'Drop your saved_posts.json file right here — browser JS chunks it safely so Vercel never times out.' },
    { ws: 'ops', sel: '#opsCalendarCard', title: 'Embedded Calendar & Organizer', body: 'View your 7-day IST agenda, add custom time blocks, embed Google Calendar, or Auto-Organize open slots today.' }
  ];
  var tourIdx = 0;
  function clearTourHighlight() {
    document.querySelectorAll('.tour-spotlight').forEach(function(el) { el.classList.remove('tour-spotlight'); });
  }
  function showTourStep(idx) {
    tourIdx = Math.max(0, Math.min(TOUR_STOPS.length - 1, idx));
    var stop = TOUR_STOPS[tourIdx];
    clearTourHighlight();
    if (activeWs !== stop.ws) switchWs(stop.ws);
    document.getElementById('tourBackdrop').classList.add('open');
    document.getElementById('tourCard').classList.add('open');
    document.getElementById('tourStepBadge').textContent = 'Step ' + (tourIdx + 1) + ' / ' + TOUR_STOPS.length;
    document.getElementById('tourTitle').textContent = stop.title;
    document.getElementById('tourBody').textContent = stop.body;
    document.getElementById('btnTourPrev').disabled = tourIdx === 0;
    document.getElementById('btnTourNext').textContent = tourIdx === TOUR_STOPS.length - 1 ? 'Done' : 'Next';
    setTimeout(function() {
      var target = document.querySelector(stop.sel);
      if (target) {
        target.classList.add('tour-spotlight');
        try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      }
    }, 120);
  }
  function endTour() {
    clearTourHighlight();
    document.getElementById('tourBackdrop').classList.remove('open');
    document.getElementById('tourCard').classList.remove('open');
  }
  var bTour1 = document.getElementById('btnStartTour');
  var bTour2 = document.getElementById('btnSidebarTour');
  if (bTour1) bTour1.addEventListener('click', function() { showTourStep(0); });
  if (bTour2) bTour2.addEventListener('click', function() { showTourStep(0); });
  document.getElementById('btnTourClose').addEventListener('click', endTour);
  document.getElementById('btnTourPrev').addEventListener('click', function() { showTourStep(tourIdx - 1); });
  document.getElementById('btnTourNext').addEventListener('click', function() {
    if (tourIdx >= TOUR_STOPS.length - 1) endTour(); else showTourStep(tourIdx + 1);
  });

  // Copy local IG import command button
  var btnCopyIg = document.getElementById('btnCopyIgCmd');
  if (btnCopyIg) btnCopyIg.addEventListener('click', function() {
    var cmdEl = document.getElementById('igLocalImportCmd');
    var cmd = (cmdEl && cmdEl.textContent) || 'bun run scripts/import-reels.ts saved_posts.json --batch-size 15 --delay 3000';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(cmd).then(function() { toast('Copied local import command!'); }).catch(function() { toast(cmd); });
    } else {
      toast(cmd);
    }
  });

  // ── Searchable In-App Field Manual ──
  var FIELD_MANUAL_SECTIONS = [
    {
      title: 'Workspaces',
      body: '**Lounge**: Daily 4F KPIs (IST day boundary), live Focus Timer, Quick Logger, and unified activity stream.\\n**Digital Twin**: Overnight quests, approvals, quota radar, Brain Files Markdown/Mermaid editor, and Hermes Skills.\\n**Knowledge Vault**: Read-only live Notion SDK notes, saved reels, and the 25-node **3D Exploratory Skill Tree**.\\n**Memory & Journey**: 6-domain working memory and interactive **Study Decks**.\\n**Ops & Logs**: Upstash QStash crons, Sensor Freshness, local Saved Reels ingestion guide, and 7-day Calendar.\\n**Settings**: Encrypted session status, system health matrix, and PWA install.'
    },
    {
      title: 'Metrics & 4F Shorthand',
      body: '- **Focus Today**: Logged hours since **00:00 IST** (Asia/Kolkata) plus scheduled calendar focus blocks.\\n- **Vitality Delta**: Energy change per session on a **-5** (depleted) to **+5** (energized) scale.\\n- **4F Shorthand**: Quick-log codes like \`B1 F1 J15\` (Builder +1h, Focus +1, Journal 15m) or plain text descriptions.'
    },
    {
      title: 'Hermes Skills & Nightly Curator',
      body: 'Hermes Skills are reusable Cloud Brain playbooks stored at \`/skills/*.md\` (starters: \`iitm-pyq-drill\`, \`transition-bridge\`).\\nEach skill moves through the lifecycle: **\`experiment\` -> \`proven\` -> \`archived\`**. Nightly Dream consolidation reviews runs and curates proven playbooks.'
    },
    {
      title: 'OODA vs. QStash & LLM Quota Resets',
      body: '- **Cloud Brain OODA**: Quiet autonomous monitoring every **15 minutes** (respects quiet hours & silence windows).\\n- **Upstash QStash**: Exact-second webhook wakeups for reminders & daytime check-in prompts.\\n- **Daily Quota Reset Windows**: Gemini resets at **1:30 PM IST (08:00 UTC)**; Groq, OpenRouter & Workers AI reset at **5:30 AM IST (00:00 UTC)**.'
    },
    {
      title: 'Local Reels Import Workflow',
      body: 'Drop your updated \`saved_posts.json\` in the repo root (always keep \`.reels_import_checkpoint.json\`).\\n1. Status: \`bun run scripts/import-reels.ts --status\`\\n2. Preview: \`bun run scripts/import-reels.ts saved_posts.json --dry-run\`\\n3. Import: \`bun run scripts/import-reels.ts saved_posts.json --batch-size 15 --delay 3000\`\\nRuns locally on MacBook so Gemini synthesis never hits serverless timeouts or cookie blocks.'
    }
  ];
  function openFieldManual() {
    openModal('Fabric HQ — Field Manual',
      '<div class="stack">' +
        '<input id="fmSearchInput" type="text" placeholder="Filter manual (e.g. QStash, Gemini, Hermes, 4F, reels)…" style="width:100%;" />' +
        '<div id="fmSectionsList" class="stack" style="gap:10px;"></div>' +
        '<div class="between" style="padding-top:8px;border-top:1px solid var(--glaze-line);">' +
          '<span style="font-size:12px;color:var(--muted);">Need the full architectural dossier?</span>' +
          '<a href="/docs" target="_blank" rel="noopener" class="btn btn-sm btn-peri">Open /docs</a>' +
        '</div>' +
      '</div>');
    function renderFm(q) {
      var flt = String(q || '').toLowerCase().trim();
      var listEl = document.getElementById('fmSectionsList');
      if (!listEl) return;
      var matches = FIELD_MANUAL_SECTIONS.filter(function(s) {
        return !flt || (s.title + ' ' + s.body).toLowerCase().indexOf(flt) !== -1;
      });
      listEl.innerHTML = matches.length
        ? matches.map(function(s) { return '<div class="fm-section"><h4>' + esc(s.title) + '</h4><div class="md-rendered">' + renderMarkdown(s.body) + '</div></div>'; }).join('')
        : '<div class="card-soft" style="color:var(--muted);">No manual sections match "' + esc(q) + '".</div>';
      hydrateRichMarkdown(listEl);
    }
    renderFm('');
    var inp = document.getElementById('fmSearchInput');
    if (inp) inp.addEventListener('input', function() { renderFm(inp.value); });
  }
  var bFm = document.getElementById('btnFieldManual');
  if (bFm) bFm.addEventListener('click', openFieldManual);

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

(function () {
  'use strict';
  var E = window.CCPLEngine;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var COLLEGES = ['Matara', 'Kuliyapitiya', 'Anuradhapura', 'Batangala', 'Jaffna'];
  var COURSES = ['QS', 'BST', 'CT'];
  var ROLES = ['Batter', 'Bowler', 'All-rounder', 'Wicket-keeper'];
  var DRAFT = {};
  var DRAW_SECS = 30;
  var S = { teams: {}, matches: {}, config: {}, draw: null, loaded: { teams: false, matches: false, config: false }, mode: 'local' };
  var UI = { player: null, pq: '', pteam: '', psort: 'runs', drawTeam: null, turn: null, route: 'live', openMatch: null, scoreMatch: null, sel: null, ex: null, modal: null, undoArm: false, nrArm: false, resetArm: false };
  var db = null, loadTimer = null;

  /* ---------- fixtures ---------- */
  var LEAGUE = E.LEAGUE_SLOTS;
  var KO = [['Quarter-final 1', '1st v 8th'], ['Quarter-final 2', '4th v 5th'], ['Quarter-final 3', '2nd v 7th'], ['Quarter-final 4', '3rd v 6th'], ['Semi-final 1', 'Winner QF1 v Winner QF2'], ['Semi-final 2', 'Winner QF3 v Winner QF4'], ['Third place', 'Loser SF1 v Loser SF2'], ['Final', 'Winner SF1 v Winner SF2']];
  function tm(x) { x %= 1440; return ('0' + Math.floor(x / 60)).slice(-2) + ':' + ('0' + (x % 60)).slice(-2); }
  function slot(i) { var a = 420 + 55 * i; return tm(a) + ' – ' + tm(a + 45); }
  function seedMatches() {
    var out = [];
    LEAGUE.forEach(function (p, i) {
      out.push({ id: 'M' + ('0' + (i + 1)).slice(-2), no: i + 1, stage: 'League', round: Math.floor(i / 5) + 1, slot: slot(i), teamA: 'T' + ('0' + p[0]).slice(-2), teamB: 'T' + ('0' + p[1]).slice(-2), status: 'upcoming', balls: [] });
    });
    KO.forEach(function (k, j) {
      var i = 15 + j;
      out.push({ id: 'M' + (i + 1), no: i + 1, stage: k[0] === 'Final' ? 'Final' : k[0], slot: slot(i), rule: k[1], teamA: null, teamB: null, status: 'upcoming', balls: [] });
    });
    return out;
  }
  function seedTeams() {
    var o = [];
    for (var i = 1; i <= 10; i++) o.push({ id: 'T' + ('0' + i).slice(-2), name: 'Team T' + ('0' + i).slice(-2), college: '', players: [] });
    return o;
  }

  /* ---------- store ---------- */
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  function toast(msg, err) {
    var t = $('#toast'); t.innerHTML = '<div class="toast' + (err ? ' err' : '') + '">' + esc(msg) + '</div>';
    clearTimeout(toast.h); toast.h = setTimeout(function () { t.innerHTML = ''; }, err ? 6000 : 2200);
  }
  function localSave() { try { localStorage.setItem('ccpl-local', JSON.stringify({ t: S.teams, m: S.matches, c: S.config, d: S.draw })); } catch (e) { } }
  function localLoad() {
    try { var d = JSON.parse(localStorage.getItem('ccpl-local') || 'null'); if (d) { S.teams = d.t || {}; S.matches = d.m || {}; S.config = d.c || {}; S.draw = d.d || null; } } catch (e) { }
    S.loaded = { teams: true, matches: true, config: true };
  }
  function save(kind, obj) {
    var key = kind === 'team' ? 'teams' : kind === 'match' ? 'matches' : 'config';
    if (kind === 'config') S.config = obj; else if (kind === 'draw') S.draw = obj; else S[key][obj.id] = obj;
    schedule();
    if (db) {
      var ref = kind === 'config' ? db.doc('ccpl/config') : kind === 'draw' ? db.doc('ccpl/draw') : db.doc(key + '/' + obj.id);
      return Promise.resolve(ref.set(clone(obj))).catch(function (e) { toast('Could not save. Check that you are signed in as an organiser.', true); });
    }
    localSave(); return Promise.resolve();
  }
  function fbReady() { var c = window.CCPL_FIREBASE; return !!(c && c.apiKey && c.apiKey.indexOf('PASTE') !== 0 && window.firebase); }
  function connectFirebase() {
    S.mode = 'fb';
    var app = firebase.initializeApp(window.CCPL_FIREBASE);
    db = firebase.firestore();
    var auth = firebase.auth();
    auth.onAuthStateChanged(function (u) {
      S.user = (u && !u.isAnonymous) ? u : null; S.authReady = true;
      if (S.user && !S.hostOn) { S.hostOn = true; startHost(); }
      schedule(true);
    });
    loadTimer = setTimeout(function () { if (!(S.loaded.teams && S.loaded.matches && S.loaded.config)) { S.loadFail = true; schedule(); } }, 10000);
    var onErr = function () { S.loadFail = true; schedule(); };
    db.collection('teams').onSnapshot(function (snap) { var o = {}; snap.docs.forEach(function (x) { o[x.id] = clone(x.data()); }); S.teams = o; S.loaded.teams = true; schedule(); }, onErr);
    db.collection('matches').onSnapshot(function (snap) { var o = {}; snap.docs.forEach(function (x) { o[x.id] = clone(x.data()); }); S.matches = o; S.loaded.matches = true; schedule(); }, onErr);
    db.doc('ccpl/config').onSnapshot(function (snap) { S.config = snap.exists ? clone(snap.data()) : {}; S.loaded.config = true; schedule(); }, onErr);
    db.doc('ccpl/draw').onSnapshot(function (snap) { S.draw = (snap.exists && snap.data().slots) ? clone(snap.data()) : null; schedule(); }, function () { });
  }
  function startHost() {
    db.collection('picks').onSnapshot(function (snap) {
      snap.docChanges().forEach(function (ch) {
        if (ch.type === 'removed') return;
        var p = ch.doc.data(), team = ch.doc.id, d = S.draw;
        if (d && d.turn && d.turn.team === team && d.turn.seq === p.seq && !d.slots[team]) hostApply(team, p.pos);
        ch.doc.ref.delete().catch(function () { });
      });
    }, function () { });
    db.doc('ccpl/codes').onSnapshot(function (sn) { S.codes = sn.exists ? clone(sn.data()) : null; schedule(); }, function () { });
  }
  function loginCard() {
    return '<div class="card"><h3>Organiser sign-in</h3><p class="muted">Only the scorers and organisers can score or edit. Everyone else can watch live.</p><label>Email</label><input id="liEmail" type="email" autocomplete="username"><label>Password</label><input id="liPass" type="password" autocomplete="current-password"><p style="margin-top:12px"><button data-act="login">Sign in</button></p></div>';
  }
  function gated() { return S.mode === 'fb' && !S.user; }
  function connect() {
    if (fbReady()) { try { connectFirebase(); return; } catch (e) { S.loadFail = true; schedule(); return; } }
    var p = (window.claude && window.claude.use) ? window.claude.use('db') : Promise.resolve(null);
    Promise.resolve(p).then(function (d) {
      db = d || null;
      if (!db) { S.mode = 'local'; localLoad(); schedule(); return; }
      S.mode = 'db';
      loadTimer = setTimeout(function () { if (!(S.loaded.teams && S.loaded.matches && S.loaded.config)) { S.loadFail = true; schedule(); } }, 10000);
      var onErr = function () { S.loadFail = true; schedule(); };
      db.collection('teams').onSnapshot(function (snap) { var o = {}; snap.docs.forEach(function (x) { o[x.id] = clone(x.data()); }); S.teams = o; S.loaded.teams = true; schedule(); }, onErr);
      db.collection('matches').onSnapshot(function (snap) { var o = {}; snap.docs.forEach(function (x) { o[x.id] = clone(x.data()); }); S.matches = o; S.loaded.matches = true; schedule(); }, onErr);
      db.doc('ccpl/config').onSnapshot(function (snap) { S.config = snap.exists ? clone(snap.data()) : {}; S.loaded.config = true; schedule(); }, onErr);
      db.doc('ccpl/draw').onSnapshot(function (snap) { S.draw = (snap.exists && snap.data().slots) ? clone(snap.data()) : null; schedule(); }, function () { });
    }).catch(function () { db = null; S.mode = 'local'; localLoad(); schedule(); });
  }

  /* ---------- helpers ---------- */
  function T(id) { return S.teams[id] || { id: id, name: id || '—', players: [] }; }
  function ccode(col) { var c = String(col || '').replace(/^University College of\s+/i, '').replace(/\s+University College$/i, '').trim(); if (!c) return ''; var k = { matara: 'UCM', kuliyapitiya: 'UCK', anuradhapura: 'UCA', batangala: 'UCB', jaffna: 'UCJ' }[c.toLowerCase()]; return k || ('UC' + c.charAt(0).toUpperCase()); }
  function tshort(id) { if (!id) return 'TBC'; var t = T(id), cd = ccode(t.college); if (!cd) return t.name; var sib = Object.keys(S.teams).filter(function (x) { return S.teams[x].college === t.college; }).sort(); var i = sib.indexOf(id); return cd + '-' + String.fromCharCode(65 + (i < 0 ? 0 : i)); }
  function tname(id) { return id ? T(id).name : 'TBC'; }
  function allPlayers() { var o = {}; Object.keys(S.teams).forEach(function (k) { (S.teams[k].players || []).forEach(function (p) { o[p.id] = p; p.team = k; }); }); return o; }
  function pname(id) { var p = allPlayers()[id]; return p ? p.name : (id || '—'); }
  function matchList() { return Object.keys(S.matches).map(function (k) { return S.matches[k]; }).sort(function (a, b) { return a.no - b.no; }); }
  function leagueDone() { var l = matchList().filter(function (m) { return m.stage === 'League'; }); return l.length > 0 && l.every(function (m) { return m.status === 'done'; }); }
  function table() { return E.computeTable(Object.keys(S.teams), matchList()); }
  function winnerOf(id) { var m = S.matches[id]; return m && m.status === 'done' && m.result && m.result.winner || null; }
  function loserOf(id) { var m = S.matches[id]; if (!m || m.status !== 'done' || !m.result || !m.result.winner) return null; return m.teamA === m.result.winner ? m.teamB : m.teamA; }
  function resolved(m) {
    if (m.teamA && m.teamB) return { a: m.teamA, b: m.teamB };
    if (!leagueDone()) return null;
    var r = table().map(function (x) { return x.id; });
    var map = { M16: [r[0], r[7]], M17: [r[3], r[4]], M18: [r[1], r[6]], M19: [r[2], r[5]], M20: [winnerOf('M16'), winnerOf('M17')], M21: [winnerOf('M18'), winnerOf('M19')], M22: [loserOf('M20'), loserOf('M21')], M23: [winnerOf('M20'), winnerOf('M21')] };
    var p = map[m.id]; if (!p || !p[0] || !p[1]) return null; return { a: p[0], b: p[1] };
  }
  function xiOf(m, team) { return (m.xi && m.xi[team]) || []; }
  function maxW(m, battingTeam) { var x = xiOf(m, battingTeam); return Math.max(1, (x.length || 11) - 1); }
  function mstate(m) { var o = m.bat1 === m.teamA ? m.teamB : m.teamA; return E.matchState(m, maxW(m, m.bat1), maxW(m, o)); }
  function resText(r) { if (!r) return ''; if (typeof r.text === 'string') return r.text; return ''; }
  function fmtResult(st, m) {
    var r = st.result; if (!r) return '';
    if (r.type === 'tie') return 'Match tied';
    var w = r.text; return tshort(w.team) + ' won by ' + w.n + ' ' + w.unit + (w.n === 1 ? '' : 's');
  }
  function rr(runs, legal, bpo) { return legal ? (runs * (bpo || 6) / legal) : 0; }
  function rrLine(st, inn) {
    var s = inn === 1 ? st.s1 : st.s2, out = [];
    var bp = st.cfg.bpo;
    out.push('CRR ' + rr(s.runs, s.legal, bp).toFixed(2));
    if (inn === 1) { if (s.legal && s.legal < st.cfg.max1) out.push('Projected ' + Math.round(rr(s.runs, s.legal, bp) * st.cfg.ov1)); }
    else { var left = st.cfg.max2 - s.legal, need = st.target - s.runs; if (need > 0 && left > 0) out.push('RRR ' + (need * bp / left).toFixed(2)); }
    return out.join(' · ');
  }
  function scoreStr(s) { return s.runs + '/' + s.wkts; }
  function ballLabel(b) {
    if (b.w) return 'W'; var r = E.ballRuns(b);
    if (b.ex === 'wd') return r > 1 ? r + 'wd' : 'wd';
    if (b.ex === 'nb') return r > 1 ? r + 'nb' : 'nb';
    if (b.ex === 'b') return r + 'b'; if (b.ex === 'lb') return r + 'lb';
    return String(r);
  }
  function ballCls(b) { return b.w ? 'w' : (b.ex ? 'x' : (b.bat === 4 ? 'r4' : b.bat === 6 ? 'r6' : '')); }
  function ballsHtml(list, limit, bpo) {
    var legal = 0, parts = [];
    list.forEach(function (b) {
      parts.push({ ball: true, h: '<span class="b ' + ballCls(b) + '">' + esc(ballLabel(b)) + '</span>' });
      if (E.isLegal(b)) { legal++; if (legal % (bpo || E.BPO) === 0) parts.push({ ball: false, h: '<span class="sep">|</span>' }); }
    });
    if (limit) { var n = 0, i = parts.length; while (i > 0 && n < limit) { i--; if (parts[i].ball) n++; } parts = parts.slice(i); }
    return '<div class="balls">' + parts.map(function (p) { return p.h; }).join('') + '</div>';
  }
  function opt(list, sel, ph) {
    return '<option value="">' + esc(ph || 'Select') + '</option>' + list.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('');
  }
  function plist(team, ids) { var all = allPlayers(); return (ids || (T(team).players || []).map(function (p) { return p.id; })).map(function (id) { return all[id] || { id: id, name: id }; }); }

  /* ---------- views ---------- */
  var ROUTES = [['live', 'Live'], ['matches', 'Matches'], ['table', 'Points table'], ['bracket', 'Schedule'], ['draw', 'Team draw'], ['stats', 'Awards & stats'], ['players', 'Players'], ['teams', 'Teams'], ['scoring', 'Scorer'], ['admin', 'Admin']];
  function renderNav() { $('#nav').innerHTML = ROUTES.map(function (r) { return '<a href="#' + r[0] + '" class="' + (UI.route === r[0] ? 'on' : '') + '">' + r[1] + '</a>'; }).join(''); }
  function renderStream() {
    var c = S.config || {}, url = /^https:\/\//.test(c.streamUrl || '') ? c.streamUrl : '';
    $('#stream').innerHTML = '<div><div><span class="dot"></span><b>LIVE STREAM</b><small>' + esc(c.streamLabel || 'CD Sports Live') + (url ? ' · tap to watch every match' : ' · link coming soon') + '</small></div>' +
      (url ? '<a class="btn" href="' + esc(url) + '" target="_blank" rel="noopener">Watch live</a>' : '') + '</div>';
  }
  function teamBlock(id, sum, batting) {
    return '<div class="t"><b>' + esc(tshort(id)) + '</b><span class="muted">' + esc(T(id).college ? 'University College of ' + T(id).college + (/team/i.test(T(id).name) ? '' : ' · ' + T(id).name) : tname(id)) + '</span></div><div class="sc">' + (sum && (sum.balls.length || batting) ? esc(scoreStr(sum)) + ' <span class="muted" style="font-size:14px;font-family:system-ui">(' + sum.overs + ')</span>' : '–') + '</div>';
  }
  function liveCard(m0) {
    var m = m0, st = mstate(m), cur = st.inn === 1 ? st.s1 : st.s2, bat = st.inn === 1 ? m.bat1 : (m.bat1 === m.teamA ? m.teamB : m.teamA);
    var bowl = bat === m.teamA ? m.teamB : m.teamA, pos = E.nextPositions(cur);
    var h = '<div class="card"><div class="row" style="justify-content:space-between"><span class="pill ' + (m.status === 'live' ? 'live' : 'done') + '">' + (m.status === 'live' ? 'LIVE' : 'RESULT') + '</span><span class="muted">' + esc(m.id) + ' · ' + esc(m.stage) + ' · Start ' + esc(startAt(m)) + '</span></div>';
    h += '<div class="vs">' + teamBlock(m.teamA, m.teamA === m.bat1 ? st.s1 : st.s2, true) + '</div><div class="vs">' + teamBlock(m.teamB, m.teamB === m.bat1 ? st.s1 : st.s2, true) + '</div>';
    if (st.done) h += '<p><b>' + esc(m.status === 'done' ? resText(m.result) || fmtResult(st, m) : fmtResult(st, m)) + '</b></p>';
    else if (st.inn === 2) h += '<p><b>' + esc(tname(bat)) + ' need ' + (st.target - st.s2.runs) + ' runs from ' + (st.cfg.max2 - st.s2.legal) + ' balls</b></p>';
    else h += '<p class="muted">' + esc(tname(bat)) + ' batting first</p>';
    if (!st.done && cur.legal) h += '<p><b>' + esc(rrLine(st, st.inn)) + '</b></p>';
    if (!st.done) {
      var rows = [pos.s, pos.n].filter(Boolean).map(function (id) { var b = cur.batters[id] || { runs: 0, balls: 0 }; return '<tr><td>' + esc(pname(id)) + (id === pos.s ? ' *' : '') + '</td><td class="n">' + b.runs + '</td><td class="n">' + b.balls + '</td></tr>'; }).join('');
      if (rows) h += '<table><tr><th>Batter</th><th class="n">R</th><th class="n">B</th></tr>' + rows + '</table>';
      var bw = cur.balls.length ? cur.balls[cur.balls.length - 1].bw : null;
      if (bw && cur.bowlers[bw]) { var x = cur.bowlers[bw]; h += '<p class="muted">Bowler: <b>' + esc(pname(bw)) + '</b> ' + E.fmtOvers(x.balls, st.cfg.bpo) + '-' + x.runs + '-' + x.wkts + '</p>'; }
      h += ballsHtml(cur.balls, 8, st.cfg.bpo);
    }
    h += '<p><a class="btn alt" href="#matches" data-act="open" data-id="' + esc(m.id) + '">Full scorecard</a></p></div>';
    return h;
  }
  function viewLive() {
    var ms = matchList(), live = ms.filter(function (m) { return m.status === 'live'; });
    var done = ms.filter(function (m) { return m.status === 'done'; }).slice(-2).reverse();
    var up = ms.filter(function (m) { return m.status === 'upcoming'; })[0];
    var h = '<h2>Live scores</h2><div class="scroll" style="margin-bottom:12px"><div style="display:flex;gap:8px;padding-bottom:4px">' + ms.map(function (m) { var c = m.status === 'live' ? 'org' : m.status === 'done' ? '' : 'alt'; return '<a class="btn ' + (c === 'org' ? '' : c) + '" style="white-space:nowrap;padding:8px 12px;font-size:13px;' + (c === 'org' ? 'background:var(--orange);color:#1b1100' : '') + '" href="#matches" data-act="open" data-id="' + esc(m.id) + '">' + esc(m.id) + (m.status === 'live' ? ' ● LIVE' : m.status === 'done' ? ' ✓' : '') + '</a>'; }).join('') + '</div></div>';
    if (live.length) h += '<div class="grid">' + live.map(liveCard).join('') + '</div>';
    else h += '<div class="card"><b>No match is live right now.</b>' + (up ? '<p class="muted">Next: ' + esc(up.id) + ' · starts ' + esc(startAt(up)) + ' · ' + esc(matchTitle(up)) + '</p>' : '') + '</div>';
    var ups = ms.filter(function (m) { return m.status === 'upcoming'; }).slice(0, 5);
    if (ups.length) h += '<h2>Up next</h2><div class="card">' + ups.map(function (m) { return '<div class="leader"><span><b>' + esc(matchTitle(m)) + '</b><span class="muted">' + esc(m.id) + ' · ' + esc(m.stage) + '</span></span><span><b>' + esc(startAt(m)) + '</b></span></div>'; }).join('') + '</div>';
    if (done.length) h += '<h2>Latest results</h2><div class="grid">' + done.map(liveCard).join('') + '</div>';
    var lead = leaders();
    h += '<h2>Tournament leaders</h2>' + awardCards(lead);
    return h;
  }
  function cfgText(m) {
    var c = E.cfgOf(m), t = '';
    if (c.bpo !== 6 || c.ov1 !== 5 || c.ov2 !== 5) t = ' · ' + c.ov1 + (c.ov2 !== c.ov1 ? ' / ' + c.ov2 : '') + ' overs, ' + c.bpo + ' balls per over';
    if (m.target) t += ' · revised target ' + m.target; if (m.noRebowl) t += ' · wide/no-ball: no extra ball, team marks';
    return t;
  }
  function startAt(m) { var mins = 420 + 55 * ((m.no || 1) - 1); return (mins >= 1440 ? 'Sun 7 Feb ' : 'Sat 6 Feb ') + String(m.slot || '').split(' – ')[0]; }
  function matchTitle(m) { var r = resolved(m); return r ? tshort(r.a) + ' v ' + tshort(r.b) : (m.rule || 'Teams to be decided'); }
  function viewMatches() {
    if (UI.openMatch && S.matches[UI.openMatch]) return scorecard(S.matches[UI.openMatch]);
    var h = '<h2>All 23 matches</h2><div class="card scroll"><table><tr><th>#</th><th>Start</th><th>Match</th><th>Stage</th><th>Status</th></tr>';
    matchList().forEach(function (m) {
      h += '<tr><td><a href="#matches" data-act="open" data-id="' + esc(m.id) + '">' + esc(m.id) + '</a></td><td>' + esc(m.slot) + '</td><td><b>' + esc(matchTitle(m)) + '</b>' + (m.status === 'done' ? '<br><span class="muted">' + esc(resText(m.result)) + '</span>' : '') + '</td><td>' + esc(m.stage + (m.round ? ' · Round ' + m.round : '')) + '</td><td><span class="pill ' + m.status + '">' + esc(m.status) + '</span></td></tr>';
    });
    return h + '</table></div><p class="muted">Matches run from 07:00 to about 04:00 the next morning, under floodlights after sunset.</p>';
  }
  function inningsCard(m, st, inn) {
    var s = inn === 1 ? st.s1 : st.s2, bat = inn === 1 ? m.bat1 : (m.bat1 === m.teamA ? m.teamB : m.teamA);
    if (!s.balls.length) return '';
    var h = '<div class="card"><h3>' + esc(tname(bat)) + ' · ' + esc(scoreStr(s)) + ' (' + s.overs + ' ov) · RR ' + rr(s.runs, s.legal, st.cfg.bpo).toFixed(2) + '</h3><div class="scroll"><table><tr><th>Batter</th><th></th><th class="n">R</th><th class="n">B</th><th class="n">4s</th><th class="n">6s</th><th class="n">SR</th></tr>';
    s.order.forEach(function (id) {
      var b = s.batters[id], o = b.out; var how = !o ? 'not out' : o.kind === 'bowled' ? 'b ' + pname(o.bowler) : o.kind === 'caught' ? 'c ' + (o.fielder ? pname(o.fielder) : '') + ' b ' + pname(o.bowler) : o.kind === 'stumped' ? 'st ' + pname(o.fielder) + ' b ' + pname(o.bowler) : o.kind === 'runout' ? 'run out' + (o.fielder ? ' (' + pname(o.fielder) + ')' : '') : 'hit wicket b ' + pname(o.bowler);
      h += '<tr><td><b>' + esc(pname(id)) + '</b></td><td class="muted">' + esc(how) + '</td><td class="n">' + b.runs + '</td><td class="n">' + b.balls + '</td><td class="n">' + b.fours + '</td><td class="n">' + b.sixes + '</td><td class="n">' + (b.balls ? (b.runs * 100 / b.balls).toFixed(0) : '–') + '</td></tr>';
    });
    var ex = s.extras, exT = ex.wd + ex.nb + ex.b + ex.lb;
    h += '</table></div><p class="muted">Extras ' + exT + ' (wd ' + ex.wd + ', nb ' + ex.nb + ', b ' + ex.b + ', lb ' + ex.lb + ')</p>';
    h += '<div class="scroll"><table><tr><th>Bowler</th><th class="n">O</th><th class="n">R</th><th class="n">W</th><th class="n">Econ</th></tr>' + s.border.map(function (id) { var b = s.bowlers[id]; return '<tr><td><b>' + esc(pname(id)) + '</b></td><td class="n">' + E.fmtOvers(b.balls, st.cfg.bpo) + '</td><td class="n">' + b.runs + '</td><td class="n">' + b.wkts + '</td><td class="n">' + (b.balls ? (b.runs * st.cfg.bpo / b.balls).toFixed(1) : '–') + '</td></tr>'; }).join('') + '</table></div>';
    if (s.fow.length) h += '<p class="muted">Fall of wickets: ' + s.fow.map(function (f) { return f.runs + '-' + f.wkts + ' (' + esc(pname(f.player)) + ', ' + f.over + ')'; }).join(', ') + '</p>';
    return h + '</div>';
  }
  function commentary(m) {
    var out = [], cnt = { 1: 0, 2: 0 }, bq = E.cfgOf(m).bpo;
    (m.balls || []).forEach(function (b) {
      var lab = Math.floor(cnt[b.inn] / bq) + '.' + (cnt[b.inn] % bq + 1); if (E.isLegal(b)) cnt[b.inn]++;
      var t = pname(b.bw) + ' to ' + pname(b.s) + ': ' + (b.w ? 'OUT, ' + b.w.kind : b.ex === 'wd' ? 'wide' : b.ex === 'nb' ? 'no-ball' : b.ex === 'b' ? 'bye' : b.ex === 'lb' ? 'leg bye' : '') + ' ' + (E.ballRuns(b) ? E.ballRuns(b) + ' run' + (E.ballRuns(b) > 1 ? 's' : '') : (b.w ? '' : 'no run'));
      out.push('<div class="leader"><span><b>' + b.inn + '.' + lab + '</b> ' + esc(t) + '</span><span class="b ' + ballCls(b) + '">' + esc(ballLabel(b)) + '</span></div>');
    });
    return out.reverse().join('');
  }
  function scorecard(m0) {
    var m = m0, st = mstate(m), h = '<p><a href="#matches" data-act="open" data-id="">← All matches</a> &nbsp; <a href="#scoring" data-act="scoreThis" data-id="' + esc(m.id) + '">Score this match (organiser)</a></p><h2>' + esc(matchTitle(m)) + '</h2><p class="muted">' + esc(m.id) + ' · ' + esc(m.stage) + ' · Start ' + esc(startAt(m)) + esc(cfgText(m)) + '</p>';
    if (m.status === 'done') h += '<div class="card"><b>' + esc(resText(m.result)) + '</b>' + (m.mom ? '<p>Man of the Match: <b>' + esc(pname(m.mom)) + '</b></p>' : '') + '</div>';
    else if (m.status === 'upcoming') h += '<div class="card muted">Match not started.</div>';
    else if (m.status === 'live') h += liveCard(m);
    h += inningsCard(m, st, 1) + inningsCard(m, st, 2);
    if ((m.balls || []).length) h += overCard(m, st);
    if ((m.balls || []).length) h += '<div class="card"><h3>Ball by ball</h3>' + commentary(m) + '</div>';
    return h;
  }
  function overCard(m, st) {
    var h = '<div class="card"><h3>Run rate by over</h3><div class="scroll"><table><tr><th>Over</th>';
    [1, 2].forEach(function (inn) { var bat = inn === 1 ? m.bat1 : (m.bat1 === m.teamA ? m.teamB : m.teamA); h += '<th class="n">' + esc(tname(bat)) + '</th>'; });
    h += '</tr>';
    var cum = { 1: 0, 2: 0 }, leg = { 1: 0, 2: 0 }, per = { 1: [], 2: [] };
    (m.balls || []).forEach(function (b) { var o = Math.floor(leg[b.inn] / st.cfg.bpo); per[b.inn][o] = (per[b.inn][o] || 0) + E.ballRuns(b); if (E.isLegal(b)) leg[b.inn]++; });
    for (var o = 0; o < Math.max(st.cfg.ov1, st.cfg.ov2); o++) {
      if (per[1][o] == null && per[2][o] == null) break;
      h += '<tr><td>' + (o + 1) + '</td>';
      [1, 2].forEach(function (inn) { if (per[inn][o] == null) { h += '<td class="n">–</td>'; return; } cum[inn] += per[inn][o]; h += '<td class="n">' + per[inn][o] + ' <span class="muted">(' + cum[inn] + ', RR ' + (cum[inn] / (o + 1)).toFixed(1) + ')</span></td>'; });
      h += '</tr>';
    }
    var s1 = st.s1, s2 = st.s2;
    h += '</table></div><p class="muted">Run rate = runs per over. Match run rate: ' + esc(tname(m.bat1)) + ' ' + rr(s1.runs, s1.legal, st.cfg.bpo).toFixed(2) + (s2.legal ? ', ' + esc(tname(m.bat1 === m.teamA ? m.teamB : m.teamA)) + ' ' + rr(s2.runs, s2.legal, st.cfg.bpo).toFixed(2) : '') + '.';
    if (m.status === 'done' && m.stage === 'League' && s2.legal) {
      var b1 = s1.wkts >= st.maxW1 ? st.cfg.max1 : s1.legal, b2 = s2.wkts >= st.maxW2 ? st.cfg.max2 : s2.legal, bat2 = m.bat1 === m.teamA ? m.teamB : m.teamA;
      var n1 = rr(s1.runs, b1, st.cfg.bpo) - rr(s2.runs, b2, st.cfg.bpo);
      h += ' Net run rate this match: ' + esc(tname(m.bat1)) + ' ' + (n1 >= 0 ? '+' : '') + n1.toFixed(3) + ', ' + esc(tname(bat2)) + ' ' + (n1 <= 0 ? '+' : '') + (-n1).toFixed(3) + '.';
    }
    return h + '</p></div>';
  }
  function viewTable() {
    var rows = table(), done = leagueDone();
    var h = '<h2>Points table</h2><div class="card scroll"><table><tr><th>#</th><th>Team</th><th class="n">P</th><th class="n">W</th><th class="n">L</th><th class="n">T/NR</th><th class="n">Pts</th><th class="n">NRR</th><th class="n">RR for</th><th class="n">RR against</th></tr>';
    rows.forEach(function (r, i) {
      h += '<tr class="' + (i < 8 ? 'q' : '') + '"><td>' + (i + 1) + '</td><td><b>' + esc(tshort(r.id)) + '</b><br><span class="muted">' + esc(T(r.id).name) + '</span></td><td class="n">' + r.p + '</td><td class="n">' + r.w + '</td><td class="n">' + r.l + '</td><td class="n">' + (r.t + r.nr) + '</td><td class="n"><b>' + r.pts + '</b></td><td class="n">' + (r.nrr >= 0 ? '+' : '') + r.nrr.toFixed(3) + '</td><td class="n">' + (r.of ? r.rf / r.of : 0).toFixed(2) + '</td><td class="n">' + (r.oa ? r.ra / r.oa : 0).toFixed(2) + '</td></tr>';
    });
    return h + '</table></div><p class="muted">Win = 2 points, tie or no result = 1. Teams are ranked by points, then net run rate. The top 8 (shaded) reach the quarter-finals' + (done ? '.' : ' once all 15 league matches are done.') + '</p>';
  }
  function leaders() {
    var ps = E.playerStats(matchList()), arr = Object.keys(ps).map(function (k) { return ps[k]; });
    var bat = arr.filter(function (p) { return p.balls > 0; }).sort(function (a, b) { return b.runs - a.runs || b.sr - a.sr; });
    var bowl = arr.filter(function (p) { return p.bBalls > 0; }).sort(function (a, b) { return b.wkts - a.wkts || a.econ - b.econ; });
    var allr = arr.filter(function (p) { return p.balls > 0 && p.bBalls > 0; }).map(function (p) { p.ar = p.runs + 25 * p.wkts; return p; }).sort(function (a, b) { return b.ar - a.ar || b.wkts - a.wkts; });
    var mvp = arr.filter(function (p) { return p.mvp > 0; }).sort(function (a, b) { return b.mvp - a.mvp; });
    var moms = matchList().filter(function (m) { return m.mom; });
    return { bat: bat, bowl: bowl, allr: allr, mvp: mvp, moms: moms };
  }
  function awardCards(L) {
    function card(t, p, line) { return '<div class="award"><small>' + t + '</small><div class="nm">' + (p ? esc(pname(p.id)) : '—') + '</div><div>' + (p ? esc(line) : 'Awarded after the matches') + '</div></div>'; }
    return '<div class="grid">' + card('BEST BATTER', L.bat[0], L.bat[0] && (L.bat[0].runs + ' runs · SR ' + L.bat[0].sr.toFixed(0))) + card('BEST BOWLER', L.bowl[0], L.bowl[0] && (L.bowl[0].wkts + ' wickets · econ ' + L.bowl[0].econ.toFixed(1))) + card('BEST ALL-ROUNDER', L.allr[0], L.allr[0] && (L.allr[0].runs + ' runs + ' + L.allr[0].wkts + ' wkts')) + card('BEST PLAYER (MVP)', L.mvp[0], L.mvp[0] && (L.mvp[0].mvp + ' points')) + '</div>';
  }
  function board(title, arr, line) {
    return '<div class="card"><h3>' + title + '</h3>' + (arr.length ? arr.slice(0, 8).map(function (p, i) { return '<div class="leader"><span><b>' + (i + 1) + '. ' + esc(pname(p.id)) + '</b><span class="muted">' + esc(tname((allPlayers()[p.id] || {}).team)) + '</span></span><span>' + esc(line(p)) + '</span></div>'; }).join('') : '<p class="muted">No data yet.</p>') + '</div>';
  }
  function viewStats() {
    var L = leaders(), h = '<h2>Awards &amp; stats</h2>' + awardCards(L) + '<div class="grid" style="margin-top:14px">';
    h += board('Most runs', L.bat, function (p) { return p.runs + ' runs · ' + p.balls + ' balls · ' + p.fours + '×4 · ' + p.sixes + '×6'; });
    h += board('Most wickets', L.bowl, function (p) { return p.wkts + ' wkts · econ ' + p.econ.toFixed(1); });
    h += board('Best all-rounders', L.allr, function (p) { return p.runs + ' runs · ' + p.wkts + ' wkts · ' + p.ar + ' pts'; });
    h += board('MVP points', L.mvp, function (p) { return p.mvp + ' pts'; });
    h += '<div class="card"><h3>Man of the Match</h3>' + (L.moms.length ? L.moms.map(function (m) { return '<div class="leader"><span><b>' + esc(pname(m.mom)) + '</b><span class="muted">' + esc(matchTitle(m)) + '</span></span><span class="muted">' + esc(m.id) + '</span></div>'; }).join('') : '<p class="muted">Chosen at the end of each match.</p>') + '</div></div>';
    return h + '<p class="muted">All-rounder points = runs + 25 per wicket, for players who both batted and bowled. MVP points = runs + 25 per wicket + 10 per catch, stumping or run-out + 2 per four + 4 per six.</p>';
  }
  function avatar(p, size) {
    var sz = size || 44, init = esc((p.name || '?').split(/\s+/).map(function (x) { return x[0]; }).slice(0, 2).join('').toUpperCase());
    return p.photo ? '<img src="/_blob/' + esc(p.photo) + '" alt="" style="width:' + sz + 'px;height:' + sz + 'px;border-radius:50%;object-fit:cover;flex:none">' : '<span style="width:' + sz + 'px;height:' + sz + 'px;border-radius:50%;background:#e6ecf7;color:#0B1F3F;font-weight:700;display:grid;place-items:center;flex:none">' + init + '</span>';
  }
  function viewTeams() {
    var h = '<h2>Teams and squads</h2><div class="grid">';
    Object.keys(S.teams).sort().forEach(function (k) {
      var t = S.teams[k];
      h += '<div class="card"><h3>' + esc(t.name) + ' <span class="pill">' + esc(k) + '</span></h3><p class="muted">' + esc(t.college ? t.college + ' University College' : 'College not set') + '</p>' + ((t.players || []).length ? t.players.map(function (p) { return '<div class="leader" style="align-items:center"><span style="display:flex;gap:10px;align-items:center">' + avatar(p) + '<span><b>' + esc(p.name) + '</b><span class="muted">' + esc([p.course, p.batch].filter(Boolean).join(' · ')) + '</span></span></span><span class="pill">' + esc(p.role || 'Batter') + '</span></div>'; }).join('') : '<p class="muted">Squad not added yet.</p>') + '</div>';
    });
    return h + '</div>';
  }


  /* ---------- team draw ---------- */
  var drawTimer = null;
  function canDraw() { return S.mode !== 'fb' || !!S.user; }
  function slotTeam(d, n) { var t = null; Object.keys(d.slots).forEach(function (k) { if (d.slots[k] === n) t = k; }); return t; }
  function evText(ev) {
    if (!ev) return '';
    if (ev.type === 'ok') return tname(ev.team) + ' drew chit number ' + ev.slot;
    if (ev.type === 'conflict') return tname(ev.team) + ' drew ' + ev.slot + ', but would play ' + tname(ev.sib) + ' in round 1. Chit returned and all chits mixed again. Draw again.';
    if (ev.type === 'swap') return tname(ev.team) + ' drew the last chit, which clashed with ' + tname(E.siblingOf(S.teams, ev.team)) + '. Swapped with ' + tname(ev.with) + ': ' + tname(ev.team) + ' is now number ' + ev.slot + '.';
    if (ev.type === 'undo') return 'Last pick undone';
    return '';
  }
  function nextTeam(d) { var o = d.order || []; for (var i = 0; i < o.length; i++) if (!d.slots[o[i]]) return o[i]; return null; }
  function seeTurn(d) {
    if (!d.turn) return;
    if (!UI.turnSeen || UI.turnSeen.seq !== d.turn.seq) { UI.turnSeen = { seq: d.turn.seq, at: Date.now() }; UI.sent = null; }
  }
  function turnLeft() { return UI.turnSeen ? Math.max(0, DRAW_SECS - Math.floor((Date.now() - UI.turnSeen.at) / 1000)) : DRAW_SECS; }
  function tickTurn() {
    var el = $('#turnClock'); if (!el) { clearInterval(drawTimer); drawTimer = null; return; }
    var left = turnLeft(); el.textContent = left > 0 ? left : 'Time is up';
    el.style.color = left > 5 ? 'var(--navy)' : 'var(--bad)';
    var bt = $('#autoBtn'); if (bt) bt.style.display = left === 0 ? '' : 'none';
  }
  function capTurn(d) { return S.mode === 'fb' && UI.captain && d.turn && d.turn.team === UI.captain.team && UI.sent !== d.turn.seq; }
  function chitsHtml(d, enabled) {
    return '<div class="chits">' + d.chits.map(function (v, i) { return v == null ? '<button class="chit used" disabled>✓</button>' : '<button class="chit" data-act="chit" data-pos="' + i + '"' + (enabled ? '' : ' disabled') + '>?</button>'; }).join('') + '</div>';
  }

  function leagueFixturesHtml(d) {
    function side(t, n) { return t ? '<b>' + esc(tshort(t)) + '</b>' + (T(t).college ? ' <span class="muted" style="font-size:12px;font-weight:400">(' + esc(T(t).name) + ')</span>' : '') : '<span class="muted">Place ' + n + '</span>'; }
    var rows = matchList().map(function (m) {
      var title, stage;
      if (m.stage === 'League') {
        var pr = LEAGUE[(m.no || 1) - 1] || [0, 0];
        var a = d ? slotTeam(d, pr[0]) : null, b = d ? slotTeam(d, pr[1]) : null;
        title = side(a, pr[0]) + ' <span class="muted" style="font-weight:400">v</span> ' + side(b, pr[1]);
        stage = 'League · Round ' + (m.round || Math.ceil(m.no / 5));
      } else { title = '<b>' + esc(m.rule || 'TBC') + '</b>'; stage = m.stage; }
      return '<tr><td><a href="#matches" data-act="open" data-id="' + esc(m.id) + '">' + esc(m.id) + '</a></td><td class="nw">' + esc(m.slot) + '</td><td>' + title + '</td><td>' + esc(stage) + '</td><td><span class="pill ' + m.status + '">' + esc(m.status) + '</span></td></tr>';
    }).join('');
    return '<div class="card scroll"><h3>All 23 matches</h3><p class="muted">Saturday 6 February 2027 · first ball 07:00 · one ground. Team names fill in as the draw is made. Quarter-finals use the final league places.</p><table><tr><th>#</th><th>Start</th><th>Match</th><th>Stage</th><th>Status</th></tr>' + rows + '</table><p class="muted">Matches run from 07:00 to about 04:00 the next morning, under floodlights after sunset.</p></div>';
  }

  // ---- Tournament schedule: knockout bracket (SVG) ----
  function viewBracket() {
    var M = S.matches, W = 1000, H = 560;
    function ph(rule, i) { var p = String(rule || '').split(' v '); return p[i] || 'TBC'; }
    function ko(id) {
      var m = M[id]; if (!m) return { a: 'TBC', b: 'TBC', wa: false, wb: false, m: {} };
      var r = resolved(m), win = winnerOf(id);
      return { m: m, a: r ? tshort(r.a) : ph(m.rule, 0), b: r ? tshort(r.b) : ph(m.rule, 1), wa: !!(r && win && win === r.a), wb: !!(r && win && win === r.b), ra: !!r };
    }
    var q1 = ko('M16'), q2 = ko('M17'), q3 = ko('M18'), q4 = ko('M19'), s1 = ko('M20'), s2 = ko('M21'), tp = ko('M22'), fn = ko('M23');
    var svg = '', PW = 145, PH = 28;
    function pill(x, y, text, o) {
      o = o || {}; var left = o.side !== 'R', w = o.w || PW;
      var capX = left ? x : x + w - 14;
      return '<g><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + PH + '" rx="14" fill="' + (o.win ? '#F58220' : '#1d3f7a') + '" stroke="' + (o.win ? '#ffd29a' : '#4f78b8') + '" stroke-width="1.5"/>' +
        '<rect x="' + capX + '" y="' + y + '" width="14" height="' + PH + '" rx="7" fill="' + (o.win ? '#fff3e0' : '#2eb872') + '"/>' +
        '<text x="' + (x + w / 2 + (left ? 6 : -6)) + '" y="' + (y + 18.5) + '" text-anchor="middle" font-size="12.5" font-weight="700" fill="' + (o.win ? '#0B1F3F' : '#fff') + '" style="font-family:Poppins,Segoe UI,sans-serif">' + esc(text) + '</text></g>';
    }
    function line(x1, y1, x2, y2) { return '<path d="M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2 + '" stroke="#86a3d6" stroke-width="1.6" fill="none"/>'; }
    function elbow(xa, ya, xb, yb, xm) { return '<path d="M' + xa + ' ' + ya + ' H' + xm + ' V' + yb + ' H' + xb + '" stroke="#86a3d6" stroke-width="1.6" fill="none"/>'; }
    function lab(x, y, t, anchor) { return '<text x="' + x + '" y="' + y + '" font-size="10.5" fill="#9fb6dd" text-anchor="' + (anchor || 'start') + '" style="font-family:Poppins,Segoe UI,sans-serif">' + esc(t) + '</text>'; }
    var yA = 100, yB = 150, yC = 270, yD = 320, c = PH / 2;
    var m1 = (yA + yB) / 2 + c, m2 = (yC + yD) / 2 + c, fy = (m1 + m2) / 2;
    // left: QF1, QF2 -> SF1
    var xL0 = 15, xL1 = 200, xLF = 370, xR0 = 840, xR1 = 655, xRF = 505, FW = 125;
    svg += lab(xL0, yA - 8, 'M16 · Quarter-final 1 · ' + startAt(q1.m)) + pill(xL0, yA, q1.a, { win: q1.wa }) + pill(xL0, yB, q1.b, { win: q1.wb }) + elbow(xL0 + PW, yA + c, xL1, m1, xL0 + PW + 20) + line(xL0 + PW, yB + c, xL0 + PW + 20, yB + c) + elbow(xL0 + PW, yB + c, xL1, m1, xL0 + PW + 20);
    svg += lab(xL0, yC - 8, 'M17 · Quarter-final 2 · ' + startAt(q2.m)) + pill(xL0, yC, q2.a, { win: q2.wa }) + pill(xL0, yD, q2.b, { win: q2.wb }) + elbow(xL0 + PW, yC + c, xL1, m2, xL0 + PW + 20) + elbow(xL0 + PW, yD + c, xL1, m2, xL0 + PW + 20);
    // SF1 slots (QF winners) and finalist
    var sf1a = winnerOf('M16') ? tshort(winnerOf('M16')) : 'Winner QF1', sf1b = winnerOf('M17') ? tshort(winnerOf('M17')) : 'Winner QF2';
    svg += pill(xL1, m1 - c, sf1a, { win: s1.wa }) + pill(xL1, m2 - c, sf1b, { win: s1.wb }) + elbow(xL1 + PW, m1, xLF, fy, xL1 + PW + 12) + elbow(xL1 + PW, m2, xLF, fy, xL1 + PW + 12);
    svg += lab(xL1, m1 - c - 8, 'M20 · Semi-final 1 · ' + startAt(s1.m));
    var fa = winnerOf('M20') ? tshort(winnerOf('M20')) : 'Winner SF1', fb = winnerOf('M21') ? tshort(winnerOf('M21')) : 'Winner SF2';
    var champ = winnerOf('M23');
    svg += pill(xLF, fy - c, fa, { w: FW, win: fn.wa }) + pill(xRF, fy - c, fb, { w: FW, side: 'R', win: fn.wb });
    // right: QF3, QF4 -> SF2 (mirrored)
    svg += lab(xR0 + PW, yA - 8, 'M18 · Quarter-final 3 · ' + startAt(q3.m), 'end') + pill(xR0, yA, q3.a, { side: 'R', win: q3.wa }) + pill(xR0, yB, q3.b, { side: 'R', win: q3.wb }) + elbow(xR0, yA + c, xR1 + PW, m1, xR0 - 20) + elbow(xR0, yB + c, xR1 + PW, m1, xR0 - 20);
    svg += lab(xR0 + PW, yC - 8, 'M19 · Quarter-final 4 · ' + startAt(q4.m), 'end') + pill(xR0, yC, q4.a, { side: 'R', win: q4.wa }) + pill(xR0, yD, q4.b, { side: 'R', win: q4.wb }) + elbow(xR0, yC + c, xR1 + PW, m2, xR0 - 20) + elbow(xR0, yD + c, xR1 + PW, m2, xR0 - 20);
    var sf2a = winnerOf('M18') ? tshort(winnerOf('M18')) : 'Winner QF3', sf2b = winnerOf('M19') ? tshort(winnerOf('M19')) : 'Winner QF4';
    svg += pill(xR1, m1 - c, sf2a, { side: 'R', win: s2.wa }) + pill(xR1, m2 - c, sf2b, { side: 'R', win: s2.wb }) + elbow(xR1, m1, xRF + FW, fy, xR1 - 12) + elbow(xR1, m2, xRF + FW, fy, xR1 - 12);
    svg += lab(xR1 + PW, m1 - c - 8, 'M21 · Semi-final 2 · ' + startAt(s2.m), 'end');
    // trophy
    svg += '<g transform="translate(500 122)"><path d="M-34 -52 H34 V-20 C34 6 18 20 0 22 C-18 20 -34 6 -34 -20 Z" fill="#F5B400" stroke="#9A6A00" stroke-width="2"/><path d="M-34 -44 C-58 -44 -58 -8 -30 -2 M34 -44 C58 -44 58 -8 30 -2" fill="none" stroke="#F5B400" stroke-width="6"/><rect x="-6" y="22" width="12" height="18" fill="#F5B400"/><rect x="-26" y="40" width="52" height="10" rx="3" fill="#9A6A00"/><path d="M-12 -40 v22 M0 -40 v28" stroke="#fff6d6" stroke-width="3" opacity=".6"/></g>';
    svg += lab(500, fy + c + 22, 'M23 · FINAL · ' + startAt(fn.m), 'middle');
    // champion box
    svg += '<rect x="420" y="' + (fy + 48) + '" width="160" height="44" rx="22" fill="#F5B400" stroke="#ffe08a" stroke-width="2"/><text x="500" y="' + (fy + 66) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#5a3b00" style="font-family:Poppins,Segoe UI,sans-serif">' + (champ ? 'CHAMPION' : '') + '</text><text x="500" y="' + (fy + (champ ? 84 : 76)) + '" text-anchor="middle" font-size="' + (champ ? 16 : 20) + '" font-weight="800" fill="#0B1F3F" font-style="' + (champ ? 'normal' : 'italic') + '" style="font-family:Poppins,Segoe UI,sans-serif">' + esc(champ ? tname(champ) : 'CHAMPION') + '</text>';
    // third place
    svg += lab(500, fy + 118, 'M22 · Third place · ' + startAt(tp.m), 'middle') + pill(350, fy + 124, tp.a, { w: 140, win: tp.wa }) + pill(510, fy + 124, tp.b, { w: 140, side: 'R', win: tp.wb });
    // college boxes
    var pts = {}; table().forEach(function (r) { pts[r.id] = r; });
    var cols = {}; Object.keys(S.teams).sort().forEach(function (id) { var c2 = T(id).college || 'No college'; (cols[c2] = cols[c2] || []).push(id); });
    var names = Object.keys(cols), bw = 176, gap = 12, x0 = (W - (names.length * bw + (names.length - 1) * gap)) / 2, by = 430;
    names.forEach(function (n, i) {
      var x = x0 + i * (bw + gap);
      svg += '<rect x="' + x + '" y="' + by + '" width="' + bw + '" height="' + (30 + cols[n].length * 22) + '" rx="8" fill="#13305e" stroke="#2d5aa3"/><path d="M' + x + ' ' + (by + 8) + ' a8 8 0 0 1 8 -8 h' + (bw - 16) + ' a8 8 0 0 1 8 8 v16 h-' + bw + ' z" fill="#F5B400"/><text x="' + (x + bw / 2) + '" y="' + (by + 17) + '" text-anchor="middle" font-size="12.5" font-weight="800" fill="#0B1F3F" style="font-family:Poppins,Segoe UI,sans-serif">' + esc(n) + '</text>';
      cols[n].forEach(function (id, k) { var r = pts[id]; svg += '<text x="' + (x + 12) + '" y="' + (by + 42 + k * 22) + '" font-size="12" fill="#fff" style="font-family:Poppins,Segoe UI,sans-serif">' + esc(tshort(id)) + '</text><text x="' + (x + bw - 12) + '" y="' + (by + 42 + k * 22) + '" font-size="11.5" text-anchor="end" fill="#9fb6dd" style="font-family:Poppins,Segoe UI,sans-serif">' + (r ? r.pts + ' pts' : '') + '</text>'; });
    });
    // ---- league stage: 3 rounds x 5 matches ----
    var LH = 100 + 5 * 98 + 16, ls = '';
    var d0 = S.draw;
    for (var rd = 0; rd < 3; rd++) {
      var cx = 18 + rd * 328;
      ls += '<rect x="' + cx + '" y="62" width="310" height="' + (LH - 70) + '" rx="12" fill="#13305e" fill-opacity=".55" stroke="#2d5aa3"/><path d="M' + cx + ' 74 a12 12 0 0 1 12 -12 h286 a12 12 0 0 1 12 12 v18 h-310 z" fill="#F5B400"/><text x="' + (cx + 155) + '" y="82" text-anchor="middle" font-size="13.5" font-weight="800" fill="#0B1F3F" style="font-family:Poppins,Segoe UI,sans-serif">ROUND ' + (rd + 1) + (rd === 0 ? ' · same-college teams do not meet' : '') + '</text>';
      for (var k = 0; k < 5; k++) {
        var no = rd * 5 + k + 1, id = 'M' + (no < 10 ? '0' : '') + no, m = M[id] || {}, pr = LEAGUE[no - 1] || [0, 0];
        var ta = m.teamA || (d0 ? slotTeam(d0, pr[0]) : null), tb = m.teamB || (d0 ? slotTeam(d0, pr[1]) : null);
        var win = m.status === 'done' && m.result && m.result.winner, y0 = 100 + k * 98;
        ls += lab(cx + 14, y0 + 4, id + ' · ' + startAt(m) + (m.status === 'live' ? ' · LIVE' : ''));
        ls += pill(cx + 14, y0 + 10, ta ? tshort(ta) : 'Place ' + pr[0], { w: 282, win: !!(win && win === ta) }) + pill(cx + 14, y0 + 44, tb ? tshort(tb) : 'Place ' + pr[1], { w: 282, win: !!(win && win === tb) });
        ls += '<text x="' + (cx + 155) + '" y="' + (y0 + 40) + '" text-anchor="middle" font-size="9" font-weight="700" fill="#9fb6dd" style="font-family:Poppins,Segoe UI,sans-serif">v</text>';
        if (m.status === 'done') ls += lab(cx + 14, y0 + 86, resText(m.result), 'start');
      }
    }
    var leagueSvg = '<svg viewBox="0 0 1000 ' + LH + '" style="width:100%;display:block" role="img" aria-label="League stage schedule"><rect width="1000" height="' + LH + '" fill="#0B1F3F"/><rect width="1000" height="' + LH + '" fill="url(#bgp)"/>' +
      '<text x="500" y="40" text-anchor="middle" font-size="34" fill="#fff" style="font-family:Oswald,Impact,sans-serif;letter-spacing:1px">CCPL <tspan fill="#F5B400" font-weight="700">LEAGUE STAGE</tspan></text>' + ls + '</svg>';
    var h = '<h2>Tournament schedule · all 23 matches</h2><div class="card" style="padding:0;overflow:hidden;background:#0B1F3F"><svg width="0" height="0" style="position:absolute"><defs><pattern id="bgp" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M0 0 L60 0 M0 0 L0 60" stroke="#ffffff" stroke-opacity=".035"/></pattern></defs></svg>' + leagueSvg + '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;display:block" role="img" aria-label="Knockout bracket">' +
      '<defs><pattern id="bgp" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M0 0 L60 0 M0 0 L0 60" stroke="#ffffff" stroke-opacity=".035"/></pattern></defs><rect width="' + W + '" height="' + H + '" fill="#0B1F3F"/><rect width="' + W + '" height="' + H + '" fill="url(#bgp)"/>' +
      '<text x="500" y="44" text-anchor="middle" font-size="34" fill="#fff" style="font-family:Oswald,Impact,sans-serif;letter-spacing:1px">CCPL <tspan fill="#F5B400" font-weight="700">KNOCKOUTS</tspan></text>' + svg + '</svg></div>' +
      '<p class="muted">' + (leagueDone() ? 'The top 8 teams from the league table play the quarter-finals (1st v 8th, 4th v 5th, 2nd v 7th, 3rd v 6th).' : 'League names fill in as the draw is made. Quarter-final teams appear when all 15 league matches are finished: the top 8 reach the quarter-finals. Orange pill = match winner.') + '</p>';
    return h;
  }
  function viewDraw() {
    var d = S.draw, ids = Object.keys(S.teams).sort(), errs = E.drawValidate(S.teams), host = canDraw();
    var h = '<h2>Team draw</h2><p class="muted">Each captain picks a chit from their own phone. The number is the team\'s place in the fixtures. Two teams from the same University College cannot meet in round 1.</p>';
    if (!d) {
      h += '<div class="card"><h3>Before the draw</h3>' + (errs.length ? '<p><b>Fix these first (Admin):</b></p>' + errs.map(function (x) { return '<div class="leader">' + esc(x) + '</div>'; }).join('') : '<p>All 10 teams are ready: 5 colleges with 2 teams each.</p>');
      if (!host) h += '<p class="muted">The organiser starts the draw. Captains: come back to this page when it starts.</p>';
      else h += '<p style="margin-top:12px"><button class="org" data-act="drawStart"' + (errs.length ? ' disabled' : '') + '>Start the draw</button></p>';
      return h + '</div>' + leagueFixturesHtml(null);
    }
    seeTurn(d);
    var undrawn = ids.filter(function (t) { return !d.slots[t]; }), done = undrawn.length === 0;
    if (d.last && d.last.type !== 'undo') h += '<div class="award"><small>LATEST</small><div class="nm">' + esc(evText(d.last)) + '</div></div><div style="height:12px"></div>';
    // captain card
    if (S.mode === 'fb' && !d.applied) {
      if (!UI.captain) {
        h += '<div class="card"><h3>I am a captain</h3><label>My team</label><select id="capTeam"><option value="">Select</option>' + ids.map(function (t) { return '<option value="' + t + '">' + esc(tname(t) + (S.teams[t].college ? ' (' + S.teams[t].college + ')' : '')) + '</option>'; }).join('') + '</select><label>My code (from the organiser)</label><input id="capCode" inputmode="numeric" maxlength="4" placeholder="4 digits"><p style="margin-top:12px"><button data-act="capJoin">Join the draw</button></p></div>';
      } else {
        var mine = d.slots[UI.captain.team];
        h += '<div class="card"><b>Captain of ' + esc(tname(UI.captain.team)) + '</b> <a href="#draw" data-act="capLeave">(not you?)</a>' + (mine ? '<p>You drew number <b>' + mine + '</b>.</p>' : '') + '</div>';
      }
    }
    // current turn
    if (d.turn && !done && !d.applied) {
      var t = d.turn.team, mineTurn = capTurn(d), hostPick = host && (S.mode !== 'fb' || turnLeft() === 0);
      h += '<div class="card" style="border:2px solid var(--orange)"><h3>' + (UI.captain && UI.captain.team === t ? 'YOUR TURN' : 'Now drawing') + ': ' + esc(tname(t)) + '</h3><p class="muted">' + esc(T(t).college || '') + ' · ' + undrawn.length + ' captain(s) left</p>';
      h += '<div class="big" id="turnClock" style="text-align:center;margin:10px 0">' + (turnLeft() || 'Time is up') + '</div>';
      if (mineTurn) h += '<p style="text-align:center"><b>Tap a chit to pick it. You have at least ' + DRAW_SECS + ' seconds.</b></p>';
      else if (UI.captain && UI.captain.team === t && UI.sent === d.turn.seq) h += '<p style="text-align:center"><b>Chit sent. Waiting for the result…</b></p>';
      else h += '<p style="text-align:center" class="muted">Waiting for the captain to choose.</p>';
      if (host) h += '<p style="text-align:center"><button class="alt" id="autoBtn" data-act="auto" style="display:' + (turnLeft() === 0 ? '' : 'none') + '">Time is up: pick a chit for the captain</button></p>';
      h += chitsHtml(d, mineTurn || (host && S.mode !== 'fb')) + '</div>';
      if (!drawTimer) drawTimer = setInterval(tickTurn, 250);
    } else if (!done && !d.applied) h += '<div class="card"><b>Draw paused.</b></div>';
    h += '<div class="card"><h3>Round 1 matches</h3>';
    for (var n = 1; n <= 9; n += 2) {
      var a = slotTeam(d, n), b = slotTeam(d, n + 1);
      h += '<div class="leader"><span><b>' + (a ? esc(tname(a)) : 'Place ' + n + ' (waiting)') + '</b><span class="muted">' + (a ? esc(T(a).college) + ' · ' : '') + 'number ' + n + '</span></span><span class="muted">v</span><span style="text-align:right"><b>' + (b ? esc(tname(b)) : 'Place ' + (n + 1) + ' (waiting)') + '</b><span class="muted">' + (b ? esc(T(b).college) + ' · ' : '') + 'number ' + (n + 1) + '</span></span></div>';
    }
    h += '</div>' + leagueFixturesHtml(d);
    if (d.order && !done) h += '<div class="card"><h3>Order of captains</h3><p class="muted">' + d.order.map(function (t, i) { return (d.slots[t] ? '✓ ' : (d.turn && d.turn.team === t ? '▶ ' : '')) + (i + 1) + '. ' + esc(tname(t)); }).join(' · ') + '</p></div>';
    if (done) {
      if (d.applied) h += '<div class="card"><b>Draw locked.</b> All 15 league fixtures use this draw. See <a href="#matches">Matches</a>.</div>';
      else if (host) h += '<div class="card"><b>All captains have drawn.</b><p class="muted">Lock the draw to update the 15 league fixtures (3 rounds of 5 matches). This only works before any match has started.</p><button class="org" data-act="drawApply">Lock draw and create fixtures</button></div>';
      else h += '<div class="card"><b>All captains have drawn.</b> <span class="muted">The organiser will lock the fixtures.</span></div>';
    }
    if (host && !d.applied) {
      if (S.mode === 'fb' && S.codes) h += '<div class="card"><h3>Captain codes (send each captain only their own)</h3><textarea readonly rows="6">' + esc(ids.map(function (t) { return tname(t) + (S.teams[t].college ? ' (' + S.teams[t].college + ')' : '') + ': ' + (S.codes[t] || '----'); }).join('\n')) + '</textarea><p class="muted">Captains open the site, go to Team draw, choose their team and type their code.</p></div>';
      h += '<div class="row"><button class="alt" data-act="drawUndo"' + (d.stack.length ? '' : ' disabled') + '>' + (UI.undoArm ? 'Tap again to undo' : 'Undo last pick') + '</button><button class="alt" data-act="drawReset">' + (UI.resetArm ? 'Tap again to reset draw' : 'Reset the whole draw') + '</button></div>';
    }
    var lg = d.log.filter(function (x) { return x.type !== 'undo'; }).slice().reverse();
    if (lg.length) h += '<div class="card" style="margin-top:14px"><h3>Draw history</h3>' + lg.map(function (x) { return '<div class="leader">' + esc(evText(x)) + '</div>'; }).join('') + '</div>';
    return h;
  }
  function newDraw(keepCodes) {
    var rnd = rndFn(), nd = E.drawNew(rnd), ids = Object.keys(S.teams).sort();
    nd.order = E.shuffle(ids, rnd); nd.turn = { team: nd.order[0], seq: 1 };
    if (S.mode === 'fb' && db && !(keepCodes && S.codes)) {
      var codes = { id: 'codes' }; ids.forEach(function (t) { codes[t] = String(1000 + Math.floor(rnd() * 9000)); });
      S.codes = codes; db.doc('ccpl/codes').set(codes).catch(function () { toast('Could not save captain codes', true); });
    }
    return nd;
  }
  function hostApply(team, pos) {
    var d = S.draw; if (!d || !d.turn || d.turn.team !== team) return;
    var res = E.drawPick(d, team, pos, S.teams, rndFn()); if (res.event.type === 'error') return;
    var nd = res.draw, seq = d.turn.seq + 1;
    if (res.event.type === 'conflict') nd.turn = { team: team, seq: seq };
    else { var nt = nextTeam(nd); nd.turn = nt ? { team: nt, seq: seq } : null; }
    UI.sent = null; save('draw', nd); toast(evText(res.event), res.event.type === 'conflict');
  }
  function rndFn() { try { var a = new Uint32Array(1); return function () { crypto.getRandomValues(a); return a[0] / 4294967296; }; } catch (e) { return Math.random; } }


  /* ---------- player statistics ---------- */
  function playerLog() {
    var P = {};
    function get(id) { return P[id] || (P[id] = { id: id, bat: [], bowl: [], field: { c: 0, st: 0, ro: 0 }, moms: 0 }); }
    matchList().forEach(function (m) {
      if (!m.balls || !m.balls.length) return;
      if (m.mom) get(m.mom).moms++;
      [1, 2].forEach(function (inn) {
        var s = E.summarize(m.balls, inn, E.cfgOf(m).bpo); if (!s.balls.length) return;
        s.order.forEach(function (id) { var b = s.batters[id]; if (b.balls || b.out) get(id).bat.push({ m: m, b: b }); });
        s.border.forEach(function (id) { get(id).bowl.push({ m: m, b: s.bowlers[id] }); });
        Object.keys(s.fielders).forEach(function (id) { var f = s.fielders[id], p = get(id).field; p.c += f.catches; p.st += f.stumpings; p.ro += f.runouts; });
      });
    });
    Object.keys(P).forEach(function (id) {
      var p = P[id], bi = p.bat, runs = 0, balls = 0, outs = 0, f4 = 0, f6 = 0, hs = -1, hsNo = false, fifties = 0, ducks = 0;
      bi.forEach(function (x) { runs += x.b.runs; balls += x.b.balls; f4 += x.b.fours; f6 += x.b.sixes; if (x.b.out) { outs++; if (x.b.runs === 0) ducks++; } if (x.b.runs > hs) { hs = x.b.runs; hsNo = !x.b.out; } if (x.b.runs >= 30) fifties++; });
      p.B = { inns: bi.length, runs: runs, balls: balls, outs: outs, f4: f4, f6: f6, hs: hs < 0 ? 0 : hs, hsNo: hsNo, avg: outs ? runs / outs : null, sr: balls ? runs * 100 / balls : 0, thirties: fifties, ducks: ducks };
      var bw = p.bowl, bb = 0, br = 0, wk = 0, dots = 0, best = null, bo = 0;
      bw.forEach(function (x) { bb += x.b.balls; bo += x.b.balls / E.cfgOf(x.m).bpo; br += x.b.runs; wk += x.b.wkts; dots += x.b.dots; if (!best || x.b.wkts > best.w || (x.b.wkts === best.w && x.b.runs < best.r)) best = { w: x.b.wkts, r: x.b.runs }; });
      p.W = { inns: bw.length, balls: bb, runs: br, wkts: wk, dots: dots, econ: bo ? br / bo : 0, ovs: bo, avg: wk ? br / wk : null, best: best };
      p.mvp = runs + 25 * wk + 10 * (p.field.c + p.field.st + p.field.ro) + 2 * f4 + 4 * f6;
      var ms = {}; bi.concat(bw).forEach(function (x) { ms[x.m.id] = 1; }); p.matches = Object.keys(ms).length;
    });
    return P;
  }
  function statBox(label, value, sub) { return '<div class="card" style="margin:0;text-align:center"><div class="big" style="font-size:32px">' + esc(value) + '</div><div class="muted">' + esc(label) + '</div>' + (sub ? '<div class="muted" style="font-size:12px">' + esc(sub) + '</div>' : '') + '</div>'; }
  function playersRows() {
    var L = playerLog(), all = allPlayers(), q = (UI.pq || '').toLowerCase();
    var rows = Object.keys(all).map(function (id) { var p = all[id], l = L[id] || { B: { runs: 0, balls: 0, sr: 0, inns: 0 }, W: { wkts: 0, econ: 0, balls: 0 }, matches: 0, mvp: 0, moms: 0, field: { c: 0, st: 0, ro: 0 } }; return { p: p, l: l }; })
      .filter(function (r) { return (!q || r.p.name.toLowerCase().indexOf(q) >= 0) && (!UI.pteam || r.p.team === UI.pteam); });
    var key = { runs: function (r) { return r.l.B.runs; }, wkts: function (r) { return r.l.W.wkts; }, mvp: function (r) { return r.l.mvp; }, sr: function (r) { return r.l.B.balls >= 6 ? r.l.B.sr : -1; }, econ: function (r) { return r.l.W.balls >= 6 ? -r.l.W.econ : -999; }, name: function (r) { return 0; } }[UI.psort] || function (r) { return r.l.B.runs; };
    rows.sort(function (a, b) { return UI.psort === 'name' ? (a.p.name < b.p.name ? -1 : 1) : (key(b) - key(a)) || (a.p.name < b.p.name ? -1 : 1); });
    if (!rows.length) return '<p class="muted">No players found.</p>';
    return '<div class="scroll"><table><tr><th>Player</th><th>Team</th><th>Role</th><th class="n">M</th><th class="n">Runs</th><th class="n">SR</th><th class="n">Wkts</th><th class="n">Econ</th><th class="n">MVP</th></tr>' + rows.map(function (r) {
      var l = r.l;
      return '<tr><td><a href="#players" data-act="player" data-id="' + esc(r.p.id) + '" style="display:flex;gap:8px;align-items:center;text-decoration:none;color:inherit">' + avatar(r.p, 32) + '<b>' + esc(r.p.name) + '</b></a></td><td>' + esc(tname(r.p.team)) + '</td><td>' + esc(r.p.role || 'Batter') + '</td><td class="n">' + l.matches + '</td><td class="n">' + l.B.runs + '</td><td class="n">' + (l.B.balls ? l.B.sr.toFixed(0) : '–') + '</td><td class="n">' + l.W.wkts + '</td><td class="n">' + (l.W.balls ? l.W.econ.toFixed(1) : '–') + '</td><td class="n"><b>' + l.mvp + '</b></td></tr>';
    }).join('') + '</table></div>';
  }
  function viewPlayers() {
    if (UI.player) return playerProfile(UI.player);
    var teams = Object.keys(S.teams).sort();
    return '<h2>Player statistics</h2><div class="card"><div class="row"><div><label>Search a player</label><input id="plSearch" data-pl="pq" value="' + esc(UI.pq) + '" placeholder="Type a name"></div><div><label>Team</label><select data-pl="pteam"><option value="">All teams</option>' + teams.map(function (t) { return '<option value="' + t + '"' + (UI.pteam === t ? ' selected' : '') + '>' + esc(tname(t)) + '</option>'; }).join('') + '</select></div><div><label>Sort by</label><select data-pl="psort">' + [['runs', 'Most runs'], ['wkts', 'Most wickets'], ['mvp', 'MVP points'], ['sr', 'Strike rate'], ['econ', 'Economy'], ['name', 'Name']].map(function (o) { return '<option value="' + o[0] + '"' + (UI.psort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div></div></div><div class="card" id="plRows">' + playersRows() + '</div><p class="muted">Tap a player to see their full record. SR = strike rate, Econ = runs per over, MVP = runs + 25 per wicket + 10 per catch, stumping or run-out + 2 per four + 4 per six.</p>';
  }
  function playerProfile(id) {
    var all = allPlayers(), p = all[id]; if (!p) { UI.player = null; return viewPlayers(); }
    var l = playerLog()[id] || { B: { inns: 0, runs: 0, balls: 0, outs: 0, f4: 0, f6: 0, hs: 0, hsNo: false, avg: null, sr: 0, thirties: 0, ducks: 0 }, W: { inns: 0, balls: 0, runs: 0, wkts: 0, dots: 0, econ: 0, avg: null, best: null }, field: { c: 0, st: 0, ro: 0 }, moms: 0, mvp: 0, matches: 0, bat: [], bowl: [] };
    var B = l.B, W = l.W;
    var h = '<p><a href="#players" data-act="player" data-id="">← All players</a></p><div class="card" style="display:flex;gap:16px;align-items:center">' + avatar(p, 96) + '<div><h2 style="margin:0">' + esc(p.name) + '</h2><p class="muted">' + esc(tname(p.team)) + (T(p.team).college ? ' · ' + esc(T(p.team).college) : '') + '</p><p>' + esc([p.role || 'Batter', p.course, p.batch].filter(Boolean).join(' · ')) + '</p></div></div>';
    h += '<h3>Overall</h3><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:14px">' + statBox('Matches', l.matches) + statBox('MVP points', l.mvp) + statBox('Man of the Match', l.moms) + statBox('Catches', l.field.c) + statBox('Stumpings', l.field.st) + statBox('Run-outs', l.field.ro) + '</div>';
    h += '<h3>Batting</h3><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:14px">' + statBox('Innings', B.inns) + statBox('Runs', B.runs) + statBox('Highest score', B.inns ? B.hs + (B.hsNo ? '*' : '') : '–') + statBox('Average', B.avg == null ? '–' : B.avg.toFixed(1), B.inns && B.avg == null ? 'not out every time' : '') + statBox('Strike rate', B.balls ? B.sr.toFixed(1) : '–') + statBox('Fours', B.f4) + statBox('Sixes', B.f6) + statBox('30 plus', B.thirties) + '</div>';
    h += '<h3>Bowling</h3><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr));margin-bottom:14px">' + statBox('Innings', W.inns) + statBox('Overs', (Math.round(W.ovs * 10) / 10).toString()) + statBox('Wickets', W.wkts) + statBox('Best', W.best ? W.best.w + '/' + W.best.r : '–') + statBox('Economy', W.balls ? W.econ.toFixed(2) : '–') + statBox('Average', W.avg == null ? '–' : W.avg.toFixed(1)) + statBox('Dot balls', W.dots) + '</div>';
    if (l.bat.length) h += '<div class="card"><h3>Match by match: batting</h3><div class="scroll"><table><tr><th>Match</th><th class="n">R</th><th class="n">B</th><th class="n">4s</th><th class="n">6s</th><th>Out</th></tr>' + l.bat.map(function (x) { var o = x.b.out; return '<tr><td>' + esc(x.m.id + ' · ' + matchTitle(x.m)) + '</td><td class="n"><b>' + x.b.runs + '</b></td><td class="n">' + x.b.balls + '</td><td class="n">' + x.b.fours + '</td><td class="n">' + x.b.sixes + '</td><td>' + (o ? esc(o.kind === 'runout' ? 'run out' : o.kind) : 'not out') + '</td></tr>'; }).join('') + '</table></div></div>';
    if (l.bowl.length) h += '<div class="card"><h3>Match by match: bowling</h3><div class="scroll"><table><tr><th>Match</th><th class="n">O</th><th class="n">R</th><th class="n">W</th><th class="n">Econ</th></tr>' + l.bowl.map(function (x) { return '<tr><td>' + esc(x.m.id + ' · ' + matchTitle(x.m)) + '</td><td class="n">' + E.fmtOvers(x.b.balls, E.cfgOf(x.m).bpo) + '</td><td class="n">' + x.b.runs + '</td><td class="n"><b>' + x.b.wkts + '</b></td><td class="n">' + (x.b.balls ? (x.b.runs * E.cfgOf(x.m).bpo / x.b.balls).toFixed(1) : '–') + '</td></tr>'; }).join('') + '</table></div></div>';
    if (!l.bat.length && !l.bowl.length) h += '<div class="card muted">No matches played yet.</div>';
    return h;
  }

  /* ---------- scorer ---------- */
  function viewScoring() {
    if (gated()) return '<h2>Scorer console</h2>' + loginCard();
    var h = '<h2>Scorer console</h2>' + (S.mode === 'fb' ? '<p class="muted">Signed in as ' + esc(S.user.email) + ' · <a href="#scoring" data-act="logout">Sign out</a></p>' : '');
    if (S.mode === 'local') h += '<div class="card"><b>Practice mode.</b><p class="muted">Shared storage is not connected, so scores stay on this device only. Open the app from claude.ai while signed in to score for everyone.</p></div>';
    var m = UI.scoreMatch && S.matches[UI.scoreMatch];
    if (!m) {
      h += '<div class="card"><label>Choose a match</label><select id="pickMatch"><option value="">Select</option>' + matchList().filter(function (x) { return x.status !== 'done' || true; }).map(function (x) { var r = resolved(x); return '<option value="' + esc(x.id) + '">' + esc(x.id + ' · ' + x.slot + ' · ' + (r ? tname(r.a) + ' v ' + tname(r.b) : x.rule || 'TBC') + (x.status !== 'upcoming' ? ' [' + x.status + ']' : '')) + '</option>'; }).join('') + '</select><p style="margin-top:12px"><button data-act="pick">Open match</button></p></div>';
      return h;
    }
    h += '<p><a href="#scoring" data-act="closeScore">← Choose another match</a></p>';
    if (m.status === 'upcoming') return h + setupForm(m);
    if (m.status === 'done') return h + scorecard(m) + '<div class="card"><button class="alt" data-act="reset">' + (UI.resetArm ? 'Tap again to reset this match' : 'Reopen / reset match') + '</button></div>';
    return h + scoringPad(m);
  }
  function setupForm(m0) {
    var r = resolved(m0), m = m0;
    if (!r) return '<div class="card"><b>Teams not decided yet.</b><p class="muted">' + esc(m.rule || '') + '. This match opens after the matches before it are finished.</p></div>';
    var h = '<div class="card"><h3>' + esc(m.id) + ' · ' + esc(tname(r.a)) + ' v ' + esc(tname(r.b)) + '</h3><label>Toss won by</label><select id="tossW"><option value="' + r.a + '">' + esc(tname(r.a)) + '</option><option value="' + r.b + '">' + esc(tname(r.b)) + '</option></select><label>Chose to</label><select id="elect"><option value="bat">Bat first</option><option value="bowl">Bowl first</option></select></div>';
    h += '<div class="card"><h3>Match length</h3><div class="row"><div><label>Overs per innings</label><select id="cfgOv">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (n) { return '<option' + (n === 5 ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div><div><label>Balls per over</label><select id="cfgBpo">' + [4, 5, 6].map(function (n) { return '<option' + (n === 6 ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div></div><p class="muted">Standard CCPL: 5 overs of 6 balls. You can reduce the overs later if rain or time cuts the match short.</p><label class="chk"><input type="checkbox" id="cfgNoRe"> Organisers rule: no extra ball for a wide or no-ball. The ball counts, and the team gets marks instead (wide: team marks 1 to 4 plus any runs the batters ran; no-ball: team marks 1 to 4 plus the batter\'s runs). Leave unticked for normal cricket rules.</label><div class="row" style="margin-top:8px;align-items:center"><span>Marks for a wide</span> <select id="cfgWd" style="width:auto"><option>1</option><option>2</option><option>3</option><option>4</option></select><span>Marks for a no-ball</span> <select id="cfgNb" style="width:auto"><option>1</option><option>2</option><option>3</option><option>4</option></select></div><p class="muted">The scorer can still change the marks on any single ball.</p></div>';
    [r.a, r.b].forEach(function (tid) {
      var ps = T(tid).players || [];
      h += '<div class="card"><h3>Playing XI · ' + esc(tname(tid)) + '</h3>' + (ps.length ? ps.map(function (p, i) { return '<label class="chk"><input type="checkbox" class="xi" data-team="' + tid + '" value="' + esc(p.id) + '"' + (i < 11 ? ' checked' : '') + '> ' + esc(p.name) + ' <span class="muted">' + esc(p.role || 'Batter') + ' · ' + esc(p.course) + ' ' + esc(p.batch) + '</span></label>'; }).join('') : '<p class="muted">No players yet. Add the squad in Admin first.</p>') + '</div>';
    });
    return h + '<p><button class="org" data-act="start">Start match</button></p>';
  }
  function defaults(m, st) {
    var bat = st.inn === 1 ? m.bat1 : (m.bat1 === m.teamA ? m.teamB : m.teamA), bowl = bat === m.teamA ? m.teamB : m.teamA;
    var cur = st.inn === 1 ? st.s1 : st.s2, pos = E.nextPositions(cur);
    var d = { bat: bat, bowl: bowl, cur: cur, pos: pos, s: pos.s, n: pos.n, bw: cur.balls.length && !pos.newOver ? pos.lastBowler : null };
    return d;
  }
  function scoringPad(m) {
    var st = mstate(m), d = defaults(m, st), sel = UI.sel || {}, cur = d.cur;
    var s = sel.s !== undefined ? sel.s : d.s, n = sel.n !== undefined ? sel.n : d.n, bw = sel.bw !== undefined ? sel.bw : d.bw;
    var all = allPlayers(), batXI = plist(d.bat, xiOf(m, d.bat)), bowlXI = plist(d.bowl, xiOf(m, d.bowl));
    var h = '<div class="card"><div class="row" style="justify-content:space-between"><b>' + esc(tname(d.bat)) + ' batting · Innings ' + st.inn + '</b><span class="pill live">LIVE</span></div><div class="big">' + esc(scoreStr(cur)) + ' <span class="muted" style="font-size:18px;font-family:system-ui">(' + cur.overs + ' / ' + (st.inn === 1 ? st.cfg.ov1 : st.cfg.ov2) + ' ov)</span></div>';
    h += st.inn === 2 ? '<p><b>Target ' + st.target + ' · need ' + Math.max(0, st.target - st.s2.runs) + ' from ' + (st.cfg.max2 - st.s2.legal) + ' balls</b></p>' : '';
    h += '<p><b>' + esc(rrLine(st, st.inn)) + '</b></p>' + ballsHtml(cur.balls, 14, st.cfg.bpo) + '</div>';
    if (st.done) return h + finishPanel(m, st);
    if (st.inn === 2 && !st.s2.balls.length) h += '<div class="card"><b>Innings 1 complete: ' + esc(scoreStr(st.s1)) + '.</b> Target ' + st.target + '. Choose the openers and bowler to start the chase.</div>';
    var outIds = {}; Object.keys(cur.batters).forEach(function (id) { if (cur.batters[id].out) outIds[id] = 1; });
    var batOpts = batXI.filter(function (p) { return !outIds[p.id]; });
    var prevB = prevOverBowler(cur);
    var bowlOpts = bowlXI.filter(function (p) { return p.id !== prevB; });
    h += '<div class="card"><div class="row"><div><label>Striker</label><select id="selS">' + opt(batOpts.filter(function (p) { return p.id !== n; }), s, 'Select') + '</select></div><div><label>Non-striker</label><select id="selN">' + opt(batOpts.filter(function (p) { return p.id !== s; }), n, 'Select') + '</select></div></div><label>Bowler (a different bowler from the last over)</label><select id="selB">' + opt(bowlOpts, bw, 'Select bowler') + '</select>';
    var ex = UI.ex;
    var nre = !!m.noRebowl, dm = (ex === 'wd' ? m.wdMarks : m.nbMarks) || 1, hint = ex === 'wd' ? (nre ? 'Wide (no extra ball): choose the team marks (1 to 4) below, then tap the runs the batters ran (0 if none). Both go to the team as extras' : 'Wide: tap extra runs run (0 for a plain wide)') : ex === 'nb' ? (nre ? 'No-ball (no extra ball): choose the team marks (1 to 4) below, then tap runs off the bat (they go to the batter)' : 'No-ball: tap runs off the bat') : ex === 'b' ? 'Bye: tap runs' : ex === 'lb' ? 'Leg bye: tap runs' : 'Tap runs scored';
    h += '<p class="muted" style="margin-top:10px">' + hint + '</p>';
    if (nre && (ex === 'nb' || ex === 'wd')) { h += '<div class="row" style="gap:6px;align-items:center;margin-bottom:8px"><b style="font-size:13px">Team marks:</b>'; [1, 2, 3, 4].forEach(function (k) { h += '<button class="alt' + ((UI.nm || dm) === k ? ' on' : '') + '" data-act="nm" data-k="' + k + '" style="min-width:44px;' + ((UI.nm || dm) === k ? 'background:var(--orange);color:#1b1100' : '') + '">' + k + '</button>'; }); h += '</div>'; }
    h += '<div class="pad">';
    [0, 1, 2, 3, 4, 5, 6].forEach(function (r) { h += '<button data-act="run" data-r="' + r + '" class="' + (r === 4 ? 'run4' : r === 6 ? 'run6' : '') + '">' + r + '</button>'; });
    h += '<button class="w" data-act="wicket">OUT</button>';
    [['wd', 'Wide'], ['nb', 'No ball'], ['b', 'Bye'], ['lb', 'Leg bye']].forEach(function (x) { h += '<button data-act="ex" data-x="' + x[0] + '" class="' + (ex === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; });
    h += '</div><div class="row"><button class="alt" data-act="undo"' + (cur.balls.length || st.s2.balls.length ? '' : ' disabled') + '>' + (UI.undoArm ? 'Tap again to undo' : 'Undo last ball') + '</button><button class="alt" data-act="nr">' + (UI.nrArm ? 'Tap again: no result' : 'No result') + '</button></div></div>';
    h += '<div class="card"><h3>Match settings</h3><p class="muted">Balls per over: ' + st.cfg.bpo + '. Use this if rain or time reduces the match.</p><div class="row"><div><label>Overs, innings 1</label><input id="setOv1" type="number" min="1" max="20" value="' + st.cfg.ov1 + '"></div><div><label>Overs, innings 2</label><input id="setOv2" type="number" min="1" max="20" value="' + st.cfg.ov2 + '"></div><div><label>Revised target (optional)</label><input id="setTarget" type="number" min="1" value="' + (m.target || '') + '" placeholder="auto"></div></div><label class="chk" style="margin-top:10px"><input type="checkbox" id="setNoRe"' + (m.noRebowl ? ' checked' : '') + '> Organisers rule: no extra ball for a wide or no-ball. The ball counts, and the team gets marks instead (wide: team marks 1 to 4 plus any runs the batters ran; no-ball: team marks 1 to 4 plus the batter\'s runs).</label><div class="row" style="margin-top:8px;align-items:center"><span>Marks for a wide</span> <select id="setWd" style="width:auto">' + [1, 2, 3, 4].map(function (k) { return '<option' + (k === (m.wdMarks || 1) ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select><span>Marks for a no-ball</span> <select id="setNb" style="width:auto">' + [1, 2, 3, 4].map(function (k) { return '<option' + (k === (m.nbMarks || 1) ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></div><p style="margin-top:10px"><button class="alt" data-act="saveSettings">Save settings</button></p></div>';
    if (cur.balls.length) h += '<div class="card"><h3>Batters</h3><table><tr><th>Batter</th><th class="n">R</th><th class="n">B</th></tr>' + cur.order.filter(function (id) { return !cur.batters[id].out; }).map(function (id) { var b = cur.batters[id]; return '<tr><td>' + esc(pname(id)) + '</td><td class="n">' + b.runs + '</td><td class="n">' + b.balls + '</td></tr>'; }).join('') + '</table></div>';
    if (UI.modal === 'wicket') h += wicketModal(m, st, d, s, n, bowlXI, bw);
    return h;
  }
  function prevOverBowler(cur) {
    if (!cur.legal || cur.legal % (cur.bpo || E.BPO) !== 0) return null;
    for (var i = cur.balls.length - 1; i >= 0; i--) if (E.isLegal(cur.balls[i])) return cur.balls[i].bw;
    return null;
  }
  function wicketModal(m, st, d, s, n, bowlXI, bw) {
    var kinds = UI.ex === 'nb' ? ['runout'] : UI.ex === 'wd' ? ['stumped', 'runout', 'hitwicket'] : ['bowled', 'caught', 'stumped', 'runout', 'hitwicket'];
    var K = { bowled: 'Bowled', caught: 'Caught', stumped: 'Stumped', runout: 'Run out', hitwicket: 'Hit wicket' };
    return '<div class="modal"><div><h3>Wicket</h3><label>How out</label><select id="wKind">' + kinds.map(function (k) { return '<option value="' + k + '">' + K[k] + '</option>'; }).join('') + '</select><label>Batter out</label><select id="wOut">' + [s, n].filter(Boolean).map(function (id) { return '<option value="' + esc(id) + '">' + esc(pname(id)) + '</option>'; }).join('') + '</select><label>Fielder (catch, stumping, run-out)</label><select id="wBy">' + opt(bowlXI, null, 'None') + '</select><label>Runs completed before the wicket</label><select id="wRuns">' + [0, 1, 2, 3].map(function (r) { return '<option>' + r + '</option>'; }).join('') + '</select><p class="muted">No LBW in CCPL. Run-outs are not credited to the bowler.</p><div class="row" style="margin-top:12px"><button class="alt" data-act="wcancel">Cancel</button><button class="bad" data-act="wok">Record wicket</button></div></div></div>';
  }
  function finishPanel(m, st) {
    var res = fmtResult(st, m), ps = E.playerStats([m], m.id), arr = Object.keys(ps).map(function (k) { return ps[k]; }).sort(function (a, b) { return b.mvp - a.mvp; });
    var all = plist(m.teamA, xiOf(m, m.teamA)).concat(plist(m.teamB, xiOf(m, m.teamB)));
    return '<div class="card"><h3>Match finished</h3><p><b>' + esc(res) + '</b></p><label>Man of the Match' + (arr[0] ? ' (suggested: ' + esc(pname(arr[0].id)) + ')' : '') + '</label><select id="momSel">' + opt(all, arr[0] && arr[0].id, 'Select') + '</select><p style="margin-top:12px"><button class="org" data-act="finish">Save result and close match</button></p><p><button class="alt" data-act="undo">' + (UI.undoArm ? 'Tap again to undo' : 'Undo last ball') + '</button></p></div>';
  }
  function recordBall(m, extra) {
    var st = mstate(m), d = defaults(m, st);
    var s = $('#selS').value, n = $('#selN').value, bw = $('#selB').value;
    if (!s || !n || !bw) { toast('Select striker, non-striker and bowler first', true); return; }
    var curS = st.inn === 1 ? st.s1 : st.s2;
    if (prevOverBowler(curS) === bw) { toast('The same bowler cannot bowl two overs in a row. Choose another bowler.', true); return; }
    var b = { i: (m.balls || []).length, inn: st.inn, s: s, n: n, bw: bw, bat: 0, ex: UI.ex || null, exr: 0, t: Date.now() };
    var r = extra.r || 0;
    if (m.noRebowl && (b.ex === 'wd' || b.ex === 'nb')) b.nr = 1;
    if (b.nr) b.nm = UI.nm || (b.ex === 'wd' ? m.wdMarks : m.nbMarks) || 1;
    if (!b.ex) b.bat = r; else if (b.ex === 'nb') b.bat = r; else b.exr = r;
    if (b.ex === 'b' || b.ex === 'lb') { if (r < 1) { toast('Enter at least 1 run for a bye or leg bye', true); return; } }
    if (extra.w) { b.w = extra.w; }
    var next = clone(m); next.balls = next.balls || []; next.balls.push(b);
    UI.sel = null; UI.ex = null; UI.nm = 0; UI.modal = null; UI.undoArm = false;
    save('match', next);
  }


  /* ---------- import players from the Google Form sheet ---------- */
  function parseCSV(t) {
    var delim = (t.split('\n')[0].indexOf('\t') >= 0 && t.split('\n')[0].indexOf(',') < 0) ? '\t' : ',';
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < t.length; i++) {
      var c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(function (x) { return x.trim(); })) rows.push(row); row = []; }
      else cur += c;
    }
    row.push(cur); if (row.some(function (x) { return x.trim(); })) rows.push(row);
    return rows;
  }
  function normCourse(v) { v = (v || '').toLowerCase(); if (/quantity|\bqs\b/.test(v)) return 'QS'; if (/building services|\bbst\b/.test(v)) return 'BST'; if (/construction|\bct\b/.test(v)) return 'CT'; return ''; }
  function normRole(v) { v = (v || '').toLowerCase(); if (/keep|\bwk\b/.test(v)) return 'Wicket-keeper'; if (/all/.test(v)) return 'All-rounder'; if (/bowl/.test(v)) return 'Bowler'; return 'Batter'; }
  function normCollege(v) { v = (v || '').toLowerCase(); var f = ''; COLLEGES.forEach(function (c) { if (v.indexOf(c.toLowerCase()) >= 0) f = c; }); return f; }
  function importParse(text) {
    var rows = parseCSV(text);
    if (rows.length < 2) { toast('No data rows found. Paste the whole sheet including the header row.', true); return; }
    var head = rows[0].map(function (x) { return x.toLowerCase(); });
    function col(re, not) { for (var i = 0; i < head.length; i++) if (re.test(head[i]) && !(not && not.test(head[i]))) return i; return -1; }
    var cn = col(/full name|^name|player name|name/, /company|team|college/), cc = col(/college|university/), ck = col(/course|degree|program/), cb = col(/batch|intake|year/, /experience|working|work/), cr = col(/role|batter|bowler|speciality|specialty|playing/);
    if (cn < 0) { toast('Could not find a "Full Name" column', true); return; }
    var seen = {}, out = [];
    rows.slice(1).forEach(function (r) {
      var name = (r[cn] || '').trim(); if (!name || seen[name.toLowerCase()]) return; seen[name.toLowerCase()] = 1;
      var by = /(\d{4}(?:\/\d{2,4})?)/.exec(cb >= 0 ? r[cb] || '' : '');
      out.push({ name: name, college: cc >= 0 ? normCollege(r[cc]) : '', course: ck >= 0 ? normCourse(r[ck]) : '', batch: by ? by[1] : (cb >= 0 ? (r[cb] || '').trim() : ''), role: cr >= 0 ? normRole(r[cr]) : 'Batter', team: '' });
    });
    var load = {}; Object.keys(S.teams).forEach(function (t) { load[t] = (S.teams[t].players || []).length; });
    var existing = {}; Object.keys(S.teams).forEach(function (t) { (S.teams[t].players || []).forEach(function (p) { existing[p.name.toLowerCase()] = 1; }); });
    out = out.filter(function (p) { return !existing[p.name.toLowerCase()]; });
    out.forEach(function (p) { var ts = Object.keys(S.teams).sort().filter(function (t) { return S.teams[t].college === p.college && load[t] < 15; }); if (ts.length) { p.team = ts[0]; load[ts[0]]++; } });
    UI.imp = { rows: out };
    toast(out.length + ' new players found');
  }
  function importGo() {
    var rows = (UI.imp && UI.imp.rows) || [], by = {}, n = 0, skipped = 0;
    rows.forEach(function (p) { if (!p.team) { skipped++; return; } (by[p.team] = by[p.team] || []).push(p); });
    Object.keys(by).forEach(function (t) {
      var team = clone(S.teams[t]); team.players = team.players || [];
      by[t].forEach(function (p) { if (team.players.length >= 15) { skipped++; return; } team.players.push({ id: t + '-' + Date.now().toString(36) + n, name: p.name, course: p.course || 'QS', batch: p.batch, role: p.role, photo: null }); n++; });
      DRAFT[t] = null; save('team', team);
    });
    UI.imp = null; toast(n + ' players added' + (skipped ? ', ' + skipped + ' skipped (no team or squad full)' : ''));
  }
  function importCard() {
    var h = '<div class="card"><h3>Import players from the Google Form</h3><p class="muted">In the form, open Responses &gt; Link to Sheets. In the sheet: File &gt; Download &gt; CSV. Choose that file here, or paste the sheet rows below. Photos cannot be imported; add them on each player afterwards.</p><input type="file" accept=".csv,text/csv,.tsv,text/plain" id="impFile" data-imp="file"><label>or paste the rows (with the header row)</label><textarea id="impText" placeholder="Full Name, University College, Course, Batch, ..."></textarea><p style="margin-top:10px"><button data-act="impParse">Read players</button></p>';
    var rows = UI.imp && UI.imp.rows;
    if (rows) {
      var teams = Object.keys(S.teams).sort();
      h += rows.length ? '<h3 style="margin-top:14px">' + rows.length + ' new players. Check the team for each one.</h3><div class="scroll"><table><tr><th>Name</th><th>College</th><th>Course</th><th>Batch</th><th>Role</th><th>Team</th></tr>' + rows.map(function (p, i) { return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.college || '?') + '</td><td>' + esc(p.course || '?') + '</td><td>' + esc(p.batch) + '</td><td>' + esc(p.role) + '</td><td><select data-ri="' + i + '"><option value="">Do not add</option>' + teams.map(function (t) { return '<option value="' + t + '"' + (p.team === t ? ' selected' : '') + '>' + esc(S.teams[t].name + (S.teams[t].college ? ' (' + S.teams[t].college + ')' : '')) + '</option>'; }).join('') + '</select></td></tr>'; }).join('') + '</table></div><p style="margin-top:10px"><button class="org" data-act="impGo">Add these players</button></p>' : '<p class="muted">Nothing new to add (everyone is already in a squad).</p>';
    }
    return h + '</div>';
  }


  /* ---------- export & reset ---------- */
  function num2(x, d) { return typeof x === 'number' && isFinite(x) ? Math.round(x * Math.pow(10, d)) / Math.pow(10, d) : ''; }
  function exportSets() {
    var rows = table(), d = S.draw, pl = playerLog(), all = allPlayers(), sets = {};
    sets.table = { name: 'Points table', title: 'Points table', head: ['#', 'Team', 'College', 'P', 'W', 'L', 'T/NR', 'Pts', 'NRR', 'RR for', 'RR against', 'Top 8'],
      rows: rows.map(function (r, i) { return [i + 1, tname(r.id), T(r.id).college || '', r.p, r.w, r.l, r.t + r.nr, r.pts, num2(r.nrr, 3), num2(r.of ? r.rf / r.of : 0, 2), num2(r.oa ? r.ra / r.oa : 0, 2), i < 8 ? 'Yes' : '']; }) };
    var ids = Object.keys(S.teams).sort(), dr = [];
    if (d && d.order) d.order.forEach(function (t, i) { dr.push([i + 1, tname(t), T(t).college || '', d.slots[t] || '']); });
    else ids.forEach(function (t) { dr.push(['', tname(t), T(t).college || '', '']); });
    sets.draw = { name: 'Draw', title: 'Team draw (captain order and draw number)', head: ['Captain order', 'Team', 'College', 'Draw number'], rows: dr };
    sets.fixtures = { name: 'Fixtures', title: 'All 23 matches', head: ['Match', 'Start', 'Stage', 'Team A', 'Team B', 'Status', 'Result'], rows: matchList().map(function (m) {
      var a = m.teamA, b = m.teamB, ta, tb;
      if (m.stage === 'League') { var pr = LEAGUE[(m.no || 1) - 1] || [0, 0]; ta = a ? tname(a) : (d && slotTeam(d, pr[0]) ? tname(slotTeam(d, pr[0])) : 'Place ' + pr[0]); tb = b ? tname(b) : (d && slotTeam(d, pr[1]) ? tname(slotTeam(d, pr[1])) : 'Place ' + pr[1]); }
      else { var r = resolved(m), pp = String(m.rule || '').split(' v '); ta = r ? tname(r.a) : (pp[0] || 'TBC'); tb = r ? tname(r.b) : (pp[1] || 'TBC'); }
      return [m.id, startAt(m), m.stage + (m.stage === 'League' ? ' - Round ' + (m.round || Math.ceil(m.no / 5)) : ''), ta, tb, m.status, m.status === 'done' ? resText(m.result) : '']; }) };
    var pr2 = Object.keys(all).map(function (id) {
      var p = all[id], l = pl[id] || {}, B = l.B || {}, W = l.W || {}, f = l.field || {};
      return { p: p, row: [p.name, tname(p.team), T(p.team).college || '', p.role || 'Batter', l.matches || 0, B.inns || 0, B.runs || 0, B.balls || 0, B.inns ? B.hs + (B.hsNo ? '*' : '') : '', B.avg == null ? '' : num2(B.avg, 1), B.balls ? num2(B.sr, 1) : '', B.f4 || 0, B.f6 || 0, W.inns || 0, num2(W.ovs || 0, 1), W.runs || 0, W.wkts || 0, W.best ? W.best.w + '/' + W.best.r : '', W.balls ? num2(W.econ, 2) : '', f.c || 0, f.st || 0, f.ro || 0, l.moms || 0, l.mvp || 0], mvp: l.mvp || 0, runs: B.runs || 0 };
    }).sort(function (a, b) { return b.mvp - a.mvp || b.runs - a.runs || (a.p.name < b.p.name ? -1 : 1); });
    sets.players = { name: 'Player stats', title: 'Player statistics', head: ['Player', 'Team', 'College', 'Role', 'Mat', 'Bat inns', 'Runs', 'Balls', 'HS', 'Avg', 'SR', '4s', '6s', 'Bowl inns', 'Overs', 'Runs given', 'Wkts', 'Best', 'Econ', 'Ct', 'St', 'RO', 'MoM', 'MVP'], rows: pr2.map(function (x) { return x.row; }) };
    var cols = [0, 1, 3, 4, 6, 7, 8, 10, 11, 12, 16, 14, 18, 19, 23];
    sets.players.pdf = { title: sets.players.title, head: cols.map(function (i) { return sets.players.head[i]; }), rows: sets.players.rows.map(function (r) { return cols.map(function (i) { return r[i]; }); }) };
    var sq = []; ids.forEach(function (t) { (S.teams[t].players || []).forEach(function (p) { sq.push([tname(t), T(t).college || '', p.name, p.course || '', p.batch || '', p.role || 'Batter']); }); });
    sets.squads = { name: 'Squads', title: 'Teams and squads', head: ['Team', 'College', 'Player', 'Course', 'Batch', 'Role'], rows: sq };
    return sets;
  }
  function doExport(key, fmt) {
    if (!window.CCPLExport) { toast('Export is not available', true); return; }
    var all = exportSets(), pick = { table: ['table'], drawfix: ['draw', 'fixtures'], players: ['players'], squads: ['squads'], all: ['table', 'draw', 'fixtures', 'players', 'squads'] }[key] || [], list = pick.map(function (k) { return all[k]; });
    var label = { table: 'Points_table', drawfix: 'Draw_and_fixtures', players: 'Player_statistics', squads: 'Squads', all: 'All_data' }[key], stamp = new Date().toISOString().slice(0, 10);
    try {
      var blob = fmt === 'pdf' ? CCPLExport.pdf('CCPL - Cost Crew Premier League', 'Ruhuna University Cricket Ground | 6 February 2027', list.map(function (x) { return x.pdf || x; })) : CCPLExport.xlsx(list);
      CCPLExport.download(blob, 'CCPL_' + label + '_' + stamp + '.' + (fmt === 'pdf' ? 'pdf' : 'xlsx'));
      toast('Downloading ' + label.replace(/_/g, ' ') + ' (' + (fmt === 'pdf' ? 'PDF' : 'Excel') + ')');
    } catch (e) { toast('Export failed: ' + e.message, true); }
  }
  function exportCard() {
    var items = [['table', 'Points table'], ['drawfix', 'Draw and fixtures'], ['players', 'Player statistics'], ['squads', 'Teams and squads'], ['all', 'Everything (all sheets)']];
    return '<div class="card"><h3>Export data</h3><p class="muted">Download a copy as an Excel file or a PDF. PDF shows English letters only; use Excel for Sinhala or Tamil names.</p>' + items.map(function (o) { return '<div class="leader"><span><b>' + o[1] + '</b></span><span><button class="alt" data-act="exp" data-set="' + o[0] + '" data-fmt="xlsx">Excel</button> <button class="alt" data-act="exp" data-set="' + o[0] + '" data-fmt="pdf">PDF</button></span></div>'; }).join('') + '</div>';
  }
  function armBtn(k, label, cls) { return '<div class="leader"><span style="flex:1">' + label + '</span><button class="' + (cls || 'alt') + '" data-act="rst" data-k="' + k + '">' + (UI.arm === k ? 'Tap again to confirm' : 'Reset') + '</button></div>'; }
  function resetCard() {
    return '<div class="card"><h3>Reset data</h3><p class="muted">Tap Reset twice to confirm. This cannot be undone.</p>' +
      armBtn('draw', '<b>Team draw</b><br><span class="muted">Clears the draw. League fixtures go back to the starting pairings if no match has started.</span>') +
      armBtn('scores', '<b>All match scores</b><br><span class="muted">Every match back to "upcoming". Teams, squads and the draw stay.</span>') +
      armBtn('squads', '<b>All players</b><br><span class="muted">Removes every player from every squad. Team names stay.</span>') +
      armBtn('all', '<b>Everything</b><br><span class="muted">Teams, colleges, players, draw and scores all go back to the start. The stream link stays.</span>') + '</div>';
  }
  function clearDraw() {
    S.draw = null;
    if (db) { var r = db.doc('ccpl/draw'); Promise.resolve(typeof r.delete === 'function' ? r.delete() : r.set({})).catch(function () { toast('Could not clear the draw', true); }); } else localSave();
  }
  function baseMatch(m, keepTeams) {
    var o = { id: m.id, no: m.no, stage: m.stage, slot: m.slot, status: 'upcoming', balls: [] };
    if (m.round) o.round = m.round; if (m.rule) o.rule = m.rule;
    o.teamA = keepTeams ? (m.teamA || null) : (m.stage === 'League' ? 'T' + ('0' + LEAGUE[m.no - 1][0]).slice(-2) : null);
    o.teamB = keepTeams ? (m.teamB || null) : (m.stage === 'League' ? 'T' + ('0' + LEAGUE[m.no - 1][1]).slice(-2) : null);
    if (m.stage !== 'League') { o.teamA = null; o.teamB = null; }
    return o;
  }
  function doReset(k) {
    var ml = matchList();
    if (k === 'draw') {
      clearDraw();
      if (!ml.some(function (m) { return m.stage === 'League' && m.status !== 'upcoming'; })) ml.filter(function (m) { return m.stage === 'League'; }).forEach(function (m) { save('match', baseMatch(m, false)); });
      toast('Team draw reset');
    } else if (k === 'scores') { ml.forEach(function (m) { save('match', baseMatch(m, true)); }); toast('All match scores reset'); }
    else if (k === 'squads') { Object.keys(S.teams).forEach(function (id) { var t = clone(S.teams[id]); t.players = []; save('team', t); delete DRAFT[id]; }); toast('All players removed'); }
    else if (k === 'all') {
      seedTeams().forEach(function (t) { save('team', t); }); seedMatches().forEach(function (m) { save('match', m); }); clearDraw(); Object.keys(DRAFT).forEach(function (x) { delete DRAFT[x]; }); toast('Everything reset');
    }
    schedule(true);
  }

  /* ---------- admin ---------- */
  function draft(k) {
    if (!DRAFT[k]) { var t = S.teams[k]; DRAFT[k] = { name: t.name, college: t.college || '', players: clone(t.players || []) }; }
    return DRAFT[k];
  }
  function shrink(file) {
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var M = 420, w = im.width, h = im.height, sc = Math.min(1, M / Math.max(w, h)), c = document.createElement('canvas');
        c.width = Math.round(w * sc); c.height = Math.round(h * sc); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        c.toBlob(function (b) { b ? res(b) : rej(new Error('bad image')); }, 'image/jpeg', 0.85);
      };
      im.onerror = function () { rej(new Error('bad image')); }; im.src = u;
    });
  }
  function shrinkData(file) {
    return new Promise(function (res, rej) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var M = 220, sc = Math.min(1, M / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
        res(c.toDataURL('image/jpeg', 0.72));
      };
      im.onerror = function () { rej(new Error('bad image')); }; im.src = u;
    });
  }
  function uploadPhoto(inp) {
    var k = inp.getAttribute('data-team'), i = +inp.getAttribute('data-i'), f = inp.files && inp.files[0];
    if (!f) return;
    if (S.mode === 'fb') { shrinkData(f).then(function (d) { draft(k).players[i].photo = d; toast('Photo added. Press Save to keep it.'); schedule(true); }).catch(function () { toast('Could not read that photo', true); }); return; }
    var p = (window.claude && window.claude.use) ? window.claude.use('assets') : Promise.resolve(null);
    Promise.resolve(p).then(function (as) {
      if (!as) { toast('Photo upload is only available to the organiser signed in on claude.ai', true); return; }
      toast('Uploading photo…');
      return shrink(f).then(function (b) { return as.upload(b); }).then(function (r) { draft(k).players[i].photo = r.id; toast('Photo added. Press Save to keep it.'); schedule(true); });
    }).catch(function () { toast('Could not upload that photo', true); });
  }
  function viewAdmin() {
    if (gated()) return '<h2>Admin</h2>' + loginCard();
    var c = S.config || {}, h = '<h2>Admin</h2>' + (S.mode === 'fb' ? '<p class="muted">Signed in as ' + esc(S.user.email) + ' · <a href="#admin" data-act="logout">Sign out</a></p>' : '');
    if (S.mode === 'local') h += '<div class="card"><b>Practice mode.</b> <span class="muted">Changes stay on this device.</span></div>';
    h += '<div class="card"><h3>Live stream footer</h3><label>Stream name</label><input id="cfgLabel" value="' + esc(c.streamLabel || 'CD Sports Live') + '"><label>Stream link (Facebook or YouTube live, must start with https://)</label><input id="cfgUrl" value="' + esc(c.streamUrl || '') + '" placeholder="https://www.facebook.com/…"><p style="margin-top:12px"><button data-act="saveCfg">Save stream link</button></p></div>';
    h += exportCard() + resetCard();
    if (!Object.keys(S.matches).length || !Object.keys(S.teams).length) h += '<div class="card"><h3>Set up the tournament</h3><p class="muted">Creates the 10 teams and all 23 fixtures. Run this once.</p><button class="org" data-act="seed">Create teams and fixtures</button></div>';
    h += importCard();
    h += '<h3>Teams and squads</h3><p class="muted">Add up to 15 players per team with a role and a photo. Photos are shrunk automatically.</p><div class="grid">';
    Object.keys(S.teams).sort().forEach(function (k) {
      var t = S.teams[k], d = draft(k);
      h += '<div class="card"><h3>' + esc(k) + '</h3><label>Team name</label><input id="tn-' + k + '" data-draft="name" data-team="' + k + '" value="' + esc(d.name) + '"><label>University College</label><select id="tc-' + k + '" data-draft="college" data-team="' + k + '"><option value="">Select</option>' + COLLEGES.map(function (c2) { return '<option' + (d.college === c2 ? ' selected' : '') + '>' + c2 + '</option>'; }).join('') + '</select><label>Players (' + d.players.length + '/15)</label>';
      d.players.forEach(function (p, i) {
        h += '<div style="border:1px solid var(--line);border-radius:12px;padding:10px;margin-bottom:8px"><div style="display:flex;gap:10px;align-items:center">' + avatar(p, 52) + '<input data-pf="name" data-team="' + k + '" data-i="' + i + '" value="' + esc(p.name) + '" placeholder="Player name"></div><div class="row" style="margin-top:6px"><select data-pf="course" data-team="' + k + '" data-i="' + i + '">' + COURSES.map(function (c3) { return '<option' + (p.course === c3 ? ' selected' : '') + '>' + c3 + '</option>'; }).join('') + '</select><input data-pf="batch" data-team="' + k + '" data-i="' + i + '" value="' + esc(p.batch) + '" placeholder="Batch (2019)"><select data-pf="role" data-team="' + k + '" data-i="' + i + '">' + ROLES.map(function (r) { return '<option' + ((p.role || 'Batter') === r ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></div><div class="row" style="margin-top:6px"><label class="btn alt" style="margin:0;text-align:center;cursor:pointer">' + (p.photo ? 'Change photo' : 'Add photo') + '<input type="file" accept="image/*" data-photo="1" data-team="' + k + '" data-i="' + i + '" style="display:none"></label><button class="alt" data-act="delP" data-team="' + k + '" data-i="' + i + '">Remove player</button></div></div>';
      });
      h += '<div class="row"><button class="alt" data-act="addP" data-team="' + k + '"' + (d.players.length >= 15 ? ' disabled' : '') + '>+ Add player</button><button data-act="saveTeam" data-id="' + k + '">Save ' + esc(k) + '</button></div></div>';
    });
    return h + '</div>';
  }

  /* ---------- actions ---------- */
  function onClick(e) {
    var el = e.target.closest('[data-act]'); if (!el) return;
    var a = el.getAttribute('data-act'), m = UI.scoreMatch && S.matches[UI.scoreMatch];
    if (a === 'login') { firebase.auth().signInWithEmailAndPassword($('#liEmail').value.trim(), $('#liPass').value).catch(function () { toast('Wrong email or password', true); }); return; }
    if (a === 'logout') { firebase.auth().signOut(); return; }
    if (a === 'player') { UI.player = el.getAttribute('data-id') || null; if (location.hash !== '#players') location.hash = 'players'; else schedule(true); e.preventDefault(); window.scrollTo(0, 0); return; }
    if (a === 'saveSettings') {
      var mm = S.matches[UI.scoreMatch]; if (!mm) return;
      var o1 = +$('#setOv1').value, o2 = +$('#setOv2').value, tg = $('#setTarget').value.trim(), cf = E.cfgOf(mm), sm = E.matchState(mm);
      if (!(o1 >= 1 && o2 >= 1 && o1 <= 20 && o2 <= 20)) { toast('Overs must be between 1 and 20', true); return; }
      if (Math.ceil(sm.s1.legal / cf.bpo) > o1 && sm.s1.legal > o1 * cf.bpo) { toast('Innings 1 has already used more overs than that', true); return; }
      if (sm.s2.legal > o2 * cf.bpo) { toast('Innings 2 has already used more overs than that', true); return; }
      var nm = clone(mm); nm.ov1 = o1; nm.ov2 = o2; if ($('#setNoRe').checked) nm.noRebowl = true; else delete nm.noRebowl; nm.wdMarks = +$('#setWd').value || 1; nm.nbMarks = +$('#setNb').value || 1; if (tg) nm.target = +tg; else delete nm.target; save('match', nm); toast('Match settings saved'); return;
    }
    if (a === 'impParse') { var tx = $('#impText').value; if (!tx.trim()) { toast('Choose the CSV file or paste the rows first', true); return; } importParse(tx); schedule(true); return; }
    if (a === 'impGo') { importGo(); return; }
    if (a === 'drawStart') { save('draw', newDraw(false)); toast('Draw started'); return; }
    if (a === 'capJoin') {
      var ct = $('#capTeam').value, cc = $('#capCode').value.trim();
      if (!ct || cc.length < 4) { toast('Choose your team and type your 4 digit code', true); return; }
      var au = firebase.auth(), go = au.currentUser ? Promise.resolve() : au.signInAnonymously();
      go.then(function () { UI.captain = { team: ct, code: cc }; try { localStorage.setItem('ccpl-cap', JSON.stringify(UI.captain)); } catch (x) { } schedule(true); }).catch(function (err) {
        var c = (err && err.code) || '';
        toast((c === 'auth/operation-not-allowed' || c === 'auth/admin-restricted-operation') ? 'Anonymous sign-in is switched off. In Firebase: Authentication > Sign-in method > Anonymous > Enable.' : c === 'auth/network-request-failed' ? 'No internet connection. Check your data or Wi-Fi.' : c === 'auth/api-key-not-valid.-please-pass-a-valid-api-key.' || c === 'auth/invalid-api-key' ? 'The Firebase settings in firebase-config.js are wrong.' : 'Could not join (' + (c || 'unknown error') + ').', true);
      });
      return;
    }
    if (a === 'capLeave') { UI.captain = null; try { localStorage.removeItem('ccpl-cap'); } catch (x) { } schedule(true); e.preventDefault(); return; }
    if (a === 'chit') {
      var d0 = S.draw, pos = +el.getAttribute('data-pos'); if (!d0 || !d0.turn) return;
      if (capTurn(d0)) {
        UI.sent = d0.turn.seq; schedule(true);
        db.doc('picks/' + UI.captain.team).set({ code: UI.captain.code, pos: pos, seq: d0.turn.seq, t: Date.now() }).catch(function (err) { UI.sent = null; schedule(true); var c = (err && err.code) || ''; toast(c === 'permission-denied' ? 'Refused by the database. Check your team and code. If they are right, the organiser must publish the latest Firestore rules and press "Reset the whole draw" once so captain codes exist.' : 'Your pick did not send (' + (c || 'network error') + '). Try again.', true); });
        return;
      }
      if (canDraw()) hostApply(d0.turn.team, pos);
      return;
    }
    if (a === 'auto') {
      var d1 = S.draw; if (!d1 || !d1.turn) return;
      var av = d1.chits.map(function (v, i) { return v != null ? i : -1; }).filter(function (i) { return i >= 0; });
      if (av.length) hostApply(d1.turn.team, av[Math.floor(rndFn()() * av.length)]); return;
    }
    if (a === 'drawUndo') {
      if (!UI.undoArm) { UI.undoArm = true; schedule(true); setTimeout(function () { UI.undoArm = false; schedule(true); }, 4000); return; }
      UI.undoArm = false; var ud = E.drawUndo(S.draw), un = nextTeam(ud); ud.turn = un ? { team: un, seq: (S.draw.turn ? S.draw.turn.seq : 0) + 1 } : null; save('draw', ud); return;
    }
    if (a === 'drawReset') {
      if (!UI.resetArm) { UI.resetArm = true; schedule(true); setTimeout(function () { UI.resetArm = false; schedule(true); }, 4000); return; }
      UI.resetArm = false; save('draw', newDraw(true)); return;
    }
    if (a === 'drawApply') {
      var lm = matchList().filter(function (x) { return x.stage === 'League'; });
      if (lm.some(function (x) { return x.status !== 'upcoming'; })) { toast('A league match has already started, so the fixtures cannot change', true); return; }
      lm.forEach(function (x, i) { var p = LEAGUE[i], n2 = clone(x); n2.teamA = slotTeam(S.draw, p[0]); n2.teamB = slotTeam(S.draw, p[1]); n2.round = Math.floor(i / 5) + 1; save('match', n2); });
      var dd = clone(S.draw); dd.applied = true; dd.turn = null; save('draw', dd); toast('Draw locked and fixtures created'); return;
    }
    if (a === 'open') { UI.openMatch = el.getAttribute('data-id') || null; if (location.hash !== '#matches') location.hash = 'matches'; else schedule(true); e.preventDefault(); return; }
    if (a === 'scoreThis') { UI.scoreMatch = el.getAttribute('data-id'); UI.sel = null; UI.ex = null; if (location.hash !== '#scoring') location.hash = 'scoring'; else schedule(true); e.preventDefault(); return; }
    if (a === 'pick') { var v = $('#pickMatch').value; if (v) { UI.scoreMatch = v; UI.sel = null; UI.ex = null; schedule(true); } return; }
    if (a === 'closeScore') { UI.scoreMatch = null; UI.sel = null; UI.ex = null; schedule(true); e.preventDefault(); return; }
    if (a === 'exp') { doExport(el.getAttribute('data-set'), el.getAttribute('data-fmt')); return; }
    if (a === 'rst') {
      var rk = el.getAttribute('data-k');
      if (UI.arm !== rk) { UI.arm = rk; schedule(true); setTimeout(function () { if (UI.arm === rk) { UI.arm = null; schedule(true); } }, 4000); return; }
      UI.arm = null; doReset(rk); return;
    }
    if (a === 'seed') { seedMatches().forEach(function (x) { save('match', x); }); seedTeams().forEach(function (x) { save('team', x); }); toast('Teams and fixtures created'); return; }
    if (a === 'saveCfg') { var url = $('#cfgUrl').value.trim(); if (url && !/^https:\/\//.test(url)) { toast('The link must start with https://', true); return; } save('config', { id: 'config', streamLabel: $('#cfgLabel').value.trim() || 'CD Sports Live', streamUrl: url }); toast('Stream link saved'); return; }
    if (a === 'addP') { var kk = el.getAttribute('data-team'), dd = draft(kk); if (dd.players.length < 15) dd.players.push({ id: kk + '-' + Date.now().toString(36), name: '', course: 'QS', batch: '', role: 'Batter', photo: null }); schedule(true); return; }
    if (a === 'delP') { var k3 = el.getAttribute('data-team'); draft(k3).players.splice(+el.getAttribute('data-i'), 1); schedule(true); return; }
    if (a === 'saveTeam') {
      var id = el.getAttribute('data-id'), d2 = draft(id), t = clone(S.teams[id]);
      t.name = (d2.name || '').trim() || id; t.college = d2.college;
      t.players = d2.players.filter(function (p) { return (p.name || '').trim(); }).map(function (p) { return { id: p.id, name: p.name.trim(), course: p.course, batch: (p.batch || '').trim(), role: p.role || 'Batter', photo: p.photo || null }; });
      d2.players = clone(t.players); save('team', t); toast(t.name + ' saved'); return;
    }
    if (!m) return;
    if (a === 'start') {
      var r = resolved(m), xi = {}; [r.a, r.b].forEach(function (tid) { xi[tid] = Array.prototype.map.call(document.querySelectorAll('.xi[data-team="' + tid + '"]:checked'), function (x) { return x.value; }); });
      if (xi[r.a].length < 2 || xi[r.b].length < 2) { toast('Add the squads in Admin and tick the playing XI', true); return; }
      if (xi[r.a].length > 11 || xi[r.b].length > 11) { toast('Choose 11 players or fewer for each team', true); return; }
      var tw = $('#tossW').value, el2 = $('#elect').value, next = clone(m);
      if ($('#cfgNoRe') && $('#cfgNoRe').checked) { next.noRebowl = true; next.wdMarks = +$('#cfgWd').value || 1; next.nbMarks = +$('#cfgNb').value || 1; } next.ov1 = next.ov2 = +$('#cfgOv').value; next.bpo = +$('#cfgBpo').value; next.teamA = r.a; next.teamB = r.b; next.toss = tw; next.elected = el2; next.xi = xi; next.bat1 = el2 === 'bat' ? tw : (tw === r.a ? r.b : r.a); next.status = 'live'; next.balls = [];
      save('match', next); return;
    }
    if (a === 'nm') { UI.nm = +el.getAttribute('data-k') || 1; keepSel(); schedule(true); return; }
    if (a === 'ex') { var x = el.getAttribute('data-x'); UI.ex = UI.ex === x ? null : x; UI.nm = 0; keepSel(); schedule(true); return; }
    if (a === 'run') { keepSel(); recordBall(m, { r: +el.getAttribute('data-r') }); return; }
    if (a === 'wicket') { keepSel(); if (!$('#selS').value || !$('#selN').value || !$('#selB').value) { toast('Select striker, non-striker and bowler first', true); return; } UI.modal = 'wicket'; schedule(true); return; }
    if (a === 'wcancel') { UI.modal = null; schedule(true); return; }
    if (a === 'wok') {
      var kind = $('#wKind').value, out = $('#wOut').value, by = $('#wBy').value || null, runs = +$('#wRuns').value;
      var s = UI.sel.s, n = UI.sel.n; UI.sel = { s: s, n: n, bw: UI.sel.bw };
      recordBall(m, { r: runs, w: { kind: kind, out: out, by: by } }); return;
    }
    if (a === 'undo') {
      if (!UI.undoArm) { UI.undoArm = true; schedule(true); setTimeout(function () { UI.undoArm = false; schedule(true); }, 4000); return; }
      var nx = clone(m); nx.balls.pop(); UI.undoArm = false; UI.sel = null; save('match', nx); return;
    }
    if (a === 'nr') {
      if (!UI.nrArm) { UI.nrArm = true; schedule(true); setTimeout(function () { UI.nrArm = false; schedule(true); }, 4000); return; }
      var n2 = clone(m); n2.status = 'done'; n2.result = { type: 'nr', winner: null, text: 'No result' }; UI.nrArm = false; save('match', n2); return;
    }
    if (a === 'finish') {
      var st = mstate(m), n3 = clone(m), res = st.result;
      n3.status = 'done'; n3.result = { type: res.type, winner: res.winner, text: fmtResult(st, m) }; n3.mom = $('#momSel').value || null; save('match', n3); toast('Result saved'); return;
    }
    if (a === 'reset') {
      if (!UI.resetArm) { UI.resetArm = true; schedule(true); setTimeout(function () { UI.resetArm = false; schedule(true); }, 4000); return; }
      var n4 = clone(m); n4.status = 'upcoming'; n4.balls = []; n4.result = null; n4.mom = null; UI.resetArm = false; save('match', n4); return;
    }
  }
  function keepSel() { var a = $('#selS'); if (a) UI.sel = { s: a.value || null, n: $('#selN').value || null, bw: $('#selB').value || null }; }
  function onInput(e) {
    var el0 = e.target;
    if (el0.getAttribute && el0.getAttribute('data-pl')) { UI[el0.getAttribute('data-pl')] = el0.value; var pr = $('#plRows'); if (pr) pr.innerHTML = playersRows(); return; }
    if (el0.getAttribute && el0.getAttribute('data-ri') !== null && el0.getAttribute('data-ri') !== undefined && UI.imp) { UI.imp.rows[+el0.getAttribute('data-ri')].team = el0.value; return; }
    if (el0.id === 'impFile' && el0.files && el0.files[0]) { var fr = new FileReader(); fr.onload = function () { importParse(String(fr.result)); schedule(true); }; fr.readAsText(el0.files[0]); return; }
    var el = e.target, k = el.getAttribute && el.getAttribute('data-team');
    if (!k) return;
    if (el.getAttribute('data-photo')) { uploadPhoto(el); return; }
    var f = el.getAttribute('data-pf'), dr = el.getAttribute('data-draft');
    if (f) draft(k).players[+el.getAttribute('data-i')][f] = el.value;
    else if (dr) draft(k)[dr] = el.value;
  }
  function onChange(e) { if (e.target.id === 'drawTeam') { UI.drawTeam = e.target.value; return; } if (e.target.id === 'selS' || e.target.id === 'selN' || e.target.id === 'selB') { keepSel(); schedule(true); } }

  /* ---------- render loop ---------- */
  var pending = false;
  function schedule(force) { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; render(force); }); }
  function render(force) {
    var ae = document.activeElement;
    if (!force && ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.type !== 'checkbox') return;
    renderNav(); renderStream();
    var app = $('#app'), h;
    var need = !(S.loaded.teams && S.loaded.matches && S.loaded.config);
    if (S.loadFail) h = '<div class="card"><b>Could not load the live data.</b><p class="muted">Check your connection and sign-in, then reload the page.</p></div>';
    else if (need) h = '<div class="card muted">Loading the tournament…</div>';
    else {
      var empty = !Object.keys(S.matches).length;
      var v = UI.route;
      if (empty && v !== 'admin') h = '<div class="card"><h2>CCPL is almost ready</h2><p class="muted">The teams and fixtures have not been set up yet. The organiser can do this in <a href="#admin">Admin</a>.</p></div>';
      else h = v === 'live' ? viewLive() : v === 'matches' ? viewMatches() : v === 'table' ? viewTable() : v === 'bracket' ? viewBracket() : v === 'draw' ? viewDraw() : v === 'stats' ? viewStats() : v === 'players' ? viewPlayers() : v === 'teams' ? viewTeams() : v === 'scoring' ? viewScoring() : viewAdmin();
    }
    var y = window.scrollY; app.innerHTML = h; window.scrollTo(0, y);
  }
  function route() { var r = (location.hash || '#live').slice(1); if (!ROUTES.some(function (x) { return x[0] === r; })) r = 'live'; if (r !== UI.route && r !== 'matches') UI.openMatch = UI.openMatch; UI.route = r; if (r !== 'matches') UI.openMatch = null; if (r !== 'players') UI.player = null; schedule(true); }
  window.addEventListener('hashchange', route);
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);
  window.CCPLApp = { S: S, UI: UI, E: E, viewDraw: function () { return viewDraw(); }, hostApply: hostApply, importParse: importParse, viewScoring: function () { return viewScoring(); }, scorecard: function (m) { return scorecard(m); }, table: function () { return viewTable(); }, viewPlayers: function () { return viewPlayers(); }, profile: function (id) { return playerProfile(id); } };
  try { UI.captain = JSON.parse(localStorage.getItem('ccpl-cap') || 'null'); } catch (x) { }
  route(); connect();
  if (!E.version || E.version < 3) { var bar = document.createElement('div'); bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99;background:#b3261e;color:#fff;padding:8px 12px;font:600 13px sans-serif;text-align:center'; bar.textContent = 'Old engine.js on this site. Upload the latest engine.js together with app.js, or wide and no-ball marks will be wrong.'; document.body.appendChild(bar); }
})();

/* CCPL scoring engine: pure functions, no DOM. */
(function (root) {
  var OVERS = 5, BPO = 6, MAXB = OVERS * BPO;
  var isLegal = function (b) { return b.ex !== 'wd' && b.ex !== 'nb'; };
  var ballRuns = function (b) {
    var bat = b.bat || 0, x = b.exr || 0;
    if (b.ex === 'wd') return 1 + x;
    if (b.ex === 'nb') return 1 + bat + x;
    if (b.ex === 'b' || b.ex === 'lb') return x;
    return bat;
  };
  var bowlerConceded = function (b) { return (b.ex === 'b' || b.ex === 'lb') ? 0 : ballRuns(b); };
  var crossRuns = function (b) {
    if (b.ex === 'wd' || b.ex === 'b' || b.ex === 'lb') return b.exr || 0;
    if (b.ex === 'nb') return (b.bat || 0) + (b.exr || 0);
    return b.bat || 0;
  };
  var BOWLER_WICKETS = { bowled: 1, caught: 1, stumped: 1, hitwicket: 1 };
  var fmtOvers = function (legal) { return Math.floor(legal / BPO) + '.' + (legal % BPO); };

  function summarize(all, inn) {
    var bs = (all || []).filter(function (b) { return b.inn === inn; });
    var r = { inn: inn, balls: bs, runs: 0, wkts: 0, legal: 0, extras: { wd: 0, nb: 0, b: 0, lb: 0 },
      batters: {}, order: [], bowlers: {}, border: [], fow: [], fielders: {} };
    function bat(id) {
      if (!id) return null;
      if (!r.batters[id]) { r.batters[id] = { id: id, runs: 0, balls: 0, fours: 0, sixes: 0, out: null }; r.order.push(id); }
      return r.batters[id];
    }
    function bowl(id) {
      if (!r.bowlers[id]) { r.bowlers[id] = { id: id, balls: 0, runs: 0, wkts: 0, dots: 0 }; r.border.push(id); }
      return r.bowlers[id];
    }
    bs.forEach(function (b) {
      var s = bat(b.s); bat(b.n); var bw = bowl(b.bw);
      var tot = ballRuns(b);
      r.runs += tot;
      if (b.ex === 'wd') r.extras.wd += tot;
      else if (b.ex === 'nb') { r.extras.nb += 1; }
      else if (b.ex === 'b') r.extras.b += b.exr || 0;
      else if (b.ex === 'lb') r.extras.lb += b.exr || 0;
      if (b.ex !== 'wd') s.balls++;
      if (!b.ex || b.ex === 'nb') {
        s.runs += b.bat || 0;
        if (b.bat === 4) s.fours++;
        if (b.bat === 6) s.sixes++;
      }
      bw.runs += bowlerConceded(b);
      if (isLegal(b)) { bw.balls++; r.legal++; if (tot === 0) bw.dots++; }
      if (b.w) {
        r.wkts++;
        var o = bat(b.w.out);
        var credited = !!BOWLER_WICKETS[b.w.kind];
        if (o) o.out = { kind: b.w.kind, bowler: credited ? b.bw : null, fielder: b.w.by || null };
        if (credited) bw.wkts++;
        if (b.w.by) {
          var f = r.fielders[b.w.by] || (r.fielders[b.w.by] = { catches: 0, stumpings: 0, runouts: 0 });
          if (b.w.kind === 'caught') f.catches++; else if (b.w.kind === 'stumped') f.stumpings++; else if (b.w.kind === 'runout') f.runouts++;
        }
        r.fow.push({ runs: r.runs, wkts: r.wkts, player: b.w.out, over: fmtOvers(r.legal) });
      }
    });
    r.overs = fmtOvers(r.legal);
    return r;
  }
  function inningsDone(sum, maxWkts) { return sum.legal >= MAXB || sum.wkts >= (maxWkts || 10); }

  // Where the batters stand after the last ball. null = vacant (new batter needed).
  function nextPositions(sum) {
    var bs = sum.balls;
    if (!bs.length) return { s: null, n: null, newOver: true, lastBowler: null };
    var b = bs[bs.length - 1], s = b.s, n = b.n;
    if (crossRuns(b) % 2 === 1) { var t = s; s = n; n = t; }
    if (b.w) { if (b.w.out === s) s = null; else if (b.w.out === n) n = null; }
    var newOver = sum.legal > 0 && sum.legal % BPO === 0 && isLegal(b);
    if (newOver) { var u = s; s = n; n = u; }
    return { s: s, n: n, newOver: newOver, lastBowler: b.bw };
  }

  function matchState(m, maxW1, maxW2) {
    var balls = m.balls || [];
    var s1 = summarize(balls, 1), s2 = summarize(balls, 2);
    var done1 = inningsDone(s1, maxW1);
    var st = { s1: s1, s2: s2, target: s1.runs + 1, done1: done1, inn: done1 ? 2 : 1, done: false, result: null };
    if (!done1) return st;
    var bat1 = m.bat1, bat2 = m.bat1 === m.teamA ? m.teamB : m.teamA;
    if (s2.runs >= st.target) {
      st.done = true;
      st.result = { type: 'win', winner: bat2, text: wonText(bat2, (maxW2 || 10) - s2.wkts, 'wicket') };
    } else if (inningsDone(s2, maxW2)) {
      st.done = true;
      if (s2.runs < s1.runs) st.result = { type: 'win', winner: bat1, text: wonText(bat1, s1.runs - s2.runs, 'run') };
      else st.result = { type: 'tie', winner: null, text: 'Match tied' };
    }
    return st;
  }
  function wonText(team, n, unit) { return { team: team, n: n, unit: unit }; }

  // Points table over completed league matches. teams: {id:{...}}, matches: [{...}]
  function computeTable(teamIds, matches) {
    var t = {};
    teamIds.forEach(function (id) { t[id] = { id: id, p: 0, w: 0, l: 0, t: 0, nr: 0, pts: 0, rf: 0, bf: 0, ra: 0, ba: 0, nrr: 0 }; });
    matches.forEach(function (m) {
      if (m.stage !== 'League' || m.status !== 'done' || !m.result || !t[m.teamA] || !t[m.teamB]) return;
      var A = t[m.teamA], B = t[m.teamB];
      A.p++; B.p++;
      if (m.result.type === 'win') {
        var W = t[m.result.winner], L = W === A ? B : A; W.w++; W.pts += 2; L.l++;
      } else if (m.result.type === 'tie') { A.t++; B.t++; A.pts++; B.pts++; }
      else { A.nr++; B.nr++; A.pts++; B.pts++; return; }
      var st = matchState(m);
      var bat1 = m.bat1, bat2 = bat1 === m.teamA ? m.teamB : m.teamA;
      var b1 = st.s1.wkts >= 10 ? MAXB : st.s1.legal, b2 = st.s2.wkts >= 10 ? MAXB : st.s2.legal;
      t[bat1].rf += st.s1.runs; t[bat1].bf += b1; t[bat2].ra += st.s1.runs; t[bat2].ba += b1;
      t[bat2].rf += st.s2.runs; t[bat2].bf += b2; t[bat1].ra += st.s2.runs; t[bat1].ba += b2;
    });
    var rows = Object.keys(t).map(function (k) {
      var r = t[k];
      r.nrr = (r.bf ? r.rf / (r.bf / 6) : 0) - (r.ba ? r.ra / (r.ba / 6) : 0);
      return r;
    });
    rows.sort(function (a, b) { return b.pts - a.pts || b.nrr - a.nrr || b.w - a.w || (a.id < b.id ? -1 : 1); });
    return rows;
  }

  // Per-player stats across matches, and MVP points.
  function mvpPoints(p) { return p.runs + 25 * p.wkts + 10 * p.catches + 10 * p.stumpings + 10 * p.runouts + 2 * p.dots * 0 + 2 * p.fours + 4 * p.sixes; }
  function playerStats(matches, onlyMatchId) {
    var P = {};
    function get(id) { return P[id] || (P[id] = { id: id, inns: 0, runs: 0, balls: 0, fours: 0, sixes: 0, outs: 0, bInns: 0, bBalls: 0, bRuns: 0, wkts: 0, dots: 0, catches: 0, stumpings: 0, runouts: 0 }); }
    matches.forEach(function (m) {
      if (onlyMatchId && m.id !== onlyMatchId) return;
      if (!m.balls || !m.balls.length) return;
      [1, 2].forEach(function (inn) {
        var s = summarize(m.balls, inn);
        s.order.forEach(function (id) {
          var b = s.batters[id]; if (!b.balls && !b.out) return;
          var p = get(id); p.inns++; p.runs += b.runs; p.balls += b.balls; p.fours += b.fours; p.sixes += b.sixes; if (b.out) p.outs++;
        });
        s.border.forEach(function (id) {
          var b = s.bowlers[id], p = get(id); p.bInns++; p.bBalls += b.balls; p.bRuns += b.runs; p.wkts += b.wkts; p.dots += b.dots;
        });
        Object.keys(s.fielders).forEach(function (id) { var f = s.fielders[id], p = get(id); p.catches += f.catches; p.stumpings += f.stumpings; p.runouts += f.runouts; });
      });
    });
    Object.keys(P).forEach(function (k) {
      var p = P[k];
      p.sr = p.balls ? p.runs * 100 / p.balls : 0;
      p.econ = p.bBalls ? p.bRuns * 6 / p.bBalls : 0;
      p.mvp = mvpPoints(p);
    });
    return P;
  }

  var api = { OVERS: OVERS, BPO: BPO, MAXB: MAXB, isLegal: isLegal, ballRuns: ballRuns, bowlerConceded: bowlerConceded,
    summarize: summarize, inningsDone: inningsDone, nextPositions: nextPositions, matchState: matchState,
    computeTable: computeTable, playerStats: playerStats, fmtOvers: fmtOvers, mvpPoints: mvpPoints };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CCPLEngine = api;
})(typeof window !== 'undefined' ? window : this);

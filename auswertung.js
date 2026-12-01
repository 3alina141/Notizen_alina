/* Auswertung nach der symptothermalen Methode (Regelwerk angelehnt an Sensiplan).
   Reine Rechenlogik ohne Oberfläche, damit sie getestet werden kann. */
(function (global) {
  'use strict';

  // ---------- Datum ----------
  const DAY = 86400000;
  function toUTC(d) { const [y, m, t] = d.split('-').map(Number); return Date.UTC(y, m - 1, t); }
  function fromUTC(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function addDays(d, n) { return fromUTC(toUTC(d) + n * DAY); }
  function diffDays(a, b) { return Math.round((toUTC(b) - toUTC(a)) / DAY); }

  // ---------- Kategorien ----------
  const REGEL = ['leicht', 'mittel', 'stark'];
  const MUCUS_RANK = { t: 0, o: 1, f: 2, S: 3, 'S+': 4 };
  const MUCUS_LABEL = { t: 't', o: 'ø', f: 'f', S: 'S', 'S+': 'S+' };

  function isRegel(day) { return !!day && REGEL.includes(day.bleeding); }
  function rank(day) { return day && day.mucus != null && day.mucus in MUCUS_RANK ? MUCUS_RANK[day.mucus] : null; }
  function tempH(day) { return day && typeof day.temp === 'number' ? Math.round(day.temp * 100) : null; }

  // ---------- Zyklen ----------
  // Automatischer Beginn: Regelblutung an diesem Tag, an den beiden Vortagen keine.
  function cycleStarts(days, settings) {
    settings = settings || {};
    const removed = new Set(settings.removedStarts || []);
    const starts = new Set();
    Object.keys(days).forEach(d => {
      if (isRegel(days[d]) && !isRegel(days[addDays(d, -1)]) && !isRegel(days[addDays(d, -2)])) starts.add(d);
    });
    (settings.manualStarts || []).forEach(d => starts.add(d));
    removed.forEach(d => starts.delete(d));
    return [...starts].sort();
  }

  function buildCycles(days, settings, today) {
    const starts = cycleStarts(days, settings);
    const dataDates = Object.keys(days).sort();
    const lastData = dataDates.length ? dataDates[dataDates.length - 1] : today;
    const lastDay = lastData > today ? lastData : today;
    return starts.map((start, i) => {
      const next = starts[i + 1];
      const end = next ? addDays(next, -1) : lastDay;
      const dates = [];
      for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
      return { nr: i + 1, start, end, closed: !!next, dates };
    });
  }

  // ---------- Temperatur ----------
  function evaluateTemp(cycle, days) {
    const vals = [];
    cycle.dates.forEach((d, i) => {
      const day = days[d];
      const v = tempH(day);
      if (v != null && !(day && day.exclude)) vals.push({ date: d, cd: i + 1, v });
    });
    const res = { status: 'none', vals };
    for (let i = 6; i < vals.length; i++) {
      const low = vals.slice(i - 6, i);
      const cl = Math.max(...low.map(x => x.v));
      if (vals[i].v <= cl) continue;
      const r = tryAt(vals, i, cl);
      const base = { lowDates: low.map(x => x.date), coverline: cl / 100, ehm: vals[i] };
      if (r.state === 'done') return Object.assign(res, base, r, { status: 'done' });
      if (r.state === 'pending') return Object.assign(res, base, r, { status: 'pending' });
    }
    return res;
  }

  function tryAt(vals, i, cl) {
    const a = vals[i + 1], b = vals[i + 2], c = vals[i + 3];
    const pend = higher => ({ state: 'pending', higher });
    if (!a) return pend([vals[i]]);
    if (a.v > cl) {
      if (!b) return pend([vals[i], a]);
      if (b.v > cl) {
        if (b.v - cl >= 20) return { state: 'done', rule: 'Grundregel', higher: [vals[i], a, b], doneDate: b.date };
        if (!c) return pend([vals[i], a, b]);
        if (c.v > cl) return { state: 'done', rule: '1. Ausnahmeregel', higher: [vals[i], a, b, c], doneDate: c.date };
        return { state: 'fail' };
      }
      if (!c) return Object.assign(pend([vals[i], a]), { ignored: b });
      if (c.v - cl >= 20) return { state: 'done', rule: '2. Ausnahmeregel', higher: [vals[i], a, c], ignored: b, doneDate: c.date };
      return { state: 'fail' };
    }
    if (!b) return Object.assign(pend([vals[i]]), { ignored: a });
    if (b.v <= cl) return { state: 'fail' };
    if (!c) return Object.assign(pend([vals[i], b]), { ignored: a });
    if (c.v - cl >= 20) return { state: 'done', rule: '2. Ausnahmeregel', higher: [vals[i], b, c], ignored: a, doneDate: c.date };
    return { state: 'fail' };
  }

  // ---------- Zervixschleim ----------
  function evaluateMucus(cycle, days, limitDate) {
    const obs = cycle.dates.map(d => ({ date: d, r: rank(days[d]) }));
    const any = obs.some(o => o.r != null);
    if (!any) return { status: 'keineDaten' };
    const inRange = obs.filter(o => !limitDate || o.date <= limitDate);
    const maxR = Math.max(-1, ...inRange.filter(o => o.r != null).map(o => o.r));
    if (maxR < 3) return { status: 'keinHoehepunkt' };
    let pi = -1;
    inRange.forEach((o, i) => { if (o.r === maxR) pi = i; });
    // Tritt die beste Qualität in den drei Folgetagen erneut auf, verschiebt sich der Höhepunkt.
    for (;;) {
      let moved = false;
      for (let k = 1; k <= 3 && pi + k < obs.length; k++) {
        if (obs[pi + k].r != null && obs[pi + k].r >= maxR) { pi = pi + k; moved = true; break; }
      }
      if (!moved) break;
    }
    const peak = obs[pi];
    const after = [1, 2, 3].map(k => obs[pi + k]).filter(Boolean);
    const confirmed = after.length === 3 && after.every(o => o.r != null && o.r < maxR);
    return {
      status: confirmed ? 'done' : 'pending',
      peakDate: peak.date,
      peakLabel: maxR === 4 ? 'S+' : 'S',
      followDates: after.map(o => o.date),
      doneDate: confirmed ? after[2].date : null,
      missing: after.filter(o => o.r == null).map(o => o.date)
    };
  }

  // ---------- Gesamtauswertung ----------
  function evaluateAll(days, settings, today) {
    const cycles = buildCycles(days, settings, today);
    const out = [];
    cycles.forEach((cy, idx) => {
      const temp = evaluateTemp(cy, days);
      const mucus = evaluateMucus(cy, days, temp.status === 'done' ? temp.doneDate : null);
      const ev = { cycle: cy, temp, mucus };

      // Beginn der fruchtbaren Zeit
      const prev = out[idx - 1];
      const prevDone = out.filter(o => o.temp.status === 'done');
      let lastInfertile = 0, startRule;
      if (!prev) startRule = 'Erster erfasster Zyklus: noch keine unfruchtbaren Tage am Zyklusanfang.';
      else if (prev.temp.status !== 'done') startRule = 'Im Vorzyklus wurde kein Temperaturanstieg festgestellt: keine unfruchtbaren Tage am Zyklusanfang.';
      else {
        const earliest = Math.min(...prevDone.map(o => o.temp.ehm.cd));
        if (prevDone.length >= 12) {
          lastInfertile = earliest - 8;
          startRule = `Minus-8-Regel: frühester erster höherer Wert an ZT ${earliest} minus 8.`;
        } else if (earliest <= 12) {
          lastInfertile = Math.min(5, earliest - 8);
          startRule = `Minus-8-Regel (früher Anstieg an ZT ${earliest}) ersetzt die 5-Tage-Regel.`;
        } else {
          lastInfertile = 5;
          startRule = '5-Tage-Regel: Der Vorzyklus hatte einen Temperaturanstieg.';
        }
        lastInfertile = Math.max(0, lastInfertile);
      }
      const firstSign = cy.dates.findIndex(d => { const r = rank(days[d]); return r != null && r >= 2; });
      const infertileStartUntil = firstSign >= 0 ? Math.min(lastInfertile, firstSign) : lastInfertile;

      // Doppelkontrolle
      let infertileFrom = null, doubleNote;
      if (temp.status === 'done' && mucus.status === 'done') {
        infertileFrom = temp.doneDate > mucus.doneDate ? temp.doneDate : mucus.doneDate;
        doubleNote = 'Temperatur und Schleim sind ausgewertet.';
      } else if (temp.status === 'done' && (mucus.status === 'keineDaten' || mucus.status === 'keinHoehepunkt')) {
        doubleNote = 'Temperatur ist ausgewertet, aber ohne Schleimhöhepunkt gibt es keine Doppelkontrolle.';
      } else if (temp.status === 'done') {
        doubleNote = 'Temperatur ist ausgewertet, die Schleimauswertung läuft noch.';
      } else if (mucus.status === 'done') {
        doubleNote = 'Schleim ist ausgewertet, die Temperaturauswertung läuft noch.';
      } else doubleNote = 'Die Auswertung läuft noch.';

      // Eisprung-Zeitraum
      let ovu = null;
      if (mucus.status === 'done') ovu = { from: addDays(mucus.peakDate, -2), to: addDays(mucus.peakDate, 2), basis: 'Schleimhöhepunkt ± 2 Tage' };
      else if (temp.status === 'done' && (mucus.status === 'keineDaten' || mucus.status === 'keinHoehepunkt')) {
        const d = addDays(temp.ehm.date, -1);
        ovu = { from: d, to: d, basis: 'Schätzung: Tag vor der ersten höheren Messung' };
      }

      // Phasen je Tag
      const phase = {};
      cy.dates.forEach((d, i) => {
        if (d > today) return;
        const cd = i + 1;
        if (cd <= infertileStartUntil) phase[d] = 'u1';
        else if (infertileFrom && d > infertileFrom) phase[d] = 'u2';
        else if (infertileFrom && d === infertileFrom) phase[d] = 'abends';
        else phase[d] = 'f';
      });

      Object.assign(ev, { lastInfertile, infertileStartUntil, startRule, infertileFrom, doubleNote, ovu, phase });
      out.push(ev);
    });
    return out;
  }

  function stats(evals) {
    const closed = evals.filter(e => e.cycle.closed);
    const lengths = closed.map(e => e.cycle.dates.length);
    const ehm = evals.filter(e => e.temp.status === 'done').map(e => e.temp.ehm.cd);
    const luteal = closed.filter(e => e.temp.status === 'done').map(e => e.cycle.dates.length - e.temp.ehm.cd + 1);
    const avg = a => a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length * 10) / 10 : null;
    return {
      count: evals.length, closed: closed.length,
      minLen: lengths.length ? Math.min(...lengths) : null, maxLen: lengths.length ? Math.max(...lengths) : null, avgLen: avg(lengths),
      earliestEhm: ehm.length ? Math.min(...ehm) : null, evaluated: ehm.length,
      avgLuteal: avg(luteal)
    };
  }

  const api = { addDays, diffDays, isRegel, rank, MUCUS_RANK, MUCUS_LABEL, REGEL, cycleStarts, buildCycles, evaluateTemp, evaluateMucus, evaluateAll, stats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Auswertung = api;
})(this);

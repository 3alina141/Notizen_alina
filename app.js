/* Zyklus – Oberfläche und Speicher */
(function () {
  'use strict';
  const A = window.Auswertung;
  const $ = sel => document.querySelector(sel);
  const view = $('#view');

  // ---------- Hilfen ----------
  const pad = n => String(n).padStart(2, '0');
  function todayStr() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function nowHHMM() { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const MONS = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
  function parts(d) { const [y, m, t] = d.split('-').map(Number); return { y, m, t, wd: new Date(Date.UTC(y, m - 1, t)).getUTCDay() }; }
  function fmtLong(d) { const p = parts(d); return `${WD[p.wd]}, ${p.t}. ${MONS[p.m - 1]} ${p.y}`; }
  function fmtMid(d) { const p = parts(d); return `${p.t}. ${MONS[p.m - 1]}`; }
  function fmtShort(d) { const p = parts(d); return `${pad(p.t)}.${pad(p.m)}.`; }
  const fmtT = v => v.toFixed(2).replace('.', ',');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  // ---------- Speicher (IndexedDB) ----------
  let db;
  function openDB() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('zyklus-db', 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('days', { keyPath: 'date' }); d.createObjectStore('meta'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode); const s = t.objectStore(store); const out = fn(s);
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined); t.onerror = () => rej(t.error);
    });
  }

  const DEFAULT_SETTINGS = { messort: 'oral', customTags: [], manualStarts: [], removedStarts: [], cycleNotes: {}, lastBackup: null };
  const DEFAULT_TAGS = ['wenig Schlaf', 'unruhiger Schlaf', 'Stress', 'Krankheit', 'Alkohol', 'späte Messung', 'Reise'];
  const state = { days: {}, settings: Object.assign({}, DEFAULT_SETTINGS), tab: 'heute', curDate: todayStr(), calMonth: todayStr().slice(0, 7), curveIdx: null, evals: [], index: {} };

  async function load() {
    db = await openDB();
    const all = await tx('days', 'readonly', s => s.getAll());
    all.forEach(d => { state.days[d.date] = d; });
    const st = await tx('meta', 'readonly', s => s.get('settings'));
    if (st) state.settings = Object.assign({}, DEFAULT_SETTINGS, st);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  function isEmptyDay(d) {
    return d.temp == null && !d.time && !d.exclude && !(d.tags && d.tags.length) && !d.note && (!d.bleeding || d.bleeding === 'keine') && !d.mucus && !d.sexP && !d.sexU;
  }
  function saveDay(date) {
    const d = state.days[date];
    recompute();
    if (!d || isEmptyDay(d)) { delete state.days[date]; return tx('days', 'readwrite', s => s.delete(date)); }
    return tx('days', 'readwrite', s => s.put(d));
  }
  function saveSettings() { recompute(); return tx('meta', 'readwrite', s => s.put(state.settings, 'settings')); }
  function day(date) { if (!state.days[date]) state.days[date] = { date }; return state.days[date]; }

  // ---------- Auswertung ----------
  function recompute() {
    state.evals = A.evaluateAll(state.days, state.settings, todayStr());
    state.index = {};
    state.evals.forEach((ev, i) => ev.cycle.dates.forEach((d, k) => { state.index[d] = { ev, i, cd: k + 1 }; }));
  }
  function inOvu(date) { const x = state.index[date]; return !!(x && x.ev.ovu && date >= x.ev.ovu.from && date <= x.ev.ovu.to); }
  const PHASE_LABEL = { u1: 'unfruchtbar (Zyklusanfang)', f: 'fruchtbar', abends: 'ab heute Abend unfruchtbar', u2: 'unfruchtbar (nach dem Eisprung)' };
  const PHASE_SHORT = { u1: 'unfruchtbar', f: 'fruchtbar', abends: 'ab abends unfruchtbar', u2: 'unfruchtbar' };

  // ---------- Symbole ----------
  const BLEED_COL = { schmier: 'none', leicht: '#e8a29a', mittel: '#d0534a', stark: '#8e1f17' };
  function dropSVG(b) {
    if (!b || b === 'keine') return '';
    const fill = BLEED_COL[b];
    return `<svg viewBox="0 0 16 16" aria-label="Blutung ${b}"><path d="M8 1.5C8 1.5 3 7.2 3 10.2A5 5 0 0 0 13 10.2C13 7.2 8 1.5 8 1.5Z" fill="${fill}" stroke="#c0392b" stroke-width="1.4"/></svg>`;
  }
  function heartSVG(filled) {
    return `<svg viewBox="0 0 16 16" aria-label="Geschlechtsverkehr ${filled ? 'ungeschützt' : 'geschützt'}"><path d="M8 14S1.5 10 1.5 5.6A3.3 3.3 0 0 1 8 4a3.3 3.3 0 0 1 6.5 1.6C14.5 10 8 14 8 14Z" fill="${filled ? '#d6336c' : 'none'}" stroke="#d6336c" stroke-width="1.5"/></svg>`;
  }
  function ovuSVG() { return `<svg viewBox="0 0 16 16" aria-label="Eisprung-Zeitraum"><circle cx="8" cy="8" r="6" fill="none" stroke="#8e44ad" stroke-width="1.6"/><circle cx="8" cy="8" r="2.4" fill="#8e44ad"/></svg>`; }
  const MUCUS = [
    { k: 't', label: 't', text: 'trocken', cls: 'm-t' },
    { k: 'o', label: 'ø', text: 'nichts gefühlt, nichts gesehen', cls: 'm-o' },
    { k: 'f', label: 'f', text: 'feucht', cls: 'm-f' },
    { k: 'S', label: 'S', text: 'cremig, trüb, nicht dehnbar', cls: 'm-S' },
    { k: 'S+', label: 'S+', text: 'glasig, dehnbar wie Eiweiß', cls: 'm-Sp' }
  ];
  const MUCUS_COL = { t: '#b9b4b8', o: '#9d979b', f: '#8ec5e8', S: '#3f8fd2', 'S+': '#1d4f91' };
  const BLEED = [
    { k: 'keine', text: 'keine' }, { k: 'schmier', text: 'Schmier-blutung' }, { k: 'leicht', text: 'leicht' }, { k: 'mittel', text: 'mittel' }, { k: 'stark', text: 'stark' }
  ];

  // ---------- Navigation ----------
  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    render();
    window.scrollTo(0, 0);
  }
  function render() {
    const titles = { heute: 'Tageseintrag', kalender: 'Kalender', kurve: 'Kurve', info: 'Info', settings: 'Einstellungen' };
    $('#pageTitle').textContent = titles[state.tab];
    ({ heute: renderHeute, kalender: renderKalender, kurve: renderKurve, info: renderInfo, settings: renderSettings })[state.tab]();
  }

  // ---------- Heute ----------
  function renderHeute() {
    const date = state.curDate;
    const d = state.days[date] || { date };
    const x = state.index[date];
    const ph = x && x.ev.phase[date];
    const isToday = date === todayStr();
    const tags = DEFAULT_TAGS.concat(state.settings.customTags || []);
    const dtags = d.tags || [];
    const bleeding = d.bleeding || 'keine';
    const starts = A.cycleStarts(state.days, state.settings);
    const isStart = starts.includes(date);
    const needBackup = Object.keys(state.days).length > 0 && (!state.settings.lastBackup || A.diffDays(state.settings.lastBackup.slice(0, 10), todayStr()) >= 28);

    view.innerHTML = `
      ${needBackup ? `<div class="banner"><span>Letzte Datensicherung ist über 4 Wochen her${state.settings.lastBackup ? '' : ' (noch keine)'}.</span><button class="btn small" id="doBackup">Sichern</button></div>` : ''}
      <div class="daynav">
        <button class="iconbtn" id="prevDay" aria-label="Vortag">‹</button>
        <div class="title"><strong>${isToday ? 'Heute' : esc(fmtLong(date))}</strong>
          <span>${isToday ? esc(fmtLong(date)) + ' · ' : ''}${x ? 'Zyklustag ' + x.cd : 'kein Zyklus'}</span><br>
          <span class="status ph-${ph || 'none'}">${ph ? PHASE_LABEL[ph] : (x ? 'noch keine Auswertung' : 'Zyklusbeginn fehlt')}</span>
          ${inOvu(date) ? `<br><span class="status" style="background:#efe2f5;color:#6c2f86">wahrscheinlicher Eisprung-Zeitraum</span>` : ''}
        </div>
        <button class="iconbtn" id="nextDay" aria-label="Folgetag" ${date >= todayStr() ? 'disabled style="opacity:.3"' : ''}>›</button>
      </div>

      <div class="card">
        <h2>Aufwachtemperatur</h2>
        <div class="row">
          <label class="field">Temperatur<input class="temp" id="temp" inputmode="decimal" placeholder="36,50" value="${d.temp != null ? fmtT(d.temp) : ''}" autocomplete="off"></label>
          <span class="unit">°C</span>
          <label class="field">Messzeit<input type="time" id="time" value="${esc(d.time || nowHHMM())}"></label>
        </div>
        <div class="hint" id="tempHint">Messort: ${esc(state.settings.messort)}. Zwei Nachkommastellen, zum Beispiel 36,45.</div>
        <label class="switch"><input type="checkbox" id="exclude" ${d.exclude ? 'checked' : ''}> Wert ausklammern (gestörte Messung)</label>
        ${dtags.length && !d.exclude && d.temp != null ? `<div class="warn">Mit „${esc(dtags.join('“, „'))}“ ist der Wert eventuell gestört. Vorschlag: ausklammern.</div>` : ''}
      </div>

      <div class="card">
        <h2>Besonderheiten</h2>
        <div class="chips" id="tags">${tags.map(t => `<button class="chip ${dtags.includes(t) ? 'on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <div style="margin-top:10px"><textarea id="note" placeholder="Anmerkungen zum Tag">${esc(d.note || '')}</textarea></div>
      </div>

      <div class="card">
        <h2>Blutung</h2>
        <div class="opts" id="bleed">${BLEED.map(b => `<button class="opt ${bleeding === b.k ? 'on' : ''}" data-v="${b.k}">${b.k === 'keine' ? '<span style="height:22px;display:block;line-height:22px">–</span>' : `<span style="width:22px;height:22px;display:block">${dropSVG(b.k)}</span>`}<b>${esc(b.text.replace('-', ''))}</b></button>`).join('')}</div>
        <div style="margin-top:12px">
          ${isStart ? `<div class="hint" style="margin:0 0 8px">An diesem Tag beginnt Zyklus ${x ? x.i + 1 : ''}.</div><button class="btn small secondary" id="cycleBtn">Hier keinen Zyklus beginnen</button>`
                    : `<div class="hint" style="margin:0 0 8px">Ein Zyklus beginnt automatisch mit der Regelblutung. Zum Korrigieren:</div><button class="btn small secondary" id="cycleBtn">Neuer Zyklus ab diesem Tag</button>`}
        </div>
      </div>

      <div class="card">
        <h2>Zervixschleim</h2>
        <div class="opts" id="mucus">${MUCUS.map(m => `<button class="opt ${d.mucus === m.k ? 'on' : ''}" data-v="${m.k}"><span class="mbadge ${m.cls}">${m.label}</span><small>${esc(m.text)}</small></button>`).join('')}</div>
        <div class="hint">Abends die beste Beobachtung des Tages eintragen. Nochmal tippen hebt die Auswahl auf.</div>
      </div>

      <div class="card">
        <h2>Geschlechtsverkehr</h2>
        <div class="chips">
          <button class="chip ${d.sexP ? 'on' : ''}" id="sexP">${heartSVG(false).replace('<svg', '<svg style="width:14px;height:14px;vertical-align:-2px"')} geschützt</button>
          <button class="chip ${d.sexU ? 'on' : ''}" id="sexU">${heartSVG(true).replace('<svg', '<svg style="width:14px;height:14px;vertical-align:-2px"')} ungeschützt</button>
        </div>
      </div>`;

    $('#prevDay').onclick = () => { state.curDate = A.addDays(date, -1); render(); };
    $('#nextDay').onclick = () => { if (date < todayStr()) { state.curDate = A.addDays(date, 1); render(); } };
    if ($('#doBackup')) $('#doBackup').onclick = exportJSON;

    const tempEl = $('#temp'), timeEl = $('#time'), hintEl = $('#tempHint');
    const saveTemp = () => {
      const raw = tempEl.value.trim().replace(',', '.');
      const dd = day(date);
      if (raw === '') { delete dd.temp; tempEl.classList.remove('invalid'); saveDay(date); return; }
      let v = /^\d{4}$/.test(raw) ? Number(raw) / 100 : Number(raw);
      if (!isFinite(v) || v < 35 || v > 38.5) { tempEl.classList.add('invalid'); hintEl.textContent = 'Bitte einen Wert zwischen 35,00 und 38,50 °C eingeben.'; return; }
      tempEl.classList.remove('invalid');
      dd.temp = Math.round(v * 100) / 100;
      dd.time = timeEl.value || nowHHMM();
      saveDay(date);
    };
    tempEl.addEventListener('change', () => { saveTemp(); render(); });
    tempEl.addEventListener('input', debounce(saveTemp, 600));
    $('#time').addEventListener('change', e => { const dd = day(date); dd.time = e.target.value; saveDay(date); });
    $('#exclude').addEventListener('change', e => { day(date).exclude = e.target.checked; saveDay(date); render(); });
    $('#tags').addEventListener('click', e => {
      const b = e.target.closest('[data-tag]'); if (!b) return;
      const dd = day(date); dd.tags = dd.tags || []; const t = b.dataset.tag;
      dd.tags = dd.tags.includes(t) ? dd.tags.filter(x => x !== t) : dd.tags.concat(t);
      saveDay(date); render();
    });
    $('#note').addEventListener('input', debounce(e => { day(date).note = e.target.value; saveDay(date); }, 500));
    $('#bleed').addEventListener('click', e => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      const before = A.cycleStarts(state.days, state.settings).includes(date);
      day(date).bleeding = b.dataset.v;
      saveDay(date);
      const after = A.cycleStarts(state.days, state.settings).includes(date);
      if (!before && after) toast('Neuer Zyklus beginnt an diesem Tag');
      render();
    });
    $('#cycleBtn').onclick = () => {
      const s = state.settings;
      if (isStart) { s.manualStarts = s.manualStarts.filter(x => x !== date); if (!s.removedStarts.includes(date)) s.removedStarts.push(date); toast('Zyklusbeginn entfernt'); }
      else { s.removedStarts = s.removedStarts.filter(x => x !== date); if (!s.manualStarts.includes(date)) s.manualStarts.push(date); toast('Neuer Zyklus ab diesem Tag'); }
      saveSettings(); render();
    };
    $('#mucus').addEventListener('click', e => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      const dd = day(date); dd.mucus = dd.mucus === b.dataset.v ? null : b.dataset.v;
      saveDay(date); render();
    });
    $('#sexP').onclick = () => { const dd = day(date); dd.sexP = !dd.sexP; saveDay(date); render(); };
    $('#sexU').onclick = () => { const dd = day(date); dd.sexU = !dd.sexU; saveDay(date); render(); };
  }

  // ---------- Kalender ----------
  function legendHTML() {
    return `<div class="legend">
      <span><i class="sw" style="background:var(--u1)"></i>unfruchtbar (Anfang)</span>
      <span><i class="sw" style="background:var(--f)"></i>fruchtbar</span>
      <span><i class="sw" style="background:var(--abends)"></i>ab abends unfruchtbar</span>
      <span><i class="sw" style="background:var(--u2)"></i>unfruchtbar (nach Eisprung)</span>
      <span>${dropSVG('mittel')}Blutung (heller = schwächer, leer = Schmierblutung)</span>
      <span>${ovuSVG()}wahrscheinlicher Eisprung</span>
      <span>${heartSVG(true)}GV ungeschützt</span>
      <span>${heartSVG(false)}GV geschützt</span>
      <span><b style="color:var(--blood);font-size:11px">ZT 1</b>&nbsp;Zyklusbeginn</span>
    </div>`;
  }
  function renderKalender() {
    const [y, m] = state.calMonth.split('-').map(Number);
    const first = `${y}-${pad(m)}-01`;
    const offset = (parts(first).wd + 6) % 7; // Montag zuerst
    const start = A.addDays(first, -offset);
    const today = todayStr();
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = A.addDays(start, i);
      if (i >= 35 && d.slice(0, 7) !== state.calMonth) break;
      const x = state.index[d]; const dd = state.days[d] || {};
      const ph = x && x.ev.phase[d];
      const icons = dropSVG(dd.bleeding) + (inOvu(d) ? ovuSVG() : '') + (dd.sexU ? heartSVG(true) : dd.sexP ? heartSVG(false) : '');
      cells += `<div class="cell ${d.slice(0, 7) !== state.calMonth ? 'out' : ''} ${d === today ? 'today' : ''} ${ph ? 'ph-' + ph : ''}" data-d="${d}">
        <span class="num">${parts(d).t}</span>${x ? `<span class="cd ${x.cd === 1 ? 'start' : ''}">ZT ${x.cd}</span>` : ''}
        <div class="icons">${icons}</div></div>`;
    }
    view.innerHTML = `<div class="card">
      <div class="calhead"><button class="iconbtn" id="pm">‹</button><strong>${MON[m - 1]} ${y}</strong><button class="iconbtn" id="nm">›</button></div>
      <div class="calgrid">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(w => `<div class="wd">${w}</div>`).join('')}${cells}</div>
      ${legendHTML()}
      <div class="hint">Tippe auf einen Tag, um ihn anzusehen oder zu ändern.</div>
      ${state.calMonth !== today.slice(0, 7) ? '<div style="margin-top:10px"><button class="btn small secondary" id="tm">Zum aktuellen Monat</button></div>' : ''}
    </div>`;
    const shift = n => { const dt = new Date(Date.UTC(y, m - 1 + n, 1)); state.calMonth = dt.toISOString().slice(0, 7); render(); };
    $('#pm').onclick = () => shift(-1);
    $('#nm').onclick = () => shift(1);
    if ($('#tm')) $('#tm').onclick = () => { state.calMonth = today.slice(0, 7); render(); };
    view.querySelector('.calgrid').addEventListener('click', e => {
      const c = e.target.closest('[data-d]'); if (!c) return;
      if (c.dataset.d > today) { toast('Zukünftige Tage können nicht eingetragen werden'); return; }
      state.curDate = c.dataset.d; setTab('heute');
    });
  }

  // ---------- Kurve ----------
  function chartSVG(ev) {
    const cy = ev.cycle, T = ev.temp, M = ev.mucus;
    const dates = cy.dates;
    const n = dates.length;
    const W = 30, L = 46, R = 14;
    const top = 44, H = 230, bottom = top + H;
    const yM = bottom + 22, yPeak = bottom + 42, yB = bottom + 60, yS = bottom + 78, yPh = bottom + 90, total = yPh + 16;
    const width = L + n * W + R;
    const xs = i => L + i * W + W / 2;
    const all = dates.map(d => state.days[d]).filter(d => d && d.temp != null).map(d => d.temp);
    let lo = all.length ? Math.min(...all) : 36.3, hi = all.length ? Math.max(...all) : 36.9;
    let minT = Math.floor((lo - 0.05) * 20) / 20, maxT = Math.ceil((hi + 0.05) * 20) / 20;
    while (maxT - minT < 0.6) { minT -= 0.05; maxT += 0.05; }
    minT = Math.round(minT * 100) / 100; maxT = Math.round(maxT * 100) / 100;
    const y = v => top + (maxT - v) / (maxT - minT) * H;
    const idx = {}; dates.forEach((d, i) => { idx[d] = i; });
    let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${total}" font-family="-apple-system,Segoe UI,Roboto,sans-serif">`;
    let ax = `<svg class="yaxis" xmlns="http://www.w3.org/2000/svg" width="${L}" height="${total}" font-family="-apple-system,Segoe UI,Roboto,sans-serif"><rect width="${L}" height="${total}" fill="#fff" opacity="0.94"/><text x="4" y="16" font-size="10" fill="#7b7380">ZT</text>`;
    // Phasenband und Tagesspalten
    dates.forEach((d, i) => {
      const ph = ev.phase[d];
      const col = { u1: '#e2f1e0', f: '#fbe3e3', abends: '#fbefc9', u2: '#dcebf7' }[ph];
      if (col) s += `<rect x="${L + i * W + 1}" y="${yPh}" width="${W - 2}" height="10" rx="3" fill="${col}"/>`;
      s += `<line x1="${L + i * W}" y1="${top}" x2="${L + i * W}" y2="${bottom}" stroke="#f1eef0"/>`;
      const p = parts(d);
      s += `<text x="${xs(i)}" y="16" font-size="11" text-anchor="middle" fill="${i === 0 ? '#c0392b' : '#2b2530'}" font-weight="600">${i + 1}</text>`;
      s += `<text x="${xs(i)}" y="30" font-size="9" text-anchor="middle" fill="#7b7380">${pad(p.t)}.${pad(p.m)}</text>`;
    });
    // Eisprung-Zeitraum
    if (ev.ovu) {
      const a = idx[ev.ovu.from], b = idx[ev.ovu.to];
      const i0 = a != null ? a : (ev.ovu.from < dates[0] ? 0 : null), i1 = b != null ? b : (ev.ovu.to > dates[n - 1] ? n - 1 : null);
      if (i0 != null && i1 != null) {
        s += `<rect x="${L + i0 * W}" y="${top}" width="${(i1 - i0 + 1) * W}" height="${H}" fill="#8e44ad" opacity="0.1"/>`;
        s += `<text x="${L + (i0 + i1 + 1) / 2 * W}" y="${top + 12}" font-size="10" text-anchor="middle" fill="#6c2f86" font-weight="600">Eisprung</text>`;
      }
    }
    // Raster
    for (let v = minT; v <= maxT + 0.001; v = Math.round((v + 0.05) * 100) / 100) {
      const major = Math.round(v * 100) % 10 === 0;
      s += `<line x1="${L}" y1="${y(v)}" x2="${width - R}" y2="${y(v)}" stroke="${major ? '#e2dce0' : '#f3f0f2'}"/>`;
      if (major) ax += `<text x="${L - 6}" y="${y(v) + 4}" font-size="10.5" text-anchor="end" fill="#7b7380">${fmtT(v)}</text>`;
    }
    ax += `<text x="4" y="${top - 6}" font-size="10" fill="#7b7380">°C</text>`;
    // Hilfslinie
    if (T.coverline != null) {
      const i0 = idx[T.lowDates[0]];
      const endD = T.doneDate || dates[n - 1];
      const i1 = idx[endD];
      s += `<line x1="${xs(i0) - 8}" y1="${y(T.coverline)}" x2="${xs(i1) + 8}" y2="${y(T.coverline)}" stroke="#c0392b" stroke-width="1.5" stroke-dasharray="5 4"/>`;
      s += `<text x="${xs(i1) + 8}" y="${y(T.coverline) + 13}" font-size="10" text-anchor="end" fill="#c0392b">Hilfslinie ${fmtT(T.coverline)}</text>`;
    }
    // Linien zwischen gültigen Werten
    const valid = T.vals.map(v => ({ i: idx[v.date], t: v.v / 100 }));
    for (let k = 1; k < valid.length; k++) {
      const a = valid[k - 1], b = valid[k];
      s += `<line x1="${xs(a.i)}" y1="${y(a.t)}" x2="${xs(b.i)}" y2="${y(b.t)}" stroke="#7a4e8c" stroke-width="2" ${b.i - a.i > 1 ? 'stroke-dasharray="4 4" opacity="0.6"' : ''}/>`;
    }
    // Punkte
    const lowSet = new Set(T.lowDates || []);
    const higher = {}; (T.higher || []).forEach((h, k) => { higher[h.date] = k + 1; });
    dates.forEach((d, i) => {
      const dd = state.days[d];
      if (!dd || dd.temp == null) return;
      const cx = xs(i), cyy = y(dd.temp);
      if (dd.exclude) { s += `<circle cx="${cx}" cy="${cyy}" r="4.5" fill="#fff" stroke="#aaa" stroke-width="1.5"/>`; return; }
      if (lowSet.has(d)) s += `<circle cx="${cx}" cy="${cyy}" r="8" fill="none" stroke="#3f8fd2" stroke-width="1.5"/>`;
      s += `<circle cx="${cx}" cy="${cyy}" r="4.5" fill="#7a4e8c"/>`;
      if (higher[d]) s += `<text x="${cx}" y="${cyy - 10}" font-size="11" font-weight="700" text-anchor="middle" fill="#c0392b">${higher[d]}</text>`;
      if (T.ignored && T.ignored.date === d) s += `<text x="${cx}" y="${cyy + 18}" font-size="10" text-anchor="middle" fill="#c0392b">zählt nicht</text>`;
    });
    // Schleimzeile
    ax += `<text x="3" y="${yM + 4}" font-size="9.5" fill="#7b7380">Schleim</text>`;
    dates.forEach((d, i) => {
      const dd = state.days[d];
      if (dd && dd.mucus) {
        s += `<circle cx="${xs(i)}" cy="${yM}" r="11" fill="${MUCUS_COL[dd.mucus]}"/>`;
        s += `<text x="${xs(i)}" y="${yM + 4}" font-size="${dd.mucus === 'S+' ? 10 : 11}" font-weight="700" text-anchor="middle" fill="#fff">${A.MUCUS_LABEL[dd.mucus]}</text>`;
      }
    });
    if (M.peakDate && idx[M.peakDate] != null) {
      s += `<text x="${xs(idx[M.peakDate])}" y="${yPeak}" font-size="11" font-weight="700" text-anchor="middle" fill="#1d4f91">H</text>`;
      (M.followDates || []).forEach((d, k) => { if (idx[d] != null) s += `<text x="${xs(idx[d])}" y="${yPeak}" font-size="10.5" text-anchor="middle" fill="#1d4f91">${k + 1}</text>`; });
    }
    // Blutung und GV
    ax += `<text x="3" y="${yB + 4}" font-size="9.5" fill="#7b7380">Blutung</text><text x="3" y="${yS + 4}" font-size="9.5" fill="#7b7380">GV</text>`;
    dates.forEach((d, i) => {
      const dd = state.days[d]; if (!dd) return;
      if (dd.bleeding && dd.bleeding !== 'keine') s += `<g transform="translate(${xs(i) - 7},${yB - 7}) scale(0.875)">${dropSVG(dd.bleeding).replace(/<svg[^>]*>|<\/svg>/g, '')}</g>`;
      if (dd.sexP || dd.sexU) s += `<g transform="translate(${xs(i) - 7},${yS - 7}) scale(0.875)">${heartSVG(!!dd.sexU).replace(/<svg[^>]*>|<\/svg>/g, '')}</g>`;
    });
    ax += `<text x="3" y="${yPh + 9}" font-size="9.5" fill="#7b7380">Phase</text></svg>`;
    s += '</svg>';
    return { svg: s, axis: ax };
  }

  function summaryHTML(ev) {
    const cy = ev.cycle, T = ev.temp, M = ev.mucus;
    const cdOf = d => cy.dates.indexOf(d) + 1;
    const lines = [];
    lines.push(`<p><b>Zyklus ${cy.nr}:</b> ${fmtMid(cy.start)} – ${cy.closed ? fmtMid(cy.end) + ` (${cy.dates.length} Tage)` : 'läuft (' + cy.dates.length + ' Tage bisher)'}</p>`);
    lines.push(`<p><b>Zyklusanfang:</b> ${esc(ev.startRule)} ${ev.infertileStartUntil > 0 ? `Unfruchtbar bis einschließlich ZT ${ev.infertileStartUntil}.` : ''}${ev.lastInfertile > ev.infertileStartUntil ? ' Wegen Schleimbeobachtung früher beendet.' : ''}</p>`);
    if (T.status === 'done') lines.push(`<p><b>Temperatur:</b> Erste höhere Messung am ${fmtMid(T.ehm.date)} (ZT ${T.ehm.cd}), Hilfslinie ${fmtT(T.coverline)} °C. Abgeschlossen nach der ${T.rule === 'Grundregel' ? 'Grundregel' : T.rule} am ${fmtMid(T.doneDate)} (ZT ${cdOf(T.doneDate)}) abends.</p>`);
    else if (T.status === 'pending') lines.push(`<p><b>Temperatur:</b> Mögliche erste höhere Messung am ${fmtMid(T.ehm.date)} (ZT ${T.ehm.cd}), Hilfslinie ${fmtT(T.coverline)} °C. Weitere Messungen abwarten.</p>`);
    else lines.push(`<p><b>Temperatur:</b> Noch kein Anstieg erkennbar${T.vals.length < 7 ? ' (mindestens 7 gültige Messungen nötig)' : ''}.</p>`);
    if (M.status === 'done') lines.push(`<p><b>Schleim:</b> Höhepunkt (${M.peakLabel}) am ${fmtMid(M.peakDate)} (ZT ${cdOf(M.peakDate)}), abgeschlossen am ${fmtMid(M.doneDate)} abends.</p>`);
    else if (M.status === 'pending') lines.push(`<p><b>Schleim:</b> Möglicher Höhepunkt (${M.peakLabel}) am ${fmtMid(M.peakDate)}. Es braucht drei Folgetage mit schlechterer Qualität.${M.missing && M.missing.length ? ' Fehlende Beobachtung: ' + M.missing.map(fmtMid).join(', ') + '.' : ''}</p>`);
    else if (M.status === 'keinHoehepunkt') lines.push('<p><b>Schleim:</b> Noch kein S oder S+ beobachtet.</p>');
    else lines.push('<p><b>Schleim:</b> Keine Beobachtungen eingetragen.</p>');
    lines.push(`<p>${esc(ev.doubleNote)}${ev.infertileFrom ? ` <span class="ok">Unfruchtbar ab ${fmtMid(ev.infertileFrom)} (ZT ${cdOf(ev.infertileFrom)}) abends.</span>` : ''}</p>`);
    if (ev.ovu) lines.push(`<p><b>Eisprung:</b> wahrscheinlich ${ev.ovu.from === ev.ovu.to ? 'am ' + fmtMid(ev.ovu.from) : 'zwischen ' + fmtMid(ev.ovu.from) + ' und ' + fmtMid(ev.ovu.to)} (${esc(ev.ovu.basis)}).</p>`);
    return lines.join('');
  }

  function renderKurve() {
    const evs = state.evals;
    if (!evs.length) { view.innerHTML = '<div class="card empty">Noch kein Zyklus vorhanden.<br>Trage im Tageseintrag den ersten Tag deiner Regelblutung ein.</div>'; return; }
    if (state.curveIdx == null || state.curveIdx >= evs.length) state.curveIdx = evs.length - 1;
    const ev = evs[state.curveIdx];
    const note = (state.settings.cycleNotes || {})[ev.cycle.start] || '';
    view.innerHTML = `
      <div class="cyclesel">
        <button class="iconbtn" id="pc" ${state.curveIdx === 0 ? 'disabled style="opacity:.3"' : ''}>‹</button>
        <select id="csel">${evs.map((e, i) => `<option value="${i}" ${i === state.curveIdx ? 'selected' : ''}>Zyklus ${e.cycle.nr} · ${fmtMid(e.cycle.start)} – ${e.cycle.closed ? fmtMid(e.cycle.end) : 'heute'}</option>`).join('')}</select>
        <button class="iconbtn" id="nc" ${state.curveIdx === evs.length - 1 ? 'disabled style="opacity:.3"' : ''}>›</button>
      </div>
      ${(c => `<div class="chartbox"><div class="chartwrap" id="cw">${c.svg}</div>${c.axis}</div>`)(chartSVG(ev))}
      <div class="legend">
        <span><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="4" fill="#7a4e8c"/></svg>Messwert</span>
        <span><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="4" fill="#fff" stroke="#aaa" stroke-width="1.5"/></svg>ausgeklammert</span>
        <span><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="none" stroke="#3f8fd2" stroke-width="1.5"/></svg>6 niedrige Werte</span>
        <span><svg viewBox="0 0 16 16"><line x1="1" y1="8" x2="15" y2="8" stroke="#c0392b" stroke-width="1.5" stroke-dasharray="4 3"/></svg>Hilfslinie</span>
        <span><b style="color:#c0392b">1 2 3</b>&nbsp;höhere Messungen</span>
        <span><b style="color:#1d4f91">H 1 2 3</b>&nbsp;Schleimhöhepunkt und Folgetage</span>
        <span><i class="sw" style="background:#e8dcef"></i>Eisprung-Zeitraum</span>
        ${MUCUS.map(m => `<span><span class="mbadge ${m.cls}" style="min-width:20px;height:20px;font-size:11px">${m.label}</span>${esc(m.text)}</span>`).join('')}
      </div>
      <div class="legend" style="margin-top:6px">
        <span><i class="sw" style="background:var(--u1)"></i>unfruchtbar (Anfang)</span><span><i class="sw" style="background:var(--f)"></i>fruchtbar</span>
        <span><i class="sw" style="background:var(--abends)"></i>ab abends unfruchtbar</span><span><i class="sw" style="background:var(--u2)"></i>unfruchtbar (nach Eisprung)</span>
      </div>
      <div class="card summary" style="margin-top:12px"><h2>Auswertung</h2>${summaryHTML(ev)}</div>
      <div class="card"><h2>Notizen zum Zyklus</h2><textarea id="cnote" placeholder="z. B. Urlaub, Medikamente, Thermometer gewechselt">${esc(note)}</textarea></div>`;
    const cw = $('#cw'); cw.scrollLeft = cw.scrollWidth;
    $('#csel').onchange = e => { state.curveIdx = Number(e.target.value); render(); };
    $('#pc').onclick = () => { if (state.curveIdx > 0) { state.curveIdx--; render(); } };
    $('#nc').onclick = () => { if (state.curveIdx < evs.length - 1) { state.curveIdx++; render(); } };
    $('#cnote').addEventListener('input', debounce(e => {
      state.settings.cycleNotes = state.settings.cycleNotes || {};
      if (e.target.value) state.settings.cycleNotes[ev.cycle.start] = e.target.value; else delete state.settings.cycleNotes[ev.cycle.start];
      saveSettings();
    }, 500));
  }

  // ---------- Info ----------
  function renderInfo() {
    const st = A.stats(state.evals);
    const v = x => x == null ? '–' : String(x).replace('.', ',');
    view.innerHTML = `
      <div class="card"><h2>Wichtig</h2><p style="margin:0">Diese App ist eine Rechenhilfe und <b>kein zertifiziertes Verhütungsmittel</b>. Wer die Methode zur Verhütung nutzt, sollte sie mit Buch oder Kurs lernen und jede Auswertung selbst nachvollziehen.</p></div>
      <div class="card"><h2>Statistik</h2><div class="stat">
        <span>Erfasste Zyklen</span><b>${st.count}</b>
        <span>Abgeschlossene Zyklen</span><b>${st.closed}</b>
        <span>Zykluslänge (kürzeste / längste)</span><b>${v(st.minLen)} / ${v(st.maxLen)} Tage</b>
        <span>Zykluslänge im Schnitt</span><b>${v(st.avgLen)} Tage</b>
        <span>Zyklen mit Temperaturanstieg</span><b>${st.evaluated}</b>
        <span>Frühester erster höherer Wert</span><b>${st.earliestEhm ? 'ZT ' + st.earliestEhm : '–'}</b>
        <span>Hochlage im Schnitt</span><b>${v(st.avgLuteal)} Tage</b>
      </div></div>
      <div class="card info-text"><h2>So wertet die App aus</h2>
        <h3>Zyklus</h3>
        <p>Zyklustag 1 ist der erste Tag mit Regelblutung (leicht, mittel oder stark). Ein neuer Zyklus beginnt automatisch, wenn eine Regelblutung eingetragen wird und an den beiden Tagen davor keine war. Schmierblutung zählt nicht. Im Tageseintrag lässt sich der Beginn von Hand setzen oder entfernen.</p>
        <h3>Temperatur</h3>
        <ul>
          <li>Gesucht werden drei aufeinanderfolgende Messungen, die alle höher sind als die sechs Messungen davor.</li>
          <li>Die <b>Hilfslinie</b> liegt auf dem höchsten dieser sechs Werte.</li>
          <li><b>Grundregel:</b> Die dritte höhere Messung liegt mindestens 0,20 °C über der Hilfslinie. Dann ist die Auswertung am Abend dieses Tages abgeschlossen.</li>
          <li><b>1. Ausnahmeregel:</b> Liegt die dritte Messung weniger als 0,20 °C darüber, wird ein vierter Wert abgewartet, der nur über der Hilfslinie liegen muss.</li>
          <li><b>2. Ausnahmeregel:</b> Fällt die zweite oder dritte höhere Messung auf oder unter die Hilfslinie, zählt sie nicht. Dann braucht es einen weiteren Wert mindestens 0,20 °C über der Hilfslinie.</li>
          <li>Beide Ausnahmeregeln werden nie kombiniert. Ausgeklammerte und fehlende Werte werden übersprungen.</li>
        </ul>
        <h3>Zervixschleim</h3>
        <p>Der <b>Höhepunkt</b> ist der letzte Tag mit der besten Qualität im Zyklus (S+, oder S, wenn kein S+ auftrat). Er ist bestätigt, wenn drei Tage mit schlechterer Qualität folgen. Tritt die beste Qualität in dieser Zeit wieder auf, verschiebt sich der Höhepunkt.</p>
        <table class="info"><tr><th></th><th>Gefühl</th><th>Aussehen</th></tr>
          <tr><td><span class="mbadge m-t">t</span></td><td>trocken, rau, juckend</td><td>nichts</td></tr>
          <tr><td><span class="mbadge m-o">ø</span></td><td>nichts gefühlt</td><td>nichts</td></tr>
          <tr><td><span class="mbadge m-f">f</span></td><td>feucht</td><td>nichts</td></tr>
          <tr><td><span class="mbadge m-S">S</span></td><td>feucht oder nichts</td><td>dicklich, weißlich, trüb, cremig, klumpig, nicht dehnbar</td></tr>
          <tr><td><span class="mbadge m-Sp">S+</span></td><td>nass, glitschig, rutschig</td><td>glasig, durchsichtig, dehnbar wie rohes Eiweiß</td></tr>
        </table>
        <p>Gefühl und Aussehen werden zusammen bewertet, die höhere Kategorie zählt. Eingetragen wird abends die beste Beobachtung des Tages.</p>
        <h3>Unfruchtbare Tage</h3>
        <ul>
          <li><b>Nach dem Eisprung (Doppelkontrolle):</b> unfruchtbar ab dem Abend des Tages, an dem Temperatur <i>und</i> Schleim ausgewertet sind. Es gilt die spätere der beiden Auswertungen.</li>
          <li><b>Zyklusanfang, 5-Tage-Regel:</b> Die ersten 5 Zyklustage gelten als unfruchtbar, wenn der Vorzyklus einen Temperaturanstieg hatte.</li>
          <li><b>Minus-8-Regel:</b> Nach 12 Zyklen mit Temperaturanstieg gilt: frühester erster höherer Wert minus 8 ergibt den letzten unfruchtbaren Tag. Gab es schon vorher einen Anstieg an ZT 12 oder früher, gilt diese Regel sofort.</li>
          <li>Sobald am Zyklusanfang f, S oder S+ auftritt, beginnt die fruchtbare Zeit sofort.</li>
        </ul>
        <h3>Eisprung</h3>
        <p>Der Eisprung lässt sich nicht auf den Tag genau bestimmen. Die App zeigt den Zeitraum Schleimhöhepunkt ± 2 Tage. Ohne Schleimbeobachtungen markiert sie den Tag vor der ersten höheren Messung als Schätzung.</p>
        <h3>Richtig messen</h3>
        <ul>
          <li>Morgens direkt nach dem Aufwachen messen, vor dem Aufstehen, möglichst zur gleichen Zeit.</li>
          <li>Messort und Thermometer innerhalb eines Zyklus nicht wechseln.</li>
          <li>Gestörte Werte (Krankheit, wenig Schlaf, Alkohol, späte Messung) ausklammern.</li>
        </ul>
      </div>`;
  }

  // ---------- Einstellungen ----------
  function renderSettings() {
    const s = state.settings;
    view.innerHTML = `
      <div class="card"><h2>Messung</h2>
        <label class="field">Messort<select class="text" id="messort">${['oral', 'vaginal', 'anal'].map(m => `<option ${s.messort === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
      </div>
      <div class="card"><h2>Eigene Besonderheiten</h2>
        <div class="taglist">${(s.customTags || []).map((t, i) => `<span class="chip">${esc(t)}<button data-i="${i}" aria-label="entfernen">✕</button></span>`).join('') || '<span class="hint" style="margin:0">Noch keine eigenen Tags.</span>'}</div>
        <div class="row" style="align-items:center"><input class="text" id="newTag" placeholder="z. B. Kopfschmerzen"><button class="btn small" id="addTag">Hinzufügen</button></div>
        <div class="hint">Standard: ${esc(DEFAULT_TAGS.join(', '))}</div>
      </div>
      <div class="card"><h2>Datensicherung</h2>
        <p style="margin-top:0">Deine Daten liegen nur auf diesem Gerät. Sichere sie regelmäßig als Datei, zum Beispiel in deiner Cloud oder per Mail an dich selbst.</p>
        <div class="row"><button class="btn" id="expJson">Sicherung exportieren</button><button class="btn secondary" id="expCsv">Als CSV (Excel)</button></div>
        <div class="row" style="margin-top:10px"><button class="btn secondary" id="impJson">Sicherung importieren</button></div>
        <div class="hint">Letzte Sicherung: ${s.lastBackup ? fmtLong(s.lastBackup.slice(0, 10)) : 'noch keine'} · ${Object.keys(state.days).length} Tage gespeichert</div>
      </div>
      <div class="card"><h2>Alle Daten löschen</h2>
        <p style="margin-top:0">Löscht alle Einträge und Einstellungen auf diesem Gerät. Das lässt sich nicht rückgängig machen.</p>
        <button class="btn danger" id="wipe">Alle Daten löschen</button>
      </div>
      <div class="hint" style="text-align:center">Kalender · Version 1.1</div>`;
    $('#messort').onchange = e => { s.messort = e.target.value; saveSettings(); toast('Messort gespeichert'); };
    $('#addTag').onclick = () => {
      const v = $('#newTag').value.trim(); if (!v) return;
      if (!DEFAULT_TAGS.includes(v) && !s.customTags.includes(v)) { s.customTags.push(v); saveSettings(); }
      render();
    };
    view.querySelector('.taglist').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; s.customTags.splice(Number(b.dataset.i), 1); saveSettings(); render(); });
    $('#expJson').onclick = exportJSON;
    $('#expCsv').onclick = exportCSV;
    $('#impJson').onclick = () => $('#importFile').click();
    $('#wipe').onclick = async () => {
      if (!confirm('Wirklich alle Daten auf diesem Gerät löschen? Das kann nicht rückgängig gemacht werden.')) return;
      await tx('days', 'readwrite', st => st.clear()); await tx('meta', 'readwrite', st => st.clear());
      state.days = {}; state.settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)); recompute(); toast('Alle Daten gelöscht'); render();
    };
  }

  // ---------- Export / Import ----------
  async function deliver(filename, content, type) {
    const blob = new Blob([content], { type });
    try {
      const file = new File([blob], filename, { type });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
        await navigator.share({ files: [file], title: filename });
        return true;
      }
    } catch (e) { if (e && e.name === 'AbortError') return false; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return true;
  }
  async function exportJSON() {
    const data = { app: 'zyklus', version: 1, exported: new Date().toISOString(), days: Object.values(state.days), settings: state.settings };
    const ok = await deliver(`kalender-sicherung-${todayStr()}.json`, JSON.stringify(data, null, 1), 'application/json');
    if (ok) { state.settings.lastBackup = new Date().toISOString(); saveSettings(); toast('Sicherung erstellt'); render(); }
  }
  function exportCSV() {
    const head = ['Datum', 'Zyklus', 'Zyklustag', 'Temperatur', 'Messzeit', 'ausgeklammert', 'Besonderheiten', 'Blutung', 'Schleim', 'GV geschützt', 'GV ungeschützt', 'Phase', 'Notiz'];
    const q = v => { const s = String(v == null ? '' : v); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const rows = Object.keys(state.days).sort().map(d => {
      const x = state.index[d], dd = state.days[d];
      return [d, x ? x.ev.cycle.nr : '', x ? x.cd : '', dd.temp != null ? fmtT(dd.temp) : '', dd.time || '', dd.exclude ? 'ja' : '', (dd.tags || []).join(', '), dd.bleeding && dd.bleeding !== 'keine' ? dd.bleeding : '', dd.mucus ? A.MUCUS_LABEL[dd.mucus] : '', dd.sexP ? 'ja' : '', dd.sexU ? 'ja' : '', x && x.ev.phase[d] ? PHASE_SHORT[x.ev.phase[d]] : '', dd.note || ''].map(q).join(';');
    });
    deliver(`kalender-${todayStr()}.csv`, '﻿' + [head.join(';')].concat(rows).join('\r\n'), 'text/csv');
  }
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.app !== 'zyklus' || !Array.isArray(data.days)) throw new Error('format');
      if (!confirm(`Sicherung vom ${data.exported ? fmtLong(data.exported.slice(0, 10)) : '?'} mit ${data.days.length} Tagen importieren? Die aktuellen Daten auf diesem Gerät werden ersetzt.`)) return;
      await tx('days', 'readwrite', st => st.clear());
      state.days = {};
      await tx('days', 'readwrite', st => { data.days.forEach(d => { if (d && /^\d{4}-\d{2}-\d{2}$/.test(d.date)) { st.put(d); state.days[d.date] = d; } }); });
      state.settings = Object.assign({}, DEFAULT_SETTINGS, data.settings || {});
      await saveSettings();
      toast('Sicherung importiert'); render();
    } catch (err) { alert('Die Datei konnte nicht gelesen werden. Bitte eine Sicherung aus dieser App wählen.'); }
  });

  // ---------- Start ----------
  document.querySelectorAll('nav.tabs button').forEach(b => { b.onclick = () => { if (b.dataset.tab === 'heute' && state.tab !== 'heute') state.curDate = state.curDate || todayStr(); setTab(b.dataset.tab); }; });
  $('#settingsBtn').onclick = () => { document.querySelectorAll('nav.tabs button').forEach(b => b.classList.remove('active')); state.tab = 'settings'; render(); };
  // Beim Zurückkehren in die App auf heute springen, wenn ein neuer Tag begonnen hat
  let lastToday = todayStr();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && todayStr() !== lastToday) { lastToday = todayStr(); state.curDate = lastToday; recompute(); render(); }
  });

  load().then(() => { recompute(); render(); }).catch(err => {
    view.innerHTML = `<div class="card">Der Speicher konnte nicht geöffnet werden (${esc(err && err.message)}). Im privaten Modus des Browsers funktioniert die App nicht.</div>`;
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();

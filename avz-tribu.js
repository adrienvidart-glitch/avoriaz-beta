/* Avoriaz v10 · La Tribu · interface
 * Awards du soir, défis et badges, mission secrète, statistiques insolites, bilan.
 * Lit et écrit uniquement par AvzTribu (avz-tribu-data.js).
 */
(function () {
  'use strict';
  const D = window.AvzTribu, Cloud = window.AvzCloud;
  if (!D || !Cloud) return;
  const $ = id => document.getElementById(id);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const s = n => (n > 1 ? 's' : '');
  const TZ = 'Europe/Paris';
  function hm(iso) {
    const p = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
    const h = +p.find(x => x.type === 'hour').value, m = p.find(x => x.type === 'minute').value;
    return h + ' h' + (m === '00' ? '' : ' ' + m);
  }
  function hhmm(iso) { return new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)); }
  function dlabel(day, long) {
    const d = new Date(String(day).slice(0, 10) + 'T12:00:00Z');
    return new Intl.DateTimeFormat('fr-FR', long ? { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' } : { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d).replace(/\.$/, '');
  }
  function parisToday() { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  const AW = {}; D.AWARDS.forEach(a => { AW[a.k] = a; });
  const WA = txt => 'https://wa.me/?text=' + encodeURIComponent(txt);

  // ---------- état ----------
  const T = {
    panel: LS.get('avz10-tribu-panel', 'awards'),
    base: null, aw: null, results: {}, resDay: null, week: null, cere: null,
    defis: null, who: null, mis: null, rev: {}, cnt: null, voter: null,
    off: false, busy: new Set(), seenStep: LS.get('avz10-tribu-step', 0), openMission: new Set()
  };
  const view = () => $('v-tribu');
  const visible = () => view() && !view().hidden;
  const me = () => D.membership();
  const person = id => (T.base && T.base.people.find(p => p.id === id)) || null;
  const pname = id => { const p = person(id); return p ? p.display_name : '?'; };
  function minorsOf(uid) {
    if (!T.base) return [];
    return T.base.guards.filter(g => g.guardian_id === uid).map(g => person(g.child_id)).filter(p => p && p.is_minor);
  }
  function dayIdOf(day) { const d = T.base && T.base.days.find(x => x.day === day); return d ? d.id : null; }

  // ---------- messages ----------
  function toast(txt) {
    const t = $('ctoast'); if (!t) return;
    t.textContent = txt; t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 3200);
  }
  // Ticket de session : pris avant chaque opération, vérifié après chaque await. Une réponse
  // arrivée après un changement de profil n'écrit rien et n'affiche rien (pas même un message).
  const tk = () => Cloud.ticket();
  const live = t => Cloud.valid(t);
  const isObs = e => !!(e && e.code === 'OBSOLETE');
  const chk = t => { if (!live(t)) throw Cloud.OBSOLETE(); };
  const fail = e => { if (!isObs(e)) toast((e && e.message) || 'Une erreur inattendue est survenue.'); };

  // ---------- porte d'entrée : onglet visible seulement si le séjour partagé est configuré ----------
  function gate() {
    const st = Cloud.state(), tab = document.querySelector('.tabs button[data-v=tribu]');
    if (!st.configured) {
      if (tab) tab.hidden = true;
      if (visible()) { const b = document.querySelector('.tabs button[data-v=meteo]'); if (b) b.click(); }
      return 'off';
    }
    if (tab) tab.hidden = false;
    const m = st.membership, inst = D.installed();
    const g = $('tbGate'), main = $('tbMain');
    if (!m) {
      g.innerHTML = '<p>La Tribu se joue à plusieurs : votes du soir, badges, missions secrètes. Reliez d’abord ce téléphone à votre profil avec le code reçu en message privé.</p><div class="acts"><button type="button" class="go" data-a="goGroupe">Aller à l’onglet Groupe</button></div>';
      g.hidden = false; main.hidden = true; return 'join';
    }
    if (inst === false) {
      g.innerHTML = m.is_admin
        ? '<p>La Tribu n’est pas encore installée sur le séjour. Exécutez le script SQL 005 dans Supabase, puis revenez ici.</p>'
        : '<p>La Tribu arrive bientôt : l’administrateur doit encore l’installer.</p>';
      g.hidden = false; main.hidden = true; return 'missing';
    }
    g.hidden = true; main.hidden = false;
    return 'ok';
  }

  // ---------- chargement ----------
  async function load(what) {
    if (gate() !== 'ok') return;
    const t = tk(), jobs = [];
    const p = what || T.panel;
    jobs.push(D.base().then(r => { chk(t); T.base = r.data; T.off = T.off || r.fromCache; }));
    if (p === 'awards' || p === 'bilan') jobs.push(loadAwards(t));
    if (p === 'defis' || p === 'bilan') jobs.push(D.challenges().then(r => { chk(t); T.defis = r.data; mark(r); }));
    if (p === 'mission') jobs.push(loadMission(t));
    if (p === 'compteurs' || p === 'bilan') jobs.push(D.counters().then(r => { chk(t); T.cnt = r.data; mark(r); }));
    T.off = false;
    const res = await Promise.allSettled(jobs);
    if (!live(t)) return;
    const bad = res.find(r => r.status === 'rejected' && !isObs(r.reason));
    if (bad && bad.reason && bad.reason.code === 'NON_INSTALLE') { await D.check(); if (live(t)) gate(); return; }
    render();
    if (bad && !T.off) showErr(bad.reason);
    schedule();
  }
  function mark(r) { if (r.fromCache) T.off = true; }
  function showErr(e) { const el = $('tbErr'); if (el) { el.textContent = (e && e.message) || ''; el.hidden = !el.textContent; } }
  async function loadAwards(t) {
    const r = await D.awardsToday(); chk(t); T.aw = r.data; mark(r);
    const w = await D.week(); chk(t); T.week = w.data; mark(w);
    const days = T.week.closed_days || [];
    if (!T.resDay || days.indexOf(T.resDay) < 0) T.resDay = days.length ? days[days.length - 1] : null;
    if (T.resDay && !T.results[T.resDay]) { const x = await D.results(T.resDay); chk(t); T.results[T.resDay] = x.data; mark(x); }
    const c = await D.ceremony(); chk(t); T.cere = c.data; mark(c);
  }
  async function loadMission(t) {
    const r = await D.missions(); chk(t); T.mis = r.data; mark(r);
    const today = T.mis.today, y = new Date(new Date(today + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);
    const a = await D.revealed(today); chk(t); T.rev[today] = a.data;
    try { const b = await D.revealed(y); chk(t); T.rev[y] = b.data; } catch (e) { if (isObs(e)) throw e; }
  }

  // Prochains changements d'état à l'heure près (ouverture, clôture, révélation).
  function schedule() {
    clearTimeout(schedule.h);
    const now = Date.now(), times = [];
    if (T.aw && T.aw.today && T.aw.today.in_stay) [T.aw.today.opens_at, T.aw.today.closes_at].forEach(t => times.push(Date.parse(t)));
    if (T.mis && T.mis.reveal_at) times.push(Date.parse(T.mis.reveal_at));
    const next = times.filter(t => t > now).sort((a, b) => a - b)[0];
    const wait = Math.min(next ? next - now + 1500 : 6e4, 6e4);
    schedule.h = setTimeout(() => { if (visible() && document.visibilityState === 'visible') load(); else schedule(); }, Math.max(2000, wait));
  }

  // ---------- rendu ----------
  function render() {
    if (gate() !== 'ok') return;
    document.querySelectorAll('#tbNav button').forEach(b => { b.setAttribute('aria-selected', b.dataset.p === T.panel ? 'true' : 'false'); if (b.dataset.p === T.panel && render.last !== T.panel) b.scrollIntoView({ inline: 'nearest', block: 'nearest' }); });
    render.last = T.panel;
    document.querySelectorAll('.tbp').forEach(el => { el.hidden = el.dataset.p !== T.panel; });
    $('tbOff').hidden = !T.off;
    const q = D.queue().length; $('tbQueue').hidden = !q; $('tbQueue').textContent = q + ' saisie' + s(q) + ' en attente de réseau, envoyée' + s(q) + ' dès le retour de la connexion.';
    try {
      if (T.panel === 'awards') renderAwards();
      else if (T.panel === 'defis') renderDefis();
      else if (T.panel === 'mission') renderMission();
      else if (T.panel === 'compteurs') renderCompteurs();
      else if (T.panel === 'bilan') renderBilan();
    } catch (e) { console.error(e); }
  }
  const loading = '<p class="fine tbload">Chargement…</p>';

  // ===== AVORIAZ AWARDS =====
  function voterOptions() {
    const m = me(); if (!m) return [];
    return [{ id: m.participant_id, name: 'Moi' }].concat(minorsOf(m.participant_id).map(p => ({ id: p.id, name: p.display_name })));
  }
  function podium(cat, anim) {
    const a = AW[cat.category];
    const rk = cat.ranking || [];
    let html = '<div class="tbres"><div class="tbresh"><span class="tbi">' + a.icon + '</span><b>' + esc(a.name) + '</b></div>';
    if (!rk.length) return html + '<p class="fine tbnone">Aucun vote dans cette catégorie.</p></div>';
    const groups = []; rk.forEach(r => { const g = groups.find(x => x.rank === r.rank); if (g) g.names.push(r.name); else groups.push({ rank: r.rank, votes: r.votes, names: [r.name] }); });
    const top = groups.slice(0, 3), max = top[0].votes;
    const order = [top[1], top[0], top[2]], cls = ['p2', 'p1', 'p3'], h = [62, 100, 42];
    html += '<div class="tbpod' + (anim ? ' anim' : '') + '">';
    order.forEach((g, i) => {
      if (!g) { html += '<div class="pod ' + cls[i] + ' empty"></div>'; return; }
      const height = Math.max(28, Math.round(h[i] * (0.55 + 0.45 * g.votes / max)));
      html += '<div class="pod ' + cls[i] + '"><span class="pn">' + esc(g.names.join(' et ')) + '</span><span class="pv">' + g.votes + ' voix</span>'
        + '<i style="height:' + height + 'px"><em>' + (i === 1 ? a.icon : g.rank) + '</em></i></div>';
    });
    return html + '</div></div>';
  }
  function resultsText(day, r) {
    const lines = ['🏔️ Avoriaz Awards · ' + dlabel(day, true)];
    r.categories.forEach(c => {
      const a = AW[c.category], first = (c.ranking || []).filter(x => x.rank === 1);
      lines.push(a.icon + ' ' + a.name + ' : ' + (first.length ? first.map(x => x.name).join(' et ') + ' (' + first[0].votes + ' voix)' : 'personne ce soir'));
    });
    lines.push('', 'Votes secrets, résultats publics. Prochain vote demain à partir de 17 h !');
    return lines.join('\n');
  }
  const preview = () => '<ul class="tbprev">' + D.AWARDS.map(a => '<li><span>' + a.icon + '</span><div><b>' + esc(a.name) + '</b> <small>' + esc(a.sub) + '</small></div></li>').join('') + '</ul>';
  function renderAwards() {
    const el = $('tbAwards'); if (!T.aw) { el.innerHTML = loading; return; }
    const t = T.aw.today, m = me();
    let h = '';
    // Vote du soir
    h += '<div class="tbcard"><div class="tbtop"><b class="tbt">Le vote du soir</b>';
    if (!t.in_stay) {
      h += '</div><p>Les votes ont lieu chaque soir du séjour, à partir de 17 h. Les votes restent secrets, seuls les résultats sont publiés.</p>' + preview() + '</div>';
    } else {
      const st = t.state;
      h += '<span class="tbtag ' + st + '">' + ({ avant: 'Bientôt', ouvert: 'Ouvert', clos: 'Clos' })[st] + '</span></div>';
      if (st === 'avant') h += '<p>Ouverture à ' + hm(t.opens_at) + ', clôture à ' + hm(t.closes_at) + '. En attendant : skiez, observez, prenez des notes.</p>' + preview();
      else if (st === 'ouvert') h += '<p>Jusqu’à ' + hm(t.closes_at) + '. Un vote par catégorie, modifiable jusqu’à la clôture, jamais pour soi. Personne ne voit qui a voté pour qui.</p>';
      else h += '<p>Vote clos à ' + hm(t.closes_at) + '. Les résultats sont tombés, juste en dessous.</p>';
      if (st === 'ouvert') {
        const vo = voterOptions();
        if (!T.voter || !vo.some(v => v.id === T.voter)) T.voter = m.participant_id;
        if (vo.length > 1) h += '<div class="tbseg" role="group" aria-label="Voter pour">' + vo.map(v => '<button type="button" data-a="voter" data-id="' + v.id + '" aria-pressed="' + (v.id === T.voter) + '">' + esc(v.id === m.participant_id ? 'Mon vote' : 'Vote de ' + v.name) + '</button>').join('') + '</div>';
        const dayId = dayIdOf(t.today);
        const mine = {}; (T.aw.votes || []).forEach(v => { if (v.day_id === dayId && v.voter_id === T.voter) mine[v.category] = v.nominee_id; });
        const others = (T.base ? T.base.people : []).filter(p => p.id !== T.voter);
        const n = Object.keys(mine).length;
        h += '<div class="tbaws">' + D.AWARDS.map(a => {
          const cur = mine[a.k] || '';
          return '<label class="tbaw' + (cur ? ' done' : '') + '"><span class="tbi">' + a.icon + '</span><span class="tbawt"><b>' + esc(a.name) + '</b><small>' + esc(a.sub) + '</small>'
            + '<select data-a="vote" data-cat="' + a.k + '" aria-label="' + esc(a.name) + '"' + (T.busy.has('v' + a.k) ? ' disabled' : '') + '><option value="">' + (cur ? 'Retirer…' : 'Choisir quelqu’un…') + '</option>'
            + others.map(p => '<option value="' + p.id + '"' + (p.id === cur ? ' selected' : '') + '>' + esc(p.display_name) + '</option>').join('') + '</select>'
            + '<em>' + (cur ? '✓ Votre choix : ' + esc(pname(cur)) : '') + '</em></span></label>';
        }).join('') + '</div>';
        h += '<p class="fine">' + n + ' catégorie' + s(n) + ' sur 5. Rien n’oblige à tout remplir.</p>';
      }
      h += '</div>';
    }
    // Résultats
    const days = (T.week && T.week.closed_days) || [];
    h += '<h3 class="tbh">Les résultats</h3>';
    if (!days.length) h += '<p class="fine">Premiers résultats après la clôture du premier vote.</p>';
    else {
      if (days.length > 1) h += '<div class="tbchips">' + days.map(d => '<button type="button" data-a="resday" data-d="' + d + '" aria-pressed="' + (d === T.resDay) + '">' + esc(dlabel(d)) + '</button>').join('') + '</div>';
      const r = T.results[T.resDay];
      if (!r) h += loading;
      else {
        const anim = !renderAwards.seen || renderAwards.seen !== T.resDay;
        renderAwards.seen = T.resDay;
        h += '<p class="fine">' + esc(dlabel(T.resDay, true)) + '</p>' + r.categories.map(c => podium(c, anim)).join('');
        h += '<div class="acts"><a class="wa" href="' + WA(resultsText(T.resDay, r)) + '" target="_blank" rel="noopener">Partager sur WhatsApp</a></div>';
      }
    }
    // Classement de la semaine
    if (T.week && days.length) {
      h += '<h3 class="tbh">Le classement de la semaine</h3><div class="tbweek">' + T.week.categories.map(c => {
        const a = AW[c.category], rk = (c.ranking || []).slice(0, 3);
        return '<div class="tbwk"><span class="tbi">' + a.icon + '</span><div><b>' + esc(a.name) + '</b>' + (rk.length ? '<ol>' + rk.map(r => '<li><span>' + esc(r.name) + '</span><span>' + r.votes + ' voix</span></li>').join('') + '</ol>' : '<p class="fine">Pas encore de voix.</p>') + '</div></div>';
      }).join('') + '</div>';
    }
    // Cérémonie
    const c = T.cere;
    if (c) {
      h += '<div class="tbcard tbcere-card"><b class="tbt">La grande cérémonie</b>';
      if (!c.available) h += '<p>Le ' + esc(dlabel(c.day, true)) + ' au soir, les cinq grands gagnants de la semaine sont révélés un par un, sur tous les téléphones en même temps.</p>';
      else if (!c.step) h += '<p>C’est ce soir. ' + (m.is_admin ? 'Réunissez tout le monde, puis lancez la révélation : chaque téléphone suit en direct.' : 'L’administrateur lance la révélation : votre téléphone suivra en direct.') + '</p>';
      else h += '<p>' + c.step + ' prix sur 5 révélé' + s(c.step) + '.</p>';
      h += '<div class="acts">';
      if (c.step > 0) h += '<button type="button" data-a="cereShow">Revoir la cérémonie</button>';
      if (m.is_admin && c.available) h += c.step < 5 ? '<button type="button" class="go" data-a="cereNext">' + (c.step ? 'Révéler le prix suivant' : 'Lancer la cérémonie') + '</button>' : '';
      h += '</div></div>';
    }
    // Réglages admin
    if (m.is_admin && t.in_stay) {
      h += '<details class="tbadm"><summary>Réglages du vote (administrateur)</summary><p class="fine">Heure de clôture, pour ce soir si le vote n’est pas clos, et pour les soirs suivants.</p>'
        + '<div class="tbinl"><input type="time" id="tbClose" value="' + hhmm(t.closes_at) + '" aria-label="Heure de clôture"><button type="button" data-a="setClose">Appliquer</button></div></details>';
    }
    el.innerHTML = h;
  }

  // ===== DÉFIS =====
  function whoOptions() {
    const m = me(); if (!m || !T.base) return [];
    if (m.is_admin) return T.base.people.slice().sort((a, b) => (a.id === m.participant_id ? -1 : b.id === m.participant_id ? 1 : a.display_name.localeCompare(b.display_name, 'fr')));
    return [person(m.participant_id)].concat(minorsOf(m.participant_id)).filter(Boolean);
  }
  function completionFor(ch, pid) {
    return T.defis.done.find(cc => cc.challenge_id === ch.id && (ch.scope === 'collectif' ? cc.participant_id == null : cc.participant_id === pid));
  }
  function renderDefis() {
    const el = $('tbDefis'); if (!T.defis || !T.base) { el.innerHTML = loading; return; }
    const m = me(), opts = whoOptions();
    if (!T.who || !opts.some(p => p.id === T.who)) T.who = m.participant_id;
    const sc = T.defis.scores, mineSc = (sc.people || []).find(p => p.participant_id === T.who) || { badges: 0, badge_points: 0, mission_points: 0, total: 0 };
    const indiv = sc.individual_total || 1, who = person(T.who);
    let h = '<div class="tbcard"><div class="tbprog"><div><b>' + (T.who === m.participant_id ? 'Mes badges' : 'Badges de ' + esc(who ? who.display_name : '')) + '</b><span>' + mineSc.badges + ' sur ' + sc.individual_total + ' · ' + mineSc.badge_points + ' pts</span></div><i><u style="width:' + Math.round(100 * mineSc.badges / indiv) + '%"></u></i></div>'
      + '<div class="tbprog"><div><b>Défis du groupe</b><span>' + sc.collective_done + ' sur ' + sc.collective_total + ' · ' + sc.collective_points + ' pts</span></div><i><u class="g" style="width:' + Math.round(100 * sc.collective_done / Math.max(1, sc.collective_total)) + '%"></u></i></div>';
    if (opts.length > 1) h += '<label class="f tbwho">Voir les badges de<select data-a="who">' + opts.map(p => '<option value="' + p.id + '"' + (p.id === T.who ? ' selected' : '') + '>' + esc(p.id === m.participant_id ? 'Moi (' + p.display_name + ')' : p.display_name) + '</option>').join('') + '</select></label>';
    h += '</div>';
    const pend = T.defis.done.filter(cc => {
      const ch = T.defis.list.find(x => x.id === cc.challenge_id);
      return ch && ch.needs_validation && !cc.validated_by && cc.participant_id !== m.participant_id && !(cc.participant_id == null && cc.declared_by === m.participant_id);
    });
    if (pend.length) {
      h += '<div class="tbcard tbval"><b class="tbt">À valider par un autre participant</b>' + pend.map(cc => {
        const ch = T.defis.list.find(x => x.id === cc.challenge_id);
        return '<div class="tbvrow"><span>' + ch.icon + ' <b>' + esc(ch.name) + '</b> · ' + esc(cc.participant_id ? pname(cc.participant_id) : 'le groupe') + (cc.note ? '<small>« ' + esc(cc.note) + ' »</small>' : '') + '</span><button type="button" data-a="validate" data-id="' + cc.id + '">Valider</button></div>';
      }).join('') + '</div>';
    }
    D.CATEGORIES.forEach(cat => {
      const list = T.defis.list.filter(c => c.category === cat.k);
      if (!list.length) return;
      h += '<h3 class="tbh">' + cat.icon + ' ' + esc(cat.name) + '</h3><div class="tbgrid">' + list.map(ch => {
        const cc = completionFor(ch, T.who);
        const st = !cc ? 'lock' : (ch.needs_validation && !cc.validated_by) ? 'wait' : 'done';
        const n = ch.scope === 'collectif' ? 0 : T.defis.done.filter(x => x.challenge_id === ch.id).length;
        return '<button type="button" class="tbbadge ' + st + '" data-a="ch" data-id="' + ch.id + '"><span class="med">' + esc(ch.icon) + (n ? '<i>' + n + '</i>' : '') + '</span><b>' + esc(ch.name) + '</b><small>' + (st === 'wait' ? 'à valider' : ch.points + ' pts') + '</small></button>';
      }).join('') + '</div>';
    });
    h += '<p class="fine tbsafe">Aucun défi ne pousse à la vitesse, à l’alcool, au hors-piste ou à la prise de risque : on skie à son niveau, sur les pistes balisées, et un défi peut toujours attendre.</p>';
    if (m.is_admin) {
      h += '<details class="tbadm"><summary>Ajouter un défi (administrateur)</summary><div class="fields tbform">'
        + '<label class="f">Nom<input type="text" id="tbNName" maxlength="60" autocomplete="off"></label>'
        + '<label class="f">Icône (un emoji)<input type="text" id="tbNIcon" maxlength="8" autocomplete="off" value="🎯"></label>'
        + '<label class="f tbwide">Description<input type="text" id="tbNDesc" maxlength="300" autocomplete="off"></label>'
        + '<label class="f">Points<select id="tbNPts"><option>5</option><option selected>10</option><option>15</option><option>20</option><option>30</option></select></label>'
        + '<label class="f">Catégorie<select id="tbNCat">' + D.CATEGORIES.map(c => '<option value="' + c.k + '">' + esc(c.name) + '</option>').join('') + '</select></label>'
        + '<label class="f">Pour<select id="tbNScope"><option value="individuel">Chacun</option><option value="collectif">Tout le groupe</option></select></label>'
        + '<label class="cchk"><input type="checkbox" id="tbNVal"> Validation par un autre participant</label>'
        + '</div><p class="fine">Rappel : pas de vitesse, d’alcool, de hors-piste ni de prise de risque.</p><div class="acts"><button type="button" class="go" data-a="addCh">Ajouter le défi</button></div></details>';
    }
    el.innerHTML = h;
  }

  // Fiche d'un défi (feuille du bas)
  async function openChallenge(id) {
    const t = tk();
    const ch = T.defis.list.find(x => x.id === id); if (!ch) return;
    const m = me(), who = T.who, cc = completionFor(ch, who), wp = person(who);
    const forMe = who === m.participant_id;
    let h = '<div class="tbsh-h"><span class="med big">' + esc(ch.icon) + '</span><div><b>' + esc(ch.name) + '</b><span>' + ch.points + ' points · ' + (ch.scope === 'collectif' ? 'défi collectif' : 'badge individuel') + (ch.needs_validation ? ' · validé par un autre participant' : '') + '</span></div></div>'
      + '<p>' + esc(ch.description) + '</p>';
    if (ch.safety_note) h += '<p class="tbnote">🛡️ ' + esc(ch.safety_note) + '</p>';
    if (ch.auto_rule) h += '<p class="fine">Ce badge s’attribue tout seul, dès dix badges débloqués.</p>';
    if (cc) {
      h += '<p class="tbok">' + (ch.needs_validation && !cc.validated_by ? '⏳ Déclaré' : '✓ Obtenu') + ' le ' + esc(dlabel(cc.done_on)) + (ch.scope === 'collectif' ? ' par le groupe' : forMe ? '' : ' par ' + esc(wp ? wp.display_name : '')) + (cc.declared_by && cc.declared_by !== cc.participant_id ? ' (déclaré par ' + esc(pname(cc.declared_by)) + ')' : '') + '</p>';
      if (ch.needs_validation) h += cc.validated_by ? '<p class="fine">Validé par ' + esc(pname(cc.validated_by)) + '.</p>' : '<p class="fine">En attente de validation par un autre participant.</p>';
      if (cc.note) h += '<p class="tbquote">« ' + esc(cc.note) + ' »</p>';
      if (cc.photo_id) h += '<div class="tbph" data-photo="' + cc.photo_id + '"><span class="fine">Chargement de la photo…</span></div>';
      h += '<div class="acts">';
      const canValidate = ch.needs_validation && !cc.validated_by && cc.participant_id !== m.participant_id && !(cc.participant_id == null && cc.declared_by === m.participant_id);
      if (canValidate) h += '<button type="button" class="go" data-a="validate" data-id="' + cc.id + '">Valider</button>';
      if (!ch.auto_rule && (cc.declared_by === m.participant_id || cc.participant_id === m.participant_id || m.is_admin)) h += '<button type="button" data-a="undo" data-id="' + cc.id + '">Annuler ce badge</button>';
      h += '</div>';
    } else if (!ch.auto_rule) {
      const days = T.base.days.map(d => d.day).filter(d => d <= parisToday());
      if (!days.length) h += '<p class="fine">Les défis se déclarent pendant le séjour.</p>';
      else {
        const lbl = ch.scope === 'collectif' ? 'Le groupe l’a fait !' : forMe ? 'Je l’ai fait !' : 'Déclarer pour ' + (wp ? wp.display_name : '');
        h += '<div class="fields tbform"><label class="f">Quand ?<select id="tbDOn">' + days.slice().reverse().map(d => '<option value="' + d + '">' + esc(dlabel(d)) + '</option>').join('') + '</select></label>'
          + '<label class="f">Un mot (facultatif)<input type="text" id="tbDNote" maxlength="200" autocomplete="off"></label>'
          + '<label class="tbfile tbwide"><input type="file" id="tbDPhoto" accept="image/*" aria-label="Ajouter une photo (facultatif)"><span>📷 Ajouter une photo (facultatif)</span></label></div>'
          + '<div class="acts"><button type="button" class="go" data-a="declare" data-id="' + ch.id + '">' + esc(lbl) + '</button></div>';
      }
    }
    if (ch.scope !== 'collectif') {
      const got = T.defis.done.filter(x => x.challenge_id === ch.id);
      h += '<p class="fine tbwho2">' + (got.length ? 'Déjà obtenu par ' + got.map(x => esc(pname(x.participant_id)) + (ch.needs_validation && !x.validated_by ? ' (à valider)' : '')).join(', ') + '.' : 'Personne ne l’a encore. À vous de jouer !') + '</p>';
    }
    sheet(h);
    const ph = $('tbSheet').querySelector('[data-photo]');
    if (ph) {
      try { const u = await D.photoUrl(ph.dataset.photo); if (!live(t) || !ph.isConnected) return; ph.innerHTML = u ? '<img src="' + esc(u) + '" alt="Photo du défi ' + esc(ch.name) + '">' : '<span class="fine">Photo introuvable.</span>'; }
      catch (e) { if (live(t) && ph.isConnected) ph.innerHTML = '<span class="fine">Photo indisponible hors ligne.</span>'; }
    }
  }

  // ===== MISSION SECRÈTE =====
  function renderMission() {
    const el = $('tbMission'); if (!T.mis) { el.innerHTML = loading; return; }
    const M = T.mis, m = me();
    let h = '<div class="tbcard"><b class="tbt">Comment ça marche</b><p>Chaque matin, une ou deux personnes volontaires reçoivent en secret une mission à accomplir discrètement dans la journée. Révélation ce soir à ' + (M.reveal_at ? hm(M.reveal_at) : '21 h 30') + ', puis le groupe vote : mission réussie, 10 points.</p>';
    h += M.people.map(p => '<label class="cchk"><input type="checkbox" data-a="vol" data-id="' + p.participant_id + '"' + (p.volunteer ? ' checked' : '') + '> ' + (p.self ? 'Je participe aux missions secrètes' : esc(p.name) + ' participe aux missions secrètes') + '</label>').join('');
    h += '<p class="fine">On peut se retirer à tout moment. Une mission gênante se refuse discrètement : une autre arrive.</p></div>';
    if (!M.in_stay) h += '<p class="fine">Les missions commencent avec le séjour.</p>';
    else {
      const withM = M.people.filter(p => p.mission);
      withM.forEach(p => {
        const open = T.openMission.has(p.mission.id);
        h += '<div class="tbsecret' + (open ? ' open' : '') + '"><div class="tbtop"><b class="tbt">🤫 ' + (p.self ? 'Votre mission secrète' : 'Mission secrète de ' + esc(p.name)) + '</b></div>'
          + (open ? '<p class="tbmis">' + esc(p.mission.text) + '</p><p class="fine">Motus jusqu’à ' + (M.reveal_at ? hm(M.reveal_at) : '21 h 30') + '. Personne d’autre ne la connaît.</p><div class="acts"><button type="button" data-a="hideM" data-id="' + p.mission.id + '">Cacher</button>'
            + (p.mission.swaps_left > 0 ? '<button type="button" data-a="swap" data-id="' + p.mission.id + '">Autre mission (' + p.mission.swaps_left + ')</button>' : '') + '</div>'
            : '<button type="button" class="tbreveal" data-a="showM" data-id="' + p.mission.id + '">Toucher pour lire, à l’abri des regards</button>') + '</div>';
      });
      const self = M.people.find(p => p.self);
      if (self && !self.mission) {
        h += '<p class="fine tbnomis">' + (!self.volunteer ? 'Cochez la case ci-dessus pour entrer dans le tirage des prochains matins.' : !M.drawn ? 'Tirage au sort ce matin à partir de ' + esc((M.draw_at || '06:00').replace(':', ' h ')) + '.' : 'Pas de mission pour vous aujourd’hui… ou alors vous êtes vraiment très discret.') + '</p>';
      }
      const y = new Date(new Date(M.today + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);
      [[M.today, 'Les missions du jour'], [y, 'Les missions d’hier']].forEach(([d, title]) => {
        const r = T.rev[d];
        if (!r) return;
        if (!r.revealed) { if (d === M.today) h += '<h3 class="tbh">' + title + '</h3><p class="fine">Révélation ce soir à ' + (r.reveal_at ? hm(r.reveal_at) : '21 h 30') + '. D’ici là, ouvrez l’œil.</p>'; return; }
        if (!r.missions.length) { if (d === M.today) h += '<h3 class="tbh">' + title + '</h3><p class="fine">Aucune mission ce jour-là.</p>'; return; }
        h += '<h3 class="tbh">' + title + '</h3>' + r.missions.map(x => {
          const ok = x.yes >= 3 && x.yes > x.no;
          return '<div class="tbmrow"><div><b>' + esc(x.name) + '</b><p>' + esc(x.text) + '</p><small>' + x.yes + ' oui · ' + x.no + ' non' + (ok ? ' · <span class="tbwin">Réussie, +10 pts</span>' : '') + '</small></div>'
            + (x.mine ? '<span class="fine">Votre mission</span>' : '<div class="tbyn" role="group" aria-label="Mission réussie ?"><button type="button" data-a="mv" data-ok="1" data-id="' + x.id + '" aria-pressed="' + (x.my_vote === true) + '">👍 Réussie</button><button type="button" data-a="mv" data-ok="0" data-id="' + x.id + '" aria-pressed="' + (x.my_vote === false) + '">👎 Ratée</button></div>') + '</div>';
        }).join('');
      });
    }
    el.innerHTML = h;
  }

  // ===== STATISTIQUES INSOLITES =====
  const QUIPS = {
    raclettes: n => '🧀 ' + n + ' raclette' + s(n) + ' : le fromage tient bon.',
    fondues: n => '🫕 ' + n + ' fondue' + s(n) + ', et personne n’a perdu son pain. Officiellement.',
    bouteilles: n => '🍷 ' + n + ' bouteille' + s(n) + ' ouverte' + s(n) + ', avec modération évidemment.',
    perdus: n => '🧭 ' + n + ' personne' + s(n) + ' égarée' + s(n) + ' puis retrouvée' + s(n) + '. Tout le monde est rentré, c’est l’essentiel.',
    attente: n => '⏳ ' + n + ' minutes d’attente cumulées : de quoi apprendre le patois savoyard.',
    derniere: n => '🔁 « C’est la dernière descente » : ' + n + ' fois. Aucune ne l’était.',
    programme: n => '🔀 ' + n + ' changement' + s(n) + ' de programme. Le plan, c’est qu’il n’y a pas de plan.',
    suisse: n => '🇨🇭 ' + n + ' passage' + s(n) + ' en Suisse, sans passeport mais avec le forfait.',
    gants: n => '🧤 ' + n + ' gant' + s(n) + ' oublié' + s(n) + '. Mains froides, cœur chaud.',
    retards: n => '🐢 ' + n + ' départ' + s(n) + ' en retard. L’Escargot des neiges a de la concurrence.',
    fous_rires: n => '😂 ' + n + ' fou' + s(n) + ' rire' + s(n) + ' mémorable' + s(n) + '.',
    cafes: n => '☕ ' + n + ' pause' + s(n) + ' café. Le ski, c’est aussi l’art de la pause.',
    cuisses: n => '🦵 « J’ai mal aux cuisses » : ' + n + ' fois. Les escaliers du chalet s’en souviendront.',
    coucher: n => '🌙 ' + n + ' promesse' + s(n) + ' de se coucher tôt, non tenue' + s(n) + '.'
  };
  function summary(field, title) {
    const list = (T.cnt || []).filter(c => c[field] > 0).sort((a, b) => b[field] - a[field]);
    const lines = [title];
    if (!list.length) lines.push('Calme plat. Suspect.');
    list.forEach(c => lines.push(QUIPS[c.code] ? QUIPS[c.code](c[field]) : c.icon + ' ' + c.label + ' : ' + c[field] + (c.unit ? ' ' + c.unit : '')));
    return lines.join('\n');
  }
  function renderCompteurs() {
    const el = $('tbCompteurs'); if (!T.cnt) { el.innerHTML = loading; return; }
    const m = me();
    let h = '<p class="fine">Un clic, et la statistique la plus inutile du séjour progresse. Mauvais clic ? « Annuler » retire votre dernière saisie.</p><div class="tbcnts">';
    h += T.cnt.map(c => {
      const q = D.pending(c.id);
      return '<div class="tbc"><button type="button" class="tbcp" data-a="bump" data-id="' + c.id + '" aria-label="Ajouter ' + c.step + ' : ' + esc(c.label) + '"><span class="ci">' + esc(c.icon) + '</span><span class="cl">' + esc(c.label) + '</span><b class="cv">' + (c.total + q * c.step) + (c.unit ? '<small> ' + esc(c.unit) + '</small>' : '') + '</b><small class="ct">' + (c.today + q * c.step ? '+' + (c.today + q * c.step) + ' aujourd’hui' : 'rien aujourd’hui') + (q ? ' · ' + q + ' en attente' : '') + '</small><span class="cplus" aria-hidden="true">+' + c.step + '</span></button>'
        + '<button type="button" class="tbcu" data-a="unbump" data-id="' + c.id + '">Annuler</button></div>';
    }).join('') + '</div>';
    const txt = summary('today', '📊 La Tribu, statistiques du jour · ' + dlabel(parisToday(), true));
    h += '<h3 class="tbh">Le résumé du jour</h3><div class="tbcard"><p class="tbpre">' + esc(txt) + '</p><div class="acts"><a class="wa" href="' + WA(txt) + '" target="_blank" rel="noopener">Partager sur WhatsApp</a></div></div>';
    if (m.is_admin) h += '<details class="tbadm"><summary>Remettre les compteurs à zéro (administrateur)</summary><p class="fine">Efface toutes les saisies du séjour, pour tout le monde. Irréversible. Tapez REMETTRE A ZERO pour confirmer.</p><div class="tbinl"><input type="text" id="tbReset" autocomplete="off" autocapitalize="characters" placeholder="REMETTRE A ZERO" aria-label="Confirmation"><button type="button" data-a="reset">Effacer</button></div></details>';
    el.innerHTML = h;
  }

  // ===== BILAN =====
  function barList(items, unitFn) {
    const max = Math.max(1, ...items.map(i => i.v));
    return '<div class="tbbars">' + items.map(i => '<div class="tbbar"><span class="bl">' + i.label + '</span><span class="bt"><i style="width:' + Math.max(2, Math.round(100 * i.v / max)) + '%"></i></span><b>' + (unitFn ? unitFn(i) : i.v) + '</b></div>').join('') + '</div>';
  }
  function dayChart(c) {
    const days = T.base.days.map(d => d.day), by = {}; (c.by_day || []).forEach(x => { by[x.day] = x.n; });
    const vals = days.map(d => by[d] || 0), max = Math.max(1, ...vals);
    const W = 320, H = 150, pad = 22, bw = (W - 8) / days.length, inner = Math.min(30, bw - 8);
    let svg = '<svg class="tbchart" viewBox="0 0 ' + W + ' ' + (H + pad) + '" role="img" aria-label="' + esc(c.label) + ' jour par jour">';
    svg += '<line x1="0" x2="' + W + '" y1="' + H + '" y2="' + H + '" class="ax"/>';
    const top = vals.indexOf(max);
    days.forEach((d, i) => {
      const v = vals[i], bh = v ? Math.max(4, Math.round((H - 22) * v / max)) : 0, x = 4 + i * bw + (bw - inner) / 2, y = H - bh;
      svg += '<g class="col" tabindex="0" data-tip="' + esc(dlabel(d) + ' : ' + v + (c.unit ? ' ' + c.unit : '')) + '"><rect class="hit" x="' + (4 + i * bw) + '" y="0" width="' + bw + '" height="' + (H + pad) + '"/>';
      if (bh) svg += '<path class="bar" d="M' + x + ' ' + H + 'V' + (y + 4) + 'q0 -4 4 -4h' + (inner - 8) + 'q4 0 4 4V' + H + 'Z"/>';
      if (v && i === top) svg += '<text class="vl" x="' + (x + inner / 2) + '" y="' + (y - 6) + '">' + v + '</text>';
      svg += '<text class="dl" x="' + (4 + i * bw + bw / 2) + '" y="' + (H + 16) + '">' + esc(dlabel(d).split(' ')[1]) + '</text></g>';
    });
    return svg + '</svg>';
  }
  function bilanText() {
    const lines = ['🏔️ La Tribu · le bilan d’Avoriaz'];
    if (T.week) T.week.categories.forEach(c => { const a = AW[c.category], f = (c.ranking || []).filter(r => r.rank === 1); if (f.length) lines.push(a.icon + ' ' + a.name + ' : ' + f.map(r => r.name).join(' et ')); });
    if (T.defis) { const p = (T.defis.scores.people || []).filter(x => x.total > 0).slice(0, 3); if (p.length) lines.push('', '🎖️ Podium des points : ' + p.map((x, i) => (i + 1) + '. ' + x.name + ' (' + x.total + ')').join(', ')); }
    lines.push('', summary('total', '📊 La semaine en chiffres :').split('\n').slice(1).join('\n'));
    return lines.join('\n');
  }
  function renderBilan() {
    const el = $('tbBilan'); if (!T.defis || !T.cnt || !T.base) { el.innerHTML = loading; return; }
    const sc = T.defis.scores;
    let h = '<h3 class="tbh tbfirst">Le classement de la Tribu</h3><p class="fine">Badges validés et missions réussies.' + (sc.collective_points ? ' Et ' + sc.collective_points + ' points collectifs pour tout le groupe.' : '') + '</p>';
    const ppl = (sc.people || []).filter(p => p.total > 0);
    h += ppl.length ? barList(ppl.map(p => ({ label: esc(p.name), v: p.total, b: p.badges, mp: p.mission_points })), i => i.v + ' pts') : '<p class="fine">Pas encore de points : les premiers badges arrivent vite.</p>';
    if (T.week) {
      h += '<h3 class="tbh">Les Awards, en tête de la semaine</h3><div class="tbweek">' + T.week.categories.map(c => {
        const a = AW[c.category], f = (c.ranking || []).filter(r => r.rank === 1);
        return '<div class="tbwk"><span class="tbi">' + a.icon + '</span><div><b>' + esc(a.name) + '</b><p>' + (f.length ? esc(f.map(r => r.name).join(' et ')) + ' · ' + f[0].votes + ' voix' : '<span class="fine">Pas encore de voix.</span>') + '</p></div></div>';
      }).join('') + '</div>';
    }
    const tot = T.cnt.filter(c => c.total > 0).sort((a, b) => b.total - a.total);
    h += '<h3 class="tbh">La semaine en chiffres</h3>';
    h += tot.length ? barList(tot.map(c => ({ label: esc(c.icon + ' ' + c.label), v: c.total, unit: c.unit })), i => i.v + (i.unit ? ' ' + i.unit : '')) : '<p class="fine">Aucune saisie pour l’instant.</p>';
    if (tot.length) {
      const sel = T.chart && tot.some(c => c.id === T.chart) ? T.chart : tot[0].id; T.chart = sel;
      const c = tot.find(x => x.id === sel);
      h += '<h3 class="tbh">Jour par jour</h3><label class="f tbwho">Statistique<select data-a="chart">' + tot.map(x => '<option value="' + x.id + '"' + (x.id === sel ? ' selected' : '') + '>' + esc(x.icon + ' ' + x.label) + '</option>').join('') + '</select></label>'
        + '<div class="tbchartw">' + dayChart(c) + '<p class="tbtip fine" aria-live="polite">Touchez une colonne pour le détail.</p></div>';
    }
    h += '<div class="acts"><a class="wa" href="' + WA(bilanText()) + '" target="_blank" rel="noopener">Partager le bilan sur WhatsApp</a></div>';
    el.innerHTML = h;
  }

  // ---------- feuille du bas ----------
  function sheet(html) {
    const sh = $('tbSheet');
    sh.querySelector('.tbsh-b').innerHTML = html;
    sh.hidden = false; document.body.classList.add('tbnoscroll');
    sh.querySelector('.tbsh-x').focus({ preventScroll: true });
  }
  function closeSheet() { $('tbSheet').hidden = true; document.body.classList.remove('tbnoscroll'); }

  // ---------- cérémonie ----------
  const CERE_ORDER = ['saint_bernard', 'flocon_humour', 'mythomane', 'escargot', 'chamois_or'];
  function cereRender(step, fresh) {
    const o = $('tbCere'), m = me(), c = T.cere || { revealed: [] };
    const k = CERE_ORDER[Math.max(0, step - 1)], a = AW[k];
    const item = (c.revealed || []).find(x => x.position === step);
    let h = '';
    if (!step) {
      h = '<p class="ck">Avoriaz Awards</p><div class="cico">🏔️</div><h3>La grande cérémonie</h3><p class="cd">Cinq prix, cinq révélations. Tout le monde est là ?</p>';
    } else {
      const top = item ? (item.ranking || []).filter(r => r.rank === 1) : [];
      const win = top.length ? top.map(r => r.name).join(' et ') : null;
      h = '<p class="ck">Prix ' + step + ' sur 5</p><div class="cico">' + a.icon + '</div><h3>' + esc(a.name) + '</h3><p class="cs">' + esc(a.week) + '</p>'
        + '<p class="cd">Et le prix est attribué à…</p>'
        + '<p class="cw' + (fresh ? ' later' : '') + '">' + (win ? esc(win) : 'personne : le prix reste dans la neige') + '</p>'
        + (win ? '<p class="cv' + (fresh ? ' later' : '') + '">' + top[0].votes + ' voix sur la semaine</p>' : '')
        + (fresh && win ? '<div class="conf" aria-hidden="true">' + Array.from({ length: 28 }, (_, i) => '<i style="--x:' + ((i * 37) % 100) + '%;--d:' + (2.4 + (i % 5) * .25) + 's;--r:' + ((i * 53) % 360) + 'deg;--c:' + ['#ffd84d', '#ff6b5e', '#7fd3ff', '#ffffff', '#46d17c'][i % 5] + '"></i>').join('') + '</div>' : '');
    }
    h += '<p class="cdots" aria-hidden="true">' + [1, 2, 3, 4, 5].map(i => '<i class="' + (i <= step ? 'on' : '') + '"></i>').join('') + '</p>';
    if (m && m.is_admin && c.available) {
      h += '<div class="cadm">' + (step < 5 ? '<button type="button" class="go" data-a="cereNext">' + (step ? 'Prix suivant' : 'Révéler le premier prix') + '</button>' : '') + (step > 0 ? '<button type="button" data-a="cereReset">Recommencer</button>' : '') + '</div>';
    }
    o.querySelector('.cstage').innerHTML = h;
    o.hidden = false; document.body.classList.add('tbnoscroll');
  }
  async function cereSync(fromRealtime) {
    const t = tk();
    try { const r = await D.ceremony(); if (!live(t)) return; T.cere = r.data; } catch (e) { return; }
    const st = T.cere.step || 0;
    if (fromRealtime && st !== T.seenStep) {
      T.seenStep = st; LS.set('avz10-tribu-step', st);
      if (st > 0) cereRender(st, true); else if (!$('tbCere').hidden) cereRender(0, false);
    }
    if (visible() && T.panel === 'awards') renderAwards();
  }
  async function cereNext(reset) {
    const t = tk(), cur = (T.cere && T.cere.step) || 0, n = reset ? 0 : Math.min(5, cur + 1);
    try {
      await D.ceremonyStep(n); chk(t);
      T.seenStep = n; LS.set('avz10-tribu-step', n);
      const r = await D.ceremony(); chk(t); T.cere = r.data;
      cereRender(n, n > 0);
      if (visible() && T.panel === 'awards') renderAwards();
    } catch (e) { fail(e); }
  }

  // ---------- actions ----------
  async function act(btn, fn, okMsg) {
    const t = tk();
    if (btn) btn.disabled = true;
    try { const r = await fn(); if (!live(t)) return undefined; if (okMsg) toast(okMsg); return r; }
    catch (e) { if (live(t)) fail(e); return undefined; }
    finally { if (btn && btn.isConnected) btn.disabled = false; }
  }
  async function onClick(e) {
    const b = e.target.closest('[data-a]'); if (!b || b.tagName === 'SELECT' || (b.tagName === 'INPUT' && b.type !== 'checkbox')) return;
    const a = b.dataset.a, id = b.dataset.id, t = tk();
    if (a === 'goGroupe') { const t = document.querySelector('.tabs button[data-v=groupe]'); if (t) t.click(); return; }
    if (a === 'panel') { T.panel = b.dataset.p; LS.set('avz10-tribu-panel', T.panel); render(); load(); return; }
    if (a === 'voter') { T.voter = id; renderAwards(); return; }
    if (a === 'resday') {
      T.resDay = b.dataset.d; renderAwards();
      if (!T.results[T.resDay]) { try { const r = await D.results(T.resDay); if (!live(t)) return; T.results[T.resDay] = r.data; } catch (x) { if (!live(t)) return; fail(x); } renderAwards(); }
      return;
    }
    if (a === 'setClose') {
      const v = $('tbClose').value;
      if (await act(b, () => D.setVoteClose(v), 'Clôture réglée à ' + v.replace(':', ' h ') + '.') !== undefined && live(t)) load('awards');
      return;
    }
    if (a === 'cereShow') { cereRender((T.cere && T.cere.step) || 0, false); return; }
    if (a === 'cereNext') { b.disabled = true; await cereNext(false); return; }
    if (a === 'cereReset') { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Confirmer : tout recommencer'; return; } await cereNext(true); return; }
    if (a === 'cereClose') { $('tbCere').hidden = true; document.body.classList.remove('tbnoscroll'); return; }
    if (a === 'ch') { openChallenge(id); return; }
    if (a === 'sheetClose') { closeSheet(); return; }
    if (a === 'declare') {
      const f = $('tbDPhoto') && $('tbDPhoto').files[0], on = $('tbDOn').value, note = $('tbDNote').value.trim();
      const ch = T.defis.list.find(x => x.id === id);
      b.disabled = true; b.textContent = f ? 'Envoi de la photo…' : 'Enregistrement…';
      try {
        const who = ch.scope === 'collectif' ? null : T.who;
        const photo = f ? await D.uploadPhoto(f, dayIdOf(on), ch.name) : null;
        chk(t);
        await D.declare({ challenge: id, participant: who, done_on: on, note, photo });
        chk(t);
        toast(ch.needs_validation ? 'Déclaré ! Un autre participant doit maintenant valider.' : 'Badge débloqué : ' + ch.name + ' !');
        closeSheet(); await refreshDefis();
      } catch (x) { if (!live(t)) return; fail(x); if (b.isConnected) { b.disabled = false; b.textContent = 'Réessayer'; } }
      return;
    }
    if (a === 'validate') { if (await act(b, () => D.validate(id), 'Validé. Merci, juge impartial.') !== undefined) { closeSheet(); refreshDefis(); } return; }
    if (a === 'undo') {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Confirmer l’annulation'; return; }
      if (await act(b, () => D.undo(id), 'Badge retiré.') !== undefined) { closeSheet(); refreshDefis(); }
      return;
    }
    if (a === 'addCh') {
      const o = { name: $('tbNName').value.trim(), icon: $('tbNIcon').value.trim() || '🎯', description: $('tbNDesc').value.trim(), points: +$('tbNPts').value, category: $('tbNCat').value, scope: $('tbNScope').value, needs_validation: $('tbNVal').checked };
      if (o.name.length < 2 || o.description.length < 2) { toast('Donnez un nom et une description au défi.'); return; }
      if (await act(b, () => D.addChallenge(o), 'Défi ajouté pour tout le groupe.') !== undefined) refreshDefis();
      return;
    }
    if (a === 'vol') {
      const on = b.checked;
      try { await D.volunteer(id, on); if (!live(t)) return; toast(on ? 'Inscrit au tirage des missions secrètes.' : 'Retiré du tirage.'); } catch (x) { if (!live(t)) return; b.checked = !on; fail(x); }
      return;
    }
    if (a === 'showM') { T.openMission.add(id); renderMission(); return; }
    if (a === 'hideM') { T.openMission.delete(id); renderMission(); return; }
    if (a === 'swap') {
      const r = await act(b, () => D.swap(id), 'Nouvelle mission. Personne n’a rien vu.');
      if (r && live(t)) { T.openMission.add(r.id); try { const x = await D.missions(); if (!live(t)) return; T.mis = x.data; } catch (e) { return; } renderMission(); }
      return;
    }
    if (a === 'mv') {
      if (await act(b, () => D.voteMission(id, b.dataset.ok === '1')) !== undefined && live(t)) {
        const d = Object.keys(T.rev).find(k => T.rev[k].missions && T.rev[k].missions.some(x => x.id === id));
        if (d) { try { const r = await D.revealed(d); if (!live(t)) return; T.rev[d] = r.data; } catch (e) { return; } }
        renderMission();
      }
      return;
    }
    if (a === 'bump') {
      const c = T.cnt.find(x => x.id === id); if (!c) return;
      b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
      try {
        const r = await D.bump(id);
        if (!live(t)) return;
        if (r.queued) { toast('Hors ligne : saisie gardée, envoyée au retour du réseau.'); renderCompteurs(); return; }
        c.total = r.total; c.today += c.step; renderCompteurs();
      } catch (x) { if (live(t)) fail(x); }
      return;
    }
    if (a === 'unbump') {
      const c = T.cnt.find(x => x.id === id); if (!c) return;
      const r = await act(b, () => D.unbump(id));
      if (r && live(t)) { if (r.dequeued) toast('Saisie en attente retirée.'); else { c.total = r.total; c.today = Math.max(0, c.today - c.step); toast('Dernière saisie annulée.'); } renderCompteurs(); }
      return;
    }
    if (a === 'reset') {
      const v = $('tbReset').value.trim();
      const n = await act(b, () => D.resetCounters(v));
      if (n !== undefined && live(t)) { toast(n + ' saisie' + s(n) + ' effacée' + s(n) + '.'); load('compteurs'); }
      return;
    }
  }
  async function onChange(e) {
    const el = e.target, a = el.dataset && el.dataset.a;
    if (a === 'vote') {
      const t = tk(), cat = el.dataset.cat, nominee = el.value;
      if (!nominee) { el.value = ''; toast('Pour changer d’avis, choisissez une autre personne.'); renderAwards(); return; }
      T.busy.add('v' + cat); el.disabled = true;
      try {
        await D.vote(cat, nominee, T.voter === me().participant_id ? null : T.voter);
        if (!live(t)) return;
        const dayId = dayIdOf(T.aw.today.today);
        T.aw.votes = (T.aw.votes || []).filter(v => !(v.day_id === dayId && v.voter_id === T.voter && v.category === cat)).concat([{ day_id: dayId, category: cat, voter_id: T.voter, nominee_id: nominee }]);
        toast('Vote enregistré : ' + AW[cat].name + '.');
      } catch (x) { if (!live(t)) return; fail(x); }
      T.busy.delete('v' + cat); renderAwards();
      return;
    }
    if (a === 'who') { T.who = el.value; renderDefis(); return; }
    if (a === 'chart') { T.chart = el.value; renderBilan(); return; }
  }
  async function refreshDefis() { const t = tk(); try { const r = await D.challenges(); if (!live(t)) return; T.defis = r.data; } catch (e) { if (!live(t)) return; } if (visible() && (T.panel === 'defis' || T.panel === 'bilan')) render(); }

  // Détail d'une colonne du graphique (toucher ou survol)
  function tip(e) {
    const g = e.target.closest && e.target.closest('.tbchart .col'); if (!g) return;
    const w = g.closest('.tbchartw'); w.querySelectorAll('.col').forEach(x => x.classList.toggle('on', x === g));
    w.querySelector('.tbtip').textContent = g.dataset.tip;
  }

  // ---------- temps réel ----------
  let rtTimer = null; const rtTables = new Set();
  D.on('change', ev => {
    if (ev.table === 'stays') { cereSync(true); if (visible() && (T.panel === 'mission' || T.panel === 'awards')) load(); return; }
    rtTables.add(ev.table);
    clearTimeout(rtTimer);
    rtTimer = setTimeout(async () => {
      const t = new Set(rtTables); rtTables.clear();
      if (!visible()) { if (t.has('award_rounds')) T.aw = null; return; }
      const tt = tk();
      if (t.has('award_rounds')) await load('awards').catch(() => {});
      if (!live(tt)) return;
      if (t.has('challenges') || t.has('challenge_completions')) await refreshDefis();
      if (!live(tt)) return;
      if (t.has('stat_events') || t.has('stat_counters')) { try { const r = await D.counters(); if (!live(tt)) return; T.cnt = r.data; } catch (e) { if (!live(tt)) return; } if (T.panel === 'compteurs' || T.panel === 'bilan') render(); }
    }, 350);
  });
  D.on('queue', () => { if (visible()) { if (T.panel === 'compteurs') load('compteurs'); else render(); } });

  // ---------- démarrage ----------
  function boot() {
    const v = view(); if (!v) return;
    v.addEventListener('click', onClick);
    v.addEventListener('change', onChange);
    v.addEventListener('pointerover', tip); v.addEventListener('focusin', tip); v.addEventListener('pointerdown', tip);
    $('tbSheet').addEventListener('click', e => { if (e.target === $('tbSheet')) closeSheet(); else onClick(e); });
    $('tbSheet').addEventListener('change', e => {
      if (e.target.id !== 'tbDPhoto') return;
      const f = e.target.files[0], l = e.target.closest('.tbfile');
      l.classList.toggle('has', !!f); l.querySelector('span').textContent = f ? '📷 ' + f.name : '📷 Ajouter une photo (facultatif)';
    });
    $('tbCere').addEventListener('click', onClick);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('tbSheet').hidden) closeSheet(); else if (!$('tbCere').hidden) { $('tbCere').hidden = true; document.body.classList.remove('tbnoscroll'); } } });
    new MutationObserver(() => { if (visible()) { T.openMission.clear(); load(); } else { T.openMission.clear(); closeSheet(); } }).observe(v, { attributes: true, attributeFilter: ['hidden'] });
    // Changement de profil (sortie, révocation, autre profil) : rien de l'ancien profil
    // ne reste en mémoire ni à l'écran ; la couche de données a déjà purgé le stockage.
    D.on('identity', async () => {
      T.base = T.aw = T.defis = T.mis = T.cnt = T.week = T.cere = null; T.results = {}; T.rev = {};
      T.voter = null; T.who = null; T.openMission.clear(); T.busy.clear();
      closeSheet(); $('tbCere').hidden = true; document.body.classList.remove('tbnoscroll');
      ['tbAwards', 'tbDefis', 'tbMission', 'tbCompteurs', 'tbBilan'].forEach(id => { $(id).innerHTML = ''; });
      $('tbSheet').querySelector('.tbsh-b').innerHTML = ''; $('tbCere').querySelector('.cstage').innerHTML = '';
      render();
      const t = tk();
      await D.check(); if (!live(t)) return; gate();
      if (visible()) load();
    });
    Cloud.on('state', () => gate());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && visible()) load(); });
    addEventListener('online', () => { if (visible()) load(); });
    (async () => { const t = tk(); gate(); if (Cloud.state().membership) { await D.check(); if (!live(t)) return; gate(); } if (visible()) load(); })();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

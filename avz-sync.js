/* Avoriaz v10 · synchronisation du plan, du carnet, des rendez-vous, des photos et du groupe
 * Couche de données, sans interface. Active quand le téléphone est relié à un séjour
 * et que la migration 007 est installée ; sinon l'appli reste en mode local (v9).
 *
 * Modifications concurrentes : chaque saisie part avec la valeur connue avant la
 * modification. Le serveur fusionne champ par champ (save_day_plan, save_journal,
 * save_participant, save_event) et renvoie en conflit un champ modifié entre-temps
 * par quelqu'un d'autre : rien n'est écrasé sans choix explicite.
 * Hors réseau : les saisies attendent dans une file locale (avz10-file-sync), puis
 * partent au retour du réseau ; les données sont rechargées après chaque reconnexion.
 * Isolation : cache, file et conflits sont rangés par séjour ET par participant ; une
 * saisie n'est envoyée que sous le profil qui l'a faite. Sortie, révocation ou changement
 * de profil : tout ce qui concerne l'ancien profil est effacé de ce téléphone.
 * Réponses tardives : chaque opération prend un ticket AvzCloud (génération de session
 * + profil) et la référence des données du profil AVANT son premier await ; après chaque
 * await, elle vérifie que le ticket est toujours valable avant d'écrire quoi que ce soit.
 * Une réponse devenue obsolète est ignorée (code OBSOLETE, jamais affiché).
 *   AvzShared.on('data' | 'pending' | 'conflict' | 'error' | 'mode', fn)
 */
(function () {
  'use strict';
  const C = window.AvzCloud;
  if (!C) return;
  const K_CACHE = 'avz10-shared', K_OUT = 'avz10-file-sync', K_CONF = 'avz10-conflits', K_IDENT = 'avz10-shared-profil';
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const PLAN = ['esf', 'groupes', 'secteur', 'rdv', 'dej', 'apres', 'diner', 'notes'];
  const JOUR = { note: 'snow_rating', ou: 'ou', moment: 'moment', progres: 'progres' };   // champ v9 -> colonne
  const MSG = {
    NON_INSTALLE: 'La synchronisation du plan et du carnet demande la migration SQL 007.',
    HORS_LIGNE: 'Pas de réseau : la modification partira au retour de la connexion.',
    ACCES_REFUSE: 'Action réservée : vous n’avez pas les droits nécessaires.',
    NOM_INVALIDE: 'Le nom doit compter de 1 à 40 caractères.',
    NOTE_INVALIDE: 'Note de 1 à 5.',
    RENDEZ_VOUS_INCONNU: 'Ce rendez-vous n’existe plus.',
    PHOTO_ILLISIBLE: 'Cette image n’a pas pu être lue.',
    PHOTO_TROP_LOURDE: 'Photo trop lourde, même réduite.'
  };

  const listeners = {};
  function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => { listeners[ev] = listeners[ev].filter(f => f !== fn); }; }
  function emit(ev, d) { (listeners[ev] || []).forEach(fn => { try { fn(d); } catch (e) { console.error(e); } }); }
  const sb = () => C.client();
  const M = () => C.state().membership;
  const identOf = m => (m && m.stay_id && m.participant_id ? m.stay_id + '|' + m.participant_id : null);
  const ident = () => identOf(M());
  const OB = () => C.OBSOLETE();
  const isOb = e => !!(e && e.code === 'OBSOLETE');
  // Ticket toujours valable ET mêmes données de profil qu'au départ ?
  const live = (t, d) => C.valid(t) && (d === undefined || D === d);
  function guard(t, d) { if (!live(t, d)) throw OB(); }
  const norm = v => (v === undefined || v === '' ? null : v);
  function err(e) {
    if (isOb(e)) return e;
    const raw = String((e && (e.message || e.msg)) || e || ''), code = (e && e.code) || '';
    if (code === 'PGRST202' || /Could not find the function/i.test(raw)) return { code: 'NON_INSTALLE', message: MSG.NON_INSTALLE };
    const k = Object.keys(MSG).find(x => raw.indexOf(x) >= 0);
    if (k) return { code: k, message: MSG[k] };
    return C.errInfo(e);
  }
  const isNet = e => e && (e.code === 'RESEAU' || e.code === 'HORS_LIGNE');

  // ---------- état ----------
  let D = null;            // { stay, days, plans{dayId}, journals[], events[], evp[], photos[], people[], guards[], loadedAt }
  let feature = null;      // migration 007 présente ?
  let out = LS.get(K_OUT, {});      // file d'envoi : clé -> { c, date, f, v, base, stay }
  let conf = LS.get(K_CONF, {});    // conflits : clé -> { c, date, f, mine, server, by }
  let lastError = null, loadingFor = null;

  const active = () => !!(feature && M() && D && D.ident === ident());
  function saveCache(d) {
    d = d || D;
    if (!d || !d.ident || d !== D || d.ident !== ident()) return;   // jamais sous un autre profil
    const all = LS.get(K_CACHE, {}); all[d.ident] = d; LS.set(K_CACHE, all);
  }
  function fromCache(id) { const all = LS.get(K_CACHE, {}); return (id && all[id]) || null; }
  // Efface de ce téléphone le cache, la file et les conflits d'un profil (et ceux sans profil).
  function purge(id) {
    const all = LS.get(K_CACHE, {});
    Object.keys(all).forEach(k => { if (k === id || k.indexOf('|') < 0) delete all[k]; });
    LS.set(K_CACHE, all);
    Object.keys(out).forEach(k => { if (!out[k].ident || out[k].ident === id) delete out[k]; });
    Object.keys(conf).forEach(k => { if (!conf[k].ident || conf[k].ident === id) delete conf[k]; });
    saveOut(); saveConf();
  }
  const saveOut = () => LS.set(K_OUT, out);
  const saveConf = () => LS.set(K_CONF, conf);

  // ---------- lecture ----------
  const dayId = date => { const d = D && D.days.find(x => x.day === date); return d ? d.id : null; };
  const me = () => (M() ? M().participant_id : null);
  function person(id) { return (D && D.people.find(p => p.id === id)) || null; }
  const pname = id => { const p = person(id); return p ? p.display_name : 'quelqu’un'; };
  function planRow(date) { const id = dayId(date); return (id && D.plans[id]) || null; }
  function myJournal(date) { const id = dayId(date); return (id && D.journals.find(j => j.day_id === id && j.author_id === me())) || null; }
  function serverValue(c, date, f) {
    if (c === 'jours') { const r = planRow(date); return r ? norm(r[f]) : null; }
    if (c === 'carnet') { const r = myJournal(date); return r ? norm(r[JOUR[f]]) : null; }
    return null;
  }
  const key = (c, date, f) => c + '|' + date + '|' + f;
  function value(c, date, f) {
    const k = key(c, date, f);
    if (conf[k] && conf[k].ident === D.ident) return conf[k].mine;
    if (out[k] && out[k].ident === D.ident) return out[k].v;
    return serverValue(c, date, f);
  }
  // null : jour hors du séjour partagé (l'appli garde alors ses données locales).
  function record(c, date) {
    if (!dayId(date)) return null;
    const o = {};
    (c === 'jours' ? PLAN : Object.keys(JOUR)).forEach(f => { const v = value(c, date, f); if (v != null) o[f] = v; });
    return o;
  }
  // Pour « La semaine » du carnet : note moyenne de la Tribu, et « où » de son propre carnet.
  function weekDay(date) {
    const id = dayId(date); if (!id) return {};
    const notes = D.journals.filter(j => j.day_id === id && typeof j.snow_rating === 'number').map(j => j.snow_rating);
    const mine = record('carnet', date);
    if (typeof mine.note === 'number' && !D.journals.some(j => j.day_id === id && j.author_id === me() && j.snow_rating === mine.note)) notes.push(mine.note);
    const o = {};
    if (notes.length) o.note = Math.round(notes.reduce((a, b) => a + b, 0) / notes.length);
    if (mine.ou) o.ou = mine.ou;
    return o;
  }
  function journalsOf(date) {
    const id = dayId(date); if (!id) return [];
    return D.journals.filter(j => j.day_id === id && j.author_id !== me()).map(j => Object.assign({ name: pname(j.author_id) }, j))
      .filter(j => j.snow_rating != null || j.ou || j.moment || j.progres).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }
  const KIND_GRP = { adulte: 'adulte', jeune_adulte: 'petit', enfant: 'enfant' };
  function groupPeople() {
    return (D ? D.people : []).map(p => ({ id: p.id, nom: p.display_name, niveau: p.ski_level || '', type: KIND_GRP[p.kind] || 'adulte', esf: !!p.esf_lessons }));
  }
  function canEditProgram() { const p = person(me()); return !!(p && p.kind !== 'enfant'); }
  function canManage(pid) {
    const m = M(); if (!m || !D) return false;
    if (m.is_admin || pid === m.participant_id) return true;
    const p = person(pid);
    return !!(p && p.kind === 'enfant' && D.guards.some(g => g.guardian_id === m.participant_id && g.child_id === pid));
  }

  // ---------- chargement ----------
  async function detect() {
    if (!M()) { feature = null; return false; }
    if (!navigator.onLine) { const c = fromCache(ident()); feature = c ? !!c.feature : feature; return feature; }
    const t = C.ticket();
    try {
      const { data, error } = await sb().rpc('avoriaz_info');
      if (!C.valid(t)) return feature;
      if (error) throw error;
      feature = ((data && data.migrations) || []).indexOf('v10_007') >= 0;
    } catch (e) {
      if (!C.valid(t)) return feature;
      const x = err(e);
      if (x.code === 'NON_INSTALLE') feature = false;
      else if (feature === null) { const c = fromCache(ident()); feature = c ? !!c.feature : null; }
    }
    return feature;
  }
  const T = {
    days: (c, d) => c.from('days').select('id,day').eq('stay_id', d.stay).order('day'),
    plans: (c, d) => c.from('day_plans').select('*').eq('stay_id', d.stay),
    journals: (c, d) => c.from('journal_entries').select('*').eq('stay_id', d.stay),
    events: (c, d) => c.from('events').select('*').eq('stay_id', d.stay).order('starts_at'),
    evp: (c, d) => c.from('event_participants').select('event_id,participant_id').eq('stay_id', d.stay),
    photos: (c, d) => c.from('photos').select('id,day_id,uploaded_by,storage_path,caption,width,height,created_at').eq('stay_id', d.stay).order('created_at'),
    people: (c, d) => c.from('participants').select('id,first_name,display_name,kind,is_admin,family_id,ski_level,esf_lessons,updated_at').eq('stay_id', d.stay).order('created_at'),
    guards: (c, d) => c.from('guardianships').select('guardian_id,child_id').eq('stay_id', d.stay)
  };
  const TABLE_OF = { days: 'days', day_plans: 'plans', journal_entries: 'journals', events: 'events', event_participants: 'evp', photos: 'photos', participants: 'people', guardianships: 'guards' };
  async function loadParts(parts, t, d) {
    const c = sb();
    const res = await Promise.all(parts.map(p => T[p](c, d)));
    guard(t, d);
    const bad = res.find(r => r.error); if (bad) throw bad.error;
    parts.forEach((p, i) => {
      const rows = res[i].data || [];
      if (p === 'plans') { d.plans = {}; rows.forEach(r => { d.plans[r.day_id] = r; }); }
      else d[p] = rows;
    });
  }
  async function load() {
    const m = M(), id = identOf(m); if (!m) { setMode(); return; }
    const t = C.ticket();
    if (!D || D.ident !== id) D = fromCache(id) || null;
    await detect();
    if (!C.valid(t)) return;
    if (!feature) { setMode(); return; }
    if (!D || D.ident !== id) D = { ident: id, stay: m.stay_id, days: [], plans: {}, journals: [], events: [], evp: [], photos: [], people: [], guards: [] };
    const d = D;
    d.feature = true;
    if (!navigator.onLine) { setMode(); emit('data', { fromCache: true }); return; }
    if (loadingFor === id) return; loadingFor = id;
    try {
      await flush();
      guard(t, d);
      await loadParts(Object.keys(T), t, d);
      d.loadedAt = new Date().toISOString();
      lastError = null; saveCache(d);
      emit('data', { fromCache: false });
    } catch (e) { if (!isOb(e) && live(t, d)) { lastError = err(e); emit('error', lastError); } }
    finally { if (loadingFor === id) loadingFor = null; if (C.valid(t)) setMode(); }
    if (live(t, d)) startRealtime();
  }
  let lastMode = null;
  function setMode() {
    const a = active();
    if (a !== lastMode) { lastMode = a; emit('mode', a); }
  }

  // ---------- écriture (plan, carnet) ----------
  let flushTimer = 0, flushing = false;
  function edit(c, date, f, v) {
    if (!active() || !dayId(date)) return false;
    const k = key(c, date, f), val = norm(typeof v === 'string' ? v : v == null ? null : v);
    if (conf[k] && conf[k].ident === D.ident) { conf[k].mine = val; saveConf(); emit('conflict', conflicts()); return true; }   // la décision reste à prendre
    const prev = out[k] && out[k].ident === D.ident ? out[k] : null;
    out[k] = { c, date, f, v: val, base: prev ? prev.base : serverValue(c, date, f), ident: D.ident, stay: D.stay, at: Date.now() };
    if (out[k].v === out[k].base) delete out[k];
    saveOut(); emit('pending', pendingCount());
    clearTimeout(flushTimer); flushTimer = setTimeout(flush, 700);
    return true;
  }
  const pendingCount = () => Object.values(out).filter(x => D && x.ident === D.ident).length;
  // N'envoie que les saisies du profil relié ; s'arrête net si le profil change pendant l'envoi.
  async function flush() {
    if (flushing || !active() || !navigator.onLine) return;
    const t = C.ticket(), d = D, who = d.ident;
    const mine = Object.entries(out).filter(([, x]) => x.ident === who);
    if (!mine.length) return;
    flushing = true;
    let stale = false;
    try {
      const groups = {};
      mine.forEach(([k, x]) => { const g = x.c + '|' + x.date; (groups[g] = groups[g] || []).push([k, x]); });
      for (const g of Object.values(groups)) {
        if (!live(t, d)) { stale = true; break; }
        const { c, date } = g[0][1], id = dayId(date);
        if (!id) { g.forEach(([k]) => delete out[k]); continue; }
        const changes = {}, base = {};
        g.forEach(([, x]) => { const col = c === 'carnet' ? JOUR[x.f] : x.f; changes[col] = x.v; base[col] = x.base; });
        const fn = c === 'jours' ? 'save_day_plan' : 'save_journal';
        let data, error;
        try { ({ data, error } = await sb().rpc(fn, { p_day: id, p_changes: changes, p_base: base })); }
        catch (e) { error = e; }
        if (!live(t, d)) { stale = true; break; }   // réponse arrivée après un changement de profil : ignorée
        if (error) {
          const x = err(error);
          if (isNet(x)) break;                      // on réessaiera au retour du réseau
          g.forEach(([k]) => delete out[k]);        // refus définitif : on ne boucle pas
          lastError = x; emit('error', x); continue;
        }
        if (c === 'jours') d.plans[id] = data.row;
        else { d.journals = d.journals.filter(j => j.id !== data.row.id); d.journals.push(data.row); }
        const conflicted = {};
        (data.conflicts || []).forEach(cf => { conflicted[cf.field] = cf; });
        g.forEach(([k, x]) => {
          const col = c === 'carnet' ? JOUR[x.f] : x.f, cur = out[k];
          if (conflicted[col]) {
            conf[k] = { ident: who, c, date, f: x.f, mine: cur ? cur.v : x.v, server: conflicted[col].server, by: c === 'jours' && data.row.updated_by ? pname(data.row.updated_by) : (c === 'carnet' ? 'votre autre appareil' : 'quelqu’un') };
            delete out[k];
          } else if (cur && cur.v === x.v) delete out[k];
          else if (cur) cur.base = norm(data.row[col]);     // saisie poursuivie pendant l'envoi : nouvelle base
        });
      }
    } finally {
      flushing = false;
      if (!stale && live(t, d)) {
        saveOut(); saveConf(); saveCache(d);
        emit('pending', pendingCount()); emit('conflict', conflicts()); emit('data', { fromCache: false, local: true });
      }
    }
    if (!stale && live(t, d) && pendingCount() && navigator.onLine) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 1500); }
  }
  const conflicts = () => Object.entries(conf).filter(([, x]) => D && x && x.ident === D.ident && D.days.some(d => d.day === x.date)).map(([k, x]) => Object.assign({ key: k }, x));
  function resolve(k, choice) {
    const x = conf[k]; if (!x || !D || x.ident !== D.ident) return;
    delete conf[k]; saveConf();
    if (choice === 'mine') {
      out[k] = { c: x.c, date: x.date, f: x.f, v: x.mine, base: x.server, ident: D.ident, stay: D.stay, at: Date.now() };
      saveOut(); flush();
    } else {
      // On reprend la valeur du serveur : elle est déjà dans les données.
      emit('data', { local: true });
    }
    emit('conflict', conflicts()); emit('pending', pendingCount());
  }

  // ---------- profils ----------
  async function saveParticipant(pid, changes) {
    const t = C.ticket(), d = D;
    const p = person(pid); if (!p) throw { code: 'ACCES_REFUSE', message: MSG.ACCES_REFUSE };
    if (!navigator.onLine) throw { code: 'HORS_LIGNE', message: 'Pas de réseau : réessayez une fois connecté.' };
    const base = {}; Object.keys(changes).forEach(k => { base[k] = norm(p[k]); });
    const { data, error } = await sb().rpc('save_participant', { p_participant: pid, p_changes: changes, p_base: base });
    guard(t, d);
    if (error) throw err(error);
    d.people = d.people.map(x => (x.id === pid ? Object.assign({}, x, data.row) : x)); saveCache(d);
    emit('data', { local: true });
    return data;   // data.conflicts : champs modifiés entre-temps (la valeur actuelle est conservée)
  }

  // ---------- rendez-vous ----------
  // Heure de Paris -> instant ISO (décembre-janvier : pas de changement d'heure, mais calcul exact quand même).
  function parisISO(date, hhmm) {
    if (!hhmm) return null;
    const [y, m, d] = date.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, h, mi);
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
    const g = t => +p.find(x => x.type === t).value;
    const asParis = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'));
    return new Date(guess - (asParis - guess)).toISOString();
  }
  function parisHM(iso) {
    if (!iso) return '';
    return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  }
  function eventsOf(date) {
    const id = dayId(date); if (!id) return [];
    return D.events.filter(e => e.day_id === id).map(e => Object.assign({}, e, { people: D.evp.filter(x => x.event_id === e.id).map(x => x.participant_id) }))
      .sort((a, b) => (a.starts_at || '9').localeCompare(b.starts_at || '9') || a.title.localeCompare(b.title, 'fr'));
  }
  const KIND = { esf: 'Cours ESF', repas: 'Repas', activite: 'Activité', rdv: 'Rendez-vous', transport: 'Transport', autre: 'Autre', apero: 'Apéro', restaurant: 'Restaurant', activite_jeunes: 'Activité jeunes', groupe_ski: 'Groupe de ski', reveillon: 'Réveillon' };
  function eventLines(date) {
    const ev = eventsOf(date); if (!ev.length) return [];
    return ['Rendez-vous :'].concat(ev.map(e => {
      const t = e.starts_at ? parisHM(e.starts_at).replace(/^0/, '').replace(':', ' h ') : '';
      const who = e.people.length ? ' (' + e.people.map(pname).join(', ') + ')' : '';
      return '· ' + (t ? t + ', ' : '') + e.title + (e.location ? ', ' + e.location : '') + who;
    }));
  }
  function needOnline() { if (!navigator.onLine) throw { code: 'HORS_LIGNE', message: 'Pas de réseau : réessayez une fois connecté.' }; }
  async function addEvent(o) {
    needOnline();
    const t = C.ticket(), d = D;
    const id = dayId(o.date); if (!id) throw { code: 'ACCES_REFUSE', message: MSG.ACCES_REFUSE };
    const row = { stay_id: d.stay, day_id: id, kind: o.kind || 'autre', title: o.title, starts_at: parisISO(o.date, o.start), ends_at: parisISO(o.date, o.end), location: norm(o.location), notes: norm(o.notes) };
    const { data, error } = await sb().from('events').insert(row).select('*').single();
    guard(t, d);
    if (error) throw err(error);
    d.events.push(data); saveCache(d); emit('data', { local: true });
    return data;
  }
  async function updateEvent(eid, o) {
    needOnline();
    const t = C.ticket(), d = D;
    const e = D.events.find(x => x.id === eid); if (!e) throw { code: 'RENDEZ_VOUS_INCONNU', message: MSG.RENDEZ_VOUS_INCONNU };
    const date = (D.days.find(d => d.id === e.day_id) || {}).day;
    const next = { kind: o.kind, title: o.title, starts_at: parisISO(date, o.start), ends_at: parisISO(date, o.end), location: norm(o.location), notes: norm(o.notes) };
    const changes = {}, base = {};
    Object.keys(next).forEach(k => {
      const was = norm(e[k]);
      const same = (k === 'starts_at' || k === 'ends_at') ? (was && next[k] ? Date.parse(was) === Date.parse(next[k]) : was === next[k]) : was === next[k];
      if (!same) { changes[k] = next[k]; base[k] = was; }
    });
    if (!Object.keys(changes).length) return { conflicts: [] };
    const { data, error } = await sb().rpc('save_event', { p_event: eid, p_changes: changes, p_base: base });
    guard(t, d);
    if (error) throw err(error);
    d.events = d.events.map(x => (x.id === eid ? data.row : x)); saveCache(d); emit('data', { local: true });
    return data;
  }
  async function deleteEvent(eid) {
    needOnline();
    const t = C.ticket(), d = D;
    const { data, error } = await sb().from('events').delete().eq('id', eid).select('id');
    guard(t, d);
    if (error) throw err(error);
    if (!data || !data.length) throw { code: 'ACCES_REFUSE', message: MSG.ACCES_REFUSE };
    d.events = d.events.filter(x => x.id !== eid); d.evp = d.evp.filter(x => x.event_id !== eid); saveCache(d); emit('data', { local: true });
  }
  async function joinEvent(eid, pid, yes) {
    needOnline();
    const t = C.ticket(), d = D;
    if (yes) {
      const { error } = await sb().from('event_participants').insert({ stay_id: d.stay, event_id: eid, participant_id: pid });
      guard(t, d);
      if (error && error.code !== '23505') throw err(error);
      if (!d.evp.some(x => x.event_id === eid && x.participant_id === pid)) d.evp.push({ event_id: eid, participant_id: pid });
    } else {
      const { data, error } = await sb().from('event_participants').delete().eq('event_id', eid).eq('participant_id', pid).select('event_id');
      guard(t, d);
      if (error) throw err(error);
      if (!data || !data.length) throw { code: 'ACCES_REFUSE', message: MSG.ACCES_REFUSE };
      d.evp = d.evp.filter(x => !(x.event_id === eid && x.participant_id === pid));
    }
    saveCache(d); emit('data', { local: true });
  }

  // ---------- photos (stockage privé du séjour) ----------
  function readImage(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file), img = new Image();
      img.onload = () => { URL.revokeObjectURL(u); res(img); };
      img.onerror = () => { URL.revokeObjectURL(u); rej({ code: 'PHOTO_ILLISIBLE', message: MSG.PHOTO_ILLISIBLE }); };
      img.src = u;
    });
  }
  async function shrink(file) {
    const img = await readImage(file), r = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * r)), h = Math.max(1, Math.round(img.naturalHeight * r));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(img, 0, 0, w, h);
    let blob = await new Promise(x => cv.toBlob(x, 'image/jpeg', 0.82));
    if (blob && blob.size > 9.5 * 1048576) blob = await new Promise(x => cv.toBlob(x, 'image/jpeg', 0.6));
    if (!blob || blob.size > 9.5 * 1048576) throw { code: 'PHOTO_TROP_LOURDE', message: MSG.PHOTO_TROP_LOURDE };
    return { blob, w, h };
  }
  async function uploadPhoto(file, date, caption) {
    needOnline();
    const t = C.ticket(), d = D, dayRef = dayId(date);
    const c = sb(), { blob, w, h } = await shrink(file);
    guard(t, d);
    const id = crypto.randomUUID(), path = d.stay + '/' + id + '.jpg';
    const ins = await c.from('photos').insert({ id, stay_id: d.stay, day_id: dayRef, storage_path: path, width: w, height: h, caption: norm(caption), taken_at: new Date().toISOString() }).select('id,day_id,uploaded_by,storage_path,caption,width,height,created_at').single();
    guard(t, d);
    if (ins.error) throw err(ins.error);
    const up = await c.storage.from('avoriaz-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
    guard(t, d);
    if (up.error) { await removePhoto(ins.data).catch(() => {}); throw err(up.error); }
    d.photos.push(ins.data); saveCache(d); emit('data', { local: true });
    return ins.data;
  }
  const urls = new Map();
  async function photoUrl(ph) {
    const hit = urls.get(ph.id); if (hit && hit.exp > Date.now()) return hit.url;
    const t = C.ticket();
    const { data, error } = await sb().storage.from('avoriaz-photos').createSignedUrl(ph.storage_path, 3600);
    guard(t);   // lien signé demandé par un autre profil : jamais gardé ni affiché
    if (error) throw err(error);
    urls.set(ph.id, { url: data.signedUrl, exp: Date.now() + 50 * 60000 });
    return data.signedUrl;
  }
  // Suppression : la ligne d'abord (la base met le fichier en file de suppression),
  // puis le fichier, puis la file. Un fichier non supprimé reste en file, repris plus tard.
  async function removePhoto(ph) {
    needOnline();
    const t = C.ticket(), d = D, c = sb();
    const del = await c.from('photos').delete().eq('id', ph.id).select('id');
    guard(t, d);
    if (del.error) throw err(del.error);
    if (!del.data || !del.data.length) throw { code: 'ACCES_REFUSE', message: MSG.ACCES_REFUSE };
    d.photos = d.photos.filter(x => x.id !== ph.id); saveCache(d); emit('data', { local: true });
    await purgeQueue(t, d);
  }
  async function purgeQueue(t, d) {
    const c = sb();
    const q = await c.from('storage_purge_queue').select('id,storage_path').eq('stay_id', d.stay);
    if (!live(t, d) || q.error || !q.data || !q.data.length) return;
    const rm = await c.storage.from('avoriaz-photos').remove(q.data.map(x => x.storage_path));
    if (!live(t, d) || rm.error) return;
    for (const x of q.data) { await c.from('storage_purge_queue').delete().eq('id', x.id); if (!live(t, d)) return; }
  }
  const photosOf = date => { const id = dayId(date); return id ? D.photos.filter(p => p.day_id === id) : []; };

  // ---------- reprise des données locales de ce téléphone ----------
  // Volontaire, champ par champ, sans jamais écraser une valeur déjà présente dans le séjour.
  function localSummary(ST) {
    const days = new Set(D ? D.days.map(d => d.day) : []);
    const plan = Object.entries(ST.jours || {}).filter(([d, o]) => days.has(d) && PLAN.some(f => typeof o[f] === 'string' && o[f].trim()));
    const carnet = Object.entries(ST.carnet || {}).filter(([d, o]) => days.has(d) && Object.keys(JOUR).some(f => o[f] != null && o[f] !== ''));
    const levels = Object.values(ST.tribu || {}).filter(p => p && p.nom && (p.niveau || p.esf));
    return { plan: plan.length, carnet: carnet.length, levels: levels.length };
  }
  async function checksum(obj) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(obj)));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  }
  async function alreadyImported(ST) {
    if (!active()) return false;
    const t = C.ticket(), d = D;
    const sum = await checksum({ jours: ST.jours, carnet: ST.carnet, tribu: ST.tribu });
    guard(t, d);
    const { data } = await sb().from('data_imports').select('id').eq('stay_id', d.stay).eq('checksum', sum);
    guard(t, d);
    return !!(data && data.length);
  }
  const simple = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  async function pushLocal(ST) {
    needOnline();
    const tk = C.ticket(), dd = D;
    const rep = { plan: 0, carnet: 0, levels: 0, kept: 0 };
    const days = new Set(dd.days.map(d => d.day));
    if (canEditProgram()) {
      for (const [d, o] of Object.entries(ST.jours || {})) {
        if (!days.has(d)) continue;
        const changes = {}, base = {};
        PLAN.forEach(f => { if (typeof o[f] === 'string' && o[f].trim()) { if (serverValue('jours', d, f) == null) { changes[f] = o[f]; base[f] = null; } else rep.kept++; } });
        if (!Object.keys(changes).length) continue;
        const { data, error } = await sb().rpc('save_day_plan', { p_day: dayId(d), p_changes: changes, p_base: base });
        guard(tk, dd);
        if (error) throw err(error);
        dd.plans[data.row.day_id] = data.row; rep.plan += data.applied.length; rep.kept += data.conflicts.length;
      }
    }
    for (const [d, o] of Object.entries(ST.carnet || {})) {
      if (!days.has(d)) continue;
      const changes = {}, base = {};
      Object.entries(JOUR).forEach(([f, col]) => { const v = o[f]; if (v != null && v !== '') { if (serverValue('carnet', d, f) == null) { changes[col] = v; base[col] = null; } else rep.kept++; } });
      if (!Object.keys(changes).length) continue;
      const { data, error } = await sb().rpc('save_journal', { p_day: dayId(d), p_changes: changes, p_base: base });
      guard(tk, dd);
      if (error) throw err(error);
      dd.journals = dd.journals.filter(j => j.id !== data.row.id); dd.journals.push(data.row);
      rep.carnet += data.applied.length; rep.kept += data.conflicts.length;
    }
    for (const p of Object.values(ST.tribu || {})) {
      if (!p || !p.nom) continue;
      const match = dd.people.filter(x => simple(x.first_name) === simple(p.nom) || simple(x.display_name) === simple(p.nom));
      if (match.length !== 1 || !canManage(match[0].id)) continue;
      const t = match[0], changes = {}, base = {};
      if (p.niveau && !t.ski_level) { changes.ski_level = p.niveau; base.ski_level = null; }
      if (p.esf === true && !t.esf_lessons) { changes.esf_lessons = true; base.esf_lessons = false; }
      if (!Object.keys(changes).length) continue;
      const { data, error } = await sb().rpc('save_participant', { p_participant: t.id, p_changes: changes, p_base: base });
      guard(tk, dd);
      if (error) throw err(error);
      dd.people = dd.people.map(x => (x.id === t.id ? Object.assign({}, x, data.row) : x)); rep.levels += data.applied.length;
    }
    try {
      const sum = await checksum({ jours: ST.jours, carnet: ST.carnet, tribu: ST.tribu });
      guard(tk, dd);
      await sb().from('data_imports').insert({ stay_id: dd.stay, participant_id: me(), source: 'v9-local', checksum: sum, summary: rep });
    } catch (e) {}
    guard(tk, dd);
    saveCache(dd); emit('data', { local: true });
    return rep;
  }

  // ---------- temps réel et reconnexions ----------
  let ch = null, chStay = null, rtState = 'off', reloadTimer = 0;
  const pendingParts = new Set();
  function startRealtime() {
    if (!active()) return;
    if (ch && chStay === D.stay && rtState !== 'error') return;
    stopRealtime();
    const c = sb(), stay = D.stay, chan = c.channel('avz10-sync-' + stay);
    ['days', 'day_plans', 'journal_entries', 'events', 'event_participants', 'photos', 'participants', 'guardianships'].forEach(t =>
      chan.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: 'stay_id=eq.' + stay }, () => {
        pendingParts.add(TABLE_OF[t]);
        clearTimeout(reloadTimer); reloadTimer = setTimeout(reloadParts, 300);
      }));
    let first = true;
    chan.subscribe(st => {
      if (ch !== chan) return;
      if (st === 'SUBSCRIBED') {
        const wasDown = rtState !== 'on';
        rtState = 'on';
        if (!first && wasDown) load();     // reconnexion : événements peut-être manqués, on recharge tout
        first = false;
      } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') rtState = 'error';
      else if (st === 'CLOSED') rtState = 'off';
    });
    ch = chan; chStay = stay;
  }
  function stopRealtime() { if (ch) { try { sb().removeChannel(ch); } catch (e) {} } ch = null; chStay = null; rtState = 'off'; }
  async function reloadParts() {
    if (!active() || !navigator.onLine) return;
    const t = C.ticket(), d = D;
    const parts = [...pendingParts]; pendingParts.clear();
    try { await loadParts(parts, t, d); saveCache(d); emit('data', { fromCache: false, remote: parts }); }
    catch (e) { if (isOb(e) || !live(t, d)) return; const x = err(e); if (!isNet(x)) { lastError = x; emit('error', x); } }
  }

  function boot() {
    // Profil relié : à chaque changement (sortie, révocation, autre profil), les données de
    // l'ancien profil sont effacées de ce téléphone avant tout nouvel affichage ou envoi.
    let lastIdent = LS.get(K_IDENT, null);
    C.on('state', s => {
      const cur = identOf(s.membership);
      if (cur === lastIdent) return;
      if (lastIdent) purge(lastIdent);
      lastIdent = cur;
      try { if (cur) localStorage.setItem(K_IDENT, JSON.stringify(cur)); else localStorage.removeItem(K_IDENT); } catch (e) {}
      stopRealtime(); D = null; feature = null; urls.clear(); pendingParts.clear(); lastError = null;
      emit('identity', cur); setMode();
      load();
    });
    C.on('resync', () => load());
    addEventListener('online', () => { flush().then(load); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && active() && navigator.onLine && (!D.loadedAt || Date.now() - Date.parse(D.loadedAt) > 30000)) load();
    });
    if (M()) load();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.AvzShared = {
    on, active, feature: () => feature, load, value, record, edit, flush, pendingCount, conflicts, resolve,
    weekDay, journalsOf, groupPeople, canEditProgram, canManage, saveParticipant, person, pname,
    eventsOf, eventLines, addEvent, updateEvent, deleteEvent, joinEvent, parisHM, KIND,
    photosOf, uploadPhoto, photoUrl, removePhoto, localSummary, pushLocal, alreadyImported,
    lastError: () => lastError, realtime: () => rtState, data: () => D, me
  };
})();

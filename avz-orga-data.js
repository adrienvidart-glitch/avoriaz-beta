/* Avoriaz v10.1 · Plannings et organisation pratique · couche de données (aucun accès au DOM)
 *
 * Source unique : les événements de l'agenda sont ceux du séjour partagé (AvzShared,
 * table events). Apéros, restaurants, repas, activités des petits adultes et groupes
 * de ski en sont des vues ; leurs informations propres viennent de la migration 009.
 *
 *   AvzOrga.on('data', fn)      données (re)chargées ou modifiées
 *   AvzOrga.on('identity', fn)  profil de ce téléphone changé (ou retiré) : tout réafficher
 *   AvzOrga.on('queue', fn)     file d'attente hors ligne (nombre d'envois en attente)
 *   AvzOrga.on('conflict', fn)  modification concurrente refusée champ par champ
 *   AvzOrga.on('error', fn)     envoi en attente refusé par le serveur
 *
 * Écritures : uniquement par les fonctions SQL de 009 (droits contrôlés côté serveur).
 * Identifiants créés par l'appli : un envoi rejoué (file hors ligne) ne crée pas de doublon.
 *
 * Isolation : cache et file d'attente rangés par « séjour|participant ». Au changement de
 * profil, à la sortie du séjour ou à la révocation, tout ce qui concerne l'ancien profil
 * est effacé du téléphone, file d'attente comprise.
 *
 * Réponses tardives : chaque opération prend un ticket AvzCloud avant son premier await et
 * le vérifie après chaque await ; une réponse arrivée après un changement de profil n'est
 * jamais écrite (code OBSOLETE, jamais affiché).
 */
(function () {
  'use strict';

  const K_CACHE = 'avz10-orga', K_QUEUE = 'avz10-orga-file';
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  // Tables de 009 et leur clé primaire.
  const TABLES = {
    event_details: 'event_id', event_rsvps: 'id', event_items: 'id', shopping_items: 'id', meal_roles: 'id',
    polls: 'id', poll_options: 'id', poll_votes: 'id', presence: 'participant_id', ski_choices: 'id',
    lift_hours: 'id', return_plans: 'id', petits_adultes: 'participant_id',
    compta_members: 'participant_id', compta_settings: 'stay_id', expenses: 'id', expense_shares: 'id', settlements: 'id'
  };
  const MSG = {
    NON_INSTALLE: 'Les plannings ne sont pas encore installés sur le séjour (script SQL 009).',
    NON_RELIE: 'Reliez d’abord ce téléphone à votre profil, dans La Tribu > Groupe.',
    HORS_LIGNE: 'Pas de réseau : réessayez une fois connecté.',
    ACCES_REFUSE: 'Action réservée à d’autres personnes du groupe.',
    DATE_INVALIDE: 'Cette date n’est pas dans le séjour.',
    TITRE_REQUIS: 'Donnez un titre.',
    LIBELLE_REQUIS: 'Indiquez un libellé.',
    QUESTION_REQUISE: 'Posez une question.',
    RENDEZ_VOUS_INCONNU: 'Ce rendez-vous n’existe plus.',
    PARTICIPANT_INCONNU: 'Cette personne n’est pas dans le séjour.',
    STATUT_INVALIDE: 'Réponse invalide.',
    PAS_INSCRIT: 'Inscription introuvable.',
    SONDAGE_INCONNU: 'Ce sondage n’existe plus.',
    SONDAGE_CLOS: 'Ce sondage est clos.',
    OPTION_INCONNUE: 'Ce choix n’existe plus.',
    DEJA_CONVERTI: 'Ce sondage est déjà devenu un événement.',
    TROP_D_OPTIONS: 'Douze choix au plus.',
    DUREE_INVALIDE: 'Partage de position : 30 minutes au plus.',
    POSITION_INVALIDE: 'Position invalide.',
    STYLE_INVALIDE: 'Style de ski inconnu.',
    HEURE_REQUISE: 'Indiquez l’heure.',
    HEURE_HORS_JOUR: 'L’heure doit être le jour choisi.',
    HORAIRE_INCONNU: 'Cet horaire de remontée n’existe plus pour ce jour.',
    VERIFICATION_PAR_UN_AUTRE: 'La vérification doit être faite par une autre personne.',
    DEJA_PETIT_ADULTE: 'Les jeunes adultes font déjà partie des petits adultes.',
    RESERVE_AUX_MINEURS: 'Réservé aux personnes mineures.',
    RESERVE_AUX_MAJEURS: 'Réservé aux personnes majeures.',
    AUCUN_PARTICIPANT: 'Choisissez au moins une personne.',
    MONTANT_INVALIDE: 'Montant invalide.',
    CONFLIT_VERSION: 'Cette dépense a été modifiée entre-temps : rechargez-la avant de la changer.',
    REPARTITION_INVALIDE: 'Répartition invalide.',
    PAS_UN_RESTAURANT: 'Seule l’addition d’un restaurant peut être transférée.',
    DEJA_TRANSFERE: 'L’addition de ce restaurant est déjà dans les comptes.',
    AUCUN_CONVIVE: 'Personne n’a répondu « Je viens » : rien à répartir.',
    MONTANT_INFERIEUR_ACOMPTE: 'L’addition est inférieure à l’acompte déjà versé.',
    PAYEUR_ACOMPTE_MANQUANT: 'Indiquez qui a versé l’acompte.',
    PAYEUR_REQUIS: 'Indiquez qui a réglé l’addition.',
    APPORT_INCONNU: 'Cet apport n’existe plus.',
    ROLE_INVALIDE: 'Rôle inconnu.',
    DONNEES_INVALIDES: 'Données invalides.'
  };

  const listeners = {};
  function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => { listeners[ev] = listeners[ev].filter(f => f !== fn); }; }
  function emit(ev, d) { (listeners[ev] || []).forEach(fn => { try { fn(d); } catch (e) { console.error(e); } }); }

  const Cloud = () => window.AvzCloud;
  const Shared = () => window.AvzShared;
  const client = () => (Cloud() && Cloud().client ? Cloud().client() : null);
  const membership = () => { const c = Cloud(); return c ? c.state().membership : null; };
  const identOf = m => (m && m.stay_id && m.participant_id ? m.stay_id + '|' + m.participant_id : null);
  const ident = () => identOf(membership());
  const ticket = () => Cloud().ticket();
  const valid = t => !!(Cloud() && Cloud().valid(t));
  const OBSOLETE = () => Cloud().OBSOLETE();
  const isObsolete = e => !!(e && e.code === 'OBSOLETE');
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const nowIso = () => new Date().toISOString();

  function isNetwork(e) {
    const raw = String((e && (e.message || e.msg)) || e || '');
    return !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network|fetch/i.test(raw) && !(e && e.code && /^[0-9A-Z]{5}$/.test(e.code));
  }
  function err(e) {
    if (isObsolete(e)) return e;
    if (e && e.code && MSG[e.code] && e.message) return e;
    const raw = String((e && (e.message || e.msg)) || e || '');
    const code = (e && e.code) || '';
    if (code === 'PGRST202' || code === 'PGRST205' || /Could not find the (function|table)/i.test(raw)) return { code: 'NON_INSTALLE', message: MSG.NON_INSTALLE };
    if (code === '23514') return { code: 'VALEUR_INVALIDE', message: 'Une valeur saisie n’est pas acceptée (format ou limite).' };
    if (code === '23503') return { code: 'LIEN_INVALIDE', message: 'Cette personne ou cet élément est encore utilisé ailleurs (comptes, plannings).' };
    const k = Object.keys(MSG).sort((a, b) => b.length - a.length).find(x => raw.indexOf(x) >= 0);
    if (k) return { code: k, message: MSG[k] };
    if (isNetwork(e)) return { code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    return Cloud() ? Cloud().errInfo(e) : { code: 'INCONNU', message: raw };
  }
  function need(t) {
    if (t && !valid(t)) throw OBSOLETE();
    const c = client();
    if (!c || !(t ? t.ident : ident())) throw { code: 'NON_RELIE', message: MSG.NON_RELIE };
    return c;
  }

  // ---------------------------------------------------------------- état local
  function blank(id) {
    const t = {}; Object.keys(TABLES).forEach(k => { t[k] = {}; });
    return { ident: id, stay: id ? id.split('|')[0] : null, me: id ? id.split('|')[1] : null, t, families: [], secrets: {},
             gps: [], localEvents: {}, deleted: {}, installed: null, loadedAt: null, fromCache: false, error: null };
  }
  let O = blank(ident());
  const index = (rows, k) => { const o = {}; (rows || []).forEach(r => { o[r[k]] = r; }); return o; };
  const rowsOf = n => Object.values(O.t[n] || {});

  function save(t) {
    if (!t || !valid(t) || O.ident !== t.ident) return;
    LS.set(K_CACHE, { ident: O.ident, savedAt: nowIso(),
      data: { t: O.t, families: O.families, secrets: O.secrets, localEvents: O.localEvents, deleted: O.deleted } });
  }
  function restore(id) {
    const c = LS.get(K_CACHE, null);
    if (!c || c.ident !== id || !c.data) return false;
    O.t = Object.assign(blank(id).t, c.data.t || {}); O.families = c.data.families || []; O.secrets = c.data.secrets || {};
    O.localEvents = c.data.localEvents || {}; O.deleted = c.data.deleted || {};
    O.installed = true; O.fromCache = true; O.loadedAt = Date.parse(c.savedAt) || null;
    return true;
  }
  // Tout ce qui n'appartient pas au profil actuel est effacé du téléphone.
  function purgeOthers(id) {
    const c = LS.get(K_CACHE, null); if (c && c.ident !== id) LS.del(K_CACHE);
    const q = LS.get(K_QUEUE, null); if (q && q.ident !== id) LS.del(K_QUEUE);
  }

  // ---------------------------------------------------------------- chargement
  // Révision locale : augmente à chaque changement (saisie, réponse du serveur, temps réel).
  // Un chargement commencé avant un changement est périmé : il est ignoré et relancé.
  let loadSeq = 0, rev = 0, staleLoads = 0;
  async function load() {
    const t = ticket(), id = t.ident;
    if (!id) { O = blank(null); emit('data'); return O; }
    if (O.ident !== id) { purgeOthers(id); O = blank(id); }
    if (!O.loadedAt) restore(id);
    if (!navigator.onLine) { emit('data'); return O; }
    const c = need(t), s = id.split('|')[0], seq = ++loadSeq, names = Object.keys(TABLES), r0 = rev;
    const res = await Promise.all([
      ...names.map(n => c.from(n).select('*').eq('stay_id', s)),
      c.from('families').select('id,name').eq('stay_id', s).order('name'),
      c.from('event_secrets').select('*').eq('stay_id', s)
    ]);
    if (!valid(t) || seq !== loadSeq) throw OBSOLETE();
    if (rev !== r0 && staleLoads < 3) { staleLoads++; refetch(); return O; }
    staleLoads = 0;
    if (res.some(r => r.error && err(r.error).code === 'NON_INSTALLE')) { O.installed = false; emit('data'); return O; }
    const bad = res.find(r => r.error);
    if (bad) { O.error = err(bad.error); emit('data'); return O; }
    names.forEach((n, i) => { O.t[n] = index(res[i].data, TABLES[n]); });
    O.families = res[names.length].data || []; O.secrets = index(res[names.length + 1].data, 'event_id');
    O.installed = true; O.fromCache = false; O.loadedAt = Date.now(); O.error = null;
    pruneLocal();
    save(t); emit('data');
    startRealtime();
    flush().catch(() => {});
    refreshGps().catch(() => {});
    return O;
  }
  // Une copie locale d'événement s'efface dès que le séjour partagé a la même version (ou plus récente).
  function pruneLocal() {
    const sh = sharedEvents(), byId = {}; sh.forEach(e => { byId[e.id] = e; });
    Object.keys(O.localEvents).forEach(id => {
      const l = O.localEvents[id], s = byId[id];
      if (s && !l._pending && Date.parse(s.updated_at || 0) >= Date.parse(l.updated_at || 0)) delete O.localEvents[id];
    });
    Object.keys(O.deleted).forEach(id => { if (!byId[id] && !pendingFor(id)) delete O.deleted[id]; });
  }

  // ---------------------------------------------------------------- temps réel
  let ch = null, chKey = null;
  function startRealtime() {
    const c = client(), t = ticket(); if (!c || !t.ident || chKey === t.ident) return;
    stopRealtime();
    const s = t.ident.split('|')[0];
    ch = c.channel('avz10-orga-' + s);
    Object.keys(TABLES).forEach(n => ch.on('postgres_changes', { event: '*', schema: 'public', table: n, filter: 'stay_id=eq.' + s }, p => onChange(n, p, t)));
    ch.subscribe(); chKey = t.ident;
  }
  function stopRealtime() { if (ch && client()) { try { client().removeChannel(ch); } catch (e) {} } ch = null; chKey = null; }
  let gpsTimer = null;
  function onChange(n, p, t) {
    if (!valid(t) || O.ident !== t.ident) return;
    rev++;
    const k = TABLES[n];
    if (p.eventType === 'DELETE') { const old = p.old || {}; if (old[k] !== undefined) delete O.t[n][old[k]]; }
    else if (p.new && p.new[k] !== undefined) O.t[n][p.new[k]] = p.new;
    save(t); emit('data', { table: n });
    if (n === 'presence') { clearTimeout(gpsTimer); gpsTimer = setTimeout(() => refreshGps().catch(() => {}), 300); }
  }

  // ---------------------------------------------------------------- écritures
  const QUEUEABLE = new Set(['plan_create', 'plan_save', 'plan_delete', 'event_secret_set', 'rsvp_set', 'rsvp_invite', 'rsvp_parent',
    'item_save', 'item_delete', 'item_to_shopping', 'shopping_save', 'shopping_delete', 'meal_role_set', 'poll_create',
    'poll_option_add', 'poll_vote', 'presence_set', 'ski_choice_set', 'return_plan_save', 'return_plan_delete',
    'expense_save', 'expense_delete', 'settlement_save', 'settlement_delete']);
  const queue = () => { const q = LS.get(K_QUEUE, null); return q && q.ident === O.ident ? q.items : []; };
  const pending = () => queue().length;
  const pendingFor = id => queue().some(it => JSON.stringify(it.args).indexOf(id) >= 0);
  function enqueue(t, fn, args) {
    let q = LS.get(K_QUEUE, null);
    if (!q || q.ident !== t.ident) q = { ident: t.ident, items: [] };
    q.items.push({ q: uuid(), fn, args, at: nowIso() });
    LS.set(K_QUEUE, q); emit('queue', q.items.length);
  }

  async function call(fn, args) {
    const t = ticket(); const c = need(t);
    applyLocal(fn, args);
    save(t); emit('data');
    if (!navigator.onLine) {
      if (!QUEUEABLE.has(fn)) { load().catch(() => {}); throw { code: 'HORS_LIGNE', message: MSG.HORS_LIGNE }; }
      enqueue(t, fn, args); return { queued: true };
    }
    let r;
    try { r = await c.rpc(fn, args); } catch (e) { r = { error: e }; }
    if (!valid(t)) throw OBSOLETE();
    if (r.error) {
      if (isNetwork(r.error) && QUEUEABLE.has(fn)) { enqueue(t, fn, args); return { queued: true }; }
      const e = err(r.error);
      load().catch(() => {});      // on revient à l'état du serveur
      throw e;
    }
    applyResult(fn, args, r.data);
    save(t); emit('data');
    return r.data;
  }

  let flushing = false;
  async function flush() {
    if (flushing || !navigator.onLine) return 0;
    const t = ticket(); if (!t.ident) return 0;
    let sent = 0; const failed = [];
    flushing = true;
    try {
      for (;;) {
        const q = LS.get(K_QUEUE, null);
        if (!q || q.ident !== t.ident || !q.items.length || !valid(t)) break;
        const it = q.items[0];
        let r;
        try { r = await need(t).rpc(it.fn, it.args); } catch (e) { r = { error: e }; }
        if (!valid(t)) break;                                   // profil changé : rien n'est écrit
        if (r.error && isNetwork(r.error)) break;               // toujours hors réseau : on garde la file
        const q2 = LS.get(K_QUEUE, null);
        if (q2 && q2.ident === t.ident && q2.items.length && q2.items[0].q === it.q) { q2.items.shift(); LS.set(K_QUEUE, q2); }
        if (r.error) failed.push({ fn: it.fn, error: err(r.error) }); else { applyResult(it.fn, it.args, r.data); sent++; }
      }
    } finally { flushing = false; }
    if (!valid(t)) return sent;
    emit('queue', pending());
    if (failed.length) emit('error', failed);
    if (sent || failed.length) { save(t); load().catch(() => {}); }
    return sent;
  }

  // Effet immédiat sur l'écran (avant la réponse du serveur, ou hors ligne).
  function put(n, row) { O.t[n][row[TABLES[n]]] = Object.assign({}, O.t[n][row[TABLES[n]]] || {}, row); }
  function applyLocal(fn, a) {
    rev++;
    const me = O.me, st = O.stay, at = nowIso();
    switch (fn) {
      case 'plan_create': {
        const ev = Object.assign({ id: a.p_id, stay_id: st, kind: 'autre', created_by: me, created_at: at, updated_at: at, _pending: true }, a.p_event);
        ev.day_id = dayIdOf(ev.starts_at ? parisDate(ev.starts_at) : ev.day) || ev.day_id || null;
        O.localEvents[a.p_id] = ev;
        put('event_details', Object.assign({ event_id: a.p_id, stay_id: st, audience: 'tous', status: 'confirme', needs_parent_ok: false, version: 1 }, a.p_details || {},
          isMajor(me) ? {} : { status: 'propose', audience: 'petits_adultes' }));
        break;
      }
      case 'plan_save': {
        const ev = event(a.p_event); if (!ev) break;
        const evF = ['kind', 'title', 'starts_at', 'ends_at', 'location', 'notes'], c = a.p_changes || {};
        const e2 = Object.assign({}, ev, { updated_at: at, _pending: true });
        evF.forEach(k => { if (k in c) e2[k] = c[k]; });
        if ('starts_at' in c && c.starts_at) e2.day_id = dayIdOf(parisDate(c.starts_at)) || e2.day_id;
        if ('day' in c && c.day && !c.starts_at) e2.day_id = dayIdOf(c.day) || e2.day_id;
        O.localEvents[ev.id] = e2;
        const d = Object.assign({}, O.t.event_details[ev.id] || { event_id: ev.id, stay_id: st });
        Object.keys(c).forEach(k => { if (evF.indexOf(k) < 0 && k !== 'day') d[k] = c[k]; });
        put('event_details', d);
        break;
      }
      case 'plan_delete': O.deleted[a.p_event] = true; break;
      case 'rsvp_set': {
        const old = rowsOf('event_rsvps').find(r => r.event_id === a.p_event && r.participant_id === a.p_participant);
        if (a.p_status === null) { if (old) delete O.t.event_rsvps[old.id]; break; }
        if (a.p_status === 'invite' && old) break;
        put('event_rsvps', Object.assign({ id: old ? old.id : 'local-' + a.p_event + a.p_participant, stay_id: st, event_id: a.p_event, participant_id: a.p_participant, parent_ok: null }, old || {}, { status: a.p_status, updated_at: at, _pending: true }));
        break;
      }
      case 'rsvp_parent': {
        const old = rowsOf('event_rsvps').find(r => r.event_id === a.p_event && r.participant_id === a.p_child);
        if (old) put('event_rsvps', Object.assign({}, old, { parent_ok: a.p_ok, parent_by: me }));
        break;
      }
      case 'rsvp_invite':
        (a.p_participants || []).forEach(pid => { if (!rowsOf('event_rsvps').some(r => r.event_id === a.p_event && r.participant_id === pid))
          put('event_rsvps', { id: 'local-' + a.p_event + pid, stay_id: st, event_id: a.p_event, participant_id: pid, status: 'invite', _pending: true }); });
        break;
      case 'item_save': put('event_items', Object.assign({ id: a.p_id, stay_id: st, event_id: a.p_event, category: 'autre', status: 'a_prevoir', created_by: me }, O.t.event_items[a.p_id] || {}, a.p_changes, { _pending: true })); break;
      case 'item_delete': delete O.t.event_items[a.p_id]; break;
      case 'shopping_save': put('shopping_items', Object.assign({ id: a.p_id, stay_id: st, list: 'courses', status: 'a_acheter', created_by: me, created_at: at }, O.t.shopping_items[a.p_id] || {}, a.p_changes, { _pending: true })); break;
      case 'shopping_delete': delete O.t.shopping_items[a.p_id]; break;
      case 'item_to_shopping': {
        const it = O.t.event_items[a.p_item]; if (!it || it.shopping_item_id) break;
        put('shopping_items', { id: a.p_shopping_id, stay_id: st, list: 'courses', status: 'a_acheter', label: it.label, unit: it.qty || null, event_id: it.event_id, created_by: me, _pending: true });
        put('event_items', Object.assign({}, it, { shopping_item_id: a.p_shopping_id }));
        break;
      }
      case 'meal_role_set': {
        const old = rowsOf('meal_roles').find(r => r.event_id === a.p_event && r.participant_id === a.p_participant && r.role === a.p_role);
        if (a.p_on && !old) put('meal_roles', { id: 'local-' + a.p_event + a.p_participant + a.p_role, stay_id: st, event_id: a.p_event, participant_id: a.p_participant, role: a.p_role, _pending: true });
        if (!a.p_on && old) delete O.t.meal_roles[old.id];
        break;
      }
      case 'poll_create':
        put('polls', { id: a.p_id, stay_id: st, audience: a.p_audience, question: a.p_question, multi: !!a.p_multi, closes_at: a.p_closes_at || null, status: 'ouvert', created_by: me, created_at: at, _pending: true });
        (a.p_options || []).forEach((l, i) => put('poll_options', { id: 'local-' + a.p_id + i, stay_id: st, poll_id: a.p_id, label: l, _pending: true }));
        break;
      case 'poll_option_add': put('poll_options', { id: a.p_id, stay_id: st, poll_id: a.p_poll, label: a.p_label, created_by: me, _pending: true }); break;
      case 'poll_vote': {
        const p = O.t.polls[a.p_poll];
        rowsOf('poll_votes').filter(v => v.poll_id === a.p_poll && v.participant_id === me && (v.option_id === a.p_option || (a.p_on && p && !p.multi)))
          .forEach(v => { delete O.t.poll_votes[v.id]; });
        if (a.p_on) put('poll_votes', { id: 'local-' + a.p_option + me, stay_id: st, poll_id: a.p_poll, option_id: a.p_option, participant_id: me, _pending: true });
        break;
      }
      case 'presence_set':
        if (!a.p_status && !a.p_sector && !a.p_note) delete O.t.presence[a.p_participant];
        else put('presence', { participant_id: a.p_participant, stay_id: st, status: a.p_status || null, sector: a.p_sector || null, note: a.p_note || null, updated_at: at, updated_by: me, _pending: true });
        break;
      case 'ski_choice_set': {
        const dId = dayIdOf(a.p_day), old = rowsOf('ski_choices').find(r => r.day_id === dId && r.participant_id === a.p_participant);
        if (!a.p_style) { if (old) delete O.t.ski_choices[old.id]; break; }
        put('ski_choices', Object.assign({ id: old ? old.id : 'local-' + dId + a.p_participant, stay_id: st, day_id: dId, participant_id: a.p_participant }, { style: a.p_style, updated_at: at, _pending: true }));
        break;
      }
      case 'return_plan_save': {
        const dId = dayIdOf(a.p_day), old = rowsOf('return_plans').find(r => r.day_id === dId && r.participant_id === a.p_participant);
        put('return_plans', Object.assign({ id: old ? old.id : 'local-' + dId + a.p_participant, stay_id: st, day_id: dId, participant_id: a.p_participant, travel_min: 20, margin_min: 15 }, old || {}, a.p_data, { _pending: true }));
        break;
      }
      case 'return_plan_delete': { const dId = dayIdOf(a.p_day); rowsOf('return_plans').filter(r => r.day_id === dId && r.participant_id === a.p_participant).forEach(r => { delete O.t.return_plans[r.id]; }); break; }
      case 'expense_save': {
        const ex = Object.assign({ id: a.p_id, stay_id: st, kind: 'depense', split_mode: 'individus', created_by: me, created_at: at, version: 1 }, O.t.expenses[a.p_id] || {}, a.p_data, { _pending: true });
        put('expenses', ex);
        rowsOf('expense_shares').filter(s => s.expense_id === a.p_id).forEach(s => { delete O.t.expense_shares[s.id]; });
        computeWeights(ex.split_mode, a.p_participants || [], a.p_weights).forEach(w => put('expense_shares', { id: 'local-' + a.p_id + w.pid, stay_id: st, expense_id: a.p_id, participant_id: w.pid, weight: w.w }));
        break;
      }
      case 'expense_delete':
        delete O.t.expenses[a.p_id];
        rowsOf('expense_shares').filter(s => s.expense_id === a.p_id).forEach(s => { delete O.t.expense_shares[s.id]; });
        break;
      case 'settlement_save': put('settlements', { id: a.p_id, stay_id: st, from_id: a.p_from, to_id: a.p_to, amount_cents: a.p_amount_cents, paid_on: a.p_paid_on || null, note: a.p_note || null, created_by: me, created_at: at, _pending: true }); break;
      case 'settlement_delete': delete O.t.settlements[a.p_id]; break;
      default: break;
    }
  }
  // Réponse du serveur : la ligne officielle remplace la copie locale.
  function applyResult(fn, a, d) {
    rev++;
    if (!d) return;
    const dropLocal = (n, pred) => rowsOf(n).filter(r => String(r.id || '').startsWith('local-') && pred(r)).forEach(r => { delete O.t[n][r.id]; });
    switch (fn) {
      case 'plan_create': case 'plan_save':
        if (d.event) { O.localEvents[d.event.id] = d.event; }
        if (d.details) O.t.event_details[d.details.event_id] = d.details;
        if (d.conflicts && d.conflicts.length) emit('conflict', { kind: 'plan', id: a.p_event, conflicts: d.conflicts, changes: a.p_changes });
        break;
      case 'rsvp_set':
        dropLocal('event_rsvps', r => r.event_id === a.p_event && r.participant_id === a.p_participant);
        if (d.deleted) { rowsOf('event_rsvps').filter(r => r.event_id === a.p_event && r.participant_id === a.p_participant).forEach(r => { delete O.t.event_rsvps[r.id]; }); }
        else if (d.id) O.t.event_rsvps[d.id] = d;
        break;
      case 'rsvp_parent': if (d.id) O.t.event_rsvps[d.id] = d; break;
      // Copies locales provisoires remplacées par les lignes du serveur (temps réel, ou rechargement).
      case 'rsvp_invite': dropLocal('event_rsvps', r => r.event_id === a.p_event && r.status === 'invite'); refetch(); break;
      case 'meal_role_set': dropLocal('meal_roles', r => r.event_id === a.p_event && r.participant_id === a.p_participant && r.role === a.p_role); refetch(); break;
      case 'poll_vote': dropLocal('poll_votes', r => r.poll_id === a.p_poll && r.participant_id === O.me); refetch(); break;
      case 'poll_create': dropLocal('poll_options', r => r.poll_id === a.p_id); if (d.id) O.t.polls[d.id] = Object.assign({}, d); delete O.t.polls[d.id].replay; refetch(); break;
      case 'item_save': if (d.row) O.t.event_items[d.row.id] = d.row; if (d.conflicts && d.conflicts.length) emit('conflict', { kind: 'item', id: a.p_id, conflicts: d.conflicts, changes: a.p_changes }); break;
      case 'shopping_save': if (d.row) O.t.shopping_items[d.row.id] = d.row; if (d.conflicts && d.conflicts.length) emit('conflict', { kind: 'shopping', id: a.p_id, conflicts: d.conflicts, changes: a.p_changes }); break;
      case 'item_to_shopping': if (d.id) O.t.shopping_items[d.id] = d; break;
      case 'presence_set': if (d.deleted) delete O.t.presence[a.p_participant]; else if (d.participant_id) O.t.presence[d.participant_id] = d; break;
      case 'ski_choice_set':
        dropLocal('ski_choices', r => r.participant_id === a.p_participant);
        if (d.id) O.t.ski_choices[d.id] = d;
        break;
      case 'return_plan_save': dropLocal('return_plans', r => r.participant_id === a.p_participant); if (d.id) O.t.return_plans[d.id] = d; break;
      case 'lift_hour_save': case 'lift_hour_verify': if (d.id) O.t.lift_hours[d.id] = d; break;
      case 'lift_hour_delete': if (d.deleted) delete O.t.lift_hours[a.p_id]; break;
      case 'expense_save':
        if (d.expense) O.t.expenses[d.expense.id] = d.expense;
        dropLocal('expense_shares', r => r.expense_id === a.p_id);
        break;
      case 'settlement_save': if (d.id) O.t.settlements[d.id] = d; break;
      case 'event_secret_set': O.secrets[a.p_event] = d.confirmation ? { event_id: a.p_event, confirmation: d.confirmation } : undefined; if (!d.confirmation) delete O.secrets[a.p_event]; break;
      case 'petit_adulte_set': if (a.p_on) O.t.petits_adultes[a.p_participant] = { participant_id: a.p_participant, stay_id: O.stay }; else delete O.t.petits_adultes[a.p_participant]; break;
      case 'compta_grant': if (a.p_on) O.t.compta_members[a.p_participant] = { participant_id: a.p_participant, stay_id: O.stay }; else delete O.t.compta_members[a.p_participant]; break;
      case 'compta_settings_save': if (d.stay_id) O.t.compta_settings[d.stay_id] = d; break;
      default: break;
    }
  }

  // Rechargement groupé peu après une écriture dont le serveur ne renvoie pas les lignes.
  let refetchTimer = null;
  function refetch() { clearTimeout(refetchTimer); refetchTimer = setTimeout(() => { load().catch(() => {}); }, 700); }

  // ---------------------------------------------------------------- positions GPS (éphémères, jamais en cache)
  let gpsSeq = 0;
  async function refreshGps() {
    const t = ticket(); if (!t.ident || !navigator.onLine || O.installed === false) return O.gps;
    const seq = ++gpsSeq;
    const { data, error } = await need(t).rpc('presence_gps_list', { p_stay: t.ident.split('|')[0] });
    if (!valid(t) || seq !== gpsSeq) throw OBSOLETE();
    if (error) throw err(error);
    O.gps = Array.isArray(data) ? data : []; emit('data', { table: 'gps' });
    return O.gps;
  }
  async function shareGps(lat, lon, accuracy, minutes) {
    const t = ticket(); const c = need(t);
    if (!navigator.onLine) throw { code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    const { data, error } = await c.rpc('presence_gps_share', { p_stay: t.ident.split('|')[0], p_lat: lat, p_lon: lon, p_accuracy: accuracy == null ? null : Math.round(accuracy), p_minutes: minutes || 30 });
    if (!valid(t)) throw OBSOLETE();
    if (error) throw err(error);
    await refreshGps().catch(() => {});
    return data;
  }
  async function stopGps() {
    const t = ticket(); const c = need(t);
    const { data, error } = await c.rpc('presence_gps_stop', { p_stay: t.ident.split('|')[0] });
    if (!valid(t)) throw OBSOLETE();
    if (error) throw err(error);
    O.gps = O.gps.filter(g => g.participant_id !== O.me); emit('data', { table: 'gps' });
    return data;
  }
  // Appels directs, non mis en file (admin, horaires de remontées, transfert vers les comptes, export).
  async function direct(fn, args) {
    const t = ticket(); const c = need(t);
    if (!navigator.onLine) throw { code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    const { data, error } = await c.rpc(fn, args);
    if (!valid(t)) throw OBSOLETE();
    if (error) throw err(error);
    applyResult(fn, args, data); save(t); emit('data');
    return data;
  }

  // ---------------------------------------------------------------- lecture et calculs (fonctions pures)
  const sharedData = () => (Shared() && Shared().data ? Shared().data() : null);
  function sharedEvents() { const d = sharedData(); return d && d.ident === O.ident ? (d.events || []) : []; }
  function days() { const d = sharedData(); return d && d.ident === O.ident ? (d.days || []) : []; }
  const dayIdOf = date => { const x = days().find(d => d.day === date); return x ? x.id : null; };
  const dateOfDay = id => { const x = days().find(d => d.id === id); return x ? x.day : null; };
  function people() { const d = sharedData(); return d && d.ident === O.ident ? (d.people || []) : []; }
  function guards() { const d = sharedData(); return d && d.ident === O.ident ? (d.guards || []) : []; }
  const person = id => people().find(p => p.id === id) || null;
  const pname = id => { const p = person(id); return p ? p.display_name : 'quelqu’un'; };
  const isMajor = id => { const p = person(id); return !!(p && p.kind !== 'enfant'); };
  const isAdmin = () => { const m = membership(); return !!(m && m.is_admin); };
  const isPetit = id => { const p = person(id); return !!(p && (p.kind === 'jeune_adulte' || (p.kind === 'enfant' && O.t.petits_adultes[id]))); };
  // Catégorie d'affichage : adulte, petit (petit adulte), enfant.
  const group = id => { const p = person(id); if (!p) return 'adulte'; if (p.kind === 'adulte') return 'adulte'; return isPetit(id) ? 'petit' : 'enfant'; };
  const minorsOf = gid => guards().filter(g => g.guardian_id === gid).map(g => g.child_id).filter(id => { const p = person(id); return p && p.kind === 'enfant'; });
  const canManage = pid => { if (!O.me) return false; if (isAdmin() || pid === O.me) return true; return minorsOf(O.me).indexOf(pid) >= 0; };
  const isGuardianOf = pid => minorsOf(O.me).indexOf(pid) >= 0;

  function events() {
    const by = {};
    sharedEvents().forEach(e => { by[e.id] = e; });
    Object.values(O.localEvents).forEach(l => { const s = by[l.id]; if (!s || l._pending || Date.parse(l.updated_at || 0) > Date.parse(s.updated_at || 0)) by[l.id] = Object.assign({}, s || {}, l); });
    return Object.values(by).filter(e => !O.deleted[e.id]).sort((a, b) => {
      const da = dateOfDay(a.day_id) || '', db = dateOfDay(b.day_id) || '';
      if (da !== db) return da < db ? -1 : 1;
      return String(a.starts_at || '9').localeCompare(String(b.starts_at || '9'));
    });
  }
  const event = id => events().find(e => e.id === id) || null;
  const details = id => O.t.event_details[id] || { event_id: id, audience: 'tous', status: 'confirme', needs_parent_ok: false };
  const rsvps = id => rowsOf('event_rsvps').filter(r => r.event_id === id);
  const myRsvp = (id, pid) => rowsOf('event_rsvps').find(r => r.event_id === id && r.participant_id === (pid || O.me)) || null;
  const items = id => rowsOf('event_items').filter(r => r.event_id === id).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const roles = id => rowsOf('meal_roles').filter(r => r.event_id === id);
  const evDate = e => (e.starts_at ? parisDate(e.starts_at) : dateOfDay(e.day_id));
  // Présence effective : « Je viens », et accord parental donné si l'activité l'exige pour un mineur.
  function attending(r, ev) {
    if (!r || r.status !== 'oui') return false;
    const p = person(r.participant_id), d = details(ev.id || ev);
    if (p && p.kind === 'enfant' && d.needs_parent_ok) return r.parent_ok === true;
    return r.parent_ok !== false;
  }
  function canEditEvent(ev) {
    if (!ev || !O.me) return false;
    if (isAdmin() || ev.created_by === O.me) return true;
    const d = details(ev.id);
    if (d.booker_id && d.booker_id === O.me) return true;
    const me = person(O.me);
    return !!(ev.kind === 'apero' && d.family_id && me && me.kind !== 'enfant' && me.family_id === d.family_id);
  }
  // Filtre de l'agenda : tous, adultes, petits adultes, moi.
  function matches(ev, f) {
    const d = details(ev.id);
    if (f === 'adultes') return d.audience !== 'petits_adultes';
    if (f === 'petits') return d.audience !== 'adultes';
    if (f === 'moi') {
      if (ev.created_by === O.me || d.booker_id === O.me) return true;
      const r = myRsvp(ev.id); if (r && r.status !== 'non') return true;
      return roles(ev.id).some(x => x.participant_id === O.me);
    }
    return true;
  }
  // Conflits horaires d'une personne : deux événements qui se chevauchent auxquels elle vient.
  function span(ev) {
    if (!ev.starts_at) return null;
    const a = Date.parse(ev.starts_at), b = ev.ends_at ? Date.parse(ev.ends_at) : a + 60 * 60000;
    return [a, Math.max(b, a + 1)];
  }
  function conflictsFor(pid) {
    const mine = events().filter(e => details(e.id).status !== 'annule' && span(e)
      && (rsvps(e.id).some(r => r.participant_id === pid && r.status === 'oui') || roles(e.id).some(r => r.participant_id === pid)));
    const out = [];
    for (let i = 0; i < mine.length; i++) for (let j = i + 1; j < mine.length; j++) {
      const a = span(mine[i]), b = span(mine[j]);
      if (a[0] < b[1] && b[0] < a[1]) out.push([mine[i], mine[j]]);
    }
    return out;
  }
  function next(pred, now) {
    const t = now || Date.now();
    return events().find(e => e.starts_at && Date.parse(e.starts_at) > t && details(e.id).status !== 'annule' && (!pred || pred(e))) || null;
  }

  // Dates et heures de Paris
  const parisFmt = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
  const parisHmFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
  function parisDate(iso) { const d = new Date(iso); return isNaN(d) ? null : parisFmt.format(d); }
  function parisHM(iso) { const d = new Date(iso); return isNaN(d) ? '' : parisHmFmt.format(d).replace(':', ' h '); }
  // « 2026-12-27 » + « 18:30 » (heure de Paris) -> instant ISO.
  function parisISO(date, hm) {
    if (!date || !/^\d{1,2}:\d{2}$/.test(hm || '')) return null;
    const [h, m] = hm.split(':').map(Number), [y, mo, d] = date.split('-').map(Number);
    let guess = Date.UTC(y, mo - 1, d, h, m);
    for (let k = 0; k < 2; k++) {
      const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
      const g = {}; p.forEach(x => { g[x.type] = x.value; });
      const shown = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour, +g.minute);
      guess += Date.UTC(y, mo - 1, d, h, m) - shown;
    }
    return new Date(guess).toISOString();
  }
  const toHM = iso => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(d); return p; };
  function countdown(ms) {
    if (ms <= 0) return 'maintenant';
    const m = Math.round(ms / 60000);
    if (m < 60) return 'dans ' + m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    if (h < 24) return 'dans ' + h + ' h' + (r ? ' ' + String(r).padStart(2, '0') : '');
    const j = Math.floor(h / 24);
    return 'dans ' + j + ' jour' + (j > 1 ? 's' : '') + (h % 24 ? ' et ' + (h % 24) + ' h' : '');
  }

  // Comptabilité (même calcul que compta_balances, au centime)
  const money = c => (c < 0 ? '−' : '') + (Math.abs(c) / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const cents = v => { const s = String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.'); if (!/^\d+(\.\d{0,2})?$/.test(s)) return null; return Math.round(parseFloat(s) * 100); };
  function settings() { return O.t.compta_settings[O.stay] || { young_weight: 1, child_weight: 0.5 }; }
  function gcd(a, b) { while (b) { [a, b] = [b, a % b]; } return a; }
  // Mêmes règles que expense_shares_compute (009).
  function computeWeights(mode, pids, custom) {
    const s = settings(), list = pids.map(person).filter(Boolean);
    if (mode === 'familles') {
      const fam = {}; list.forEach(p => { const k = p.family_id || p.id; (fam[k] = fam[k] || []).push(p.id); });
      let l = 1; Object.values(fam).forEach(m => { l = l * m.length / gcd(l, m.length); });
      const out = []; Object.values(fam).forEach(m => m.forEach(id => out.push({ pid: id, w: l / m.length }))); return out;
    }
    return list.map(p => ({ pid: p.id, w: custom && custom[p.id] != null ? +custom[p.id]
      : p.kind === 'adulte' ? 100 : p.kind === 'jeune_adulte' ? Math.round(+s.young_weight * 100) : Math.round(+s.child_weight * 100) }))
      .filter(x => x.w > 0);
  }
  // Part de chacun : plancher, puis centimes restants aux plus forts restes (à égalité, identifiant le plus petit).
  function splitCents(amount, weights) {
    const W = weights.reduce((s, x) => s + x.w, 0); if (!W) return {};
    const rows = weights.map(x => ({ pid: x.pid, base: Math.floor(amount * x.w / W), rest: (amount * x.w) % W }));
    let left = amount - rows.reduce((s, r) => s + r.base, 0);
    rows.slice().sort((a, b) => b.rest - a.rest || (a.pid < b.pid ? -1 : a.pid > b.pid ? 1 : 0)).forEach(r => { if (left > 0) { r.base++; left--; } });
    const out = {}; rows.forEach(r => { out[r.pid] = r.base; }); return out;
  }
  function balances() {
    const b = {}; const get = id => (b[id] = b[id] || { participant_id: id, paid: 0, share: 0, sent: 0, received: 0, net: 0 });
    const shares = rowsOf('expense_shares');
    rowsOf('expenses').forEach(e => {
      get(e.paid_by).paid += +e.amount_cents;
      const ws = shares.filter(s => s.expense_id === e.id).map(s => ({ pid: s.participant_id, w: +s.weight }));
      const part = splitCents(+e.amount_cents, ws);
      Object.keys(part).forEach(pid => { get(pid).share += part[pid]; });
    });
    rowsOf('settlements').forEach(s => { get(s.from_id).sent += +s.amount_cents; get(s.to_id).received += +s.amount_cents; });
    Object.values(b).forEach(x => { x.net = x.paid - x.share + x.sent - x.received; });
    return b;
  }
  function familyBalances() {
    const b = balances(), f = {};
    Object.values(b).forEach(x => { const p = person(x.participant_id), k = (p && p.family_id) || x.participant_id;
      const r = (f[k] = f[k] || { key: k, name: famName(k) || pname(k), members: [], paid: 0, share: 0, sent: 0, received: 0, net: 0 });
      r.members.push(x.participant_id); ['paid', 'share', 'sent', 'received', 'net'].forEach(z => { r[z] += x[z]; }); });
    return f;
  }
  const famName = id => { const f = O.families.find(x => x.id === id); return f ? f.name : null; };
  // Remboursements optimisés : le plus gros débiteur rembourse le plus gros créancier, et ainsi de suite.
  function settlePlan(bal) {
    const debt = [], cred = [];
    Object.values(bal || balances()).forEach(x => { if (x.net < 0) debt.push({ id: x.participant_id, v: -x.net }); else if (x.net > 0) cred.push({ id: x.participant_id, v: x.net }); });
    const by = (a, b) => b.v - a.v || (a.id < b.id ? -1 : 1);
    const out = [];
    while (debt.length && cred.length) {
      debt.sort(by); cred.sort(by);
      const d = debt[0], c = cred[0], v = Math.min(d.v, c.v);
      out.push({ from: d.id, to: c.id, amount: v });
      d.v -= v; c.v -= v;
      if (!d.v) debt.shift(); if (!c.v) cred.shift();
    }
    return out;
  }
  const canCompta = () => !!(O.me && (isAdmin() || O.t.compta_members[O.me]));
  function csv() {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const shares = rowsOf('expense_shares');
    const lines = [['Date', 'Libellé', 'Type', 'Montant (€)', 'Payé par', 'Répartition', 'Participants (poids)'].map(q).join(';')];
    rowsOf('expenses').sort((a, b) => String(a.spent_on || '').localeCompare(String(b.spent_on || ''))).forEach(e => {
      const ps = shares.filter(s => s.expense_id === e.id).map(s => pname(s.participant_id) + ' (' + s.weight + ')').join(', ');
      lines.push([e.spent_on || '', e.label, e.kind === 'acompte' ? 'Acompte' : 'Dépense', (e.amount_cents / 100).toFixed(2).replace('.', ','), pname(e.paid_by), e.split_mode === 'familles' ? 'Par famille' : 'Par personne', ps].map(q).join(';'));
    });
    rowsOf('settlements').forEach(s => lines.push([s.paid_on || '', 'Remboursement : ' + pname(s.from_id) + ' → ' + pname(s.to_id), 'Remboursement', (s.amount_cents / 100).toFixed(2).replace('.', ','), pname(s.from_id), '', pname(s.to_id)].map(q).join(';')));
    lines.push('');
    lines.push(['Personne', 'Payé (€)', 'Sa part (€)', 'Remboursé (€)', 'Reçu (€)', 'Solde (€)'].map(q).join(';'));
    Object.values(balances()).forEach(x => lines.push([pname(x.participant_id), x.paid, x.share, x.sent, x.received, x.net].map((v, i) => i ? q((v / 100).toFixed(2).replace('.', ',')) : q(v)).join(';')));
    return '\ufeff' + lines.join('\r\n');
  }

  // Il est temps de rentrer : départ = min(retour souhaité − trajet, dernière remontée) − marge.
  function returnInfo(plan) {
    if (!plan) return null;
    const lift = plan.lift_id ? O.t.lift_hours[plan.lift_id] : null;
    const tgt = plan.target_at ? Date.parse(plan.target_at) : null;
    const travel = (+plan.travel_min || 0) * 60000, margin = (+plan.margin_min || 0) * 60000;
    const c = [];
    if (tgt) c.push({ at: tgt - travel - margin, why: 'retour souhaité' });
    if (lift) c.push({ at: Date.parse(lift.closes_at) - margin, why: 'dernière remontée' });
    if (!c.length) return { lift, leaveAt: null, why: null };
    c.sort((a, b) => a.at - b.at);
    return { lift, leaveAt: c[0].at, why: c[0].why, liftMissing: !lift };
  }
  const myReturn = date => { const id = dayIdOf(date); return rowsOf('return_plans').find(r => r.day_id === id && r.participant_id === O.me) || null; };

  // Export calendrier (.ics)
  function ics(list, title) {
    const f = iso => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const e = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
    const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Avoriaz//Semaine ski 10.1//FR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + e(title || 'Avoriaz')];
    list.filter(x => x.start).forEach(x => {
      out.push('BEGIN:VEVENT', 'UID:' + x.uid + '@avoriaz', 'DTSTAMP:' + f(new Date().toISOString()), 'DTSTART:' + f(x.start), 'DTEND:' + f(x.end || new Date(Date.parse(x.start) + 3600000).toISOString()),
        'SUMMARY:' + e(x.title), x.location ? 'LOCATION:' + e(x.location) : null, x.description ? 'DESCRIPTION:' + e(x.description) : null,
        ...(x.alarms || []).map(m => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + e(x.title), 'TRIGGER:-PT' + m + 'M', 'END:VALARM'].join('\r\n')), 'END:VEVENT');
    });
    out.push('END:VCALENDAR');
    return out.filter(Boolean).join('\r\n');
  }

  // Groupes de ski proposés : par style choisi, niveaux proches, en dehors des cours ESF du matin.
  const STYLES = [['tranquille', 'Tranquille', '🐢'], ['sportif', 'Sportif', '⚡'], ['expert', 'Expert', '🦅'], ['exploration', 'Exploration', '🧭'], ['epicurien', 'Épicurien', '🧀'], ['repos', 'Repos', '🛋️']];
  const LEVELS = ['Piou-Piou', 'Blanchot', 'Sifflote', 'Garolou', 'Ourson', 'Flocon', '1re étoile', '2e étoile', '3e étoile', 'Étoile de bronze', 'Étoile d’argent', 'Étoile d’or', 'Flèche', 'Chamois', 'Fusée', 'Débutant', 'Classe 1', 'Classe 2', 'Classe 3', 'Classe 4'];
  const levelRank = l => { const i = LEVELS.indexOf(l || ''); if (i < 0) return 50; if (i >= 15) return [3, 6, 9, 12, 15][i - 15]; return i; };
  function skiGroups(date) {
    const dId = dayIdOf(date), ch = rowsOf('ski_choices').filter(c => c.day_id === dId);
    const esfDay = events().filter(e => e.kind === 'esf' && evDate(e) === date);
    const inEsf = pid => { const p = person(pid); if (!p) return false;
      if (esfDay.length) return esfDay.some(e => rsvps(e.id).some(r => r.participant_id === pid && r.status === 'oui') || (Shared() && Shared().data().evp || []).some(x => x.event_id === e.id && x.participant_id === pid));
      return !!p.esf_lessons; };
    const slots = [['matin', 'Matin'], ['apres', 'Après-midi']];
    const out = [];
    slots.forEach(([slot, label]) => {
      STYLES.filter(s => s[0] !== 'repos').forEach(([k, name, icon]) => {
        const who = ch.filter(c => c.style === k && (slot === 'apres' || !inEsf(c.participant_id))).map(c => c.participant_id).filter(person);
        if (!who.length) return;
        who.sort((a, b) => levelRank(person(a).ski_level) - levelRank(person(b).ski_level));
        const size = 6, n = Math.ceil(who.length / size), per = Math.ceil(who.length / n);
        for (let i = 0; i < n; i++) {
          const m = who.slice(i * per, (i + 1) * per), adults = m.filter(id => person(id).kind !== 'enfant');
          out.push({ slot, slotLabel: label, style: k, name: name + (n > 1 ? ' ' + (i + 1) : ''), icon, members: m, adults,
                     warning: adults.length ? null : 'Aucun majeur dans ce groupe : à compléter avant de partir.' });
        }
      });
    });
    return { groups: out, esf: ch.filter(c => inEsf(c.participant_id)).map(c => c.participant_id), resting: ch.filter(c => c.style === 'repos').map(c => c.participant_id), missing: people().filter(p => !ch.some(c => c.participant_id === p.id)).map(p => p.id) };
  }

  // ---------------------------------------------------------------- démarrage et changement de profil
  function init() {
    const c = Cloud(); if (!c) return;
    c.on('state', st => {
      const id = identOf(st.membership);
      if (id !== O.ident) {
        stopRealtime(); purgeOthers(id); O = blank(id); gpsSeq++; loadSeq++;
        emit('identity'); emit('queue', 0);
        if (id) load().catch(() => {});
      }
    });
    if (Shared()) Shared().on('data', () => { if (O.ident) { pruneLocal(); emit('data', { table: 'shared' }); } });
    addEventListener('online', () => { flush().catch(() => {}); load().catch(() => {}); });
    if (O.ident) load().catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);

  window.AvzOrga = {
    on, load, flush, call, direct, pending, refreshGps, shareGps, stopGps, MSG, uuid,
    state: () => O, installed: () => O.installed, rows: rowsOf, families: () => O.families, secret: id => (O.secrets[id] || {}).confirmation || null,
    events, event, details, rsvps, myRsvp, items, roles, attending, canEditEvent, matches, conflictsFor, next, evDate,
    people, person, pname, group, isPetit, isMajor, isAdmin, canManage, isGuardianOf, minorsOf, me: () => O.me, stay: () => O.stay,
    days, dayIdOf, dateOfDay, parisDate, parisHM, parisISO, toHM, countdown,
    money, cents, settings, computeWeights, splitCents, balances, familyBalances, settlePlan, canCompta, csv, famName,
    returnInfo, myReturn, ics, STYLES, skiGroups, gps: () => O.gps, isObsolete
  };
})();

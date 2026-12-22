/* Avoriaz v10 · La Tribu · couche d'accès aux données (aucun accès au DOM)
 *
 * S'appuie sur AvzCloud (même client Supabase, même session, même profil relié).
 * Tout ce qui doit rester secret l'est côté serveur : les votes individuels des
 * Awards et les missions secrètes ne sont jamais envoyés aux autres téléphones.
 *   AvzTribu.on('change', fn)    changement reçu en temps réel (table, type, ligne)
 *   AvzTribu.on('queue', fn)     file d'attente hors ligne des compteurs
 *   AvzTribu.on('identity', fn)  profil de ce téléphone changé (ou retiré) : tout réafficher
 *
 * Isolation locale : le cache (votes, mission, compteurs…) et la file hors ligne sont
 * rangés par séjour ET par participant (« séjour|participant »). Une saisie en attente
 * n'est envoyée que sous le profil qui l'a faite. À la sortie du séjour, à la
 * révocation de l'appareil ou au changement de profil, les données de l'ancien profil
 * sont effacées de ce téléphone, file d'attente comprise.
 *
 * Réponses tardives : chaque opération prend un ticket AvzCloud (génération de session
 * + profil) avant son premier await et le vérifie après chaque await. Une réponse arrivée
 * après un changement de profil est ignorée : elle n'est jamais écrite dans le cache,
 * jamais mise en file, et l'appel échoue avec le code OBSOLETE (l'interface ne l'affiche pas).
 */
(function () {
  'use strict';

  const K_CACHE = 'avz10-tribu', K_QUEUE = 'avz10-tribu-file', K_IDENT = 'avz10-tribu-profil';
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  const AWARDS = [
    { k: 'chamois_or',    icon: '🏆', name: 'Le Chamois d’or',          sub: 'Le plus bel exploit ou la plus belle progression du jour', week: 'Le plus bel exploit de la semaine' },
    { k: 'escargot',      icon: '🐌', name: 'L’Escargot des neiges',    sub: 'Celle ou celui que tout le monde a attendu', week: 'Celle ou celui que la Tribu a le plus attendu' },
    { k: 'mythomane',     icon: '🤥', name: 'Le Mythomane des cimes',   sub: 'La plus belle exagération de la journée', week: 'Les plus belles exagérations de la semaine' },
    { k: 'flocon_humour', icon: '😂', name: 'Le Flocon d’humour',       sub: 'Le fou rire de la journée', week: 'Les plus grands fous rires de la semaine' },
    { k: 'saint_bernard', icon: '❤️', name: 'Le Saint-Bernard',         sub: 'Le plus beau geste d’entraide', week: 'La plus belle entraide de la semaine' }
  ];
  const CATEGORIES = [
    { k: 'ski',       icon: '⛷️', name: 'Sur les pistes' },
    { k: 'collectif', icon: '🤝', name: 'Tous ensemble' },
    { k: 'apres_ski', icon: '🧀', name: 'Après-ski' },
    { k: 'bonus',     icon: '⭐', name: 'Bonus' }
  ];

  const MSG = {
    NON_INSTALLE: 'La Tribu n’est pas encore installée sur le séjour (script SQL 005).',
    NON_RELIE: 'Reliez d’abord ce téléphone à votre profil, dans La Tribu > Groupe.',
    HORS_LIGNE: 'Pas de réseau : réessayez une fois connecté.',
    PAS_POUR_SOI: 'Pas pour soi-même : c’est le principe.',
    VOTE_CLOS: 'Le vote de ce soir est clos.',
    VOTE_PAS_ENCORE_OUVERT: 'Le vote n’est pas encore ouvert.',
    RESULTATS_APRES_CLOTURE: 'Les résultats tombent à la clôture du vote.',
    HORS_SEJOUR: 'Pas de vote en dehors des jours du séjour.',
    DEJA_OBTENU: 'Ce badge est déjà obtenu.',
    DEFI_AUTOMATIQUE: 'Ce badge arrive tout seul, à dix badges débloqués.',
    DATE_INVALIDE: 'Cette date n’est pas dans le séjour.',
    PHOTO_INCONNUE: 'La photo n’a pas été trouvée.',
    PLUS_DE_CHANGEMENT: 'Deux changements de mission par jour, pas plus.',
    PLUS_DE_MISSION: 'Plus aucune mission disponible pour aujourd’hui.',
    MISSION_DEJA_REVELEE: 'Trop tard : les missions sont révélées.',
    MISSION_PAS_REVELEE: 'Les missions ne sont pas encore révélées.',
    MISSION_INCONNUE: 'Cette mission n’existe plus.',
    RIEN_A_ANNULER: 'Rien à annuler de votre part sur ce compteur.',
    CONFIRMATION_INCORRECTE: 'Confirmation incorrecte : rien n’a été effacé.',
    CEREMONIE_PAS_ENCORE: 'La cérémonie n’a lieu que le soir prévu.',
    HEURE_INVALIDE: 'Heure invalide (format 22:30).',
    ETAPE_INVALIDE: 'Étape de cérémonie invalide.',
    COMPTEUR_INCONNU: 'Ce compteur n’existe plus.',
    DEFI_INCONNU: 'Ce défi n’existe plus.',
    PHOTO_TROP_LOURDE: 'Photo trop lourde, même réduite.',
    PHOTO_ILLISIBLE: 'Cette image n’a pas pu être lue.'
  };

  const listeners = {};
  function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => { listeners[ev] = listeners[ev].filter(f => f !== fn); }; }
  function emit(ev, d) { (listeners[ev] || []).forEach(fn => { try { fn(d); } catch (e) { console.error(e); } }); }

  const Cloud = () => window.AvzCloud;
  const client = () => (Cloud() && Cloud().client ? Cloud().client() : null);
  const membership = () => { const c = Cloud(); return c ? c.state().membership : null; };
  const stay = () => { const m = membership(); return m ? m.stay_id : null; };
  const identOf = m => (m && m.stay_id && m.participant_id ? m.stay_id + '|' + m.participant_id : null);
  const ident = () => identOf(membership());
  const ticket = () => Cloud().ticket();
  const valid = t => !!(Cloud() && Cloud().valid(t));
  const OBSOLETE = () => Cloud().OBSOLETE();
  const isObsolete = e => !!(e && e.code === 'OBSOLETE');

  function err(e) {
    if (isObsolete(e)) return e;
    if (e && e.code && MSG[e.code] && e.message) return e;
    const raw = String((e && (e.message || e.msg)) || e || '');
    const code = (e && e.code) || '';
    if (code === 'PGRST202' || code === 'PGRST205' || /Could not find the (function|table)/i.test(raw)) return { code: 'NON_INSTALLE', message: MSG.NON_INSTALLE };
    const k = Object.keys(MSG).find(x => raw.indexOf(x) >= 0);
    if (k) return { code: k, message: MSG[k] };
    const info = Cloud() ? Cloud().errInfo(e) : { code: 'INCONNU', message: raw };
    return info;
  }
  function need(t) {
    if (t && !valid(t)) throw OBSOLETE();
    const c = client();
    if (!c || !(t ? t.ident : ident())) throw { code: 'NON_RELIE', message: MSG.NON_RELIE };
    return c;
  }
  // Ticket pris à l'appel (synchrone), vérifié dès la réponse reçue.
  async function rpc(fn, args, t) {
    t = t || ticket();
    const c = need(t);
    if (!navigator.onLine) throw { code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    const { data, error } = await c.rpc(fn, args || {});
    if (!valid(t)) throw OBSOLETE();
    if (error) throw err(error);
    return data;
  }
  async function rows(q, t) {
    const { data, error } = await q;
    if (t && !valid(t)) throw OBSOLETE();
    if (error) throw err(error);
    return data || [];
  }

  // ---------- cache par séjour et par participant (affichage hors ligne) ----------
  function cacheAll() { return LS.get(K_CACHE, {}); }
  function cache(id) { id = id || ident(); return (id && cacheAll()[id]) || {}; }
  // Écriture uniquement sous le profil du ticket, et seulement s'il est toujours valable.
  function save(patch, t) {
    if (!t || !t.ident || !valid(t)) return false;
    const all = cacheAll(); all[t.ident] = Object.assign(all[t.ident] || {}, patch, { savedAt: new Date().toISOString() });
    LS.set(K_CACHE, all);
    return true;
  }
  // Efface de ce téléphone tout ce qui concerne un profil : cache et saisies en attente.
  // Les entrées sans profil (format antérieur) partent aussi : leur auteur est inconnu.
  function purge(id) {
    const all = cacheAll();
    Object.keys(all).forEach(k => { if (k === id || k.indexOf('|') < 0) delete all[k]; });
    LS.set(K_CACHE, all);
    LS.set(K_QUEUE, LS.get(K_QUEUE, []).filter(x => x.ident && x.ident !== id));
  }
  async function cached(key, loader) {
    const t = ticket();
    if (!t.ident) throw { code: 'NON_RELIE', message: MSG.NON_RELIE };
    let v;
    try { v = await loader(t); }
    catch (e) {
      if (isObsolete(e) || !valid(t)) throw OBSOLETE();
      const c = cache(t.ident)[key];
      if (c !== undefined && (e.code === 'HORS_LIGNE' || e.code === 'RESEAU')) return { data: c, fromCache: true, error: e };
      throw e;
    }
    if (!valid(t)) throw OBSOLETE();
    save({ [key]: v }, t);
    return { data: v, fromCache: false };
  }

  // ---------- présence de La Tribu ----------
  let installed = null;
  async function check() {
    if (!stay()) { stopRealtime(); installed = null; return null; }
    const t = ticket(), s0 = stay();
    let inst = installed;
    try {
      await rpc('tribu_init', { p_stay: s0 }, t);
      inst = true;
    } catch (e) {
      if (isObsolete(e)) return null;
      if (e.code === 'NON_INSTALLE') inst = false;
      else if (inst === null) inst = cache(t.ident).installed === undefined ? null : cache(t.ident).installed;
    }
    if (!valid(t)) return null;
    installed = inst;
    save({ installed }, t);
    if (installed) { startRealtime(stay()); flush(); } else stopRealtime();
    return installed;
  }

  // ---------- personnes et journées ----------
  async function base() {
    return cached('base', async t => {
      const c = need(t), s = stay();
      const [people, guards, days] = await Promise.all([
        rows(c.from('participants').select('id,first_name,display_name,kind,is_minor,is_admin,family_id').eq('stay_id', s).order('display_name'), t),
        rows(c.from('guardianships').select('guardian_id,child_id').eq('stay_id', s), t),
        rows(c.from('days').select('id,day').eq('stay_id', s).order('day'), t)
      ]);
      return { people, guards, days };
    });
  }

  // ---------- Avoriaz Awards ----------
  async function awardsToday() {
    return cached('awards', async t => {
      const c = need(t), s = stay();
      const today = await rpc('award_today', { p_stay: s }, t);
      const votes = await rows(c.from('award_votes').select('day_id,category,voter_id,nominee_id').eq('stay_id', s), t);
      return { today, votes };
    });
  }
  const vote = (category, nominee, voter) => rpc('cast_award_vote', { p_category: category, p_nominee: nominee, p_voter: voter || null });
  const results = day => cached('res-' + day, t => rpc('award_results', { p_stay: stay(), p_date: day }, t));
  const week = () => cached('week', t => rpc('award_week', { p_stay: stay() }, t));
  const ceremony = () => cached('cere', t => rpc('ceremony_state', { p_stay: stay() }, t));
  const ceremonyStep = n => rpc('ceremony_step', { p_stay: stay(), p_step: n });
  const setVoteClose = hhmm => rpc('set_vote_close', { p_stay: stay(), p_hhmm: hhmm });

  // ---------- défis ----------
  async function challenges() {
    return cached('defis', async t => {
      const c = need(t), s = stay();
      const [list, done, scores] = await Promise.all([
        rows(c.from('challenges').select('id,code,name,icon,description,safety_note,points,category,scope,needs_validation,auto_rule,sort,created_at').eq('stay_id', s).order('sort'), t),
        rows(c.from('challenge_completions').select('id,challenge_id,participant_id,done_on,note,photo_id,declared_by,validated_by,validated_at,created_at').eq('stay_id', s).order('created_at'), t),
        rpc('tribu_scores', { p_stay: s }, t)
      ]);
      return { list, done, scores };
    });
  }
  const declare = o => rpc('declare_challenge', { p_challenge: o.challenge, p_participant: o.participant || null, p_done_on: o.done_on || null, p_note: o.note || null, p_photo: o.photo || null });
  const validate = id => rpc('validate_challenge', { p_completion: id });
  const undo = id => rpc('undo_challenge', { p_completion: id });
  async function addChallenge(o) {
    const t = ticket(), c = need(t);
    if (!navigator.onLine) throw { code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    const row = { stay_id: stay(), name: o.name, icon: o.icon, description: o.description, points: o.points, category: o.category, scope: o.scope, needs_validation: !!o.needs_validation, sort: 100 };
    const { data, error } = await c.from('challenges').insert(row).select('id').single();
    if (!valid(t)) throw OBSOLETE();
    if (error) throw err(error);
    return data;
  }

  // ---------- photos (facultatives, dans le stockage privé du séjour) ----------
  function readImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject({ code: 'PHOTO_ILLISIBLE', message: MSG.PHOTO_ILLISIBLE }); };
      img.src = url;
    });
  }
  async function shrink(file) {
    const img = await readImage(file);
    const max = 1600, r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * r)), h = Math.max(1, Math.round(img.naturalHeight * r));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(img, 0, 0, w, h);
    let blob = await new Promise(r2 => cv.toBlob(r2, 'image/jpeg', 0.82));
    if (blob && blob.size > 9.5 * 1024 * 1024) blob = await new Promise(r2 => cv.toBlob(r2, 'image/jpeg', 0.6));
    if (!blob || blob.size > 9.5 * 1024 * 1024) throw { code: 'PHOTO_TROP_LOURDE', message: MSG.PHOTO_TROP_LOURDE };
    return { blob, w, h };
  }
  // 1. la photo est déclarée dans la table photos ; 2. le fichier est déposé au chemin déclaré
  // (la règle du stockage n'accepte que ce chemin) ; 3. son identifiant accompagne le défi.
  // Profil vérifié à chaque étape : une photo n'est jamais déposée au nom d'un autre profil.
  async function uploadPhoto(file, dayId, caption) {
    const t = ticket(), c = need(t), s = stay();
    if (!navigator.onLine) throw { code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    const { blob, w, h } = await shrink(file);
    if (!valid(t)) throw OBSOLETE();
    const id = crypto.randomUUID(), path = s + '/' + id + '.jpg';
    const ins = await c.from('photos').insert({ id, stay_id: s, day_id: dayId || null, storage_path: path, width: w, height: h, caption: caption || null, taken_at: new Date().toISOString() }).select('id').single();
    if (!valid(t)) throw OBSOLETE();
    if (ins.error) throw err(ins.error);
    const up = await c.storage.from('avoriaz-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
    if (!valid(t)) throw OBSOLETE();
    if (up.error) {
      try { await c.from('photos').delete().eq('id', id); } catch (e) {}
      throw err(up.error);
    }
    return id;
  }
  const urls = new Map();
  async function photoUrl(photoId) {
    const hit = urls.get(photoId);
    if (hit && hit.exp > Date.now()) return hit.url;
    const t = ticket(), c = need(t);
    const ph = await rows(c.from('photos').select('id,storage_path').eq('id', photoId), t);
    if (!ph.length) return null;
    const { data, error } = await c.storage.from('avoriaz-photos').createSignedUrl(ph[0].storage_path, 3600);
    if (!valid(t)) throw OBSOLETE();   // lien signé d'un autre profil : jamais gardé ni affiché
    if (error) throw err(error);
    urls.set(photoId, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
    return data.signedUrl;
  }

  // ---------- mission secrète ----------
  // Le serveur ne renvoie que sa propre mission (et celle de ses enfants mineurs).
  const missions = () => cached('missions', t => rpc('my_missions', { p_stay: stay() }, t));
  const volunteer = (pid, yes) => rpc('set_mission_volunteer', { p_participant: pid, p_on: !!yes });
  const swap = id => rpc('swap_mission', { p_assignment: id });
  const revealed = day => cached('rev-' + day, t => rpc('missions_revealed', { p_stay: stay(), p_date: day }, t));
  const voteMission = (id, ok) => rpc('vote_mission', { p_assignment: id, p_success: !!ok });

  // ---------- compteurs (file d'attente hors ligne) ----------
  const counters = () => cached('counters', t => rpc('counter_totals', { p_stay: stay() }, t));
  function queue() { const id = ident(); return id ? LS.get(K_QUEUE, []).filter(x => x.ident === id) : []; }
  function pending(id) { return queue().filter(x => x.counter === id).length; }
  async function bump(id) {
    const t = ticket(), who = t.ident, s0 = stay(); if (!who) throw { code: 'NON_RELIE', message: MSG.NON_RELIE };
    if (!navigator.onLine) {
      LS.set(K_QUEUE, LS.get(K_QUEUE, []).concat([{ ident: who, stay: s0, counter: id, at: new Date().toISOString() }]));
      emit('queue', queue().length);
      return { queued: true };
    }
    try { return { total: await rpc('bump_counter', { p_counter: id }, t) }; }
    catch (e) {
      if (isObsolete(e) || !valid(t)) throw OBSOLETE();   // jamais mis en file au nom d'un profil qui n'est plus là
      if (e.code === 'RESEAU' || e.code === 'HORS_LIGNE') {
        LS.set(K_QUEUE, LS.get(K_QUEUE, []).concat([{ ident: who, stay: s0, counter: id, at: new Date().toISOString() }]));
        emit('queue', queue().length);
        return { queued: true };
      }
      throw e;
    }
  }
  async function unbump(id) {
    const all = LS.get(K_QUEUE, []), who = ident();
    for (let i = all.length - 1; i >= 0; i--) {
      if (who && all[i].ident === who && all[i].counter === id) { all.splice(i, 1); LS.set(K_QUEUE, all); emit('queue', queue().length); return { dequeued: true }; }
    }
    return { total: await rpc('undo_counter', { p_counter: id }, ticket()) };
  }
  let flushing = false;
  // N'envoie que les saisies du profil actuellement relié, et s'arrête net si le profil change.
  async function flush() {
    const t = ticket(), who = t.ident;
    if (flushing || !navigator.onLine || !who) return;
    flushing = true;
    try {
      let all = LS.get(K_QUEUE, []), sent = 0;
      for (const item of all.filter(x => x.ident === who)) {
        if (!valid(t)) break;
        try { await rpc('bump_counter', { p_counter: item.counter }, t); sent++; }
        catch (e) { if (isObsolete(e) || e.code === 'RESEAU' || e.code === 'HORS_LIGNE') break; }
        if (!valid(t)) break;
        all = LS.get(K_QUEUE, []); const i = all.findIndex(x => x.at === item.at && x.counter === item.counter);
        if (i >= 0) { all.splice(i, 1); LS.set(K_QUEUE, all); }
      }
      if (sent) emit('queue', queue().length);
    } finally { flushing = false; }
  }
  const resetCounters = confirm => rpc('reset_counters', { p_stay: stay(), p_confirm: confirm });

  // ---------- temps réel ----------
  // Canal séparé du socle : si La Tribu n'est pas installée, le socle n'est pas affecté.
  // Les votes et les missions ne sont jamais diffusés.
  let channel = null, chStay = null, rtState = 'off';
  const RT = ['award_rounds', 'challenges', 'challenge_completions', 'stat_counters', 'stat_events'];
  function startRealtime(s) {
    const c = client(); if (!c || !s) return;
    if (channel && chStay === s && rtState !== 'error') return;
    stopRealtime();
    const ch = c.channel('avz10-tribu-' + s);
    RT.forEach(t => ch.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: 'stay_id=eq.' + s },
      p => emit('change', { table: t, type: p.eventType, row: (p.new && Object.keys(p.new).length) ? p.new : p.old })));
    ch.subscribe(st => {
      if (channel !== ch) return;
      rtState = st === 'SUBSCRIBED' ? 'on' : (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') ? 'error' : st === 'CLOSED' ? 'off' : rtState;
      emit('realtime', rtState);
    });
    channel = ch; chStay = s;
  }
  function stopRealtime() {
    const c = client();
    if (channel && c) { try { c.removeChannel(channel); } catch (e) {} }
    channel = null; chStay = null; rtState = 'off';
  }

  // Suivi du profil relié : à chaque changement (sortie, révocation, autre profil),
  // les données de l'ancien profil sont effacées de ce téléphone.
  let lastIdent = LS.get(K_IDENT, null);
  function onState(s) {
    const cur = identOf(s.membership);
    if (cur === lastIdent) return;
    if (lastIdent) purge(lastIdent);
    lastIdent = cur;
    if (cur) LS.set(K_IDENT, cur); else LS.del(K_IDENT);
    stopRealtime(); installed = null; urls.clear();
    emit('identity', cur);
  }

  function hook() {
    const c = Cloud(); if (!c) return false;
    c.on('state', onState);
    // La cérémonie avance par une mise à jour du séjour : déjà diffusée par le canal du socle.
    c.on('change', ev => { if (ev.table === 'stays') emit('change', { table: 'stays', type: ev.type, row: ev.row }); });
    addEventListener('online', () => flush());
    return true;
  }
  if (!hook()) document.addEventListener('DOMContentLoaded', hook, { once: true });

  window.AvzTribu = {
    AWARDS, CATEGORIES, MSG, on, check, installed: () => installed, membership, stay, cache,
    base, awardsToday, vote, results, week, ceremony, ceremonyStep, setVoteClose,
    challenges, declare, validate, undo, addChallenge, uploadPhoto, photoUrl,
    missions, volunteer, swap, revealed, voteMission,
    counters, bump, unbump, pending, queue, flush, resetCounters, realtime: () => rtState, err
  };
})();

/* Avoriaz v10 · couche d'accès au séjour partagé (Supabase)
 *
 * Indépendante de l'interface : aucun accès au DOM ici. L'appli s'abonne par
 *   AvzCloud.on('state', fn)   état de connexion (pour l'indicateur)
 *   AvzCloud.on('change', fn)  changement reçu en temps réel
 *   AvzCloud.on('signal', fn)  signal de test reçu d'un autre appareil (ou écho du sien)
 *   AvzCloud.on('resync', fn)  temps réel rétabli après une coupure : recharger les données
 *
 * Réponses tardives : toute opération asynchrone prend un ticket (génération de session
 * + profil) AVANT son premier await, et vérifie AvzCloud.valid(ticket) après chaque await,
 * avant d'écrire dans un cache ou de toucher à l'écran. La génération change à chaque
 * changement de profil (sortie, révocation, autre profil) : les réponses arrivées après
 * sont ignorées.
 *
 * Sécurité : seule la clé publishable est utilisée. Une session anonyme ne donne
 * aucun droit ; seule une invitation valide, vérifiée par la base, relie l'appareil
 * à un profil. Aucune session n'est ouverte tant que personne ne saisit de code.
 */
(function () {
  'use strict';

  const VERSION = '10 bêta 5';
  const LIB = '@supabase/supabase-js 2.121.0';
  const CFG = window.AVZ_CONFIG || {};
  const K_CACHE = 'avz10-cache', K_STAY = 'avz10-stay', K_AUTH = 'avz10-auth', K_TOUCH = 'avz10-touch', K_CLOSE = 'avz10-fermeture';
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  // ---------- configuration ----------
  const url = typeof CFG.url === 'string' ? CFG.url.trim().replace(/\/+$/, '') : '';
  const key = typeof CFG.key === 'string' ? CFG.key.trim() : '';
  let cfgProblem = null;
  if (!url && !key) cfgProblem = 'ABSENTE';
  else if (url && !key) cfgProblem = 'CLE_MANQUANTE';   // adresse connue, clé publishable pas encore fournie : mode v9
  else if (!/^https:\/\/[^/\s]+$/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) cfgProblem = 'URL_INVALIDE';
  else if (/^sb_secret_/.test(key) || /service_role/.test(jwtRole(key) || '')) cfgProblem = 'CLE_SECRETE';
  else if (!/^sb_publishable_/.test(key) && jwtRole(key) !== 'anon') cfgProblem = 'CLE_INVALIDE';
  const configured = !cfgProblem && !!window.supabase && typeof window.supabase.createClient === 'function';

  function jwtRole(k) {
    try { const p = k.split('.')[1]; return JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/'))).role; } catch (e) { return null; }
  }

  const sb = configured ? window.supabase.createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: K_AUTH },
    realtime: { params: { eventsPerSecond: 5 } }
  }) : null;

  // ---------- état ----------
  const S = {
    version: VERSION, configured, cfgProblem, online: navigator.onLine,
    starting: false, userId: null, isAnon: null,
    membership: null,      // { stay_id, stay_name, starts_on, ends_on, participant_id, display_name, kind, is_minor, is_admin, link_id }
    realtime: 'off',       // off | connecting | on | error
    realtimeError: null, lastError: null, lastEventAt: null, lastSyncAt: null, fromCache: false
  };
  const listeners = {};
  function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => { listeners[ev] = listeners[ev].filter(f => f !== fn); }; }
  function emit(ev, data) { (listeners[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }
  // Génération de session : augmente à chaque changement de profil relié (y compris vers
  // « aucun »). Un ticket pris avant une requête n'est plus valable après ce changement.
  let GEN = 0;
  const identKey = m => (m && m.stay_id && m.participant_id ? m.stay_id + '|' + m.participant_id : null);
  function setState(patch) {
    const before = identKey(S.membership);
    Object.assign(S, patch);
    if (identKey(S.membership) !== before) GEN++;
    emit('state', snapshot());
  }
  function ticket() { return { gen: GEN, ident: identKey(S.membership) }; }
  function valid(t) { return !!t && t.gen === GEN && t.ident === identKey(S.membership); }
  const OBSOLETE = () => ({ code: 'OBSOLETE', message: 'Réponse ignorée : le profil de ce téléphone a changé entre-temps.' });
  function snapshot() { return Object.assign({ status: status() }, S); }

  // Une seule valeur pour l'indicateur.
  function status() {
    if (!S.configured) return S.cfgProblem && S.cfgProblem !== 'ABSENTE' && S.cfgProblem !== 'CLE_MANQUANTE' ? 'error' : 'off';
    if (!S.membership) return S.starting ? 'connecting' : 'local';
    if (!S.online) return 'offline';
    if (S.lastError && S.lastError.fatal) return 'error';
    if (S.realtime === 'on') return 'online';
    if (S.realtime === 'connecting' || S.starting) return 'connecting';
    return 'degraded';
  }

  // ---------- messages ----------
  const MSG = {
    INVITATION_INVALIDE: 'Code invalide, expiré ou déjà utilisé. Demandez un nouveau code à l’administrateur.',
    TROP_DE_TENTATIVES: 'Trop d’essais avec ce téléphone. Réessayez dans une heure.',
    APPAREIL_DEJA_RELIE_A_UN_AUTRE_PROFIL: 'Ce téléphone est déjà relié à un autre profil de ce séjour.',
    NON_CONNECTE: 'La connexion n’a pas pu s’ouvrir. Réessayez.',
    CODE_FORMAT: 'Le code doit compter 32 caractères (chiffres et lettres de a à f).',
    HORS_LIGNE: 'Pas de réseau : réessayez une fois connecté.',
    ANONYME_DESACTIVE: 'La connexion anonyme est désactivée dans Supabase. L’administrateur doit l’activer (Authentication, Sign In / Providers).',
    TROP_DE_CONNEXIONS: 'Trop de connexions depuis ce réseau. Réessayez un peu plus tard.',
    NON_CONFIGURE: 'Le séjour partagé n’est pas encore configuré dans l’appli.',
    ACCES_REFUSE: 'Action réservée : vous n’avez pas les droits nécessaires.',
    RESEAU: 'Le serveur ne répond pas. Vérifiez le réseau et réessayez.',
    REVOCATION_NON_CONFIRMEE: 'Le serveur n’a pas confirmé la révocation : l’appareil est peut-être encore relié. Réessayez.',
    SYNCHRO_ABSENTE: 'Le test de synchronisation demande la migration SQL 007.',
    INCONNU: 'Une erreur inattendue est survenue.'
  };
  function errInfo(e) {
    if (!e) return { code: 'INCONNU', message: MSG.INCONNU };
    const raw = String(e.message || e.error_description || e.msg || e);
    const code = e.code || e.error_code || '';
    if (code === 'anonymous_provider_disabled' || /anonymous sign-ins are disabled/i.test(raw)) return { code: 'ANONYME_DESACTIVE', message: MSG.ANONYME_DESACTIVE };
    if (code === 'over_request_rate_limit' || e.status === 429) return { code: 'TROP_DE_CONNEXIONS', message: MSG.TROP_DE_CONNEXIONS };
    if (code === '42501' || /ACCES_REFUSE|permission denied|row-level security/i.test(raw)) return { code: 'ACCES_REFUSE', message: MSG.ACCES_REFUSE, raw };
    if (/Failed to fetch|NetworkError|Load failed|fetch failed|network/i.test(raw)) return { code: 'RESEAU', message: MSG.RESEAU };
    const known = Object.keys(MSG).find(k => raw.indexOf(k) >= 0);
    if (known) return { code: known, message: MSG[known] };
    return { code: code || 'INCONNU', message: raw };
  }

  // ---------- utilitaires ----------
  function deviceLabel() {
    const ua = navigator.userAgent || '';
    const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad'
      : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'PC Windows' : 'Ordinateur';
    const app = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    return os + (app ? ', appli' : ', navigateur');
  }
  function cleanToken(code) { return String(code || '').toLowerCase().replace(/[^0-9a-f]/g, ''); }
  function formatToken(t) { return cleanToken(t).replace(/(.{4})(?=.)/g, '$1-'); }
  const cache = () => LS.get(K_CACHE, {});
  // Le cache de la liste du groupe (qui peut contenir des données d'admin) est rangé avec
  // le profil qui l'a lue : il n'est jamais montré sous un autre profil.
  const identOf = m => (m && m.stay_id && m.participant_id ? m.stay_id + '|' + m.participant_id : null);
  function saveCache(patch) { LS.set(K_CACHE, Object.assign(cache(), patch, { savedAt: new Date().toISOString() })); }

  async function currentSession() {
    if (!sb) return null;
    try { const { data } = await sb.auth.getSession(); return (data && data.session) || null; } catch (e) { return null; }
  }

  // ---------- démarrage ----------
  async function init() {
    if (!sb) { setState({}); return snapshot(); }
    const c = cache();
    if (c.membership) S.membership = c.membership, S.fromCache = true;
    setState({ starting: true });
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') { stopRealtime(); setState({ userId: null, isAnon: null, membership: null }); return; }
      if (session && session.user) setState({ userId: session.user.id, isAnon: !!session.user.is_anonymous });
    });
    let session = await currentSession();
    if (session && LS.get(K_CLOSE, 0) && navigator.onLine) {   // fermeture restée en suspens après un retrait
      const r = await closeSession(); if (r.ok) session = null;
    }
    if (session) {
      setState({ userId: session.user.id, isAnon: !!session.user.is_anonymous });
      if (navigator.onLine) await refreshMembership();
    } else if (c.membership) {
      // Plus de session sur ce téléphone (appli réinstallée, données effacées) : le lien est perdu.
      S.membership = null; saveCache({ membership: null, group: null });
    }
    setState({ starting: false });
    addEventListener('online', () => {
      setState({ online: true });
      if (LS.get(K_CLOSE, 0)) closeSession();
      refreshMembership().then(() => { if (S.membership && S.realtime !== 'on' && S.realtime !== 'connecting') startRealtime(S.membership.stay_id); });
    });
    addEventListener('offline', () => setState({ online: false }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !S.membership) return;
      touch();
      if (navigator.onLine && (!S.lastSyncAt || Date.now() - Date.parse(S.lastSyncAt) > 60000)) refreshMembership();
      if (S.realtime !== 'on' && S.realtime !== 'connecting') startRealtime(S.membership.stay_id);
    });
    touch();
    return snapshot();
  }

  // Séjours de l'appareil (fonction my_memberships, côté serveur).
  // Seule la dernière demande compte, et seulement si le profil n'a pas changé entre-temps
  // (une réponse tardive ne doit jamais relier de nouveau un appareil qu'on vient de retirer).
  let memSeq = 0;
  async function refreshMembership() {
    if (!sb) return null;
    const seq = ++memSeq, g = GEN;
    const stale = () => seq !== memSeq || g !== GEN;
    const session = await currentSession();
    if (stale()) return S.membership;
    if (!session) { setState({ membership: null }); return null; }
    const t0 = performance.now();
    const { data, error } = await sb.rpc('my_memberships');
    if (stale()) return S.membership;
    if (error) {
      const info = errInfo(error);
      setState({ lastError: Object.assign(info, { fatal: info.code !== 'RESEAU', at: new Date().toISOString() }) });
      return S.membership;
    }
    const list = data || [], pref = LS.get(K_STAY, null);
    const m = list.find(x => x.stay_id === pref) || list[0] || null;
    const keep = m && cache().groupIdent === identOf(m);
    saveCache({ membership: m, group: keep ? cache().group : null, groupIdent: keep ? cache().groupIdent : null });
    setState({ membership: m, fromCache: false, lastError: null, lastSyncAt: new Date().toISOString(), latencyMs: Math.round(performance.now() - t0) });
    if (m) startRealtime(m.stay_id); else stopRealtime();
    return m;
  }

  // ---------- invitation ----------
  async function redeem(code) {
    if (!sb) return { ok: false, code: 'NON_CONFIGURE', message: MSG.NON_CONFIGURE };
    const token = cleanToken(code);
    if (token.length !== 32) return { ok: false, code: 'CODE_FORMAT', message: MSG.CODE_FORMAT };
    if (!navigator.onLine) return { ok: false, code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    setState({ starting: true });
    try {
      let session = await currentSession();
      if (!session) {
        const r = await sb.auth.signInAnonymously();
        if (r.error) { const i = errInfo(r.error); setState({ lastError: Object.assign(i, { at: new Date().toISOString() }) }); return Object.assign({ ok: false }, i); }
        session = r.data.session;
      }
      const { data, error } = await sb.rpc('redeem_invitation', { p_token: token, p_device_label: deviceLabel() });
      if (error) return Object.assign({ ok: false }, errInfo(error));
      if (!data || !data.ok) { const c = (data && data.error) || 'INCONNU'; return { ok: false, code: c, message: MSG[c] || MSG.INCONNU }; }
      LS.set(K_STAY, data.stay_id);
      const m = await refreshMembership();
      if (m) announce();
      return { ok: !!m, membership: m, code: m ? 'OK' : 'INCONNU', message: m ? '' : MSG.INCONNU };
    } catch (e) {
      return Object.assign({ ok: false }, errInfo(e));
    } finally {
      setState({ starting: false });
    }
  }

  // Quitter le séjour sur CET appareil : révoque son lien (vérifié par le serveur),
  // puis ferme la session. Chaque étape est contrôlée : rien n'est annoncé qui n'a pas eu lieu.
  //   { ok: true }                                  lien révoqué et session fermée
  //   { ok: false, step: 'revoke', code, message }  rien n'a changé, l'appareil reste relié
  //   { ok: false, step: 'signout', code, message } lien révoqué (plus d'accès), session locale à refermer
  async function leave() {
    if (!sb) return { ok: false, step: 'revoke', code: 'NON_CONFIGURE', message: MSG.NON_CONFIGURE };
    if (!navigator.onLine) return { ok: false, step: 'revoke', code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    memSeq++;   // toute relecture du profil encore en cours est désormais ignorée
    const m = S.membership;
    if (m && m.link_id) {
      const { error } = await sb.rpc('revoke_link', { p_link: m.link_id }).then(r => r, e => ({ error: e }));
      if (error) { const x = errInfo(error); return { ok: false, step: 'revoke', code: x.code, message: x.message }; }
      // Vérification : après révocation, ce séjour ne doit plus figurer parmi ceux de l'appareil.
      const chk = await sb.rpc('my_memberships').then(r => r, e => ({ error: e }));
      if (chk.error) { const x = errInfo(chk.error); return { ok: false, step: 'revoke', code: x.code, message: 'Révocation envoyée mais non confirmée par le serveur : ' + x.message }; }
      if ((chk.data || []).some(x => x.link_id === m.link_id)) return { ok: false, step: 'revoke', code: 'REVOCATION_NON_CONFIRMEE', message: MSG.REVOCATION_NON_CONFIRMEE };
    }
    memSeq++;
    stopRealtime(); stopPings();
    LS.del(K_CACHE); LS.del(K_STAY);
    setState({ membership: null, lastError: null });
    // supabase-js efface d'abord la session de ce téléphone, puis prévient le serveur.
    // On vérifie donc l'état réel : session encore présente = échec à reprendre.
    const so = await sb.auth.signOut({ scope: 'local' }).then(r => r, e => ({ error: e }));
    if (await currentSession()) {
      const x = errInfo(so && so.error);
      LS.set(K_CLOSE, 1);   // nouvel essai automatique au retour du réseau ou au prochain démarrage
      return { ok: false, step: 'signout', code: x.code, message: 'Appareil retiré du séjour, mais la session n’a pas pu être fermée (' + x.message + '). Réessayez.' };
    }
    LS.del(K_CLOSE);
    if (so && so.error) {
      setState({ membership: null, userId: null, isAnon: null, lastError: null });
      return { ok: true, warning: 'Le serveur n’a pas confirmé la fermeture de la session ; elle est effacée de ce téléphone et ne donne plus aucun accès au séjour.' };
    }
    setState({ membership: null, userId: null, isAnon: null, lastError: null });
    return { ok: true };
  }
  // Session restée ouverte après un retrait réussi : nouvelle tentative de fermeture seule.
  async function closeSession() {
    if (!sb) return { ok: true };
    const so = await sb.auth.signOut({ scope: 'local' }).then(r => r, e => ({ error: e }));
    if (await currentSession()) { const x = errInfo(so && so.error); return { ok: false, step: 'signout', code: x.code, message: x.message }; }
    LS.del(K_CLOSE);
    setState({ membership: null, userId: null, isAnon: null, lastError: null });
    return { ok: true };
  }

  // ---------- groupe (profils, familles, appareils, invitations) ----------
  async function loadGroup() {
    if (!sb || !S.membership) return null;
    const t = ticket();
    const stay = S.membership.stay_id, admin = S.membership.is_admin;
    const now = new Date().toISOString();
    const q = [
      sb.from('participants').select('id,first_name,display_name,kind,is_minor,is_admin,family_id,ski_level,esf_lessons,updated_at,created_at').eq('stay_id', stay).order('created_at'),
      sb.from('families').select('id,name').eq('stay_id', stay).order('name'),
      sb.from('participant_links').select('id,participant_id,device_label,created_at,last_seen_at').eq('stay_id', stay).is('revoked_at', null).order('created_at'),
      sb.from('invitations').select('id,participant_id,expires_at,replace_devices,created_at').eq('stay_id', stay).is('used_at', null).is('revoked_at', null).gt('expires_at', now)
    ];
    const r = await Promise.all(q);
    if (!valid(t)) throw OBSOLETE();
    const bad = r.find(x => x.error);
    if (bad) {
      const c = cache().groupIdent === t.ident ? cache().group : null;
      if (c) return Object.assign({ fromCache: true, error: errInfo(bad.error) }, c);
      throw bad.error;
    }
    const group = { participants: r[0].data, families: r[1].data, links: r[2].data, invitations: r[3].data, admin, loadedAt: now };
    saveCache({ group, groupIdent: t.ident });
    setState({ lastSyncAt: now });
    return group;
  }

  async function addFamily(name) {
    const t = ticket();
    const { data, error } = await sb.from('families').insert({ stay_id: S.membership.stay_id, name: String(name).trim() }).select('id,name').single();
    if (!valid(t)) throw OBSOLETE();
    if (error) throw error; return data;
  }
  async function addParticipant(p) {
    const t = ticket();
    const first = String(p.first_name || '').trim();
    const row = { stay_id: S.membership.stay_id, family_id: p.family_id || null, first_name: first, display_name: first, kind: p.kind };
    const { data, error } = await sb.from('participants').insert(row).select('id,display_name,kind').single();
    if (!valid(t)) throw OBSOLETE();
    if (error) throw error; return data;
  }
  // Le code d'invitation n'est rendu qu'au profil qui l'a demandé (jamais après un changement).
  async function createInvitation(participantId, opts) {
    const o = opts || {}, t = ticket();
    const { data, error } = await sb.rpc('create_invitation', { p_participant: participantId, p_valid_hours: o.hours || 72, p_replace_devices: !!o.replace });
    if (!valid(t)) throw OBSOLETE();
    if (error) throw error;
    return { token: data.token, pretty: formatToken(data.token), expires_at: data.expires_at, participant: data.participant };
  }
  // Révocation d'un appareil, confirmée par une relecture : le lien doit porter une date de révocation.
  async function revokeLink(linkId) {
    if (!navigator.onLine) throw { code: 'HORS_LIGNE', message: MSG.HORS_LIGNE };
    const t = ticket();
    const { error } = await sb.rpc('revoke_link', { p_link: linkId });
    if (!valid(t)) throw OBSOLETE();
    if (error) throw error;
    if (S.membership && linkId === S.membership.link_id) { await refreshMembership(); return true; }
    const { data, error: e2 } = await sb.from('participant_links').select('id,revoked_at').eq('id', linkId);
    if (!valid(t)) throw OBSOLETE();
    if (e2) throw e2;
    if (data && data.length && !data[0].revoked_at) throw { code: 'REVOCATION_NON_CONFIRMEE', message: MSG.REVOCATION_NON_CONFIRMEE };
    return true;
  }

  // Signal de test : une ligne éphémère dans sync_pings (migration 007), diffusée en temps
  // réel à tous les appareils du séjour, y compris celui qui l'envoie (écho). Aucune donnée
  // personnelle n'est écrite : un test ne peut pas écraser une modification de profil.
  let pendingPing = null, hasPings = null;
  async function pingsAvailable() {
    if (hasPings !== null) return hasPings;
    const { data, error } = await sb.rpc('avoriaz_info');
    if (error) { if (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || '')) hasPings = false; else throw error; }
    else hasPings = ((data && data.migrations) || []).indexOf('v10_007') >= 0;
    return hasPings;
  }
  async function ping() {
    const m = S.membership; if (!m) throw { code: 'NON_CONNECTE', message: MSG.NON_CONNECTE };
    if (!(await pingsAvailable())) throw { code: 'SYNCHRO_ABSENTE', message: MSG.SYNCHRO_ABSENTE };
    startPings(m.stay_id);
    const t = ticket();
    pendingPing = { t0: performance.now(), id: null };
    const { data, error } = await sb.rpc('sync_ping', { p_stay: m.stay_id, p_kind: 'test' });
    if (!valid(t)) { pendingPing = null; throw OBSOLETE(); }
    if (error) { pendingPing = null; throw error; }
    if (pendingPing) { pendingPing.id = data.id; if (pendingPing.echoed) finishEcho(); }
    return true;
  }
  // Un appareil qui vient de se relier se signale : les autres actualisent leur liste.
  async function announce() {
    try { if (S.membership && await pingsAvailable()) await sb.rpc('sync_ping', { p_stay: S.membership.stay_id, p_kind: 'appareil' }); } catch (e) {}
  }
  let pch = null, pchStay = null, echoRow = null;
  function startPings(stayId) {
    if (!sb || !stayId || (pch && pchStay === stayId)) return;
    stopPings();
    const ch = sb.channel('avz10-ping-' + stayId);
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sync_pings', filter: 'stay_id=eq.' + stayId }, p => onPing(p.new));
    ch.subscribe();
    pch = ch; pchStay = stayId;
  }
  function stopPings() { if (pch && sb) { try { sb.removeChannel(pch); } catch (e) {} } pch = null; pchStay = null; }
  function finishEcho() {
    const ms = Math.round(performance.now() - pendingPing.t0);
    emit('signal', { kind: 'test', echo: true, ms, at: echoRow ? echoRow.created_at : new Date().toISOString() });
    pendingPing = null; echoRow = null;
  }
  function onPing(row) {
    if (!row) return;
    S.lastEventAt = new Date().toISOString();
    const mineP = S.membership && row.participant_id === S.membership.participant_id;
    if (pendingPing && row.kind === 'test' && (row.id === pendingPing.id || (!pendingPing.id && mineP))) {
      echoRow = row; pendingPing.echoed = true;
      if (pendingPing.id) finishEcho();
      return;
    }
    if (row.kind === 'appareil') { emit('change', { table: 'participant_links', type: 'INSERT', row: null, at: S.lastEventAt }); return; }
    emit('signal', { kind: 'test', echo: false, at: row.created_at || S.lastEventAt, participantId: row.participant_id, sameProfile: mineP });
  }

  async function touch() {
    if (!sb || !S.membership || !navigator.onLine) return;
    const last = LS.get(K_TOUCH, 0);
    if (Date.now() - last < 10 * 60 * 1000) return;
    LS.set(K_TOUCH, Date.now());
    try { await sb.rpc('touch_device', { p_stay: S.membership.stay_id }); } catch (e) {}
  }

  // ---------- temps réel ----------
  let channel = null, channelStay = null;
  const RT_TABLES = ['stays', 'families', 'participants', 'guardianships'];
  function startRealtime(stayId) {
    if (!sb || !stayId) return;
    if (channel && channelStay === stayId && S.realtime !== 'error') return;
    stopRealtime();
    setState({ realtime: 'connecting', realtimeError: null });
    // Canal public au sens de Supabase Realtime : chaque ligne reste filtrée par la RLS
    // de sa table avant d'être envoyée à un appareil. Aucun Broadcast ni Presence.
    const ch = sb.channel('avz10-' + stayId);
    RT_TABLES.forEach(t => ch.on('postgres_changes',
      { event: '*', schema: 'public', table: t, filter: (t === 'stays' ? 'id=eq.' : 'stay_id=eq.') + stayId },
      p => onChange(t, p)));
    let joined = false;
    ch.subscribe((st, err) => {
      if (channel !== ch) return;
      if (st === 'SUBSCRIBED') {
        const back = joined && S.realtime !== 'on';
        joined = true;
        setState({ realtime: 'on', realtimeError: null });
        if (back) emit('resync', {});   // reconnexion : des événements ont pu être manqués
      }
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') setState({ realtime: 'error', realtimeError: (err && err.message) || st });
      else if (st === 'CLOSED') setState({ realtime: 'off' });
    });
    channel = ch; channelStay = stayId;
    pingsAvailable().then(ok => { if (ok && S.membership && S.membership.stay_id === stayId) startPings(stayId); }).catch(() => {});
  }
  function stopRealtime() {
    stopPings();
    if (channel && sb) { try { sb.removeChannel(channel); } catch (e) {} }
    channel = null; channelStay = null;
    if (S.realtime !== 'off') setState({ realtime: 'off' });
  }
  function onChange(table, p) {
    const at = new Date();
    S.lastEventAt = at.toISOString();
    const row = p.new && Object.keys(p.new).length ? p.new : p.old;
    emit('change', { table, type: p.eventType, row, at: S.lastEventAt });
    if (table === 'stays' && p.eventType === 'DELETE') refreshMembership();
    emit('state', snapshot());
  }

  // ---------- diagnostic (lecture seule, rien n'est modifié) ----------
  async function diagnose() {
    const out = [], t = ticket();
    const add = (label, ok, detail) => out.push({ label, ok, detail });
    add('Appli', null, 'Version ' + VERSION + ' · ' + LIB);
    if (!S.configured) {
      const why = { ABSENTE: 'adresse et clé non renseignées dans avz-config.js', CLE_MANQUANTE: 'clé publishable pas encore renseignée dans avz-config.js : l’appli fonctionne comme la version 9', URL_INVALIDE: 'adresse du projet invalide',
        CLE_SECRETE: 'clé SECRÈTE détectée : partage bloqué, à retirer immédiatement du code', CLE_INVALIDE: 'la clé n’est pas une clé publishable' }[S.cfgProblem] || 'bibliothèque Supabase absente';
      add('Configuration', false, why);
      return out;
    }
    add('Configuration', true, url.replace(/^https:\/\//, '') + ' · clé publishable');
    add('Réseau', navigator.onLine, navigator.onLine ? 'en ligne' : 'hors ligne');
    if (!navigator.onLine) return out;
    const H = { apikey: key };
    // 1. Data API joignable, tables connues, visiteur non connecté refusé.
    try {
      const t0 = performance.now();
      const r = await fetch(url + '/rest/v1/stays?select=id&limit=1', { headers: H, cache: 'no-store' });
      const ms = Math.round(performance.now() - t0);
      const j = await r.json().catch(() => ({}));
      if (r.ok) add('Data API, tables', false, 'joignable, mais un visiteur NON connecté peut lire stays : droits trop larges (' + ms + ' ms)');
      else if (j.code === '42501') add('Data API, tables', true, 'joignable, tables connues, visiteur non connecté refusé (' + ms + ' ms)');
      else if (j.code === 'PGRST205' || r.status === 404) add('Data API, tables', false, 'table inconnue de l’API : recharger le cache (notify pgrst, \'reload schema\') et vérifier que public est exposé');
      else add('Data API, tables', false, 'réponse ' + r.status + (j.code ? ' ' + j.code : '') + (j.message ? ' : ' + j.message : ''));
    } catch (e) { add('Data API, tables', false, 'injoignable : ' + errInfo(e).message); }
    try {
      const r = await fetch(url + '/rest/v1/rpc/my_memberships', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, H), body: '{}', cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (j.code === '42501') add('Data API, fonctions', true, 'fonctions connues, visiteur non connecté refusé');
      else if (r.ok) add('Data API, fonctions', false, 'un visiteur NON connecté peut appeler my_memberships : droits trop larges');
      else if (j.code === 'PGRST202' || r.status === 404) add('Data API, fonctions', false, 'fonction inconnue de l’API : recharger le cache (notify pgrst, \'reload schema\')');
      else add('Data API, fonctions', false, 'réponse ' + r.status + (j.code ? ' ' + j.code : ''));
    } catch (e) { add('Data API, fonctions', false, 'injoignable'); }
    // 2. Connexion anonyme autorisée côté Supabase ?
    try {
      const r = await fetch(url + '/auth/v1/settings', { headers: H, cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      const anon = j && j.external ? j.external.anonymous_users : undefined;
      if (anon === true) add('Connexion anonyme', true, 'autorisée dans Supabase');
      else if (anon === false) add('Connexion anonyme', false, 'désactivée : Authentication, Sign In / Providers, « Allow anonymous sign-ins »');
      else add('Connexion anonyme', null, 'réglage non lisible (réponse ' + r.status + ')');
    } catch (e) { add('Connexion anonyme', null, 'réglage non lisible'); }
    // 3. Session et profil de cet appareil.
    const session = await currentSession();
    if (!session) add('Session de cet appareil', null, 'aucune : normal tant qu’aucun code n’a été saisi ici');
    else {
      const exp = session.expires_at ? new Date(session.expires_at * 1000) : null;
      add('Session de cet appareil', true, 'utilisateur ' + session.user.id.slice(0, 8) + '…' + (session.user.is_anonymous ? ', anonyme' : '') + (exp ? ', jeton valable jusqu’à ' + exp.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '') + ', gardée sur ce téléphone');
      const t0 = performance.now();
      const { data, error } = await sb.rpc('my_memberships');
      const ms = Math.round(performance.now() - t0);
      if (error) add('Profil relié', false, errInfo(error).message);
      else if (!data || !data.length) add('Profil relié', false, 'aucun : appareil non relié ou révoqué, saisir un nouveau code');
      else {
        const m = data.find(x => S.membership && x.stay_id === S.membership.stay_id) || data[0];
        add('Profil relié', true, m.display_name + (m.is_admin ? ', administrateur' : '') + ' · ' + m.stay_name + ' (' + ms + ' ms)');
        const { count, error: e2 } = await sb.from('participants').select('id', { count: 'exact', head: true }).eq('stay_id', m.stay_id);
        add('Lecture protégée (RLS)', !e2 && count > 0, e2 ? errInfo(e2).message : count + ' profil(s) visible(s) dans ce séjour');
      }
    }
    // 3 bis. Migrations installées (007 : synchronisation du plan, du carnet et test sans donnée personnelle).
    if (session) {
      const { data, error } = await sb.rpc('avoriaz_info').then(r => r, e => ({ error: e }));
      if (error && (error.code === 'PGRST202' || /Could not find the function/i.test(error.message || ''))) add('Migrations SQL', false, '007 absente : plan, carnet et test de synchronisation restent locaux. Exécuter avoriaz_v10_007_synchro.sql');
      else if (error) add('Migrations SQL', null, 'non lisibles : ' + errInfo(error).message);
      else {
        const v = (data.migrations || []).map(x => x.replace('v10_', ''));
        add('Migrations SQL', v.indexOf('007') >= 0, v.join(', ') + (v.indexOf('007') >= 0 ? '' : ' · 007 manquante pour la synchronisation'));
      }
    }
    // 4. Temps réel.
    const rt = { on: [true, 'abonné'], connecting: [null, 'connexion en cours'], error: [false, 'erreur : ' + (S.realtimeError || '?')], off: [S.membership ? false : null, S.membership ? 'non abonné' : 'inactif tant que l’appareil n’est pas relié'] }[S.realtime];
    add('Temps réel', rt[0], rt[1] + (S.lastEventAt ? ' · dernier événement ' + new Date(S.lastEventAt).toLocaleTimeString('fr-FR') : ''));
    if (!valid(t)) return [{ label: 'Diagnostic', ok: null, detail: 'interrompu : le profil de ce téléphone a changé pendant le diagnostic. Relancez-le.' }];
    return out;
  }

  window.AvzCloud = {
    VERSION, init, on, state: snapshot, refreshMembership, redeem, leave, loadGroup, addFamily, addParticipant,
    createInvitation, revokeLink, closeSession, ping, diagnose, deviceLabel, formatToken, cleanToken, errInfo, MSG,
    ticket, valid, OBSOLETE,
    client: () => sb    // pour les modules (La Tribu) : même client, même session
  };
})();

/* Avoriaz v10 · interface du séjour partagé
 * Branche AvzCloud (avz-cloud.js) sur l'appli v9 sans en modifier le code :
 * indicateur dans l'en-tête, carte « Séjour partagé » dans l'onglet Groupe,
 * diagnostic dans l'onglet Matin. Si avz-config.js est vide, rien ne s'affiche.
 */
(function () {
  'use strict';
  const C = window.AvzCloud;
  if (!C) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KIND = { adulte: 'Adulte', jeune_adulte: 'Jeune adulte', enfant: 'Enfant' };
  const fmtDate = iso => { const d = new Date(iso); return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' à ' + d.getHours() + ' h ' + String(d.getMinutes()).padStart(2, '0'); };
  const fmtTime = iso => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const appUrl = location.origin + location.pathname.replace(/index\.html$/, '');

  let group = null, openInv = null, openDev = null, lastStatus = '';

  // ---------- indicateur ----------
  const LABEL = { local: 'Local', connecting: 'Connexion…', online: 'Partagé', degraded: 'Partagé', offline: 'Hors ligne', error: 'Erreur' };
  const TITLE = {
    local: 'Séjour partagé : ce téléphone n’est pas encore relié',
    connecting: 'Séjour partagé : connexion en cours',
    online: 'Séjour partagé : connecté, temps réel actif',
    degraded: 'Séjour partagé : connecté, temps réel interrompu',
    offline: 'Séjour partagé : hors ligne, les données affichées sont les dernières reçues',
    error: 'Séjour partagé : erreur, voir le diagnostic dans l’onglet Matin'
  };
  function paintChip(s) {
    const chip = $('cloudChip');
    if (!chip) return;
    chip.hidden = s.status === 'off';
    chip.dataset.st = s.status;
    chip.querySelector('b').textContent = LABEL[s.status] || '';
    chip.setAttribute('aria-label', TITLE[s.status] || '');
    chip.title = TITLE[s.status] || '';
  }

  // ---------- carte du séjour partagé ----------
  function paintCard(s) {
    const card = $('cloud');
    if (!card) return;
    card.hidden = s.status === 'off';
    if (card.hidden) return;
    const linked = !!s.membership;
    $('cJoin').hidden = linked || !s.configured;
    $('cMe').hidden = !linked;
    $('localHead').hidden = !linked;
    $('cTitle').textContent = linked ? 'Séjour partagé' : 'Rejoindre le séjour partagé';
    $('cState').textContent = s.configured ? (TITLE[s.status] || '').replace('Séjour partagé : ', '') : 'Configuration à corriger : voir le diagnostic dans l’onglet Matin.';
    $('cIosWarn').hidden = !(ios && !standalone);
    if (linked) {
      const m = s.membership;
      $('cWho').innerHTML = 'Ce téléphone est relié au profil <b>' + esc(m.display_name) + '</b>' + (m.is_admin ? ', administrateur' : '') + ', séjour ' + esc(m.stay_name) + '.';
      $('cAdmin').hidden = !m.is_admin;
    }
    if (s.status !== lastStatus) {
      if (linked && (lastStatus === '' || lastStatus === 'local' || lastStatus === 'connecting' || lastStatus === 'offline')) reloadGroup();
      lastStatus = s.status;
    }
  }

  // ---------- activation ----------
  async function join() {
    const btn = $('cJoinBtn'), msg = $('cMsg');
    btn.disabled = true; msg.className = ''; msg.textContent = 'Vérification du code…';
    const r = await C.redeem($('cCode').value);
    btn.disabled = false;
    if (!r.ok) { msg.className = 'cerr'; msg.textContent = r.message; return; }
    $('cCode').value = '';
    const m = r.membership;
    msg.className = 'cok';
    msg.textContent = 'Profil activé : ' + m.display_name + (m.is_admin ? ', administrateur' : '') + '. Ce téléphone est relié au séjour ' + m.stay_name + '.';
    $('cMsgMe').textContent = 'Profil activé.' + (m.is_admin ? ' Pour tester un second appareil : touchez « Code d’accès » sur votre propre ligne, puis saisissez ce code sur l’autre appareil.' : '');
    await reloadGroup();
  }

  // ---------- liste des participants ----------
  let reloadTimer = 0;
  function reloadSoon() { clearTimeout(reloadTimer); reloadTimer = setTimeout(reloadGroup, 400); }
  // Liste du groupe : chargée sous un ticket, affichée seulement si le profil n'a pas changé.
  async function reloadGroup() {
    const s = C.state();
    if (!s.membership) return;
    const t = C.ticket();
    let g;
    try { g = await C.loadGroup(); }
    catch (e) { if (!C.valid(t) || (e && e.code === 'OBSOLETE')) return; $('cList').innerHTML = '<p class="cerr">' + esc(C.errInfo(e).message) + '</p>'; return; }
    if (!C.valid(t)) return;
    group = g;
    renderGroup();
  }
  function renderGroup() {
    if (!group) return;
    const s = C.state(), me = s.membership, admin = me && me.is_admin;
    const fam = Object.fromEntries((group.families || []).map(f => [f.id, f.name]));
    const links = group.links || [], invs = group.invitations || [];
    const rows = (group.participants || []).map(p => {
      const dev = links.filter(l => l.participant_id === p.id);
      const inv = invs.filter(i => i.participant_id === p.id).sort((a, b) => b.expires_at.localeCompare(a.expires_at))[0];
      const self = me && p.id === me.participant_id;
      let st = '';
      if (admin || self) {
        if (dev.length) st = '<span class="cst ok">Relié · ' + dev.length + ' appareil' + (dev.length > 1 ? 's' : '') + '</span>';
        else if (inv) st = '<span class="cst wait">Code envoyé, valable jusqu’au ' + esc(fmtDate(inv.expires_at)) + '</span>';
        else st = '<span class="cst no">Pas encore invité</span>';
      }
      const meta = [KIND[p.kind] + (p.kind === 'jeune_adulte' ? ' (majeur)' : p.kind === 'enfant' ? ' (mineur)' : ''), p.is_admin ? 'admin' : '', fam[p.family_id] || '', self ? 'vous' : ''].filter(Boolean).join(' · ');
      const btns = admin ? '<div class="cbtn"><button type="button" data-inv="' + esc(p.id) + '">Code d’accès</button>' + (dev.length ? '<button type="button" data-dev="' + esc(p.id) + '">Appareils (' + dev.length + ')</button>' : '') + '</div>' : '';
      let extra = '';
      if (admin && openInv === p.id) extra = invPanel(p, dev.length);
      if (admin && openDev === p.id) extra += devPanel(dev);
      const niv = window.AvzSharedUI ? window.AvzSharedUI.groupControls(p) : '';
      return '<div class="crow" data-id="' + esc(p.id) + '"><div class="cmain"><b>' + esc(p.display_name) + '</b><span>' + esc(meta) + '</span>' + st + niv + '</div>' + btns + extra + '</div>';
    });
    $('cList').innerHTML = rows.join('') || '<p class="fine">Aucun profil.</p>';
    $('cCount').textContent = (group.participants || []).length + ' profil' + ((group.participants || []).length > 1 ? 's' : '') + (group.fromCache ? ' · dernière liste reçue, hors ligne' : '');
    // Familles pour le formulaire d'ajout.
    const sel = $('aFam'), keep = sel.value;
    sel.innerHTML = (group.families || []).map(f => '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>').join('') + '<option value="__new">Nouvelle famille…</option>';
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
    $('aNewFamL').hidden = sel.value !== '__new';
    // Appareils de ce téléphone (pour tous).
    const mine = links.filter(l => me && l.participant_id === me.participant_id);
    $('cDevices').innerHTML = mine.map(l => '<div class="cdev"><span>' + esc(l.device_label || 'Appareil') + (l.id === me.link_id ? ' <b>(celui-ci)</b>' : '') + '<small>relié le ' + esc(fmtDate(l.created_at)) + '</small></span>' + (l.id === me.link_id ? '' : '<button type="button" data-revoke="' + esc(l.id) + '">Déconnecter</button>') + '</div>').join('') || '<p class="fine">Aucun appareil actif.</p>';
  }
  function invPanel(p, nDev) {
    return '<div class="cpanel" data-invpanel="' + esc(p.id) + '"><p>Un code personnel, à usage unique, valable 72 heures, relie un appareil au profil de <b>' + esc(p.display_name) + '</b>.</p>'
      + (nDev ? '<label class="cchk"><input type="checkbox" data-replace> Changement de téléphone : déconnecter ' + (nDev > 1 ? 'ses ' + nDev + ' appareils actuels' : 'son appareil actuel') + ' à l’activation du code</label>' : '')
      + '<div class="acts"><button type="button" class="go" data-mkinv="' + esc(p.id) + '">Créer le code</button><button type="button" data-close>Fermer</button></div><div data-invout></div></div>';
  }
  function devPanel(dev) {
    return '<div class="cpanel">' + dev.map(l => '<div class="cdev"><span>' + esc(l.device_label || 'Appareil') + '<small>relié le ' + esc(fmtDate(l.created_at)) + (l.last_seen_at ? ', vu le ' + esc(fmtDate(l.last_seen_at)) : '') + '</small></span><button type="button" data-revoke="' + esc(l.id) + '">Déconnecter</button></div>').join('') + '</div>';
  }
  function invMessage(inv) {
    return 'Bonjour ' + inv.participant + ', voici ton accès personnel à l’appli Avoriaz.\n'
      + '1. Ouvre ' + appUrl + '#code=' + inv.token + '\n'
      + '2. Sur iPhone : installe-la sur l’écran d’accueil (Partager, puis « Sur l’écran d’accueil ») et ouvre-la depuis l’icône.\n'
      + '3. Onglet Groupe, saisis ce code puis « Activer mon profil » : ' + inv.pretty + '\n'
      + 'Le code sert une seule fois et expire le ' + fmtDate(inv.expires_at) + '. Ne le transfère à personne.';
  }

  // ---------- signal de test ----------
  let toastTimer = 0;
  function toast(txt) {
    const t = $('ctoast'); if (!t) return;
    t.textContent = txt; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 5000);
  }
  function onSignal(sig) {
    let txt;
    const who = sig.participantId && group ? ((group.participants || []).find(p => p.id === sig.participantId) || {}).display_name : null;
    if (sig.echo) txt = 'Écho reçu en ' + sig.ms + ' ms : la synchronisation fonctionne sur ce téléphone. Aucune donnée n’a été modifiée.';
    else if (sig.sameProfile) txt = 'Signal de test reçu de votre autre appareil à ' + fmtTime(sig.at) + '.';
    else txt = 'Signal de test reçu de ' + (who || 'un autre appareil') + ' à ' + fmtTime(sig.at) + '.';
    $('cSignal').textContent = txt;
    if (!sig.echo) toast(txt);
  }

  // ---------- diagnostic ----------
  let diagText = '';
  async function runDiag() {
    const btn = $('dRun'); btn.disabled = true; $('dList').innerHTML = '<li>Diagnostic en cours…</li>';
    let res;
    try { res = await C.diagnose(); } catch (e) { res = [{ label: 'Diagnostic', ok: false, detail: C.errInfo(e).message }]; }
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      const keys = 'caches' in window ? (await caches.keys()).filter(k => /^avoriaz|^avz/.test(k)) : [];
      res.push({ label: 'Hors connexion', ok: !!(reg && reg.active), detail: (reg && reg.active ? 'service worker actif' : 'service worker inactif') + (keys.length ? ' · copies : ' + keys.join(', ') : '') });
    } catch (e) {}
    res.push({ label: 'Affichage', ok: null, detail: (standalone ? 'appli installée' : 'navigateur') + (ios ? ', iPhone ou iPad' : '') + ' · ' + C.deviceLabel() });
    btn.disabled = false;
    const mark = ok => ok === true ? 'ok' : ok === false ? 'ko' : 'nb';
    $('dList').innerHTML = res.map(r => '<li class="' + mark(r.ok) + '"><b>' + esc(r.label) + '</b><span>' + esc(r.detail) + '</span></li>').join('');
    const fails = res.filter(r => r.ok === false).length;
    diagText = 'Diagnostic Avoriaz du ' + new Date().toLocaleString('fr-FR') + ' : ' + (fails ? fails + ' problème(s)' : 'aucun problème') + '\n'
      + res.map(r => (r.ok === true ? '[OK] ' : r.ok === false ? '[ÉCHEC] ' : '[info] ') + r.label + ' : ' + r.detail).join('\n');
    $('dShare').hidden = false;
  }

  async function shareText(txt, btn, boxId) {
    const box = boxId && $(boxId);
    if (navigator.share) { try { await navigator.share({ text: txt }); if (box) box.hidden = true; return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(txt); const o = btn.textContent; btn.textContent = 'Copié'; setTimeout(() => { btn.textContent = o; }, 2000); if (box) box.hidden = true; }
    catch (e) { if (box) { box.hidden = false; box.value = txt; box.focus(); box.select(); } }
  }

  // ---------- événements ----------
  function wire() {
    $('cloudChip').addEventListener('click', () => {
      const tab = document.querySelector('.tabs button[data-v="groupe"]'); if (tab) tab.click();
      setTimeout(() => $('cloud').scrollIntoView({ block: 'start' }), 30);
    });
    $('cJoinBtn').addEventListener('click', join);
    $('cCode').addEventListener('keydown', e => { if (e.key === 'Enter') join(); });
    $('cRefresh').addEventListener('click', async () => { await C.refreshMembership(); await reloadGroup(); });
    $('cPing').addEventListener('click', async e => {
      const b = e.currentTarget, t = C.ticket(); b.disabled = true; $('cSignal').textContent = 'Signal envoyé, en attente de l’écho…';
      try { await C.ping(); } catch (err) { if (C.valid(t) && !(err && err.code === 'OBSOLETE')) $('cSignal').textContent = C.errInfo(err).message; }
      setTimeout(() => { b.disabled = false; }, 1500);
    });
    $('cList').addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.inv) { openInv = openInv === b.dataset.inv ? null : b.dataset.inv; openDev = null; renderGroup(); return; }
      if (b.dataset.dev) { openDev = openDev === b.dataset.dev ? null : b.dataset.dev; openInv = null; renderGroup(); return; }
      if (b.hasAttribute('data-close')) { openInv = null; renderGroup(); return; }
      if (b.dataset.mkinv) {
        const panel = b.closest('.cpanel'), out = panel.querySelector('[data-invout]'), t = C.ticket();
        const rep = panel.querySelector('[data-replace]');
        b.disabled = true; out.innerHTML = '<p class="fine">Création du code…</p>';
        try {
          const inv = await C.createInvitation(b.dataset.mkinv, { replace: !!(rep && rep.checked) });
          if (!C.valid(t) || !out.isConnected) return;   // jamais un code affiché sous un autre profil
          b.hidden = true;
          out.innerHTML = '<p>Code pour <b>' + esc(inv.participant) + '</b>, valable jusqu’au ' + esc(fmtDate(inv.expires_at)) + ', une seule fois :</p><p class="ccode">' + esc(inv.pretty) + '</p>'
            + '<div class="acts"><button type="button" class="go" data-send>Envoyer en message privé</button><button type="button" data-copycode>Copier le code</button></div>'
            + '<textarea class="copyBox" readonly hidden aria-label="Message à copier"></textarea>'
            + '<p class="fine">Envoyez-le à la personne seule, jamais dans le groupe WhatsApp. Il ne sera plus affiché : un nouveau code annule celui-ci.</p>';
          out.querySelector('[data-send]').addEventListener('click', ev => shareText(invMessage(inv), ev.currentTarget, null).then(() => {}));
          out.querySelector('[data-copycode]').addEventListener('click', ev => shareText(inv.pretty, ev.currentTarget, null));
          C.loadGroup().then(g => { group = g; }).catch(() => {});
        } catch (err) { if (!C.valid(t) || (err && err.code === 'OBSOLETE')) return; b.disabled = false; out.innerHTML = '<p class="cerr">' + esc(C.errInfo(err).message) + '</p>'; }
        return;
      }
      if (b.dataset.revoke) await revoke(b);
    });
    $('cDevices').addEventListener('click', async e => { const b = e.target.closest('button[data-revoke]'); if (b) await revoke(b); });
    $('cLeave').addEventListener('click', async e => {
      const b = e.currentTarget;
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirmer : quitter sur cet appareil ?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Quitter le séjour sur cet appareil'; } }, 4000); return; }
      delete b.dataset.armed; b.disabled = true; b.textContent = 'Retrait en cours…';
      const r = await C.leave();
      b.disabled = false; b.textContent = 'Quitter le séjour sur cet appareil';
      if (r.ok) {
        group = null; $('cList').innerHTML = '';
        $('cMsg').className = 'cok'; $('cMsg').textContent = 'Cet appareil n’est plus relié, révocation confirmée par le serveur. Un nouveau code sera nécessaire.' + (r.warning ? ' ' + r.warning : '');
        toast('Appareil retiré du séjour.');
      } else if (r.step === 'signout') {
        // Le lien est révoqué (plus aucun accès) ; seule la session locale reste à refermer.
        group = null; $('cList').innerHTML = '';
        $('cMsg').className = 'cerr';
        $('cMsg').innerHTML = esc(r.message) + ' <button type="button" id="cCloseRetry">Refermer la session</button>';
        $('cCloseRetry').addEventListener('click', async ev => {
          const bb = ev.currentTarget; bb.disabled = true;
          const r2 = await C.closeSession();
          if (r2.ok) { $('cMsg').className = 'cok'; $('cMsg').textContent = 'Session refermée. Cet appareil n’est plus relié ; un nouveau code sera nécessaire.'; }
          else { bb.disabled = false; toast('La session n’a toujours pas pu être fermée : ' + r2.message); }
        });
        toast(r.message);
      } else toast('Échec, cet appareil reste relié : ' + r.message);
    });
    $('aFam').addEventListener('change', () => { $('aNewFamL').hidden = $('aFam').value !== '__new'; });
    $('aAdd').addEventListener('click', async e => {
      const b = e.currentTarget, msg = $('aMsg'), t = C.ticket();
      const name = $('aName').value.trim(), kind = $('aKind').value;
      if (!name) { msg.className = 'cerr'; msg.textContent = 'Indiquez un prénom.'; return; }
      b.disabled = true; msg.className = ''; msg.textContent = '';
      try {
        let famId = $('aFam').value;
        if (famId === '__new') {
          const fn = $('aNewFam').value.trim();
          if (!fn) throw new Error('Indiquez le nom de la nouvelle famille.');
          famId = (await C.addFamily(fn)).id;
        }
        const p = await C.addParticipant({ first_name: name, kind, family_id: famId || null });
        if (!C.valid(t)) return;
        $('aName').value = ''; $('aNewFam').value = '';
        msg.className = 'cok'; msg.textContent = p.display_name + ' ajouté. Touchez « Code d’accès » sur sa ligne pour l’inviter.';
        await reloadGroup();
        $('aFam').value = famId;
        $('aNewFamL').hidden = true;
      } catch (err) { if (!C.valid(t) || (err && err.code === 'OBSOLETE')) return; msg.className = 'cerr'; msg.textContent = err && err.code ? C.errInfo(err).message : (err.message || C.errInfo(err).message); }
      b.disabled = false;
    });
    $('dRun').addEventListener('click', runDiag);
    $('dShare').addEventListener('click', e => shareText(diagText, e.currentTarget, 'copyDiag'));
  }
  async function revoke(b) {
    if (!b.dataset.armed) {
      b.dataset.armed = '1'; b.textContent = 'Confirmer ?';
      setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Déconnecter'; } }, 3000);
      return;
    }
    b.disabled = true; b.textContent = 'Déconnexion…';
    const t = C.ticket();
    try { await C.revokeLink(b.dataset.revoke); if (!C.valid(t)) return; toast('Appareil déconnecté : révocation confirmée par le serveur.'); await reloadGroup(); }
    catch (err) {
      if (!C.valid(t) || (err && err.code === 'OBSOLETE')) return; b.disabled = false; delete b.dataset.armed; b.textContent = 'Déconnecter'; toast('Échec, l’appareil reste relié : ' + (err && err.message && err.code ? err.message : C.errInfo(err).message)); }
  }

  // Code transmis par le lien de l'invitation : prérempli, jamais utilisé automatiquement.
  function codeFromLink() {
    const m = /[#&]code=([0-9a-fA-F-]{32,40})/.exec(location.hash);
    if (!m) return;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    if (C.state().membership) return;
    $('cCode').value = C.formatToken(m[1]);
    const tab = document.querySelector('.tabs button[data-v="groupe"]'); if (tab) tab.click();
  }

  function start() {
    if (!$('cloud')) return;
    wire();
    // Changement de profil : la liste (avec ses codes et appareils) de l'ancien profil disparaît.
    let shownIdent = null;
    C.on('state', s => {
      const id = s.membership ? s.membership.stay_id + '|' + s.membership.participant_id : null;
      if (id !== shownIdent) { shownIdent = id; group = null; openInv = null; openDev = null; $('cList').innerHTML = ''; $('cDevices').innerHTML = ''; $('cCount').textContent = ''; }
      paintChip(s); paintCard(s);
    });
    C.on('change', ev => { if (ev.table !== 'stays') reloadSoon(); });
    C.on('signal', onSignal);
    paintChip(C.state()); paintCard(C.state());
    codeFromLink();
    C.init().then(s => { paintChip(s); paintCard(s); if (s.membership) reloadGroup(); });
  }
  window.AvzCloudUI = { reload: () => reloadGroup(), render: () => renderGroup() };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

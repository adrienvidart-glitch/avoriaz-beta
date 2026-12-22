/* Avoriaz v10 · interface de la synchronisation
 * Branche AvzShared (avz-sync.js) sur les onglets Plan, Carnet, Groupe et Matin de la v9 :
 * bascule en mode partagé, rendez-vous du jour, carnets de la Tribu, photos du jour,
 * conflits à trancher, état des envois, et import volontaire des données de la v9.
 */
(function () {
  'use strict';
  const S = window.AvzShared, C = window.AvzCloud;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const V9 = () => window.AvzV9;
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    raw(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const ICON = { esf: '🎿', repas: '🍽️', activite: '🎯', rdv: '📍', transport: '🚌', autre: '📌', apero: '🥂', restaurant: '🍴', activite_jeunes: '🎮', groupe_ski: '⛷️', reveillon: '🎆' };
  const hmFr = iso => { if (!iso) return ''; const [h, m] = S.parisHM(iso).split(':'); return (+h) + ' h ' + m; };
  function toast(txt) {
    const t = $('ctoast'); if (!t) return;
    t.textContent = txt; t.hidden = false;
    clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 4200);
  }
  // Ticket de session pris avant chaque opération et vérifié après chaque await : une réponse
  // arrivée après un changement de profil ne modifie ni l'écran ni les vignettes, et n'affiche rien.
  const tk = () => C.ticket();
  const live = t => C.valid(t);
  const isObs = e => !!(e && e.code === 'OBSOLETE');
  const fail = e => { if (!isObs(e)) toast((e && e.message) || 'Une erreur inattendue est survenue.'); };

  const CSS = `
body.avz-shared #tribuList,body.avz-shared #empty,body.avz-shared #addA,body.avz-shared #addP,body.avz-shared #addE,body.avz-shared #localHead{display:none!important}
.scard{margin:18px 0 0;padding:14px 16px;border-radius:14px;background:var(--warm)}
.scard h3,.sjh{font-size:24px;font-weight:700;margin:0 0 6px}
.sjh{margin:24px 0 8px}
.sev{list-style:none;padding:0;margin:6px 0 0;display:grid;gap:0}
.sev li{display:grid;grid-template-columns:4.6em minmax(0,1fr);gap:4px 10px;padding:10px 0;border-top:1px solid var(--line)}
.sev li:first-child{border-top:0}
.sev time{font-family:"Barlow Condensed",sans-serif;font-size:22px;font-weight:700;line-height:1.1;white-space:nowrap}
.sev b{display:block;line-height:1.25}.sev span,.sev small{display:block;color:var(--mute);font-size:14px}
.sevb{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px}
.sevb button{min-height:40px;padding:6px 12px;font-size:15px}
.sevb button[aria-pressed=true]{background:var(--tab);border-color:var(--tab);color:var(--bg)}
.sform{display:grid;gap:10px;margin-top:10px;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr))}
.sform .w{grid-column:1/-1}
.sform input,.sform select{min-height:44px}
.sconf{margin:-4px 0 6px;padding:10px 12px;border-radius:10px;border:1.5px solid #b7791f;background:var(--bg)}
.sconf p{margin:0 0 6px;font-size:15px}.sconf q{font-style:italic}
.sconf .acts{margin-top:6px}.sconf button{min-height:40px;padding:6px 12px;font-size:15px}
.sjour{display:grid;gap:10px}
.sjour article{padding:10px 12px;border-radius:12px;background:var(--warm)}
.sjour b{display:block}.sjour p{margin:2px 0 0;font-size:15px}.sjour small{color:var(--mute)}
.sph{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px;margin-top:8px}
.sph button{position:relative;padding:0;min-height:96px;aspect-ratio:1;border-radius:10px;overflow:hidden;background:var(--line);border:0}
.sph img{width:100%;height:100%;object-fit:cover;display:block}
.sfile{position:relative;display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 14px;border:1.5px dashed var(--line);border-radius:10px;font-weight:600;cursor:pointer}
.sfile input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%}
#sLight{position:fixed;inset:0;z-index:22;display:grid;place-items:center;padding:16px;background:rgba(8,16,28,.88);color:#fff}
#sLight img{max-width:100%;max-height:74vh;border-radius:10px}
#sLight .acts{justify-content:center}#sLight button{background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.45);color:#fff}
#sLight p{margin:8px 0 0;text-align:center}
.simp{margin-top:12px;padding:12px 14px;border-radius:12px;border:1.5px solid var(--line)}
.simp p{margin:0 0 6px}.simp textarea{min-height:90px}
textarea[readonly][data-c]{background:var(--warm);color:var(--ink)}
.cniv{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px}
.cniv select{width:auto;min-height:40px;max-width:100%}
.cniv label{display:flex;align-items:center;gap:6px;min-height:40px;font-weight:500;font-size:15px}
.cniv input{width:20px;height:20px;accent-color:var(--tab)}
`;

  // ---------- état d'affichage ----------
  let openForm = null, editId = null;
  function shared() { return S && S.active(); }
  function setMode() {
    const a = shared();
    document.body.classList.toggle('avz-shared', !!a);
    if (V9()) { V9().fill(); V9().renderTribu(); }
    paintData();
  }
  function paint(cur) {
    const a = shared();
    $('sEvents').hidden = !a; $('sJournal').hidden = !a; $('carnetSrc').hidden = !a;
    document.querySelectorAll('textarea[data-c=jours]').forEach(t => { t.readOnly = !!a && !S.canEditProgram(); });
    if (!a) {
      $('planSrc').textContent = 'Enregistré sur ce téléphone. Le bouton ouvre le partage du téléphone : choisissez WhatsApp ou Messages.';
      document.querySelectorAll('.sconf').forEach(x => x.remove());
      return;
    }
    status(cur); conflictsUI(cur);
    if (!(openForm && $('sEvents').contains(document.activeElement))) eventsUI(cur);   // pas pendant une saisie
    if (!$('sJournal').contains(document.activeElement)) journalUI(cur);
  }
  function status(cur) {
    const n = S.pendingCount(), off = !navigator.onLine;
    const D = S.data(), id = D && D.days.find(d => d.day === cur), row = id && D.plans[id.id];
    let t;
    if (!S.canEditProgram()) t = 'Plan partagé, rédigé par les adultes du séjour : lecture seule sur ce profil.';
    else if (n && off) t = 'Hors ligne : ' + n + ' modification' + (n > 1 ? 's' : '') + ' en attente, envoyée' + (n > 1 ? 's' : '') + ' au retour du réseau.';
    else if (n) t = 'Enregistrement…';
    else t = 'Partagé avec le groupe' + (row && row.updated_by ? ', modifié par ' + S.pname(row.updated_by) + ' à ' + hmFr(row.updated_at) : '') + '. Le bouton ouvre le partage du téléphone.';
    $('planSrc').textContent = t;
    $('carnetSrc').textContent = (n && off ? 'Hors ligne : votre carnet partira au retour du réseau. ' : n ? 'Enregistrement… ' : '') + 'Votre carnet est partagé avec la Tribu ; chacun écrit le sien.';
  }

  // ---------- conflits ----------
  function conflictsUI(cur) {
    document.querySelectorAll('.sconf').forEach(x => x.remove());
    S.conflicts().filter(x => x.date === cur).forEach(x => {
      const anchor = x.f === 'note' && x.c === 'carnet' ? $('note') : (document.querySelector('[data-c="' + x.c + '"][data-f="' + x.f + '"]') || {}).parentElement;
      if (!anchor) return;
      const div = document.createElement('div');
      div.className = 'sconf'; div.dataset.key = x.key;
      const theirs = x.server == null || x.server === '' ? 'vide' : String(x.server);
      div.innerHTML = '<p><b>' + esc(x.c === 'carnet' ? 'Modifié depuis ' + x.by : 'Modifié par ' + x.by) + '</b> pendant votre saisie. Version enregistrée : « ' + esc(theirs) + ' »</p>'
        + '<div class="acts"><button type="button" data-a="keep">Garder ma version</button><button type="button" data-a="take">Prendre la sienne</button></div>';
      anchor.insertAdjacentElement('afterend', div);
    });
  }

  // ---------- rendez-vous du jour ----------
  function eventsUI(cur) {
    const el = $('sEvents'), ev = S.eventsOf(cur), meId = S.me(), canAdd = S.canEditProgram();
    const D = S.data(), m = C.state().membership;
    const mine = [meId].concat(D.guards.filter(g => g.guardian_id === meId).map(g => g.child_id).filter(id => { const p = S.person(id); return p && p.kind === 'enfant'; }));
    let h = '<div class="scard"><h3>Rendez-vous du jour</h3>';
    if (!ev.length) h += '<p class="fine" style="margin:0">Aucun rendez-vous pour ce jour.</p>';
    else h += '<ul class="sev">' + ev.map(e => {
      const who = e.people.length ? 'Avec : ' + e.people.map(S.pname).join(', ') : 'Personne d’inscrit pour l’instant';
      const t = e.starts_at ? hmFr(e.starts_at) + (e.ends_at ? '<span>→ ' + hmFr(e.ends_at) + '</span>' : '') : '<span>—</span>';
      const canEdit = e.created_by === meId || (m && m.is_admin);
      return '<li data-id="' + e.id + '"><time>' + t + '</time><div><b>' + (ICON[e.kind] || '📌') + ' ' + esc(e.title) + '</b>'
        + (e.location ? '<span>' + esc(e.location) + '</span>' : '') + (e.notes ? '<span>' + esc(e.notes) + '</span>' : '') + '<small>' + esc(who) + '</small></div>'
        + '<div class="sevb">' + mine.map(pid => '<button type="button" data-a="join" data-ev="' + e.id + '" data-p="' + pid + '" aria-pressed="' + e.people.includes(pid) + '">' + (pid === meId ? 'J’en suis' : esc(S.pname(pid)) + ' en est') + '</button>').join('')
        + (canEdit ? '<button type="button" data-a="evEdit" data-ev="' + e.id + '">Modifier</button><button type="button" data-a="evDel" data-ev="' + e.id + '">Supprimer</button>' : '') + '</div></li>';
    }).join('') + '</ul>';
    if (openForm === cur) {
      const e = editId ? S.data().events.find(x => x.id === editId) : null;
      h += '<div class="sform">'
        + '<label class="f">Type<select id="evKind">' + Object.entries(S.KIND).map(([k, l]) => '<option value="' + k + '"' + ((e ? e.kind : 'rdv') === k ? ' selected' : '') + '>' + esc((ICON[k] || '') + ' ' + l) + '</option>').join('') + '</select></label>'
        + '<label class="f">Titre<input type="text" id="evTitle" maxlength="120" value="' + esc(e ? e.title : '') + '"></label>'
        + '<label class="f">Début<input type="time" id="evStart" value="' + esc(e && e.starts_at ? S.parisHM(e.starts_at) : '') + '"></label>'
        + '<label class="f">Fin (facultatif)<input type="time" id="evEnd" value="' + esc(e && e.ends_at ? S.parisHM(e.ends_at) : '') + '"></label>'
        + '<label class="f w">Lieu<input type="text" id="evLoc" maxlength="200" value="' + esc(e ? e.location || '' : '') + '"></label>'
        + '<label class="f w">Précisions<input type="text" id="evNotes" maxlength="2000" value="' + esc(e ? e.notes || '' : '') + '"></label>'
        + '</div><div class="acts"><button type="button" class="go" data-a="evSave">' + (e ? 'Enregistrer' : 'Ajouter') + '</button><button type="button" data-a="evCancel">Annuler</button></div>';
    } else if (canAdd) h += '<div class="acts"><button type="button" data-a="evNew">Ajouter un rendez-vous</button></div>';
    el.innerHTML = h + '</div>';
  }

  // ---------- carnets de la Tribu et photos du jour ----------
  const thumbs = new Map();
  function journalUI(cur) {
    const el = $('sJournal'), list = S.journalsOf(cur), photos = S.photosOf(cur);
    let h = '<h3 class="sjh">Les carnets de la Tribu</h3>';
    h += list.length ? '<div class="sjour">' + list.map(j => '<article><b>' + esc(j.name) + (j.snow_rating ? ' · neige ' + j.snow_rating + '/5' : '') + '</b>'
      + (j.ou ? '<p><small>Où :</small> ' + esc(j.ou) + '</p>' : '') + (j.moment ? '<p><small>Moment fort :</small> ' + esc(j.moment) + '</p>' : '') + (j.progres ? '<p><small>Progrès :</small> ' + esc(j.progres) + '</p>' : '') + '</article>').join('') + '</div>'
      : '<p class="fine">Personne d’autre n’a encore écrit pour ce jour.</p>';
    h += '<h3 class="sjh">Photos du jour</h3>';
    h += photos.length ? '<div class="sph">' + photos.map(p => '<button type="button" data-a="photo" data-id="' + p.id + '" aria-label="Photo de ' + esc(S.pname(p.uploaded_by)) + (p.caption ? ' : ' + esc(p.caption) : '') + '"><img alt="" data-ph="' + p.id + '"' + (thumbs.get(p.id) ? ' src="' + esc(thumbs.get(p.id)) + '"' : '') + '></button>').join('') + '</div>' : '<p class="fine">Pas encore de photo pour ce jour.</p>';
    h += '<div class="acts"><label class="sfile"><input type="file" id="phFile" accept="image/*" aria-label="Ajouter une photo du jour"><span>📷 Ajouter une photo</span></label></div>'
      + '<p class="fine">Photos privées, visibles seulement par les membres du séjour. Réduites à 1 600 pixels avant l’envoi.</p>';
    el.innerHTML = h;
    // Le fichier peut arriver quelques instants après la ligne (envoi en cours sur l'autre
    // téléphone) : nouvel essai après 1,5 s, 4 s puis 10 s.
    const t = tk();
    el.querySelectorAll('img[data-ph]').forEach(async img => {
      if (img.getAttribute('src')) return;
      const p = photos.find(x => x.id === img.dataset.ph);
      for (const wait of [0, 1500, 4000, 10000]) {
        if (wait) await new Promise(r => setTimeout(r, wait));
        if (!img.isConnected || !live(t)) return;
        try { const u = await S.photoUrl(p); if (!live(t)) return; thumbs.set(p.id, u); img.src = u; return; } catch (e) { if (isObs(e) || !live(t)) return; }
      }
    });
  }
  function lightbox(p) {
    const m = C.state().membership, canDel = p.uploaded_by === S.me() || (m && m.is_admin);
    let lb = $('sLight');
    if (!lb) { lb = document.createElement('div'); lb.id = 'sLight'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); document.body.appendChild(lb); lb.addEventListener('click', onClick); }
    lb.innerHTML = '<div><img alt="Photo du jour" src="' + esc(thumbs.get(p.id) || '') + '"><p>' + esc(S.pname(p.uploaded_by)) + (p.caption ? ' · ' + esc(p.caption) : '') + '</p><div class="acts">'
      + (canDel ? '<button type="button" data-a="phDel" data-id="' + p.id + '">Supprimer</button>' : '') + '<button type="button" data-a="phClose">Fermer</button></div></div>';
    lb.hidden = false;
  }

  // ---------- Groupe : niveaux et cours ESF dans la liste partagée ----------
  // Appelé par avz-cloud-ui.js pour chaque ligne de la liste du séjour.
  function groupControls(p) {
    if (!shared()) return p.ski_level ? '<span>Niveau : ' + esc(p.ski_level) + '</span>' : '';
    const can = S.canManage(p.id), opts = V9() ? V9().NIV_OPTS : '<option value="">Niveau ESF</option>';
    const lvl = p.ski_level || '';
    let sel = '<select data-a="lvl" data-id="' + p.id + '" aria-label="Niveau ESF de ' + esc(p.display_name) + '"' + (can ? '' : ' disabled') + '>' + opts + '</select>';
    sel = sel.replace('value="' + lvl.replace(/"/g, '&quot;') + '"', 'value="' + esc(lvl) + '" selected');
    if (lvl && sel.indexOf(' selected') < 0) sel = sel.replace('</select>', '<option value="' + esc(lvl) + '" selected>' + esc(lvl) + '</option></select>');
    return '<div class="cniv">' + sel + '<label><input type="checkbox" data-a="esf" data-id="' + p.id + '"' + (p.esf_lessons ? ' checked' : '') + (can ? '' : ' disabled') + '> Cours ESF</label></div>';
  }
  async function onGroupChange(e) {
    const el = e.target, a = el.dataset && el.dataset.a;
    if (a !== 'lvl' && a !== 'esf') return;
    const id = el.dataset.id, changes = a === 'lvl' ? { ski_level: el.value || null } : { esf_lessons: el.checked }, t = tk();
    el.disabled = true;
    try {
      const r = await S.saveParticipant(id, changes);
      if (!live(t)) return;
      if (r.conflicts && r.conflicts.length) toast('Modifié entre-temps sur un autre appareil : la valeur enregistrée est affichée.');
      else toast(a === 'lvl' ? 'Niveau enregistré.' : 'Cours ESF enregistré.');
    } catch (x) { if (!live(t)) return; fail(x); }
    if (window.AvzCloudUI) window.AvzCloudUI.reload();
    if (V9()) V9().renderTribu();
  }

  // ---------- Matin : import des données de la v9, reprise vers le séjour ----------
  function v9Data() {
    const out = { data: null, th: null, chk: {} };
    try {
      const raw = LS.raw('avz-data'); if (raw) out.data = JSON.parse(raw);
      const th = LS.raw('avz-th'); if (th) out.th = JSON.parse(th);
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^avz-chk-\d{4}-\d{2}-\d{2}$/.test(k)) out.chk[k.slice(8)] = JSON.parse(localStorage.getItem(k)); }
    } catch (e) {}
    return out;
  }
  function describe(d) {
    const ST = d.data || {};
    const nonEmpty = o => Object.values(o || {}).filter(x => x && Object.values(x).some(v => v != null && v !== '')).length;
    return { plan: nonEmpty(ST.jours), carnet: nonEmpty(ST.carnet), people: Object.values(ST.tribu || {}).filter(p => p && p.nom).length, chk: Object.keys(d.chk).length, th: !!d.th };
  }
  // Copie dans l'espace de la bêta : ne remplit que ce qui est vide, ne touche jamais aux clés de la v9.
  function importInto(d) {
    const cur = LS.get('avz10-data', { jours: {}, carnet: {}, tribu: {} });
    cur.jours = cur.jours || {}; cur.carnet = cur.carnet || {}; cur.tribu = cur.tribu || {};
    const ST = d.data || {}, rep = { champs: 0, personnes: 0, coches: 0 };
    ['jours', 'carnet'].forEach(c => Object.entries(ST[c] || {}).forEach(([day, o]) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !o || typeof o !== 'object') return;
      cur[c][day] = cur[c][day] || {};
      Object.entries(o).forEach(([f, v]) => { if (v != null && v !== '' && (cur[c][day][f] == null || cur[c][day][f] === '')) { cur[c][day][f] = v; rep.champs++; } });
    }));
    Object.entries(ST.tribu || {}).forEach(([id, p]) => { if (p && typeof p === 'object' && !cur.tribu[id]) { cur.tribu[id] = p; rep.personnes++; } });
    LS.set('avz10-data', cur);
    Object.entries(d.chk || {}).forEach(([day, arr]) => { if (Array.isArray(arr) && !LS.raw('avz10-chk-' + day)) { LS.set('avz10-chk-' + day, arr); rep.coches++; } });
    if (d.th && !LS.raw('avz10-th')) LS.set('avz10-th', d.th);
    LS.set('avz10-import-v9', { at: new Date().toISOString(), rep });
    return rep;
  }
  async function paintData() {
    const el = $('dataImport'); if (!el) return;
    const t = tk();
    const a = shared();
    $('dataTxt').textContent = a
      ? 'Plan, carnet, rendez-vous, photos et groupe sont partagés avec le séjour. Les coches du matin et les seuils météo restent sur ce téléphone. Les données de la version 9 ne sont jamais modifiées.'
      : 'Plan, carnet, liste du groupe et coches restent sur ce téléphone, séparés de ceux de la version 9. Désinstaller l’appli efface les données de ce téléphone.';
    const d = describe(v9Data()), done = LS.get('avz10-import-v9', null);
    let h = '<div class="simp"><p><b>Données de la version 9</b></p>';
    if (d.plan || d.carnet || d.people || d.chk || d.th) {
      h += '<p class="fine">Trouvées sur ce téléphone : ' + [d.plan && d.plan + ' jour' + (d.plan > 1 ? 's' : '') + ' de plan', d.carnet && d.carnet + ' carnet' + (d.carnet > 1 ? 's' : ''), d.people && d.people + ' personne' + (d.people > 1 ? 's' : '') + ' dans le groupe', d.chk && d.chk + ' jour' + (d.chk > 1 ? 's' : '') + ' de coches', d.th && 'seuils météo'].filter(Boolean).join(', ') + '. '
        + 'L’import les copie dans la bêta, ne remplit que les champs vides, et ne modifie ni ne supprime rien dans la version 9.</p>'
        + (done ? '<p class="fine">Déjà importées le ' + esc(new Date(done.at).toLocaleDateString('fr-FR')) + '.</p>' : '')
        + '<div class="acts"><button type="button" data-a="impV9">Importer dans la bêta</button></div>';
    } else h += '<p class="fine">Aucune donnée de la version 9 sur ce téléphone. Sur iPhone, chaque appli installée garde ses données à part : dans la version 9, onglet Matin, « Envoyer une sauvegarde », puis collez le texte ici.</p>';
    h += '<details><summary>Coller une sauvegarde de la version 9</summary><textarea id="impTxt" aria-label="Sauvegarde de la version 9"></textarea><div class="acts"><button type="button" data-a="impPaste">Importer cette sauvegarde</button></div></details></div>';
    if (a && V9()) {
      const ST = V9().local(), sum = S.localSummary(ST);
      if (sum.plan || sum.carnet || sum.levels) {
        let imported = false; try { imported = await S.alreadyImported(ST); } catch (e) {}
        if (!live(t)) return;   // profil changé pendant la vérification : un nouvel affichage suivra
        h += '<div class="simp"><p><b>Données de ce téléphone vers le séjour partagé</b></p><p class="fine">' + [sum.plan && sum.plan + ' jour' + (sum.plan > 1 ? 's' : '') + ' de plan', sum.carnet && sum.carnet + ' carnet' + (sum.carnet > 1 ? 's' : ''), sum.levels && sum.levels + ' niveau' + (sum.levels > 1 ? 'x' : '') + ' ESF'].filter(Boolean).join(', ')
          + ' sur ce téléphone. Seuls les champs encore vides dans le séjour sont repris ; les niveaux ESF le sont pour les prénoms qui correspondent et que vous pouvez modifier.</p>'
          + (imported ? '<p class="fine">Déjà envoyées dans le séjour.</p>' : '<div class="acts"><button type="button" data-a="push">Envoyer dans le séjour partagé</button></div>') + '</div>';
      }
    }
    el.innerHTML = h;
  }

  // ---------- actions ----------
  async function onClick(e) {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a, cur = V9() ? V9().cur() : null, t = tk();
    if (a === 'keep' || a === 'take') { S.resolve(b.closest('.sconf').dataset.key, a === 'keep' ? 'mine' : 'theirs'); V9().fill(); return; }
    if (a === 'evNew') { openForm = cur; editId = null; eventsUI(cur); $('evTitle').focus(); return; }
    if (a === 'evEdit') { openForm = cur; editId = b.dataset.ev; eventsUI(cur); return; }
    if (a === 'evCancel') { openForm = null; editId = null; eventsUI(cur); return; }
    if (a === 'evSave') {
      const o = { date: cur, kind: $('evKind').value, title: $('evTitle').value.trim(), start: $('evStart').value, end: $('evEnd').value, location: $('evLoc').value.trim(), notes: $('evNotes').value.trim() };
      if (!o.title) { toast('Donnez un titre au rendez-vous.'); return; }
      if (o.start && o.end && o.end < o.start) { toast('La fin est avant le début.'); return; }
      b.disabled = true;
      try {
        if (editId) { const r = await S.updateEvent(editId, o); if (!live(t)) return; toast(r.conflicts && r.conflicts.length ? 'Modifié entre-temps par quelqu’un d’autre : vérifiez le rendez-vous.' : 'Rendez-vous modifié.'); }
        else { await S.addEvent(o); if (!live(t)) return; toast('Rendez-vous ajouté pour tout le groupe.'); }
        openForm = null; editId = null; eventsUI(cur);
      } catch (x) { if (!live(t)) return; fail(x); b.disabled = false; }
      return;
    }
    if (a === 'evDel') {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Confirmer'; return; }
      b.disabled = true; try { await S.deleteEvent(b.dataset.ev); if (!live(t)) return; toast('Rendez-vous supprimé.'); } catch (x) { if (!live(t)) return; fail(x); b.disabled = false; }
      return;
    }
    if (a === 'join') {
      const yes = b.getAttribute('aria-pressed') !== 'true'; b.disabled = true;
      try { await S.joinEvent(b.dataset.ev, b.dataset.p, yes); } catch (x) { if (live(t)) fail(x); }
      if (b.isConnected) b.disabled = false; return;
    }
    if (a === 'photo') { const p = S.data().photos.find(x => x.id === b.dataset.id); if (p) { if (!thumbs.get(p.id)) { try { const u = await S.photoUrl(p); if (!live(t)) return; thumbs.set(p.id, u); } catch (x) { if (!live(t)) return; } } lightbox(p); } return; }
    if (a === 'phClose') { $('sLight').hidden = true; return; }
    if (a === 'phDel') {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Confirmer la suppression'; return; }
      b.disabled = true;
      try { await S.removePhoto({ id: b.dataset.id, storage_path: (S.data().photos.find(x => x.id === b.dataset.id) || {}).storage_path }); if (!live(t)) return; $('sLight').hidden = true; toast('Photo supprimée.'); }
      catch (x) { if (!live(t)) return; fail(x); b.disabled = false; }
      return;
    }
    if (a === 'impV9' || a === 'impPaste') {
      let d;
      if (a === 'impV9') d = v9Data();
      else {
        try {
          const j = JSON.parse($('impTxt').value);
          if (!j || typeof j !== 'object' || (!j.jours && !j.carnet && !j.tribu)) throw new Error('format');
          d = { data: j, th: null, chk: {} };
        } catch (x) { toast('Ce texte n’est pas une sauvegarde de la version 9.'); return; }
      }
      const rep = importInto(d);
      toast('Import terminé : ' + rep.champs + ' champ' + (rep.champs > 1 ? 's' : '') + ', ' + rep.personnes + ' personne' + (rep.personnes > 1 ? 's' : '') + ', ' + rep.coches + ' jour' + (rep.coches > 1 ? 's' : '') + ' de coches. L’appli redémarre.');
      setTimeout(() => location.reload(), 1600);
      return;
    }
    if (a === 'push') {
      b.disabled = true; b.textContent = 'Envoi…';
      try {
        const r = await S.pushLocal(V9().local());
        if (!live(t)) return;
        toast('Repris dans le séjour : ' + r.plan + ' champ' + (r.plan > 1 ? 's' : '') + ' du plan, ' + r.carnet + ' du carnet, ' + r.levels + ' niveau' + (r.levels > 1 ? 'x' : '') + '. ' + (r.kept ? r.kept + ' déjà rempli' + (r.kept > 1 ? 's' : '') + ' dans le séjour, laissé' + (r.kept > 1 ? 's' : '') + ' tel' + (r.kept > 1 ? 's' : '') + ' quel' + (r.kept > 1 ? 's' : '') + '.' : 'Rien n’a été écrasé.'));
        V9().fill(); paintData();
      } catch (x) { if (!live(t)) return; fail(x); b.disabled = false; b.textContent = 'Envoyer dans le séjour partagé'; }
      return;
    }
  }
  async function onChange(e) {
    if (e.target.id === 'phFile') {
      const f = e.target.files[0]; if (!f) return;
      const t = tk(), day = V9().cur();
      const span = e.target.nextElementSibling; span.textContent = 'Envoi de la photo…'; e.target.disabled = true;
      try { await S.uploadPhoto(f, day, ''); if (!live(t)) return; toast('Photo ajoutée au jour.'); }
      catch (x) { if (!live(t)) return; fail(x); }
      journalUI(V9().cur());
    }
  }

  function paintData0() { paintData().catch(() => {}); }
  function boot() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    ['sEvents', 'sJournal', 'v-plan', 'v-carnet'].forEach(id => { const el = $(id); if (el && !el.dataset.sw) { el.dataset.sw = '1'; } });
    $('sEvents').addEventListener('click', onClick);
    $('sJournal').addEventListener('click', onClick); $('sJournal').addEventListener('change', onChange);
    document.addEventListener('click', e => { if (e.target.closest('.sconf')) onClick(e); });
    $('dataImport').addEventListener('click', onClick);
    const list = $('cList'); if (list) list.addEventListener('change', onGroupChange);
    if (S) {
      S.on('mode', setMode);
      // Nouveau profil : vignettes (liens signés), visionneuse et formulaires de l'ancien profil oubliés.
      S.on('identity', () => {
        thumbs.clear(); openForm = null; editId = null;
        const lb = $('sLight'); if (lb) { lb.hidden = true; lb.innerHTML = ''; }
        $('sEvents').innerHTML = ''; $('sJournal').innerHTML = '';
        document.querySelectorAll('.sconf').forEach(x => x.remove());
      });
      S.on('data', () => { if (V9()) { V9().fill(); V9().renderTribu(); } if (window.AvzCloudUI) window.AvzCloudUI.render(); });
      S.on('pending', () => { if (V9() && shared()) status(V9().cur()); });
      S.on('conflict', list2 => { if (V9() && shared()) { conflictsUI(V9().cur()); if (list2.length) toast('Un champ a été modifié par quelqu’un d’autre pendant votre saisie : à vous de choisir.'); } });
      S.on('error', x => { if (x && x.code !== 'NON_INSTALLE') toast(x.message); });
    }
    addEventListener('online', () => { if (V9() && shared()) status(V9().cur()); });
    addEventListener('offline', () => { if (V9() && shared()) status(V9().cur()); });
    paintData0();
  }
  window.AvzSharedUI = { paint: cur => { try { paint(cur); } catch (e) { console.error(e); } }, groupControls, refreshData: paintData0 };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();

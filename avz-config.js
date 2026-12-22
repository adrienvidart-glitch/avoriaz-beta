// Configuration publique du séjour partagé (Supabase).
//
// Ces deux valeurs sont publiques par conception : la clé « publishable » ne donne
// aucun droit à elle seule, la base vérifie tout (Row Level Security et fonctions).
// Ne JAMAIS mettre ici une clé secrète (sb_secret_…) ni l'ancienne clé service_role :
// l'appli refuse de démarrer le partage si elle en détecte une.
//
// Sans clé, l'appli fonctionnerait exactement comme la version 9, sans partage.
window.AVZ_CONFIG = {
  url: 'https://udzkgalpdxglbwtpolou.supabase.co',   // Project URL du séjour Avoriaz
  key: 'sb_publishable_hshNgndNxgg18uvPLiOwKQ_VzSdlRv6'    // Publishable key (publique par conception)
};

-- Cohérence du statut des travailleurs + index de sécurité.
--
-- Contexte : des fiches portaient simultanément « CDI » (employment_type) et
-- « independant » (worker_type). Juridiquement impossible : un travailleur est salarié
-- OU indépendant. Cette incohérence fausse le calcul de marge (un indépendant est une
-- charge externe, pas de la masse salariale) et constitue, archivée et horodatée, un
-- faisceau d'indices de requalification de sous-traitance en contrat de travail
-- (art. L8221-6 du Code du travail).
--
-- Le code empêche désormais d'en créer de nouvelles (src/lib/worker.ts, normalizeWorker).
-- Cette migration corrige l'existant.
--
-- ⚠️  AVANT D'EXÉCUTER : la requête de contrôle ci-dessous liste les fiches concernées.
--     Vérifiez-les — si l'une d'elles est en réalité un salarié, corrigez son worker_type
--     plutôt que son contrat.
--
--   SELECT id, first_name, last_name, worker_type, employment_type
--   FROM drivers
--   WHERE worker_type = 'independant'
--     AND employment_type IN ('CDI', 'CDD', 'Interim', 'Apprentissage');

BEGIN;

-- 1. Un indépendant ne peut pas porter un contrat de travail.
UPDATE drivers
   SET employment_type = 'Sous-traitance',
       updated_at = NOW()
 WHERE worker_type = 'independant'
   AND (employment_type IS NULL
        OR employment_type NOT IN ('Sous-traitance', 'Prestation ponctuelle'));

-- 2. Un salarié ne peut pas porter un contrat de prestation.
UPDATE drivers
   SET employment_type = 'CDI',
       updated_at = NOW()
 WHERE (worker_type IS NULL OR worker_type = 'salarie')
   AND (employment_type IS NULL
        OR employment_type NOT IN ('CDI', 'CDD', 'Interim', 'Apprentissage'));

-- 3. Valeur par défaut explicite pour les fiches sans statut.
UPDATE drivers
   SET worker_type = 'salarie',
       updated_at = NOW()
 WHERE worker_type IS NULL OR worker_type = '';

-- 4. Un indépendant n'acquiert pas de congés payés : on neutralise les soldes hérités.
UPDATE drivers
   SET paid_leave_balance = 0,
       updated_at = NOW()
 WHERE worker_type = 'independant'
   AND COALESCE(paid_leave_balance, 0) <> 0;

-- 5. Index du compteur de tentatives de connexion (lib/login-throttle.ts).
CREATE INDEX IF NOT EXISTS idx_session_logs_user_action_date
    ON session_logs (user_id, action, created_at DESC);

COMMIT;

-- Contrôle après exécution : doit renvoyer 0 ligne.
--   SELECT COUNT(*) FROM drivers
--    WHERE (worker_type = 'independant' AND employment_type IN ('CDI','CDD','Interim','Apprentissage'))
--       OR (worker_type = 'salarie' AND employment_type IN ('Sous-traitance','Prestation ponctuelle'));

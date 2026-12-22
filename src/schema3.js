// جداول Sakrtir AI OS (إضافات فقط — ما نغير ولا نحذف أي جدول قديم)
module.exports = `
CREATE TABLE IF NOT EXISTS brands (
  id serial PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL DEFAULT '{}', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS st_projects (
  id serial PRIMARY KEY, kind text NOT NULL DEFAULT 'video', title text NOT NULL, brand_id int REFERENCES brands(id) ON DELETE SET NULL, status text DEFAULT 'new',
  brief text, data jsonb NOT NULL DEFAULT '{}', source text DEFAULT 'dashboard', archived boolean DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS st_assets (
  id serial PRIMARY KEY, project_id int REFERENCES st_projects(id) ON DELETE CASCADE, brand_id int REFERENCES brands(id) ON DELETE CASCADE, kind text NOT NULL, name text NOT NULL,
  path text NOT NULL, mime text, size bigint DEFAULT 0, duration numeric DEFAULT 0, info jsonb DEFAULT '{}', analysis jsonb, status text DEFAULT 'new', error text, sha text, created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS st_assets_project ON st_assets(project_id);
CREATE TABLE IF NOT EXISTS st_versions (
  id serial PRIMARY KEY, project_id int NOT NULL REFERENCES st_projects(id) ON DELETE CASCADE, n int NOT NULL, plan jsonb NOT NULL, note text, author text DEFAULT 'agent', created_at timestamptz DEFAULT now(), UNIQUE (project_id, n));
ALTER TABLE st_versions ADD COLUMN IF NOT EXISTS parent int;
CREATE TABLE IF NOT EXISTS st_outputs (
  id serial PRIMARY KEY, project_id int NOT NULL REFERENCES st_projects(id) ON DELETE CASCADE, version_id int REFERENCES st_versions(id) ON DELETE SET NULL, job_id int, name text NOT NULL,
  kind text DEFAULT 'video', path text NOT NULL, mime text, size bigint DEFAULT 0, w int, h int, duration numeric, meta jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS st_outputs_project ON st_outputs(project_id);
CREATE TABLE IF NOT EXISTS jobs (
  id serial PRIMARY KEY, kind text NOT NULL, title text NOT NULL, project_id int, payload jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'queued', progress int DEFAULT 0, stage text,
  result jsonb, error text, attempts int DEFAULT 0, recovered int DEFAULT 0, priority int DEFAULT 0, channel text, dedupe text, heartbeat_at timestamptz, created_at timestamptz DEFAULT now(), started_at timestamptz, finished_at timestamptz);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS claim text;
CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status, id);
CREATE TABLE IF NOT EXISTS ideas (
  id serial PRIMARY KEY, title text NOT NULL, category text, data jsonb NOT NULL DEFAULT '{}', scores jsonb NOT NULL DEFAULT '{}', score numeric DEFAULT 0, confidence int, status text DEFAULT 'new',
  source text DEFAULT 'engine', project_id int, notes jsonb NOT NULL DEFAULT '[]', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS evo_items (
  id serial PRIMARY KEY, key text UNIQUE NOT NULL, kind text NOT NULL, title text NOT NULL, source text, url text, installed text, latest text, status text DEFAULT 'discovered', level int DEFAULT 2,
  data jsonb NOT NULL DEFAULT '{}', reason text, history jsonb NOT NULL DEFAULT '[]', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS self_tests (
  id serial PRIMARY KEY, build text, ok int DEFAULT 0, failed int DEFAULT 0, results jsonb NOT NULL DEFAULT '[]', ms int, at timestamptz DEFAULT now());
-- ===== 3.1 =====
CREATE TABLE IF NOT EXISTS ai_providers (
  key text PRIMARY KEY, name text NOT NULL, base_url text NOT NULL, secret text, model text, image_model text, price_in numeric DEFAULT 0, price_out numeric DEFAULT 0, price_image numeric DEFAULT 0,
  enabled boolean DEFAULT false, allow_personal boolean DEFAULT false, last_ok timestamptz, last_error text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS project_id int;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS provider text DEFAULT 'claude';
CREATE TABLE IF NOT EXISTS automations (
  id serial PRIMARY KEY, name text NOT NULL, description text, enabled boolean DEFAULT false, graph jsonb NOT NULL, version int DEFAULT 1, hook text UNIQUE, next_at timestamptz,
  last_run timestamptz, last_status text, off_reason text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS automation_versions (
  id serial PRIMARY KEY, automation_id int NOT NULL REFERENCES automations(id) ON DELETE CASCADE, n int NOT NULL, name text, graph jsonb NOT NULL, note text, created_at timestamptz DEFAULT now(), UNIQUE (automation_id, n));
CREATE TABLE IF NOT EXISTS automation_runs (
  id serial PRIMARY KEY, automation_id int NOT NULL REFERENCES automations(id) ON DELETE CASCADE, version int, graph jsonb NOT NULL, test boolean DEFAULT false, status text DEFAULT 'queued', trigger jsonb DEFAULT '{}',
  state jsonb NOT NULL DEFAULT '{}', wake_at timestamptz, error text, dedupe text UNIQUE, heartbeat_at timestamptz, created_at timestamptz DEFAULT now(), finished_at timestamptz);
CREATE INDEX IF NOT EXISTS automation_runs_st ON automation_runs(status, id);
CREATE TABLE IF NOT EXISTS skills (
  id serial PRIMARY KEY, key text UNIQUE NOT NULL, name text NOT NULL, icon text DEFAULT 'sparkles', category text, description text, instructions text NOT NULL, inputs jsonb DEFAULT '[]', perms jsonb DEFAULT '[]',
  version int DEFAULT 1, enabled boolean DEFAULT true, source text DEFAULT 'custom', uses int DEFAULT 0, last_used timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS skill_versions (
  id serial PRIMARY KEY, skill_id int NOT NULL REFERENCES skills(id) ON DELETE CASCADE, n int NOT NULL, data jsonb NOT NULL, created_at timestamptz DEFAULT now(), UNIQUE (skill_id, n));
CREATE TABLE IF NOT EXISTS insights (
  id serial PRIMARY KEY, key text UNIQUE NOT NULL, kind text NOT NULL, title text NOT NULL, body text, action jsonb DEFAULT '{}', weight int DEFAULT 1, status text DEFAULT 'new', created_at timestamptz DEFAULT now(), decided_at timestamptz);
CREATE TABLE IF NOT EXISTS taste (
  kind text NOT NULL, value text NOT NULL, score numeric DEFAULT 0, n int DEFAULT 0, updated_at timestamptz DEFAULT now(), PRIMARY KEY (kind, value));
CREATE TABLE IF NOT EXISTS career_apps (
  id serial PRIMARY KEY, company text NOT NULL, role text NOT NULL, url text, posting text, status text DEFAULT 'saved', next_step text, next_at timestamptz, fit jsonb, docs jsonb DEFAULT '[]', notes text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS meetings (
  id serial PRIMARY KEY, title text NOT NULL, at timestamptz DEFAULT now(), path text, transcript jsonb, data jsonb, status text DEFAULT 'new', error text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS decisions (
  id serial PRIMARY KEY, question text NOT NULL, context text, data jsonb NOT NULL DEFAULT '{}', status text DEFAULT 'open', chosen text, review_at timestamptz, outcome text, reminded boolean DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
-- ===== 3.2 مجلسي الخاص =====
CREATE TABLE IF NOT EXISTS board_rooms (
  id serial PRIMARY KEY, title text NOT NULL, mode text NOT NULL DEFAULT 'open', topic text, status text NOT NULL DEFAULT 'live', people jsonb NOT NULL DEFAULT '[]', cfg jsonb NOT NULL DEFAULT '{}', state jsonb NOT NULL DEFAULT '{}',
  minutes jsonb, parent_id int, plan_id int, created_at timestamptz DEFAULT now(), beat_at timestamptz DEFAULT now(), ended_at timestamptz);
CREATE TABLE IF NOT EXISTS board_msgs (
  id serial PRIMARY KEY, room_id int NOT NULL REFERENCES board_rooms(id) ON DELETE CASCADE, who text NOT NULL, kind text NOT NULL DEFAULT 'say', text text, meta jsonb NOT NULL DEFAULT '{}', at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS board_msgs_room ON board_msgs(room_id, id);
CREATE TABLE IF NOT EXISTS ventures (
  id serial PRIMARY KEY, room_id int REFERENCES board_rooms(id) ON DELETE SET NULL, title text NOT NULL, goal text, data jsonb NOT NULL DEFAULT '{}', status text DEFAULT 'active', review_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS board_works (
  id serial PRIMARY KEY, room_id int REFERENCES board_rooms(id) ON DELETE CASCADE, venture_id int REFERENCES ventures(id) ON DELETE CASCADE, task_id int, who text NOT NULL, title text NOT NULL, detail text, status text NOT NULL DEFAULT 'queued', step text, result text, error text,
  shown boolean DEFAULT false, created_at timestamptz DEFAULT now(), started_at timestamptz, finished_at timestamptz);
ALTER TABLE board_works ADD COLUMN IF NOT EXISTS pilot jsonb;
CREATE TABLE IF NOT EXISTS board_links (
  id serial PRIMARY KEY, room_id int REFERENCES board_rooms(id) ON DELETE CASCADE, work_id int REFERENCES board_works(id) ON DELETE CASCADE, kind text NOT NULL, ref text NOT NULL, label text, at timestamptz DEFAULT now(), UNIQUE (kind, ref, work_id));
CREATE TABLE IF NOT EXISTS board_decisions (
  id serial PRIMARY KEY, room_id int REFERENCES board_rooms(id) ON DELETE CASCADE, text text NOT NULL, reason text, objections text, status text DEFAULT 'proposed', venture_id int, created_at timestamptz DEFAULT now(), decided_at timestamptz);
CREATE TABLE IF NOT EXISTS board_plans (
  id serial PRIMARY KEY, title text NOT NULL, topic text NOT NULL, mode text DEFAULT 'auto', people jsonb DEFAULT '[]', cfg jsonb DEFAULT '{}', at timestamptz NOT NULL, repeat text DEFAULT 'none', active boolean DEFAULT true, last_room int, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS board_personas (key text PRIMARY KEY, data jsonb NOT NULL DEFAULT '{}', updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS board_staff (key text PRIMARY KEY, dept text NOT NULL, data jsonb NOT NULL DEFAULT '{}', active boolean DEFAULT true, created_at timestamptz DEFAULT now());
ALTER TABLE board_works ADD COLUMN IF NOT EXISTS staff text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS venture_id int;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS parent_id int;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS agent text;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS room_id int;
CREATE INDEX IF NOT EXISTS ai_usage_room ON ai_usage(room_id) WHERE room_id IS NOT NULL;
ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS voice_model text;
ALTER TABLE ai_providers ADD COLUMN IF NOT EXISTS price_voice numeric DEFAULT 0;
CREATE TABLE IF NOT EXISTS diag (
  id serial PRIMARY KEY, key text UNIQUE NOT NULL, area text NOT NULL, code text NOT NULL, title text NOT NULL, detail text, level text DEFAULT 'error', status text DEFAULT 'open', fix text, count int DEFAULT 1, meta jsonb DEFAULT '{}', first_at timestamptz DEFAULT now(), last_at timestamptz DEFAULT now(), fixed_at timestamptz);
CREATE INDEX IF NOT EXISTS diag_last ON diag(last_at);
-- ===== 3.6 الوارد الموحد ومكتبة الوسائط والمحادثات =====
CREATE TABLE IF NOT EXISTS media (
  id serial PRIMARY KEY, uid text UNIQUE NOT NULL, kind text NOT NULL, name text NOT NULL, mime text, size bigint DEFAULT 0, sha text, path text, url text, w int, h int, duration numeric, fps numeric, info jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'uploaded', stage text, pct int DEFAULT 0, error text, source text NOT NULL DEFAULT 'upload', descr text, tags jsonb NOT NULL DEFAULT '[]', text text, cat text, analysis jsonb, thumb text, mid text, proxy text,
  ref_kind text, ref_id text, project_id int, room_id int, work_id int, manager text, parent_id int, ver int DEFAULT 1,
  fav boolean DEFAULT false, approved boolean DEFAULT false, final boolean DEFAULT false, archived boolean DEFAULT false, trashed_at timestamptz, meta jsonb NOT NULL DEFAULT '{}', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE (ref_kind, ref_id));
ALTER TABLE media ADD COLUMN IF NOT EXISTS seen_at timestamptz;
CREATE INDEX IF NOT EXISTS media_sha ON media(sha); CREATE INDEX IF NOT EXISTS media_at ON media(created_at); CREATE INDEX IF NOT EXISTS media_project ON media(project_id);
CREATE TABLE IF NOT EXISTS media_sets (id text PRIMARY KEY, title text, source text, conv text, room_id int, project_id int, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS media_set_items (set_id text NOT NULL REFERENCES media_sets(id) ON DELETE CASCADE, media_id int NOT NULL REFERENCES media(id) ON DELETE CASCADE, ord int DEFAULT 0, note text, PRIMARY KEY (set_id, media_id));
CREATE TABLE IF NOT EXISTS incidents (id serial PRIMARY KEY, key text NOT NULL, area text NOT NULL, title text NOT NULL, cause text, detail text, sev int DEFAULT 2, status text NOT NULL DEFAULT 'open',
  tries jsonb NOT NULL DEFAULT '[]', count int DEFAULT 1, meta jsonb NOT NULL DEFAULT '{}', first_at timestamptz DEFAULT now(), last_at timestamptz DEFAULT now(), fixed_at timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS incidents_live ON incidents(key) WHERE status NOT IN ('fixed','ignored');
CREATE INDEX IF NOT EXISTS incidents_last ON incidents(last_at DESC);
CREATE TABLE IF NOT EXISTS push_subs (id serial PRIMARY KEY, endpoint text UNIQUE NOT NULL, p256dh text NOT NULL, auth text NOT NULL, label text, fails int DEFAULT 0, last_ok timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS media_ideas (id serial PRIMARY KEY, set_id text, media jsonb NOT NULL DEFAULT '[]', ideas jsonb NOT NULL DEFAULT '[]', best int DEFAULT 1, comment text, needs text, conv text, room_id int, round int DEFAULT 1, done jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS media_ideas_set ON media_ideas(set_id);
CREATE TABLE IF NOT EXISTS uploads (
  id text PRIMARY KEY, name text NOT NULL, mime text, size bigint NOT NULL, chunk int NOT NULL, have jsonb NOT NULL DEFAULT '[]', fp text, path text NOT NULL, set_id text, ord int DEFAULT 0, note text, source text, status text DEFAULT 'open', media_id int, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS uploads_fp ON uploads(fp);
ALTER TABLE st_assets ADD COLUMN IF NOT EXISTS media_id int;
ALTER TABLE st_assets ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE owner_chat ADD COLUMN IF NOT EXISTS uid text;
ALTER TABLE owner_chat ADD COLUMN IF NOT EXISTS conv text DEFAULT 'main';
ALTER TABLE owner_chat ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE owner_chat ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE owner_chat ADD COLUMN IF NOT EXISTS meta jsonb DEFAULT '{}';
ALTER TABLE owner_chat ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();
CREATE UNIQUE INDEX IF NOT EXISTS owner_chat_uid ON owner_chat(uid) WHERE uid IS NOT NULL;
CREATE INDEX IF NOT EXISTS owner_chat_conv ON owner_chat(conv, id);
ALTER TABLE board_works ADD COLUMN IF NOT EXISTS run_id int;
ALTER TABLE board_works ADD COLUMN IF NOT EXISTS media jsonb DEFAULT '[]';
ALTER TABLE board_works ADD COLUMN IF NOT EXISTS conv text;
ALTER TABLE board_works ADD COLUMN IF NOT EXISTS msg_uid text;
ALTER TABLE board_works ADD COLUMN IF NOT EXISTS priority int DEFAULT 0;
`;

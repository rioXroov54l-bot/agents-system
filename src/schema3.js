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
CREATE TABLE IF NOT EXISTS st_outputs (
  id serial PRIMARY KEY, project_id int NOT NULL REFERENCES st_projects(id) ON DELETE CASCADE, version_id int REFERENCES st_versions(id) ON DELETE SET NULL, job_id int, name text NOT NULL,
  kind text DEFAULT 'video', path text NOT NULL, mime text, size bigint DEFAULT 0, w int, h int, duration numeric, meta jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS st_outputs_project ON st_outputs(project_id);
CREATE TABLE IF NOT EXISTS jobs (
  id serial PRIMARY KEY, kind text NOT NULL, title text NOT NULL, project_id int, payload jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'queued', progress int DEFAULT 0, stage text,
  result jsonb, error text, attempts int DEFAULT 0, recovered int DEFAULT 0, priority int DEFAULT 0, channel text, dedupe text, heartbeat_at timestamptz, created_at timestamptz DEFAULT now(), started_at timestamptz, finished_at timestamptz);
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
`;

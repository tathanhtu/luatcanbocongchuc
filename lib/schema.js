// Tạo bảng (nếu chưa có) và nạp dữ liệu ban đầu. Chạy một lần cho mỗi phiên bản máy chủ.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { q, one } from './db.js';

const S = 'laixe';

const DDL = [
  `create schema if not exists ${S}`,
  `create table if not exists ${S}.qbank (id int primary key, ch int not null, q text not null, a jsonb not null, c int not null, liet boolean not null default false, img jsonb not null default '[]')`,
  `create table if not exists ${S}.users (
     id serial primary key,
     email text not null unique,
     name text not null,
     pass_hash text not null,
     role text not null default 'student' check (role in ('student','teacher','admin')),
     premium_until timestamptz,
     class_id int,
     code_quota int not null default 0,
     locked boolean not null default false,
     created_at timestamptz not null default now(),
     last_seen timestamptz)`,
  `alter table ${S}.users add column if not exists guest boolean not null default false`,
  `create table if not exists ${S}.sessions (
     token_hash text primary key,
     user_id int not null references ${S}.users(id) on delete cascade,
     expires_at timestamptz not null,
     created_at timestamptz not null default now())`,
  `create index if not exists sessions_user on ${S}.sessions(user_id)`,
  `create table if not exists ${S}.user_state (
     user_id int primary key references ${S}.users(id) on delete cascade,
     state jsonb not null,
     xp int not null default 0,
     updated_at timestamptz not null default now())`,
  `create table if not exists ${S}.exams (
     id text primary key,
     user_id int not null references ${S}.users(id) on delete cascade,
     qids jsonb not null,
     started_at timestamptz not null default now(),
     deadline timestamptz not null,
     submitted_at timestamptz,
     answers jsonb,
     score int,
     pass boolean,
     liet_ok boolean)`,
  `create index if not exists exams_user on ${S}.exams(user_id, started_at desc)`,
  `create table if not exists ${S}.classes (
     id serial primary key,
     name text not null,
     teacher_id int not null references ${S}.users(id) on delete cascade,
     join_code text not null unique,
     created_at timestamptz not null default now())`,
  `create table if not exists ${S}.codes (
     code text primary key,
     days int not null check (days between 1 and 3650),
     note text,
     created_by int references ${S}.users(id) on delete set null,
     created_at timestamptz not null default now(),
     used_by int references ${S}.users(id) on delete set null,
     used_at timestamptz)`,
  `create table if not exists ${S}.settings (k text primary key, v text not null)`,
  `create table if not exists ${S}.ai_explain (
     qid int primary key,
     text text not null,
     status text not null default 'ai' check (status in ('ai','approved')),
     model text,
     updated_by int references ${S}.users(id) on delete set null,
     updated_at timestamptz not null default now())`,
  `create table if not exists ${S}.ai_usage (user_id int not null, day date not null, n int not null default 0, primary key (user_id, day))`,
  `create table if not exists ${S}.login_fail (k text not null, at timestamptz not null default now())`,
  `create index if not exists login_fail_k on ${S}.login_fail(k, at)`,
  `create table if not exists ${S}.audit (
     id serial primary key,
     user_id int,
     action text not null,
     detail jsonb,
     at timestamptz not null default now())`
];

export const DEFAULT_SETTINGS = {
  brand_name: 'HọcLái600',
  price_text: 'Trọn bộ chỉ 99.000đ',
  contact_text: '',
  free_exams_per_day: '2',
  ai_daily_limit: '30',
  ai_model: 'google/gemini-3-flash'
};

let ready = null;

export function ensureSchema() {
  if (!ready) ready = init().catch((e) => { ready = null; throw e; });
  return ready;
}

async function init() {
  for (const s of DDL) await q(s);
  // Câu hỏi gốc: chỉ nạp khi bảng còn trống
  const c = await one(`select count(*)::int as n from ${S}.qbank`);
  if (!c.n) {
    const file = join(process.cwd(), 'data', 'questions.json');
    const rows = JSON.parse(readFileSync(file, 'utf8'));
    await q(`insert into ${S}.qbank (id, ch, q, a, c, liet, img)
      select id, ch, q, a, c, liet, img from json_populate_recordset(null::${S}.qbank, $1::json)
      on conflict (id) do nothing`, [JSON.stringify(rows)]);
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await q(`insert into ${S}.settings (k, v) values ($1, $2) on conflict (k) do nothing`, [k, v]);
  }
}

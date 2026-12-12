create table if not exists tenders (
  id text primary key,              -- source:ext_id
  source text not null,
  ext_id text not null,
  number text,
  title text,
  org text,
  kind text,
  method text,
  category text,
  region text,
  amount numeric,
  published_at timestamptz,
  deadline timestamptz,
  url text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create index if not exists tenders_deadline on tenders (deadline);

create table if not exists marks (
  tender_id text primary key references tenders(id) on delete cascade,
  status text not null default 'new',   -- new | watch | take | reject | submitted
  assignee text,
  note text,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists runs (
  id serial primary key,
  at timestamptz not null default now(),
  report jsonb
);

create table if not exists users (
  tg_id bigint primary key,
  name text not null,
  username text,
  photo_url text,
  role text not null default 'pending',   -- admin | member | pending
  created_at timestamptz not null default now(),
  last_login timestamptz
)
;
create table if not exists login_codes (
  code text primary key,
  tg_id bigint,
  created_at timestamptz not null default now()
)
;
alter table tenders add column if not exists details jsonb;
alter table tenders add column if not exists details_at timestamptz;
alter table tenders add column if not exists okgz text[];
create table if not exists comments (
  id serial primary key,
  tender_id text not null references tenders(id) on delete cascade,
  author text not null,
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists comments_tender on comments (tender_id)
;
create table if not exists catalog (
  key text primary key,               -- поставщик:код (или имя), стабилен между загрузками прайса
  supplier text not null,
  city text,
  lead_days int,
  category text,
  name text not null,
  code text,
  brand text,
  price numeric not null,
  currency text not null,             -- USD | KGS | KZT
  stock text,
  warranty text,
  updated_at timestamptz not null default now()
);
create index if not exists catalog_supplier on catalog (supplier);
create table if not exists price_files (
  supplier text primary key,
  file text,
  rows int,
  price_date text,
  uploaded_by text,
  uploaded_at timestamptz not null default now()
);
create table if not exists settings (
  k text primary key,
  v jsonb not null
);
create table if not exists picks (
  tender_id text not null references tenders(id) on delete cascade,
  lot int not null,
  item int not null,
  catalog_key text not null,          -- ключ позиции каталога или 'none' (нет у поставщиков)
  by_user text,
  at timestamptz not null default now(),
  primary key (tender_id, lot, item)
);
create table if not exists matches (
  tender_id text primary key references tenders(id) on delete cascade,
  cost numeric,                       -- себестоимость по закрытым лотам
  profit numeric,                     -- прибыль при наценке 12% по точным и выбранным совпадениям
  profit_est numeric,                 -- то же с учётом лучших возможных совпадений
  items_total int,
  items_exact int,
  items_possible int,
  flags jsonb,
  summary jsonb,
  computed_at timestamptz not null default now(),
  notified_at timestamptz
)
;
alter table matches add column if not exists profit_part numeric
;
create table if not exists user_prefs (
  tg_id bigint primary key,
  notify boolean not null default true,
  min_profit numeric                 -- свой порог прибыли для Telegram, пусто = общий
)
;
alter table tenders add column if not exists brief jsonb
;
update tenders t set brief = jsonb_build_object(
  'lots', coalesce(jsonb_array_length(t.details->'lots'), 0),
  'items', left((select string_agg(distinct coalesce(nullif(left(i->>'spec', 80), ''), split_part(i->>'okgz', ' : ', 2)), ' · ')
     from jsonb_array_elements(coalesce(t.details->'lots', '[]')) l, jsonb_array_elements(coalesce(l->'items', '[]')) i), 400),
  'lot_names', left((select string_agg(l->>'name', ' · ') from jsonb_array_elements(coalesce(t.details->'lots', '[]')) l), 300))
where t.details is not null and t.brief is null
;
create table if not exists favorites (
  tg_id bigint not null,
  tender_id text not null references tenders(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (tg_id, tender_id)
)
;
alter table users add column if not exists email text
;
alter table users add column if not exists google_sub text
;
alter table users add column if not exists pass_hash text
;
create unique index if not exists users_email on users (lower(email))
;
create unique index if not exists users_google on users (google_sub)
;
create sequence if not exists user_ids start 1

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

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
;
create table if not exists pcatalog (
  owner bigint not null,
  key text not null,
  supplier text not null,
  city text,
  lead_days int,
  category text,
  name text not null,
  code text,
  brand text,
  price numeric not null,
  currency text not null,
  stock text,
  warranty text,
  updated_at timestamptz not null default now(),
  primary key (owner, key)
)
;
create table if not exists pprice_files (
  owner bigint not null,
  supplier text not null,
  file text,
  rows int,
  price_date text,
  uploaded_by text,
  uploaded_at timestamptz not null default now(),
  primary key (owner, supplier)
)
;
create table if not exists pmatches (
  owner bigint not null,
  tender_id text not null references tenders(id) on delete cascade,
  cost numeric,
  profit numeric,
  profit_est numeric,
  profit_part numeric,
  items_total int,
  items_exact int,
  items_possible int,
  flags jsonb,
  summary jsonb,
  computed_at timestamptz not null default now(),
  notified_at timestamptz,
  primary key (owner, tender_id)
)
;
create index if not exists pmatches_tender on pmatches (tender_id)
;
create table if not exists ppicks (
  owner bigint not null,
  tender_id text not null references tenders(id) on delete cascade,
  lot int not null,
  item int not null,
  catalog_key text not null,
  by_user text,
  at timestamptz not null default now(),
  primary key (owner, tender_id, lot, item)
)
;
insert into pcatalog (owner, key, supplier, city, lead_days, category, name, code, brand, price, currency, stock, warranty, updated_at)
select u.tg_id, c.key, c.supplier, c.city, c.lead_days, c.category, c.name, c.code, c.brand, c.price, c.currency, c.stock, c.warranty, c.updated_at
from catalog c, (select tg_id from users where role = 'admin' and tg_id > 0 order by created_at limit 1) u
where not exists (select 1 from settings where k = 'migrated_owner')
on conflict do nothing
;
insert into pprice_files (owner, supplier, file, rows, price_date, uploaded_by, uploaded_at)
select u.tg_id, p.supplier, p.file, p.rows, p.price_date, p.uploaded_by, p.uploaded_at
from price_files p, (select tg_id from users where role = 'admin' and tg_id > 0 order by created_at limit 1) u
where not exists (select 1 from settings where k = 'migrated_owner')
on conflict do nothing
;
insert into pmatches (owner, tender_id, cost, profit, profit_est, profit_part, items_total, items_exact, items_possible, flags, summary, computed_at, notified_at)
select u.tg_id, m.tender_id, m.cost, m.profit, m.profit_est, m.profit_part, m.items_total, m.items_exact, m.items_possible, m.flags, m.summary, m.computed_at, m.notified_at
from matches m, (select tg_id from users where role = 'admin' and tg_id > 0 order by created_at limit 1) u
where not exists (select 1 from settings where k = 'migrated_owner')
on conflict do nothing
;
insert into ppicks (owner, tender_id, lot, item, catalog_key, by_user, at)
select u.tg_id, p.tender_id, p.lot, p.item, p.catalog_key, p.by_user, p.at
from picks p, (select tg_id from users where role = 'admin' and tg_id > 0 order by created_at limit 1) u
where not exists (select 1 from settings where k = 'migrated_owner')
on conflict do nothing
;
insert into settings (k, v)
select 'match:' || u.tg_id, s.v from settings s, (select tg_id from users where role = 'admin' and tg_id > 0 order by created_at limit 1) u
where s.k = 'match' and not exists (select 1 from settings where k = 'migrated_owner')
on conflict do nothing
;
insert into settings (k, v) select 'migrated_owner', 'true'::jsonb where exists (select 1 from users where role = 'admin' and tg_id > 0)
on conflict do nothing
;
create table if not exists results (
  source text not null,
  number text not null,               -- номер объявления на портале
  lot text not null,                  -- номер лота
  lot_name text,
  title text,
  org text,                           -- заказчик, если портал отдаёт его в списке договоров
  tender_ext text,                    -- id тендера на портале (goszakupki)
  winner text,
  limit_amt numeric,                  -- планируемая сумма лота
  bid numeric,                        -- цена победителя
  contract numeric,                   -- цена договора
  signed date,
  at timestamptz not null default now(),
  primary key (source, number, lot)
)
;
create index if not exists results_signed on results (signed)
;
create index if not exists results_org on results (org)
;
create index if not exists results_number on results (number)
;
create table if not exists tender_orgs (
  source text not null,
  number text not null,
  org text not null,
  primary key (source, number)
)
;
create table if not exists calc_state (
  owner bigint not null,
  tender_id text not null,
  k text not null,                    -- лот («2») или его закрытая часть («2:part»)
  data jsonb not null,                -- {bid, extra_fix, tax_pct}
  at timestamptz not null default now(),
  primary key (owner, tender_id, k)
)
;
create table if not exists shared_prices (
  supplier text primary key,          -- прайс этого поставщика общий для всей команды
  owner bigint not null               -- чей загруженный прайс считается общим
)
;
insert into shared_prices (supplier, owner)
select 'Альянс', u.tg_id from users u
where u.role = 'admin' and u.tg_id > 0 and exists (select 1 from pprice_files p where p.owner = u.tg_id and p.supplier = 'Альянс')
order by u.created_at limit 1
on conflict do nothing
;
alter table pcatalog add column if not exists url text
;
create table if not exists retail_sources (
  host text primary key,              -- сайт магазина, например ultra.kg
  name text not null,
  items int not null default 0,       -- товаров с ценой и в наличии на последнем сборе
  updated_at timestamptz not null default now()
)
;
create table if not exists seen (
  tg_id bigint not null,
  tender_id text not null references tenders(id) on delete cascade,
  at timestamptz not null default now(),   -- когда засчитан просмотр (прокрутка или время на странице тендера)
  primary key (tg_id, tender_id)
)

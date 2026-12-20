-- ============================================================
-- Jonax - Supabase setup
-- Run this in Supabase Dashboard > SQL Editor > New query
-- Safe to run more than once.
-- ============================================================

-- If an old/incompatible table exists and is empty, uncomment:
-- drop table if exists public.agendamentos;

-- 1) Table
create table if not exists public.agendamentos (
  id uuid primary key default gen_random_uuid(),
  service_id text not null,
  service_name text not null,
  price numeric not null default 0,
  duration_minutes int not null default 30,
  date date not null,
  time text not null,
  name text not null,
  phone text not null,
  notes text,
  created_at timestamptz not null default now()
);

-- Safety net if the table was created by an older version
alter table public.agendamentos add column if not exists service_id text;
alter table public.agendamentos add column if not exists service_name text;
alter table public.agendamentos add column if not exists price numeric default 0;
alter table public.agendamentos add column if not exists duration_minutes int default 30;
alter table public.agendamentos add column if not exists date date;
alter table public.agendamentos add column if not exists time text;
alter table public.agendamentos add column if not exists name text;
alter table public.agendamentos add column if not exists phone text;
alter table public.agendamentos add column if not exists notes text;
alter table public.agendamentos add column if not exists created_at timestamptz default now();

create index if not exists agendamentos_date_idx on public.agendamentos (date);

-- 2) Table privileges (RLS still restricts which rows are reachable)
grant insert on public.agendamentos to anon;
grant select, insert, update, delete on public.agendamentos to authenticated;

-- Row Level Security
alter table public.agendamentos enable row level security;

drop policy if exists "anon_insert" on public.agendamentos;
create policy "anon_insert" on public.agendamentos
  for insert to anon with check (true);

drop policy if exists "admin_all" on public.agendamentos;
create policy "admin_all" on public.agendamentos
  for all to authenticated using (true) with check (true);

-- 3) RPC: occupied slots (no personal data exposed)
create or replace function public.horarios_ocupados()
returns table ("date" date, "time" text, duration_minutes int)
language sql
security definer
set search_path = public
stable
as $$
  select a.date, a.time, a.duration_minutes from public.agendamentos a;
$$;
grant execute on function public.horarios_ocupados() to anon;

-- 4) RPC: my appointments by phone
create or replace function public.meus_agendamentos(telefone text)
returns setof public.agendamentos
language sql
security definer
set search_path = public
stable
as $$
  select *
  from public.agendamentos
  where regexp_replace(phone, '\D', '', 'g') = regexp_replace(telefone, '\D', '', 'g')
  order by date, time;
$$;
grant execute on function public.meus_agendamentos(text) to anon;

-- 5) RPC: cancel (requires id + matching phone)
create or replace function public.cancelar_agendamento(p_id uuid, telefone text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  removed int;
begin
  delete from public.agendamentos
  where id = p_id
    and regexp_replace(phone, '\D', '', 'g') = regexp_replace(telefone, '\D', '', 'g');
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;
grant execute on function public.cancelar_agendamento(uuid, text) to anon;

-- 6) Refresh the API schema cache so the new functions show up immediately
notify pgrst, 'reload schema';

-- ============================================================
-- 7) Cartão Fidelidade (também está em fidelidade-setup.sql;
--    rode um dos dois — é idempotente)
-- ============================================================
create table if not exists public.fidelidade_carimbos (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  name text not null,
  visit_date date not null,
  kind text not null default 'pago' check (kind in ('pago', 'gratis')),
  created_at timestamptz not null default now()
);
alter table public.fidelidade_carimbos add column if not exists phone text;
alter table public.fidelidade_carimbos add column if not exists name text;
alter table public.fidelidade_carimbos add column if not exists visit_date date;
alter table public.fidelidade_carimbos add column if not exists kind text not null default 'pago';
alter table public.fidelidade_carimbos add column if not exists created_at timestamptz default now();
create index if not exists fidelidade_phone_idx on public.fidelidade_carimbos (phone);
create index if not exists fidelidade_visit_date_idx on public.fidelidade_carimbos (visit_date);
grant select, insert, update, delete on public.fidelidade_carimbos to authenticated;
alter table public.fidelidade_carimbos enable row level security;
drop policy if exists "admin_all_fidelidade" on public.fidelidade_carimbos;
create policy "admin_all_fidelidade" on public.fidelidade_carimbos
  for all to authenticated using (true) with check (true);
create or replace function public.minhas_visitas(telefone text)
returns setof public.fidelidade_carimbos
language sql security definer set search_path = public stable
as $$
  select * from public.fidelidade_carimbos
  where regexp_replace(phone, '\D', '', 'g') = regexp_replace(telefone, '\D', '', 'g')
  order by visit_date, created_at;
$$;
grant execute on function public.minhas_visitas(text) to anon;
notify pgrst, 'reload schema';

-- ============================================================
-- Jonax - Cartão Fidelidade (5º corte grátis)
-- Run this in Supabase Dashboard > SQL Editor > New query
-- Safe to run more than once.
--
-- COMO FUNCIONA
-- - Só o barbeiro (Admin, logado) carimba: INSERT em fidelidade_carimbos.
-- - O cliente vê seus carimbos pelo RPC minhas_visitas(telefone),
--   mesmo modelo de privacidade de meus_agendamentos em supabase-setup.sql.
-- - kind = 'pago'   -> corte pago, conta 1 carimbo no ciclo.
-- - kind = 'gratis' -> o corte grátis do prêmio; zera o ciclo.
--   Regra exibida no site: 4 cortes pagos liberam o 5º grátis
--   (PAID_BEFORE_FREE = 4 em fidelidade.js; para 5 pagos + 1 grátis,
--    troque para 5 lá e rode o mesmo SQL — a tabela não muda).
-- ============================================================

create table if not exists public.fidelidade_carimbos (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  name text not null,
  visit_date date not null,
  kind text not null default 'pago' check (kind in ('pago', 'gratis')),
  created_at timestamptz not null default now()
);

-- Safety net if an older version created the table differently
alter table public.fidelidade_carimbos add column if not exists phone text;
alter table public.fidelidade_carimbos add column if not exists name text;
alter table public.fidelidade_carimbos add column if not exists visit_date date;
alter table public.fidelidade_carimbos add column if not exists kind text not null default 'pago';
alter table public.fidelidade_carimbos add column if not exists created_at timestamptz default now();

create index if not exists fidelidade_phone_idx on public.fidelidade_carimbos (phone);
create index if not exists fidelidade_visit_date_idx on public.fidelidade_carimbos (visit_date);

-- 1) Privileges (RLS still restricts which rows are reachable)
grant select, insert, update, delete on public.fidelidade_carimbos to authenticated;
-- anon NÃO recebe grant direto na tabela: só enxerga pelo RPC abaixo,
-- filtrado pelo telefone (igual ao padrão de meus_agendamentos).

alter table public.fidelidade_carimbos enable row level security;

drop policy if exists "admin_all_fidelidade" on public.fidelidade_carimbos;
create policy "admin_all_fidelidade" on public.fidelidade_carimbos
  for all to authenticated using (true) with check (true);

-- 2) RPC: carimbos do cliente pelo telefone (usado pela página do cliente)
create or replace function public.minhas_visitas(telefone text)
returns setof public.fidelidade_carimbos
language sql
security definer
set search_path = public
stable
as $$
  select *
  from public.fidelidade_carimbos
  where regexp_replace(phone, '\D', '', 'g') = regexp_replace(telefone, '\D', '', 'g')
  order by visit_date, created_at;
$$;
grant execute on function public.minhas_visitas(text) to anon;

-- 3) RPC opcional para o Admin carimbar (exige login; a tabela também
-- aceita INSERT direto do authenticated pela policy acima — o site
-- usa o INSERT direto e cai para backup local se a tabela não existir)
create or replace function public.registrar_carimbo(p_phone text, p_name text, p_visit_date date, p_kind text default 'pago')
returns public.fidelidade_carimbos
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.fidelidade_carimbos;
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'apenas o barbeiro logado pode carimbar';
  end if;

  insert into public.fidelidade_carimbos (phone, name, visit_date, kind)
  values (
    regexp_replace(p_phone, '\D', '', 'g'),
    p_name,
    p_visit_date,
    case when p_kind = 'gratis' then 'gratis' else 'pago' end
  )
  returning * into v_row;

  return v_row;
end;
$$;
grant execute on function public.registrar_carimbo(text, text, date, text) to authenticated;

-- 4) Refresh the API schema cache
notify pgrst, 'reload schema';

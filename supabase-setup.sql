-- Zwischenzeit sync: run this in Supabase → SQL Editor → New query → Run.
-- Safe to run again: it keeps the data and only updates the functions.
-- The table is locked: nobody can read or write it directly.
-- The app only talks to it through the two functions below, and only with the pair code.

create table if not exists public.pairs (
  code text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.pairs enable row level security;
-- no policies on purpose: direct access is blocked for everyone

create or replace function public.get_settings(p_code text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object('data', data, 'updated_at', updated_at)
  from public.pairs
  where code = p_code;
$$;

create or replace function public.set_settings(p_code text, p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  t timestamptz := now();
  merged jsonb;
begin
  if length(p_code) < 12 then
    raise exception 'pair code must be at least 12 characters';
  end if;
  if pg_column_size(p_data) > 20000 then
    raise exception 'settings too large';
  end if;
  -- merge: keys sent now replace the stored ones, everything else is kept
  insert into public.pairs as p (code, data, updated_at)
  values (p_code, p_data, t)
  on conflict (code) do update set data = p.data || excluded.data, updated_at = t
  returning p.data into merged;
  return jsonb_build_object('data', merged, 'updated_at', t);
end;
$$;

revoke all on function public.get_settings(text) from public;
revoke all on function public.set_settings(text, jsonb) from public;
grant execute on function public.get_settings(text) to anon;
grant execute on function public.set_settings(text, jsonb) to anon;

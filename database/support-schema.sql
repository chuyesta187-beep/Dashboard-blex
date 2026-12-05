-- BLEX IA · Web Soporte
-- Ejecuta este SQL en Supabase > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique,
  user_id text not null,
  discord_username text not null,
  name text not null,
  email text not null,
  type text not null,
  subject text not null,
  service text not null,
  priority text not null default 'Normal',
  started_at text not null default '',
  attempted text not null default '',
  steps text not null default '',
  description text not null,
  error_message text not null default '',
  environment text not null default '',
  status text not null default 'Pendiente',
  created_at timestamptz not null default now()
);

create index if not exists support_tickets_created_at_idx
  on public.support_tickets (created_at desc);

alter table public.support_tickets enable row level security;
-- No se crean políticas públicas. Solo la API de Vercel usa la service role key.

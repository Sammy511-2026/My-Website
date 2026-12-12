create table if not exists public.portfolio_comments (
  id uuid primary key default gen_random_uuid(),
  target_key text not null check (char_length(btrim(target_key)) between 1 and 150),
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists portfolio_comments_target_created_idx
  on public.portfolio_comments (target_key, created_at desc);

alter table public.portfolio_comments enable row level security;

drop policy if exists "Public can read portfolio comments" on public.portfolio_comments;
create policy "Public can read portfolio comments"
  on public.portfolio_comments for select
  to anon, authenticated
  using (true);

drop policy if exists "Authenticated users can add portfolio comments" on public.portfolio_comments;
create policy "Authenticated users can add portfolio comments"
  on public.portfolio_comments for insert
  to authenticated
  with check (auth.uid() = user_id);

grant select on table public.portfolio_comments to anon, authenticated;
grant insert on table public.portfolio_comments to authenticated;

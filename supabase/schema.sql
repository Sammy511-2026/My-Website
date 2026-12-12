create table if not exists public.portfolio_comments (
  id uuid primary key default gen_random_uuid(),
  target_key text not null check (char_length(btrim(target_key)) between 1 and 150),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  email_address text,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

alter table public.portfolio_comments
  add column if not exists email_address text;

drop policy if exists "Authenticated users can add portfolio comments" on public.portfolio_comments;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'portfolio_comments'
      and column_name = 'user_id'
  ) then
    execute $migration$
      update public.portfolio_comments as comments
      set email_address = users.email
      from auth.users as users
      where comments.user_id = users.id
        and comments.email_address is null
        and users.email is not null
    $migration$;
  end if;
end
$$;

alter table public.portfolio_comments
  drop column if exists user_id;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.portfolio_comments'::regclass
      and conname = 'portfolio_comments_email_address_check'
  ) then
    alter table public.portfolio_comments
      add constraint portfolio_comments_email_address_check
      check (
        email_address is null
        or (
          char_length(btrim(email_address)) between 3 and 254
          and email_address ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        )
      );
  end if;

  if not exists (
    select 1
    from public.portfolio_comments
    where email_address is null
  ) then
    alter table public.portfolio_comments
      alter column email_address set not null;
  end if;
end
$$;

create index if not exists portfolio_comments_target_created_idx
  on public.portfolio_comments (target_key, created_at desc);

alter table public.portfolio_comments enable row level security;

drop policy if exists "Public can read portfolio comments" on public.portfolio_comments;
create policy "Public can read portfolio comments"
  on public.portfolio_comments for select
  to anon, authenticated
  using (true);

drop policy if exists "Public can add portfolio comments" on public.portfolio_comments;
create policy "Public can add portfolio comments"
  on public.portfolio_comments for insert
  to anon, authenticated
  with check (
    email_address is not null
    and char_length(btrim(email_address)) between 3 and 254
    and email_address ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  );

revoke all on table public.portfolio_comments from public, anon, authenticated;
grant select (id, target_key, display_name, body, created_at)
  on table public.portfolio_comments to anon, authenticated;
grant insert (target_key, display_name, email_address, body)
  on table public.portfolio_comments to anon, authenticated;

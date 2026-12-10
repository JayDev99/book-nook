-- Book Nook: run this once in Supabase > SQL Editor > New query > Run.
-- One row per account holds that person's books, pages, reviews and streak.

create table if not exists public.book_nook_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.book_nook_state enable row level security;

drop policy if exists "read own" on public.book_nook_state;
drop policy if exists "insert own" on public.book_nook_state;
drop policy if exists "update own" on public.book_nook_state;
drop policy if exists "delete own" on public.book_nook_state;

create policy "read own"   on public.book_nook_state for select using (auth.uid() = user_id);
create policy "insert own" on public.book_nook_state for insert with check (auth.uid() = user_id);
create policy "update own" on public.book_nook_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete own" on public.book_nook_state for delete using (auth.uid() = user_id);

-- Let signed-in users reach the table through the API (rules above still limit them to their own row).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.book_nook_state to authenticated;
revoke all on public.book_nook_state from anon;

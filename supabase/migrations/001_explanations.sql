-- Immutable validated programs, private history settings, and explicit share snapshots.
create table public.ea_explanations (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  state jsonb not null default '{}' check (jsonb_typeof(state) = 'object'),
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.ea_explanations (owner_id, created_at desc, id);
create table public.ea_shares (
  id uuid primary key default gen_random_uuid(),
  explanation_id uuid not null references public.ea_explanations(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  state jsonb not null default '{}' check (jsonb_typeof(state) = 'object'),
  created_at timestamptz not null default now()
);
create index on public.ea_shares (explanation_id);
create table public.ea_likes (
  explanation_id uuid not null references public.ea_explanations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (explanation_id, user_id)
);
-- Approval is separate from popularity. Only an administrator can curate a scene.
create table public.ea_curated (
  explanation_id uuid primary key references public.ea_explanations(id) on delete cascade,
  share_id uuid not null references public.ea_shares(id) on delete cascade,
  question_key text not null,
  registry text not null,
  reviewed_at timestamptz not null default now(),
  unique (question_key, registry)
);
alter table public.ea_explanations enable row level security;
alter table public.ea_shares enable row level security;
alter table public.ea_likes enable row level security;
alter table public.ea_curated enable row level security;
revoke all on public.ea_explanations, public.ea_shares, public.ea_likes, public.ea_curated from anon, authenticated;
grant select, insert, delete on public.ea_explanations to authenticated;
grant update (state) on public.ea_explanations to authenticated;
grant select, insert, delete on public.ea_shares to authenticated;
create policy own_explanations on public.ea_explanations for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy own_shares on public.ea_shares for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and exists (
    select 1 from public.ea_explanations e where e.id = explanation_id and e.owner_id = (select auth.uid())
  ));

-- A token grants access to one snapshot; anonymous callers cannot list private scenes or share tokens.
create function public.ea_shared_scene(token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'exploration', e.payload || jsonb_build_object('id', e.id, 'state', s.state),
    'likes', (select count(*) from public.ea_likes l where l.explanation_id = e.id),
    'liked', exists (select 1 from public.ea_likes l where l.explanation_id = e.id and l.user_id = auth.uid())
  ) from public.ea_shares s join public.ea_explanations e on e.id = s.explanation_id where s.id = token;
$$;
create function public.ea_like(target uuid, token uuid, desired boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if not exists (select 1 from public.ea_explanations e where e.id = target and (
    e.owner_id = auth.uid() or exists (select 1 from public.ea_shares s where s.explanation_id = e.id and s.id = token)
  )) then raise insufficient_privilege; end if;
  if desired then
    insert into public.ea_likes (explanation_id, user_id) values (target, auth.uid()) on conflict do nothing;
  else
    delete from public.ea_likes where explanation_id = target and user_id = auth.uid();
  end if;
  return jsonb_build_object('liked', desired, 'likes', (select count(*) from public.ea_likes where explanation_id = target));
end;
$$;
create function public.ea_reusable(q text, version text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select e.payload || jsonb_build_object('id', e.id, 'state', '{}'::jsonb)
  from public.ea_curated c
  join public.ea_explanations e on e.id = c.explanation_id
  join public.ea_shares s on s.id = c.share_id and s.explanation_id = e.id
  where c.question_key = q and c.registry = version;
$$;
revoke all on function public.ea_shared_scene(uuid), public.ea_like(uuid, uuid, boolean), public.ea_reusable(text, text) from public;
grant execute on function public.ea_shared_scene(uuid), public.ea_reusable(text, text) to anon, authenticated;
grant execute on function public.ea_like(uuid, uuid, boolean) to authenticated;

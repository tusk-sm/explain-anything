alter table public.ea_curated add column valid_until timestamptz not null default (now() + interval '30 days');
create or replace function public.ea_reusable(q text, version text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select e.payload || jsonb_build_object('id', e.id, 'state', '{}'::jsonb)
  from public.ea_curated c
  join public.ea_explanations e on e.id = c.explanation_id
  join public.ea_shares s on s.id = c.share_id and s.explanation_id = e.id
  where c.question_key = q and c.registry = version and c.valid_until > now();
$$;

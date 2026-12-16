create function public.ea_reactions(target uuid, token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'liked', exists (select 1 from public.ea_likes l where l.explanation_id = e.id and l.user_id = auth.uid()),
    'likes', (select count(*) from public.ea_likes l where l.explanation_id = e.id)
  ) from public.ea_explanations e where e.id = target and (
    e.owner_id = auth.uid() or exists (select 1 from public.ea_shares s where s.explanation_id = e.id and s.id = token)
  );
$$;
revoke all on function public.ea_reactions(uuid, uuid) from public;
grant execute on function public.ea_reactions(uuid, uuid) to anon, authenticated;

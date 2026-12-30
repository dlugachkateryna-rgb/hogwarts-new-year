create or replace function hg.scores() returns jsonb language plpgsql stable as $$
declare g hg.game; res jsonb := '{}'::jsonb; t text; ms int; qz int; ev int; pt int; det jsonb; k int := 10;
begin
  select * into g from hg.game where id = 1;
  foreach t in array array['A','B'] loop
    select coalesce(sum(((d1 and not v1)::int + (d2 and not v2)::int)
             * case when id = g.double_id then 2 else 1 end), 0)::int
      into ms from hg.players where hg.team_of(house) = t;
    select count(*)::int into qz from hg.answers where team = t and ok;
    select coalesce(sum(pts), 0)::int into ev from hg.events where team = t;
    pt := 0;
    if g.potion_stage in ('review','done') then
      select hg.marks_count(marks) into pt from hg.potions where team = t;
      pt := coalesce(pt, 0);
    end if;
    res := res || jsonb_build_object(t, jsonb_build_object(
      'missions', ms * k, 'quiz', qz * k, 'contests', (ev + pt) * k, 'total', (ms + qz + ev + pt) * k));
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('label', label, 'A', a * k, 'B', b * k) order by first_id), '[]'::jsonb)
    into det from (
      select label, min(id) first_id,
             coalesce(sum(pts) filter (where team = 'A'), 0)::int a,
             coalesce(sum(pts) filter (where team = 'B'), 0)::int b
      from hg.events group by label) x;
  if g.potion_stage in ('review','done') then
    det := det || jsonb_build_array(jsonb_build_object('label', 'Зіллєваріння',
      'A', k * (select hg.marks_count(marks) from hg.potions where team = 'A'),
      'B', k * (select hg.marks_count(marks) from hg.potions where team = 'B')));
  end if;
  return res || jsonb_build_object('detail', det);
end $$;

create or replace function public.hg_feed(k text) returns jsonb
language plpgsql security definer set search_path = hg, public as $$
declare g hg.game;
begin
  select * into g from hg.game where id = 1;
  if k is null or k is distinct from g.hall_token then return jsonb_build_object('error', 'no'); end if;
  return jsonb_build_object(
    'm', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'house', house, 'd1', d1, 'd2', d2,
            'pts', case when id = g.double_id then 20 else 10 end) order by id), '[]'::jsonb)
          from hg.players where house is not null),
    'a', (select coalesce(jsonb_agg(jsonb_build_object('qid', a.qid, 'team', a.team, 'house', p.house) order by a.qid, a.team), '[]'::jsonb)
          from hg.answers a join hg.players p on p.id = a.player_id where a.ok));
end $$;
revoke all on function public.hg_feed(text) from public;
grant execute on function public.hg_feed(text) to anon, authenticated;

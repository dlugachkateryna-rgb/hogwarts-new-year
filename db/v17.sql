create or replace function public.hg_start(k text) returns jsonb
language plpgsql security definer set search_path = hg, public as $$
declare me hg.players; g hg.game; na int; nb int; small text;
begin
  select * into g from hg.game where id = 1 for update;
  select * into me from hg.players where token = k;
  if not found or not me.is_host then return jsonb_build_object('error', 'Лише для ведучої'); end if;
  if g.phase <> 'lobby' then return jsonb_build_object('error', 'Гра вже почалась'); end if;
  na := hg.team_size('A'); nb := hg.team_size('B');
  if na = 0 or nb = 0 then return jsonb_build_object('error', 'В обох командах мають бути гравці'); end if;
  if abs(na - nb) > 1 then return jsonb_build_object('error', 'Команди нерівні: хтось має перейти'); end if;
  small := hg.small_team();
  update hg.game set phase = 'play', quid = quid || '{"intro": 1}'::jsonb,
    double_id = case when small is not null and (select hg.team_of(house) from hg.players where id = g.double_id) = small then double_id end
    where id = 1;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hg_intro(k text, n int) returns jsonb
language plpgsql security definer set search_path = hg, public as $$
declare me hg.players;
begin
  select * into me from hg.players where token = k;
  if not found or not me.is_host then return jsonb_build_object('error', 'Лише для ведучої'); end if;
  update hg.game set quid = quid || jsonb_build_object('intro', n) where id = 1;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hg_double(k text, pid int) returns jsonb
language plpgsql security definer set search_path = hg, public as $$
declare me hg.players; g hg.game; small text; other hg.players;
begin
  select * into g from hg.game where id = 1 for update;
  select * into me from hg.players where token = k;
  if not found then return jsonb_build_object('error', 'Посилання не діє'); end if;
  if g.phase = 'final' or g.timer_end is not null then return jsonb_build_object('error', 'Таймер уже запущено, змінити не можна'); end if;
  small := hg.small_team();
  select * into other from hg.players where id = pid;
  if small is null or hg.team_of(other.house) is distinct from small then
    return jsonb_build_object('error', 'Обрати можна лише гравця меншої команди'); end if;
  if not me.is_host and hg.team_of(me.house) is distinct from small then
    return jsonb_build_object('error', 'Обирає менша команда'); end if;
  update hg.game set double_id = other.id where id = 1;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.hg_start(text) from public;
revoke all on function public.hg_intro(text, int) from public;
revoke all on function public.hg_double(text, int) from public;
grant execute on function public.hg_start(text) to anon, authenticated;
grant execute on function public.hg_intro(text, int) to anon, authenticated;
grant execute on function public.hg_double(text, int) to anon, authenticated;

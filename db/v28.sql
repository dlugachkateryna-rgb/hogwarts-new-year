create or replace function public.hg_potion(k text, kind text, data jsonb) returns jsonb
language plpgsql security definer set search_path = hg, public as $$
declare me hg.players; g hg.game; myteam text;
begin
  select * into g from hg.game where id = 1 for update;
  select * into me from hg.players where token = k;
  if not found then return jsonb_build_object('error', 'Посилання не діє'); end if;
  myteam := hg.team_of(me.house);
  if myteam is null then return jsonb_build_object('error', 'Спершу обери факультет'); end if;
  if g.potion_stage <> 'brew' then return jsonb_build_object('error', 'Зараз вносити не можна'); end if;
  if jsonb_typeof(data) <> 'array' or jsonb_array_length(data) <> 3 then return jsonb_build_object('error', 'Потрібно три зілля'); end if;
  if kind = 'recipe' then
    update hg.potions set recipe = data, recipe_done = true where team = myteam and not recipe_done;
    if not found then return jsonb_build_object('error', 'Рецепт вашої команди вже внесено'); end if;
  elsif kind = 'guess' then
    update hg.potions set guess = data, guess_done = true where team = myteam and not guess_done;
    if not found then return jsonb_build_object('error', 'Здогадки вашої команди вже внесено'); end if;
  else
    return jsonb_build_object('error', 'Невідома дія');
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hg_potion(text, text, jsonb) from public;
grant execute on function public.hg_potion(text, text, jsonb) to anon, authenticated;

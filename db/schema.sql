-- Гоґвортс: Новорічний кубок — схема і функції
create schema if not exists hg;

create table if not exists hg.players(
  id int primary key,
  name text not null,
  token text unique not null,
  is_host boolean not null default false,
  house text,
  target_id int,
  m1 text, m2 text,
  d1 boolean not null default false, d2 boolean not null default false,
  v1 boolean not null default false, v2 boolean not null default false
);

create table if not exists hg.game(
  id int primary key default 1,
  phase text not null default 'lobby',
  double_id int,
  timer_end timestamptz,
  hall_token text,
  contest text,
  quid jsonb not null default '{}'::jsonb,
  potion_stage text not null default 'off'
);

create table if not exists hg.events(
  id bigserial primary key,
  team text not null, pts int not null, label text not null,
  at timestamptz not null default now()
);

create table if not exists hg.questions(
  id int primary key, q text not null, opts jsonb not null, correct int not null
);

create table if not exists hg.answers(
  qid int not null, team text not null, player_id int not null,
  choice int not null, ok boolean not null, at timestamptz not null default now(),
  primary key(qid, team)
);

create table if not exists hg.potions(
  team text primary key,
  captain_id int,
  recipe jsonb, recipe_done boolean not null default false,
  guess jsonb, guess_done boolean not null default false,
  marks jsonb
);

alter table hg.players enable row level security;
alter table hg.game enable row level security;
alter table hg.events enable row level security;
alter table hg.questions enable row level security;
alter table hg.answers enable row level security;
alter table hg.potions enable row level security;

create or replace function hg.team_of(h text) returns text language sql immutable as $$
  select case when h in ('g','h') then 'A' when h in ('s','r') then 'B' end
$$;

create or replace function hg.team_size(t text) returns int language sql stable as $$
  select count(*)::int from hg.players where hg.team_of(house) = t
$$;

-- менша команда (або null, якщо порівну)
create or replace function hg.small_team() returns text language sql stable as $$
  select case when hg.team_size('A') < hg.team_size('B') then 'A'
              when hg.team_size('B') < hg.team_size('A') then 'B' end
$$;

create or replace function hg.marks_count(m jsonb) returns int language sql immutable as $$
  select coalesce((select count(*)::int from jsonb_array_elements(coalesce(m,'[]'::jsonb)) r,
                   jsonb_array_elements(r) c where c = 'true'::jsonb), 0)
$$;

create or replace function hg.scores() returns jsonb language plpgsql stable as $$
declare g hg.game; res jsonb := '{}'::jsonb; t text; ms int; qz int; ev int; pt int; det jsonb;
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
      'missions', ms, 'quiz', qz, 'contests', ev + pt, 'total', ms + qz + ev + pt));
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('label', label, 'A', a, 'B', b) order by first_id), '[]'::jsonb)
    into det from (
      select label, min(id) first_id,
             coalesce(sum(pts) filter (where team = 'A'), 0)::int a,
             coalesce(sum(pts) filter (where team = 'B'), 0)::int b
      from hg.events group by label) x;
  if g.potion_stage in ('review','done') then
    det := det || jsonb_build_array(jsonb_build_object('label', 'Зіллєваріння',
      'A', (select hg.marks_count(marks) from hg.potions where team = 'A'),
      'B', (select hg.marks_count(marks) from hg.potions where team = 'B')));
  end if;
  return res || jsonb_build_object('detail', det);
end $$;

create or replace function public.hg_state(k text) returns jsonb
language plpgsql security definer set search_path = hg, public as $$
declare g hg.game; me hg.players; tgt hg.players; is_hall boolean := false;
  res jsonb; locked boolean; myteam text; reveal boolean; pot jsonb := '{}'::jsonb; p hg.potions; t text;
begin
  select * into g from hg.game where id = 1;
  select * into me from hg.players where token = k;
  if not found then
    if k is not null and k = g.hall_token then is_hall := true;
    else return jsonb_build_object('error', 'bad_key'); end if;
  end if;
  locked := g.timer_end is not null and now() >= g.timer_end;
  myteam := hg.team_of(me.house);
  reveal := g.potion_stage in ('review','done');

  res := jsonb_build_object(
    'now', (extract(epoch from now()) * 1000)::bigint,
    'phase', g.phase,
    'timer_end', (extract(epoch from g.timer_end) * 1000)::bigint,
    'locked', locked,
    'double_id', g.double_id,
    'small', hg.small_team(),
    'contest', g.contest,
    'quid', g.quid,
    'hall', is_hall,
    'players', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'house', house,
                  'team', hg.team_of(house)) order by id) from hg.players),
    'scores', hg.scores());

  foreach t in array array['A','B'] loop
    select * into p from hg.potions where team = t;
    pot := pot || jsonb_build_object(t, jsonb_build_object(
      'captain', p.captain_id, 'recipe_done', p.recipe_done, 'guess_done', p.guess_done,
      'recipe', case when reveal then p.recipe end,
      'guess', case when reveal or (not is_hall and t = myteam) then p.guess end,
      'marks', case when reveal then p.marks end));
  end loop;
  res := res || jsonb_build_object('potion', pot || jsonb_build_object('stage', g.potion_stage));

  if not is_hall then
    select * into tgt from hg.players where id = me.target_id;
    res := res || jsonb_build_object('me', jsonb_build_object(
      'id', me.id, 'name', me.name, 'host', me.is_host, 'house', me.house, 'team', myteam,
      'target', case when g.phase <> 'lobby' then tgt.name end,
      'm1', case when g.phase <> 'lobby' then me.m1 end,
      'm2', case when g.phase <> 'lobby' then me.m2 end,
      'd1', me.d1, 'd2', me.d2,
      'same_team', myteam is not null and hg.team_of(tgt.house) = myteam,
      'mult', case when me.id = g.double_id then 2 else 1 end));
    if g.phase <> 'lobby' then
      res := res || jsonb_build_object('quiz', (
        select jsonb_agg(jsonb_build_object('id', q.id, 'q', q.q, 'opts', q.opts,
          'ans', case when a.qid is not null then jsonb_build_object(
             'choice', a.choice, 'ok', a.ok, 'correct', q.correct,
             'by', (select name from hg.players where id = a.player_id)) end) order by q.id)
        from hg.questions q left join hg.answers a on a.qid = q.id and a.team = myteam));
    end if;
  end if;

  if g.phase = 'final' then
    res := res || jsonb_build_object('reveal', (
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'team', hg.team_of(x.house),
        'house', x.house, 'target', y.name, 'm1', x.m1, 'm2', x.m2, 'd1', x.d1, 'd2', x.d2,
        'v1', x.v1, 'v2', x.v2, 'mult', case when x.id = g.double_id then 2 else 1 end,
        'same_team', hg.team_of(x.house) = hg.team_of(y.house)) order by x.id)
      from hg.players x left join hg.players y on y.id = x.target_id where x.house is not null));
  end if;
  return res;
end $$;

create or replace function public.hg_act(k text, a text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = hg, public as $$
declare g hg.game; me hg.players; other hg.players; myteam text; oteam text; locked boolean;
  na int; nb int; small text; t text; n int; ok boolean; cor int; q jsonb; pr hg.potions; po hg.potions;
  i int; j int; nowms bigint; qa int; qb int;
begin
  select * into g from hg.game where id = 1 for update;
  select * into me from hg.players where token = k;
  if not found then return jsonb_build_object('error', 'Посилання не діє'); end if;
  myteam := hg.team_of(me.house);
  oteam := case myteam when 'A' then 'B' when 'B' then 'A' end;
  locked := g.timer_end is not null and now() >= g.timer_end;
  nowms := (extract(epoch from now()) * 1000)::bigint;

  -- ===== дії гравців =====
  if a = 'house' then
    if p->>'house' not in ('g','h','s','r') then return jsonb_build_object('error', 'Невідомий факультет'); end if;
    if g.phase <> 'lobby' and me.house is not null then
      return jsonb_build_object('error', 'Гра вже почалась, факультет змінити не можна'); end if;
    update hg.players set house = p->>'house' where id = me.id;
    small := hg.small_team();
    update hg.game set double_id = null where id = 1 and g.phase = 'lobby' and double_id is not null
      and (small is null or (select hg.team_of(house) from hg.players where id = g.double_id) is distinct from small);
    return jsonb_build_object('ok', true);

  elsif a = 'double' then
    if g.phase <> 'lobby' then return jsonb_build_object('error', 'Гра вже почалась'); end if;
    small := hg.small_team();
    select * into other from hg.players where id = (p->>'id')::int;
    if small is null or myteam is distinct from small or hg.team_of(other.house) is distinct from small then
      return jsonb_build_object('error', 'Обирає менша команда і лише зі своїх'); end if;
    update hg.game set double_id = other.id where id = 1;
    return jsonb_build_object('ok', true);

  elsif a = 'mission' then
    n := (p->>'n')::int;
    if g.phase <> 'play' then return jsonb_build_object('error', 'Зараз позначати не можна'); end if;
    if locked then return jsonb_build_object('error', 'Час вийшов'); end if;
    if n = 1 then update hg.players set d1 = (p->>'done')::boolean where id = me.id;
    elsif n = 2 then update hg.players set d2 = (p->>'done')::boolean where id = me.id; end if;
    return jsonb_build_object('ok', true);

  elsif a = 'answer' then
    if g.phase <> 'play' then return jsonb_build_object('error', 'Зараз відповідати не можна'); end if;
    if locked then return jsonb_build_object('error', 'Час вийшов'); end if;
    if myteam is null then return jsonb_build_object('error', 'Спершу обери факультет'); end if;
    select correct into cor from hg.questions where id = (p->>'qid')::int;
    if not found then return jsonb_build_object('error', 'Немає такого питання'); end if;
    ok := cor = (p->>'choice')::int;
    insert into hg.answers(qid, team, player_id, choice, ok)
      values ((p->>'qid')::int, myteam, me.id, (p->>'choice')::int, ok)
      on conflict do nothing;
    if not found then return jsonb_build_object('error', 'Твоя команда вже відповіла на це питання'); end if;
    return jsonb_build_object('ok', true, 'correct', ok);

  elsif a = 'potion_captain' then
    if g.potion_stage <> 'brew' then return jsonb_build_object('error', 'Зараз не можна'); end if;
    select * into other from hg.players where id = (p->>'id')::int;
    if myteam is null or hg.team_of(other.house) is distinct from myteam then
      return jsonb_build_object('error', 'Капітан має бути з твоєї команди'); end if;
    update hg.potions set captain_id = other.id where team = myteam;
    return jsonb_build_object('ok', true);

  elsif a in ('potion_recipe', 'potion_recipe_clear', 'potion_guess') then
    if g.potion_stage <> 'brew' then return jsonb_build_object('error', 'Зараз не можна'); end if;
    select * into pr from hg.potions where team = myteam;
    select * into po from hg.potions where team = oteam;
    if pr.captain_id is distinct from me.id then return jsonb_build_object('error', 'Це може зробити лише капітан'); end if;
    if a = 'potion_recipe' then
      if jsonb_array_length(p->'recipe') <> 3 then return jsonb_build_object('error', 'Потрібно три зілля'); end if;
      update hg.potions set recipe = p->'recipe', recipe_done = true where team = myteam;
    elsif a = 'potion_recipe_clear' then
      if po.guess_done then return jsonb_build_object('error', 'Суперники вже здали здогадки'); end if;
      update hg.potions set recipe = null, recipe_done = false where team = myteam;
    else
      if pr.guess_done then return jsonb_build_object('error', 'Здогадки вже підтверджено'); end if;
      if jsonb_array_length(p->'guess') <> 3 then return jsonb_build_object('error', 'Потрібно три зілля'); end if;
      update hg.potions set guess = p->'guess', guess_done = coalesce((p->>'done')::boolean, false) where team = myteam;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  -- ===== дії ведучої =====
  if not me.is_host then return jsonb_build_object('error', 'Лише для ведучої'); end if;

  if a = 'start' then
    if g.phase <> 'lobby' then return jsonb_build_object('error', 'Гра вже почалась'); end if;
    na := hg.team_size('A'); nb := hg.team_size('B');
    if na = 0 or nb = 0 then return jsonb_build_object('error', 'В обох командах мають бути гравці'); end if;
    if abs(na - nb) > 1 then return jsonb_build_object('error', 'Команди нерівні: хтось має перейти'); end if;
    small := hg.small_team();
    if small is null then update hg.game set double_id = null where id = 1;
    elsif g.double_id is null or (select hg.team_of(house) from hg.players where id = g.double_id) is distinct from small then
      return jsonb_build_object('error', 'Менша команда ще не обрала гравця з подвоєними балами');
    end if;
    update hg.game set phase = 'play' where id = 1;

  elsif a = 'timer' then
    if coalesce((p->>'minutes')::numeric, 0) <= 0 then update hg.game set timer_end = null where id = 1;
    else update hg.game set timer_end = now() + ((p->>'minutes')::numeric * interval '1 minute') where id = 1; end if;

  elsif a = 'contest' then
    update hg.game set contest = nullif(trim(p->>'name'), '') where id = 1;

  elsif a = 'point' then
    if p->>'team' not in ('A','B') then return jsonb_build_object('error', 'Команда?'); end if;
    insert into hg.events(team, pts, label)
      values (p->>'team', coalesce((p->>'pts')::int, 1), coalesce(nullif(p->>'label',''), g.contest, 'Конкурс'));

  elsif a = 'undo' then
    delete from hg.events where id = (select max(id) from hg.events);

  elsif a = 'quid_start' then
    if p->>'team' not in ('A','B') then return jsonb_build_object('error', 'Команда?'); end if;
    update hg.game set quid = quid || jsonb_build_object('active', p->>'team', 'end', nowms + 120000) where id = 1;

  elsif a = 'quid_hit' then
    t := p->>'team';
    if t not in ('A','B') then return jsonb_build_object('error', 'Команда?'); end if;
    update hg.game set quid = quid || jsonb_build_object(t,
      greatest(0, coalesce((quid->>t)::int, 0) + coalesce((p->>'d')::int, 1))) where id = 1;

  elsif a = 'quid_award' then
    if coalesce((g.quid->>'awarded')::boolean, false) then return jsonb_build_object('error', 'Вже зараховано'); end if;
    qa := coalesce((g.quid->>'A')::int, 0); qb := coalesce((g.quid->>'B')::int, 0);
    if qa > qb then insert into hg.events(team, pts, label) values ('A', 2, 'Квідич');
    elsif qb > qa then insert into hg.events(team, pts, label) values ('B', 2, 'Квідич');
    else insert into hg.events(team, pts, label) values ('A', 1, 'Квідич'), ('B', 1, 'Квідич'); end if;
    update hg.game set quid = quid || '{"awarded": true, "active": null}'::jsonb where id = 1;

  elsif a = 'quid_reset' then
    delete from hg.events where label = 'Квідич';
    update hg.game set quid = '{}'::jsonb where id = 1;

  elsif a = 'potion_stage' then
    t := p->>'stage';
    if t = 'reset' then
      update hg.potions set captain_id = null, recipe = null, recipe_done = false, guess = null, guess_done = false, marks = null;
      update hg.game set potion_stage = 'off' where id = 1;
    elsif t = 'review' then
      if exists (select 1 from hg.potions where not guess_done or not recipe_done) then
        return jsonb_build_object('error', 'Ще не всі рецепти й здогадки здано'); end if;
      update hg.potions set marks = coalesce(marks, '[[false,false,false],[false,false,false],[false,false,false]]'::jsonb);
      update hg.game set potion_stage = 'review' where id = 1;
    elsif t in ('off','brew','done') then
      update hg.game set potion_stage = t where id = 1;
    else return jsonb_build_object('error', 'Невідомий етап'); end if;

  elsif a = 'potion_mark' then
    if g.potion_stage <> 'review' then return jsonb_build_object('error', 'Перевірка ще не почалась'); end if;
    i := (p->>'i')::int; j := (p->>'j')::int;
    update hg.potions set marks = jsonb_set(marks, array[i::text, j::text], to_jsonb((p->>'ok')::boolean))
      where team = p->>'team';

  elsif a = 'final' then
    update hg.game set phase = 'final' where id = 1;
  elsif a = 'play' then
    update hg.game set phase = 'play' where id = 1;

  elsif a = 'void' then
    if g.phase <> 'final' then return jsonb_build_object('error', 'Лише у фіналі'); end if;
    if (p->>'n')::int = 1 then update hg.players set v1 = (p->>'v')::boolean where id = (p->>'id')::int;
    else update hg.players set v2 = (p->>'v')::boolean where id = (p->>'id')::int; end if;

  elsif a = 'reset' then
    if p->>'confirm' is distinct from 'RESET' then return jsonb_build_object('error', 'Потрібне підтвердження'); end if;
    update hg.players set house = null, d1 = false, d2 = false, v1 = false, v2 = false;
    update hg.game set phase = 'lobby', double_id = null, timer_end = null, contest = null,
      quid = '{}'::jsonb, potion_stage = 'off' where id = 1;
    delete from hg.events; delete from hg.answers;
    update hg.potions set captain_id = null, recipe = null, recipe_done = false, guess = null, guess_done = false, marks = null;

  else
    return jsonb_build_object('error', 'Невідома дія');
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.hg_state(text) from public;
revoke all on function public.hg_act(text, text, jsonb) from public;
grant execute on function public.hg_state(text) to anon, authenticated;
grant execute on function public.hg_act(text, text, jsonb) to anon, authenticated;

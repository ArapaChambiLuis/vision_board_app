-- Tableros en equipo.
-- Las tablas no se exponen a la API: no tienen permisos ni políticas para los usuarios.
-- Todo pasa por las funciones de abajo, y cada una comprueba que quien llama pertenece al tablero.

create schema if not exists private;

create table public.boards (
  id          uuid primary key default gen_random_uuid(),
  owner_id    text not null,
  title       text not null default '' check (length(title) <= 40),
  theme       text not null default 'machu' check (theme in ('machu', 'andes', 'corcho')),
  invite      text not null unique,
  rev         bigint not null default 1,   -- sube con cada cambio del tablero
  head_rev    bigint not null default 1,   -- última rev que cambió título, fondo o personas
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index boards_owner_idx on public.boards (owner_id);

create table public.board_members (
  board_id   uuid not null references public.boards on delete cascade,
  user_id    text not null,
  name       text not null check (length(name) between 1 and 40),
  joined_at  timestamptz not null default now(),
  primary key (board_id, user_id)
);
create index board_members_user_idx on public.board_members (user_id);

create table public.board_items (
  board_id  uuid not null references public.boards on delete cascade,
  id        text not null check (length(id) between 1 and 40),
  data      jsonb,                          -- null: pieza eliminada
  rev       bigint not null,
  primary key (board_id, id)
);
create index board_items_rev_idx on public.board_items (board_id, rev);

create table public.board_images (
  board_id  uuid not null references public.boards on delete cascade,
  id        text not null check (length(id) between 1 and 40),
  src       text not null check (length(src) <= 2000000 and src ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'),
  created_at  timestamptz not null default now(),
  primary key (board_id, id)
);

alter table public.boards enable row level security;
alter table public.board_members enable row level security;
alter table public.board_items enable row level security;
alter table public.board_images enable row level security;

-- Detiene la función si quien llama no pertenece al tablero.
create function private.require_member(p_board uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.board_members m where m.board_id = p_board and m.user_id = auth.uid()
  ) then
    raise exception 'no_member' using errcode = 'P0001';
  end if;
end $$;

create function private.new_invite() returns text
language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '')
$$;

create function public.my_boards() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'title', b.title, 'mine', b.owner_id = auth.uid(),
    'people', (select count(*) from public.board_members x where x.board_id = b.id)
  ) order by b.updated_at desc), '[]'::jsonb)
  from public.boards b
  join public.board_members m on m.board_id = b.id and m.user_id = auth.uid()
$$;

create function public.create_board(p_title text, p_name text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'no_session' using errcode = 'P0001'; end if;
  if (select count(*) from public.boards where owner_id = auth.uid()) >= 30 then
    raise exception 'too_many_boards' using errcode = 'P0001';
  end if;
  insert into public.boards (owner_id, title, invite)
    values (auth.uid(), left(coalesce(p_title, ''), 40), private.new_invite()) returning id into v_id;
  insert into public.board_members (board_id, user_id, name)
    values (v_id, auth.uid(), left(coalesce(nullif(btrim(p_name), ''), 'Sin nombre'), 40));
  return v_id;
end $$;

create function public.join_board(p_invite text, p_name text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'no_session' using errcode = 'P0001'; end if;
  select id into v_id from public.boards where invite = p_invite for update;
  if v_id is null then raise exception 'bad_invite' using errcode = 'P0001'; end if;
  if exists (select 1 from public.board_members where board_id = v_id and user_id = auth.uid()) then
    return v_id;
  end if;
  if (select count(*) from public.board_members where board_id = v_id) >= 30 then
    raise exception 'board_full' using errcode = 'P0001';
  end if;
  insert into public.board_members (board_id, user_id, name)
    values (v_id, auth.uid(), left(coalesce(nullif(btrim(p_name), ''), 'Sin nombre'), 40));
  update public.boards set rev = rev + 1, head_rev = rev + 1 where id = v_id;
  return v_id;
end $$;

-- Guarda los cambios de una persona y devuelve lo que cambió desde p_since.
-- p_changes: {"title"?, "theme"?, "items": [{"id", "rev", "data"}]}
-- Una pieza que otra persona cambió después de "rev" no se pisa: vuelve en la respuesta,
-- y la app junta los dos cambios y la envía otra vez.
create function public.sync_board(p_board uuid, p_since bigint, p_changes jsonb default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v public.boards;
  v_items jsonb := coalesce(p_changes->'items', '[]'::jsonb);
  v_head boolean := p_changes ? 'title' or p_changes ? 'theme';
begin
  perform private.require_member(p_board);
  if v_head or jsonb_array_length(v_items) > 0 then
    -- El bloqueo de la fila pone en orden los cambios de todas las personas del tablero.
    select * into v from public.boards where id = p_board for update;
    if jsonb_array_length(v_items) > 500 or exists (
      select 1 from jsonb_array_elements(v_items) e where length((e->'data')::text) > 20000
    ) then
      raise exception 'too_big' using errcode = 'P0001';
    end if;
    insert into public.board_items as t (board_id, id, data, rev)
      select p_board, e->>'id', nullif(e->'data', 'null'::jsonb), v.rev + 1
      from jsonb_array_elements(v_items) e
      where not exists (
        select 1 from public.board_items x
        where x.board_id = p_board and x.id = e->>'id' and x.rev > coalesce((e->>'rev')::bigint, 0))
    on conflict (board_id, id) do update set data = excluded.data, rev = excluded.rev;
    if (select count(*) from public.board_items where board_id = p_board and data is not null) > 400 then
      raise exception 'too_many_items' using errcode = 'P0001';
    end if;
    update public.boards set
      title = left(coalesce(p_changes->>'title', title), 40),
      theme = coalesce(p_changes->>'theme', theme),
      rev = rev + 1,
      head_rev = case when v_head then rev + 1 else head_rev end,
      updated_at = now()
    where id = p_board;
  end if;
  select * into v from public.boards where id = p_board;
  return jsonb_build_object(
    'rev', v.rev,
    'head', case when v.head_rev > p_since then jsonb_build_object(
      'title', v.title, 'theme', v.theme, 'owner', v.owner_id, 'invite', v.invite,
      'people', (select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.name) order by m.joined_at, m.user_id)
                 from public.board_members m where m.board_id = p_board)) end,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'rev', i.rev, 'data', i.data)), '[]'::jsonb)
              from public.board_items i
              where i.board_id = p_board and i.rev > p_since and (p_since > 0 or i.data is not null)));
end $$;

create function public.put_image(p_board uuid, p_id text, p_src text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.require_member(p_board);
  perform 1 from public.boards where id = p_board for update;
  if (select count(*) from public.board_images where board_id = p_board) >= 150 then
    -- Libera las fotos que ya no usa ninguna pieza.
    delete from public.board_images g where g.board_id = p_board and g.created_at < now() - interval '1 day'
      and not exists (select 1 from public.board_items i where i.board_id = p_board and i.data->>'img' = g.id);
  end if;
  if (select count(*) from public.board_images where board_id = p_board) >= 150 then
    raise exception 'too_many_images' using errcode = 'P0001';
  end if;
  insert into public.board_images (board_id, id, src) values (p_board, p_id, p_src)
    on conflict (board_id, id) do nothing;
end $$;

create function public.get_image(p_board uuid, p_id text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(p_board);
  return (select src from public.board_images where board_id = p_board and id = p_id);
end $$;

-- Salir del tablero, o quitar a alguien si quien llama lo creó. Quitar cambia también la invitación.
create function public.remove_member(p_board uuid, p_user text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_owner text;
begin
  perform private.require_member(p_board);
  select owner_id into v_owner from public.boards where id = p_board for update;
  if p_user = v_owner or (p_user <> auth.uid() and auth.uid() <> v_owner) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;
  delete from public.board_members where board_id = p_board and user_id = p_user;
  update public.boards set rev = rev + 1, head_rev = rev + 1,
    invite = case when p_user <> auth.uid() then private.new_invite() else invite end
  where id = p_board;
end $$;

create function public.delete_board(p_board uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.boards where id = p_board and owner_id = auth.uid();
  if not found then raise exception 'not_allowed' using errcode = 'P0001'; end if;
end $$;

revoke all on all functions in schema private from public;
revoke all on function public.my_boards(), public.create_board(text, text), public.join_board(text, text),
  public.sync_board(uuid, bigint, jsonb), public.put_image(uuid, text, text), public.get_image(uuid, text),
  public.remove_member(uuid, text), public.delete_board(uuid) from public;
grant execute on function public.my_boards(), public.create_board(text, text), public.join_board(text, text),
  public.sync_board(uuid, bigint, jsonb), public.put_image(uuid, text, text), public.get_image(uuid, text),
  public.remove_member(uuid, text), public.delete_board(uuid) to authenticated;

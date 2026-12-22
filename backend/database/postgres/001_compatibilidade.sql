-- Funcoes usadas pelo SQL do projeto (datas como texto ISO, como no SQLite).
CREATE COLLATION IF NOT EXISTS nocase (provider = icu, locale = 'und-u-ks-level2', deterministic = false);

CREATE OR REPLACE FUNCTION agora_utc() RETURNS text LANGUAGE sql VOLATILE PARALLEL SAFE SET search_path = ''
AS $$ SELECT pg_catalog.to_char(pg_catalog.clock_timestamp() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS') $$;

-- 'AAAA-MM-DD HH:MM:SS' em UTC; NULL se o texto nao for data.
CREATE OR REPLACE FUNCTION sdatetime(v text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN v !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])($|[ T]\d{2}:\d{2})' THEN NULL
    WHEN length(v) = 10 THEN v || ' 00:00:00'
    WHEN v ~ '[+-]\d{2}:?\d{2}$' THEN to_char(v::timestamptz AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
    WHEN length(rtrim(v, 'Z')) = 16 THEN left(v, 10) || ' ' || substr(v, 12, 5) || ':00'
    ELSE left(v, 10) || ' ' || substr(v, 12, 8)
  END
$$;

CREATE OR REPLACE FUNCTION sdate(v text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN v !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])($|[ T]\d{2}:\d{2})' THEN NULL
    WHEN length(v) > 16 AND v ~ '[+-]\d{2}:?\d{2}$' THEN to_char(v::timestamptz AT TIME ZONE 'utc', 'YYYY-MM-DD')
    ELSE left(v, 10)
  END
$$;

CREATE OR REPLACE FUNCTION json_extract(j text, caminho text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT j::jsonb #>> string_to_array(ltrim(caminho, '$.'), '.')
$$;

CREATE OR REPLACE FUNCTION juntar_com_virgula(acumulado text, item anyelement) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN item IS NULL THEN acumulado WHEN acumulado IS NULL THEN item::text ELSE acumulado || ',' || item::text END
$$;
CREATE AGGREGATE group_concat(bigint) (SFUNC = juntar_com_virgula, STYPE = text);
CREATE AGGREGATE group_concat(text) (SFUNC = juntar_com_virgula, STYPE = text);

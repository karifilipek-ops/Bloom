--
-- PostgreSQL database dump
--


-- Dumped from database version 17.12
-- Dumped by pg_dump version 17.12

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA IF NOT EXISTS public;


--
-- Name: delete_my_account(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.delete_my_account() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from public.weight_log where user_id = uid;       -- these three are also covered by the cascade;
  delete from public.profiles where user_id = uid;         -- explicit so nothing depends on it
  delete from public.saved_results where user_id = uid;
  delete from auth.users where id = uid;
end;
$$;


--
-- Name: FUNCTION delete_my_account(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.delete_my_account() IS 'Deletes the calling user''s saved results and auth account. Only acts on auth.uid().';


--
-- Name: rls_auto_enable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.updated_at := now();
  return new;
end;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    user_id uuid DEFAULT auth.uid() NOT NULL,
    display_name text,
    "character" jsonb DEFAULT '{}'::jsonb NOT NULL,
    weight_goal numeric(5,1),
    weight_goal_unit text,
    seen_stats text[] DEFAULT '{}'::text[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    goal_mode text,
    goal_start numeric(5,1),
    milestone_step numeric(4,1),
    goal_range_low numeric(5,1),
    goal_range_high numeric(5,1),
    preferred_unit text,
    notes_notice_seen boolean DEFAULT false NOT NULL,
    CONSTRAINT goal_numbers_have_unit CHECK (((weight_goal_unit IS NOT NULL) OR ((weight_goal IS NULL) AND (goal_start IS NULL) AND (milestone_step IS NULL) AND (goal_range_low IS NULL) AND (goal_range_high IS NULL)))),
    CONSTRAINT profiles_character_check CHECK (((jsonb_typeof("character") = 'object'::text) AND (pg_column_size("character") <= 2048))),
    CONSTRAINT profiles_display_name_check CHECK (((display_name IS NULL) OR ((char_length(display_name) >= 1) AND (char_length(display_name) <= 40)))),
    CONSTRAINT profiles_goal_mode_check CHECK (((goal_mode IS NULL) OR (goal_mode = ANY (ARRAY['lose'::text, 'gain'::text, 'maintain'::text])))),
    CONSTRAINT profiles_goal_numbers_check CHECK ((((goal_start IS NULL) OR ((goal_start > (0)::numeric) AND (goal_start < (1500)::numeric))) AND ((milestone_step IS NULL) OR ((milestone_step > (0)::numeric) AND (milestone_step <= (100)::numeric))) AND ((goal_range_low IS NULL) OR ((goal_range_low > (0)::numeric) AND (goal_range_low < (1500)::numeric))) AND ((goal_range_high IS NULL) OR ((goal_range_high > (0)::numeric) AND (goal_range_high < (1500)::numeric))) AND ((goal_range_low IS NULL) OR (goal_range_high IS NULL) OR (goal_range_low <= goal_range_high)))),
    CONSTRAINT profiles_preferred_unit_check CHECK (((preferred_unit IS NULL) OR (preferred_unit = ANY (ARRAY['lb'::text, 'kg'::text])))),
    CONSTRAINT profiles_seen_stats_check CHECK ((cardinality(seen_stats) <= 20)),
    CONSTRAINT profiles_weight_goal_check CHECK (((weight_goal IS NULL) OR ((weight_goal > (0)::numeric) AND (weight_goal < (1500)::numeric)))),
    CONSTRAINT profiles_weight_goal_unit_check CHECK (((weight_goal_unit IS NULL) OR (weight_goal_unit = ANY (ARRAY['lb'::text, 'kg'::text]))))
);


--
-- Name: saved_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.saved_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    calculator text NOT NULL,
    inputs jsonb DEFAULT '{}'::jsonb NOT NULL,
    results jsonb DEFAULT '{}'::jsonb NOT NULL,
    client_id uuid NOT NULL,
    calculated_at timestamp with time zone DEFAULT now() NOT NULL,
    saved_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT saved_results_calculator_check CHECK ((calculator ~ '^[a-z0-9][a-z0-9_-]{0,63}$'::text)),
    CONSTRAINT saved_results_inputs_check CHECK (((jsonb_typeof(inputs) = 'object'::text) AND (pg_column_size(inputs) <= 8192))),
    CONSTRAINT saved_results_results_check CHECK (((jsonb_typeof(results) = 'object'::text) AND (pg_column_size(results) <= 8192)))
);


--
-- Name: weight_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.weight_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    logged_on date NOT NULL,
    weight numeric(5,1) NOT NULL,
    unit text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    note text,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT weight_log_logged_on_check CHECK ((logged_on >= '2000-01-01'::date)),
    CONSTRAINT weight_log_note_length CHECK (((note IS NULL) OR (char_length(note) <= 280))),
    CONSTRAINT weight_log_tags_size CHECK (((cardinality(tags) <= 12) AND (char_length(array_to_string(tags, ','::text)) <= 400))),
    CONSTRAINT weight_log_unit_check CHECK ((unit = ANY (ARRAY['lb'::text, 'kg'::text]))),
    CONSTRAINT weight_log_weight_check CHECK (((weight > (0)::numeric) AND (weight < (1500)::numeric)))
);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (user_id);


--
-- Name: saved_results saved_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saved_results
    ADD CONSTRAINT saved_results_pkey PRIMARY KEY (id);


--
-- Name: saved_results saved_results_user_client_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saved_results
    ADD CONSTRAINT saved_results_user_client_unique UNIQUE (user_id, client_id);


--
-- Name: weight_log weight_log_one_per_day; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weight_log
    ADD CONSTRAINT weight_log_one_per_day UNIQUE (user_id, logged_on);


--
-- Name: weight_log weight_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weight_log
    ADD CONSTRAINT weight_log_pkey PRIMARY KEY (id);


--
-- Name: saved_results_user_calculated_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX saved_results_user_calculated_idx ON public.saved_results USING btree (user_id, calculated_at DESC);


--
-- Name: profiles profiles_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER profiles_set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: weight_log weight_log_set_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER weight_log_set_updated_at BEFORE UPDATE ON public.weight_log FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: profiles profiles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: saved_results saved_results_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saved_results
    ADD CONSTRAINT saved_results_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: weight_log weight_log_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weight_log
    ADD CONSTRAINT weight_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: weight_log Users can add to their own weight log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can add to their own weight log" ON public.weight_log FOR INSERT TO authenticated WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: weight_log Users can change their own weight log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can change their own weight log" ON public.weight_log FOR UPDATE TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: profiles Users can create their own profile; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create their own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: weight_log Users can delete from their own weight log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can delete from their own weight log" ON public.weight_log FOR DELETE TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: profiles Users can delete their own profile; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can delete their own profile" ON public.profiles FOR DELETE TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: saved_results Users can delete their own saved results; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can delete their own saved results" ON public.saved_results FOR DELETE TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: profiles Users can read their own profile; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can read their own profile" ON public.profiles FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: saved_results Users can read their own saved results; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can read their own saved results" ON public.saved_results FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: weight_log Users can read their own weight log; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can read their own weight log" ON public.weight_log FOR SELECT TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: saved_results Users can save their own results; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can save their own results" ON public.saved_results FOR INSERT TO authenticated WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: profiles Users can update their own profile; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE TO authenticated USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));


--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: saved_results; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.saved_results ENABLE ROW LEVEL SECURITY;

--
-- Name: weight_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.weight_log ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION delete_my_account(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_my_account() TO authenticated;


--
-- Name: TABLE profiles; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.profiles TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.profiles TO authenticated;


--
-- Name: TABLE saved_results; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.saved_results TO service_role;
GRANT SELECT,INSERT,DELETE ON TABLE public.saved_results TO authenticated;


--
-- Name: TABLE weight_log; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.weight_log TO service_role;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.weight_log TO authenticated;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--



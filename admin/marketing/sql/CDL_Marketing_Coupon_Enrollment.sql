-- CDL coupon pilot. Additive only; does not change Radar, existing plans, RLS or payment flows.
-- No campaign is created by this migration. Apply only after review/approval.
BEGIN;
CREATE TABLE IF NOT EXISTS public.cdl_coupon_campaigns (
  code text PRIMARY KEY CHECK (code ~ '^CDL-[A-Z0-9][A-Z0-9-]{9,31}$'),
  course_id text NOT NULL REFERENCES public.courses(id),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 100),
  max_redemptions integer NOT NULL CHECK (max_redemptions BETWEEN 1 AND 200),
  redeemed_count integer NOT NULL DEFAULT 0 CHECK (redeemed_count >= 0 AND redeemed_count <= max_redemptions),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until > valid_from)
);
CREATE TABLE IF NOT EXISTS public.cdl_coupon_redemptions (
  code text NOT NULL REFERENCES public.cdl_coupon_campaigns(code) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id text NOT NULL REFERENCES public.courses(id),
  source text NOT NULL DEFAULT 'direct' CHECK (source ~ '^[a-z0-9][a-z0-9_-]{0,59}$'),
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, user_id)
);
-- A claim belongs to an enrollment; this table is the attribution/audit record, not an entitlement.
CREATE INDEX IF NOT EXISTS cdl_coupon_redemptions_user_idx ON public.cdl_coupon_redemptions(user_id);
ALTER TABLE public.cdl_coupon_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cdl_coupon_redemptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cdl_coupon_campaigns, public.cdl_coupon_redemptions FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.cdl_coupon_redeem(p_code text, p_source text DEFAULT 'direct')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
 u uuid := auth.uid();
 normalized text := upper(btrim(coalesce(p_code,'')));
 source_value text := lower(btrim(coalesce(p_source,'direct')));
 c public.cdl_coupon_campaigns%ROWTYPE;
 course_title text;
 inserted_user uuid;
BEGIN
 IF u IS NULL THEN RETURN jsonb_build_object('status','login_required'); END IF;
 IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=u AND email_confirmed_at IS NOT NULL) THEN
   RETURN jsonb_build_object('status','email_unverified');
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=u) THEN RETURN jsonb_build_object('status','profile_pending'); END IF;
 IF EXISTS (SELECT 1 FROM public.profiles WHERE id=u AND coalesce(blocked,false)) THEN
   RETURN jsonb_build_object('status','unavailable');
 END IF;
 IF normalized !~ '^CDL-[A-Z0-9][A-Z0-9-]{9,31}$' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 IF source_value !~ '^[a-z0-9][a-z0-9_-]{0,59}$' THEN source_value := 'direct'; END IF;
 -- A row-level lock serializes all claims for a code and protects its quota.
 SELECT * INTO c FROM public.cdl_coupon_campaigns WHERE code=normalized FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT title INTO course_title FROM public.courses WHERE id=c.course_id AND active=true;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unavailable'); END IF;
 IF EXISTS (SELECT 1 FROM public.cdl_coupon_redemptions WHERE code=c.code AND user_id=u) THEN
   -- If enrollment was administratively revoked, do not silently restore it.
   IF EXISTS (SELECT 1 FROM public.course_enrollments WHERE user_id=u AND course_id=c.course_id) THEN
     RETURN jsonb_build_object('status','already_redeemed','course_id',c.course_id,'title',course_title);
   END IF;
   RETURN jsonb_build_object('status','unavailable');
 END IF;
 IF NOT c.enabled OR clock_timestamp() < c.valid_from OR clock_timestamp() >= c.valid_until THEN
   RETURN jsonb_build_object('status','expired');
 END IF;
 IF EXISTS (SELECT 1 FROM public.course_enrollments WHERE user_id=u AND course_id=c.course_id) OR public.academy_has_access(u) THEN
   RETURN jsonb_build_object('status','already_access','course_id',c.course_id,'title',course_title);
 END IF;
 IF c.redeemed_count >= c.max_redemptions THEN
   RETURN jsonb_build_object('status','sold_out');
 END IF;
 INSERT INTO public.course_enrollments(user_id,course_id,granted_by)
 VALUES(u,c.course_id,c.created_by) ON CONFLICT (user_id,course_id) DO NOTHING RETURNING user_id INTO inserted_user;
 IF inserted_user IS NULL THEN
   RETURN jsonb_build_object('status','already_access','course_id',c.course_id,'title',course_title);
 END IF;
 INSERT INTO public.cdl_coupon_redemptions(code,user_id,course_id,source) VALUES(c.code,u,c.course_id,source_value);
 UPDATE public.cdl_coupon_campaigns SET redeemed_count=redeemed_count+1 WHERE code=c.code;
 RETURN jsonb_build_object('status','redeemed','course_id',c.course_id,'title',course_title);
END; $$;
REVOKE ALL ON FUNCTION public.cdl_coupon_redeem(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cdl_coupon_redeem(text,text) TO authenticated;

-- Public preview reveals only the offer, never identities or the list of codes.
CREATE OR REPLACE FUNCTION public.cdl_coupon_preview(p_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.cdl_coupon_campaigns%ROWTYPE; t text;
BEGIN
 IF upper(btrim(coalesce(p_code,''))) !~ '^CDL-[A-Z0-9][A-Z0-9-]{9,31}$' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT * INTO c FROM public.cdl_coupon_campaigns WHERE code=upper(btrim(p_code));
 IF NOT FOUND THEN RETURN jsonb_build_object('status','invalid'); END IF;
 SELECT title INTO t FROM public.courses WHERE id=c.course_id AND active=true;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','unavailable'); END IF;
 IF NOT c.enabled OR now()<c.valid_from OR now()>=c.valid_until THEN RETURN jsonb_build_object('status','expired'); END IF;
 IF c.redeemed_count>=c.max_redemptions THEN RETURN jsonb_build_object('status','sold_out'); END IF;
 RETURN jsonb_build_object('status','active','title',t,'valid_until',c.valid_until,'remaining',c.max_redemptions-c.redeemed_count);
END; $$;
REVOKE ALL ON FUNCTION public.cdl_coupon_preview(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cdl_coupon_preview(text) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.cdl_coupon_admin_create(p_code text,p_course text,p_label text,p_max integer,p_hours integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE normalized text := upper(btrim(coalesce(p_code,''))); c public.cdl_coupon_campaigns%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 IF normalized !~ '^CDL-[A-Z0-9][A-Z0-9-]{9,31}$' OR p_max IS NULL OR p_max NOT BETWEEN 1 AND 200 OR p_hours IS NULL OR p_hours NOT BETWEEN 1 AND 168 OR char_length(btrim(coalesce(p_label,''))) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid campaign parameters'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.courses WHERE id=p_course AND active=true) THEN RAISE EXCEPTION 'Course not available'; END IF;
 INSERT INTO public.cdl_coupon_campaigns(code,course_id,label,max_redemptions,valid_until,created_by)
 VALUES(normalized,p_course,btrim(p_label),p_max,now()+make_interval(hours=>p_hours),auth.uid()) RETURNING * INTO c;
 RETURN jsonb_build_object('code',c.code,'course_id',c.course_id,'max_redemptions',c.max_redemptions,'valid_until',c.valid_until);
END; $$;
REVOKE ALL ON FUNCTION public.cdl_coupon_admin_create(text,text,text,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cdl_coupon_admin_create(text,text,text,integer,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.cdl_coupon_admin_list()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.created_at DESC) FROM (
  SELECT c.code,c.course_id,k.title,c.label,c.max_redemptions,c.valid_from,c.valid_until,c.enabled,c.created_at,
      c.redeemed_count AS redeemed,
      coalesce((SELECT jsonb_object_agg(source,n) FROM (SELECT r.source,count(*) n FROM public.cdl_coupon_redemptions r WHERE r.code=c.code GROUP BY r.source) grouped),'{}'::jsonb) AS by_source
  FROM public.cdl_coupon_campaigns c JOIN public.courses k ON k.id=c.course_id ORDER BY c.created_at DESC LIMIT 200
 ) row_data),'[]'::jsonb);
END; $$;
REVOKE ALL ON FUNCTION public.cdl_coupon_admin_list() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cdl_coupon_admin_list() TO authenticated;

CREATE OR REPLACE FUNCTION public.cdl_coupon_admin_pause(p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 UPDATE public.cdl_coupon_campaigns SET enabled=false WHERE code=upper(btrim(coalesce(p_code,'')));
 RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.cdl_coupon_admin_pause(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cdl_coupon_admin_pause(text) TO authenticated;
COMMIT;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Investigator' CHECK (char_length(display_name) BETWEEN 1 AND 80),
  avatar_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (display_name, avatar_path) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "People can view their own profile" ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY "People can update their own profile" ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

CREATE TABLE public.cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  source_context text NOT NULL DEFAULT '' CHECK (char_length(source_context) <= 4000),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ANALYZING', 'PENDING_REVIEW', 'CLOSED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.cases TO authenticated;
GRANT INSERT (title, source_context) ON public.cases TO authenticated;
GRANT UPDATE (title, source_context, status) ON public.cases TO authenticated;
GRANT ALL ON public.cases TO service_role;
ALTER TABLE public.cases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "People can view their own cases" ON public.cases FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY "People can create their own cases" ON public.cases FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY "People can update their own cases" ON public.cases FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

CREATE TABLE public.case_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE RESTRICT,
  actor_id uuid,
  event_type text NOT NULL CHECK (event_type IN ('case.created', 'case.updated')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.case_audit_events TO authenticated;
GRANT ALL ON public.case_audit_events TO service_role;
ALTER TABLE public.case_audit_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "People can view activity for their own cases" ON public.case_audit_events FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.cases AS owned_case
    WHERE owned_case.id = case_audit_events.case_id
      AND owned_case.owner_id = auth.uid()
  )
);

CREATE OR REPLACE FUNCTION public.touch_meetshield_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_meetshield_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(pg_catalog.btrim(NEW.raw_user_meta_data ->> 'display_name'), ''),
      NULLIF(pg_catalog.split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'Investigator'
    )
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.audit_meetshield_case_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.case_audit_events (case_id, actor_id, event_type, details)
    VALUES (
      NEW.id,
      auth.uid(),
      'case.created',
      pg_catalog.jsonb_build_object('status', NEW.status)
    );
    RETURN NEW;
  END IF;

  IF NEW.title IS NOT DISTINCT FROM OLD.title
     AND NEW.source_context IS NOT DISTINCT FROM OLD.source_context
     AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.case_audit_events (case_id, actor_id, event_type, details)
  VALUES (
    NEW.id,
    auth.uid(),
    'case.updated',
    pg_catalog.jsonb_build_object(
      'title_changed', NEW.title IS DISTINCT FROM OLD.title,
      'source_context_changed', NEW.source_context IS DISTINCT FROM OLD.source_context,
      'status_from', OLD.status,
      'status_to', NEW.status
    )
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_touch_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.touch_meetshield_updated_at();
CREATE TRIGGER cases_touch_updated_at
BEFORE UPDATE ON public.cases
FOR EACH ROW EXECUTE FUNCTION public.touch_meetshield_updated_at();
CREATE TRIGGER cases_audit_change
AFTER INSERT OR UPDATE ON public.cases
FOR EACH ROW EXECUTE FUNCTION public.audit_meetshield_case_change();
CREATE TRIGGER on_meetshield_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_meetshield_new_user();

CREATE POLICY "Case owners can view retained evidence" ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id = 'meetshield-evidence'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (
    SELECT 1 FROM public.cases AS owned_case
    WHERE owned_case.id::text = (storage.foldername(name))[2]
      AND owned_case.owner_id = auth.uid()
  )
);
CREATE POLICY "Case owners can add retained evidence" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'meetshield-evidence'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (
    SELECT 1 FROM public.cases AS owned_case
    WHERE owned_case.id::text = (storage.foldername(name))[2]
      AND owned_case.owner_id = auth.uid()
  )
);
CREATE POLICY "Case owners can update retained evidence" ON storage.objects FOR UPDATE TO authenticated USING (
  bucket_id = 'meetshield-evidence'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (
    SELECT 1 FROM public.cases AS owned_case
    WHERE owned_case.id::text = (storage.foldername(name))[2]
      AND owned_case.owner_id = auth.uid()
  )
) WITH CHECK (
  bucket_id = 'meetshield-evidence'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (
    SELECT 1 FROM public.cases AS owned_case
    WHERE owned_case.id::text = (storage.foldername(name))[2]
      AND owned_case.owner_id = auth.uid()
  )
);
CREATE POLICY "Case owners can delete retained evidence" ON storage.objects FOR DELETE TO authenticated USING (
  bucket_id = 'meetshield-evidence'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (
    SELECT 1 FROM public.cases AS owned_case
    WHERE owned_case.id::text = (storage.foldername(name))[2]
      AND owned_case.owner_id = auth.uid()
  )
);
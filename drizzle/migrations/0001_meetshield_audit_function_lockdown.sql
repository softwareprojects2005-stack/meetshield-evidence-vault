REVOKE ALL ON FUNCTION public.audit_meetshield_case_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_meetshield_new_user() FROM PUBLIC, anon, authenticated;
CREATE INDEX case_audit_events_case_created_idx ON public.case_audit_events (case_id, created_at DESC);
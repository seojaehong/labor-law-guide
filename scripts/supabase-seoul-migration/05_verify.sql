-- 서울 새 프로젝트 점검(읽기 전용). 원본에서도 같은 쿼리를 돌려 결과를 나란히 비교한다.
select 'db_size' k, pg_size_pretty(pg_database_size(current_database())) v
union all select 'tables_public', count(*)::text from pg_tables where schemaname='public'
union all select 'tables_without_rls', count(*)::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname in ('public','lm_legacy','nmg_eval') and not c.relrowsecurity
union all select 'policies', count(*)::text from pg_policies
union all select 'functions_public', count(*)::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')
union all select 'triggers_user', count(*)::text from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','lm_legacy','nmg_eval')
union all select 'vector_indexes', count(*)::text from pg_index x join pg_class i on i.oid=x.indexrelid join pg_am am on am.oid=i.relam where am.amname in ('hnsw','ivfflat')
union all select 'invalid_indexes', count(*)::text from pg_index where not indisvalid
union all select 'auth_users', count(*)::text from auth.users
union all select 'auth_identities', count(*)::text from auth.identities
union all select 'storage_objects', count(*)::text from storage.objects
union all select 'migrations', count(*)::text from supabase_migrations.schema_migrations
union all select 'anon_select_grants', count(*)::text from information_schema.role_table_grants where grantee='anon' and privilege_type='SELECT';

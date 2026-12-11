-- Tạo các role CSDL mà file sao lưu tham chiếu (role là cấp máy chủ, pg_dump không chứa).
-- Chạy file này TRƯỚC khi khôi phục parkgo.backup.
DO $$ BEGIN CREATE ROLE web_anon NOLOGIN;  EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE operator NOLOGIN;  EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE gis_admin NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticator LOGIN NOINHERIT; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT web_anon TO operator;
GRANT operator TO gis_admin;
GRANT web_anon, operator, gis_admin TO authenticator;

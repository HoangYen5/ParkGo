-- =====================================================================
-- Migration 2026-12-11 — áp dụng cho CSDL ĐÃ CÀI (bản cài mới từ db/sql/* đã có sẵn các thay đổi này).
-- Chạy được trong pgAdmin (Query Tool trên DB parkgo → mở file → F5) hoặc psql -f.
--  1. gis_admin cần USAGE trên schema auth để PostgREST ép kiểu auth.staff_role (create_staff, update_staff)
--  2. api.save_space_edits: màn hình Quản trị lưu sửa/xóa không gian thẳng vào CSDL
-- =====================================================================
BEGIN;

GRANT USAGE ON SCHEMA auth TO gis_admin;

-- Lưu chỉnh sửa từ màn hình "Quản lý dữ liệu tòa nhà": đổi tên không gian + xóa thực thể, một giao dịch.
--   edits     : [{"space_id": "...", "name": "..."}]
--   deletions : mã không gian / ô đỗ cần xóa (ô đỗ xóa trước, rồi không gian của nó)
CREATE OR REPLACE FUNCTION api.save_space_edits(edits json DEFAULT '[]', deletions text[] DEFAULT '{}')
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    e json;
    d text;
    n_upd integer := 0;
    n_del integer := 0;
BEGIN
    FOR e IN SELECT * FROM json_array_elements(COALESCE(edits, '[]')) LOOP
        IF nullif(trim(e->>'name'), '') IS NULL THEN
            RAISE EXCEPTION 'Tên không gian % không được để trống', e->>'space_id' USING ERRCODE = '22023';
        END IF;
        UPDATE indoor.space SET name = trim(e->>'name') WHERE space_id = e->>'space_id';
        IF NOT FOUND THEN RAISE EXCEPTION 'Không có không gian %', e->>'space_id' USING ERRCODE = 'P0002'; END IF;
        n_upd := n_upd + 1;
    END LOOP;

    FOREACH d IN ARRAY COALESCE(deletions, '{}') LOOP
        BEGIN
            DELETE FROM indoor.parking_slot WHERE slot_id = d;
            DELETE FROM indoor.space WHERE space_id = d;
            IF NOT FOUND THEN RAISE EXCEPTION 'Không có thực thể %', d USING ERRCODE = 'P0002'; END IF;
        EXCEPTION WHEN foreign_key_violation THEN
            RAISE EXCEPTION 'Không xóa được %: đã có lịch sử gửi xe. Hãy khóa ô (BLOCKED) thay vì xóa.', d USING ERRCODE = '23503';
        END;
        n_del := n_del + 1;
    END LOOP;

    IF n_del > 0 THEN PERFORM net.refresh_slot_travel_cost(); END IF;
    RETURN json_build_object('updated', n_upd, 'deleted', n_del);
END $$;

-- Hàm mới mặc định cho PUBLIC quyền EXECUTE → thu hồi, chỉ cấp cho quản trị
REVOKE ALL ON FUNCTION api.save_space_edits(json, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api.save_space_edits(json, text[]) TO gis_admin;

COMMIT;

-- PostgREST nạp lại danh sách hàm (hoặc khởi động lại PostgREST)
NOTIFY pgrst, 'reload schema';

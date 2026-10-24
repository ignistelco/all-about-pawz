-- 20261177 — Learning Center notebook/share schema repairs (RECORD ONLY;
-- apply live via the Management API on the owner's approval, per the
-- standing schema rule. Found by the 2026-10-24 customer-tree build walk.)
--
-- 1) lms.notebook_pages.section_id carries FK notebook_pages_section_id_fk
--    referencing public.doc_sections(id) — the Help/docs article-sections
--    table. Every app reader/writer (GET + all POST actions in
--    src/app/api/customer/learn/sections/route.ts, the notebook page)
--    treats section_id as lms.notebook_sections(id), so NO notebook page
--    can ever be inserted (FK violation, swallowed by pgQuery -> the
--    learner sees "Failed to create the page"). Repoint the FK at the
--    table the app actually uses.
ALTER TABLE lms.notebook_pages DROP CONSTRAINT notebook_pages_section_id_fk;
ALTER TABLE lms.notebook_pages
  ADD CONSTRAINT notebook_pages_section_id_fk
  FOREIGN KEY (section_id) REFERENCES lms.notebook_sections(id);

-- 2) lms.shared_links resource_type CHECK omits 'note', while both app
--    ends use it: the create-link ownership map in
--    src/app/api/customer/learn/sections/route.ts accepts
--    {note, reading_list, notebook_page} and the public resolver
--    src/app/shared/[token]/page.tsx dispatches on 'note'. Sharing a
--    learner note therefore always failed the CHECK. Extend the CHECK
--    with 'note', keeping every existing allowed value.
ALTER TABLE lms.shared_links DROP CONSTRAINT shared_links_resource_type_check;
ALTER TABLE lms.shared_links ADD CONSTRAINT shared_links_resource_type_check
  CHECK (resource_type = ANY (ARRAY['notebook_page', 'reading_list',
    'media_playlist', 'file', 'folder', 'assignment', 'grade_report',
    'course', 'lesson', 'dashboard', 'note']));

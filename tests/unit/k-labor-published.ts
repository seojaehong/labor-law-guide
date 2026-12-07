// Registered names from the published k-labor@0.3.4 tarball, via stdio tools/list per group.
// Registry integrity: sha512-DkThl8xCRVdSBHXWa6iNrVYm04S6L91wQ4pMY8RjX1U6aYq5e2Q/6lRjKGRHLJzIfObknp/9qG7ICmNYvgHTAQ==
import { registerRemote } from '../../tools/k-labor/remote.mjs';

const groups: Record<string, string[]> = {
  "nhis": [
    "find_branch", "make_form"
  ],
  "popbill": [
    "popbill_status", "send_fax", "fax_result", "send_sms",
    "sms_result"
  ],
  "contract": [
    "design_contract_wage", "check_contract", "make_contract_files"
  ],
  "calc": [
    "check_ordinary_wage", "calc_wage_delay_interest", "check_contractor", "check_monthly_pay",
    "calc_childcare_reduction_pay", "check_min_wage", "calc_weekly_holiday_pay", "count_regular_workers",
    "calc_take_home_pay", "calc_notice_pay", "calc_leave_pay", "calc_severance",
    "calc_holiday_pay", "calc_pay_proration", "calc_shutdown_allowance"
  ],
  "leave": [
    "calc_attendance_rate", "calc_annual_leave", "settle_leave_on_exit"
  ],
  "tax": [
    "calc_midyear_settlement", "calc_daily_worker_tax", "calc_retirement_tax"
  ],
  "duties": [
    "list_employer_duties"
  ],
  "work-rules": [
    "list_law_revisions", "get_law_article", "compare_law_versions", "check_work_rules_revisions",
    "check_work_rules_file", "make_work_rules_report_forms"
  ],
  "nosa": [
    "assess_labor_council", "check_council_meeting", "make_labor_council_forms", "make_council_meeting_docs",
    "make_council_election_docs", "check_council_rules", "record_council_history", "export_council_vault",
    "import_council_minutes", "make_council_rules_comparison"
  ],
  "forms": [
    "list_hr_forms", "check_hr_form", "make_hr_form"
  ],
  "docs": [
    "make_hwpx_from_markdown", "edit_hwpx_text", "read_hwp_as_markdown", "fill_hwp_form",
    "patch_hwp_from_markdown", "check_prose", "check_norms", "check_semantic",
    "check_rhetoric", "check_rewrite", "stamp_exhibit_pdf"
  ],
  "office": [
    "inspect_xlsx", "extract_xlsx_rows", "fill_xlsx_template", "make_xlsx_from_spec",
    "make_meeting_pptx", "make_tbm_pptx", "make_broadcast_pptx", "make_education_pptx",
    "extract_pptx", "extract_docx", "make_docx_from_markdown", "inspect_xlsx_bytes",
    "extract_xlsx_rows_bytes", "fill_xlsx_template_bytes", "make_xlsx_from_spec_bytes", "make_meeting_pptx_bytes",
    "make_tbm_pptx_bytes", "make_broadcast_pptx_bytes", "make_education_pptx_bytes", "extract_pptx_bytes",
    "extract_docx_bytes", "make_docx_from_markdown_bytes"
  ],
  "law": [
    "search_laws", "list_law_forms", "get_article_history", "search_precedents",
    "get_precedent", "search_interpretations", "get_interpretation", "search_admin_rules",
    "get_admin_rule", "check_citations", "get_law_articles", "get_upcoming_changes",
    "verify_law_citations", "search_decisions", "get_decision", "get_three_tier_comparison",
    "get_law_hierarchy", "search_ordinances", "get_ordinance", "explain_legal_term",
    "search_articles_by_situation"
  ]
};

export function publishedCatalog() {
  const remote: string[] = [];
  registerRemote({ registerTool(name: string) { remote.push(name); } });
  return { groups, remote };
}

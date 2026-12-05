set -eu -o pipefail
export PLAYWRIGHT_JSON_OUTPUT_NAME="$PWD/qa-results.json"
project=desktop
case "$SUITE" in
  owner-actions) specs="owner-overview-actions-audit owner-recipients-audit"; grep='Owner freezes To|Owner selects approvals' ;;
  owner-data) specs="owner-management-areas project-create-people project-site-contact.browser owner-more-audit owner-time-bulk-controls"; grep='Owner replaces|Owner records external|creates, edits and deletes|assigns two people|project contact shows|Owner audits approved' ;;
  crew) specs="crew-draft-management crew-leader-time crew-expense-intake worker-chief-workflow worker-expense-entry-navigation technical-report-work-date report-role-warning-browser new-project-settings"; grep='crew chief edits|chief records a worker expense|owner grants project crew|Worker and crew permissions|worker keeps the linked project|technical report detail displays|Worker draft deletion warning and Draft actions at desktop|Owner copies commercial settings' ;;
  roles) specs="back-office-owner-proposal"; grep="finance becomes back office" ;;
  business) specs="project-historical-overtime"; grep="Owner previews and confirms historical overtime" ;;
  mobile) project=phone-390; specs="report-role-warning-browser project-billing-setup"; grep="Worker draft deletion warning and Draft actions at phone-390|owner configures one or two customer invoices" ;;
  email) specs="invoice-email invoice-draft-preview-pdf"; grep="Finance queues a PDF email|draft PDF contains" ;;
  pair) specs="owner-pair-audit"; grep="Owner reviews and sends both" ;;
  privacy) specs="owner-management-areas owner-more-audit private-finance-document"; grep="Owner management areas load|Owner reviews current register filters|Owner uploads financial evidence" ;;
  *) exit 2 ;;
esac
if [[ "$SUITE" == crew ]];then pnpm exec vitest run tests/integration/new-project-settings.test.ts;fi
files=()
for spec in $specs;do files+=("tests/e2e/$spec.spec.ts");done
pnpm exec playwright test -c playwright.acceptance.portal.ts --workers=1 --project="$project" --reporter=list,json --output="$PWD/qa-traces" "${files[@]}" --grep "$grep" | tee qa-report.log

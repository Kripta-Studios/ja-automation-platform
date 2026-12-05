set -eu -o pipefail
export PLAYWRIGHT_JSON_OUTPUT_NAME="$PWD/qa-results.json"
case "$SUITE" in
  owner-actions) specs="owner-overview-actions-audit owner-recipients-audit"; grep='Owner freezes To|Owner selects approvals' ;;
  owner-data) specs="owner-management-areas project-create-people project-site-contact.browser owner-more-audit owner-time-bulk-controls"; grep='Owner replaces|Owner records external|creates, edits and deletes|assigns two people|project contact shows|Owner audits approved' ;;
  crew) specs="crew-draft-management crew-leader-time crew-expense-intake worker-chief-workflow worker-expense-entry-navigation technical-report-work-date report-role-warning-browser"; grep='crew chief edits|chief records a worker expense|owner grants project crew|Worker and crew permissions|worker keeps the linked project|technical report detail displays|Worker draft deletion warning and Draft actions at desktop' ;;
  *) exit 2 ;;
esac
files=()
for spec in $specs;do files+=("tests/e2e/$spec.spec.ts");done
pnpm exec playwright test -c playwright.acceptance.portal.ts --workers=1 --project=desktop --reporter=list,json --output="$PWD/qa-traces" "${files[@]}" --grep "$grep" | tee qa-report.log

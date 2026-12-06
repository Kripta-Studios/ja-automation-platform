# Baseline element audit ledger

The archived deployed-image census covers a synthetic tenant with Owner, Worker and Crew Chief sessions. Each of its 32,990 element observations has a ledger row. The original role, route, state, selector, label, expected behavior, click flag and observed outcome are retained.

- **elements.csv.gz** contains every observation, its functional area, its disposition and the check needed to establish its meaning or behavior.
- **unresolved.csv.gz** lists every row without a directly verified action outcome. This includes informational text for which reading in context may be sufficient. It also includes disabled controls whose disabled state was observed.
- **summary.json** contains the input checksum, counts by area and disposition, and the number of repeated observations.
- Rebuild from the repository root with `python scripts/build-role-ui-baseline-ledger.py`. The script reads the archived CSV and makes no network requests.

## Reading an observation

Find the role and route, then search the label and context. Use the element ID to join the two CSV files or look up a related row. The observed field records the exact outcome. A successful disclosure verifies that the panel opened. Checking a figure inside the panel requires a separate reconciliation. No cross-role or cross-route interaction credit is assigned.

The equivalentClickId and nearbyControls fields preserve the census's suggested related actions. linkedEvidenceIds contains their resolvable element IDs. enclosingActionId points to a recorded action with the matching selector in the same role, route and state when present. A neighboring invoice link or an action with an equivalent destination still needs checking against the intended source and filter.

sameControlFirst groups possible repeats by role, route family, selector, kind, tag, input type, context, displayed label, destination, disabled state and expanded state. Named project, client and invoice detail routes share a route family. Identical navigation items under the portal-navigation and account-menu containers can recur on any screen. Grouping supports investigation. Each row keeps its own test outcome.

## What was observed

The census recorded 1,002 direct action outcomes. Another 91 actions were attempted without a verified result. A further 5,026 unclicked actions shared a destination with another control. The unresolved list retains both categories. It also retains all 1,147 amount, duration and calculation observations for source-level verification. This baseline does not attest to changes or browser runs made after collection.

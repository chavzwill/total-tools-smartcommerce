# SmartCommerce 2040: product standard

The aim is not a futuristic skin. The site should let customers solve work in fewer steps using authoritative commerce data, understandable guidance and reliable actions. These criteria are product targets, not claims about the future or measured current production performance.

## Experience principles
- A single entry surface accepts a task description or exact catalogue search. Users explicitly choose the mode; no silent intent redirect on this surface. Service entry points remain accessible without AI.
- Text, image and future voice/other modalities must transfer the actual input, not pretend to accept it. An image is handed off in memory to the existing match workflow and never added to a URL or persistent browser storage.
- Work can be refined without losing its context. A newer request supersedes prior requests; a branch switch recomputes the last submitted task, not unsubmitted text; a reset clears the task context.
- Evidence precedes actions: do not sell on preview data, unverified tax, ambiguous visual matches or unverified stock. Provider outage is not out-of-stock.
- User remains in control of real-world commitments: no background purchases, settlement, reservations or external submissions without explicit authorization.
- Preserve Total Tools identity, approved navigation and service journeys. Avoid motion that competes with the task or requires a powerful device.

## Delivery gates (targets)
| Gate | Target |
| --- | --- |
| Interaction | Task modes preserve text verbatim; direct paths for buy/rent/repair/commercial/parts; retry and new task are explicit. |
| Reliability | Superseded results cannot restore old actions; repeated and concurrent requests safe; stale or missing POS evidence fails closed. |
| Accessibility | Responsive 320–1920 px; no unintended overflow; keyboard operation; visible focus; 44 px task controls; WCAG 2.2 AA review. |
| Speed | LCP <= 2.5 s, INP <= 200 ms, CLS <= 0.1 at p75 on measured mobile traffic; low-bandwidth testing; no autoplay. |
| Business | Actual POS data; authoritative reservation, branch prices, approved payment/fulfillment; merchant acceptance on a live read-only test first. |
| Continuity | Future authenticated task workspace across web/mobile without exposing private prompts or media; explicit persistence and deletion controls. |

## Initial implementation
Stable purpose-led homepage, exact catalogue/guided routes, single-use photo handoff, current-task indication, fresh result/retry/reset handling and branch refresh, purchase gates. Existing service workflows are not substituted with mock actions.

## Remaining work
- Responsive visual/interaction and accessibility acceptance; field performance measurement.
- Verified live POS, payments, inventory reservation and fulfillment (not enabled by this design change).
- Project-level task lists with auditable estimates, stock substitution and authorized checkout; account-scoped opt-in continuity, multimodal inputs with real capability checks, business approval and mobile parity.

## Visual and interaction direction (2026-12-29)
A premium, human-scale hardware retailer rather than a sci-fi dashboard. Real Caribbean project photography, deliberate white space, warm forest green, Total Tools yellow, large editorial typography and a clear hierarchy of project actions. The homepage removes rotating promos and redundant search surfaces; product search remains directly available with an explicit mode. A compact workspace shell keeps the editable brief and provider-backed results visible. Users can enter timing, preferred path, budget (JMD), and measurements, then explicitly save/resume/remove the brief on their own device. Provider errors preserve the brief and offer retry/direct browse; guided help no longer floats over account/cart.

The direction extrapolates observable industry developments, not guarantees: Home Depot AI project guidance and shopping context, Lowe's Mylow advice, on-device inference on capable browsers, and interoperable commerce protocols. Future releases should add purchase/rent/repair comparisons with verified landed cost and availability, calibrated photo/measurement support, editable material schedules, account-scoped cross-device continuity and explicitly authorized workflow handoffs. Avoid invented product facts, hidden automation, slow immersive gimmicks, and invasive personalization.

A standalone visual review uses only the production-built frontend in disconnected preview mode; sample catalogue/rental data is not authoritative, no POS or payment connection is present, and no real information should be submitted. The actual integration remains in the original repository.

# Initial Data Model

This is a conceptual model for the first implementation. It is not yet a deployed database schema.

## SourcingBrief
- id
- title
- businessNeed
- scope
- requirements
- targetDate
- evaluationCriteria
- status

## Supplier
- id
- name
- summary
- capabilities
- certifications
- evidenceItems
- riskNotes

## SupplierEvaluation
- id
- sourcingBriefId
- supplierId
- criteriaScores
- weightedScore
- strengths
- gaps
- evaluatorNotes

## RFQ
- id
- sourcingBriefId
- issueDate
- responseDeadline
- lineItems
- terms
- status

## Quotation
- id
- rfqId
- supplierId
- currency
- linePrices
- freight
- duties
- otherCosts
- technicalResponses
- validityDate

## ApprovalDecision
- id
- sourcingBriefId
- recommendedSupplierId
- selectedSupplierId
- decision
- rationale
- approver
- decisionDate

## Data rules
- Use synthetic records in development and demos.
- Keep monetary values with an explicit currency code.
- Do not compare unlike currencies without a documented conversion rate and date.
- Show calculation inputs and formulas.
- Treat scores as decision support, not automatic supplier selection.
- Require a human decision for final approval.

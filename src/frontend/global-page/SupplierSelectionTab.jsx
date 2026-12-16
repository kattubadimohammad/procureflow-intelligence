import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  DynamicTable,
  EmptyState,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  RadioGroup,
  RequiredAsterisk,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Tag,
  Text,
  TextArea
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  DECISION_ACTIONS,
  MIN_JUSTIFICATION_LENGTH,
  buildApprovalConfirmationSummary
} from '../../domain/supplier-selection.js';

function getDecisionAppearance(decision) {
  switch (decision) {
    case 'Approved':
      return 'success';
    case 'Rejected':
      return 'removed';
    case 'Clarification Requested':
      return 'moved';
    default:
      return 'default';
  }
}

function getRfqAppearance(status) {
  if (status === 'Issued') return 'success';
  if (status === 'Approved for Issue') return 'inprogress';
  if (status === 'Ready for Review') return 'moved';
  return 'default';
}

function formatOptionalCost(currency, value) {
  if (value === null || value === undefined) {
    return 'Not Provided';
  }
  return `${currency} ${value}`;
}

function extractValue(eventOrValue) {
  if (typeof eventOrValue === 'string') {
    return eventOrValue;
  }
  return eventOrValue?.target?.value ?? '';
}

/**
 * Module 6 UI Kit panel: Human Approval & Supplier Selection.
 * Aggregates shortlisted suppliers, Module 2 eligibility, Module 3 evaluations,
 * Module 4 RFQs, Module 5 quotations (with deviations, risk flags, and
 * currency-safe summaries), explicit human decision controls, and append-only
 * audit history.
 */
const SupplierSelectionTab = ({ briefs, defaultBriefId }) => {
  const [activeBriefId, setActiveBriefId] = useState(defaultBriefId || '');
  const [workspace, setWorkspace] = useState({
    brief: null,
    candidates: [],
    currencyAnalysis: null,
    activeSelection: null,
    auditHistory: []
  });
  const [isLoading, setIsLoading] = useState(false);

  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [decisionAction, setDecisionAction] = useState('Request Clarification');
  const [justification, setJustification] = useState('');
  const [humanConfirmed, setHumanConfirmed] = useState(false);
  const [riskAcknowledged, setRiskAcknowledged] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);

  const [reopenJustification, setReopenJustification] = useState('');
  const [reopenConfirmed, setReopenConfirmed] = useState(false);
  const [isReopening, setIsReopening] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    if (!activeBriefId && defaultBriefId) {
      setActiveBriefId(defaultBriefId);
    }
  }, [defaultBriefId, activeBriefId]);

  const loadWorkspace = async (briefId) => {
    if (!briefId) {
      setWorkspace({
        brief: null,
        candidates: [],
        currencyAnalysis: null,
        activeSelection: null,
        auditHistory: []
      });
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await invoke('getSelectionWorkspace', { briefId });
      if (!response?.ok) {
        setErrorMessage(
          response?.error || 'Unable to load human approval and selection workspace.'
        );
        return;
      }

      const candidates = Array.isArray(response.candidates) ? response.candidates : [];
      setWorkspace({
        brief: response.brief || null,
        candidates,
        currencyAnalysis: response.currencyAnalysis || null,
        activeSelection: response.activeSelection || null,
        auditHistory: Array.isArray(response.auditHistory) ? response.auditHistory : []
      });

      if (candidates.length > 0) {
        setSelectedSupplierId((prev) =>
          candidates.some((c) => c.supplier.id === prev) ? prev : candidates[0].supplier.id
        );
      } else {
        setSelectedSupplierId('');
      }
    } catch (error) {
      setErrorMessage('Unexpected error while loading selection workspace.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspace(activeBriefId);
  }, [activeBriefId]);

  const selectedCandidate =
    workspace.candidates.find((c) => c.supplier.id === selectedSupplierId) || null;

  const approvalSummary = buildApprovalConfirmationSummary(selectedCandidate, {
    humanConfirmed,
    justification,
    riskAcknowledged
  });

  useEffect(() => {
    setJustification('');
    setHumanConfirmed(false);
    setRiskAcknowledged(false);
    setReopenJustification('');
    setReopenConfirmed(false);
    setFieldErrors({});
    setIsApproveModalOpen(false);
    if (selectedCandidate?.governance?.eligibleForApproval) {
      setDecisionAction('Approve Selection');
    } else {
      setDecisionAction('Request Clarification');
    }
  }, [selectedSupplierId, selectedCandidate?.currentDecision?.decision]);

  const executeDecisionSubmit = async () => {
    if (!activeBriefId || !selectedCandidate) {
      setErrorMessage('Select a shortlisted supplier first.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');
    setFieldErrors({});

    try {
      const response = await invoke('submitSupplierDecision', {
        briefId: activeBriefId,
        supplierId: selectedCandidate.supplier.id,
        action: decisionAction,
        justification,
        humanConfirmed
      });

      if (!response?.ok) {
        if (response?.errors) {
          setFieldErrors(response.errors);
        }
        setErrorMessage(
          response?.error || 'Decision could not be recorded due to governance rules.'
        );
        return;
      }

      setIsApproveModalOpen(false);
      setRiskAcknowledged(false);
      setSuccessMessage(
        `Recorded "${decisionAction}" for ${selectedCandidate.supplier.name} (${response.decisionRecord.decision}).`
      );
      await loadWorkspace(activeBriefId);
    } catch (error) {
      setErrorMessage('Unexpected error while submitting supplier decision.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDecisionButtonClick = () => {
    setErrorMessage('');
    setFieldErrors({});

    if (humanConfirmed !== true) {
      setFieldErrors({
        humanConfirmed:
          'Explicit human confirmation is required before recording any supplier decision.'
      });
      return;
    }
    if (String(justification || '').trim().length < MIN_JUSTIFICATION_LENGTH) {
      setFieldErrors({
        justification: `Justification is required and must be at least ${MIN_JUSTIFICATION_LENGTH} characters.`
      });
      return;
    }

    if (decisionAction === 'Approve Selection') {
      if (!selectedCandidate?.governance?.eligibleForApproval) {
        setErrorMessage(
          selectedCandidate?.governance?.blockingReasons?.[0] ||
            'Supplier does not meet all governance gates for approval.'
        );
        return;
      }
      setRiskAcknowledged(false);
      setIsApproveModalOpen(true);
      return;
    }

    executeDecisionSubmit();
  };

  const handleReopenDecision = async () => {
    if (!activeBriefId || !selectedCandidate) {
      return;
    }

    setIsReopening(true);
    setErrorMessage('');
    setSuccessMessage('');
    setFieldErrors({});

    try {
      const response = await invoke('reopenSupplierDecision', {
        briefId: activeBriefId,
        supplierId: selectedCandidate.supplier.id,
        justification: reopenJustification,
        humanConfirmed: reopenConfirmed
      });

      if (!response?.ok) {
        if (response?.errors) {
          setFieldErrors(response.errors);
        }
        setErrorMessage(response?.error || 'Unable to reopen supplier decision.');
        return;
      }

      setSuccessMessage(
        `Reopened decision for ${selectedCandidate.supplier.name} back to Pending. Audit history preserved.`
      );
      await loadWorkspace(activeBriefId);
    } catch (error) {
      setErrorMessage('Unexpected error while reopening supplier decision.');
    } finally {
      setIsReopening(false);
    }
  };

  const briefOptions = (briefs || []).map((b) => ({
    label: `${b.id} — ${b.title}`,
    value: b.id
  }));

  const candidateTableHead = {
    cells: [
      { key: 'supplier', content: 'Shortlisted Supplier' },
      { key: 'eligibility', content: 'Eligibility' },
      { key: 'evaluation', content: 'Evaluation' },
      { key: 'rfq', content: 'RFQ Status' },
      { key: 'quotation', content: 'Total Quoted Cost' },
      { key: 'decision', content: 'Decision State' },
      { key: 'action', content: 'Action' }
    ]
  };

  const candidateTableRows = workspace.candidates.map((c) => ({
    key: c.supplier.id,
    cells: [
      {
        key: 'supplier',
        content: (
          <Stack space="space.050">
            <Text><Strong>{c.supplier.name}</Strong></Text>
            <Tag text="Synthetic Demo" color="grey" />
          </Stack>
        )
      },
      {
        key: 'eligibility',
        content: (
          <Lozenge appearance={c.eligibilityPassed ? 'success' : 'removed'}>
            {c.eligibilityPassed ? 'Eligible' : 'Ineligible'}
          </Lozenge>
        )
      },
      {
        key: 'evaluation',
        content: c.evaluation ? (
          <Text>
            {c.evaluation.status}{' '}
            {c.evaluation.weightedScore !== null ? `(${c.evaluation.weightedScore}/100)` : ''}
          </Text>
        ) : (
          <Text>Not Started</Text>
        )
      },
      {
        key: 'rfq',
        content: c.rfq ? (
          <Lozenge appearance={getRfqAppearance(c.rfq.status)}>{c.rfq.status}</Lozenge>
        ) : (
          <Text>Not Created</Text>
        )
      },
      {
        key: 'quotation',
        content: c.quotation ? (
          <Text><Strong>{c.quotation.currency} {c.quotation.totalQuotedCost}</Strong></Text>
        ) : (
          <Text>Not Provided</Text>
        )
      },
      {
        key: 'decision',
        content: (
          <Lozenge appearance={getDecisionAppearance(c.currentDecision?.decision)}>
            {c.currentDecision?.decision || 'Pending'}
          </Lozenge>
        )
      },
      {
        key: 'action',
        content: (
          <Button
            appearance={selectedSupplierId === c.supplier.id ? 'primary' : 'subtle'}
            onClick={() => setSelectedSupplierId(c.supplier.id)}
          >
            {selectedSupplierId === c.supplier.id ? 'Reviewing' : 'Review'}
          </Button>
        )
      }
    ]
  }));

  const auditTableHead = {
    cells: [
      { key: 'timestamp', content: 'Timestamp' },
      { key: 'supplier', content: 'Supplier' },
      { key: 'action', content: 'Action' },
      { key: 'transition', content: 'Transition' },
      { key: 'maker', content: 'Decision-Maker' },
      { key: 'justification', content: 'Justification' }
    ]
  };

  const auditTableRows = (workspace.auditHistory || []).map((entry) => ({
    key: entry.decisionId || entry.id,
    cells: [
      { key: 'timestamp', content: <Text>{entry.timestamp}</Text> },
      { key: 'supplier', content: <Text><Strong>{entry.supplierName}</Strong></Text> },
      { key: 'action', content: <Text>{entry.action}</Text> },
      {
        key: 'transition',
        content: (
          <Inline space="space.050" alignBlock="center">
            <Lozenge appearance={getDecisionAppearance(entry.previousDecision)}>
              {entry.previousDecision}
            </Lozenge>
            <Text>→</Text>
            <Lozenge appearance={getDecisionAppearance(entry.newDecision)}>
              {entry.newDecision}
            </Lozenge>
          </Inline>
        )
      },
      { key: 'maker', content: <Text>{entry.decisionMaker || 'Not Provided'}</Text> },
      { key: 'justification', content: <Text>{entry.justification}</Text> }
    ]
  }));

  const currentDecisionState = selectedCandidate?.currentDecision?.decision || 'Pending';
  const isLockedState =
    currentDecisionState === 'Approved' || currentDecisionState === 'Rejected';

  const actionOptions = DECISION_ACTIONS.map((act) => ({
    name: 'decisionAction',
    value: act,
    label:
      act === 'Approve Selection' && !selectedCandidate?.governance?.eligibleForApproval
        ? 'Approve Selection (Blocked by Governance Gates)'
        : act,
    isDisabled:
      act === 'Approve Selection' && !selectedCandidate?.governance?.eligibleForApproval
  }));

  return (
    <Box paddingBlockStart="space.200">
      <Stack space="space.250">
        <SectionMessage appearance="information" title="Module 6 — Human Approval & Supplier Selection">
          <Text>
            Final supplier selection always requires explicit human confirmation and documented
            justification. Suppliers cannot be auto-selected or auto-approved, and all decisions are
            recorded in an append-only audit trail.
          </Text>
        </SectionMessage>

        {/* Sourcing Brief Selector */}
        <Box padding="space.200" backgroundColor="color.background.neutral">
          <Inline space="space.200" alignBlock="end">
            <Stack space="space.050">
              <Label labelFor="selection-brief-select">Sourcing Brief</Label>
              <Select
                inputId="selection-brief-select"
                options={briefOptions}
                value={briefOptions.find((o) => o.value === activeBriefId) || null}
                placeholder="Select a Sourcing Brief..."
                onChange={(opt) => setActiveBriefId(opt?.value || '')}
              />
            </Stack>
            <Button
              appearance="subtle"
              onClick={() => loadWorkspace(activeBriefId)}
              isDisabled={!activeBriefId || isLoading}
            >
              Refresh Workspace
            </Button>
          </Inline>
        </Box>

        {errorMessage ? (
          <SectionMessage appearance="error" title="Governance or Validation Error">
            <Text>{errorMessage}</Text>
          </SectionMessage>
        ) : null}

        {successMessage ? (
          <SectionMessage appearance="success" title="Decision Recorded">
            <Text>{successMessage}</Text>
          </SectionMessage>
        ) : null}

        {!activeBriefId ? (
          <EmptyState
            header="Select a Sourcing Brief"
            description="Choose a Sourcing Brief above to review shortlisted suppliers, governance gates, and submit human selection decisions."
          />
        ) : isLoading ? (
          <Inline space="space.150" alignBlock="center">
            <Spinner size="medium" />
            <Text>Loading Module 6 approval &amp; selection workspace...</Text>
          </Inline>
        ) : (
          <Stack space="space.300">
            {/* Active Approved Selection Banner */}
            {workspace.activeSelection ? (
              <SectionMessage appearance="success" title="Active Approved Supplier Selection">
                <Text>
                  <Strong>{workspace.activeSelection.supplierName}</Strong> ({workspace.activeSelection.supplierId})
                  {' '}is Approved for this Sourcing Brief (Decision ID: {workspace.activeSelection.decisionId},
                  Decided By: {workspace.activeSelection.decisionMaker}, At: {workspace.activeSelection.decidedAt}).
                </Text>
                <Text>Justification: {workspace.activeSelection.justification}</Text>
              </SectionMessage>
            ) : (
              <SectionMessage appearance="warning" title="No Final Supplier Approved Yet">
                <Text>
                  This Sourcing Brief does not have an Approved supplier selection yet.
                </Text>
              </SectionMessage>
            )}

            {/* Mixed-Currency & Currency-Specific Comparison Summary */}
            {workspace.currencyAnalysis?.hasMixedCurrencies ? (
              <SectionMessage appearance="warning" title="Mixed Currencies — Cross-Currency Ranking Blocked">
                <Text>{workspace.currencyAnalysis.explanation}</Text>
              </SectionMessage>
            ) : workspace.currencyAnalysis?.explanation ? (
              <SectionMessage appearance="information" title="Currency-Specific Quotation Summary">
                <Text>{workspace.currencyAnalysis.explanation}</Text>
              </SectionMessage>
            ) : null}

            {/* A. Shortlisted Supplier Candidates Table */}
            <Stack space="space.150">
              <Heading size="medium">1. Shortlisted Suppliers &amp; Governance Readiness</Heading>
              {workspace.candidates.length === 0 ? (
                <EmptyState
                  header="No Shortlisted Suppliers"
                  description="Shortlist suppliers in Module 2 (Supplier Discovery) before making selection decisions."
                />
              ) : (
                <DynamicTable
                  head={candidateTableHead}
                  rows={candidateTableRows}
                  rowsPerPage={10}
                />
              )}
            </Stack>

            {/* B & C. Selected Supplier Governance Inspection + Human Decision Form */}
            {selectedCandidate ? (
              <Box padding="space.200" backgroundColor="color.background.neutral">
                <Stack space="space.200">
                  <Inline spread="space-between" alignBlock="center">
                    <Heading size="medium">
                      2. Governance Review &amp; Human Decision: {selectedCandidate.supplier.name}
                    </Heading>
                    <Lozenge appearance={getDecisionAppearance(currentDecisionState)}>
                      Current State: {currentDecisionState}
                    </Lozenge>
                  </Inline>

                  {/* Blocking Reasons */}
                  {!selectedCandidate.governance.eligibleForApproval ? (
                    <SectionMessage
                      appearance="warning"
                      title="Final Approval Blocked — Governance Requirements Not Met"
                    >
                      <List type="unordered">
                        {selectedCandidate.governance.blockingReasons.map((reason, idx) => (
                          <ListItem key={idx}>{reason}</ListItem>
                        ))}
                      </List>
                    </SectionMessage>
                  ) : (
                    <SectionMessage appearance="success" title="All Approval Governance Gates Passed">
                      <Text>
                        Supplier is shortlisted, eligible, has a Completed evaluation, an Issued RFQ,
                        and a linked quotation. Ready for explicit human decision.
                      </Text>
                    </SectionMessage>
                  )}

                  {/* Commercial & Quotation Transparency */}
                  {selectedCandidate.quotation ? (
                    <Stack space="space.100">
                      <Heading size="small">Commercial Quotation &amp; Deviations</Heading>
                      <Text>
                        <Strong>Quotation ID:</Strong> {selectedCandidate.quotation.id} |{' '}
                        <Strong>Unit Price:</Strong> {selectedCandidate.quotation.currency}{' '}
                        {selectedCandidate.quotation.unitPrice} × {selectedCandidate.quotation.quantity} ={' '}
                        {selectedCandidate.quotation.currency} {selectedCandidate.quotation.extendedPrice} |{' '}
                        <Strong>Total Quoted Cost:</Strong> {selectedCandidate.quotation.currency}{' '}
                        {selectedCandidate.quotation.totalQuotedCost}
                      </Text>
                      <Text>
                        <Strong>Freight:</Strong>{' '}
                        {formatOptionalCost(
                          selectedCandidate.quotation.currency,
                          selectedCandidate.quotation.freightCost
                        )}{' '}
                        | <Strong>Duties:</Strong>{' '}
                        {formatOptionalCost(
                          selectedCandidate.quotation.currency,
                          selectedCandidate.quotation.dutiesCost
                        )}{' '}
                        | <Strong>Other Costs:</Strong>{' '}
                        {formatOptionalCost(
                          selectedCandidate.quotation.currency,
                          selectedCandidate.quotation.otherCosts
                        )}{' '}
                        | <Strong>Lead Time:</Strong>{' '}
                        {selectedCandidate.quotation.leadTimeDays !== null
                          ? `${selectedCandidate.quotation.leadTimeDays} days`
                          : 'Not Provided'}
                      </Text>
                      <Text>
                        <Strong>Payment Terms:</Strong> {selectedCandidate.quotation.paymentTerms} |{' '}
                        <Strong>Shipping Terms:</Strong> {selectedCandidate.quotation.shippingTerms} |{' '}
                        <Strong>Technical Compliance:</Strong>{' '}
                        {selectedCandidate.quotation.technicalCompliance}
                      </Text>

                      <Text><Strong>RFQ Deviations:</Strong></Text>
                      {selectedCandidate.quotation.deviations.length > 0 ? (
                        <List type="unordered">
                          {selectedCandidate.quotation.deviations.map((d, idx) => (
                            <ListItem key={idx}>{d}</ListItem>
                          ))}
                        </List>
                      ) : (
                        <Text>None detected.</Text>
                      )}

                      <Text><Strong>Commercial Risk &amp; Missing Info Flags:</Strong></Text>
                      {selectedCandidate.quotation.riskFlags.length > 0 ? (
                        <List type="unordered">
                          {selectedCandidate.quotation.riskFlags.map((r, idx) => (
                            <ListItem key={idx}>{r}</ListItem>
                          ))}
                        </List>
                      ) : (
                        <Text>None flagged.</Text>
                      )}
                    </Stack>
                  ) : (
                    <Text>
                      <Strong>Quotation:</Strong> Not Provided (no linked quotation recorded in Module 5).
                    </Text>
                  )}

                  {/* Decision Submission OR Reopen Flow */}
                  {isLockedState ? (
                    <Stack space="space.150">
                      <SectionMessage
                        appearance="information"
                        title={`Decision is Currently ${currentDecisionState}`}
                      >
                        <Text>
                          Recorded Decision: {selectedCandidate.currentDecision.decision} by{' '}
                          {selectedCandidate.currentDecision.decisionMaker} at{' '}
                          {selectedCandidate.currentDecision.decidedAt}.
                        </Text>
                        <Text>
                          Justification: {selectedCandidate.currentDecision.justification}
                        </Text>
                      </SectionMessage>

                      <Heading size="small">Reopen Decision for Correction</Heading>
                      <Stack space="space.050">
                        <Label labelFor="reopen-justification">
                          Reopen Justification (min {MIN_JUSTIFICATION_LENGTH} chars) <RequiredAsterisk />
                        </Label>
                        <TextArea
                          id="reopen-justification"
                          value={reopenJustification}
                          placeholder="Explain why this Approved/Rejected decision is being reopened..."
                          onChange={(e) => setReopenJustification(extractValue(e))}
                        />
                        {fieldErrors.justification ? (
                          <ErrorMessage>{fieldErrors.justification}</ErrorMessage>
                        ) : null}
                      </Stack>

                      <Checkbox
                        isChecked={reopenConfirmed}
                        label="I explicitly confirm reopening this decision. All prior audit entries will remain preserved."
                        onChange={(e) => setReopenConfirmed(Boolean(e?.target?.checked))}
                      />
                      {fieldErrors.humanConfirmed ? (
                        <ErrorMessage>{fieldErrors.humanConfirmed}</ErrorMessage>
                      ) : null}

                      <ButtonGroup>
                        <LoadingButton
                          appearance="warning"
                          isLoading={isReopening}
                          onClick={handleReopenDecision}
                        >
                          Reopen Decision
                        </LoadingButton>
                      </ButtonGroup>
                    </Stack>
                  ) : (
                    <Stack space="space.150">
                      <Heading size="small">Record Human Decision</Heading>

                      <Stack space="space.050">
                        <Label labelFor="decision-action-group">
                          Decision Action <RequiredAsterisk />
                        </Label>
                        <RadioGroup
                          id="decision-action-group"
                          name="decisionAction"
                          options={actionOptions}
                          value={decisionAction}
                          onChange={(e) => setDecisionAction(extractValue(e))}
                        />
                      </Stack>

                      <Stack space="space.050">
                        <Label labelFor="decision-justification">
                          Documented Justification (min {MIN_JUSTIFICATION_LENGTH} chars) <RequiredAsterisk />
                        </Label>
                        <TextArea
                          id="decision-justification"
                          value={justification}
                          placeholder="Provide objective procurement rationale referencing evaluation score, quotation terms, deviations, or risks..."
                          onChange={(e) => setJustification(extractValue(e))}
                        />
                        <HelperMessage>
                          Every decision and justification is permanently logged in the Module 6 audit trail.
                        </HelperMessage>
                        {fieldErrors.justification ? (
                          <ErrorMessage>{fieldErrors.justification}</ErrorMessage>
                        ) : null}
                      </Stack>

                      <Checkbox
                        isChecked={humanConfirmed}
                        label="I confirm this is a deliberate human procurement decision and take responsibility for recording it."
                        onChange={(e) => setHumanConfirmed(Boolean(e?.target?.checked))}
                      />
                      {fieldErrors.humanConfirmed ? (
                        <ErrorMessage>{fieldErrors.humanConfirmed}</ErrorMessage>
                      ) : null}

                      <ButtonGroup>
                        <LoadingButton
                          appearance="primary"
                          isLoading={isSubmitting}
                          isDisabled={
                            decisionAction === 'Approve Selection' &&
                            !selectedCandidate.governance.eligibleForApproval
                          }
                          onClick={handleDecisionButtonClick}
                        >
                          {decisionAction}
                        </LoadingButton>
                      </ButtonGroup>
                    </Stack>
                  )}
                </Stack>
              </Box>
            ) : null}

            {/* D. Immutable Audit History */}
            <Stack space="space.150">
              <Heading size="medium">3. Immutable Decision Audit History</Heading>
              {auditTableRows.length === 0 ? (
                <Text>No selection decisions have been recorded for this Sourcing Brief yet.</Text>
              ) : (
                <DynamicTable
                  head={auditTableHead}
                  rows={auditTableRows}
                  rowsPerPage={10}
                />
              )}
            </Stack>
          </Stack>
        )}

        {/* Explicit Final Approval Confirmation Modal */}
        <ModalTransition>
          {isApproveModalOpen && selectedCandidate ? (
            <Modal
              onClose={() => {
                setIsApproveModalOpen(false);
                setRiskAcknowledged(false);
              }}
            >
              <ModalHeader>
                <ModalTitle>Confirm Final Supplier Selection</ModalTitle>
              </ModalHeader>
              <ModalBody>
                <Stack space="space.150">
                  <Text>
                    You are about to record <Strong>Approve Selection</Strong> for{' '}
                    <Strong>{selectedCandidate.supplier.name}</Strong> ({selectedCandidate.supplier.id})
                    on Sourcing Brief <Strong>{activeBriefId}</Strong>.
                  </Text>
                  <Text>
                    <Strong>Justification:</Strong> {justification}
                  </Text>

                  {approvalSummary.hasMissingLandedCosts ? (
                    <SectionMessage
                      appearance="warning"
                      title="Missing Landed-Cost Components"
                    >
                      <Text>
                        Missing landed-cost components:{' '}
                        <Strong>
                          {approvalSummary.missingLandedCostComponents.join(', ')}
                        </Strong>{' '}
                        (Not Provided).
                      </Text>
                      {approvalSummary.quotedAmountNotice ? (
                        <Text>
                          <Strong>{approvalSummary.quotedAmountNotice}</Strong>
                        </Text>
                      ) : null}
                    </SectionMessage>
                  ) : null}

                  {approvalSummary.deviations.length > 0 ? (
                    <SectionMessage appearance="warning" title="RFQ Deviations">
                      <List type="unordered">
                        {approvalSummary.deviations.map((deviation, idx) => (
                          <ListItem key={idx}>{deviation}</ListItem>
                        ))}
                      </List>
                    </SectionMessage>
                  ) : null}

                  {approvalSummary.riskFlags.length > 0 ? (
                    <SectionMessage appearance="warning" title="Commercial Risk Flags">
                      <List type="unordered">
                        {approvalSummary.riskFlags.map((flag, idx) => (
                          <ListItem key={idx}>{flag}</ListItem>
                        ))}
                      </List>
                    </SectionMessage>
                  ) : null}

                  {approvalSummary.requiresRiskAcknowledgement ? (
                    <Checkbox
                      isChecked={riskAcknowledged}
                      label="I have reviewed and accept the documented commercial risks and missing cost information for this supplier selection."
                      onChange={(e) => setRiskAcknowledged(Boolean(e?.target?.checked))}
                    />
                  ) : null}

                  <Text>
                    This locks final selection on this Sourcing Brief against competing approvals
                    unless explicitly reopened with a documented audit entry.
                  </Text>
                </Stack>
              </ModalBody>
              <ModalFooter>
                <ButtonGroup>
                  <Button
                    appearance="subtle"
                    onClick={() => {
                      setIsApproveModalOpen(false);
                      setRiskAcknowledged(false);
                    }}
                    isDisabled={isSubmitting}
                  >
                    Cancel
                  </Button>
                  <LoadingButton
                    appearance="primary"
                    isLoading={isSubmitting}
                    isDisabled={isSubmitting || !approvalSummary.canConfirmFinalApproval}
                    onClick={executeDecisionSubmit}
                  >
                    Confirm Final Approval
                  </LoadingButton>
                </ButtonGroup>
              </ModalFooter>
            </Modal>
          ) : null}
        </ModalTransition>
      </Stack>
    </Box>
  );
};

export default SupplierSelectionTab;

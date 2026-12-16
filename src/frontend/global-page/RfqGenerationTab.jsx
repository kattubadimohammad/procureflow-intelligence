import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  CodeBlock,
  DatePicker,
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
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  TextArea,
  Textfield
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  extractBriefCertifications,
  extractQuantityAndUnit,
  formatRfqDocumentText
} from '../../domain/rfq-generation.js';

function extractValue(eventOrValue) {
  if (typeof eventOrValue === 'string') {
    return eventOrValue;
  }
  return eventOrValue?.target?.value ?? '';
}

function getRfqStatusAppearance(status) {
  switch (status) {
    case 'Issued':
      return 'success';
    case 'Approved for Issue':
      return 'inprogress';
    case 'Ready for Review':
      return 'moved';
    default:
      return 'default';
  }
}

const INITIAL_RFQ_FORM = {
  quantity: '',
  unitOfMeasure: '',
  requiredCertifications: '',
  deliveryRequirements: '',
  targetDate: '',
  quotationValidityPeriod: '',
  paymentTerms: '',
  shippingTerms: '',
  responseDeadline: '',
  buyerInstructions: ''
};

/**
 * Module 4 UI Kit panel: RFQ Generation.
 * Generates supplier-specific RFQ drafts for eligible shortlisted suppliers,
 * enforces mandatory commercial/delivery validation and human approval lifecycle,
 * and provides a structured print-ready preview + copyable text export.
 */
const RfqGenerationTab = ({ briefs, defaultBriefId }) => {
  const [activeBriefId, setActiveBriefId] = useState(defaultBriefId || '');
  const [workspace, setWorkspace] = useState({
    brief: null,
    shortlistedItems: [],
    rfqs: []
  });
  const [isLoading, setIsLoading] = useState(false);

  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [rfqForm, setRfqForm] = useState(INITIAL_RFQ_FORM);
  const [humanApproved, setHumanApproved] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    if (!activeBriefId && Array.isArray(briefs) && briefs.length > 0) {
      setActiveBriefId(defaultBriefId || briefs[0].id);
    }
  }, [briefs, defaultBriefId]);

  const loadRfqWorkspace = async (briefId) => {
    if (!briefId) {
      setWorkspace({ brief: null, shortlistedItems: [], rfqs: [] });
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await invoke('getRfqWorkspace', { briefId });
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Unable to load RFQ generation workspace.');
        return;
      }

      const items = Array.isArray(response.shortlistedItems) ? response.shortlistedItems : [];
      setWorkspace({
        brief: response.brief || null,
        shortlistedItems: items,
        rfqs: Array.isArray(response.rfqs) ? response.rfqs : []
      });

      const firstEligible = items.find((i) => i.eligibilityPassed);
      setSelectedSupplierId((prev) => {
        if (items.some((i) => i.supplier.id === prev && i.eligibilityPassed)) {
          return prev;
        }
        return firstEligible ? firstEligible.supplier.id : '';
      });
    } catch (error) {
      setErrorMessage('Unexpected error while loading RFQ workspace.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadRfqWorkspace(activeBriefId);
  }, [activeBriefId]);

  const selectedItem =
    workspace.shortlistedItems.find((i) => i.supplier.id === selectedSupplierId) || null;
  const activeRfq = selectedItem?.rfq || null;
  const isIssuedLocked = activeRfq?.status === 'Issued';

  // Populate RFQ builder form when switching brief or supplier
  useEffect(() => {
    if (!workspace.brief || !selectedItem) {
      setRfqForm(INITIAL_RFQ_FORM);
      setFieldErrors({});
      setHumanApproved(false);
      return;
    }

    const extractedQty = extractQuantityAndUnit(workspace.brief);
    const extractedCerts = extractBriefCertifications(workspace.brief);

    setRfqForm({
      quantity: activeRfq?.quantity ?? extractedQty.quantity ?? '',
      unitOfMeasure: activeRfq?.unitOfMeasure ?? extractedQty.unitOfMeasure ?? '',
      requiredCertifications:
        activeRfq?.requiredCertifications ??
        (extractedCerts.length > 0 ? extractedCerts.join(', ') : ''),
      deliveryRequirements: activeRfq?.deliveryRequirements ?? '',
      targetDate: activeRfq?.targetDate ?? workspace.brief.targetDate ?? '',
      quotationValidityPeriod: activeRfq?.quotationValidityPeriod ?? '',
      paymentTerms: activeRfq?.paymentTerms ?? '',
      shippingTerms: activeRfq?.shippingTerms ?? '',
      responseDeadline: activeRfq?.responseDeadline ?? '',
      buyerInstructions: activeRfq?.buyerInstructions ?? ''
    });
    setFieldErrors({});
    setHumanApproved(false);
  }, [selectedSupplierId, activeRfq?.id, activeRfq?.updatedAt, workspace.brief?.id]);

  const handleFieldChange = (field, value) => {
    setRfqForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const handleSaveRfq = async (targetStatus) => {
    if (!activeBriefId || !selectedSupplierId) {
      setErrorMessage('Select an eligible shortlisted supplier first.');
      return;
    }

    setIsSaving(true);
    setErrorMessage('');
    setSuccessMessage('');
    setFieldErrors({});

    try {
      const response = await invoke('saveRfqDraft', {
        briefId: activeBriefId,
        supplierId: selectedSupplierId,
        rfqInput: rfqForm,
        targetStatus,
        humanApproved
      });

      if (!response?.ok) {
        if (response?.errors) {
          setFieldErrors(response.errors);
        }
        setErrorMessage(
          response?.error ||
            response?.errors?.status ||
            response?.errors?.eligibility ||
            'Please resolve the highlighted missing or invalid RFQ fields.'
        );
        return;
      }

      const savedRfq = response.rfq;
      setWorkspace((prev) => ({
        ...prev,
        shortlistedItems: prev.shortlistedItems.map((item) =>
          item.supplier.id === savedRfq.supplierId ? { ...item, rfq: savedRfq } : item
        ),
        rfqs: [...prev.rfqs.filter((r) => r.id !== savedRfq.id), savedRfq]
      }));

      setHumanApproved(false);
      setSuccessMessage(
        `Saved ${savedRfq.id} in "${savedRfq.status}" status.` +
          (savedRfq.missingFields?.length
            ? ` Still missing for finalization: ${savedRfq.missingFields.join(', ')}.`
            : '')
      );
    } catch (error) {
      setErrorMessage('Unexpected error while saving RFQ draft.');
    } finally {
      setIsSaving(false);
    }
  };

  const briefOptions = (briefs || []).map((b) => ({
    label: `${b.id} — ${b.title}`,
    value: b.id
  }));
  const selectedBriefOption = briefOptions.find((o) => o.value === activeBriefId) || null;

  const supplierTableHead = {
    cells: [
      { key: 'id', content: 'Supplier ID' },
      { key: 'name', content: 'Supplier Name' },
      { key: 'category', content: 'Category' },
      { key: 'eligibility', content: 'Eligibility' },
      { key: 'evaluation', content: 'Evaluation Status' },
      { key: 'rfqStatus', content: 'RFQ Status' },
      { key: 'action', content: 'Action' }
    ]
  };

  const supplierTableRows = workspace.shortlistedItems.map((item) => ({
    key: item.supplier.id,
    cells: [
      { key: 'id', content: <Text><Strong>{item.supplier.id}</Strong></Text> },
      { key: 'name', content: <Text>{item.supplier.name}</Text> },
      { key: 'category', content: <Text>{item.supplier.category}</Text> },
      {
        key: 'eligibility',
        content: (
          <Lozenge appearance={item.eligibilityPassed ? 'success' : 'removed'}>
            {item.eligibilityPassed ? 'Eligible' : 'Ineligible'}
          </Lozenge>
        )
      },
      {
        key: 'evaluation',
        content: (
          <Text>
            {item.evaluationStatus}
            {item.weightedScore !== null ? ` (${item.weightedScore}/100)` : ''}
          </Text>
        )
      },
      {
        key: 'rfqStatus',
        content: item.rfq ? (
          <Lozenge appearance={getRfqStatusAppearance(item.rfq.status)}>{item.rfq.status}</Lozenge>
        ) : (
          <Text>Not Created</Text>
        )
      },
      {
        key: 'action',
        content: item.eligibilityPassed ? (
          <Button
            appearance={selectedSupplierId === item.supplier.id ? 'primary' : 'subtle'}
            onClick={() => setSelectedSupplierId(item.supplier.id)}
          >
            {selectedSupplierId === item.supplier.id
              ? isIssuedLocked
                ? 'Viewing RFQ'
                : 'Editing RFQ'
              : item.rfq
                ? item.rfq.status === 'Issued'
                  ? 'View Issued RFQ'
                  : 'Edit RFQ'
                : 'Create RFQ'}
          </Button>
        ) : (
          <Lozenge appearance="removed">Blocked (Ineligible)</Lozenge>
        )
      }
    ]
  }));

  const orBuyerInput = (val) => (String(val ?? '').trim() ? val : 'Buyer Input Required');

  const previewRfq =
    workspace.brief && selectedItem
      ? {
          id: activeRfq?.id || `RFQ-${workspace.brief.id}-${selectedItem.supplier.id}`,
          sourcingBriefId: workspace.brief.id,
          sourcingBriefTitle: workspace.brief.title,
          supplierId: selectedItem.supplier.id,
          supplierName: selectedItem.supplier.name,
          supplierCategory: selectedItem.supplier.category,
          supplierLocation: `${selectedItem.supplier.country} (${(selectedItem.supplier.operatingLocations || []).join(', ')})`,
          businessNeed: workspace.brief.businessNeed,
          scope: workspace.brief.scope,
          requirements: workspace.brief.requirements || [],
          ...rfqForm,
          status: activeRfq?.status || 'Draft',
          humanApprovedAt: activeRfq?.humanApprovedAt || null,
          issuedAt: activeRfq?.issuedAt || null
        }
      : null;

  return (
    <Box paddingBlockStart="space.200">
      <Stack space="space.300">
        <SectionMessage
          appearance="info"
          title="RFQ Generation Workspace (Human-Controlled, Synthetic Demo Data)"
        >
          <Text>
            Generate supplier-specific RFQ drafts for eligible shortlisted suppliers. Missing
            commercial terms are never invented—they remain marked as &quot;Buyer Input
            Required&quot;. No external emails are sent when marking an RFQ Issued.
          </Text>
        </SectionMessage>

        {errorMessage ? (
          <SectionMessage appearance="error" title="RFQ Action Blocked">
            <Text>{errorMessage}</Text>
          </SectionMessage>
        ) : null}

        {successMessage ? (
          <SectionMessage appearance="success" title="RFQ Saved">
            <Text>{successMessage}</Text>
          </SectionMessage>
        ) : null}

        {/* 1. Select Sourcing Brief */}
        <Box padding="space.200" backgroundColor="color.background.neutral">
          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="center">
              <Heading size="small">1. Select Sourcing Brief</Heading>
              <Button appearance="subtle" onClick={() => loadRfqWorkspace(activeBriefId)}>
                Refresh
              </Button>
            </Inline>

            {briefOptions.length === 0 ? (
              <Text>No Sourcing Briefs found. Create or load demo briefs in Tab 1 first.</Text>
            ) : (
              <Select
                inputId="rfq-brief-select"
                options={briefOptions}
                value={selectedBriefOption}
                onChange={(opt) => setActiveBriefId(opt?.value || '')}
              />
            )}
          </Stack>
        </Box>

        {isLoading ? (
          <Inline space="space.150" alignBlock="center">
            <Spinner size="medium" />
            <Text>Loading shortlisted suppliers and RFQ drafts...</Text>
          </Inline>
        ) : !workspace.brief ? null : workspace.shortlistedItems.length === 0 ? (
          <EmptyState
            header={`No shortlisted suppliers for ${workspace.brief.id}`}
            description="Add eligible suppliers to this brief's shortlist in the Supplier Discovery tab before generating RFQs."
          />
        ) : (
          <Stack space="space.300">
            {/* 2. Shortlisted Suppliers & Eligibility */}
            <Stack space="space.150">
              <Heading size="small">
                2. Shortlisted Suppliers ({workspace.shortlistedItems.length})
              </Heading>
              <DynamicTable head={supplierTableHead} rows={supplierTableRows} />
            </Stack>

            {/* 3. RFQ Builder for Selected Eligible Supplier */}
            {!selectedItem ? (
              <SectionMessage appearance="warning" title="No Eligible Supplier Selected">
                <Text>
                  Only eligible shortlisted suppliers can receive an RFQ draft. Ineligible suppliers
                  are blocked.
                </Text>
              </SectionMessage>
            ) : (
              <Stack space="space.300">
                <Box padding="space.250" backgroundColor="color.background.neutral">
                  <Stack space="space.200">
                    <Inline spread="space-between" alignBlock="center">
                      <Stack space="space.050">
                        <Heading size="small">
                          3. RFQ Builder — {selectedItem.supplier.id}: {selectedItem.supplier.name}
                        </Heading>
                        <Text>
                          RFQ ID: <Strong>{previewRfq.id}</Strong> | Brief:{' '}
                          <Strong>{workspace.brief.id}</Strong>
                        </Text>
                      </Stack>
                      <Lozenge appearance={getRfqStatusAppearance(previewRfq.status)}>
                        {previewRfq.status}
                      </Lozenge>
                    </Inline>

                    {isIssuedLocked ? (
                      <SectionMessage appearance="info" title="Issued RFQ Locked (Read-Only)">
                        <Text>
                          Issued RFQs are locked for audit integrity and cannot be modified. The
                          structured preview and text export remain available below.
                        </Text>
                      </SectionMessage>
                    ) : null}

                    <Inline space="space.200">
                      <Box>
                        <Label labelFor="rfq-qty">Quantity</Label>
                        <Textfield
                          id="rfq-qty"
                          name="quantity"
                          placeholder="Buyer Input Required"
                          isDisabled={isIssuedLocked}
                          value={rfqForm.quantity}
                          onChange={(e) => handleFieldChange('quantity', extractValue(e))}
                        />
                        {fieldErrors.quantity ? (
                          <ErrorMessage>{fieldErrors.quantity}</ErrorMessage>
                        ) : null}
                      </Box>

                      <Box>
                        <Label labelFor="rfq-uom">Unit of Measure</Label>
                        <Textfield
                          id="rfq-uom"
                          name="unitOfMeasure"
                          placeholder="e.g., cartons, kits"
                          isDisabled={isIssuedLocked}
                          value={rfqForm.unitOfMeasure}
                          onChange={(e) => handleFieldChange('unitOfMeasure', extractValue(e))}
                        />
                        {fieldErrors.unitOfMeasure ? (
                          <ErrorMessage>{fieldErrors.unitOfMeasure}</ErrorMessage>
                        ) : null}
                      </Box>

                      <Box>
                        <Label labelFor="rfq-certs">Required Certifications</Label>
                        <Textfield
                          id="rfq-certs"
                          name="requiredCertifications"
                          placeholder="e.g., ISO 9001, FSC"
                          isDisabled={isIssuedLocked}
                          value={rfqForm.requiredCertifications}
                          onChange={(e) =>
                            handleFieldChange('requiredCertifications', extractValue(e))
                          }
                        />
                      </Box>
                    </Inline>

                    <Stack space="space.050">
                      <Label labelFor="rfq-delivery">Delivery Requirements</Label>
                      <TextArea
                        id="rfq-delivery"
                        name="deliveryRequirements"
                        placeholder="Buyer Input Required (e.g., palletized delivery to regional hub within 14 calendar days)"
                        isDisabled={isIssuedLocked}
                        value={rfqForm.deliveryRequirements}
                        onChange={(e) =>
                          handleFieldChange('deliveryRequirements', extractValue(e))
                        }
                      />
                      {fieldErrors.deliveryRequirements ? (
                        <ErrorMessage>{fieldErrors.deliveryRequirements}</ErrorMessage>
                      ) : null}
                    </Stack>

                    <Inline space="space.200">
                      <Box>
                        <Label labelFor="rfq-target-date">Target Date (YYYY-MM-DD)</Label>
                        <DatePicker
                          id="rfq-target-date"
                          name="targetDate"
                          isDisabled={isIssuedLocked}
                          value={rfqForm.targetDate}
                          onChange={(val) => handleFieldChange('targetDate', extractValue(val))}
                        />
                        {fieldErrors.targetDate ? (
                          <ErrorMessage>{fieldErrors.targetDate}</ErrorMessage>
                        ) : null}
                      </Box>

                      <Box>
                        <Label labelFor="rfq-deadline">Response Deadline (YYYY-MM-DD)</Label>
                        <DatePicker
                          id="rfq-deadline"
                          name="responseDeadline"
                          isDisabled={isIssuedLocked}
                          value={rfqForm.responseDeadline}
                          onChange={(val) =>
                            handleFieldChange('responseDeadline', extractValue(val))
                          }
                        />
                        {fieldErrors.responseDeadline ? (
                          <ErrorMessage>{fieldErrors.responseDeadline}</ErrorMessage>
                        ) : null}
                      </Box>
                    </Inline>

                    <Inline space="space.200">
                      <Box>
                        <Label labelFor="rfq-validity">Quotation Validity Period</Label>
                        <Textfield
                          id="rfq-validity"
                          name="quotationValidityPeriod"
                          placeholder="e.g., 30 days"
                          isDisabled={isIssuedLocked}
                          value={rfqForm.quotationValidityPeriod}
                          onChange={(e) =>
                            handleFieldChange('quotationValidityPeriod', extractValue(e))
                          }
                        />
                        {fieldErrors.quotationValidityPeriod ? (
                          <ErrorMessage>{fieldErrors.quotationValidityPeriod}</ErrorMessage>
                        ) : null}
                      </Box>

                      <Box>
                        <Label labelFor="rfq-payment">Payment Terms</Label>
                        <Textfield
                          id="rfq-payment"
                          name="paymentTerms"
                          placeholder="e.g., Net 30"
                          isDisabled={isIssuedLocked}
                          value={rfqForm.paymentTerms}
                          onChange={(e) => handleFieldChange('paymentTerms', extractValue(e))}
                        />
                        {fieldErrors.paymentTerms ? (
                          <ErrorMessage>{fieldErrors.paymentTerms}</ErrorMessage>
                        ) : null}
                      </Box>

                      <Box>
                        <Label labelFor="rfq-shipping">Shipping &amp; Delivery Terms</Label>
                        <Textfield
                          id="rfq-shipping"
                          name="shippingTerms"
                          placeholder="e.g., DDP Destination"
                          isDisabled={isIssuedLocked}
                          value={rfqForm.shippingTerms}
                          onChange={(e) => handleFieldChange('shippingTerms', extractValue(e))}
                        />
                        {fieldErrors.shippingTerms ? (
                          <ErrorMessage>{fieldErrors.shippingTerms}</ErrorMessage>
                        ) : null}
                      </Box>
                    </Inline>

                    <Stack space="space.050">
                      <Label labelFor="rfq-instructions">Additional Buyer Instructions</Label>
                      <TextArea
                        id="rfq-instructions"
                        name="buyerInstructions"
                        placeholder="Optional commercial response instructions, packaging notes, or compliance forms..."
                        isDisabled={isIssuedLocked}
                        value={rfqForm.buyerInstructions}
                        onChange={(e) => handleFieldChange('buyerInstructions', extractValue(e))}
                      />
                    </Stack>

                    {/* Human Approval Lifecycle Controls */}
                    <Box padding="space.150" backgroundColor="color.background.input">
                      <Stack space="space.150">
                        <Text>
                          <Strong>RFQ Lifecycle:</Strong> Draft &rarr; Ready for Review &rarr;
                          Approved for Issue &rarr; Issued (Human approval required; no automated
                          emails).
                        </Text>
                        <Checkbox
                          isChecked={humanApproved}
                          isDisabled={isIssuedLocked}
                          onChange={(e) => setHumanApproved(Boolean(e?.target?.checked))}
                          label="I confirm human review and approval for Approve / Issue lifecycle actions."
                        />
                        <ButtonGroup>
                          <LoadingButton
                            isLoading={isSaving}
                            isDisabled={isIssuedLocked}
                            onClick={() => handleSaveRfq('Draft')}
                          >
                            Save Draft
                          </LoadingButton>
                          <LoadingButton
                            isLoading={isSaving}
                            isDisabled={isIssuedLocked}
                            onClick={() => handleSaveRfq('Ready for Review')}
                          >
                            Mark Ready for Review
                          </LoadingButton>
                          <LoadingButton
                            appearance="primary"
                            isLoading={isSaving}
                            isDisabled={isIssuedLocked || !humanApproved}
                            onClick={() => handleSaveRfq('Approved for Issue')}
                          >
                            Approve for Issue
                          </LoadingButton>
                          <LoadingButton
                            appearance="primary"
                            isLoading={isSaving}
                            isDisabled={
                              isIssuedLocked ||
                              !humanApproved ||
                              previewRfq.status !== 'Approved for Issue'
                            }
                            onClick={() => handleSaveRfq('Issued')}
                          >
                            Mark as Issued
                          </LoadingButton>
                        </ButtonGroup>
                        <HelperMessage>
                          &quot;Mark as Issued&quot; requires status &quot;Approved for Issue&quot;
                          and explicit human confirmation.
                        </HelperMessage>
                      </Stack>
                    </Box>
                  </Stack>
                </Box>

                {/* 4. Structured RFQ Preview & Copyable Export */}
                <Box padding="space.250" backgroundColor="color.background.neutral">
                  <Stack space="space.200">
                    <Inline spread="space-between" alignBlock="center">
                      <Heading size="small">4. Structured RFQ Preview &amp; Export</Heading>
                      <Lozenge appearance="moved">Synthetic Demo Document</Lozenge>
                    </Inline>

                    <Box padding="space.200" backgroundColor="color.background.input">
                      <Stack space="space.150">
                        <Heading size="small">
                          REQUEST FOR QUOTATION — {previewRfq.id}
                        </Heading>
                        <Text>
                          <Strong>Buyer / Sourcing Brief:</Strong> {previewRfq.sourcingBriefId} —{' '}
                          {previewRfq.sourcingBriefTitle}
                        </Text>
                        <Text>
                          <Strong>Supplier (Synthetic Demo Record):</Strong>{' '}
                          {previewRfq.supplierId} — {previewRfq.supplierName} (
                          {previewRfq.supplierCategory}, {previewRfq.supplierLocation})
                        </Text>
                        <Text>
                          <Strong>Business Need:</Strong> {previewRfq.businessNeed}
                        </Text>
                        <Text>
                          <Strong>Scope:</Strong> {previewRfq.scope}
                        </Text>

                        <Stack space="space.050">
                          <Text><Strong>Product / Service Requirements:</Strong></Text>
                          <List type="unordered">
                            {(previewRfq.requirements || []).map((req, idx) => (
                              <ListItem key={idx}>{req}</ListItem>
                            ))}
                          </List>
                        </Stack>

                        <Text>
                          <Strong>Quantity &amp; Unit:</Strong>{' '}
                          {orBuyerInput(previewRfq.quantity)}{' '}
                          {orBuyerInput(previewRfq.unitOfMeasure)} |{' '}
                          <Strong>Required Certifications:</Strong>{' '}
                          {orBuyerInput(previewRfq.requiredCertifications)}
                        </Text>
                        <Text>
                          <Strong>Delivery Requirements:</Strong>{' '}
                          {orBuyerInput(previewRfq.deliveryRequirements)} |{' '}
                          <Strong>Target Date:</Strong> {orBuyerInput(previewRfq.targetDate)}
                        </Text>
                        <Text>
                          <Strong>Quotation Validity:</Strong>{' '}
                          {orBuyerInput(previewRfq.quotationValidityPeriod)} |{' '}
                          <Strong>Payment Terms:</Strong> {orBuyerInput(previewRfq.paymentTerms)} |{' '}
                          <Strong>Shipping Terms:</Strong> {orBuyerInput(previewRfq.shippingTerms)}
                        </Text>
                        <Text>
                          <Strong>Supplier Response Deadline:</Strong>{' '}
                          {orBuyerInput(previewRfq.responseDeadline)}
                        </Text>
                        <Text>
                          <Strong>Additional Buyer Instructions:</Strong>{' '}
                          {orBuyerInput(previewRfq.buyerInstructions)}
                        </Text>
                      </Stack>
                    </Box>

                    <Stack space="space.100">
                      <Text>
                        <Strong>Print / Export Text Version:</Strong> Forge UI Kit (`render:
                        native`) does not support direct binary PDF file downloads without external
                        dependencies; use the copyable text block below or your browser&apos;s Print
                        to PDF on the Jira page.
                      </Text>
                      <CodeBlock text={formatRfqDocumentText(previewRfq)} language="text" />
                    </Stack>
                  </Stack>
                </Box>
              </Stack>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

export default RfqGenerationTab;

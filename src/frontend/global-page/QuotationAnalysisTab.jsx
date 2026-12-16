import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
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
  TECHNICAL_COMPLIANCE_STATUSES,
  analyzeQuotations,
  calculateQuotationTotals,
  parseOptionalNonNegativeNumber
} from '../../domain/quotation-analysis.js';

function extractValue(eventOrValue) {
  if (typeof eventOrValue === 'string') {
    return eventOrValue;
  }
  return eventOrValue?.target?.value ?? '';
}

function getComplianceAppearance(status) {
  if (status === 'Compliant') {
    return 'success';
  }
  if (status === 'Compliant with Exceptions') {
    return 'moved';
  }
  return 'removed';
}

const INITIAL_QUOTE_FORM = {
  currency: 'USD',
  unitPrice: '',
  quantity: '',
  unitOfMeasure: '',
  freightCost: '',
  dutiesCost: '',
  otherCosts: '',
  leadTimeDays: '',
  paymentTerms: '',
  shippingTerms: '',
  validityDate: '',
  technicalCompliance: 'Compliant',
  complianceNotes: ''
};

/**
 * Module 5 UI Kit panel: Quotation Analysis.
 * Allows buyers to enter supplier quotations linked to existing RFQs, compute
 * deterministic extended/landed totals, compare quotations side-by-side with
 * per-currency variance, and inspect RFQ deviations and commercial risk flags.
 */
const QuotationAnalysisTab = ({ briefs, defaultBriefId }) => {
  const [activeBriefId, setActiveBriefId] = useState(defaultBriefId || '');
  const [workspace, setWorkspace] = useState({
    brief: null,
    rfqs: [],
    quotations: [],
    analysis: null
  });
  const [isLoading, setIsLoading] = useState(false);

  const [selectedRfqId, setSelectedRfqId] = useState('');
  const [quoteForm, setQuoteForm] = useState(INITIAL_QUOTE_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    if (!activeBriefId && Array.isArray(briefs) && briefs.length > 0) {
      setActiveBriefId(defaultBriefId || briefs[0].id);
    }
  }, [briefs, defaultBriefId]);

  const loadWorkspace = async (briefId) => {
    if (!briefId) {
      setWorkspace({ brief: null, rfqs: [], quotations: [], analysis: null });
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await invoke('getQuotationWorkspace', { briefId });
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Unable to load quotation analysis workspace.');
        return;
      }

      const rfqs = Array.isArray(response.rfqs) ? response.rfqs : [];
      setWorkspace({
        brief: response.brief || null,
        rfqs,
        quotations: Array.isArray(response.quotations) ? response.quotations : [],
        analysis: response.analysis || null
      });

      if (rfqs.length > 0) {
        setSelectedRfqId((prev) => (rfqs.some((r) => r.id === prev) ? prev : rfqs[0].id));
      } else {
        setSelectedRfqId('');
      }
    } catch (error) {
      setErrorMessage('Unexpected error while loading quotation workspace.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspace(activeBriefId);
  }, [activeBriefId]);

  const selectedRfq = workspace.rfqs.find((r) => r.id === selectedRfqId) || null;
  const existingQuote =
    workspace.quotations.find((q) => q.rfqId === selectedRfqId) || null;

  // Populate quotation form when switching RFQ or loading persisted quotation
  useEffect(() => {
    if (!selectedRfq) {
      setQuoteForm(INITIAL_QUOTE_FORM);
      setFieldErrors({});
      return;
    }

    const numericRfqQty = String(selectedRfq.quantity || '').replace(/,/g, '');

    setQuoteForm({
      currency: existingQuote?.currency || 'USD',
      unitPrice:
        existingQuote?.unitPrice !== undefined && existingQuote?.unitPrice !== null
          ? String(existingQuote.unitPrice)
          : '',
      quantity:
        existingQuote?.quantity !== undefined && existingQuote?.quantity !== null
          ? String(existingQuote.quantity)
          : numericRfqQty,
      unitOfMeasure: existingQuote?.unitOfMeasure || selectedRfq.unitOfMeasure || '',
      freightCost:
        existingQuote?.freightCost !== undefined && existingQuote?.freightCost !== null
          ? String(existingQuote.freightCost)
          : '',
      dutiesCost:
        existingQuote?.dutiesCost !== undefined && existingQuote?.dutiesCost !== null
          ? String(existingQuote.dutiesCost)
          : '',
      otherCosts:
        existingQuote?.otherCosts !== undefined && existingQuote?.otherCosts !== null
          ? String(existingQuote.otherCosts)
          : '',
      leadTimeDays:
        existingQuote?.leadTimeDays !== undefined && existingQuote?.leadTimeDays !== null
          ? String(existingQuote.leadTimeDays)
          : '',
      paymentTerms: existingQuote?.paymentTerms || '',
      shippingTerms: existingQuote?.shippingTerms || '',
      validityDate: existingQuote?.validityDate || '',
      technicalCompliance: existingQuote?.technicalCompliance || 'Compliant',
      complianceNotes: existingQuote?.complianceNotes || ''
    });
    setFieldErrors({});
  }, [selectedRfqId, existingQuote?.id, existingQuote?.updatedAt]);

  const handleFieldChange = (field, value) => {
    setQuoteForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const handleSaveQuotation = async () => {
    if (!activeBriefId || !selectedRfq) {
      setErrorMessage('Select an existing RFQ first.');
      return;
    }

    setIsSaving(true);
    setErrorMessage('');
    setSuccessMessage('');
    setFieldErrors({});

    try {
      const response = await invoke('saveSupplierQuotation', {
        briefId: activeBriefId,
        rfqId: selectedRfq.id,
        supplierId: selectedRfq.supplierId,
        quotationInput: quoteForm
      });

      if (!response?.ok) {
        if (response?.errors) {
          setFieldErrors(response.errors);
        }
        setErrorMessage(
          response?.error || 'Please resolve the highlighted quotation validation errors.'
        );
        return;
      }

      const saved = response.quotation;
      setWorkspace((prev) => {
        const nextQuotations = [
          ...prev.quotations.filter((q) => q.id !== saved.id),
          saved
        ].sort((a, b) => String(a.supplierId).localeCompare(String(b.supplierId)));
        return {
          ...prev,
          quotations: nextQuotations,
          analysis: analyzeQuotations(nextQuotations)
        };
      });

      setSuccessMessage(
        `Saved quotation ${saved.id} (${saved.currency} ${saved.totalQuotedCost}). ` +
          `Final supplier selection belongs to Module 6.`
      );
    } catch (error) {
      setErrorMessage('Unexpected error while saving supplier quotation.');
    } finally {
      setIsSaving(false);
    }
  };

  // Live deterministic extended & total cost preview
  const liveFreight = parseOptionalNonNegativeNumber(quoteForm.freightCost, 'Freight');
  const liveDuties = parseOptionalNonNegativeNumber(quoteForm.dutiesCost, 'Duties');
  const liveOther = parseOptionalNonNegativeNumber(quoteForm.otherCosts, 'Other Costs');
  const liveTotals = calculateQuotationTotals({
    unitPrice: quoteForm.unitPrice,
    quantity: quoteForm.quantity,
    freightCost: liveFreight.ok ? liveFreight.value : null,
    dutiesCost: liveDuties.ok ? liveDuties.value : null,
    otherCosts: liveOther.ok ? liveOther.value : null
  });

  const briefOptions = (briefs || []).map((b) => ({
    label: `${b.id} — ${b.title}`,
    value: b.id
  }));
  const selectedBriefOption = briefOptions.find((o) => o.value === activeBriefId) || null;

  const complianceOptions = TECHNICAL_COMPLIANCE_STATUSES.map((s) => ({
    label: s,
    value: s
  }));
  const selectedComplianceOption =
    complianceOptions.find((o) => o.value === quoteForm.technicalCompliance) || complianceOptions[0];

  const rfqListHead = {
    cells: [
      { key: 'rfqId', content: 'RFQ ID' },
      { key: 'supplier', content: 'Supplier' },
      { key: 'rfqStatus', content: 'RFQ Status' },
      { key: 'quoteStatus', content: 'Quotation' },
      { key: 'action', content: 'Action' }
    ]
  };

  const rfqListRows = workspace.rfqs.map((rfq) => {
    const matchedQuote = workspace.quotations.find((q) => q.rfqId === rfq.id);
    return {
      key: rfq.id,
      cells: [
        { key: 'rfqId', content: <Text><Strong>{rfq.id}</Strong></Text> },
        { key: 'supplier', content: <Text>{rfq.supplierId} — {rfq.supplierName}</Text> },
        { key: 'rfqStatus', content: <Lozenge appearance="inprogress">{rfq.status}</Lozenge> },
        {
          key: 'quoteStatus',
          content: matchedQuote ? (
            <Lozenge appearance="success">
              {matchedQuote.currency} {matchedQuote.totalQuotedCost}
            </Lozenge>
          ) : (
            <Text>Not Provided</Text>
          )
        },
        {
          key: 'action',
          content: (
            <Button
              appearance={selectedRfqId === rfq.id ? 'primary' : 'subtle'}
              onClick={() => setSelectedRfqId(rfq.id)}
            >
              {selectedRfqId === rfq.id
                ? 'Selected'
                : matchedQuote
                  ? 'Edit Quote'
                  : 'Enter Quote'}
            </Button>
          )
        }
      ]
    };
  });

  const formatMoney = (currency, val) =>
    val !== null && val !== undefined ? `${currency} ${val}` : 'Not Provided';

  const comparisonHead = {
    cells: [
      { key: 'supplier', content: 'Supplier' },
      { key: 'rfqId', content: 'RFQ ID' },
      { key: 'currency', content: 'Currency' },
      { key: 'unitPrice', content: 'Unit Price' },
      { key: 'extended', content: 'Extended Price' },
      { key: 'freight', content: 'Freight' },
      { key: 'duties', content: 'Duties' },
      { key: 'other', content: 'Other Costs' },
      { key: 'total', content: 'Total Quoted Cost' },
      { key: 'leadTime', content: 'Lead Time' },
      { key: 'terms', content: 'Payment / Shipping' },
      { key: 'validity', content: 'Valid Until' },
      { key: 'compliance', content: 'Compliance' }
    ]
  };

  const comparisonRows = workspace.quotations.map((q) => ({
    key: q.id,
    cells: [
      { key: 'supplier', content: <Text><Strong>{q.supplierId}</Strong>: {q.supplierName}</Text> },
      { key: 'rfqId', content: <Text>{q.rfqId}</Text> },
      { key: 'currency', content: <Text><Strong>{q.currency}</Strong></Text> },
      { key: 'unitPrice', content: <Text>{formatMoney(q.currency, q.unitPrice)}</Text> },
      { key: 'extended', content: <Text>{formatMoney(q.currency, q.extendedPrice)}</Text> },
      { key: 'freight', content: <Text>{formatMoney(q.currency, q.freightCost)}</Text> },
      { key: 'duties', content: <Text>{formatMoney(q.currency, q.dutiesCost)}</Text> },
      { key: 'other', content: <Text>{formatMoney(q.currency, q.otherCosts)}</Text> },
      { key: 'total', content: <Text><Strong>{formatMoney(q.currency, q.totalQuotedCost)}</Strong></Text> },
      {
        key: 'leadTime',
        content: <Text>{q.leadTimeDays !== null ? `${q.leadTimeDays} days` : 'Not Provided'}</Text>
      },
      { key: 'terms', content: <Text>{q.paymentTerms} / {q.shippingTerms}</Text> },
      { key: 'validity', content: <Text>{q.validityDate}</Text> },
      {
        key: 'compliance',
        content: (
          <Lozenge appearance={getComplianceAppearance(q.technicalCompliance)}>
            {q.technicalCompliance}
          </Lozenge>
        )
      }
    ]
  }));

  return (
    <Box paddingBlockStart="space.200">
      <Stack space="space.300">
        <SectionMessage
          appearance="info"
          title="Quotation Analysis (Deterministic, Synthetic Demo Data)"
        >
          <Text>
            Enter supplier quotations linked to existing RFQs. Original supplier values are
            preserved, optional landed costs remain &quot;Not Provided&quot; if omitted, and
            unlike currencies are never compared without a documented exchange rate. Final supplier
            selection belongs to Module 6.
          </Text>
        </SectionMessage>

        {errorMessage ? (
          <SectionMessage appearance="error" title="Quotation Validation Error">
            <Text>{errorMessage}</Text>
          </SectionMessage>
        ) : null}

        {successMessage ? (
          <SectionMessage appearance="success" title="Quotation Saved">
            <Text>{successMessage}</Text>
          </SectionMessage>
        ) : null}

        {/* 1. Sourcing Brief Selector */}
        <Box padding="space.200" backgroundColor="color.background.neutral">
          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="center">
              <Heading size="small">1. Select Sourcing Brief</Heading>
              <Button appearance="subtle" onClick={() => loadWorkspace(activeBriefId)}>
                Refresh
              </Button>
            </Inline>

            {briefOptions.length === 0 ? (
              <Text>No Sourcing Briefs found. Create or load demo briefs in Tab 1 first.</Text>
            ) : (
              <Select
                inputId="quote-brief-select"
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
            <Text>Loading RFQs and supplier quotations...</Text>
          </Inline>
        ) : !workspace.brief ? null : workspace.rfqs.length === 0 ? (
          <EmptyState
            header={`No RFQs created yet for ${workspace.brief.id}`}
            description="Generate an RFQ draft for an eligible shortlisted supplier in the RFQ Generation tab before entering quotations."
          />
        ) : (
          <Stack space="space.300">
            {/* 2. Linked RFQs */}
            <Stack space="space.150">
              <Heading size="small">
                2. Linked RFQs ({workspace.rfqs.length})
              </Heading>
              <DynamicTable head={rfqListHead} rows={rfqListRows} />
            </Stack>

            {/* 3. Manual Quotation Entry Form */}
            {selectedRfq ? (
              <Box padding="space.250" backgroundColor="color.background.neutral">
                <Stack space="space.200">
                  <Heading size="small">
                    3. Enter Quotation — {selectedRfq.id} ({selectedRfq.supplierName})
                  </Heading>

                  <Inline space="space.200">
                    <Box>
                      <Label labelFor="quote-currency">Currency (3-letter ISO)</Label>
                      <Textfield
                        id="quote-currency"
                        name="currency"
                        placeholder="USD"
                        value={quoteForm.currency}
                        onChange={(e) => handleFieldChange('currency', extractValue(e))}
                      />
                      {fieldErrors.currency ? (
                        <ErrorMessage>{fieldErrors.currency}</ErrorMessage>
                      ) : null}
                    </Box>

                    <Box>
                      <Label labelFor="quote-unit-price">Unit Price</Label>
                      <Textfield
                        id="quote-unit-price"
                        name="unitPrice"
                        placeholder="e.g., 4.50"
                        value={quoteForm.unitPrice}
                        onChange={(e) => handleFieldChange('unitPrice', extractValue(e))}
                      />
                      {fieldErrors.unitPrice ? (
                        <ErrorMessage>{fieldErrors.unitPrice}</ErrorMessage>
                      ) : null}
                    </Box>

                    <Box>
                      <Label labelFor="quote-qty">Quantity</Label>
                      <Textfield
                        id="quote-qty"
                        name="quantity"
                        placeholder="e.g., 25000"
                        value={quoteForm.quantity}
                        onChange={(e) => handleFieldChange('quantity', extractValue(e))}
                      />
                      {fieldErrors.quantity ? (
                        <ErrorMessage>{fieldErrors.quantity}</ErrorMessage>
                      ) : null}
                    </Box>

                    <Box>
                      <Label labelFor="quote-uom">Unit of Measure</Label>
                      <Textfield
                        id="quote-uom"
                        name="unitOfMeasure"
                        placeholder="e.g., cartons"
                        value={quoteForm.unitOfMeasure}
                        onChange={(e) => handleFieldChange('unitOfMeasure', extractValue(e))}
                      />
                    </Box>
                  </Inline>

                  <Inline space="space.200">
                    <Box>
                      <Label labelFor="quote-freight">Freight Cost (optional)</Label>
                      <Textfield
                        id="quote-freight"
                        name="freightCost"
                        placeholder="Leave blank if Not Provided"
                        value={quoteForm.freightCost}
                        onChange={(e) => handleFieldChange('freightCost', extractValue(e))}
                      />
                      {fieldErrors.freightCost ? (
                        <ErrorMessage>{fieldErrors.freightCost}</ErrorMessage>
                      ) : null}
                    </Box>

                    <Box>
                      <Label labelFor="quote-duties">Duties (optional)</Label>
                      <Textfield
                        id="quote-duties"
                        name="dutiesCost"
                        placeholder="Leave blank if Not Provided"
                        value={quoteForm.dutiesCost}
                        onChange={(e) => handleFieldChange('dutiesCost', extractValue(e))}
                      />
                      {fieldErrors.dutiesCost ? (
                        <ErrorMessage>{fieldErrors.dutiesCost}</ErrorMessage>
                      ) : null}
                    </Box>

                    <Box>
                      <Label labelFor="quote-other">Other Costs (optional)</Label>
                      <Textfield
                        id="quote-other"
                        name="otherCosts"
                        placeholder="Leave blank if Not Provided"
                        value={quoteForm.otherCosts}
                        onChange={(e) => handleFieldChange('otherCosts', extractValue(e))}
                      />
                      {fieldErrors.otherCosts ? (
                        <ErrorMessage>{fieldErrors.otherCosts}</ErrorMessage>
                      ) : null}
                    </Box>

                    <Box>
                      <Label labelFor="quote-lead-time">Quoted Lead Time (days, optional)</Label>
                      <Textfield
                        id="quote-lead-time"
                        name="leadTimeDays"
                        placeholder="e.g., 14"
                        value={quoteForm.leadTimeDays}
                        onChange={(e) => handleFieldChange('leadTimeDays', extractValue(e))}
                      />
                      {fieldErrors.leadTimeDays ? (
                        <ErrorMessage>{fieldErrors.leadTimeDays}</ErrorMessage>
                      ) : null}
                    </Box>
                  </Inline>

                  <Inline space="space.200">
                    <Box>
                      <Label labelFor="quote-payment">Payment Terms</Label>
                      <Textfield
                        id="quote-payment"
                        name="paymentTerms"
                        placeholder="e.g., Net 30"
                        value={quoteForm.paymentTerms}
                        onChange={(e) => handleFieldChange('paymentTerms', extractValue(e))}
                      />
                      {fieldErrors.paymentTerms ? (
                        <ErrorMessage>{fieldErrors.paymentTerms}</ErrorMessage>
                      ) : null}
                    </Box>

                    <Box>
                      <Label labelFor="quote-shipping">Shipping Terms</Label>
                      <Textfield
                        id="quote-shipping"
                        name="shippingTerms"
                        placeholder="e.g., DDP Destination"
                        value={quoteForm.shippingTerms}
                        onChange={(e) => handleFieldChange('shippingTerms', extractValue(e))}
                      />
                      {fieldErrors.shippingTerms ? (
                        <ErrorMessage>{fieldErrors.shippingTerms}</ErrorMessage>
                      ) : null}
                    </Box>

                    <Box>
                      <Label labelFor="quote-validity">Quotation Validity Date (YYYY-MM-DD)</Label>
                      <DatePicker
                        id="quote-validity"
                        name="validityDate"
                        value={quoteForm.validityDate}
                        onChange={(val) => handleFieldChange('validityDate', extractValue(val))}
                      />
                      {fieldErrors.validityDate ? (
                        <ErrorMessage>{fieldErrors.validityDate}</ErrorMessage>
                      ) : null}
                    </Box>
                  </Inline>

                  <Stack space="space.050">
                    <Label labelFor="quote-compliance">Technical Compliance Status</Label>
                    <Select
                      inputId="quote-compliance"
                      options={complianceOptions}
                      value={selectedComplianceOption}
                      onChange={(opt) =>
                        handleFieldChange('technicalCompliance', opt?.value || 'Compliant')
                      }
                    />
                    {fieldErrors.technicalCompliance ? (
                      <ErrorMessage>{fieldErrors.technicalCompliance}</ErrorMessage>
                    ) : null}
                  </Stack>

                  <Stack space="space.050">
                    <Label labelFor="quote-notes">Compliance &amp; Commercial Notes</Label>
                    <TextArea
                      id="quote-notes"
                      name="complianceNotes"
                      placeholder="Document exceptions, exclusions, or verification notes..."
                      value={quoteForm.complianceNotes}
                      onChange={(e) => handleFieldChange('complianceNotes', extractValue(e))}
                    />
                  </Stack>

                  {/* Live Extended Cost Preview */}
                  <Box padding="space.150" backgroundColor="color.background.input">
                    <Stack space="space.050">
                      <Text>
                        <Strong>Live Cost Preview ({quoteForm.currency.toUpperCase() || '—'}):</Strong>{' '}
                        Extended Price = {liveTotals.extendedPrice} | Total Quoted Cost ={' '}
                        <Strong>{liveTotals.totalQuotedCost}</Strong>
                      </Text>
                      <HelperMessage>{liveTotals.formula}</HelperMessage>
                    </Stack>
                  </Box>

                  <Inline space="space.150">
                    <LoadingButton
                      appearance="primary"
                      isLoading={isSaving}
                      onClick={handleSaveQuotation}
                    >
                      Save Supplier Quotation
                    </LoadingButton>
                  </Inline>
                </Stack>
              </Box>
            ) : null}

            {/* 4. Side-by-Side Comparison & Variance */}
            {workspace.quotations.length > 0 ? (
              <Stack space="space.300">
                <Stack space="space.150">
                  <Heading size="small">
                    4. Side-by-Side Quotation Comparison ({workspace.quotations.length})
                  </Heading>
                  <DynamicTable head={comparisonHead} rows={comparisonRows} />
                </Stack>

                {/* Variance, Deviations & Risk Summary */}
                {workspace.analysis ? (
                  <Box padding="space.250" backgroundColor="color.background.neutral">
                    <Stack space="space.200">
                      <Heading size="small">
                        5. Price Variance, RFQ Deviations &amp; Commercial Risk Summary
                      </Heading>

                      {workspace.analysis.hasMixedCurrencies ? (
                        <SectionMessage
                          appearance="warning"
                          title="Mixed Currencies Detected — Cross-Currency Comparison Blocked"
                        >
                          <Text>{workspace.analysis.explanation}</Text>
                        </SectionMessage>
                      ) : (
                        <Text>{workspace.analysis.explanation}</Text>
                      )}

                      {workspace.analysis.currencySummaries.map((cs) => (
                        <Box
                          key={cs.currency}
                          padding="space.150"
                          backgroundColor="color.background.input"
                        >
                          <Text>
                            <Strong>{cs.currency} Variance ({cs.count} quote(s)):</Strong>{' '}
                            Lowest: {cs.lowestSupplierName} ({cs.currency} {cs.lowestTotal}) |
                            Highest: {cs.currency} {cs.highestTotal} | Spread: {cs.currency}{' '}
                            {cs.spreadAmount} ({cs.spreadPct}%)
                          </Text>
                        </Box>
                      ))}

                      {workspace.quotations.map((q) => (
                        <Box
                          key={q.id}
                          padding="space.150"
                          backgroundColor="color.background.input"
                        >
                          <Stack space="space.100">
                            <Text>
                              <Strong>{q.id}</Strong> — {q.supplierName} ({q.currency}{' '}
                              {q.totalQuotedCost})
                            </Text>
                            <Text><Strong>Formula:</Strong> {q.calculationFormula}</Text>

                            <Stack space="space.050">
                              <Text><Strong>RFQ Compliance Deviations:</Strong></Text>
                              {q.deviations?.length > 0 ? (
                                <List type="unordered">
                                  {q.deviations.map((d, idx) => (
                                    <ListItem key={idx}>{d}</ListItem>
                                  ))}
                                </List>
                              ) : (
                                <Text>None detected.</Text>
                              )}
                            </Stack>

                            <Stack space="space.050">
                              <Text><Strong>Commercial Risk Flags:</Strong></Text>
                              {q.riskFlags?.length > 0 ? (
                                <List type="unordered">
                                  {q.riskFlags.map((r, idx) => (
                                    <ListItem key={idx}>{r}</ListItem>
                                  ))}
                                </List>
                              ) : (
                                <Text>None flagged.</Text>
                              )}
                            </Stack>
                          </Stack>
                        </Box>
                      ))}
                    </Stack>
                  </Box>
                ) : null}
              </Stack>
            ) : null}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

export default QuotationAnalysisTab;

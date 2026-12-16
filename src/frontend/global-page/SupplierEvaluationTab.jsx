import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  EmptyState,
  ErrorMessage,
  Heading,
  Inline,
  Label,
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
  calculateWeightedEvaluation,
  summarizeEvaluations
} from '../../domain/supplier-evaluation.js';

function extractValue(eventOrValue) {
  if (typeof eventOrValue === 'string') {
    return eventOrValue;
  }
  return eventOrValue?.target?.value ?? '';
}

function getEvalStatusAppearance(status) {
  if (status === 'Completed') {
    return 'success';
  }
  if (status === 'Draft') {
    return 'inprogress';
  }
  return 'default';
}

/**
 * Module 3 UI Kit panel: Supplier Evaluation & Comparison.
 * Supports side-by-side comparison of shortlisted suppliers, dynamic weighted
 * scorecards, eligibility separation, KVS persistence, and human decision controls.
 */
const SupplierEvaluationTab = ({ briefs, defaultBriefId }) => {
  const [activeBriefId, setActiveBriefId] = useState(defaultBriefId || '');
  const [workspace, setWorkspace] = useState({
    brief: null,
    shortlistedSuppliers: [],
    comparisonRows: [],
    evaluations: [],
    summary: null
  });
  const [isLoading, setIsLoading] = useState(false);

  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [scoreDrafts, setScoreDrafts] = useState({});
  const [commentDrafts, setCommentDrafts] = useState({});
  const [evaluatorNotes, setEvaluatorNotes] = useState('');
  const [humanConfirmNote, setHumanConfirmNote] = useState(false);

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
      setWorkspace({
        brief: null,
        shortlistedSuppliers: [],
        comparisonRows: [],
        evaluations: [],
        summary: null
      });
      return;
    }

    setIsLoading(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await invoke('getEvaluationWorkspace', { briefId });
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Unable to load evaluation workspace.');
        return;
      }

      const suppliers = Array.isArray(response.shortlistedSuppliers)
        ? response.shortlistedSuppliers
        : [];
      setWorkspace({
        brief: response.brief || null,
        shortlistedSuppliers: suppliers,
        comparisonRows: Array.isArray(response.comparisonRows) ? response.comparisonRows : [],
        evaluations: Array.isArray(response.evaluations) ? response.evaluations : [],
        summary: response.summary || null
      });

      if (suppliers.length > 0) {
        setSelectedSupplierId((prev) =>
          suppliers.some((s) => s.id === prev) ? prev : suppliers[0].id
        );
      } else {
        setSelectedSupplierId('');
      }
    } catch (error) {
      setErrorMessage('Unexpected error while loading evaluation workspace.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspace(activeBriefId);
  }, [activeBriefId]);

  // Populate scorecard inputs whenever the selected supplier or loaded evaluations change
  useEffect(() => {
    const existing = workspace.evaluations.find((ev) => ev.supplierId === selectedSupplierId);
    const nextScores = {};
    const nextComments = {};

    for (const criterion of workspace.brief?.evaluationCriteria || []) {
      const matched = (existing?.criteriaScores || []).find(
        (c) => c.criterionName === criterion.name
      );
      nextScores[criterion.name] =
        matched && matched.score !== null && matched.score !== undefined
          ? String(matched.score)
          : '';
      nextComments[criterion.name] = matched?.comment || '';
    }

    setScoreDrafts(nextScores);
    setCommentDrafts(nextComments);
    setEvaluatorNotes(existing?.evaluatorNotes || '');
    setFieldErrors({});
  }, [selectedSupplierId, workspace.evaluations, workspace.brief]);

  const briefOptions = (briefs || []).map((b) => ({
    label: `${b.id} — ${b.title}`,
    value: b.id
  }));
  const selectedBriefOption = briefOptions.find((o) => o.value === activeBriefId) || null;

  const supplierOptions = workspace.shortlistedSuppliers.map((s) => ({
    label: `${s.id} — ${s.name}`,
    value: s.id
  }));
  const selectedSupplierOption =
    supplierOptions.find((o) => o.value === selectedSupplierId) || null;

  const activeCriteria = workspace.brief?.evaluationCriteria || [];
  const draftCriteriaScores = activeCriteria.map((c) => ({
    criterionName: c.name,
    score: scoreDrafts[c.name] ?? '',
    comment: commentDrafts[c.name] ?? ''
  }));

  const livePreview =
    activeCriteria.length > 0
      ? calculateWeightedEvaluation(activeCriteria, draftCriteriaScores)
      : null;

  const selectedComparisonRow =
    workspace.comparisonRows.find((r) => r.supplierId === selectedSupplierId) || null;

  const handleSaveEvaluation = async (targetStatus) => {
    if (!activeBriefId || !selectedSupplierId) {
      setErrorMessage('Select both a Sourcing Brief and a shortlisted Supplier.');
      return;
    }

    setIsSaving(true);
    setErrorMessage('');
    setSuccessMessage('');
    setFieldErrors({});

    try {
      const response = await invoke('saveSupplierEvaluation', {
        briefId: activeBriefId,
        supplierId: selectedSupplierId,
        criteriaScores: draftCriteriaScores,
        evaluatorNotes,
        status: targetStatus
      });

      if (!response?.ok) {
        if (response?.errors) {
          setFieldErrors(response.errors);
        }
        setErrorMessage(
          response?.error ||
            response?.errors?.status ||
            response?.errors?.general ||
            'Please fix the highlighted validation errors.'
        );
        return;
      }

      const saved = response.evaluation;
      setWorkspace((prev) => {
        const nextEvaluations = [
          ...prev.evaluations.filter((e) => e.supplierId !== saved.supplierId),
          saved
        ];
        const nextRows = prev.comparisonRows.map((row) =>
          row.supplierId === saved.supplierId
            ? {
                ...row,
                evaluationStatus: saved.status,
                weightedScore: saved.weightedScore,
                isComplete: saved.isComplete,
                hasEvaluatorComments:
                  Boolean(saved.evaluatorNotes) ||
                  Boolean(saved.criteriaScores?.some((c) => Boolean(c.comment)))
              }
            : row
        );
        return {
          ...prev,
          evaluations: nextEvaluations,
          comparisonRows: nextRows,
          summary: summarizeEvaluations(nextEvaluations)
        };
      });

      setSuccessMessage(
        `Saved ${targetStatus} evaluation for ${selectedSupplierId} (${saved.weightedScore}/100). ` +
          `Evaluation completion is distinct from final supplier approval.`
      );
    } catch (error) {
      setErrorMessage('Unexpected error while saving supplier evaluation.');
    } finally {
      setIsSaving(false);
    }
  };

  const comparisonHead = {
    cells: [
      { key: 'name', content: 'Supplier' },
      { key: 'category', content: 'Category' },
      { key: 'status', content: 'Status' },
      { key: 'eligibility', content: 'Eligibility' },
      { key: 'capabilities', content: 'Capabilities' },
      { key: 'certifications', content: 'Certifications' },
      { key: 'location', content: 'Location' },
      { key: 'leadTime', content: 'Lead Time' },
      { key: 'moq', content: 'MOQ' },
      { key: 'origin', content: 'Data Origin' },
      { key: 'evalStatus', content: 'Evaluation' },
      { key: 'score', content: 'Weighted Score' }
    ]
  };

  const comparisonRows = workspace.comparisonRows.map((row) => ({
    key: row.supplierId,
    cells: [
      {
        key: 'name',
        content: (
          <Text>
            <Strong>{row.supplierId}</Strong>: {row.name}
          </Text>
        )
      },
      { key: 'category', content: <Text>{row.category}</Text> },
      { key: 'status', content: <Text>{row.status}</Text> },
      {
        key: 'eligibility',
        content: (
          <Lozenge appearance={row.eligibilityPassed ? 'success' : 'removed'}>
            {row.eligibilityPassed ? 'Eligible' : 'Ineligible'}
          </Lozenge>
        )
      },
      { key: 'capabilities', content: <Text>{row.capabilities}</Text> },
      { key: 'certifications', content: <Text>{row.certifications}</Text> },
      { key: 'location', content: <Text>{row.location}</Text> },
      { key: 'leadTime', content: <Text>{row.leadTime}</Text> },
      { key: 'moq', content: <Text>{row.moq}</Text> },
      { key: 'origin', content: <Text>{row.dataOrigin}</Text> },
      {
        key: 'evalStatus',
        content: (
          <Lozenge appearance={getEvalStatusAppearance(row.evaluationStatus)}>
            {row.evaluationStatus}
          </Lozenge>
        )
      },
      {
        key: 'score',
        content: (
          <Text>
            <Strong>
              {row.weightedScore !== null ? `${row.weightedScore}/100` : 'Not Provided'}
            </Strong>
          </Text>
        )
      }
    ]
  }));

  return (
    <Box paddingBlockStart="space.200">
      <Stack space="space.300">
        <SectionMessage
          appearance="info"
          title="Human-Controlled Evaluation & Comparison (Decision Support Only)"
        >
          <Text>
            Evaluations use the Sourcing Brief&apos;s weighted criteria and synthetic supplier
            profiles. Completing an evaluation does not approve or select a supplier—explicit human
            confirmation is mandatory.
          </Text>
        </SectionMessage>

        {errorMessage ? (
          <SectionMessage appearance="error" title="Evaluation Error">
            <Text>{errorMessage}</Text>
          </SectionMessage>
        ) : null}

        {successMessage ? (
          <SectionMessage appearance="success" title="Evaluation Saved">
            <Text>{successMessage}</Text>
          </SectionMessage>
        ) : null}

        {/* 1. Select Sourcing Brief */}
        <Box padding="space.200" backgroundColor="color.background.neutral">
          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="center">
              <Heading size="small">1. Select Sourcing Brief</Heading>
              <Button appearance="subtle" onClick={() => loadWorkspace(activeBriefId)}>
                Refresh
              </Button>
            </Inline>

            {briefOptions.length === 0 ? (
              <Text>
                No Sourcing Briefs found. Create or load demo briefs in the Sourcing Briefs tab
                first.
              </Text>
            ) : (
              <Select
                inputId="eval-brief-select"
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
            <Text>Loading shortlisted suppliers and saved evaluations...</Text>
          </Inline>
        ) : !workspace.brief ? null : workspace.shortlistedSuppliers.length === 0 ? (
          <EmptyState
            header={`No suppliers shortlisted for ${workspace.brief.id}`}
            description="Open the Supplier Discovery tab, inspect suppliers against this brief, and add one or more suppliers to the shortlist first."
          />
        ) : (
          <Stack space="space.300">
            {/* 2. Side-by-Side Comparison */}
            <Stack space="space.150">
              <Heading size="small">
                2. Side-by-Side Comparison ({workspace.comparisonRows.length} Shortlisted)
              </Heading>
              <DynamicTable head={comparisonHead} rows={comparisonRows} />
            </Stack>

            {/* 3. Comparison Summary & Human Decision Controls */}
            {workspace.summary ? (
              <Box padding="space.200" backgroundColor="color.background.neutral">
                <Stack space="space.100">
                  <Heading size="small">Comparison Summary &amp; Human Decision Boundary</Heading>
                  <Text>{workspace.summary.explanation}</Text>
                  {workspace.summary.ineligibleSupplierIds.length > 0 ? (
                    <Text>
                      <Strong>Ineligible (excluded from recommendation):</Strong>{' '}
                      {workspace.summary.ineligibleSupplierIds.join(', ')}
                    </Text>
                  ) : null}
                  {workspace.summary.incompleteSupplierIds.length > 0 ? (
                    <Text>
                      <Strong>Incomplete / Draft evaluations:</Strong>{' '}
                      {workspace.summary.incompleteSupplierIds.join(', ')}
                    </Text>
                  ) : null}
                </Stack>
              </Box>
            ) : null}

            {/* 4. Weighted Evaluation Scorecard */}
            <Box padding="space.250" backgroundColor="color.background.neutral">
              <Stack space="space.200">
                <Heading size="small">3. Weighted Evaluation Scorecard</Heading>

                <Stack space="space.050">
                  <Label labelFor="eval-supplier-select">Select Shortlisted Supplier to Score</Label>
                  <Select
                    inputId="eval-supplier-select"
                    options={supplierOptions}
                    value={selectedSupplierOption}
                    onChange={(opt) => setSelectedSupplierId(opt?.value || '')}
                  />
                </Stack>

                {selectedComparisonRow && !selectedComparisonRow.eligibilityPassed ? (
                  <SectionMessage
                    appearance="warning"
                    title="Mandatory Eligibility Not Met"
                  >
                    <Text>
                      {selectedComparisonRow.name} failed mandatory product/category eligibility for
                      this brief. You may still record evaluator notes or draft scores, but this
                      supplier cannot become a recommended winner through weighted scoring.
                    </Text>
                  </SectionMessage>
                ) : null}

                {activeCriteria.map((criterion) => (
                  <Box
                    key={criterion.name}
                    padding="space.150"
                    backgroundColor="color.background.input"
                  >
                    <Stack space="space.100">
                      <Inline spread="space-between" alignBlock="center">
                        <Text>
                          <Strong>{criterion.name}</Strong> (Weight: {criterion.weight}%)
                        </Text>
                        <Text>
                          Weighted Contribution:{' '}
                          <Strong>
                            {livePreview?.normalizedScores?.find(
                              (n) => n.criterionName === criterion.name
                            )?.weightedPoints ?? 0}
                          </Strong>
                        </Text>
                      </Inline>

                      <Inline space="space.150">
                        <Box>
                          <Label labelFor={`score-${criterion.name}`}>Score (0–100)</Label>
                          <Textfield
                            id={`score-${criterion.name}`}
                            name={`score-${criterion.name}`}
                            placeholder="0 to 100"
                            value={scoreDrafts[criterion.name] ?? ''}
                            onChange={(e) => {
                              const val = extractValue(e);
                              setScoreDrafts((prev) => ({ ...prev, [criterion.name]: val }));
                            }}
                          />
                        </Box>
                        <Box>
                          <Label labelFor={`comment-${criterion.name}`}>Evaluator Comment</Label>
                          <Textfield
                            id={`comment-${criterion.name}`}
                            name={`comment-${criterion.name}`}
                            placeholder="Evidence or rationale for this criterion..."
                            value={commentDrafts[criterion.name] ?? ''}
                            onChange={(e) => {
                              const val = extractValue(e);
                              setCommentDrafts((prev) => ({ ...prev, [criterion.name]: val }));
                            }}
                          />
                        </Box>
                      </Inline>

                      {fieldErrors[`score:${criterion.name}`] ? (
                        <ErrorMessage>{fieldErrors[`score:${criterion.name}`]}</ErrorMessage>
                      ) : null}
                    </Stack>
                  </Box>
                ))}

                <Stack space="space.050">
                  <Label labelFor="eval-overall-notes">Overall Evaluator Notes</Label>
                  <TextArea
                    id="eval-overall-notes"
                    name="evaluatorNotes"
                    placeholder="Summarize strengths, risks, missing evidence, or follow-up questions..."
                    value={evaluatorNotes}
                    onChange={(e) => setEvaluatorNotes(extractValue(e))}
                  />
                </Stack>

                <Inline spread="space-between" alignBlock="center">
                  <Text>
                    <Strong>Deterministic Weighted Score Preview:</Strong>{' '}
                    {livePreview ? `${livePreview.weightedScore}/100` : '0/100'}{' '}
                    {livePreview && !livePreview.isComplete
                      ? `(Incomplete — missing: ${livePreview.missingCriteria.join(', ')})`
                      : '(All criteria scored)'}
                  </Text>
                  <Lozenge appearance={humanConfirmNote ? 'success' : 'moved'}>
                    Approval Status: Pending Human Selection
                  </Lozenge>
                </Inline>

                <ButtonGroup>
                  <LoadingButton
                    isLoading={isSaving}
                    onClick={() => handleSaveEvaluation('Draft')}
                  >
                    Save Draft
                  </LoadingButton>
                  <LoadingButton
                    appearance="primary"
                    isLoading={isSaving}
                    onClick={() => {
                      setHumanConfirmNote(true);
                      handleSaveEvaluation('Completed');
                    }}
                  >
                    Mark Evaluation Completed
                  </LoadingButton>
                </ButtonGroup>
              </Stack>
            </Box>
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

export default SupplierEvaluationTab;

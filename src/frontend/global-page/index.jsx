import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  DatePicker,
  DynamicTable,
  EmptyState,
  ErrorMessage,
  Form,
  FormFooter,
  FormHeader,
  FormSection,
  Heading,
  HelperMessage,
  Inline,
  Label,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  RequiredAsterisk,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  TextArea,
  Textfield
} from '@forge/react';
import { invoke } from '@forge/bridge';
import SupplierDiscoveryTab from './SupplierDiscoveryTab.jsx';
import SupplierEvaluationTab from './SupplierEvaluationTab.jsx';
import RfqGenerationTab from './RfqGenerationTab.jsx';
import QuotationAnalysisTab from './QuotationAnalysisTab.jsx';
import SupplierSelectionTab from './SupplierSelectionTab.jsx';

/**
 * Default weighted evaluation criteria for new Sourcing Briefs.
 * Kept in sync with src/domain/sourcing-brief.js.
 */
const DEFAULT_CRITERIA = [
  { name: 'Price', weight: '40' },
  { name: 'Quality & Compliance', weight: '35' },
  { name: 'Lead Time', weight: '25' }
];

const INITIAL_FORM_STATE = {
  title: '',
  businessNeed: '',
  scope: '',
  requirements: '',
  targetDate: '',
  linkedIssueKeys: ''
};

/**
 * Maps a Sourcing Brief status to an Atlassian UI Kit Lozenge appearance.
 *
 * @param {string} status
 * @returns {string}
 */
function getStatusAppearance(status) {
  switch (status) {
    case 'Approved':
      return 'success';
    case 'In Review':
      return 'inprogress';
    case 'Archived':
      return 'moved';
    default:
      return 'default';
  }
}

/**
 * Inserts or updates a brief in an existing list and keeps newest-first order.
 * This ensures UI state reflects writes immediately even if Forge KVS query
 * indexes have eventual consistency lag.
 *
 * @param {object[]} list
 * @param {object} brief
 * @returns {object[]}
 */
function upsertBriefInList(list, brief) {
  const filtered = list.filter((item) => item.id !== brief.id);
  return [brief, ...filtered];
}

/**
 * Extracts a string value from either a standard change event or a direct string
 * callback (e.g., Forge UI Kit DatePicker).
 *
 * @param {string|object} eventOrValue
 * @returns {string}
 */
function extractInputValue(eventOrValue) {
  if (typeof eventOrValue === 'string') {
    return eventOrValue;
  }
  return eventOrValue?.target?.value ?? '';
}

const App = () => {
  const [briefs, setBriefs] = useState([]);
  const [selectedBriefId, setSelectedBriefId] = useState(null);
  const [activeTab, setActiveTab] = useState(0);

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState(null);

  const [formState, setFormState] = useState(INITIAL_FORM_STATE);
  const [criteriaRows, setCriteriaRows] = useState(DEFAULT_CRITERIA);
  const [fieldErrors, setFieldErrors] = useState({});

  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [warningMessages, setWarningMessages] = useState([]);

  /**
   * Loads all persisted Sourcing Briefs from the backend resolver.
   */
  const loadBriefs = async () => {
    setIsLoading(true);
    setErrorMessage('');

    try {
      const response = await invoke('listBriefs');
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Failed to load sourcing briefs.');
      } else {
        const loaded = Array.isArray(response.briefs) ? response.briefs : [];
        setBriefs(loaded);
        if (loaded.length > 0 && !selectedBriefId) {
          setSelectedBriefId(loaded[0].id);
        }
      }
    } catch (error) {
      setErrorMessage('Unexpected error while loading sourcing briefs.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadBriefs();
  }, []);

  const totalCriteriaWeight = criteriaRows.reduce((sum, row) => {
    const parsed = Number(row.weight);
    return Number.isFinite(parsed) ? sum + parsed : sum;
  }, 0);

  const selectedBrief = briefs.find((item) => item.id === selectedBriefId) || null;

  const draftCount = briefs.filter((b) => b.status === 'Draft').length;
  const reviewCount = briefs.filter((b) => b.status === 'In Review').length;
  const approvedCount = briefs.filter((b) => b.status === 'Approved').length;

  /**
   * Updates a single top-level form field and clears its inline error.
   */
  const handleFieldChange = (field, value) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  /**
   * Updates a criterion row's name or weight.
   */
  const handleCriterionChange = (index, key, value) => {
    setCriteriaRows((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [key]: value } : row))
    );
    if (fieldErrors.evaluationCriteria) {
      setFieldErrors((prev) => ({ ...prev, evaluationCriteria: '' }));
    }
  };

  const handleAddCriterion = () => {
    setCriteriaRows((prev) => [...prev, { name: '', weight: '0' }]);
  };

  const handleRemoveCriterion = (index) => {
    if (criteriaRows.length <= 1) {
      return;
    }
    setCriteriaRows((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleResetCriteriaDefaults = () => {
    setCriteriaRows(DEFAULT_CRITERIA);
    setFieldErrors((prev) => ({ ...prev, evaluationCriteria: '' }));
  };

  /**
   * Validates and submits the Sourcing Brief creation form.
   */
  const handleCreateBrief = async () => {
    setIsSubmitting(true);
    setErrorMessage('');
    setSuccessMessage('');
    setWarningMessages([]);
    setFieldErrors({});

    try {
      const payload = {
        ...formState,
        evaluationCriteria: criteriaRows.map((row) => ({
          name: row.name,
          weight: Number(row.weight)
        }))
      };

      const response = await invoke('createBrief', payload);
      if (!response?.ok) {
        if (response?.errors) {
          setFieldErrors(response.errors);
        }
        setErrorMessage(
          response?.error || 'Please fix the highlighted validation errors before saving.'
        );
        return;
      }

      const savedBrief = response.brief;
      setBriefs((prev) => upsertBriefInList(prev, savedBrief));
      setSelectedBriefId(savedBrief.id);
      setFormState(INITIAL_FORM_STATE);
      setCriteriaRows(DEFAULT_CRITERIA);
      setWarningMessages(Array.isArray(response.warnings) ? response.warnings : []);
      setSuccessMessage(`Sourcing Brief ${savedBrief.id} created in Draft status.`);
      setActiveTab(0);
    } catch (error) {
      setErrorMessage('Unexpected error while saving sourcing brief.');
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Loads synthetic demo Sourcing Briefs into Forge KVS.
   */
  const handleSeedDemoData = async () => {
    setIsSeeding(true);
    setErrorMessage('');
    setSuccessMessage('');
    setWarningMessages([]);

    try {
      const response = await invoke('seedDemoBriefs');
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Failed to load synthetic demo briefs.');
        return;
      }

      const updatedList = Array.isArray(response.briefs) ? response.briefs : [];
      setBriefs(updatedList);
      if (updatedList.length > 0 && !selectedBriefId) {
        setSelectedBriefId(updatedList[0].id);
      }

      const count = response.seededCount || 0;
      setSuccessMessage(
        count > 0
          ? `Loaded ${count} synthetic demo sourcing brief(s).`
          : 'Synthetic demo sourcing briefs are already loaded.'
      );
    } catch (error) {
      setErrorMessage('Unexpected error while loading synthetic demo briefs.');
    } finally {
      setIsSeeding(false);
    }
  };

  /**
   * Performs an explicit human-triggered status transition on a Sourcing Brief.
   */
  const handleStatusChange = async (briefId, nextStatus) => {
    setUpdatingStatusId(briefId);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await invoke('updateBriefStatus', { id: briefId, status: nextStatus });
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Failed to update sourcing brief status.');
        return;
      }

      setBriefs((prev) => upsertBriefInList(prev, response.brief));
      setSuccessMessage(`Sourcing Brief ${briefId} updated to ${nextStatus}.`);
    } catch (error) {
      setErrorMessage('Unexpected error while updating status.');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const tableHead = {
    cells: [
      { key: 'id', content: 'ID', isSortable: false },
      { key: 'title', content: 'Title', isSortable: false },
      { key: 'targetDate', content: 'Target Date', isSortable: false },
      { key: 'criteria', content: 'Criteria', isSortable: false },
      { key: 'linked', content: 'Linked Issues', isSortable: false },
      { key: 'status', content: 'Status', isSortable: false },
      { key: 'actions', content: 'Action', isSortable: false }
    ]
  };

  const tableRows = briefs.map((brief) => ({
    key: brief.id,
    cells: [
      { key: 'id', content: <Text><Strong>{brief.id}</Strong></Text> },
      { key: 'title', content: <Text>{brief.title}</Text> },
      { key: 'targetDate', content: <Text>{brief.targetDate}</Text> },
      {
        key: 'criteria',
        content: (
          <Text>
            {Array.isArray(brief.evaluationCriteria)
              ? brief.evaluationCriteria.map((c) => `${c.name} (${c.weight}%)`).join(', ')
              : '—'}
          </Text>
        )
      },
      {
        key: 'linked',
        content: (
          <Text>
            {Array.isArray(brief.linkedIssueKeys) && brief.linkedIssueKeys.length > 0
              ? brief.linkedIssueKeys.join(', ')
              : 'None'}
          </Text>
        )
      },
      {
        key: 'status',
        content: <Lozenge appearance={getStatusAppearance(brief.status)}>{brief.status}</Lozenge>
      },
      {
        key: 'actions',
        content: (
          <Button
            appearance={selectedBriefId === brief.id ? 'primary' : 'subtle'}
            onClick={() => setSelectedBriefId(brief.id)}
          >
            {selectedBriefId === brief.id ? 'Selected' : 'View'}
          </Button>
        )
      }
    ]
  }));

  return (
    <Box padding="space.300">
      <Stack space="space.300">
        {/* Top Header */}
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading size="large">ProcureFlow Intelligence</Heading>
            <Text>
              Module 1: Sourcing Brief Workspace — Structure sourcing needs, weighted evaluation
              criteria, and human-approved readiness using synthetic demo data.
            </Text>
          </Stack>
          <ButtonGroup>
            <LoadingButton isLoading={isSeeding} onClick={handleSeedDemoData}>
              Load Demo Briefs
            </LoadingButton>
            <Button appearance="subtle" onClick={loadBriefs} isDisabled={isLoading}>
              Refresh
            </Button>
            <Button appearance="primary" onClick={() => setActiveTab(1)}>
              New Sourcing Brief
            </Button>
          </ButtonGroup>
        </Inline>

        {/* Summary Metrics */}
        <Inline space="space.200">
          <Box padding="space.150" backgroundColor="color.background.neutral">
            <Inline space="space.100" alignBlock="center">
              <Text><Strong>Total Briefs:</Strong></Text>
              <Badge appearance="primary">{briefs.length}</Badge>
            </Inline>
          </Box>
          <Box padding="space.150" backgroundColor="color.background.neutral">
            <Inline space="space.100" alignBlock="center">
              <Text><Strong>Draft:</Strong></Text>
              <Badge>{draftCount}</Badge>
            </Inline>
          </Box>
          <Box padding="space.150" backgroundColor="color.background.neutral">
            <Inline space="space.100" alignBlock="center">
              <Text><Strong>In Review:</Strong></Text>
              <Badge appearance="primary">{reviewCount}</Badge>
            </Inline>
          </Box>
          <Box padding="space.150" backgroundColor="color.background.neutral">
            <Inline space="space.100" alignBlock="center">
              <Text><Strong>Approved:</Strong></Text>
              <Badge appearance="added">{approvedCount}</Badge>
            </Inline>
          </Box>
        </Inline>

        {/* Feedback Banners */}
        {errorMessage ? (
          <SectionMessage appearance="error" title="Action could not be completed">
            <Text>{errorMessage}</Text>
          </SectionMessage>
        ) : null}

        {warningMessages.length > 0 ? (
          <SectionMessage appearance="warning" title="Timeline Notice">
            {warningMessages.map((msg, idx) => (
              <Text key={idx}>{msg}</Text>
            ))}
          </SectionMessage>
        ) : null}

        {successMessage ? (
          <SectionMessage appearance="success" title="Saved">
            <Text>{successMessage}</Text>
          </SectionMessage>
        ) : null}

        {/* Main Workspace Tabs */}
        <Tabs id="procureflow-tabs" selected={activeTab} onChange={setActiveTab}>
          <TabList>
            <Tab>Sourcing Briefs ({briefs.length})</Tab>
            <Tab>Create Sourcing Brief</Tab>
            <Tab>Supplier Discovery</Tab>
            <Tab>Evaluation &amp; Comparison</Tab>
            <Tab>RFQ Generation</Tab>
            <Tab>Quotation Analysis</Tab>
            <Tab>Human Approval &amp; Selection</Tab>
          </TabList>

          <TabPanel>
            <Box paddingBlockStart="space.200">
              {isLoading ? (
                <Inline space="space.150" alignBlock="center">
                  <Spinner size="medium" />
                  <Text>Loading sourcing briefs from Forge storage...</Text>
                </Inline>
              ) : briefs.length === 0 ? (
                <EmptyState
                  header="No sourcing briefs yet"
                  description="Create your first Sourcing Brief or load synthetic demo briefs to explore the procurement workflow."
                  primaryAction={
                    <ButtonGroup>
                      <Button appearance="primary" onClick={() => setActiveTab(1)}>
                        Create Sourcing Brief
                      </Button>
                      <LoadingButton isLoading={isSeeding} onClick={handleSeedDemoData}>
                        Load Demo Briefs
                      </LoadingButton>
                    </ButtonGroup>
                  }
                />
              ) : (
                <Stack space="space.300">
                  <DynamicTable head={tableHead} rows={tableRows} />

                  {selectedBrief ? (
                    <Box padding="space.250" backgroundColor="color.background.neutral">
                      <Stack space="space.200">
                        <Inline spread="space-between" alignBlock="center">
                          <Stack space="space.050">
                            <Heading size="medium">
                              {selectedBrief.id}: {selectedBrief.title}
                            </Heading>
                            <Text>
                              Target Date: <Strong>{selectedBrief.targetDate}</Strong> | Synthetic
                              Demo Record: <Strong>{selectedBrief.isSynthetic ? 'Yes' : 'No'}</Strong>
                            </Text>
                          </Stack>
                          <Lozenge appearance={getStatusAppearance(selectedBrief.status)}>
                            {selectedBrief.status}
                          </Lozenge>
                        </Inline>

                        <Stack space="space.100">
                          <Text><Strong>Business Need:</Strong> {selectedBrief.businessNeed}</Text>
                          <Text><Strong>Scope:</Strong> {selectedBrief.scope}</Text>
                        </Stack>

                        <Stack space="space.050">
                          <Text><Strong>Requirements:</Strong></Text>
                          <List type="unordered">
                            {(selectedBrief.requirements || []).map((req, idx) => (
                              <ListItem key={idx}>{req}</ListItem>
                            ))}
                          </List>
                        </Stack>

                        <Stack space="space.050">
                          <Text><Strong>Weighted Evaluation Criteria (100% total):</Strong></Text>
                          <TagGroup>
                            {(selectedBrief.evaluationCriteria || []).map((criterion, idx) => (
                              <Tag key={idx} text={`${criterion.name}: ${criterion.weight}%`} />
                            ))}
                          </TagGroup>
                        </Stack>

                        <Stack space="space.050">
                          <Text>
                            <Strong>Linked Jira Issues:</Strong>{' '}
                            {Array.isArray(selectedBrief.linkedIssueKeys) &&
                            selectedBrief.linkedIssueKeys.length > 0
                              ? selectedBrief.linkedIssueKeys.join(', ')
                              : 'None linked yet (link from any Jira Issue Panel).'}
                          </Text>
                        </Stack>

                        <Stack space="space.100">
                          <Text>
                            <Strong>Human Approval Controls:</Strong> Status changes require explicit
                            human review.
                          </Text>
                          <ButtonGroup>
                            <LoadingButton
                              isLoading={updatingStatusId === selectedBrief.id}
                              isDisabled={selectedBrief.status === 'Draft'}
                              onClick={() => handleStatusChange(selectedBrief.id, 'Draft')}
                            >
                              Set Draft
                            </LoadingButton>
                            <LoadingButton
                              isLoading={updatingStatusId === selectedBrief.id}
                              isDisabled={selectedBrief.status === 'In Review'}
                              onClick={() => handleStatusChange(selectedBrief.id, 'In Review')}
                            >
                              Submit for Review
                            </LoadingButton>
                            <LoadingButton
                              appearance="primary"
                              isLoading={updatingStatusId === selectedBrief.id}
                              isDisabled={selectedBrief.status === 'Approved'}
                              onClick={() => handleStatusChange(selectedBrief.id, 'Approved')}
                            >
                              Approve Brief
                            </LoadingButton>
                            <LoadingButton
                              appearance="subtle"
                              isLoading={updatingStatusId === selectedBrief.id}
                              isDisabled={selectedBrief.status === 'Archived'}
                              onClick={() => handleStatusChange(selectedBrief.id, 'Archived')}
                            >
                              Archive
                            </LoadingButton>
                          </ButtonGroup>
                        </Stack>
                      </Stack>
                    </Box>
                  ) : null}
                </Stack>
              )}
            </Box>
          </TabPanel>

          <TabPanel>
            <Box paddingBlockStart="space.200">
              <Form onSubmit={handleCreateBrief}>
                <FormHeader title="Create Sourcing Brief">
                  <Text>
                    All records are stored as synthetic demo data in Forge KVS. Required fields are
                    marked with <RequiredAsterisk />.
                  </Text>
                </FormHeader>

                <FormSection>
                  <Stack space="space.200">
                    <Stack space="space.050">
                      <Label labelFor="brief-title">
                        Title <RequiredAsterisk />
                      </Label>
                      <Textfield
                        id="brief-title"
                        name="title"
                        placeholder="e.g., Corrugated Packaging Q3 Replenishment"
                        value={formState.title}
                        onChange={(e) => handleFieldChange('title', extractInputValue(e))}
                      />
                      {fieldErrors.title ? <ErrorMessage>{fieldErrors.title}</ErrorMessage> : null}
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="brief-need">
                        Business Need <RequiredAsterisk />
                      </Label>
                      <TextArea
                        id="brief-need"
                        name="businessNeed"
                        placeholder="Describe the business driver and expected outcome..."
                        value={formState.businessNeed}
                        onChange={(e) => handleFieldChange('businessNeed', extractInputValue(e))}
                      />
                      {fieldErrors.businessNeed ? (
                        <ErrorMessage>{fieldErrors.businessNeed}</ErrorMessage>
                      ) : null}
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="brief-scope">
                        Scope <RequiredAsterisk />
                      </Label>
                      <TextArea
                        id="brief-scope"
                        name="scope"
                        placeholder="Define quantities, regions, or categories in scope..."
                        value={formState.scope}
                        onChange={(e) => handleFieldChange('scope', extractInputValue(e))}
                      />
                      {fieldErrors.scope ? <ErrorMessage>{fieldErrors.scope}</ErrorMessage> : null}
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="brief-requirements">
                        Requirements (one per line or semicolon-separated) <RequiredAsterisk />
                      </Label>
                      <TextArea
                        id="brief-requirements"
                        name="requirements"
                        placeholder="ISO 9001 quality compliance&#10;Delivery within 14 calendar days"
                        value={formState.requirements}
                        onChange={(e) => handleFieldChange('requirements', extractInputValue(e))}
                      />
                      {fieldErrors.requirements ? (
                        <ErrorMessage>{fieldErrors.requirements}</ErrorMessage>
                      ) : null}
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="brief-target-date">
                        Target Date (YYYY-MM-DD) <RequiredAsterisk />
                      </Label>
                      <DatePicker
                        id="brief-target-date"
                        name="targetDate"
                        value={formState.targetDate}
                        onChange={(val) => handleFieldChange('targetDate', extractInputValue(val))}
                      />
                      <HelperMessage>
                        Past dates are permitted for demo scenarios with a non-blocking warning.
                      </HelperMessage>
                      {fieldErrors.targetDate ? (
                        <ErrorMessage>{fieldErrors.targetDate}</ErrorMessage>
                      ) : null}
                    </Stack>

                    <Stack space="space.050">
                      <Label labelFor="brief-linked-issues">
                        Linked Jira Issue Keys (optional, comma-separated)
                      </Label>
                      <Textfield
                        id="brief-linked-issues"
                        name="linkedIssueKeys"
                        placeholder="e.g., PROC-12, PROC-18"
                        value={formState.linkedIssueKeys}
                        onChange={(e) =>
                          handleFieldChange('linkedIssueKeys', extractInputValue(e))
                        }
                      />
                      {fieldErrors.linkedIssueKeys ? (
                        <ErrorMessage>{fieldErrors.linkedIssueKeys}</ErrorMessage>
                      ) : null}
                    </Stack>

                    {/* Structured Weighted Evaluation Criteria */}
                    <Stack space="space.100">
                      <Inline spread="space-between" alignBlock="center">
                        <Label labelFor="criteria-section">
                          Evaluation Criteria (must total 100%) <RequiredAsterisk />
                        </Label>
                        <Inline space="space.100" alignBlock="center">
                          <Lozenge
                            appearance={
                              Math.abs(totalCriteriaWeight - 100) < 0.001 ? 'success' : 'removed'
                            }
                          >
                            Total: {Number(totalCriteriaWeight.toFixed(2))}%
                          </Lozenge>
                          <Button appearance="subtle" onClick={handleResetCriteriaDefaults}>
                            Reset Defaults
                          </Button>
                          <Button onClick={handleAddCriterion}>Add Criterion</Button>
                        </Inline>
                      </Inline>

                      {criteriaRows.map((row, idx) => (
                        <Inline key={idx} space="space.100" alignBlock="center">
                          <Textfield
                            name={`criterion-name-${idx}`}
                            placeholder="Criterion name"
                            value={row.name}
                            onChange={(e) =>
                              handleCriterionChange(idx, 'name', extractInputValue(e))
                            }
                          />
                          <Textfield
                            name={`criterion-weight-${idx}`}
                            placeholder="Weight %"
                            value={String(row.weight)}
                            onChange={(e) =>
                              handleCriterionChange(idx, 'weight', extractInputValue(e))
                            }
                          />
                          <Button
                            appearance="subtle"
                            isDisabled={criteriaRows.length <= 1}
                            onClick={() => handleRemoveCriterion(idx)}
                          >
                            Remove
                          </Button>
                        </Inline>
                      ))}

                      {fieldErrors.evaluationCriteria ? (
                        <ErrorMessage>{fieldErrors.evaluationCriteria}</ErrorMessage>
                      ) : null}
                    </Stack>
                  </Stack>
                </FormSection>

                <FormFooter>
                  <ButtonGroup>
                    <Button appearance="subtle" onClick={() => setActiveTab(0)}>
                      Cancel
                    </Button>
                    <LoadingButton appearance="primary" type="submit" isLoading={isSubmitting}>
                      Save Sourcing Brief
                    </LoadingButton>
                  </ButtonGroup>
                </FormFooter>
              </Form>
            </Box>
          </TabPanel>

          <TabPanel>
            <SupplierDiscoveryTab briefs={briefs} defaultBriefId={selectedBriefId} />
          </TabPanel>

          <TabPanel>
            <SupplierEvaluationTab briefs={briefs} defaultBriefId={selectedBriefId} />
          </TabPanel>

          <TabPanel>
            <RfqGenerationTab briefs={briefs} defaultBriefId={selectedBriefId} />
          </TabPanel>

          <TabPanel>
            <QuotationAnalysisTab briefs={briefs} defaultBriefId={selectedBriefId} />
          </TabPanel>

          <TabPanel>
            <SupplierSelectionTab briefs={briefs} defaultBriefId={selectedBriefId} />
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DatePicker,
  EmptyState,
  ErrorMessage,
  Form,
  FormFooter,
  FormSection,
  Heading,
  HelperMessage,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  RequiredAsterisk,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Tag,
  TagGroup,
  Text,
  TextArea,
  Textfield,
  useProductContext
} from '@forge/react';
import { invoke } from '@forge/bridge';

const DEFAULT_CRITERIA = [
  { name: 'Price', weight: 40 },
  { name: 'Quality & Compliance', weight: 35 },
  { name: 'Lead Time', weight: 25 }
];

const INITIAL_QUICK_FORM = {
  title: '',
  businessNeed: '',
  scope: '',
  requirements: '',
  targetDate: ''
};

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

function extractInputValue(eventOrValue) {
  if (typeof eventOrValue === 'string') {
    return eventOrValue;
  }
  return eventOrValue?.target?.value ?? '';
}

const App = () => {
  const productContext = useProductContext();
  const contextIssueKey = String(productContext?.extension?.issue?.key || '').trim().toUpperCase();
  const [issueKey, setIssueKey] = useState('');
  const activeIssueKey = issueKey || contextIssueKey;
  const [linkedBriefs, setLinkedBriefs] = useState([]);
  const [availableBriefs, setAvailableBriefs] = useState([]);
  const [selectedLinkOption, setSelectedLinkOption] = useState(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isLinking, setIsLinking] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  const [quickForm, setQuickForm] = useState(INITIAL_QUICK_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [warningMessages, setWarningMessages] = useState([]);

  /**
   * Fetches sourcing briefs linked to the current Jira issue from the backend.
   */
  const loadIssueContext = async () => {
    setIsLoading(true);
    setErrorMessage('');

    try {
      const response = await invoke('getIssueBriefContext');
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Unable to load sourcing context.');
        return;
      }

      setIssueKey(response.issueKey || '');
      setLinkedBriefs(Array.isArray(response.linkedBriefs) ? response.linkedBriefs : []);
      setAvailableBriefs(
        Array.isArray(response.availableBriefs) ? response.availableBriefs : []
      );
    } catch (error) {
      setErrorMessage('Unexpected error while loading issue sourcing context.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadIssueContext();
  }, []);

  /**
   * Links a selected Sourcing Brief to the currently open Jira issue.
   */
  const handleLinkBrief = async () => {
    if (!selectedLinkOption?.value) {
      setErrorMessage('Select a Sourcing Brief to link.');
      return;
    }

    setIsLinking(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await invoke('linkBriefToIssue', { briefId: selectedLinkOption.value });
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Failed to link sourcing brief.');
        return;
      }

      const linked = response.brief;
      setLinkedBriefs((prev) => [linked, ...prev.filter((b) => b.id !== linked.id)]);
      setAvailableBriefs((prev) => prev.filter((b) => b.id !== linked.id));
      setSelectedLinkOption(null);
      setSuccessMessage(`Linked ${linked.id} to ${activeIssueKey}.`);
    } catch (error) {
      setErrorMessage('Unexpected error while linking sourcing brief.');
    } finally {
      setIsLinking(false);
    }
  };

  /**
   * Creates a new Sourcing Brief pre-linked to the currently open Jira issue.
   */
  const handleQuickCreate = async () => {
    setIsCreating(true);
    setErrorMessage('');
    setSuccessMessage('');
    setWarningMessages([]);
    setFieldErrors({});

    try {
      const response = await invoke('createBriefForIssue', {
        ...quickForm,
        evaluationCriteria: DEFAULT_CRITERIA
      });

      if (!response?.ok) {
        if (response?.errors) {
          setFieldErrors(response.errors);
        }
        setErrorMessage(response?.error || 'Please fix the highlighted validation errors.');
        return;
      }

      const created = response.brief;
      setLinkedBriefs((prev) => [created, ...prev.filter((b) => b.id !== created.id)]);
      setQuickForm(INITIAL_QUICK_FORM);
      setShowCreateForm(false);
      setWarningMessages(Array.isArray(response.warnings) ? response.warnings : []);
      setSuccessMessage(`Created Sourcing Brief ${created.id} linked to ${activeIssueKey}.`);
    } catch (error) {
      setErrorMessage('Unexpected error while creating sourcing brief.');
    } finally {
      setIsCreating(false);
    }
  };

  if (isLoading) {
    return (
      <Box padding="space.200">
        <Inline space="space.150" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading sourcing context...</Text>
        </Inline>
      </Box>
    );
  }

  const linkOptions = availableBriefs.map((brief) => ({
    label: `${brief.id} — ${brief.title}`,
    value: brief.id
  }));

  return (
    <Box padding="space.150">
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading size="small">ProcureFlow Sourcing Context</Heading>
            <Text>
              Issue: <Strong>{activeIssueKey || 'Unknown'}</Strong> | Linked Briefs:{' '}
              <Strong>{linkedBriefs.length}</Strong>
            </Text>
          </Stack>
          <ButtonGroup>
            <Button appearance="subtle" onClick={loadIssueContext}>
              Refresh
            </Button>
            <Button
              appearance="primary"
              onClick={() => setShowCreateForm((prev) => !prev)}
            >
              {showCreateForm ? 'Close Form' : 'New Brief'}
            </Button>
          </ButtonGroup>
        </Inline>

        {errorMessage ? (
          <SectionMessage appearance="error" title="Error">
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
          <SectionMessage appearance="success" title="Updated">
            <Text>{successMessage}</Text>
          </SectionMessage>
        ) : null}

        {/* Linked Sourcing Briefs */}
        {linkedBriefs.length === 0 ? (
          <EmptyState
            header="No sourcing brief linked to this issue"
            description="Link an existing Sourcing Brief below or create a new brief pre-linked to this Jira issue."
          />
        ) : (
          <Stack space="space.150">
            {linkedBriefs.map((brief) => (
              <Box key={brief.id} padding="space.150" backgroundColor="color.background.neutral">
                <Stack space="space.100">
                  <Inline spread="space-between" alignBlock="center">
                    <Text>
                      <Strong>{brief.id}</Strong>: {brief.title}
                    </Text>
                    <Lozenge appearance={getStatusAppearance(brief.status)}>{brief.status}</Lozenge>
                  </Inline>
                  <Text>
                    <Strong>Target Date:</Strong> {brief.targetDate} |{' '}
                    <Strong>Requirements:</Strong>{' '}
                    {Array.isArray(brief.requirements) ? brief.requirements.length : 0}
                  </Text>
                  <Text>
                    <Strong>Scope:</Strong> {brief.scope}
                  </Text>
                  <TagGroup>
                    {(brief.evaluationCriteria || []).map((c, idx) => (
                      <Tag key={idx} text={`${c.name}: ${c.weight}%`} />
                    ))}
                  </TagGroup>
                </Stack>
              </Box>
            ))}
          </Stack>
        )}

        {/* Link an Existing Brief */}
        {linkOptions.length > 0 ? (
          <Box padding="space.150" backgroundColor="color.background.neutral">
            <Stack space="space.100">
              <Label labelFor="link-brief-select">Link Existing Sourcing Brief</Label>
              <Select
                inputId="link-brief-select"
                options={linkOptions}
                value={selectedLinkOption}
                placeholder="Select a Sourcing Brief..."
                onChange={(opt) => setSelectedLinkOption(opt)}
              />
              <LoadingButton
                appearance="primary"
                isLoading={isLinking}
                isDisabled={!selectedLinkOption}
                onClick={handleLinkBrief}
              >
                Link to {activeIssueKey}
              </LoadingButton>
            </Stack>
          </Box>
        ) : null}

        {/* Quick Create Brief pre-linked to this issue */}
        {showCreateForm ? (
          <Box padding="space.150" backgroundColor="color.background.neutral">
            <Form onSubmit={handleQuickCreate}>
              <FormSection>
                <Stack space="space.150">
                  <Heading size="small">Create Brief for {activeIssueKey}</Heading>
                  <Text>
                    Uses default weighted criteria (Price 40%, Quality &amp; Compliance 35%, Lead
                    Time 25%). Edit criteria anytime in the Global Page workspace.
                  </Text>

                  <Stack space="space.050">
                    <Label labelFor="issue-brief-title">
                      Title <RequiredAsterisk />
                    </Label>
                    <Textfield
                      id="issue-brief-title"
                      name="title"
                      value={quickForm.title}
                      onChange={(e) =>
                        setQuickForm((prev) => ({ ...prev, title: extractInputValue(e) }))
                      }
                    />
                    {fieldErrors.title ? <ErrorMessage>{fieldErrors.title}</ErrorMessage> : null}
                  </Stack>

                  <Stack space="space.050">
                    <Label labelFor="issue-brief-need">
                      Business Need <RequiredAsterisk />
                    </Label>
                    <TextArea
                      id="issue-brief-need"
                      name="businessNeed"
                      value={quickForm.businessNeed}
                      onChange={(e) =>
                        setQuickForm((prev) => ({ ...prev, businessNeed: extractInputValue(e) }))
                      }
                    />
                    {fieldErrors.businessNeed ? (
                      <ErrorMessage>{fieldErrors.businessNeed}</ErrorMessage>
                    ) : null}
                  </Stack>

                  <Stack space="space.050">
                    <Label labelFor="issue-brief-scope">
                      Scope <RequiredAsterisk />
                    </Label>
                    <TextArea
                      id="issue-brief-scope"
                      name="scope"
                      value={quickForm.scope}
                      onChange={(e) =>
                        setQuickForm((prev) => ({ ...prev, scope: extractInputValue(e) }))
                      }
                    />
                    {fieldErrors.scope ? <ErrorMessage>{fieldErrors.scope}</ErrorMessage> : null}
                  </Stack>

                  <Stack space="space.050">
                    <Label labelFor="issue-brief-req">
                      Requirements (one per line) <RequiredAsterisk />
                    </Label>
                    <TextArea
                      id="issue-brief-req"
                      name="requirements"
                      value={quickForm.requirements}
                      onChange={(e) =>
                        setQuickForm((prev) => ({ ...prev, requirements: extractInputValue(e) }))
                      }
                    />
                    {fieldErrors.requirements ? (
                      <ErrorMessage>{fieldErrors.requirements}</ErrorMessage>
                    ) : null}
                  </Stack>

                  <Stack space="space.050">
                    <Label labelFor="issue-brief-date">
                      Target Date (YYYY-MM-DD) <RequiredAsterisk />
                    </Label>
                    <DatePicker
                      id="issue-brief-date"
                      name="targetDate"
                      value={quickForm.targetDate}
                      onChange={(val) =>
                        setQuickForm((prev) => ({ ...prev, targetDate: extractInputValue(val) }))
                      }
                    />
                    <HelperMessage>Past dates trigger a non-blocking warning.</HelperMessage>
                    {fieldErrors.targetDate ? (
                      <ErrorMessage>{fieldErrors.targetDate}</ErrorMessage>
                    ) : null}
                  </Stack>
                </Stack>
              </FormSection>

              <FormFooter>
                <ButtonGroup>
                  <Button appearance="subtle" onClick={() => setShowCreateForm(false)}>
                    Cancel
                  </Button>
                  <LoadingButton appearance="primary" type="submit" isLoading={isCreating}>
                    Create &amp; Link Brief
                  </LoadingButton>
                </ButtonGroup>
              </FormFooter>
            </Form>
          </Box>
        ) : null}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

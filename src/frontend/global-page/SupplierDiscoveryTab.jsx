import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Label,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  SectionMessage,
  SectionMessageAction,
  Select,
  Spinner,
  Stack,
  Strong,
  Tag,
  TagGroup,
  Text,
  Textfield
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { filterSuppliers } from '../../domain/supplier-intelligence.js';
import { fetchBriefShortlistWithRetry } from './shortlist-loader.js';

function getSupplierStatusAppearance(status) {
  switch (status) {
    case 'Active':
      return 'success';
    case 'Provisional':
      return 'inprogress';
    case 'Under Review':
      return 'moved';
    default:
      return 'removed';
  }
}

function getFitAppearance(fitLevel) {
  switch (fitLevel) {
    case 'Strong Fit':
      return 'success';
    case 'Partial Fit':
      return 'inprogress';
    default:
      return 'removed';
  }
}

function extractValue(eventOrValue) {
  if (typeof eventOrValue === 'string') {
    return eventOrValue;
  }
  return eventOrValue?.target?.value ?? '';
}

/**
 * Module 2 UI Kit panel: Supplier Discovery & Intelligence.
 * Supports local search/filtering, synthetic supplier profile inspection,
 * deterministic explainable fit assessment, and persisted brief shortlists.
 */
const SupplierDiscoveryTab = ({ briefs, defaultBriefId }) => {
  const [allSuppliers, setAllSuppliers] = useState([]);
  const [filterOptions, setFilterOptions] = useState({
    categories: [],
    locations: [],
    certifications: [],
    statuses: [],
    capabilities: []
  });

  const [isLoadingSuppliers, setIsLoadingSuppliers] = useState(true);
  const [selectedSupplierId, setSelectedSupplierId] = useState(null);

  // Local search & filter state (zero external API calls)
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [selectedCertification, setSelectedCertification] = useState(null);
  const [selectedStatus, setSelectedStatus] = useState(null);
  const [selectedCapability, setSelectedCapability] = useState(null);

  // Brief context for explainable fit + shortlist
  const [activeBriefId, setActiveBriefId] = useState(defaultBriefId || '');
  const [fitAssessment, setFitAssessment] = useState(null);
  const [isAssessingFit, setIsAssessingFit] = useState(false);

  const [shortlist, setShortlist] = useState({
    sourcingBriefId: '',
    supplierIds: [],
    updatedAt: null
  });
  const [isLoadingShortlist, setIsLoadingShortlist] = useState(false);
  const [isUpdatingShortlist, setIsUpdatingShortlist] = useState(false);

  const [errorMessage, setErrorMessage] = useState('');
  const [shortlistError, setShortlistError] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  const loadSuppliers = async () => {
    setIsLoadingSuppliers(true);
    setErrorMessage('');

    try {
      const response = await invoke('listSuppliers');
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Unable to load supplier directory.');
        return;
      }

      const loaded = Array.isArray(response.suppliers) ? response.suppliers : [];
      setAllSuppliers(loaded);
      if (response.filterOptions) {
        setFilterOptions(response.filterOptions);
      }
      if (loaded.length > 0 && !selectedSupplierId) {
        setSelectedSupplierId(loaded[0].id);
      }
    } catch (error) {
      setErrorMessage('Unexpected error while loading supplier directory.');
    } finally {
      setIsLoadingSuppliers(false);
    }
  };

  useEffect(() => {
    loadSuppliers();
  }, []);

  // Keep activeBriefId aligned if briefs load after mount
  useEffect(() => {
    if (!activeBriefId && Array.isArray(briefs) && briefs.length > 0) {
      setActiveBriefId(defaultBriefId || briefs[0].id);
    }
  }, [briefs, defaultBriefId]);

  const loadShortlist = async (briefId) => {
    // Always clear stale shortlist error state before starting a fresh load.
    setErrorMessage('');
    setShortlistError(false);

    if (!briefId) {
      setShortlist({ sourcingBriefId: '', supplierIds: [], updatedAt: null });
      return;
    }

    setIsLoadingShortlist(true);
    try {
      const result = await fetchBriefShortlistWithRetry(briefId, invoke);
      if (result.ok && result.shortlist) {
        setShortlist(result.shortlist);
        setShortlistError(false);
      } else {
        setShortlist({ sourcingBriefId: briefId, supplierIds: [], updatedAt: null });
        setShortlistError(true);
        setErrorMessage(result.error || 'Unable to load sourcing brief shortlist.');
      }
    } finally {
      setIsLoadingShortlist(false);
    }
  };

  useEffect(() => {
    loadShortlist(activeBriefId);
  }, [activeBriefId]);

  // Recompute explainable fit when selected supplier or brief changes
  useEffect(() => {
    const runFitAssessment = async () => {
      if (!selectedSupplierId || !activeBriefId) {
        setFitAssessment(null);
        return;
      }

      setIsAssessingFit(true);
      try {
        const response = await invoke('assessSupplierFitForBrief', {
          supplierId: selectedSupplierId,
          briefId: activeBriefId
        });
        if (response?.ok) {
          setFitAssessment(response.assessment);
        } else {
          setFitAssessment(null);
        }
      } catch (error) {
        setFitAssessment(null);
      } finally {
        setIsAssessingFit(false);
      }
    };

    runFitAssessment();
  }, [selectedSupplierId, activeBriefId]);

  const filteredSuppliers = filterSuppliers(allSuppliers, {
    query: searchQuery,
    category: selectedCategory?.value || '',
    location: selectedLocation?.value || '',
    certification: selectedCertification?.value || '',
    status: selectedStatus?.value || '',
    capability: selectedCapability?.value || ''
  });

  const selectedSupplier =
    allSuppliers.find((s) => s.id === selectedSupplierId) || null;
  const activeBrief = (briefs || []).find((b) => b.id === activeBriefId) || null;
  const isSelectedShortlisted =
    Boolean(selectedSupplier) && shortlist.supplierIds.includes(selectedSupplier.id);

  const handleClearFilters = () => {
    setSearchQuery('');
    setSelectedCategory(null);
    setSelectedLocation(null);
    setSelectedCertification(null);
    setSelectedStatus(null);
    setSelectedCapability(null);
  };

  const handleAddToShortlist = async (supplierId) => {
    if (!activeBriefId) {
      setErrorMessage('Select a Sourcing Brief first to manage its shortlist.');
      return;
    }

    setIsUpdatingShortlist(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await invoke('addToBriefShortlist', {
        briefId: activeBriefId,
        supplierId
      });
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Unable to add supplier to shortlist.');
        return;
      }

      setShortlist(response.shortlist);
      setSuccessMessage(`Added ${supplierId} to ${activeBriefId} shortlist.`);
    } catch (error) {
      setErrorMessage('Unexpected error while updating shortlist.');
    } finally {
      setIsUpdatingShortlist(false);
    }
  };

  const handleRemoveFromShortlist = async (supplierId) => {
    if (!activeBriefId) {
      return;
    }

    setIsUpdatingShortlist(true);
    setErrorMessage('');
    setSuccessMessage('');

    try {
      const response = await invoke('removeFromBriefShortlist', {
        briefId: activeBriefId,
        supplierId
      });
      if (!response?.ok) {
        setErrorMessage(response?.error || 'Unable to remove supplier from shortlist.');
        return;
      }

      setShortlist(response.shortlist);
      setSuccessMessage(`Removed ${supplierId} from ${activeBriefId} shortlist.`);
    } catch (error) {
      setErrorMessage('Unexpected error while updating shortlist.');
    } finally {
      setIsUpdatingShortlist(false);
    }
  };

  const briefOptions = (briefs || []).map((b) => ({
    label: `${b.id} — ${b.title}`,
    value: b.id
  }));
  const selectedBriefOption = briefOptions.find((o) => o.value === activeBriefId) || null;

  const toSelectOptions = (items) =>
    (items || []).map((item) => ({ label: item, value: item }));

  const directoryHead = {
    cells: [
      { key: 'id', content: 'ID' },
      { key: 'name', content: 'Company Name' },
      { key: 'category', content: 'Category' },
      { key: 'location', content: 'Country / Locations' },
      { key: 'leadTime', content: 'Lead Time' },
      { key: 'moq', content: 'MOQ' },
      { key: 'status', content: 'Status' },
      { key: 'action', content: 'Action' }
    ]
  };

  const directoryRows = filteredSuppliers.map((supplier) => ({
    key: supplier.id,
    cells: [
      { key: 'id', content: <Text><Strong>{supplier.id}</Strong></Text> },
      { key: 'name', content: <Text>{supplier.name}</Text> },
      { key: 'category', content: <Text>{supplier.category}</Text> },
      {
        key: 'location',
        content: (
          <Text>
            {supplier.country} ({(supplier.operatingLocations || []).join(', ')})
          </Text>
        )
      },
      { key: 'leadTime', content: <Text>{supplier.leadTimeDays} days</Text> },
      {
        key: 'moq',
        content: (
          <Text>
            {supplier.moq !== null && supplier.moq !== undefined
              ? `${supplier.moq} ${supplier.moqUnit || ''}`.trim()
              : 'N/A'}
          </Text>
        )
      },
      {
        key: 'status',
        content: (
          <Lozenge appearance={getSupplierStatusAppearance(supplier.status)}>
            {supplier.status}
          </Lozenge>
        )
      },
      {
        key: 'action',
        content: (
          <Button
            appearance={selectedSupplierId === supplier.id ? 'primary' : 'subtle'}
            onClick={() => setSelectedSupplierId(supplier.id)}
          >
            {selectedSupplierId === supplier.id ? 'Inspecting' : 'Inspect'}
          </Button>
        )
      }
    ]
  }));

  const shortlistedSuppliers = shortlist.supplierIds
    .map((id) => allSuppliers.find((s) => s.id === id))
    .filter(Boolean);

  return (
    <Box paddingBlockStart="space.200">
      <Stack space="space.300">
        <SectionMessage appearance="info" title="Synthetic Supplier Directory (Demo Data Only)">
          <Text>
            All supplier profiles, certifications, and performance indicators below are fictional
            synthetic records for demonstration. Fit assessments are deterministic rules—not AI
            recommendations—and require human verification.
          </Text>
        </SectionMessage>

        {errorMessage ? (
          <SectionMessage
            appearance="error"
            title="Supplier Action Error"
            actions={
              shortlistError && activeBriefId
                ? [
                    <SectionMessageAction
                      key="retry-shortlist"
                      onClick={() => loadShortlist(activeBriefId)}
                    >
                      Retry
                    </SectionMessageAction>
                  ]
                : undefined
            }
          >
            <Text>{errorMessage}</Text>
          </SectionMessage>
        ) : null}

        {successMessage ? (
          <SectionMessage appearance="success" title="Shortlist Updated">
            <Text>{successMessage}</Text>
          </SectionMessage>
        ) : null}

        {/* Search & Local Filters */}
        <Box padding="space.200" backgroundColor="color.background.neutral">
          <Stack space="space.150">
            <Inline spread="space-between" alignBlock="center">
              <Heading size="small">
                Search &amp; Filter Suppliers ({filteredSuppliers.length} of {allSuppliers.length})
              </Heading>
              <Button appearance="subtle" onClick={handleClearFilters}>
                Clear Filters
              </Button>
            </Inline>

            <Textfield
              name="supplier-search"
              placeholder="Search by company name, category, location, or capability..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(extractValue(e))}
            />

            <Inline space="space.150">
              <Box>
                <Label labelFor="filter-category">Category</Label>
                <Select
                  inputId="filter-category"
                  isClearable
                  placeholder="All categories"
                  options={toSelectOptions(filterOptions.categories)}
                  value={selectedCategory}
                  onChange={setSelectedCategory}
                />
              </Box>
              <Box>
                <Label labelFor="filter-location">Location</Label>
                <Select
                  inputId="filter-location"
                  isClearable
                  placeholder="All locations"
                  options={toSelectOptions(filterOptions.locations)}
                  value={selectedLocation}
                  onChange={setSelectedLocation}
                />
              </Box>
              <Box>
                <Label labelFor="filter-cert">Certification</Label>
                <Select
                  inputId="filter-cert"
                  isClearable
                  placeholder="All certifications"
                  options={toSelectOptions(filterOptions.certifications)}
                  value={selectedCertification}
                  onChange={setSelectedCertification}
                />
              </Box>
              <Box>
                <Label labelFor="filter-status">Status</Label>
                <Select
                  inputId="filter-status"
                  isClearable
                  placeholder="All statuses"
                  options={toSelectOptions(filterOptions.statuses)}
                  value={selectedStatus}
                  onChange={setSelectedStatus}
                />
              </Box>
              <Box>
                <Label labelFor="filter-capability">Capability</Label>
                <Select
                  inputId="filter-capability"
                  isClearable
                  placeholder="All capabilities"
                  options={toSelectOptions(filterOptions.capabilities)}
                  value={selectedCapability}
                  onChange={setSelectedCapability}
                />
              </Box>
            </Inline>
          </Stack>
        </Box>

        {/* Directory Table */}
        {isLoadingSuppliers ? (
          <Inline space="space.150" alignBlock="center">
            <Spinner size="medium" />
            <Text>Loading synthetic supplier directory...</Text>
          </Inline>
        ) : filteredSuppliers.length === 0 ? (
          <EmptyState
            header="No matching suppliers found"
            description="Adjust your search text or clear one or more filters to view synthetic supplier records."
            primaryAction={<Button onClick={handleClearFilters}>Clear Filters</Button>}
          />
        ) : (
          <DynamicTable head={directoryHead} rows={directoryRows} />
        )}

        {/* Supplier Profile + Explainable Fit */}
        {selectedSupplier ? (
          <Box padding="space.250" backgroundColor="color.background.neutral">
            <Stack space="space.200">
              <Inline spread="space-between" alignBlock="center">
                <Stack space="space.050">
                  <Heading size="medium">
                    {selectedSupplier.id}: {selectedSupplier.name}
                  </Heading>
                  <Text>
                    {selectedSupplier.category} | {selectedSupplier.country} |{' '}
                    <Strong>{selectedSupplier.yearsInBusiness} years</Strong> in business
                  </Text>
                </Stack>
                <Inline space="space.100" alignBlock="center">
                  <Lozenge appearance="moved">Synthetic Demo Record</Lozenge>
                  <Lozenge appearance={getSupplierStatusAppearance(selectedSupplier.status)}>
                    {selectedSupplier.status}
                  </Lozenge>
                </Inline>
              </Inline>

              <Text>{selectedSupplier.summary}</Text>

              <Inline space="space.300">
                <Text>
                  <Strong>Operating Locations:</Strong>{' '}
                  {(selectedSupplier.operatingLocations || []).join(', ')}
                </Text>
                <Text>
                  <Strong>Typical Lead Time:</Strong> {selectedSupplier.leadTimeDays} days
                </Text>
                <Text>
                  <Strong>MOQ:</Strong>{' '}
                  {selectedSupplier.moq !== null && selectedSupplier.moq !== undefined
                    ? `${selectedSupplier.moq} ${selectedSupplier.moqUnit || ''}`.trim()
                    : 'Not applicable'}
                </Text>
              </Inline>

              <Stack space="space.050">
                <Text><Strong>Capabilities:</Strong></Text>
                <TagGroup>
                  {(selectedSupplier.capabilities || []).map((cap, idx) => (
                    <Tag key={idx} text={cap} />
                  ))}
                </TagGroup>
              </Stack>

              <Stack space="space.050">
                <Text><Strong>Certifications (Synthetic Claims):</Strong></Text>
                <TagGroup>
                  {(selectedSupplier.certifications || []).map((cert, idx) => (
                    <Tag key={idx} text={cert} />
                  ))}
                </TagGroup>
              </Stack>

              <Box padding="space.150" backgroundColor="color.background.input">
                <Stack space="space.050">
                  <Text>
                    <Strong>Synthetic Performance Indicators (Not Verified):</Strong> On-Time:{' '}
                    {selectedSupplier.performanceIndicators?.onTimeRatePct}% | Quality Pass:{' '}
                    {selectedSupplier.performanceIndicators?.qualityPassRatePct}% | Response SLA:{' '}
                    {selectedSupplier.performanceIndicators?.responseSlaHours}h
                  </Text>
                  <Text>
                    <Strong>Data Source:</Strong> {selectedSupplier.dataSource} |{' '}
                    <Strong>Last Updated:</Strong> {selectedSupplier.lastUpdated}
                  </Text>
                </Stack>
              </Box>

              {/* Explainable Fit Assessment & Shortlist Action */}
              <Stack space="space.150">
                <Inline spread="space-between" alignBlock="center">
                  <Heading size="small">Explainable Fit &amp; Shortlist Target Brief</Heading>
                  {activeBrief ? (
                    isSelectedShortlisted ? (
                      <LoadingButton
                        appearance="subtle"
                        isLoading={isUpdatingShortlist}
                        onClick={() => handleRemoveFromShortlist(selectedSupplier.id)}
                      >
                        Remove from Shortlist
                      </LoadingButton>
                    ) : (
                      <LoadingButton
                        appearance="primary"
                        isLoading={isUpdatingShortlist}
                        onClick={() => handleAddToShortlist(selectedSupplier.id)}
                      >
                        Add to Shortlist
                      </LoadingButton>
                    )
                  ) : null}
                </Inline>

                {briefOptions.length === 0 ? (
                  <SectionMessage appearance="warning" title="No Sourcing Brief available">
                    <Text>
                      Create or load a Sourcing Brief in Tab 1 to run fit assessment and manage a
                      shortlist.
                    </Text>
                  </SectionMessage>
                ) : (
                  <Stack space="space.150">
                    <Label labelFor="fit-brief-select">Evaluate Against Sourcing Brief</Label>
                    <Select
                      inputId="fit-brief-select"
                      options={briefOptions}
                      value={selectedBriefOption}
                      onChange={(opt) => setActiveBriefId(opt?.value || '')}
                    />

                    {isAssessingFit ? (
                      <Inline space="space.100" alignBlock="center">
                        <Spinner size="small" />
                        <Text>Computing deterministic fit assessment...</Text>
                      </Inline>
                    ) : fitAssessment ? (
                      <Box padding="space.200" backgroundColor="color.background.input">
                        <Stack space="space.150">
                          <Inline spread="space-between" alignBlock="center">
                            <Text>
                              <Strong>Fit Result:</Strong> {fitAssessment.fitScore}/100
                            </Text>
                            <Inline space="space.100" alignBlock="center">
                              <Lozenge
                                appearance={fitAssessment.eligibilityPassed ? 'success' : 'removed'}
                              >
                                {fitAssessment.eligibilityPassed
                                  ? 'Eligibility: Passed'
                                  : 'Eligibility: Failed'}
                              </Lozenge>
                              <Lozenge appearance={getFitAppearance(fitAssessment.fitLevel)}>
                                {fitAssessment.fitLevel}
                              </Lozenge>
                            </Inline>
                          </Inline>

                          <Text>{fitAssessment.explanation}</Text>

                          <Stack space="space.050">
                            <Text><Strong>Matching Requirements:</Strong></Text>
                            {fitAssessment.matchingRequirements.length === 0 ? (
                              <Text>None identified.</Text>
                            ) : (
                              <List type="unordered">
                                {fitAssessment.matchingRequirements.map((item, idx) => (
                                  <ListItem key={idx}>{item}</ListItem>
                                ))}
                              </List>
                            )}
                          </Stack>

                          <Stack space="space.050">
                            <Text><Strong>Missing Requirements / Gaps:</Strong></Text>
                            {fitAssessment.missingRequirements.length === 0 ? (
                              <Text>No gaps identified against explicit brief rules.</Text>
                            ) : (
                              <List type="unordered">
                                {fitAssessment.missingRequirements.map((item, idx) => (
                                  <ListItem key={idx}>{item}</ListItem>
                                ))}
                              </List>
                            )}
                          </Stack>
                        </Stack>
                      </Box>
                    ) : null}
                  </Stack>
                )}
              </Stack>
            </Stack>
          </Box>
        ) : null}

        {/* Sourcing Brief Shortlist Section */}
        {activeBrief ? (
          <Box padding="space.250" backgroundColor="color.background.neutral">
            <Stack space="space.150">
              <Inline spread="space-between" alignBlock="center">
                <Heading size="small">
                  Shortlist for {activeBrief.id}: {activeBrief.title}
                </Heading>
                <Lozenge appearance="inprogress">
                  {shortlistedSuppliers.length} Shortlisted
                </Lozenge>
              </Inline>

              {isLoadingShortlist ? (
                <Inline space="space.100" alignBlock="center">
                  <Spinner size="small" />
                  <Text>Loading persisted shortlist...</Text>
                </Inline>
              ) : shortlistedSuppliers.length === 0 ? (
                <Text>
                  No suppliers shortlisted for {activeBrief.id} yet. Select a supplier above and
                  click &quot;Add to Shortlist&quot;.
                </Text>
              ) : (
                <Stack space="space.100">
                  {shortlistedSuppliers.map((sup) => (
                    <Box key={sup.id} padding="space.150" backgroundColor="color.background.input">
                      <Inline spread="space-between" alignBlock="center">
                        <Stack space="space.050">
                          <Text>
                            <Strong>{sup.id}</Strong>: {sup.name} ({sup.category})
                          </Text>
                          <Text>
                            Lead Time: {sup.leadTimeDays} days | Status: {sup.status}
                          </Text>
                        </Stack>
                        <ButtonGroup>
                          <Button appearance="subtle" onClick={() => setSelectedSupplierId(sup.id)}>
                            Inspect
                          </Button>
                          <LoadingButton
                            appearance="subtle"
                            isLoading={isUpdatingShortlist}
                            onClick={() => handleRemoveFromShortlist(sup.id)}
                          >
                            Remove
                          </LoadingButton>
                        </ButtonGroup>
                      </Inline>
                    </Box>
                  ))}
                </Stack>
              )}
            </Stack>
          </Box>
        ) : null}
      </Stack>
    </Box>
  );
};

export default SupplierDiscoveryTab;

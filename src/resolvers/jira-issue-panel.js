import Resolver from '@forge/resolver';
import {
  createBrief,
  linkBriefToIssue,
  listBriefs
} from '../storage/sourcing-brief-repo.js';

const resolver = new Resolver();

/**
 * Extracts the current Jira issue key from Forge's native resolver context.
 * Using req.context avoids requiring extra Jira REST API permission scopes.
 *
 * @param {object} req
 * @returns {string}
 */
function getIssueKeyFromContext(req) {
  return String(req?.context?.extension?.issue?.key || '').trim().toUpperCase();
}

/**
 * Loads Sourcing Briefs linked to the current Jira issue, plus unlinked briefs
 * that the user can attach to this issue.
 */
resolver.define('getIssueBriefContext', async (req) => {
  try {
    const issueKey = getIssueKeyFromContext(req);
    if (!issueKey) {
      return {
        ok: false,
        error: 'Jira issue context was not provided by Forge.'
      };
    }

    const allBriefs = await listBriefs();
    const linkedBriefs = allBriefs.filter(
      (brief) => Array.isArray(brief.linkedIssueKeys) && brief.linkedIssueKeys.includes(issueKey)
    );
    const availableBriefs = allBriefs.filter(
      (brief) => !Array.isArray(brief.linkedIssueKeys) || !brief.linkedIssueKeys.includes(issueKey)
    );

    return {
      ok: true,
      issueKey,
      linkedBriefs,
      availableBriefs
    };
  } catch (error) {
    console.error('getIssueBriefContext failed:', error);
    return {
      ok: false,
      error: 'Unable to load sourcing context for this Jira issue.'
    };
  }
});

/**
 * Links an existing Sourcing Brief to the currently open Jira issue.
 */
resolver.define('linkBriefToIssue', async (req) => {
  try {
    const issueKey = getIssueKeyFromContext(req);
    if (!issueKey) {
      return {
        ok: false,
        error: 'Jira issue context was not provided by Forge.'
      };
    }

    const briefId = req?.payload?.briefId;
    return await linkBriefToIssue(briefId, issueKey);
  } catch (error) {
    console.error('linkBriefToIssue failed:', error);
    return {
      ok: false,
      error: 'Unable to link sourcing brief to this Jira issue.'
    };
  }
});

/**
 * Creates a new Sourcing Brief pre-linked to the currently open Jira issue.
 */
resolver.define('createBriefForIssue', async (req) => {
  try {
    const issueKey = getIssueKeyFromContext(req);
    if (!issueKey) {
      return {
        ok: false,
        error: 'Jira issue context was not provided by Forge.',
        warnings: []
      };
    }

    const payload = req?.payload || {};
    const existingKeys = Array.isArray(payload.linkedIssueKeys) ? payload.linkedIssueKeys : [];
    return await createBrief({
      ...payload,
      linkedIssueKeys: [...existingKeys, issueKey]
    });
  } catch (error) {
    console.error('createBriefForIssue failed:', error);
    return {
      ok: false,
      error: 'Unable to create sourcing brief for this Jira issue.',
      warnings: []
    };
  }
});

export const handler = resolver.getDefinitions();

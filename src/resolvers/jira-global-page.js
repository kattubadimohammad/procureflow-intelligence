import Resolver from '@forge/resolver';
import {
  createBrief,
  listBriefs,
  seedDemoBriefs,
  updateBriefStatus
} from '../storage/sourcing-brief-repo.js';

const resolver = new Resolver();

/**
 * Returns all persisted Sourcing Briefs for the Global Page workspace.
 */
resolver.define('listBriefs', async () => {
  try {
    const briefs = await listBriefs();
    return { ok: true, briefs };
  } catch (error) {
    console.error('listBriefs failed:', error);
    return {
      ok: false,
      error: 'Unable to load sourcing briefs from Forge storage.'
    };
  }
});

/**
 * Validates and persists a new Sourcing Brief from the Global Page form.
 */
resolver.define('createBrief', async (req) => {
  try {
    return await createBrief(req?.payload || {});
  } catch (error) {
    console.error('createBrief failed:', error);
    return {
      ok: false,
      error: 'Unable to save sourcing brief to Forge storage.',
      warnings: []
    };
  }
});

/**
 * Updates the status of a Sourcing Brief via an explicit human action.
 */
resolver.define('updateBriefStatus', async (req) => {
  try {
    const { id, status } = req?.payload || {};
    return await updateBriefStatus(id, status);
  } catch (error) {
    console.error('updateBriefStatus failed:', error);
    return {
      ok: false,
      error: 'Unable to update sourcing brief status.'
    };
  }
});

/**
 * Loads synthetic demo Sourcing Briefs into Forge KVS when requested by the user.
 */
resolver.define('seedDemoBriefs', async () => {
  try {
    const result = await seedDemoBriefs();
    return { ok: true, ...result };
  } catch (error) {
    console.error('seedDemoBriefs failed:', error);
    return {
      ok: false,
      error: 'Unable to load synthetic demo sourcing briefs.'
    };
  }
});

export const handler = resolver.getDefinitions();

// @ts-check
// The feature registry (PLATFORM-STANDARD §5). Read a switch only with featureOn / requireFeature; an unknown name throws,
// and a static test fails on one. Off hides and never deletes. A new feature gets an entry here when it is built.
import { createFeatures } from '@simplexit/features';

export const F = createFeatures([
  { key: 'updates', label: 'Updates', group: 'Website', stage: 'ga', default_for_new: true },
  { key: 'own_domain', label: 'Own web address', group: 'Website', stage: 'ga', default_for_new: true },
]);
export const { featureOn, requireFeature, effectiveFeatures, changeFeatures } = F;

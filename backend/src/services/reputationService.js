import User from '../models/User.js';

const OUTCOME_DELTAS = {
  approved: { reputation: 2, stat: 'approvedCount' },
  flagged: { reputation: -5, stat: 'flaggedCount' },
  blocked: { reputation: -10, stat: 'blockedCount' },
  mixed: { reputation: -2, stat: 'flaggedCount' },
};

const clampScore = (expr) => ({ $min: [200, { $max: [0, expr] }] });

export async function updateUserReputation(userId, overallOutcome) {
  const delta = OUTCOME_DELTAS[overallOutcome];
  if (!delta) return;

  // Pipeline update so the score stays within the schema's 0-200 range ($inc skips validators).
  await User.updateOne({ _id: userId }, [
    {
      $set: {
        reputationScore: clampScore({ $add: [{ $ifNull: ['$reputationScore', 100] }, delta.reputation] }),
        totalSubmissions: { $add: [{ $ifNull: ['$totalSubmissions', 0] }, 1] },
        [delta.stat]: { $add: [{ $ifNull: [`$${delta.stat}`, 0] }, 1] },
      },
    },
  ]);
}

/** Give back the penalty for an image whose verdict was overturned on appeal. */
export async function restoreReputation(userId, originalOutcome) {
  const delta = OUTCOME_DELTAS[originalOutcome];
  if (!delta || delta.reputation >= 0) return;
  await User.updateOne({ _id: userId }, [
    {
      $set: {
        reputationScore: clampScore({ $add: [{ $ifNull: ['$reputationScore', 100] }, -delta.reputation] }),
        [delta.stat]: { $max: [0, { $subtract: [{ $ifNull: [`$${delta.stat}`, 0] }, 1] }] },
        approvedCount: { $add: [{ $ifNull: ['$approvedCount', 0] }, 1] },
      },
    },
  ]);
}

export function getReputationTier(score) {
  if (score >= 100) return { label: 'Trusted', color: 'cleared' };
  if (score >= 70) return { label: 'Good standing', color: 'cleared' };
  if (score >= 40) return { label: 'Needs review', color: 'signal' };
  return { label: 'At risk', color: 'blocked' };
}

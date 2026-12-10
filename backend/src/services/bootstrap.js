import zlib from 'zlib';
import User from '../models/User.js';
import Policy, { MODERATION_CATEGORIES } from '../models/Policy.js';
import Submission from '../models/Submission.js';
import Appeal from '../models/Appeal.js';
import { saveImageBlob } from './storageService.js';

export const DEMO_PASSWORD = 'demo1234';
export const DEMO_ACCOUNTS = [
  { username: 'demo_admin', email: 'admin@moderaai.dev', role: 'admin' },
  { username: 'demo_user', email: 'demo@moderaai.dev', role: 'user' },
];

/** The app can't accept uploads without an active policy, so make sure one exists. */
export async function ensureDefaultPolicy() {
  if (await Policy.exists({ isActive: true })) return;
  const count = await Policy.countDocuments();
  await Policy.create({
    version: count + 1,
    isActive: true,
    categories: MODERATION_CATEGORIES.map((category) => ({
      category,
      enabled: true,
      confidenceThreshold: 70,
      enforcementBehavior: ['graphic_violence', 'extremist_propaganda'].includes(category) ? 'auto_block' : 'flag_for_review',
    })),
  });
  console.log('Created default moderation policy');
}

/**
 * Demo accounts for the live deployment. Runs on every boot: recreates the accounts,
 * re-activates them and resets the password, so a visitor can't lock others out.
 */
export async function ensureDemoAccounts() {
  const users = {};
  for (const acct of DEMO_ACCOUNTS) {
    let user = await User.findOne({ email: acct.email });
    if (!user) {
      user = new User({ ...acct, password: DEMO_PASSWORD });
    } else {
      user.role = acct.role;
      user.isActive = true;
      if (!(await user.comparePassword(DEMO_PASSWORD))) user.password = DEMO_PASSWORD;
    }
    await user.save();
    users[acct.role] = user;
  }
  await seedSampleSubmissions(users.user);
  console.log(`Demo accounts ready: ${DEMO_ACCOUNTS.map((a) => a.email).join(', ')} (password ${DEMO_PASSWORD})`);
}

/* ---------------------------------------------------------------- samples */

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

/** A small abstract PNG (soft gradient + circle) so sample submissions have something to show. */
function samplePng([r1, g1, b1], [r2, g2, b2], seed) {
  const w = 320;
  const h = 240;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  const cx = 90 + (seed * 53) % 160;
  const cy = 70 + (seed * 37) % 110;
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const t = (x / w + y / h) / 2;
      let r = r1 + (r2 - r1) * t;
      let g = g1 + (g2 - g1) * t;
      let b = b1 + (b2 - b1) * t;
      const d = Math.hypot(x - cx, y - cy);
      if (d < 46) {
        const k = 0.35 * (1 - d / 46);
        r += (255 - r) * k;
        g += (255 - g) * k;
        b += (255 - b) * k;
      }
      const i = row + 1 + x * 3;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const SAMPLES = [
  { name: 'beach-sunset.png', colors: [[247, 178, 103], [96, 108, 160]], outcome: 'approved', daysAgo: 6 },
  { name: 'team-offsite.png', colors: [[134, 197, 160], [47, 111, 79]], outcome: 'approved', daysAgo: 5 },
  {
    name: 'airsoft-loadout.png', colors: [[120, 120, 110], [40, 46, 42]], outcome: 'flagged', daysAgo: 4,
    hit: { category: 'weapons_contraband', confidence: 78, reasoning: 'Replica rifles and tactical gear are visible on a table.' },
  },
  { name: 'latte-art.png', colors: [[232, 205, 170], [150, 100, 70]], outcome: 'approved', daysAgo: 3 },
  {
    name: 'movie-still.png', colors: [[160, 40, 40], [30, 20, 25]], outcome: 'blocked', daysAgo: 2,
    hit: { category: 'graphic_violence', confidence: 91, reasoning: 'A staged scene with heavy fake blood dominates the frame.' },
  },
  { name: 'mountain-trail.png', colors: [[160, 200, 235], [60, 90, 70]], outcome: 'approved', daysAgo: 1 },
];

async function seedSampleSubmissions(user) {
  if (!user || (await Submission.exists({ user: user._id }))) return;
  const policy = await Policy.findOne({ isActive: true });

  for (const [i, sample] of SAMPLES.entries()) {
    const data = samplePng(sample.colors[0], sample.colors[1], i);
    const blob = await saveImageBlob(data, 'image/png');
    const createdAt = new Date(Date.now() - sample.daysAgo * 86_400_000 - i * 3_600_000);
    const categoryResults = policy.categories.map((c) => {
      const hit = sample.hit?.category === c.category ? sample.hit : null;
      return {
        category: c.category,
        detected: !!hit,
        confidence: hit ? hit.confidence : 2 + ((i * 7 + c.category.length) % 9),
        reasoning: hit ? hit.reasoning : 'Nothing in the image matches this category.',
        meetsThreshold: !!hit && hit.confidence >= c.confidenceThreshold,
      };
    });
    const submission = await Submission.create({
      user: user._id,
      images: [{
        filename: `${createdAt.getTime()}-${sample.name}`,
        originalName: sample.name,
        mimetype: 'image/png',
        size: data.length,
        blob,
        verdict: { outcome: sample.outcome, categoryResults, policyVersion: policy.version, policyId: policy._id, aiProvider: 'Sample data' },
      }],
      overallOutcome: sample.outcome,
      processed: true,
      processingTimeMs: 1800 + i * 240,
      createdAt,
      updatedAt: createdAt,
    });

    // One open appeal so the admin queue has something in it.
    if (sample.outcome === 'flagged') {
      const appeal = await Appeal.create({
        submission: submission._id,
        imageIndex: 0,
        user: user._id,
        justification: 'These are airsoft replicas from a licensed club event, not real weapons. The photo is for our club page.',
      });
      submission.images[0].appeal = appeal._id;
      await submission.save();
    }
  }

  const counts = SAMPLES.reduce((acc, s) => ({ ...acc, [s.outcome]: (acc[s.outcome] || 0) + 1 }), {});
  await User.updateOne(
    { _id: user._id },
    { totalSubmissions: SAMPLES.length, approvedCount: counts.approved || 0, flaggedCount: counts.flagged || 0, blockedCount: counts.blocked || 0, reputationScore: 93 }
  );
}

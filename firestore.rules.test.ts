/**
 * Phase 0: Security Rules Verification Suite (Dirty Dozen Payloads)
 * Maps directly to security_spec.md and firestore.rules invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'create' | 'update' | 'get' | 'list';
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const dirtyDozenPayloads: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Walk Creation',
    collectionPath: '/walks/walk_001',
    operation: 'create',
    payload: { title: 'Test Walk', authorUid: 'anon' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Non-Admin Walk Creation',
    collectionPath: '/walks/walk_002',
    operation: 'create',
    payload: { title: 'Unauthorized Walk', authorUid: 'member123' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Email Spoofing Admin Bypass (unverified email)',
    collectionPath: '/walks/walk_003',
    operation: 'create',
    payload: { title: 'Spoofed Walk', authorUid: 'spoofer' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Walk',
    collectionPath: '/walks/walk_004',
    operation: 'create',
    payload: { title: 'Valid Title', isOfficial: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Registration Identity Spoofing',
    collectionPath: '/registrations/reg_001',
    operation: 'create',
    payload: { walkId: 'walk_001', userId: 'otherUserUid' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Orphan Registration (missing walk)',
    collectionPath: '/registrations/reg_002',
    operation: 'create',
    payload: { walkId: 'non_existent_walk', userId: 'member123' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'ID Poisoning',
    collectionPath: '/registrations/invalid$id!bad',
    operation: 'create',
    payload: { walkId: 'walk_001', userId: 'member123' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Resource Exhaustion (Oversized notes)',
    collectionPath: '/walks/walk_005',
    operation: 'create',
    payload: { title: 'Big Walk', notes: 'x'.repeat(5000) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    collectionPath: '/registrations/reg_003',
    operation: 'create',
    payload: { walkId: 'walk_001', userId: 'member123', createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'PII Blanket Read',
    collectionPath: '/users/userB/private/info',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unscoped List Query on Registrations',
    collectionPath: '/registrations',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Self-Privilege Escalation',
    collectionPath: '/admins/member123',
    operation: 'create',
    payload: { grantedBy: 'member123' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];

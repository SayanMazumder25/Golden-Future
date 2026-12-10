/**
 * Phase 0 Security Rules Verification Suite (Reference Test Cases)
 * Documents the 12 adversarial payloads ("Dirty Dozen") verified against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update';
  path: string;
  actorUid: string;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-user profile read',
    operation: 'get',
    path: '/students/studentA',
    actorUid: 'studentB',
    emailVerified: true,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Student collection scraping',
    operation: 'list',
    path: '/students',
    actorUid: 'studentB',
    emailVerified: true,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'UID spoofing on profile create',
    operation: 'create',
    path: '/students/studentA',
    actorUid: 'studentA',
    emailVerified: true,
    payload: { uid: 'studentB', name: 'Spoofed' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow ghost field injection',
    operation: 'create',
    path: '/students/studentA',
    actorUid: 'studentA',
    emailVerified: true,
    payload: { uid: 'studentA', isAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Client timestamp forgery',
    operation: 'create',
    path: '/students/studentA',
    actorUid: 'studentA',
    emailVerified: true,
    payload: { uid: 'studentA', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Immutable createdAt/uid mutation',
    operation: 'update',
    path: '/students/studentA',
    actorUid: 'studentA',
    emailVerified: true,
    payload: { uid: 'studentB' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unverified email write blocked',
    operation: 'create',
    path: '/students/studentA',
    actorUid: 'studentA',
    emailVerified: false,
    payload: { uid: 'studentA', name: 'Unverified' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Document ID poisoning',
    operation: 'create',
    path: '/students/studentA/trackedOpportunities/bad$id',
    actorUid: 'studentA',
    emailVerified: true,
    payload: { studentId: 'studentA', opportunityId: 'bad$id' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Orphaned notification write without parent profile',
    operation: 'create',
    path: '/students/missingUser/notifications/notif1',
    actorUid: 'missingUser',
    emailVerified: true,
    payload: { studentId: 'missingUser', title: 'Orphan' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Array exhaustion Denial-of-Wallet',
    operation: 'create',
    path: '/students/studentA',
    actorUid: 'studentA',
    emailVerified: true,
    payload: { uid: 'studentA', skills: new Array(120).fill('Python') },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Invalid opportunity userStatus enum',
    operation: 'update',
    path: '/students/studentA/trackedOpportunities/opp1',
    actorUid: 'studentA',
    emailVerified: true,
    payload: { userStatus: 'bypassed' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Out-of-bounds matchScore',
    operation: 'create',
    path: '/students/studentA/trackedOpportunities/opp1',
    actorUid: 'studentA',
    emailVerified: true,
    payload: { studentId: 'studentA', matchScore: 9999 },
    expectedResult: 'PERMISSION_DENIED',
  },
];

# Security Specification — Career & Admissions Radar

## 1. Data Invariants
1. A `StudentProfile` at `/students/{studentId}` may only be read, created, or updated by the verified authenticated user whose `request.auth.uid == studentId` and `data.uid == request.auth.uid`.
2. PII (`email`, `resumeSummary`, `gpa`) is strictly isolated under `/students/{studentId}` with zero cross-user read or list permissions.
3. Every subcollection document (`trackedOpportunities`, `notifications`, `fitChecks`) requires an existing parent `/students/{studentId}` document, an immutable `studentId == request.auth.uid`, and server-enforced `request.time` timestamps (`createdAt` immutable, `updatedAt == request.time`).
4. All array fields are strictly bounded (`targetTracks` 1..3, `skills` <= 40, `domainTags` <= 10) and all string fields enforce `.size()` upper bounds.
5. `allow list` rules explicitly verify `resource.data.studentId == request.auth.uid` on every subcollection query.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Cross-User Profile Read**: User B attempts `get(/students/userA)` -> `PERMISSION_DENIED`.
2. **Profile List Scraping**: Authenticated user attempts `list(/students)` -> `PERMISSION_DENIED`.
3. **UID Spoofing on Create**: User A attempts `create(/students/userA)` with `{ uid: "userB" }` -> `PERMISSION_DENIED`.
4. **Shadow Ghost Field Injection**: User A attempts `create(/students/userA)` with `{ ..., isAdmin: true }` -> `PERMISSION_DENIED`.
5. **Client Timestamp Forgery**: User A attempts `create(/students/userA)` with `createdAt: Timestamp(2020-01-01)` -> `PERMISSION_DENIED`.
6. **Immutable Field Mutation**: User A attempts `update(/students/userA)` changing `uid` or `createdAt` -> `PERMISSION_DENIED`.
7. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts write -> `PERMISSION_DENIED`.
8. **ID Poisoning**: User A attempts `create(/students/userA/trackedOpportunities/bad$id..with/chars)` -> `PERMISSION_DENIED`.
9. **Orphaned Subcollection Write**: User A attempts `create(/students/userA/notifications/n1)` before `/students/userA` exists -> `PERMISSION_DENIED`.
10. **Array Exhaustion (Denial of Wallet)**: User A attempts `create(/students/userA)` with 500 items in `skills` -> `PERMISSION_DENIED`.
11. **Invalid Enum Status**: User A attempts `update(/students/userA/trackedOpportunities/opp1)` with `userStatus: "hacked"` -> `PERMISSION_DENIED`.
12. **Score Out of Bounds**: User A attempts `create(/students/userA/trackedOpportunities/opp1)` with `matchScore: 9999` -> `PERMISSION_DENIED`.

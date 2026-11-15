---
name: Test
about: Verify SRS requirements with automated tests or a demonstration (SRS 3.7)
title: '[TEST] '
labels: test
---

## Scenario
<!-- SRS 3.7 scenario ID and name, e.g. "S3 Cancellations". Write "none" for a single-requirement test. -->

## Requirements verified
<!-- SRS IDs this test proves, e.g. FR-EXC-02, FR-EXC-03, PR-03 -->
-

## Verification method
- [ ] Test (T) – automated, runs in CI
- [ ] Demonstration (D) – shown on the running system (attach screenshots / recording)
- [ ] Inspection (I) – checked by reading code or documents

## Setup / preconditions
<!-- Scenario config, seed, parameters, simulated time, which drivers are on shift, etc. -->
- Scenario:
- Seed:
- Parameter changes:

## Test cases
<!-- One line per case: action → expected result -->
- [ ] … → …
- [ ] … → …

## Location
<!-- Where the test lives, e.g. tests/scenarios/s3-cancellations.test.ts -->

## Done when
- [ ] All cases pass locally (`npm test`) and in CI (Windows + Ubuntu)
- [ ] Results / measured numbers written in the PR (for performance tests)
- [ ] `docs/requirements-trace.md` updated: requirements marked as verified, with method (T/D/I)

## Area
- [ ] engine (Decision Engine, simulators, map)
- [ ] server (API, DB, auth)
- [ ] web (screens)

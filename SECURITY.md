# Security policy

This extension handles sensitive data, so we take reports seriously.

## Report a vulnerability

Please **don't open a public issue**. Use GitHub's [private vulnerability reporting](../../security/advisories/new) for this repository.

Include steps to reproduce with **fake** data only. We aim to reply within 7 days.

## In scope

- Any path where a sensitive value leaves the device, is persisted, or is logged
- Detection being sent to the cloud (breaking fail-closed)
- Pages or other extensions reading restored values or the placeholder map
- Message-passing abuse between extension contexts

## Out of scope

- Missed detections or false positives — open a normal issue with the detector template
- Issues needing a compromised browser or OS

# Security and Retention Policy

## Scope

This policy covers asset metadata, verification notes, generated manifests, and review artifacts used by the asset review workflow.

## Data Classification

- Asset metadata: internal project data
- OCR/transcription text: internal project data
- Manual verification notes: internal project data
- User account or identity data: not expected in the current workflow

## Security Controls

- Limit write access to approved project maintainers and reviewers.
- Keep local dev services bound to localhost by default for backend access.
- Serve the frontend separately and proxy API calls through the local dev entrypoint.
- Validate metadata updates against the canonical schema before persistence.
- Back up existing metadata before overwriting it.
- Record verification artifacts with a stable reference to the saved file.

## Retention Policy

- Keep `data/assets_metadata.json` as the current canonical metadata record.
- Keep timestamped metadata backups in `assets/metadata-backups/` so prior states can be restored.
- Keep manual verification files in `data/manual_verifications/` as an audit trail for review decisions.
- Keep generated manifests only as long as they are useful for reconciliation and review.
- Do not retain duplicate scratch copies of the same metadata in alternate paths.

## Review and Removal

- Revisit this policy when new data classes are added.
- Remove obsolete backups only after a newer canonical record has been validated.
- Delete temporary or regenerated artifacts when they are no longer needed for QA or review.

## Required Review Step

- Any change that affects stored asset data, verification files, or generated metadata must be reviewed against this policy before release.

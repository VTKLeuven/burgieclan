# OER & Onderwijs Document Screening Rubric

This directory holds the versioned moderation rubric used by Kenny to screen uploaded
Burgieclan documents for KU Leuven **OER** (Onderwijs- en Examenreglement), copyright,
GDPR, and VTK Onderwijs policy issues.

## Updating the rubric (e.g. every academic year)

1. Edit `rubric.json` and bump `version` (for example from `2026-2027.1` to `2027-2028.1`)
   and `academic_year`.
2. Keep every rule's `id` stable when only tweaking wording; add a new `id` for a genuinely
   new rule so historical checks keep accurate references.
3. Be explicit in both `what_is_forbidden` / `signals` and `what_is_allowed` /
   `allowed_exceptions` — clear exceptions are what keep false positives low for Onderwijs
   moderators.
4. Re-screen existing documents against the new rubric version if desired:

```bash
php bin/console app:documents:screen-oer --outdated-rubric --dry-run
php bin/console app:documents:screen-oer --outdated-rubric --pending-only
```

Every `DocumentAnalysis` row records the `rubric_version` it was evaluated with, and
screening is strictly advisory: Kenny never deletes documents or blocks manual approval.

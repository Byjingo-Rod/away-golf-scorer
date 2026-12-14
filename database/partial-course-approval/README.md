# Partial course approval

Applied to GES central master only, in this order:
1. ges.sql — requests, matching, revision confirmations and partial activation
2. legacy-access.sql — retain earlier approvals only for their existing groups
3. private-wrappers.sql — private privileged implementations with authenticated public wrappers
4. draft-card-confirmation.sql — reject stale unpublished snapshots, preserve published cards
5. draft-fallback-validation.sql — apply the same check when a save omits its card snapshots

All additional request lines are retained. Matching removes only terminal GC, Golf Club, Golf Course, Country Club or CC, case and excess whitespace. Ambiguous matches stay pending for owner selection. Owner confirmations are global for the exact master revision. Existing active access is grandfathered only for the relevant group/revision and is not evidence of global verification.

The owner can link missing course names, create an empty master entry for preparation, confirm an existing complete card or save completed data with explicit confirmation. Activation imports the supplied players without waiting for every course. Unconfirmed requests remain visible and are rejected by both draft save and live publication. Availability refreshes every 30 seconds while visible and can be refreshed manually in the planner. Saved draft cards update only through the explicit card-refresh action; published cards remain frozen.

Run tests.sql transactionally; it rolls back every synthetic group, course, player and event. It covers partial activation, player import, short-name mapping, stale reviews, access isolation, server save/publication denial, confirmation unlock, revision invalidation and stale draft rejection.

# LinkedIn permissions and limits

Researched 2026-12-17. Re-check before Step 4.

| Capability | Personal profile | Company pages |
|---|---|---|
| Text, image, multi-image (2 to 20), PDF, video, link posts | Yes (`w_member_social`, self-serve) | Yes after Community Management API approval (`w_organization_social`), admin of the page |
| Native articles, newsletters | No API | No API |
| Scheduling | Not in API; our queue publishes on time | Same |
| Post analytics | Only for posts our app publishes (`r_member_postAnalytics`) | Full, incl. follower demographics |
| Reading past posts | Closed (`r_member_social`) | Page posts yes |
| Comments, DMs | No | Comments on own page posts only |

- Commentary max 3,000 characters.
- Development tier: about 500 app calls and 100 member calls a day.
- A rejected app cannot reapply; a new app is needed.
- Articles and newsletters always go out through a manual package (text, cover, headline,
  promo post, checklist).

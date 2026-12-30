# AGENTS.md

This file provides guidance to coding agents when working with
code in this repository.

## Layout

Monorepo with two independent apps: `backend/` (Symfony 8 + API Platform 4, PHP 8.4) and `frontend/`
(Next.js 16 App Router, React 19, TypeScript). Postgres 18. Local development runs in Docker Compose,
optionally through VS Code Dev Containers.

A third, small service, `collab/`, is the live-editing server (Hocuspocus, Node, TypeScript run directly by
Node). Browsers edit documents together over a websocket; it loads and stores them through Symfony's
internal routes and never touches the database itself. See `collab/README.md` before changing anything on
either side of that boundary.

## Commands

Makefile targets run from the repo root and wrap `docker compose exec`. Inside a dev container, run the
underlying command instead (`vendor/bin/phpunit`, not `make phpunit`).

| Task | Command |
| --- | --- |
| Start / stop | `make up` / `make down` (`make clean` also drops volumes) |
| Database setup | `make db` — migrate, load fixtures, generate JWT keypair |
| Backend tests | `make phpunit` |
| Static analysis | `make phpstan` (level 5, over `src` and `tests`) |
| PHP code style | `make phpcs` / `make phpcbf` to autofix |
| Admin user | `make admin`, `make reset-password` |
| Rebuild metadata cache | `make cache-clear` — after any `*Api.php` change, see below |
| Shells | `make backend-shell`, `make frontend-shell`, `make collab-shell` |
| Collab server tests | `make collab-test` (typecheck + integration tests) |

A single backend test or file:

```bash
docker compose exec backend vendor/bin/phpunit --filter testGetCollectionOfPrograms
docker compose exec backend vendor/bin/phpunit tests/Api/ProgramResourceTest.php
```

Frontend, from `frontend/`: `npm run dev`, `npm run build`, `npm run lint`, `npm run lint:fix`.
There is no frontend test runner — lint and build are the only automated frontend checks, and both gate CI.

Schema changes: generate migrations with `php bin/console doctrine:migrations:diff` and edit the generated
file; never hand-write one from scratch. Deploys roll without downtime (`.docker/deploy.sh`, PRODUCTION.md): the
migrations run while the previous release still serves, so a migration must not break the code before it
(add a column before using it; drop one only a release after the code stopped reading it).

**After changing any `src/ApiResource/*Api.php` — a new property, a renamed one, an edited `#[Groups]` —
run `make cache-clear`.** API Platform reflects over those attributes once and caches the result. The
`*Api` classes are not services, so Symfony's dev-mode auto-rebuild does not watch them, and
`backend/var` is a named Docker volume that survives `make down`. The failure mode is silent: the
property simply does not appear in the response, with no error and no warning, which reads exactly like
a broken mapper. Clearing individual `api_platform.cache.*` pools is not enough — only a full
`cache:clear` regenerates the warmed metadata.

`make cache-clear` only clears the **dev** environment. `var/cache/test` is a separate pool, so a
new property can be live in the app and still invisible to PHPUnit — the symptom is a functional test
asserting `null` on a field that works fine against `localhost:8000`. Clear it with
`docker compose exec backend php bin/console cache:clear --env=test`.

**Ports**: frontend `3002`, backend `8000`, collab `1234`, db `5432`. The frontend deliberately avoids 3000 — locally that
port belongs to the VTK website, which is the SSO issuer the login flow redirects to.

## Backend architecture

The central idea: **API resources are DTOs, deliberately separate from Doctrine entities.**

- `src/Entity/` — Doctrine entities (persistence model)
- `src/ApiResource/*Api.php` — API Platform resources (wire model; this is what clients see)
- `src/Mapper/*EntityToApiMapper.php` / `*ApiToEntityMapper.php` — MicroMapper mappers between the two
- `src/State/EntityClassDtoStateProvider` and `EntityClassDtoStateProcessor` — generic provider/processor
  wired onto nearly every resource via `stateOptions: new Options(entityClass: X::class)`

So adding or renaming one exposed field usually touches four files: the entity, the `*Api` resource, both
mappers, and often `SerializationGroups`.

Two constant classes drive output shape, and reading them first saves a lot of guessing:

- `App\Constants\SerializationGroups` — serializer groups; every exposed property lists the groups it appears in
- `App\Constants\MappingContext` — mappers branch on these. `SUMMARY` yields shallow rows for collections,
  `CURRICULUM_TREE` yields the nested program→module→course tree. Collection endpoints intentionally return
  far less than item endpoints.

`?pagination=false` returns a plain array rather than a Hydra paginator (handled in `EntityClassDtoStateProvider`).

Other subsystems:

- **Admin**: EasyAdmin 5 at `/admin`, `src/Controller/Admin/*CrudController.php`
- **Auth**: JWT (Lexik) plus refresh tokens on the `^/api` firewall; `/admin` shares the same HTTP-only
  `BUR_jwt` / `BUR_refresh_token` cookies via `src/Security/AdminJwtCookieAuthenticator` (rotating expired
  JWTs transparently and redirecting unauthenticated visitors to the frontend `/login` page) with synchronized
  logout in `src/EventListener/AdminAuthListener`. VTK "Fluxus" OAuth SSO goes through
  `FluxusOAuthInitiateController` / `FluxusOAuthCallbackController` and `src/OauthProvider/`.
  `FluxusRoleSynchronizer` maps SSO roles onto users.
  JWTs carry stored roles, not hierarchy-expanded ones — `ROLE_ADMIN` does not imply `ROLE_MODERATOR` in a token.
- **KU Leuven course import**: `src/Service/Onderwijsaanbod/`, driven by `ImportOnderwijsaanbodCommand` or the
  admin `OnderwijsaanbodImportController`
- **Exam reconstructions**: `Exam` (one per course + academic year + `ExamPeriod`) owns the live document
  `exam-{id}`. The questions never pass through the API: they live on the collab server (see `collab/README.md`),
  Symfony only keeps the stored copy (`CollabDocument`) and its history (`CollabDocumentRevision`,
  `CollabDocumentStore`). Every store also copies the questions into `exam_question` rows by their permanent
  `uid` (`ExamQuestionSync`); removed ones are only marked removed, so a rollback brings back what hangs off
  them. `app:exam-questions:sync` rebuilds those rows. Comments (`ExamQuestionComment`) and "Ik had deze ook"
  (`ExamQuestionConfirmation`) hang off those rows and are addressed by exam + uid; after each change Symfony
  asks the collab server to broadcast a `question-activity` message (`ExamQuestionActivity`), so open pages
  refetch instead of polling. The site search also covers question text (`ExamQuestionRepository::
  findBySearchQuery`, served by a hand-written trigram index on `lower(text)` that Doctrine cannot map, nor
  sees). Access is `CollabDocumentVoter`; moderators roll back,
  lock and reopen in the admin (`ExamCrudController`). The editor schema (`examQuestion` nodes, the `sittings`
  array) exists only in the frontend, in `components/exam/`. Per-user rate limits are in
  `config/packages/rate_limiter.yaml`.
- **"Wat vroegen ze?"** (December 2026): an hour after an exam, the VTK app and the Blokken pages ask which
  questions you still remember. vtk.be owns that part (who may answer, the bricks, trying again) and sends them
  to `POST /api/vtk_app/courses/{id}/exam-questions`. `ExamRecall` finds or starts the reconstruction and lets
  the collab server append the questions to the live document (`/append`, see `collab/README.md`); never write
  them into the database. The uid of such a question follows from its text, so a second try or a second student
  with the same text adds nothing, and gets "Ik had deze ook" instead. Plain text becomes editor blocks in
  `ExamRecallText`, whose formula rules are those of `latexMath.ts` in the frontend. The page is
  `/blokken/examenvragen/[id]` (`ExamRecall.tsx`, a port of the app's screen, with `BrickWall.tsx` for the
  bricks); for a week the Blok tab of the planner links to it. It sends through vtk.be too, never straight here.
  What others wrote stays closed below the fields, so you type first; `QuestionText.tsx` draws its formulas.

- **Study planner and the VTK website**: `StudyPlanner` (one per user) holds the TimeEdit timetable
  (`StudyPlannerSync`), the marks and deadlines, and the VTK events someone added (`StudyPlannerVtkEvent`,
  copied from `{VTK_URL}/api/burgieclan/v1/events` and refreshed hourly by `VtkEventRefresher`). The VTK app
  shows this same planner: vtk.be calls `/api/study_planner/*` for a member with a signed `X-Vtk-User`
  header (`VtkServiceAuthenticator`, `VtkServiceSignature`, secret `VTK_SERVICE_SECRET`) instead of a JWT.
  That signature counts only under `/api/study_planner`; keep it that way. The scheme has a twin in
  vtk-website-new (`apps/web/lib/burgieclan/signature.ts`) with a shared test vector
  (`StudyPlannerVtkTest::testSignatureMatchesTheVtkWebsite`): change both together. The full story is
  `docs/burgieclan-planning.md` in vtk-website-new.
- **The "Blok" calendar** (the Blok tab of the study planner): exams, what to study each day, free days and a
  study timer, all filled in by the student and stored per user (`StudyPlannerExam`, `StudyPlannerTask`,
  `StudyPlannerFreeDay`, `StudyPlannerSession`; `StudyPlannerBlok`), so it works without a timetable. Shown as a month or a list edited cell by cell like a sheet (`BlockSheet.tsx`); its exams and tasks also sit above the hours in the planner's Week tab (`BlokCell` in `WeekCalendar.tsx`). A plan can also be a JSON file (template, export and import: `blokFile.ts`, which also reads a few other field names); the import is one operation, `importBlok`, all or nothing. It also downloads as a PDF, drawn in the browser with jsPDF: a roster (`blokPdf.ts`) or a wall calendar on landscape A4 (`blokCalendarPdf.ts`). An exam has a length (`duration` in minutes, null for three hours); with an hour it stands in the Week tab's grid for that long. Its operations
  go through `/api/study_planner/operations` like the rest. For accounts that signed in through VTK the timer is
  "Samen blokken" of the VTK app instead: `VtkStudy` asks `{VTK_URL}/api/burgieclan/v1/studeren` signed with
  `VTK_SERVICE_SECRET`, and the page sends a heartbeat every minute (`/api/vtk_study`). Shared signature vector:
  `VtkStudyTest::testSignatureMatchesTheVtkWebsite`.
- **Blokken** (sidebar tab, `/blokken`, December 2026): all of "Samen blokken" of the VTK app in the browser:
  timer, stopwatch and pomodoro, the buildings and landmarks, Mijn Leuven, groups with their leaderboard and
  nudges, statistics (shortening or deleting a sitting), the collection and the shop; since 12 December 2026 also
  the rest: choosing the building after a stopwatch, the collapsing site, locked buildings, achievement tiers and
  earned avatars, visits (a flower, a drawing or a note on a groupmate's island), the rooster and the owl, your
  block figure (`/blokken/figuur`) and the group photo, drawing your own avatar (`/blokken/tekenen`), the podium
  per post in the praesidium group, the VTK days on the island (`/feest`), Santa on Christmas Day, and the island
  in full screen. A site that never got finished stands on the island as a ruin, and on Mijn Leuven you clear it
  for `STUDY_RUIN_CLEAR_PRICE` bricks (`DELETE /ruines/{id}`, December 2026). A finished building you move (swap with
  another) or demolish there, for free, and replacing it by another one is not possible on purpose (`PATCH` and `DELETE /gebouwen/{id}`, 26 December 2026), so
  `city.builds` is in the order of the plots and not of time: sort on `startedAt` for the newest. Since that day the
  timeline zooms in on the hours you studied and every work block and break of a sitting is listed apart
  (`SittingPieces`, from `pauses` and `breaks`), the picker says small how often you built a building, and a row
  Friends opens the group with all of them; adding one happens on app.vtk.be. Since 13 December 2026 also: the
status round an avatar in the leaderboard (two to twelve hours today, `lib/status.ts` and `StudyStatus.tsx`), the
panda in three drawings (`STUDY_AVATAR_VARIANTS`) and a card in the shop to wear your photo again, breaks in the
timeline and giving an earlier sitting another start and end (time added earns no bricks), and "Ik kom eraan!" on a
request for a break (`Pause.tsx`, `/blokken/groep/{id}/pauze/{pauseId}`, through `/pauzes/{id}` and
`/pauzes/{id}/kom`), and couples from the admin of vtk.be holding hands in the front row of the praesidium group
photo with a pixel heart rising every five seconds (`holdsHandWith`, `RisingHearts` in `Figure.tsx`). The island is DOM plus a canvas for lasers, confetti and the sleigh (`Island.tsx`, `Feest.tsx`,
  `Kerstman.tsx`), on one clock per island. Burgieclan stores nothing:
  `VtkBlokkenController` (`/api/vtk_blokken/{path}`) passes each call on to the app API of vtk.be
  (`{VTK_URL}/api/app/v1/studeren{path}`) through `VtkBlokken`, signed like `VtkStudy` but over the path **with**
  its query string; vtk.be accepts that signature there (`requireStudyMember` in `lib/burgieclan/member.ts`).
  Only the paths in `VtkBlokken::PATH` pass. vtk.be's error code is copied into `reason`, because `ApiClient`
  drops `error`; a 401 from vtk.be becomes 409 `NOT_AVAILABLE`, since a 401 here would log the member out.
  The tab only shows for accounts with a `fluxusSub` (`/api/vtk_blokken/available`, `useBlokkenAvailable`).
  After your last exam Mijn Leuven has a card "Blok Wrapped" (28 December 2026, `overview.wrapped`): your exam period
  as a full-window story with an image and a video to share (`WrappedStory.tsx`, `/wrapped`). The story, its motion
  and the code that makes the PNG and the MP4 are copies in `lib/wrapped/`; the cards are ported by hand from
  `BlokWrapped.tsx`. Everything on a card is a function of one clock, so change a timing in `motion.ts` in vtk-app.
  A browser cannot lock other apps, so what vtk.be gives only for time with the lock (bricks, and the leaderboard
  from `lockRequiredFrom`) is not earned here, and the pages say so.
  Blokken for Mac, Windows and Linux can: a card on top of `/blokken` and a row with a download button under
  the shop (`DesktopApp.tsx`) link to the newest release of
  VTKLeuven/blokken-app, whose file names never change, so a new version needs no change here.
  **New Year's Eve** (28 December 2026): the evening has a rocket now and then until the countdown, and all of 1 January has its own show (`EveningFireworks.tsx`, `lib/oudjaar.ts`). The countdown, and
  from 0:00 to 0:30 in Brussels there are fireworks over every island and the building
  site (`Fireworks.tsx`, `lib/nieuwjaar.ts`; what hangs in the sky when is `lib/vuurwerk.ts`, a synced copy), by the clock of
  vtk.be, and whoever studies at midnight gets a hat (`NewYearGift.tsx`; vtk.be decides, `gift` in the overview). Replay it
  with `localStorage['blokken.vuurwerk'] = Date.now() + 30000` and a reload; nothing is saved then.
  The frontend is a port of the app (`frontend/src/components/blokken/`): its texts stay side by side as `t(nl, en)` like in the app, not in
  `translations/*.json`, so the two can be compared line by line. The contract, the drawings and the avatars
  are copies from vtk-app: `npm run blokken:sync` (or `blokken:check`) with vtk-app cloned next to burgieclan.
  The sync also copies `feest.json`, `podium.json` and `status.json` (loaded only when needed, `lib/loading.ts`) and the
  figure code (`lib/avatar/voxel.ts`, `png.ts`, `render.ts`, `drawing.ts`, `mini.ts`, and every piece in
  `lib/avatar/stukken/`, where a file the app dropped is removed), which runs unchanged in the browser;
  `lib/avatar/catalog.ts` is ported by hand, because its names sit behind `perLanguage`. Since 20 December 2026
  your figure also walks over your island and over the group's, with a few others at a time (`lib/stroll.ts`: four group members with a figure, and now
  and then a few friends on your own island; at most five, `people` of `Island`, `useMiniWalker` from `render.ts`), and the extras in the figure picker are grouped by their place.
- **VTK POC polls**: the polls student representatives run on vtk.be also show here, as a sidebar tab
  that only exists while one is open for the member (`useVtkPolls`, `components/polls/`). Burgieclan stores
  nothing: `VtkPolls` asks `{VTK_URL}/api/burgieclan/v1/polls` on the member's behalf, signed with the same
  `VTK_SERVICE_SECRET` the other way round, and passes the answers on. vtk.be decides who a poll is for and
  keeps every answer anonymous. Only accounts that signed in through VTK (`fluxusSub`) get polls. The signature
  has a shared vector with vtk-website-new (`VtkPollsTest::testSignatureMatchesTheVtkWebsite`).
- **ATHENS** (the ATHENS tab of Uitwisselingen, `/exchange/athens`): the courses of the faculty's ATHENS catalogue
  (`AthensCourse`, `AthensUniversity`), moderated reviews (`AthensReview`) and each student's private 1–5 stars
  (`AthensCourseInterest`, never shown to anyone else), served by `AthensController`. The catalogue lives in
  `backend/resources/athens/catalogue.json` and changes every year: `resources/athens/README.md` has the update
  (PDF → `catalogue_from_pdf.py` → `app:exchange:import-athens --dry-run`). Every deploy runs the import. Courses
  that leave the catalogue are made inactive, never deleted, so their reviews come back with them (`AthensCatalogue`).
  Each course also links to its page on the ATHENS registration platform, with what that page says and whether it
  is on the list of the session open there: `app:exchange:scrape-athens-register` writes `register.json`
  (`AthensRegister`), the import copies it onto the courses. Scrape again when a new session's list goes up.
- **Office document previews**: doc/docx/ppt/pptx/odt/odp/rtf are previewed through a PDF copy, which also backs
  "Download als PDF". The upload queues it (`DocumentPreviewListener` on VichUploader's events → Symfony Messenger,
  Doctrine transport); the `worker` container converts it through `gotenberg` (LibreOffice over HTTP,
  `GotenbergConverter`), alone on the `internal` `converter` network, and stores it in the `previews.*` Flysystem
  storage (`DocumentPreviewStore`). `Document::$preview_status` is pending/ready/failed; `file-url?format=pdf` and
  `/files/{download,signed}/{name}/pdf` serve it. Which extensions convert is `PreviewableFile::convertsToPdf()`,
  mirrored in `frontend/src/utils/previewableFile.ts`. Older documents: `app:documents:generate-previews`. The
  worker does not reload code: `docker compose restart worker` after changing a handler. Prod: PRODUCTION.md.
- **Kenny OER compliance screening, AI descriptions & embeddings**: uploaded `Document` files (never `ToledoItem`,
  which has a separate exception) can be screened asynchronously on **Kenny** (Messenger queues `oer_screening` and, after it,
  `oer_backfill` for bulk runs, both consumed by `oer-worker`) against a versioned policy rubric (`backend/resources/oer/rubric.json`, covering KU Leuven
  OER Art. 84/98/99, FIRW exam-copy rules, copyright, GDPR, and explicit allowed exceptions). Uses the same
  OpenAI-compatible `AI_API_URL` / `AI_API_KEY` / `AI_MODEL` (`kenny-active`) conventions as `vtk-website-new`
  (`KennyClient`, `DocumentAnalyzer`). PDFs (native or Gotenberg-converted for Office files, dispatched from
  `GenerateDocumentPreviewHandler` once `PREVIEW_READY`) are extracted page-by-page with `poppler-utils`
  (`pdftotext` + `pdftoppm` for scanned pages) and analyzed in multi-page map-reduce chunks + batched VLM calls to
  produce cited compliance findings, a concise AI description/topics, and an optional semantic embedding vector
  (`AI_EMBEDDING_MODEL`, stored as JSONB in `DocumentAnalysis`). "Clean" means Kenny gave a usable answer about every
  page: with pages left out (more scans than `AI_MAX_VISION_PAGES`) it is `partial`, with a finding under an unknown rule
  `error`. The status is written with `DocumentRepository::updateOerState()`, never through the entity: that would move
  `updatedAt` and with it make every zip stale. Quotes are looked up in the text (`quote_verified`). Nothing reads the
  embeddings yet. Setup and statuses: PRODUCTION.md. Strictly human-in-the-loop: never deletes documents
  or blocks approval. In the admin it is one tab and nothing else, "Flagged files" (`DocumentFlaggedCrudController`):
  what is online and that Kenny flagged, or whose title is that of a textbook or solution manual
  (`DocumentRepository::onlyFlaggedOnline()`, works without Kenny). "Allow" keeps a file, "Take offline" puts it, and
  every other document with the same stored file, back under review. Automatic queueing requires both
  `AI_API_URL` and `Feature::DOCUMENT_OER_SCREENING`; backfill/manual runs use `app:documents:screen-oer`.
- **Zip downloads**: `POST /api/zip` (`DownloadZipController`) never builds in the request: a whole program
  takes minutes. It answers 200 with a signed link when the zip (cached by content hash, `ZipExportBuilder`) is
  there, otherwise queues `BuildZipExport` on the `zips` transport and answers 202 with progress; the browser asks
  again every few seconds (`frontend/src/utils/zipDownloads.ts`, outside any component, so leaving the page does not
  end the download; `ZipDownloads` is the card that shows it). `documentCategories` limits a zip to some folders.
  Everything the hash covers must be read in a fixed order: a row moves on disk with every counted download, and a
  hash that changes rebuilds the zip while the page waits. The `zip-worker` container consumes it; `zip_export_job`
  (`ZipExportJobs`, plain SQL) tells a request what the worker is doing. Programs downloaded in the last 30 days
  are rebuilt the night after a change (`ZipPrewarmListener`, `RebuildProgramZip`). A course is rebuilt a minute after
  someone changed its documents through the site (`RebuildCourseZip`), on the `zip_prewarm` queue, which the same
  worker only reads when `zips` is empty; `ZipExportJobs::courseZipReady()` has the zip before the previous one deleted.
  In tests `zips` is `sync://` and both kinds of rebuild are in memory.
  Restart `zip-worker` after changing the builder or handler.
- **Searching courses** happens in the browser, on every letter: `/api/course_index` (`CourseIndexController`) is every
  course with only its titles, code and parts, fetched once per tab (`useCourseSearch.ts`) and searched by
  `utils/courseSearch.ts`, which ranks like `SearchRank` and adds initials ("E&P") and typing mistakes. Change the two
  together. The palette asks `/api/search` for everything else, from three letters. It shows a few of each
  kind and lets you pick one kind (buttons or Tab, `SearchPopup.tsx`).
- **Feedback** is Dopl's public form in an iframe (`FeedbackDialog`, opened with `openFeedback()`). Closing hides the
  iframe instead of removing it, because what was typed only exists in there.
- **Toledo** (`/toledo`, temporary, while KU Leuven's Toledo is down): files and links students share per course,
  apart from `Document` on purpose, so nothing of it reaches search, zips, course pages or notifications.
  `ToledoItem` stores no uploader and the API only gives the day it was added: sharing is anonymous, also to admins.
  Everything shows at once and is reviewed afterwards: `reviewedAt` splits the admin's two lists, and
  `/admin/toledo-review` (`ToledoReviewController`, `public/admin-assets/js/toledo-review.js`, no build step) goes
  through the unreviewed ones full screen with yes, no and skip. `ToledoReview::claim()` holds the items on a
  moderator's screen for ten minutes (`FOR UPDATE SKIP LOCKED`), so several can review at once without seeing the same
  one; "no" deletes for good, after six seconds to undo it. Office files get a PDF copy for this page only
  (`GenerateToledoPreview`, the `async` queue), removed once reviewed. The page reads files in parts
  (`StorageRangeReader`), a few at a time: production has 8 PHP workers for the whole site. Files live under `toledo/`
  in the documents storage (`ToledoFileStore`), deleted with their item (`ToledoFileCleanup`). `ToledoDocumentMover`
  moves approved documents there ("Move to Toledo", per row under Pending Documents or as a batch action); approved
  ones count as reviewed. Three `Feature` switches: `toledo` (the whole tab and its API), `toledo_block_videos`
  (refuses video uploads) and `toledo_block_links` (refuses links). A course keeps one file per name and size: another
  upload of it adds nothing and answers like any other (the student is not told), and `ToledoDuplicates` drops the ones
  that got in another way, at every claim, move and deploy (`app:toledo:drop-duplicates`).
  `ToledoUsage` counts per item and day how often it was shared and opened, for `/admin/toledo-statistics`
  (`ToledoStatistics`, admins only): never who or at what time, so the tab stays anonymous. A file counts when its
  `file-url` is asked for, a link when the browser posts `/opened`.
- **Programme and module pages** show everything below them on one page (`CurriculumTree.tsx`, `utils/curriculumTree.ts`):
  groups open in place, from one request each (`/api/programs/{id}/tree`, `/api/modules/{id}/tree`; their `@id` ends in
  `/tree`, which `parseId` strips). What was open is not remembered on purpose: coming back,
  every group is closed again.
- **Download sizes** stand next to every download button. Courses and programmes in lists and trees carry `downloadSize`
  (`MappingContext::DOWNLOAD_SIZES`, one query for the whole answer: `DocumentRepository::downloadSizePerCourse()` and
  `downloadSizePerProgram()`); the frontend adds them up in `utils/downloadSize.ts`.
- **Course notifications**: a favourite course ("Mijn vakken") is a followed course; `User::$mutedCourses` holds
  the exceptions (the bell next to the star). `CourseNotifier` fans out with one DBAL statement per event from
  `CourseNotificationListener` (document out of review, course comment, exam started) and from
  `CollabDocumentStore::store()` (new exam questions, bundled per exam per Brussels day, `$contributors` left
  out). Whoever caused it is never notified, and a notification never names them. Served by
  `NotificationController` (`/api/notifications`), shown under `/notifications` with a sidebar count
  (`useNotifications`). In-app only: there is no mailer.

Tests: Zenstruck Foundry factories live in `src/Factory/` (not under `tests/`). API tests extend
`tests/Api/ApiTestCase`, whose `setUp()` creates a user and logs in to obtain `$this->token`; requests use
Zenstruck Browser. DAMA rolls the database back between tests.

## Frontend architecture

- **All backend calls funnel through `actions/api.tsx`** (`ApiClient`, a `'use server'` action). It attaches the
  JWT from the HTTP-only cookie, attempts refresh, and redirects to login on 401. Client components reach it via
  `hooks/useApi.tsx`, which layers on loading/error state and Sentry capture.
- **Hydra JSON is never consumed raw.** `utils/convertToEntity.ts` converts API payloads into the types in
  `types/entities.ts`; use those converters rather than indexing into responses.
- **`src/proxy.ts`** is Next 16's renamed middleware and does double duty: i18n routing *and* auth gating. It
  fetches the list of public pages from the backend, so which routes are public is data, not code.
- **i18n**: next-i18n-router + i18next. Default locale is `nl`, and the default locale has **no URL prefix** —
  `/courses` is Dutch, `/en/courses` is English; `/nl/...` redirects. Strings live in
  `src/translations/{nl,en}.json`. Server components use `initTranslations(locale)` from `app/i18n.ts`
  (including inside `generateMetadata`); client components use `useTranslation()`.
- **Styling**: Tailwind v4 with CSS-first config — everything is in `app/globals.css`, there is no
  `tailwind.config.js`. A `vtk-*` component layer lives in that file; Tailwind utilities override those classes
  because `@layer utilities` comes after `@layer components`.
- **House colours** (`#0f1a36`, `#ffd23f`, `#e6ecf5`) come in through a few shared pieces: `scenery/PageBand` (the band
  with Leuven drawn as inline SVG, `scenery/leuven.ts`) on top of a main page (not Vakken, Planner and Blokken, which start
  right away), `ui/SymbolHead` (a yellow square
  with the symbol, no band) on course, programme and module pages, `ui/ColorTile` (courses) and `ui/ProgramTile` (programmes) in a `ui/TileGrid` (which picks the number
  of columns that fills the last row) and `ui/IconTile`. The tiles use the house colours in pastel (`--color-pastel-*`),
  as full navy and yellow are too loud on the white panel. A programme gets its drawing from its name too, by the rules
  in `scenery/programmes.ts`; one no rule knows gets gears. A course gets its symbol from its title, by the keyword rules in `utils/courseSymbol.ts` (the first rule that fits wins, so narrow ones stand above broad ones); nothing is
  stored, and a title no rule knows gets an open book.
- **The sky over Leuven** follows the clock on every page with a band (`scenery/useLeuvenSky.ts`): day, dusk from six in
  the evening until six in the morning (`.scene-night`), always night in dark mode, and snow from 1 December to 20 January,
  every year. The colours are the `--scene-*` variables in `globals.css`; `PageBand` sets the classes itself. Each drawing in `leuven.ts` comes in layers, so that
  snow falls between them (`Snowfall.tsx`). The snow lying on the roofs is generated from the drawings (`snowCaps.ts`): run
  `npm run snow:caps` after changing them.
- **Lists of documents** (`documentcategorypage/`, in a folder on the course page and on the folder's own page): the year once
  in the margin, one line per document. A tag that every document in the folder has (three or more) is left out of the rows
  and the filter chips (`tagsOnEvery` in `DocumentList.tsx`), and "(Oplossing)" in a name or the tag Oplossing becomes a label
  (`utils/documentTitle.ts`). Votes, favourite and download take the place of the tags on hover. On a document's own page the
  title and one line of buttons stand above the preview (`DocumentHead.tsx`); the facts are behind "Details".
- **Blokken uses the full width of the page**: `blokken/Layout.tsx` has `Columns` (the page on the left, what goes with it on
  the right) and `Halves`. Below `xl` everything is one column, as in the app.
- **The planner's "Samen blokken" hours** are asked by the server while it sends the page (`startRead` in
  `lib/seedApi.server.ts`, not awaited), as vtk.be takes its time; `useVtkStudy` lives once in `StudyPlannerPage`. The tab last
  chosen is a cookie (`plannerParams.ts`), so the server draws the right one at once.
- **The sidebar never scrolls**: `Sidebar.tsx` measures how many favourite courses fit and puts the rest behind one row.

## Conventions

- PHP style is enforced and gates CI: PSR-12 via phpcs plus a forbidden-functions rule banning
  `dump`/`dd`/`var_dump`/`exit`/`die`. Run `make phpcbf` before pushing.
- `backend/config/reference.php` is auto-generated and excluded from phpcs — do not hand-edit it.
- A workflow posts an OpenAPI spec diff on any PR touching `backend/src/` or `backend/config/`, so wire-model
  changes are visible in review.
- `frontend/AGENTS.md` and `frontend/CLAUDE.md` are regenerated by `next dev` on every run. Leave them alone;
  deleting them just recreates an uncommitted change.
- Commit messages follow Conventional Commits (`feat:`, `fix:`, `chore:`, optional `(scope)`, `!` for breaking).
  The opt-in hook at `.githooks/commit-msg` enforces this; install it with `./.githooks/install-hooks.sh`.
  Merge, revert and fixup messages are exempt.

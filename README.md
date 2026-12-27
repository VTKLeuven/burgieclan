<div align="center">

<img src="frontend/public/icon.png" alt="Burgieclan logo" width="96">

# Burgieclan

**The study platform for engineering students at KU Leuven.**

Summaries, old exams, course evaluations, a study planner and exchange reports.<br>
Made by and for the students of [VTK Leuven](https://vtk.be).

[![CI](https://github.com/VTKLeuven/burgieclan/actions/workflows/ci.yaml/badge.svg?branch=main)](https://github.com/VTKLeuven/burgieclan/actions/workflows/ci.yaml)
[![Release](https://img.shields.io/github/v/release/VTKLeuven/burgieclan?color=0f1a36)](https://github.com/VTKLeuven/burgieclan/releases)
[![Symfony 8](https://img.shields.io/badge/Symfony-8-000000?logo=symfony&logoColor=white)](https://symfony.com)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-ffd23f)](LICENSE)

[burgieclan.vtk.be](https://burgieclan.vtk.be) · [Features](#features) · [Run it locally](#run-it-locally) · [How it works](#how-it-works) · [Deploying](#deploying) · [Documentation](#documentation)

<br>

<img src="docs/readme/home.png" alt="The home page of Burgieclan, with your courses as coloured tiles under a drawing of Leuven" width="100%">

</div>

## Features

### Courses and documents

Every programme of the faculty, down to the course. A course page holds its documents per category, evaluations by students who took it, and the exams they reconstructed. PDFs, images and Office files open in the browser, and a course, folder or whole programme downloads as one zip. Star a course and you hear about everything new in it.

<table>
  <tr>
    <td width="50%"><img src="docs/readme/courses.png" alt="All programmes, bachelors and masters, as tiles"><br><sub>Browse by programme</sub></td>
    <td width="50%"><img src="docs/readme/course.png" alt="A course page with its document folders and evaluations"><br><sub>A course: documents, evaluations and exams</sub></td>
  </tr>
  <tr>
    <td><img src="docs/readme/search.png" alt="The search window with courses, programmes and modules"><br><sub><kbd>⌘</kbd> <kbd>K</kbd> or <kbd>Ctrl</kbd> <kbd>K</kbd> searches everything</sub></td>
    <td><img src="docs/readme/dark.png" alt="The home page in dark mode, with Leuven at night"><br><sub>Dark mode, with Leuven at night</sub></td>
  </tr>
</table>

### Exam reconstructions

Right after an exam, students rebuild it together in a live shared editor, with formulas and images. Others confirm a question with "Ik had deze ook", comment on it, or find it back through the search. Moderators can roll back and lock an exam.

### Planner and Blokken

Link your KU Leuven timetable to see your week, what you still have to catch up on and what VTK organises. The Blok tab plans the exam period day by day, and exports to PDF or JSON. **Blokken** is "Samen blokken" of the VTK app in the browser: a study timer that builds up Leuven, alone or in a group.

<table>
  <tr>
    <td width="50%"><img src="docs/readme/planner.png" alt="The Blok calendar with exams and tasks in January"><br><sub>Plan the exam period</sub></td>
    <td width="50%"><img src="docs/readme/blokken.png" alt="An island with buildings of Leuven, built by studying"><br><sub>Every hour of studying builds up Leuven</sub></td>
  </tr>
</table>

### Going abroad

The faculty's Erasmus destinations with reports from students who went, how to apply step by step, and the full ATHENS catalogue with reviews.

<img src="docs/readme/exchange.png" alt="The ATHENS catalogue, grouped by university" width="100%">

### And behind the scenes

- **Moderation.** New documents wait for a moderator, who works through them in an admin panel at `/admin`.
- **KU Leuven import.** Programmes, modules and courses come from the Onderwijsaanbod.
- **Dutch and English**, light and dark, on a phone as well as on a desktop.

<sub>The names, courses and documents in these screenshots are demo data.</sub>

## Run it locally

You need Docker with the compose plugin, and `make`.

```bash
git clone https://github.com/VTKLeuven/burgieclan.git && cd burgieclan
./.githooks/install-hooks.sh   # code style and commit message checks
cp .env.dist .env              # the placeholders are fine to start with
make up                        # build and start everything
make db                        # migrations, demo data and login keys
```

Open <http://localhost:3002> and sign in as `john_user`, or as `jane_admin` to see the admin panel. The password is `kitten`.

| Service           | Address                       |
| ----------------- | ----------------------------- |
| Website           | <http://localhost:3002>       |
| API and admin     | <http://localhost:8000/admin> |
| Live editing      | `ws://localhost:1234`         |
| PostgreSQL        | `localhost:5432`              |

> [!NOTE]
> The website runs on 3002 because port 3000 belongs to the [VTK website](https://vtk.be) in local development, and the VTK login needs it there. To sign in with a VTK account, create a client at `/admin/sso/nieuw` on the VTK website and put its id and secret in `.env`.

### Everyday commands

| Command                                      | What it does                                                  |
| -------------------------------------------- | ------------------------------------------------------------- |
| `make up` / `make down`                      | Start or stop everything (`make clean` also drops the data)   |
| `make logs` / `make ps`                      | Follow the logs, or see what is running                       |
| `make backend-shell` / `make frontend-shell` | A shell inside a container                                    |
| `make admin` / `make reset-password`         | Create an admin, or reset someone's password                  |
| `make cache-clear`                           | Needed after changing a `*Api.php` file                       |
| `make phpunit`                               | Backend tests                                                 |
| `make phpstan` / `make phpcs`                | Static analysis and code style (`make phpcbf` fixes the style) |
| `make collab-test`                           | Tests of the live-editing server                              |
| `npm run lint` / `npm run build`             | Frontend checks, from `frontend/`                             |

Do you use VS Code? Pick **Dev Containers: Reopen in Container** and choose the backend or the frontend. Inside a container, run the command itself instead of its `make` target.

<details>
<summary><b>Try S3 storage locally</b></summary>

Documents are stored in `backend/data/documents` by default. Production keeps them in an S3 bucket and serves them through signed links. To run that same code against a local SeaweedFS:

```bash
COMPOSE_PROFILES=s3 DOCUMENT_STORAGE=s3 docker compose up -d
docker compose exec backend php bin/console app:s3:setup-bucket --sync-local   # once
```

The bucket is at `http://localhost:8333` (access key `burgieclan`, secret `burgieclan-dev-secret`). `--sync-local` copies the files that are not in the bucket yet, so the demo documents open there too. It only ever adds files, and refuses to run with `APP_ENV=prod`.

</details>

## How it works

```mermaid
flowchart LR
  B([Browser]) --> N[nginx]
  N --> F["frontend<br/>Next.js 16"]
  N --> A["backend<br/>Symfony 8 · API Platform<br/>admin panel"]
  N -- websocket --> C["collab<br/>Hocuspocus"]
  F --> A
  C <-- load and store --> A
  A <--> P[("PostgreSQL 18<br/>data · job queue")]
  P --> W["workers<br/>previews · zips · screening"]
  W --> G["gotenberg<br/>Office to PDF"]
  A & W --> S[("S3<br/>documents")]
  A <--> V["vtk.be<br/>login · events · Blokken"]
```

| Path                 | What                                                                       |
| -------------------- | -------------------------------------------------------------------------- |
| `backend/`           | Symfony and API Platform: the API, the admin panel and the background jobs |
| `frontend/`          | Next.js and React: everything a student sees                               |
| `collab/`            | The server that lets several people edit an exam at once                   |
| `.docker/`           | Production compose file, nginx and the deploy script                       |
| `.github/workflows/` | CI, image builds and deploys                                               |

## Deploying

GitHub Actions builds the images and rolls them out without downtime.

| Environment                                              | When                                          |
| -------------------------------------------------------- | --------------------------------------------- |
| [dev.burgieclan.vtk.be](https://dev.burgieclan.vtk.be)   | On every push to `main`                       |
| [burgieclan.vtk.be](https://burgieclan.vtk.be)           | When a GitHub release is published            |

The old release keeps serving while the migrations of the new one run, so a migration may never break the code before it. [PRODUCTION.md](PRODUCTION.md) covers the rest: setting up a server, every setting, backups and what to do when something goes wrong.

## Documentation

| Document                                 | What's in it                                                       |
| ---------------------------------------- | ------------------------------------------------------------------ |
| [PRODUCTION.md](PRODUCTION.md)           | Architecture, deploys, settings, backups, security                 |
| [AGENTS.md](AGENTS.md)                   | How the code is put together, feature by feature, and conventions  |
| [collab/README.md](collab/README.md)     | How live editing works                                             |
| [.githooks/README.md](.githooks/README.md) | The git hooks                                                    |

## Contributing

Issues and pull requests are welcome.

- Branch off `main` and keep commits small. Messages follow [Conventional Commits](https://www.conventionalcommits.org), such as `feat: add MATLAB file uploads` or `fix(frontend): resolve favorites toggle`.
- Run the checks above before you push. CI runs them too.
- Texts exist in Dutch and English, so add both.

No code? Use **Feedback geven** in the sidebar of the site.

## License

[GNU AGPL v3](LICENSE). If you run a changed version for others, share your changes with them.

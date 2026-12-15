# cv

A CV builder that runs on your own machine. You edit your details in a side panel, pick which items to show, and see the CV on a paper preview. Export PDF prints it. Nothing leaves your computer.

## Run it

You need Docker. From this folder:

```
docker build -t cv-server:dev .
docker compose -f deploy/compose.yaml up -d
```

Open `http://127.0.0.1:8095/cv/`. The port is bound to your machine only.

## Your data

Your CV lives in a `data/` folder next to this README. Git ignores it, so it stays private. If `data/` is missing, the build uses the placeholder CV in `data.example/` and prints one warning.

To start, copy `data.example/` to `data/` and edit the files:

- `header.yaml`: name, contact details, photo.
- `education.yaml`, `skills.yaml`, `experience.yaml`, `projects.yaml`, `awards.yaml`: one file per section.
- `presets.yaml`: saved views that choose which sections to show and in what order.

Every item has an `id` in kebab-case, such as `my-first-job`. Ids must be unique across all files. A file with bad data makes the build fail. The error names the file, the path and the problem.

The first time the server starts with an empty database, it imports `data/` as version `main`. After that it never re-imports, so later edits to the YAML files do not reach the app. Make later edits in the app itself. It keeps them as versions you can create, rename and delete.

## Export and back up

- Click Export PDF in the app to print the CV to PDF.
- Download a version as a zip from `http://127.0.0.1:8095/cv/api/versions/<id>/export`, where `<id>` is the version number.
- Back up the whole database:

```
docker exec cv-cv-1 /cv-server backup /data/backup.db
docker cp cv-cv-1:/data/backup.db ./cv-backup.db
```

## More

Architecture, commands, tests, the data format and deployment behind a proxy are in [src/README.md](src/README.md).

# Vision Board

Image classification and a real-time shared whiteboard, in one web app.

![Home page](docs/screenshots/home.png)

## Features

- **Image classification:** drop in a JPEG, PNG or WebP (up to 10 MB) to get the top five labels and an NSFW check. Models run on your own server, so no API key is needed and images are not sent to a third party. Images are not stored.
- **Shared whiteboard:** pen, line, rectangle, ellipse, text, select/move and eraser, with undo/redo, live sync, saved boards, and PNG/PDF export. Anyone with an account and the board's link can join it.
- **Accounts:** hashed passwords and cookie sessions. Your last 20 results are kept until you clear them.
- Works on desktop and mobile.

| Classify an image | Draw together |
| --- | --- |
| ![Classification result](docs/screenshots/classify.png) | ![Whiteboard shared by two users](docs/screenshots/whiteboard.png) |

| Sign up | Mobile |
| --- | --- |
| ![Sign-up form](docs/screenshots/signup.png) | <img src="docs/screenshots/mobile.png" alt="Whiteboard on a phone" width="260"> |

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npm run models   # optional: download the models now (about 180 MB, once)
npm start
```

Open http://localhost:3000 and create an account. If you skip `npm run models`, the models download when the first image is classified.

To run the production build on a single port (http://localhost:5050):

```bash
npm run serve
```

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | API (5050) and dev server (3000) together |
| `npm run serve` | Build, then serve app and API on 5050 |
| `npm test` | Frontend tests |
| `npm run test:server` | Backend tests |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm run screenshots` | End-to-end check in Chrome; also refreshes the screenshots (run `npm run build` first) |

## Configuration

Set these as environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_PORT` | `5050` | Backend port |
| `DATA_DIR` | `data` | Accounts, boards and downloaded models |
| `SECURE_COOKIES` | off | Set to `1` when serving over HTTPS |

Data is kept in JSON files, so run a single server process.

## How it works

React and TypeScript frontend (`src/`), Express and Socket.IO backend (`server/`), fabric.js for drawing, and [Transformers.js](https://huggingface.co/docs/transformers.js) for inference with [`Xenova/vit-base-patch16-224`](https://huggingface.co/Xenova/vit-base-patch16-224) (labels) and [`AdamCodd/vit-base-nsfw-detector`](https://huggingface.co/AdamCodd/vit-base-nsfw-detector) (safety). Predictions can be wrong; do not rely on them alone for moderation.

Sample photo: [USFWS, public domain](https://commons.wikimedia.org/wiki/File:Haliaeetus_leucocephalus-juv-USFWS.jpg).

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

Create React App (react-scripts 5, React 18, TypeScript 4.9 strict), using npm.

- `npm start`: dev server at http://localhost:3000
- `npm run build`: production build to `build/`; also type-checks and lints (the ESLint config lives in `package.json`)
- `npx tsc --noEmit`: type-check only
- `npx eslint src --ext .js,.ts,.tsx`: lint only (there is no lint script)
- `npm test`: Jest in watch mode. Single run: `npm test -- --watchAll=false`; single file: `npm test -- --watchAll=false src/App.test.tsx`; by name: add `-t "pattern"`

The only test, `src/App.test.tsx`, is the CRA template ("learn react") and does not match the current UI.

## Architecture

Frontend only. Despite the repo name, the package is `whiteboard-app`, and it combines two independent features behind a client-side login. `src/App.tsx` defines all routes and the nav bar.

- **Auth** is entirely `localStorage`: Signup writes `username`/`password`, Login compares them and sets `isLoggedIn` to `'1'`. `App` reads that flag during render, with no shared state, and `App` sits outside the Router, so navigation does not re-render it: the nav stays stale after login until a page reload (logout forces one). Routes are not guarded: only the nav links are hidden.
- **Keycloak is not wired in.** `src/keycloak.ts` and `src/services/keycloak.ts` are duplicate configs with placeholder values. Only `AuthButton` imports one, and `App` does not render it.
- **Whiteboard** (`/whiteboard`): fabric.js 5 canvas held in refs. Emits and receives socket.io `draw` events at hardcoded `http://localhost:3001`; that server is not in this repo. Redo is a stub, and undo is not broadcast.
- **Image classification** (`/upload`, `src/components/ImageUploader.js`, the one plain-JS component): posts the raw file bytes from the browser to the Hugging Face inference API and renders the `{label, score}` array. The heading says NSFW detection, but the model called is the general classifier `google/vit-base-patch16-224`. The API token is hardcoded in the source and so ships in the bundle.

`src/types/fabric.d.ts` is a local module declaration for `fabric` that sits alongside `@types/fabric`.

`src/components/Navbar.tsx` is unused; the live nav bar is inline in `App.tsx`.

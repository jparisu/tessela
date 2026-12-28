# Tessela

Turn any image into a colour-by-number page. Tessela runs entirely in the browser: images are never uploaded.

## Run it

```bash
npm install
npm run dev
```

`npm test` runs the engine tests, `npm run check` the type checks, and `npm run build` writes the static site to `dist/`.

## Publish it

Every push to `main` is tested and published by `.github/workflows/deploy.yml`. Once per repository, choose **Settings → Pages → Source: GitHub Actions**.

## How it is organised

| Folder | What it holds |
| --- | --- |
| `src/engine` | The conversion. No browser code, runs in a worker |
| `src/export` | The page description, and the PDF, SVG, PNG and ZIP writers |
| `src/ui` | The Svelte interface |
| `src/samples` | Images offered on the start screen. Add a file and it appears |
| `tests` | Engine, editing and export tests |

[DESIGN.md](DESIGN.md) explains how the conversion works and why.

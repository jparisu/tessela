# Tessela

**[Open Tessela](https://jparisu.github.io/tessela/)** and turn any image into a colour-by-number page. It runs entirely in your browser: images are never uploaded.

| Original | Coloured |
| --- | --- |
| ![Two people looking at the Colosseum at sunset](src/samples/01-colosseum.webp) | ![The same picture in 24 flat colours](docs/example-coloured.webp) |

![The page to print, with a number in each region](docs/example-page.webp)

This is the Colosseum sample on the start screen, with the settings it opens with.

## What it does

- Follows the real edges of the picture and keeps every region large enough for a pencil
- Chooses clearly different colours, or uses the pencils you have
- Works in one go, or step by step: settle the regions first, then choose colours without moving a border
- Improves the photo first: crop, straighten, resize, light, colour, sharpness and effects
- Lets you give each part of the picture its own detail level, and merge, cut and recolour regions
- Freezes what is finished, so later changes leave it alone: a region, a colour, a part of the picture, all borders or all colours
- Saves the whole project as one file, and keeps recent ones in the browser
- Prints in any size, from a photo to A2, as PDF, SVG or PNG
- Downloads four pages at once: finished picture, lines, lines with numbers, and colours with their RGB values

New here? Follow the [tutorial](https://jparisu.github.io/tessela/#guide/tutorial). The guide also explains the [step-by-step way](https://jparisu.github.io/tessela/#guide/steps), [every setting](https://jparisu.github.io/tessela/#guide/settings) and [each algorithm](https://jparisu.github.io/tessela/#guide/algorithms).

## Run it yourself

```bash
npm install
npm run dev
```

`npm test` runs the tests, `npm run check` the type checks, and `npm run build` writes the static site to `dist/`.

Every push to `main` is tested and published by `.github/workflows/deploy.yml`. In a fork, first choose **Settings → Pages → Source: GitHub Actions**.

## How it is organised

| Folder | What it holds |
| --- | --- |
| `src/engine` | The conversion. No browser code, runs in a worker |
| `src/export` | The page description, and the PDF, SVG, PNG and ZIP writers |
| `src/ui` | The Svelte interface, and the guide in `src/ui/guide` |
| `src/samples` | Images offered on the start screen, and their settings |
| `tests` | Engine, editing, project file and export tests |

[DESIGN.md](DESIGN.md) records the design decisions and the reasons for them.

## License

[Apache License 2.0](LICENSE). Copyright 2026 jparisu.

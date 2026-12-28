import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

// Relative base: the same build works at any GitHub Pages address.
export default defineConfig({ base: './', plugins: [svelte()], worker: { format: 'es' } })

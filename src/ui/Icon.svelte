<script lang="ts" module>
  const paths = {
    undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
    rotateL: 'M4 5v5h5M4.6 14a8 8 0 1 0 1.6-7.6L4 10',
    rotateR: 'M20 5v5h-5M19.4 14a8 8 0 1 1-1.6-7.6L20 10',
    flipH: 'M12 3v18M8 7 3 17h5zM16 7l5 10h-5z',
    flipV: 'M3 12h18M7 8l10-5v5zM7 16l10 5v-5z',
    crop: 'M6 2v16h16M2 6h16v16',
    hand: 'M12 3v18M3 12h18M12 3 9.5 5.500M12 3l2.500 2.500M12 21l-2.500-2.500M12 21l2.500-2.500M3 12l2.500-2.500M3 12l2.500 2.500M21 12l-2.500-2.500M21 12l-2.500 2.500',
    lasso: 'M7 17c-3-1.500-4-4-4-6 0-4 4-7 9-7s9 3 9 7-4 7-9 7c-1.500 0-3-.3-4-.7M7 17a2 2 0 1 0 2 2c0 2-2 3-4 3',
    polygon: 'M5 8 14 4l6 8-5 8-10-3z',
    rect: 'M4 6h16v12H4z',
    ellipse: 'M12 5c5 0 9 3 9 7s-4 7-9 7-9-3-9-7 4-7 9-7z',
    more: 'M4 4h16v16H4zM9.300 4v16M14.700 4v16M4 9.300h16M4 14.700h16',
    less: 'M4 4h16v16H4zM12 4v16',
    erase: 'm8 20-5-5L14 4l6 6-10 10zM8 20h12M9 9l6 6',
    pick: 'm14 5 5 5M16.500 7.500 7 17l-4 4 1-5 9.500-9.500M14 5l2-2 5 5-2 2',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    reset: 'M4 5v5h5M4.6 14a8 8 0 1 0 1.6-7.6L4 10',
    merge: 'M4 5h6v6H4zM14 13h6v6h-6zM10 8h4a3 3 0 0 1 3 3v2',
    split: 'M4 5h16v14H4zM15 2 9 22',
    select: 'm5 3 6 17 2.500-7L21 10.500z',
    collapse: 'm15 6-6 6 6 6',
    expand: 'm9 6 6 6-6 6',
    close: 'M6 6l12 12M18 6 6 18',
    fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    zoomIn: 'M12 6v12M6 12h12',
    zoomOut: 'M6 12h12',
    download: 'M12 3v12M7 11l5 5 5-5M4 20h16',
    open: 'M12 16V4M7 8l5-5 5 5M4 20h16',
    book: 'M12 6c-2-1.500-5-2-9-2v14c4 0 7 .5 9 2 2-1.500 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v14',
    edit: 'M4 20l1-5L16 4l4 4L9 19zM13.500 6.500l4 4',
    steps: 'M3 20h5v-5h5v-5h5V5h3M3 20h18V5',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
    save: 'M4 4h12l4 4v12H4zM8 4v5h7V4M8 20v-6h8v6',
    cut: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.300 7.800 20 19M8.300 16.200 20 5',
    brush: 'M20 4 10.500 13.500M10 13c-3 0-4.500 2-4.500 5.500-.5 1-1.500 1.500-2.500 1.500 5 1.500 9.500.5 9.500-4.500z',
    rest: 'M3 4h18v16H3zM8 9h8v6H8zM3 9l5-5M3 15l5-5M8 20l5-5M14 20l7-7M16 9l5-5',
    invert: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 4v16M12 8.500h7M12 12h8M12 15.500h7',
    unlock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 6.700-1.400',
    lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  }
  export type IconName = keyof typeof paths
</script>

<script lang="ts">
  let { name, size = 18 }: { name: IconName; size?: number } = $props()
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>

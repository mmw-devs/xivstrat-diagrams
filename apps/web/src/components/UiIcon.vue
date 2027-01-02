<script setup lang="ts">
const paths = {
  plus: "M12 5v14M5 12h14",
  new: "M14 2H5v20h14V7z M14 2v6h5 M9 14h6m-3-3v6",
  open: "M3 17V5h6l2 2h9v3 M2 19l4-8h16l-4 8z",
  save: "M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v5h8V3M7 21v-7h10v7",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  upload: "M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5",
  undo: "M4 11h10a6 6 0 0 1 6 6v1M9 6l-5 5 5 5",
  redo: "M20 11H10a6 6 0 0 0-6 6v1M15 6l5 5-5 5",
  share: "M5 11v9h14v-9M12 15V3M7 8l5-5 5 5",
  users: "M15 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4a3.5 3.5 0 0 1 0 7m1 2a5 5 0 0 1 5 5v2",
  agent: "M5 7h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V9q0-2 2-2M9 12v2m6-2v2M12 7V3h-2M1 12v3m22-3v3",
  play: "M6 4 20 12 6 20Z",
  pause: "M6 4h4v16H6zm8 0h4v16h-4z",
  previous: "M5 5v14M19 5 8 12l11 7z",
  next: "M19 5v14M5 5l11 7-11 7z",
  restart: "M3 4v6h6M3 10a9 9 0 1 1 1 7",
  loop: "M4 11V9q0-4 4-4h12l-3-3m3 3-3 3M20 13v2q0 4-4 4H4l3 3m-3-3 3-3",
  expand: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
  shrink: "M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5",
  copy: "M9 9h12v12H9zM15 5V3H3v12h2",
  link: "m10 13 4-4M7 10l-3 3a5 5 0 0 0 7 7l3-3M10 7l3-3a5 5 0 0 1 7 7l-3 3",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7",
  history: "M3 4v6h6M3 10a9 9 0 1 1 1 7m8-10v5l4 2",
  external: "M20 13v7H4V4h7M14 3h7v7m0-7L10 14",
  check: "M4 12l5 5L20 6",
  settings: "M3 7h6m4 0h8M3 17h10m4 0h4M9 4h4v6H9zm4 10h4v6h-4z",
  eye: "M2 12Q12-4 22 12 12 28 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  eyeOff: "M2 12Q12-4 22 12 12 28 2 12zM3 3l18 18",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3",
  unlock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 7.6-1.8m-3.6 8.8v3",
  alert: "M12 3 2 21h20zM12 10v4m0 3v.1",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3m0 3v.2",
  close: "M6 6l12 12M6 18 18 6",
  pencil: "M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4",
  magnet: "M3 4h6v9a3 3 0 0 0 6 0V4h6v9a9 9 0 0 1-18 0ZM3 9h6m6 0h6",
  grid: "M3 3h18v18H3zM9 3v18m6-18v18M3 9h18M3 15h18",
  frame: "M12 3l9 9-9 9-9-9z",
  layers: "m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5",
  elements: "m7 2 5 9H2zM4 14h7v7H4zM21 17a4 4 0 1 1-8 0 4 4 0 1 1 8 0M15 6h6m-3-3v6",
  steps: "M4 5h1m-1 7h1m-1 7h1M10 5h10m-10 7h10m-10 7h10",
  down: "m6 9 6 6 6-6",
  move: "M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3",
  route: "M5 17a2 2 0 1 1 0 4 2 2 0 1 1 0-4Zm14-14a2 2 0 1 1 0 4 2 2 0 1 1 0-4ZM7 19h9a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 1 1 0-7h9",
  trail: "M4 18C6 11 11 15 15 9l4-4M14 5h5v5",
  cursorTrail: "M3 20c3.5-1 5.8-3.2 7.2-6.5M5.5 13.5c1.5-.8 2.8-2 3.8-3.6M11 4l9 6.5-4.8.8-2.4 4.4z",
  cursor: "M4 3l16 10-8 1-4 7z",
  home: "M2 11l10-8 10 8M5 10v11h5v-7h4v7h5V10",
};
withDefaults(defineProps<{ name: keyof typeof paths; size?: number }>(), { size: 18 });
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" :fill="name === 'play' || name === 'pause' ? 'currentColor' : 'none'"
    stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="ui-icon">
    <path :d="paths[name]" />
  </svg>
</template>

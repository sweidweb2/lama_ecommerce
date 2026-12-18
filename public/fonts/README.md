# Web fonts

The design uses **Bagina** as the main font, but the font file is not in the
repo yet, so the site renders with the system sans-serif fallback
(`--font-sans` in `app/globals.css`).

To enable Bagina:

1. Get a licensed copy, e.g. from [CDNFonts](https://www.cdnfonts.com/bagina.font)
   or [BeFonts](https://befonts.com/bagina-font.html) (check the license).
2. Add it as `public/fonts/bagina.woff2` (a real, non-empty file).
3. Add this to `app/globals.css` above `@theme inline`:

```css
@font-face {
  font-family: 'Bagina';
  src: url('/fonts/bagina.woff2') format('woff2');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}
```

Better still, load it with `next/font/local` in `app/layout.tsx` so it is
preloaded and self-hosted with a size-matched fallback.
